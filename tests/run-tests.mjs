import { spawn } from "node:child_process";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readdirSync } from "node:fs";
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseTestTimings } from "./test-timing.mjs";
import { parseBotRuntimeTimingLines, parseLocalC07Failure, summarizeBotRuntimeTimings,
  summarizeLocalC07FailureTimings } from "./bot-runtime-timing.mjs";
import { createLocalWorkerConfig, resolveLocalWorkerProfile } from "./local-worker-config.mjs";

const wranglerCli = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const profile = resolveLocalWorkerProfile(process.env);
if (profile === "browser") throw new Error("tests/run-tests.mjs accepts only the legacy-api or bot-runtime profile.");
const localWorker = createLocalWorkerConfig({ profile, sourceEnv: process.env });
const { configPath: apiTestWranglerConfigPath, statePath: testStatePath, databaseName: d1DatabaseName } = localWorker;
const localEnv = { ...localWorker.environment, GAME_TEST_STATE_PATH: testStatePath };
const port = Number(localEnv.GAME_TEST_PORT ?? 3137);
const inspectorPort = Number(localEnv.GAME_TEST_INSPECTOR_PORT ?? (port + 6000));
const url = localEnv.GAME_TEST_URL ?? `http://localhost:${port}`;
const botRuntimeMode = profile === "bot-runtime";
let server = null;
let output = "";

function targetCardIssueEventsFromLogs(text) {
  const events = [];
  const visit = (value, depth = 0) => {
    if (depth > 4 || value == null) return;
    if (typeof value === "string") {
      try { visit(JSON.parse(value), depth + 1); return; } catch { /* Wrangler may prefix the JSON log record. */ }
      const start = value.indexOf('{"component":"bot_game_issue"');
      if (start >= 0) {
        try { visit(JSON.parse(value.slice(start)), depth + 1); } catch { /* Ignore non-JSON server output. */ }
      }
      return;
    }
    if (typeof value !== "object" || Array.isArray(value)) return;
    if (value.component === "bot_game_issue" && value.event === "target_card_lifecycle") events.push(value);
    for (const key of ["message", "log", "payload"]) if (key in value) visit(value[key], depth + 1);
  };
  for (const line of text.split(/\r?\n/)) visit(line);
  return events;
}
const discoveredApiTestFiles = readdirSync(new URL("./api/", import.meta.url))
  .filter((file) => file.endsWith(".test.mjs"))
  .sort()
  .map((file) => `tests/api/${file}`);
const requestedApiTestFiles = localEnv.GAME_TEST_FILES?.split(",").filter(Boolean);
const apiTestFiles = requestedApiTestFiles?.length ? requestedApiTestFiles : discoveredApiTestFiles;
const workerRestartOptIn = process.env.GAME_TEST_ENABLE_WORKER_RESTART_CONTROL;
const workerRestartTestNames = new Set([
  "FND-PORT-04B2 protected lethal Dauntless preserves the paid Discard handoff",
  "FND-PORT-03F2A protected Axe of Insanity resolves real draws and dying HP loss",
  "FND-PORT-04B1 PROTECTED: excess hand discard resumes the next living turn after same-store restart",
  "FND-PORT-02D2B PROTECTED: lethal Self Sacrifice resolves real rescue or defeat without a second cost",
  "FND-PORT-03A W07 ACK survives same-store Worker restart and deadline Alarm",
  "FND-PORT-03D1 protected Bumper Harvest resolves real Negation and choices",
  "FND-PORT-03D4B protected Luoshen repeats after real Judgement replacement",
  "FND-PORT-02D2A PROTECTED: Lu Xun running phase resume recovers after same-store restart",
  "FND-PORT-02D2A PROTECTED: Lu Xun committed W06 recovers after same-store restart",
  "FND-PORT-02D2A PROTECTED: Lu Xun optional W05 wait survives same-store restart",
]);
const workerRestartControlEnabled = workerRestartOptIn === "1";
const ciEnvironment = [process.env.CI, process.env.GITHUB_ACTIONS].some((value) =>
  typeof value === "string" && value !== "" && !["false", "0"].includes(value.toLowerCase()));
