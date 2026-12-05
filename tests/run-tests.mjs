import { spawn } from "node:child_process";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parseTestTimings } from "./test-timing.mjs";
import { parseBotRuntimeTimingLines, summarizeBotRuntimeTimings } from "./bot-runtime-timing.mjs";

const port = Number(process.env.GAME_TEST_PORT ?? 3137);
const inspectorPort = Number(process.env.GAME_TEST_INSPECTOR_PORT ?? (port + 6000));
const url = process.env.GAME_TEST_URL ?? `http://localhost:${port}`;
const wranglerCli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const wranglerConfigPath = resolve(new URL("../dist/server/wrangler.json", import.meta.url).pathname);
const wranglerConfig = JSON.parse(readFileSync(wranglerConfigPath, "utf8"));
const botRuntimeMode = process.env.GAME_TEST_AI_STAGING_RUNTIME === "1";
const d1DatabaseName = wranglerConfig.d1_databases?.[0]?.database_name;
if (typeof d1DatabaseName !== "string" || !d1DatabaseName) throw new Error("The built Worker must have one named local D1 binding.");
if (botRuntimeMode) {
  const queue = wranglerConfig.queues?.producers?.find((entry) => entry?.binding === "BOT_CONTINUATIONS");
  const consumer = wranglerConfig.queues?.consumers?.find((entry) => entry?.queue === queue?.queue);
  const durable = wranglerConfig.durable_objects?.bindings?.find((entry) => entry?.name === "BOT_PROGRESS_DO");
  if (wranglerConfig.targetEnvironment !== "ai-staging"
    || wranglerConfig.name !== "three-kingdoms-ai-staging"
    || d1DatabaseName !== "three-kingdoms-ai-staging-db"
    || d1DatabaseName === "three-kingdoms-db"
    || queue?.queue !== "three-kingdoms-ai-staging-bot-progress"
    || !consumer || consumer.max_batch_size !== 1
    || durable?.class_name !== "BotProgressAlarm"
    || !wranglerConfig.migrations?.some((migration) => migration?.new_sqlite_classes?.includes("BotProgressAlarm"))) {
    throw new Error("Bot runtime tests require the built isolated AI Staging Worker, D1, Queue and Durable Object bindings.");
  }
}
let server = null;
let output = "";
const testStatePath = mkdtempSync(join(tmpdir(), "three-kingdoms-test-state-"));
const apiTestWranglerConfigPath = botRuntimeMode ? wranglerConfigPath
  : join(dirname(wranglerConfigPath), `wrangler.api-test-${process.pid}.json`);
if (!botRuntimeMode) {
  // The ordinary API suite exercises the legacy scheduler with test-only
  // capabilities. Keep Production's generated Worker config intact, while
  // omitting its Bot runtime bindings from this local-only harness. The
  // dedicated Bot runtime shard loads the isolated Staging config instead.
  const apiTestConfig = structuredClone(wranglerConfig);
  delete apiTestConfig.durable_objects;
  delete apiTestConfig.queues;
  delete apiTestConfig.migrations;
  writeFileSync(apiTestWranglerConfigPath, `${JSON.stringify(apiTestConfig, null, 2)}\n`);
}
const discoveredApiTestFiles = readdirSync(new URL("./api/", import.meta.url))
  .filter((file) => file.endsWith(".test.mjs"))
  .sort()
  .map((file) => `tests/api/${file}`);
const requestedApiTestFiles = process.env.GAME_TEST_FILES?.split(",").filter(Boolean);
const apiTestFiles = requestedApiTestFiles?.length ? requestedApiTestFiles : discoveredApiTestFiles;

// Apply the same tracked migrations the production deploy uses before the API
// suite creates a room. Every run gets a fresh OS temp directory and never
// touches a developer's persistent .wrangler database.
const localEnv = { ...process.env };
for (const key of ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "CF_API_TOKEN", "CF_ACCOUNT_ID"]) delete localEnv[key];
const migration = spawnSync(process.execPath, [wranglerCli, "d1", "migrations", "apply", d1DatabaseName, "--local", "--persist-to", testStatePath, "-c", apiTestWranglerConfigPath], { cwd: new URL("../", import.meta.url), env: localEnv, encoding: "utf8" });
if (migration.status !== 0) {
  rmSync(testStatePath, { recursive: true, force: true });
  if (!botRuntimeMode) rmSync(apiTestWranglerConfigPath, { force: true });
  throw new Error(`Failed to initialize local D1 for tests.\n${migration.stdout}\n${migration.stderr}`);
}

const wranglerArgs = [wranglerCli, "dev", "-c", apiTestWranglerConfigPath, "--assets", "dist/client", "--port", String(port), "--inspector-port", String(inspectorPort), "--local", "--persist-to", testStatePath, "--var", "WTK_TEST_CAPABILITIES:1", "--var", "BOT_DEMO_ENABLED:true"];
if (process.env.GAME_TEST_BOT_FAST_PACING === "true") wranglerArgs.push("--var", "BOT_TEST_FAST_PACING:true");
if (process.env.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT === "true") wranglerArgs.push("--var", "BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT:true");
if (process.env.GAME_TEST_BOT_SCHEDULER_AUTOMATIC === "true") wranglerArgs.push("--var", "BOT_POSTWRITE_SCHEDULER_ENABLED:true");
if (/^[A-Za-z0-9_-]{1,64}$/.test(process.env.GAME_TEST_BOT_DECK_SEED ?? "")) {
  wranglerArgs.push("--var", `BOT_TEST_DECK_SEED:${process.env.GAME_TEST_BOT_DECK_SEED}`);
}
wranglerArgs.push("--var", "BOT_DIAGNOSTICS_ENABLED:true", "--show-interactive-dev-session=false");
server = spawn(process.execPath, wranglerArgs, { cwd: new URL("../", import.meta.url), env: { ...localEnv, GAME_TEST_STATE_PATH: testStatePath }, stdio: ["ignore", "pipe", "pipe"] });
server.stdout.on("data", (chunk) => { output += chunk; });
server.stderr.on("data", (chunk) => { output += chunk; });

