import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { hasKnownProxyDisconnect, shouldRestartAfterKnownProxyDisconnect } from "./wrangler-worker-restart-policy.mjs";
import { computeWorkerLogWindow, formatWranglerWorkerExitDiagnostic, MAX_WORKER_LOG_TAIL_BYTES } from "./wrangler-worker-exit-diagnostics.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const wranglerCli = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const workerConfig = JSON.parse(readFileSync(join(root, "dist/server/wrangler.json"), "utf8"));
const localDatabaseName = workerConfig.d1_databases?.[0]?.database_name;
if (typeof localDatabaseName !== "string" || !localDatabaseName) {
  throw new Error("Browser Worker config must declare its local D1 database name.");
}
const botDemoOverride = process.env.BROWSER_BOT_DEMO_ENABLED;
if (botDemoOverride !== undefined && botDemoOverride !== "true" && botDemoOverride !== "false") {
  throw new Error("BROWSER_BOT_DEMO_ENABLED must be true or false when set.");
}
const statePath = mkdtempSync(join(tmpdir(), "wtk-browser-worker-"));
const migration = spawnSync(process.execPath, [wranglerCli, "d1", "migrations", "apply", localDatabaseName, "--local", "--persist-to", statePath, "-c", "dist/server/wrangler.json"], { cwd: root, stdio: "inherit" });
if (migration.status !== 0) {
  rmSync(statePath, { recursive: true, force: true });
  process.exit(migration.status ?? 1);
}

const workerLogPath = join(root, ".wrangler", "browser-worker.log");
let worker = null;
let shuttingDown = false;

function startWorker() {
  const localVariables = ["--var", "WTK_TEST_CAPABILITIES:1"];
  if (botDemoOverride !== undefined) localVariables.push("--var", `BOT_DEMO_ENABLED:${botDemoOverride}`);
  worker = spawn(process.execPath, [wranglerCli, "dev", "-c", "dist/server/wrangler.json", "--assets", "dist/client", "--port", "3137", "--inspector-port", "9137", "--local", "--persist-to", statePath, ...localVariables, "--show-interactive-dev-session=false"], {
    cwd: root,
    env: { ...process.env, GAME_TEST_STATE_PATH: statePath, WRANGLER_LOG_PATH: workerLogPath },
    stdio: "inherit",
  });
  worker.on("error", (error) => console.error(`[browser-worker] Failed to start Wrangler: ${error.stack ?? error.message}`));
  return worker;
}

function workerLogSize() {
  try { return statSync(workerLogPath).size; }
  catch { return 0; }
}

function inspectWorkerLogFile() {
  try {
    const stats = statSync(workerLogPath);
    return {
      present: true,
      readable: true,
      size: stats.size,
      identity: `${stats.dev}:${stats.ino}`,
    };
  } catch (error) {
    return {
      present: error?.code === "ENOENT" ? false : null,
      readable: false,
      size: 0,
      identity: null,
    };
  }
}

function readWorkerLogFrom(offset) {
  try {
    const log = readFileSync(workerLogPath);
    return log.subarray(offset <= log.length ? offset : 0).toString("utf8");
  } catch { return ""; }
}

function readCurrentWorkerLog(baseline, readyOffsetBytes) {
  const current = inspectWorkerLogFile();
  const identityChanged = Boolean(baseline.identity && current.identity && baseline.identity !== current.identity);
  const window = computeWorkerLogWindow({
    baselineBytes: baseline.size,
    currentBytes: current.size,
    fileIdentityChanged: identityChanged,
    maxBytes: MAX_WORKER_LOG_TAIL_BYTES,
  });
  const metadata = {
    filePresent: current.present,
    fileReadable: false,
    baselineOffsetBytes: baseline.size,
    readyOffsetBytes,
    currentByteCount: current.size,
    processStartOffsetBytes: window.processStartOffsetBytes,
    capturedOffsetBytes: window.readOffsetBytes,
    capturedByteCount: 0,
    logTruncated: window.truncated,
    emptyCurrentProcessLog: window.empty,
  };
  if (current.present !== true) return { logText: "", ...metadata };

  let descriptor;
  try {
    descriptor = openSync(workerLogPath, "r");
    const bytes = Buffer.alloc(window.readLengthBytes);
    const capturedByteCount = window.readLengthBytes === 0
      ? 0
      : readSync(descriptor, bytes, 0, window.readLengthBytes, window.readOffsetBytes);
    metadata.fileReadable = true;
    metadata.capturedByteCount = capturedByteCount;
    metadata.logTruncated = window.truncated || capturedByteCount < window.readLengthBytes;
    metadata.emptyCurrentProcessLog = window.empty || capturedByteCount === 0;
    return { logText: bytes.subarray(0, capturedByteCount).toString("utf8"), ...metadata };
  } catch {
    return { logText: "", ...metadata, fileReadable: false };
  } finally {
    if (descriptor !== undefined) {
      try { closeSync(descriptor); }
      catch { /* Best-effort diagnostics must not replace the original Worker exit. */ }
    }
  }
}