if (workerRestartOptIn !== undefined && workerRestartOptIn !== "1") {
  localWorker.cleanup();
  throw new Error("GAME_TEST_ENABLE_WORKER_RESTART_CONTROL must be omitted or exactly 1.");
}
if (workerRestartControlEnabled && (profile !== "bot-runtime" || ciEnvironment
  || apiTestFiles.length !== 1 || !(apiTestFiles[0] === "tests/api/concurrency.test.mjs"
    || apiTestFiles[0] === "tests/api/equipment.test.mjs"
      && ["FND-PORT-04B1 PROTECTED: excess hand discard resumes the next living turn after same-store restart",
        "FND-PORT-02D2B PROTECTED: lethal Self Sacrifice resolves real rescue or defeat without a second cost"].includes(localEnv.GAME_TEST_NAME_PATTERN)
    || apiTestFiles[0] === "tests/api/stratagems.test.mjs"
      && [ "FND-PORT-03D1 protected Bumper Harvest resolves real Negation and choices",
        "FND-PORT-03D4B protected Luoshen repeats after real Judgement replacement" ].includes(localEnv.GAME_TEST_NAME_PATTERN))
  || !workerRestartTestNames.has(localEnv.GAME_TEST_NAME_PATTERN))) {
  localWorker.cleanup();
  throw new Error("The authenticated Worker restart control is restricted to the one named local bot-runtime test.");
}

console.log(`[api-test-config] profile=${profile} worker=${localWorker.config.name} d1=${d1DatabaseName} migration=${localWorker.migrationRelativePath} local=true`);
console.log(`[api-test-files] count=${apiTestFiles.length}`);
for (const path of apiTestFiles) console.log(`[api-test-file] ${path}`);

// All profiles apply the Production migration chain only to an isolated local D1.
const migration = spawnSync(process.execPath, [wranglerCli, "d1", "migrations", "apply", d1DatabaseName,
  ...localWorker.localFlags, "-c", apiTestWranglerConfigPath], { cwd: new URL("../", import.meta.url), env: localEnv, encoding: "utf8" });
if (migration.status !== 0) {
  localWorker.cleanup();
  throw new Error(`Failed to initialize local D1 for tests.\n${migration.stdout}\n${migration.stderr}`);
}

const wranglerArgs = [wranglerCli, "dev", "-c", apiTestWranglerConfigPath, "--assets", "dist/client",
  "--port", String(port), "--inspector-port", String(inspectorPort), ...localWorker.localFlags,
  "--show-interactive-dev-session=false"];
let workerGeneration = 0;
let workerIdentity = null;
let restartCount = 0;
let restartInFlight = false;
let restartControlServer = null;
let restartControlToken = null;
let initialPersistPath = null;

function startTestWorker() {
  const child = spawn(process.execPath, wranglerArgs, { cwd: new URL("../", import.meta.url), env: localEnv, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  workerGeneration += 1;
  workerIdentity = `${child.pid}:${workerGeneration}:${randomUUID()}`;
  return child;
}

async function waitForWorkerClose(child, timeoutMs) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    const onClose = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => {
      child.off("close", onClose);
      reject(new Error("Timed out waiting for the local Wrangler process to close."));
    }, timeoutMs);
    child.once("close", onClose);
  });
}

async function stopTestWorker(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const gracefulClose = waitForWorkerClose(child, 15_000);
  child.kill("SIGTERM");
  try { await gracefulClose; }
  catch {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const forcedClose = waitForWorkerClose(child, 5_000);
    child.kill("SIGKILL");
    await forcedClose;
  }
}

server = startTestWorker();

async function waitForServer(child = server) {
  if (!child) return;
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Test server stopped early.\n${output}`);
    try { if ((await fetch(url)).ok) return; } catch { /* Server is still starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for the test server.\n${output}`);
}

function isLoopbackAddress(address) {
  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
}

function respondControl(response, status, value) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

