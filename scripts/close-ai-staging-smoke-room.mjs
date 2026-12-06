import { readFile, rm, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { recordStagingRoomClosure } from "./ai-staging-hosted-evidence.mjs";

const baseUrl = process.env.GAME_TEST_URL ?? process.env.STAGING_URL;
const contextPath = process.env.STAGING_PRIVATE_ROOM_CONTEXT;
const evidencePath = `${process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging"}/normal-bot-game-smoke.json`;
const idleExpiryMs = 5 * 60_000;
const safetyMarginMs = 10_000;
const roomCodePattern = /^[A-Z0-9]{5}$/;
const tokenPattern = /^[a-f0-9]{48,128}$/i;

async function jsonFetch(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* return status only */ }
  return { status: response.status, data };
}

async function readRoom(context) {
  const query = new URLSearchParams({ code: context.code, token: context.token });
  return jsonFetch(`${baseUrl}/api/rooms?${query.toString()}`, {});
}

async function closeRoom(context) {
  if (!baseUrl || !/^https:\/\/three-kingdoms-ai-staging\.dai-jinge\.workers\.dev$/.test(baseUrl)) {
    throw new Error("Room cleanup target must be the isolated AI Staging Worker URL.");
  }
  if (!roomCodePattern.test(context?.code ?? "") || !tokenPattern.test(context?.token ?? "")) {
    throw new Error("Private Staging room cleanup context is malformed.");
  }

  let latest = await readRoom(context);
  if (latest.status !== 200 || !latest.data) throw new Error(`Could not read the exact authenticated Staging room (HTTP ${latest.status}).`);
  if (latest.data.status === "finished") return { closed: true, status: latest.data.status, phase: latest.data.phase };
  if (latest.data.status !== "playing" && latest.data.status !== "lobby") {
    throw new Error(`Normal Staging room is not in a closable lobby or playing state (${String(latest.data.status)}); preserve failure evidence for review.`);
  }

  const idleSince = Number.isSafeInteger(context.idleSince) ? context.idleSince : Date.now();
  const closeAt = idleSince + idleExpiryMs + safetyMarginMs;
  if (Date.now() < closeAt) await sleep(closeAt - Date.now());

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await jsonFetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "expire_inactive_room", code: context.code, token: context.token }),
    });
    if (response.status !== 200) throw new Error(`Authenticated Staging room idle expiry failed (HTTP ${response.status}).`);
    latest = await readRoom(context);
    if (latest.status === 200 && latest.data?.status === "finished" && latest.data?.phase === "finished") {
      return { closed: true, status: latest.data.status, phase: latest.data.phase };
    }
    if (latest.status !== 200 || !["lobby", "playing"].includes(latest.data?.status)) {
      throw new Error(`Staging room entered an unexpected state during cleanup (HTTP ${latest.status}).`);
    }
    if (attempt < 3) await sleep(30_000);
  }
  throw new Error("Staging room closure could not be verified after bounded retries of normal idle expiry.");
}

async function main() {
  if (!contextPath) throw new Error("Private Staging cleanup context path is required.");
  let context;
  try {
    context = JSON.parse(await readFile(contextPath, "utf8"));
  } catch (error) {
    if (error?.code === "ENOENT") {
      console.log(JSON.stringify({ event: "normal_bot_room_closed", closed: false, reason: "no_room_created" }));
      return;
    }
    throw new Error("Private Staging cleanup context could not be read.");
  }
  try {
    const result = await closeRoom(context);
    try {
      const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
      await writeFile(evidencePath, `${JSON.stringify(recordStagingRoomClosure(evidence, result.closed), null, 2)}\n`);
    } catch {
      if (result.closed) throw new Error("Room closed, but the sanitized Hosted evidence could not be updated.");
    }
    console.log(JSON.stringify({ event: "normal_bot_room_closed", ...result }));
  } finally {
    await rm(contextPath, { force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message.slice(0, 500) : "Normal Staging room cleanup failed.");
  process.exitCode = 1;
});