async function waitForWorker(currentWorker) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (currentWorker.exitCode !== null || currentWorker.signalCode !== null) return false;
    try {
      if ((await fetch("http://127.0.0.1:3137/")).ok) return true;
    } catch {
      // Wrangler is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  currentWorker.kill("SIGTERM");
  throw new Error("Timed out waiting for the browser test Worker.");
}

async function runWorkerUntilExit({ processGeneration, restartCount }) {
  const processStartedAt = Date.now();
  const logBaseline = inspectWorkerLogFile();
  const currentWorker = startWorker();
  const exited = new Promise((resolve) => currentWorker.once("exit", (code, signal) => resolve({ code, signal })));
  const ready = await waitForWorker(currentWorker);
  const readyOffsetBytes = ready ? workerLogSize() : null;
  const exit = await exited;
  const policyLogOffset = readyOffsetBytes ?? 0;
  const log = readWorkerLogFrom(policyLogOffset);
  const diagnosticLog = readCurrentWorkerLog(logBaseline, readyOffsetBytes);
  return {
    ...exit,
    wasReady: ready,
    log,
    diagnosticLog,
    elapsedRuntimeMs: Math.max(0, Date.now() - processStartedAt),
    processGeneration,
    restartCount,
  };
}

async function superviseWorker() {
  let restartCount = 0;
  let processGeneration = 0;
  while (!shuttingDown) {
    processGeneration += 1;
    const result = await runWorkerUntilExit({ processGeneration, restartCount });
    if (shuttingDown) return;
    // The browser CI job timeout bounds recovery from Wrangler's known client-abort fault.
    if (process.env.CI && shouldRestartAfterKnownProxyDisconnect(result)) {
      restartCount += 1;
      console.error(`[browser-worker] Restarting Wrangler after known ProxyWorker network disconnect (restart ${restartCount}).`);
      continue;
    }
    const knownProxyDisconnect = hasKnownProxyDisconnect(result.log);
    const failureContext = knownProxyDisconnect
      ? ` after the known ProxyWorker network disconnect; restarts attempted: ${restartCount}`
      : "";
    const diagnostic = formatWranglerWorkerExitDiagnostic({
      logText: result.diagnosticLog.logText,
      logFilePresent: result.diagnosticLog.filePresent,
      logFileReadable: result.diagnosticLog.fileReadable,
      baselineOffsetBytes: result.diagnosticLog.baselineOffsetBytes,
      readyOffsetBytes: result.diagnosticLog.readyOffsetBytes,
      currentByteCount: result.diagnosticLog.currentByteCount,
      processStartOffsetBytes: result.diagnosticLog.processStartOffsetBytes,
      capturedOffsetBytes: result.diagnosticLog.capturedOffsetBytes,
      capturedByteCount: result.diagnosticLog.capturedByteCount,
      logTruncated: result.diagnosticLog.logTruncated,
      emptyCurrentProcessLog: result.diagnosticLog.emptyCurrentProcessLog,
      wasReady: result.wasReady,
      elapsedRuntimeMs: result.elapsedRuntimeMs,
      exitCode: result.code,
      exitSignal: result.signal,
      restartCount: result.restartCount,
      processGeneration: result.processGeneration,
      knownProxyLogMatch: hasKnownProxyDisconnect(result.log),
      ciRestartEnabled: Boolean(process.env.CI),
      restartEligible: shouldRestartAfterKnownProxyDisconnect(result),
    });
    console.error(`[browser-worker-diagnostic] ${diagnostic}`);
    console.error(`[browser-worker] Wrangler exited unexpectedly${failureContext} (code=${result.code ?? "null"}, signal=${result.signal ?? "none"}).`);
    process.exitCode = 1;
    return;
  }
}

function stop(signal = "SIGTERM") {
  shuttingDown = true;
  if (worker?.exitCode === null && worker.signalCode === null) worker.kill(signal);
  rmSync(statePath, { recursive: true, force: true });
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("exit", () => { if (worker?.exitCode === null && worker.signalCode === null) worker.kill("SIGTERM"); rmSync(statePath, { recursive: true, force: true }); });
await superviseWorker();