async function startWorkerRestartControl() {
  restartControlToken = randomBytes(32).toString("hex");
  const persistArgumentIndex = wranglerArgs.indexOf("--persist-to");
  initialPersistPath = persistArgumentIndex >= 0 ? wranglerArgs[persistArgumentIndex + 1] ?? null : null;
  restartControlServer = createServer((request, response) => {
    void (async () => {
      if (!isLoopbackAddress(request.socket.remoteAddress) || request.method !== "POST"
        || request.url !== "/__codex_test/restart-worker") {
        respondControl(response, 404, { state: "unavailable" });
        request.resume();
        return;
      }
      const authorization = request.headers.authorization ?? "";
      const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      const suppliedBytes = Buffer.from(supplied);
      const expectedBytes = Buffer.from(restartControlToken);
      if (suppliedBytes.length !== expectedBytes.length || !timingSafeEqual(suppliedBytes, expectedBytes)) {
        respondControl(response, 403, { state: "unauthorized" });
        request.resume();
        return;
      }
      if (request.headers["transfer-encoding"] || request.headers["content-length"]
        && request.headers["content-length"] !== "0") {
        respondControl(response, 400, { state: "invalid_request" });
        request.resume();
        return;
      }
      if (restartCount !== 0 || restartInFlight || !server) {
        respondControl(response, 409, { state: "restart_unavailable" });
        request.resume();
        return;
      }
      restartInFlight = true;
      request.resume();
      const previous = { generation: workerGeneration, identity: workerIdentity, pid: server.pid };
      try {
        const old = server;
        await stopTestWorker(old);
        server = startTestWorker();
        await waitForServer(server);
        restartCount += 1;
        const currentPersistArgumentIndex = wranglerArgs.indexOf("--persist-to");
        const currentPersistPath = currentPersistArgumentIndex >= 0
          ? wranglerArgs[currentPersistArgumentIndex + 1] ?? null : null;
        respondControl(response, 200, { state: "restarted", previousGeneration: previous.generation,
          previousIdentity: previous.identity, previousPid: previous.pid, generation: workerGeneration,
          identity: workerIdentity, pid: server.pid,
          persistPathStable: initialPersistPath !== null && currentPersistPath === initialPersistPath });
      } catch {
        respondControl(response, 503, { state: "worker_restart_failed" });
      } finally {
        restartInFlight = false;
      }
    })().catch(() => {
      if (!response.headersSent) respondControl(response, 500, { state: "control_error" });
      else response.destroy();
    });
  });
  await new Promise((resolve, reject) => {
    restartControlServer.once("error", reject);
    restartControlServer.listen(0, "127.0.0.1", resolve);
  });
  const address = restartControlServer.address();
  if (!address || typeof address === "string") throw new Error("The loopback restart control did not bind an ephemeral TCP port.");
  return `http://127.0.0.1:${address.port}/__codex_test/restart-worker`;
}

async function closeWorkerRestartControl() {
  if (!restartControlServer) return;
  const control = restartControlServer;
  restartControlServer = null;
  await new Promise((resolve) => control.close(resolve));
  restartControlToken = null;
}

