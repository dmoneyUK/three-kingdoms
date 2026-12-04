import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCloudflareBotRuntimeTimingCollector, summarizeBotRuntimeTimings } from "../tests/bot-runtime-timing.mjs";
import {
  captureHostedSmokeRecord,
  createHostedSmokeEvidenceCapture,
  createStagingHostedSmokeEvidence,
} from "./ai-staging-hosted-evidence.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const evidenceDir = process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging";
const evidenceRun = process.env.STAGING_EVIDENCE_RUN ?? "1";
if (!/^[12]$/.test(evidenceRun)) throw new Error("STAGING_EVIDENCE_RUN must identify one of the two required fixed Hosted runs.");
const timingPath = `${evidenceDir}/bot-runtime-timing-summary-${evidenceRun}.json`;
const deployEvidencePath = `${evidenceDir}/deployment-evidence.json`;
const sourceSha = process.env.GITHUB_SHA?.toLowerCase();
const stagingUrl = process.env.STAGING_URL;
const smokeMaximumMs = 210_000;

function childResult(child) {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code: code ?? 1, signal }));
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([childResult(child).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
}

async function main() {
  if (!/^[0-9a-f]{40}$/.test(sourceSha ?? "") || !stagingUrl) throw new Error("Exact source SHA and Staging URL are required.");
  const deployment = JSON.parse(await readFile(deployEvidencePath, "utf8"));
  if (deployment.sourceSha !== sourceSha || deployment.workerName !== "three-kingdoms-ai-staging"
    || typeof deployment.versionId !== "string" || !/^[0-9a-f-]{36}$/i.test(deployment.versionId)) {
    throw new Error("The active Staging version is not bound to the current source SHA.");
  }

  const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
  const tail = spawn(process.execPath, [wrangler, "tail", "three-kingdoms-ai-staging", "--config", "dist/server/wrangler.json",
    "--format", "json", "--search", "bot_runtime_timing", "--version-id", deployment.versionId],
  { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  const events = [];
  const timingTail = createCloudflareBotRuntimeTimingCollector();
  const smokeCapture = createHostedSmokeEvidenceCapture();
  let tailError = "";
  let smokeResult = null;
  let smoke = null;
  let smokeTimeout = null;
  let timedOut = false;
  let primaryFailure = null;
  let evidenceWriteFailed = false;
  const readTail = (chunk) => {
    events.push(...timingTail.push(chunk));
    if (events.length > 2_000) events.splice(0, events.length - 2_000);
  };
  tail.stdout.on("data", readTail);
  tail.stderr.on("data", (chunk) => { tailError = `${tailError}${chunk}`.slice(-4_000); });

  try {
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    if (tail.exitCode !== null) throw new Error("Cloudflare timing tail did not start for the verified Staging version.");
    smoke = spawn(process.execPath, ["--import", "tsx", "tests/api/four-bot-headless-integration.mjs", "--run"], {
      cwd: root,
      env: { ...process.env, GAME_TEST_URL: stagingUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const readSmoke = (stream) => {
      let lineBuffer = "";
      stream.on("data", (chunk) => {
        const text = chunk.toString();
        process.stdout.write(text);
        lineBuffer += text;
        let newline;
        while ((newline = lineBuffer.indexOf("\n")) >= 0) {
          const line = lineBuffer.slice(0, newline);
          lineBuffer = lineBuffer.slice(newline + 1);
          captureHostedSmokeRecord(smokeCapture, line);
          if (smokeCapture.smoke) smokeResult = smokeCapture.smoke;
        }
        if (lineBuffer.length > 64_000) lineBuffer = "";
      });
      stream.on("end", () => {
        if (lineBuffer.trim()) {
          captureHostedSmokeRecord(smokeCapture, lineBuffer);
          if (smokeCapture.smoke) smokeResult = smokeCapture.smoke;
        }
      });
    };
    readSmoke(smoke.stdout);
    readSmoke(smoke.stderr);
    smokeTimeout = setTimeout(() => { timedOut = true; smoke?.kill("SIGTERM"); }, smokeMaximumMs);
    const result = await childResult(smoke);
    clearTimeout(smokeTimeout);
    smokeTimeout = null;
    if (timedOut) throw new Error("Staging Hosted Smoke exceeded its fixed 180/210-second lifecycle bounds.");
    if (result.code !== 0) throw new Error("Staging Hosted Smoke or its automatic room closure failed.");
    if (!smokeResult || smokeResult.closureEvidence?.closure !== "closed"
      || smokeResult.closureEvidence.runtimeIdle !== true || smokeResult.closureEvidence.pendingWorkCount !== 0
      || smokeResult.closureEvidence.claimedWorkCount !== 0 || smokeResult.closureEvidence.leaseActive !== false
      || smokeResult.closureEvidence.alarmCleared !== true) {
      throw new Error("Staging Hosted Smoke did not return verified room-specific closure evidence.");
    }
    const postSetupStartToPlayingMs = smokeResult.phaseTiming?.postSetupStartToPlayingMs;
    if (!Number.isSafeInteger(postSetupStartToPlayingMs) || postSetupStartToPlayingMs < 0) {
      throw new Error("Staging Hosted Smoke did not return the same-origin post-setup start-response-to-Playing interval.");
    }
    console.log(`Post-setup start response to first Playing wall time: ${postSetupStartToPlayingMs}ms`);
    const smokeRoomId = smokeCapture.roomId;
    if (!smokeRoomId || smokeResult.roomId !== smokeRoomId) {
      throw new Error("Hosted Smoke did not report one consistent immutable room UUID for timing isolation.");
    }
    const timings = summarizeBotRuntimeTimings(events, { roomId: smokeRoomId });
    if (timings.roomFilter !== smokeRoomId.toLowerCase()) {
      throw new Error("Hosted timing evidence did not retain its exact room UUID filter.");
    }
    if (timings.heroSelections.length !== 4) {
      throw new Error(`Expected four measured real Hero selections in smoke room ${smokeRoomId}; observed ${timings.heroSelections.length}.`);
    }
    if (timings.incomplete.length !== 0 || timings.heroSelections.some((selection) =>
      selection.priorHeroCommitToEligibilityMs === null || selection.workConsumedMs === null
      || selection.successorScheduleMs === null || selection.doCompletionMs === null)) {
      throw new Error(`The room-scoped Hero trace is incomplete across eligibility, consumption, successor scheduling, or Durable Object completion: ${JSON.stringify({ incomplete: timings.incomplete, selections: timings.heroSelections.map(({ seat, priorHeroCommitToEligibilityMs, workConsumedMs, successorScheduleMs, doCompletionMs }) => ({ seat, priorHeroCommitToEligibilityMs, workConsumedMs, successorScheduleMs, doCompletionMs })) })}`);
    }
    if (timings.intervals.intentionalDelay.samples !== 4
      || timings.heroSelections.some((selection) => selection.intentionalDelayMs !== 1_000)) {
      throw new Error("The Staging trace does not prove four durable one-second Hero delays.");
    }
  } catch (error) {
    primaryFailure = error;
    throw error;
  } finally {
    if (smokeTimeout) clearTimeout(smokeTimeout);
    await stopChild(smoke);
    await stopChild(tail);
    const timings = smokeCapture.roomId
      ? summarizeBotRuntimeTimings(events, { roomId: smokeCapture.roomId })
      : summarizeBotRuntimeTimings([]);
    const tailCapture = timingTail.snapshot();
    const evidence = createStagingHostedSmokeEvidence({ sourceSha, deployment, capture: smokeCapture, timings, tailCapture });
    evidence.smokeRun = Number(evidenceRun);
    await mkdir(evidenceDir, { recursive: true });
    try {
      await writeFile(timingPath, `${JSON.stringify(evidence, null, 2)}\n`);
      console.log(`Sanitized Staging timing and smoke evidence (pass/failure): ${timingPath}`);
      console.log(`Hero selection wall timing: ${JSON.stringify(timings.heroChoiceCreateToCanonicalWrite)}; Worker version=${deployment.versionId}`);
      console.log(`Sanitized Wrangler tail record counts: ${JSON.stringify(tailCapture)}`);
    } catch {
      evidenceWriteFailed = true;
      console.error("Could not persist the sanitized Staging smoke evidence artifact.");
    }
    if (tailError.includes("Error:")) console.warn("Cloudflare tail emitted a bounded diagnostic warning; raw tail output was discarded.");
  }
  if (evidenceWriteFailed && !primaryFailure) throw new Error("Could not persist required sanitized Staging smoke evidence.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "AI Staging Hosted Smoke failed.");
  process.exitCode = 1;
});
