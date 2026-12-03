import assert from "node:assert/strict";
import test from "node:test";
import { shouldRestartAfterKnownProxyDisconnect, shouldRetryApiShard } from "./browser/wrangler-worker-restart-policy.mjs";
import {
  computeWorkerLogWindow,
  formatWranglerWorkerExitDiagnostic,
  MAX_WORKER_DIAGNOSTIC_BYTES,
  MAX_WORKER_LOG_TAIL_BYTES,
} from "./browser/wrangler-worker-exit-diagnostics.mjs";

const proxyDisconnectLog = `Error in ProxyController: Error inside ProxyWorker\nError\n  cause: { message: 'Network connection lost.' }`;

test("restarts only a ready Wrangler Worker that exited on the known ProxyWorker disconnect", () => {
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: true, log: proxyDisconnectLog }), true);
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: true, log: "Error: application exception" }), false);
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 0, wasReady: true, log: proxyDisconnectLog }), false);
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: false, log: proxyDisconnectLog }), false);
});

test("retries repeated known ProxyWorker disconnects throughout one CI browser run", () => {
  for (const restartCount of [0, 1, 2, 3, 8, 32]) {
    assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: true, restartCount, log: proxyDisconnectLog }), true);
  }
});

test("retries an API shard once in CI only after a ready worker's known ProxyWorker disconnect", () => {
  const knownFailure = { code: 1, wasReady: true, log: proxyDisconnectLog, isCI: true, attempt: 1 };
  assert.equal(shouldRetryApiShard(knownFailure), true);
  assert.equal(shouldRetryApiShard({ ...knownFailure, attempt: 2 }), false);
  assert.equal(shouldRetryApiShard({ ...knownFailure, isCI: false }), false);
  assert.equal(shouldRetryApiShard({ ...knownFailure, wasReady: false }), false);
  assert.equal(shouldRetryApiShard({ ...knownFailure, log: "Error: application exception" }), false);
});

test("a later unrelated Wrangler error supersedes an earlier proxy disconnect", () => {
  const log = `${proxyDisconnectLog}\nError in RuntimeController: invalid worker configuration`;
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: true, restartCount: 0, log }), false);
});

function parseDiagnostic(overrides = {}) {
  const input = {
    logText: "",
    logFilePresent: true,
    logFileReadable: true,
    baselineOffsetBytes: 0,
    readyOffsetBytes: 0,
    currentByteCount: 0,
    processStartOffsetBytes: 0,
    capturedOffsetBytes: 0,
    capturedByteCount: 0,
    emptyCurrentProcessLog: true,
    wasReady: true,
    elapsedRuntimeMs: 500,
    exitCode: 1,
    exitSignal: null,
    restartCount: 0,
    processGeneration: 1,
    ...overrides,
  };
  if (typeof input.logText === "string" && input.logText.length > 0) {
    if (!Object.hasOwn(overrides, "currentByteCount")) input.currentByteCount = Buffer.byteLength(input.logText);
    if (!Object.hasOwn(overrides, "capturedByteCount")) input.capturedByteCount = Buffer.byteLength(input.logText);
    if (!Object.hasOwn(overrides, "emptyCurrentProcessLog")) input.emptyCurrentProcessLog = false;
  }
  return JSON.parse(formatWranglerWorkerExitDiagnostic(input));
}

test("diagnostic output distinguishes missing, unreadable and empty current-process logs", () => {
  const missing = parseDiagnostic({ logFilePresent: false, logFileReadable: false });
  assert.equal(missing.log.present, false);
  assert.equal(missing.log.readable, false);
  assert.equal(missing.evidence.status, "EMPTY");
  assert.equal(missing.process.exitCode, 1, "a missing diagnostic log cannot alter the original Worker exit");

  const unreadable = parseDiagnostic({ logFilePresent: true, logFileReadable: false });
  assert.equal(unreadable.log.present, true);
  assert.equal(unreadable.log.readable, false);
  assert.equal(unreadable.process.exitCode, 1, "an unreadable diagnostic log cannot alter the original Worker exit");

  const empty = parseDiagnostic({ logFilePresent: true, logFileReadable: true });
  assert.equal(empty.log.empty, true);
  assert.equal(empty.evidence.status, "EMPTY");
});

test("diagnostic reports the known proxy markers without deciding that they are transient", () => {
  const diagnostic = parseDiagnostic({ logText: proxyDisconnectLog, currentByteCount: Buffer.byteLength(proxyDisconnectLog) });
  assert.equal(diagnostic.evidence.knownProxyControllerMarker, true);
  assert.equal(diagnostic.evidence.networkDisconnectMarker, true);
  assert.equal(diagnostic.evidence.knownProxyPolicyMatch, true);
  assert.equal(diagnostic.policy.knownProxyLogMatch, false);
  assert.equal(Object.hasOwn(diagnostic, "transient"), false);
});

test("a later unrelated error is surfaced and the corrected policy fixture rejects restart", () => {
  const log = `${proxyDisconnectLog}\nError in RuntimeController: invalid worker configuration`;
  const diagnostic = parseDiagnostic({ logText: log, currentByteCount: Buffer.byteLength(log) });
  assert.equal(diagnostic.evidence.knownProxyControllerMarker, true);
  assert.equal(diagnostic.evidence.laterUnrelatedErrorMarker, true);
  assert.equal(diagnostic.evidence.knownProxyPolicyMatch, false);
  assert.equal(shouldRestartAfterKnownProxyDisconnect({ code: 1, wasReady: true, log }), false);
});