try {
  await waitForServer();
  if (botRuntimeMode && localEnv.GAME_TEST_BOT_FLAGS_VARIANT) {
    const expectedFlags = localEnv.GAME_TEST_BOT_FLAGS_VARIANT === "bot-demo-disabled"
      ? { botDemo: "false", testMode: "true" }
      : localEnv.GAME_TEST_BOT_FLAGS_VARIANT === "bot-test-mode-disabled"
        ? { botDemo: "true", testMode: "false" } : null;
    if (!expectedFlags || localWorker.config.vars.BOT_DEMO_ENABLED !== expectedFlags.botDemo
      || localWorker.config.vars.BOT_TEST_MODE_ENABLED !== expectedFlags.testMode
      || localWorker.config.vars.WTK_TEST_CAPABILITIES !== "0") {
      throw new Error("The bot-runtime flags-negative profile does not match its declared feature flags.");
    }
    // The generated local config has already verified local D1, DO, Queue and
    // DLQ bindings. The read-only __test capability endpoint is intentionally
    // unavailable because this profile disables test capabilities so the real
    // BOT_TEST_MODE_ENABLED flag controls the route guard.
    console.log(`[api-test-worker-flags] variant=${localEnv.GAME_TEST_BOT_FLAGS_VARIANT} bot-demo=${expectedFlags.botDemo} test-mode=${expectedFlags.testMode} test-capabilities=disabled bindings=verified-local`);
  } else if (botRuntimeMode) {
    const response = await fetch(`${url}/__test/bot-runtime-capabilities`);
    const capabilities = await response.json().catch(() => null);
    if (!response.ok || capabilities?.d1 !== true || capabilities?.queue !== true
      || capabilities?.durableObject !== true || capabilities?.legacySchedulerEnabled !== false) {
      throw new Error(`Bot runtime bindings are absent or a legacy fallback is selected: ${JSON.stringify(capabilities)}`);
    }
  }
  console.log("[api-test-worker] ready");
  const workerRestartControlUrl = workerRestartControlEnabled ? await startWorkerRestartControl() : null;
  const startedAt = performance.now();
  const testArgs = ["--import", "tsx", "--test", "--test-concurrency=1"];
  if (localEnv.GAME_TEST_NAME_PATTERN) testArgs.push(`--test-name-pattern=${localEnv.GAME_TEST_NAME_PATTERN}`);
  testArgs.push(...apiTestFiles);
  const testEnv = { ...localEnv, GAME_TEST_URL: url, GAME_TEST_STATE_PATH: testStatePath,
    ...(workerRestartControlUrl ? {
      GAME_TEST_WORKER_RESTART_CONTROL_URL: workerRestartControlUrl,
      GAME_TEST_WORKER_RESTART_CONTROL_TOKEN: restartControlToken,
      GAME_TEST_WORKER_RESTART_GENERATION: String(workerGeneration),
      GAME_TEST_WORKER_RESTART_IDENTITY: workerIdentity,
    } : {}) };
  const tests = spawn(process.execPath, testArgs, { cwd: new URL("../", import.meta.url), env: testEnv, stdio: ["ignore", "pipe", "pipe"] });
  let testOutput = "";
  for (const stream of [tests.stdout, tests.stderr]) stream.on("data", (chunk) => { const text = chunk.toString(); testOutput += text; process.stdout.write(text); });
  process.exitCode = await new Promise((resolve) => tests.on("exit", resolve)) ?? 1;
  const durationMs = performance.now() - startedAt;
  const timings = parseTestTimings(testOutput).sort((a, b) => b.duration - a.duration);
  const summaryValue = (label) => Number(testOutput.match(new RegExp(`^\\s*(?:#|ℹ)\\s+${label}\\s+(\\d+)\\s*$`, "m"))?.[1] ?? 0);
  if (botRuntimeMode && localEnv.GAME_TEST_EXPECT_TARGET_CARD_ISSUE_LOGS === "true") {
    const records = targetCardIssueEventsFromLogs(output);
    const operations = new Map();
    for (const record of records) {
      if (record.effect !== "burning_bridges" || typeof record.operationRef !== "string") continue;
      if (!operations.has(record.operationRef)) operations.set(record.operationRef, new Set());
      operations.get(record.operationRef).add(record.stage);
    }
    const required = ["opened", "work_scheduled", "alarm_fired", "queue_send_started", "queue_published",
      "queue_claimed", "work_claimed", "dispatch_started", "decision_evaluated", "dispatch_completed",
      "work_consumed", "settlement_committed", "successor_scheduled"];
    const complete = [...operations.values()].find((stages) => required.every((stage) => stages.has(stage)));
    if (!complete) {
      const observed = [...new Set([...operations.values()].flatMap((stages) => [...stages]))].sort();
      const missing = required.filter((stage) => !observed.includes(stage));
      process.stderr.write(`[target-card-issue-log] incomplete lifecycle; missing=${missing.join(",")}; observed=${observed.join(",")}\n`);
      process.exitCode = 1;
    } else {
      console.log(`[target-card-issue-log] complete lifecycle stages=${required.length}; correlation=opaque; private-data=excluded`);
    }
  }
  console.log(`[api-test-summary] tests=${summaryValue("tests")} pass=${summaryValue("pass")} fail=${summaryValue("fail")} skipped=${summaryValue("skipped")} todo=${summaryValue("todo")}`);
  console.log(`\nTiming: API tests=${summaryValue("tests")}, duration=${(durationMs / 1000).toFixed(2)}s, files=${apiTestFiles.length}, profile=${profile}`);
  console.log("Top 10 slowest API tests:");
  for (const entry of timings.slice(0, 10)) console.log(`  ${(entry.duration / 1000).toFixed(2)}s  ${entry.name}`);
  if (botRuntimeMode && process.exitCode !== 0) {
    const failure = parseLocalC07Failure(testOutput);
    if (failure) {
      const summary = summarizeLocalC07FailureTimings(parseBotRuntimeTimingLines(output), failure.trace);
      console.log(`C07 local deadline timing evidence: ${JSON.stringify(summary)}`);
    }
  }
  if (botRuntimeMode && localEnv.GAME_TEST_BOT_TIMING_SUMMARY === "true") {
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
    const expectedHeroes = Number(localEnv.GAME_TEST_BOT_TIMING_EXPECT_HEROES ?? 0);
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
  await closeWorkerRestartControl();
  if (workerRestartControlEnabled) await stopTestWorker(server);
  else server?.kill("SIGTERM");
  localWorker.cleanup();
}

// Cloudflare's development server can leave worker handles alive in CI. Exit
// explicitly, but preserve the test result instead of masking failures.
process.exit(process.exitCode ?? 0);