async function waitForServer() {
  if (!server) return;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (server.exitCode !== null) throw new Error(`Test server stopped early.\n${output}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Server is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for the test server.\n${output}`);
}

try {
  await waitForServer();
  if (botRuntimeMode) {
    const response = await fetch(`${url}/__test/bot-runtime-capabilities`);
    const capabilities = await response.json().catch(() => null);
    if (!response.ok || capabilities?.d1 !== true || capabilities?.queue !== true
      || capabilities?.durableObject !== true || capabilities?.legacySchedulerEnabled !== false) {
      throw new Error(`Bot runtime bindings are absent or a legacy fallback is selected: ${JSON.stringify(capabilities)}`);
    }
  }
  console.log("[api-test-worker] ready");
  const startedAt = performance.now();
  const testArgs = ["--import", "tsx", "--test", "--test-concurrency=1"];
  if (process.env.GAME_TEST_NAME_PATTERN) testArgs.push(`--test-name-pattern=${process.env.GAME_TEST_NAME_PATTERN}`);
  testArgs.push(...apiTestFiles);
  const tests = spawn(process.execPath, testArgs, { cwd: new URL("../", import.meta.url), env: { ...localEnv, GAME_TEST_URL: url, GAME_TEST_STATE_PATH: testStatePath }, stdio: ["ignore", "pipe", "pipe"] });
  let testOutput = "";
  for (const stream of [tests.stdout, tests.stderr]) stream.on("data", (chunk) => { const text = chunk.toString(); testOutput += text; process.stdout.write(text); });
  process.exitCode = await new Promise((resolve) => tests.on("exit", resolve)) ?? 1;
  const durationMs = performance.now() - startedAt;
  const timings = parseTestTimings(testOutput).sort((a, b) => b.duration - a.duration);
  const testCount = Number(testOutput.match(/^\s*(?:#|ℹ)\s+tests\s+(\d+)\s*$/m)?.[1] ?? 0);
  console.log(`\nTiming: API tests=${testCount}, duration=${(durationMs / 1000).toFixed(2)}s, files=${apiTestFiles.length}`);
  console.log("Top 10 slowest API tests:");
  for (const entry of timings.slice(0, 10)) console.log(`  ${(entry.duration / 1000).toFixed(2)}s  ${entry.name}`);
  if (botRuntimeMode && process.env.GAME_TEST_BOT_TIMING_SUMMARY === "true") {
    const events = parseBotRuntimeTimingLines(output);
    const timingRoomIds = [...new Set(testOutput.split(/\r?\n/).flatMap((line) => {
      try {
        const value = JSON.parse(line.trim());
        return value?.event === "d83_normal_smoke_run" || value?.case === "F02-mixed-normal-pace"
          ? [value.roomId].filter((roomId) => typeof roomId === "string") : [];
      } catch { return []; }
    }))];
    const summaries = timingRoomIds.length
      ? timingRoomIds.map((roomId) => summarizeBotRuntimeTimings(events, { roomId }))
      : [summarizeBotRuntimeTimings(events)];
    for (const summary of summaries) console.log(`Bot runtime wall timing summary: ${JSON.stringify(summary)}`);
    const expectedHeroes = Number(process.env.GAME_TEST_BOT_TIMING_EXPECT_HEROES ?? 0);
    if (Number.isSafeInteger(expectedHeroes) && expectedHeroes > 0) {
      const expectedHeroesPerRoom = expectedHeroes / 2;
      const validProfile = timingRoomIds.length === 2 && summaries.length === 2 && summaries.every((summary) =>
        Number.isInteger(expectedHeroesPerRoom)
        && summary.heroSelections.length === expectedHeroesPerRoom
        && summary.intervals.intentionalDelay.samples === expectedHeroesPerRoom
        && summary.heroSelections.every((selection) => selection.intentionalDelayMs === 1_000)
        && summary.incomplete.length === 0);
      if (!validProfile) {
        process.stderr.write(`D83 expected two exact-room summaries with ${expectedHeroesPerRoom} complete one-second Hero timings each; observed roomIds=${timingRoomIds.length}, samples=${summaries.map(({ heroSelections }) => heroSelections.length).join(",")}.\n`);
        process.exitCode = 1;
      }
    }
  }
  if (process.exitCode !== 0) process.stderr.write(`\nTest server output:\n${output}\n`);
} finally {
  if (server) { try { await fetch(`${url}/__test/cleanup-capabilities`); } catch { /* The server may already have exited. */ } }
  server?.kill("SIGTERM");
  rmSync(testStatePath, { recursive: true, force: true });
  if (!botRuntimeMode) rmSync(apiTestWranglerConfigPath, { force: true });
}

// Cloudflare's development server can leave worker handles alive in CI. Exit
// explicitly, but preserve the test result instead of masking failures.
process.exit(process.exitCode ?? 0);