test("diagnostic keeps safe error categories and allowlisted first-party stack locations", () => {
  const log = "TypeError: Maximum call stack size exceeded\n    at render (file:///repo/app/page.tsx:3128:17)";
  const diagnostic = parseDiagnostic({ logText: log, currentByteCount: Buffer.byteLength(log) });
  assert.equal(diagnostic.evidence.errorClass, "TypeError");
  assert.equal(diagnostic.evidence.messageCategory, "MAXIMUM_CALL_STACK");
  assert.deepEqual(diagnostic.evidence.lastRelevant.location, { file: "page.tsx", line: 3128 });
  assert.equal(JSON.stringify(diagnostic).includes("file:///repo"), false);
});

test("diagnostic records known runtime codes and process signals", () => {
  const log = "Workerd failure: ENOMEM; out of memory";
  const diagnostic = parseDiagnostic({ logText: log, exitCode: null, exitSignal: "SIGABRT", currentByteCount: Buffer.byteLength(log) });
  assert.equal(diagnostic.evidence.dependency, "workerd");
  assert.equal(diagnostic.evidence.errorCode, "ENOMEM");
  assert.equal(diagnostic.evidence.messageCategory, "OUT_OF_MEMORY");
  assert.equal(diagnostic.process.exitCode, null);
  assert.equal(diagnostic.process.exitSignal, "SIGABRT");
});

test("bounded process log windows exclude prior generations and handle rotation, truncation and oversized tails", () => {
  const previousRun = Buffer.from("old-worker-log-");
  const currentRun = Buffer.from("TypeError: current worker");
  const appendedLog = Buffer.concat([previousRun, currentRun]);
  const appendedWindow = computeWorkerLogWindow({ baselineBytes: previousRun.length, currentBytes: appendedLog.length });
  assert.equal(appendedWindow.truncated, false);
  assert.equal(appendedLog.subarray(appendedWindow.readOffsetBytes, appendedWindow.readOffsetBytes + appendedWindow.readLengthBytes).toString(), "TypeError: current worker");

  const rotatedWindow = computeWorkerLogWindow({ baselineBytes: previousRun.length, currentBytes: currentRun.length, fileIdentityChanged: true });
  assert.equal(rotatedWindow.truncated, true);
  assert.equal(rotatedWindow.processStartOffsetBytes, 0);

  const truncatedWindow = computeWorkerLogWindow({ baselineBytes: previousRun.length, currentBytes: 4 });
  assert.equal(truncatedWindow.truncated, true);
  assert.equal(truncatedWindow.readOffsetBytes, 0);

  const oversizedWindow = computeWorkerLogWindow({ baselineBytes: 0, currentBytes: MAX_WORKER_LOG_TAIL_BYTES + 10_000 });
  assert.equal(oversizedWindow.readLengthBytes, MAX_WORKER_LOG_TAIL_BYTES);
  assert.equal(oversizedWindow.readOffsetBytes, 10_000);
});

test("diagnostic output never echoes unknown log payloads and stays under its byte budget", () => {
  const secrets = [
    "private-token-NEVER-PRINT",
    "room=PRIVATE-ROOM-CODE",
    "private-card-id-NEVER-PRINT",
    "hand=[PRIVATE-HAND-PAYLOAD]",
    "https://example.invalid/api?token=PRIVATE-TOKEN",
  ];
  const log = `${"oversized prefix ".repeat(20_000)}\nError: request failed ${secrets.join(" ")}\n    at handler (${secrets[4]}/worker-server.mjs:44:8)\n    payload: { ${secrets[3]} }`;
  const json = formatWranglerWorkerExitDiagnostic({ logText: log, exitCode: 1, wasReady: true });
  const diagnostic = JSON.parse(json);
  assert.equal(Buffer.byteLength(json, "utf8") <= MAX_WORKER_DIAGNOSTIC_BYTES, true);
  assert.equal(diagnostic.log.inputClippedToTailLimit, true);
  assert.equal(diagnostic.log.capturedByteCount <= MAX_WORKER_LOG_TAIL_BYTES, true);
  for (const secret of secrets) assert.equal(json.includes(secret), false);
  assert.equal(json.includes("oversized prefix"), false);
});

test("unclassified error lines produce a fingerprint, never the raw error message", () => {
  const log = "Error: private player name and unrecognized runtime failure";
  const diagnostic = parseDiagnostic({ logText: log, currentByteCount: Buffer.byteLength(log) });
  assert.equal(diagnostic.evidence.messageCategory, "UNKNOWN");
  assert.match(diagnostic.evidence.firstRelevant.fingerprint, /^[a-f0-9]{16}$/);
  assert.match(diagnostic.evidence.unknownFingerprint, /^[a-f0-9]{16}$/);
  assert.equal(JSON.stringify(diagnostic).includes("private player name"), false);
});

test("non-error log text stays explicitly UNKNOWN with only a bounded fingerprint", () => {
  const log = "startup note includes an unrecognized private session value";
  const diagnostic = parseDiagnostic({ logText: log, currentByteCount: Buffer.byteLength(log) });
  assert.equal(diagnostic.evidence.status, "NO_RELEVANT_MARKERS");
  assert.equal(diagnostic.evidence.messageCategory, "UNKNOWN");
  assert.equal(diagnostic.evidence.lineCount, 1);
  assert.match(diagnostic.evidence.unknownFingerprint, /^[a-f0-9]{16}$/);
  assert.equal(JSON.stringify(diagnostic).includes("private session value"), false);
});
