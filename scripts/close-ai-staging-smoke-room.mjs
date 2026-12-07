import { createHmac } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { createStagingServerDiagnosticsEvidence, recordStagingRoomClosure } from "./ai-staging-hosted-evidence.mjs";

const idleExpiryMs = 5 * 60_000;
const safetyMarginMs = 10_000;
const retryDelayMs = 10_000;
const maxExpiryAttempts = 3;
const roomCodePattern = /^[A-Z0-9]{5}$/;
const tokenPattern = /^[a-f0-9]{48,128}$/i;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digestPattern = /^[a-f0-9]{64}$/i;
const isolatedStagingUrl = "https://three-kingdoms-ai-staging.dai-jinge.workers.dev";

function safeStatus(value) {
  return ["lobby", "playing", "finished"].includes(value) ? value : "unknown";
}

function safePhase(value) {
  return typeof value === "string" && /^[a-z0-9_-]{1,40}$/.test(value) ? value : "unknown";
}

function cleanupError(reason, diagnostics) {
  const error = new Error(`Staging room cleanup failed (${reason}).`);
  error.cleanupReason = reason;
  error.cleanupDiagnostics = diagnostics;
  return error;
}

async function jsonFetch(url, init, fetchImpl = fetch) {
  try {
    const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* retain only status diagnostics */ }
    return { status: response.status, data, timedOut: false };
  } catch (error) {
    return { status: 0, data: null, timedOut: error?.name === "AbortError" || error?.name === "TimeoutError" };
  }
}

function validateRoomCorrelation(context, expected) {
  if (!digestPattern.test(context?.roomCorrelationKey ?? "")
    || !digestPattern.test(context?.roomCorrelation ?? "")) return false;
  const computed = createHmac("sha256", Buffer.from(context.roomCorrelationKey, "hex"))
    .update(context.code).digest("hex");
  return computed === context.roomCorrelation
    && (!expected || expected === context.roomCorrelation);
}

function roomStateEvidence(response) {
  const data = response?.data;
  return {
    status: safeStatus(data?.status),
    phase: safePhase(data?.phase),
    actionRevision: typeof data?.actionRevision === "string" ? data.actionRevision : null,
    codeMatches: typeof data?.code === "string" ? data.code : null,
  };
}

async function authenticatedRead(context, baseUrl, fetchImpl) {
  const query = new URLSearchParams({ code: context.code, token: context.token });
  return jsonFetch(`${baseUrl}/api/rooms?${query.toString()}`, {}, fetchImpl);
}

async function persistFinalServerDiagnostics({ context, baseUrl, evidence, failure, expectedSourceSha,
  expectedRunId, expectedVersionId, fetchImpl, mkdirImpl, writeFileImpl, log }) {
  if (baseUrl !== isolatedStagingUrl || !roomCodePattern.test(context?.code ?? "")
    || !tokenPattern.test(context?.token ?? "") || !uuidPattern.test(context?.hostId ?? "")
    || !validateRoomCorrelation(context, evidence?.roomCorrelation)) return;

  const response = await jsonFetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "download_server_diagnostics", code: context.code, token: context.token }),
  }, fetchImpl);
  const diagnosticsEvidence = createStagingServerDiagnosticsEvidence({
    sourceSha: expectedSourceSha,
    runId: expectedRunId,
    versionId: expectedVersionId,
    httpStatus: response.status,
    diagnostics: response.status === 200 ? response.data : null,
    failure: failure ?? { code: "staging_cleanup_unverified" },
    privateValues: [context.code, context.token, context.hostId, context.roomCorrelationKey, context.roomCorrelation],
  });
  const diagnosticsPath = `${process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging"}/server-diagnostics-after-cleanup.json`;
  await mkdirImpl(dirname(diagnosticsPath), { recursive: true });
  await writeFileImpl(diagnosticsPath, `${JSON.stringify(diagnosticsEvidence, null, 2)}\n`, { mode: 0o600 });
  const snapshot = diagnosticsEvidence.diagnostics?.currentState;
  log({ event: "normal_bot_server_diagnostics_after_cleanup_captured",
    readStatus: diagnosticsEvidence.readStatus, httpStatus: diagnosticsEvidence.httpStatus,
    recordCount: diagnosticsEvidence.diagnostics?.recordCount ?? null,
    obligation: snapshot?.canonical?.obligation ?? null,
    actorSeat: snapshot?.canonical?.actorSeat ?? null,
    effect: snapshot?.canonical?.effect ?? null,
    workStatus: snapshot?.exactActionWork?.status ?? null,
    runtimeState: snapshot?.runtime?.state ?? null,
    runtimeErrorCode: snapshot?.runtime?.lastError?.code ?? null,
    alarmPresent: snapshot?.runtime?.alarmPresent ?? null,
  });
}

export async function closeRoom(context, {
  baseUrl = process.env.GAME_TEST_URL ?? process.env.STAGING_URL,
  expectedRoomCorrelation = null,
  expectedSourceSha = null,
  expectedRunId = null,
  expectedVersionId = null,
  fetchImpl = fetch,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const startedAt = now();
  const httpStatuses = [];
  let attempts = 0;
  let idleReset = false;
  let revisionChangedDuringWait = false;
  let observed = { status: "unknown", phase: "unknown" };
  let idleSince = Number.isSafeInteger(context?.idleSince) ? context.idleSince
    : Number.isSafeInteger(context?.createdAt) ? context.createdAt : startedAt;
  const diagnostics = (reason) => ({ reason, attempts, elapsedMs: Math.max(0, now() - startedAt), idleReset,
    revisionChangedDuringWait, status: observed.status, phase: observed.phase, httpStatuses: [...httpStatuses] });
  const fail = (reason) => { throw cleanupError(reason, diagnostics(reason)); };

  if (!baseUrl || !/^https:\/\/three-kingdoms-ai-staging\.dai-jinge\.workers\.dev$/.test(baseUrl)) {
    fail("wrong_staging_target");
  }
  if (!roomCodePattern.test(context?.code ?? "") || !tokenPattern.test(context?.token ?? "")
    || !uuidPattern.test(context?.hostId ?? "")) fail("private_context_invalid");
  if (!validateRoomCorrelation(context, expectedRoomCorrelation)) fail("room_correlation_mismatch");
  if (expectedSourceSha && context.sourceSha !== expectedSourceSha
    || expectedRunId && context.runId !== expectedRunId
    || expectedVersionId && context.versionId !== expectedVersionId) fail("run_identity_mismatch");

  const first = await authenticatedRead(context, baseUrl, fetchImpl);
  httpStatuses.push(first.status);
  if (first.status !== 200 || !first.data) fail(first.timedOut ? "initial_read_timeout" : "initial_read_failed");
  observed = roomStateEvidence(first);
  if (observed.codeMatches !== context.code) fail("room_identity_readback_mismatch");
  if (observed.status === "finished") {
    if (observed.phase !== "finished") fail("finished_phase_mismatch");
    return { closure: "closed", roomCorrelation: context.roomCorrelation,
      diagnostics: diagnostics("already_finished") };
  }
  if (observed.status !== "playing" && observed.status !== "lobby") fail("unexpected_room_state");
  if (!observed.actionRevision) fail("initial_revision_unavailable");

  let expectedRevision = observed.actionRevision;
  if (typeof context.lastActionRevision === "string" && context.lastActionRevision !== expectedRevision) {
    // The game advanced after the smoke's private checkpoint. Restart the
    // canonical idle window from this authenticated observation.
    idleSince = now();
    idleReset = true;
  }
  const closeAt = idleSince + idleExpiryMs + safetyMarginMs;
  if (now() < closeAt) await sleep(closeAt - now());

  const beforeExpiry = await authenticatedRead(context, baseUrl, fetchImpl);
  httpStatuses.push(beforeExpiry.status);
  if (beforeExpiry.status !== 200 || !beforeExpiry.data) fail(beforeExpiry.timedOut ? "pre_expiry_read_timeout" : "pre_expiry_read_failed");
  observed = roomStateEvidence(beforeExpiry);
  if (observed.codeMatches !== context.code) fail("room_identity_readback_mismatch");
  if (observed.status === "finished") {
    if (observed.phase !== "finished") fail("finished_phase_mismatch");
    return { closure: "closed", roomCorrelation: context.roomCorrelation,
      diagnostics: diagnostics("finished_during_idle_wait") };
  }
  if (observed.status !== "playing" && observed.status !== "lobby") fail("unexpected_room_state");
  if (!observed.actionRevision) fail("pre_expiry_revision_unavailable");
  if (observed.actionRevision !== expectedRevision) {
    // The canonical endpoint checks the authoritative last-activity timestamp
    // and CAS state before closing. Let it decide whether a revision observed
    // during our wait is already idle long enough; a still-active room remains
    // open and fails the finished/finished readback below.
    revisionChangedDuringWait = true;
    expectedRevision = observed.actionRevision;
  }

  for (let attempt = 0; attempt < maxExpiryAttempts; attempt += 1) {
    attempts += 1;
    const response = await jsonFetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "expire_inactive_room", code: context.code, token: context.token }),
    }, fetchImpl);
    httpStatuses.push(response.status);
    if (response.status !== 200) fail(response.timedOut ? "expiry_timeout" : "expiry_http_failure");

    const latest = await authenticatedRead(context, baseUrl, fetchImpl);
    httpStatuses.push(latest.status);
    if (latest.status !== 200 || !latest.data) fail(latest.timedOut ? "readback_timeout" : "readback_http_failure");
    observed = roomStateEvidence(latest);
    if (observed.codeMatches !== context.code) fail("room_identity_readback_mismatch");
    if (observed.status === "finished") {
      if (observed.phase !== "finished") fail("finished_phase_mismatch");
      return { closure: "closed", roomCorrelation: context.roomCorrelation,
        diagnostics: diagnostics("authenticated_idle_expiry_verified") };
    }
    if (observed.status !== "playing" && observed.status !== "lobby") fail("unexpected_room_state");
    if (!observed.actionRevision) fail("readback_revision_unavailable");
    if (observed.actionRevision !== expectedRevision) {
      revisionChangedDuringWait = true;
      fail("activity_during_cleanup");
    }
    if (attempt < maxExpiryAttempts - 1) await sleep(retryDelayMs);
  }
  fail("canonical_expiry_not_finished");
}

async function readJsonFile(path, readFileImpl) {
  try { return JSON.parse(await readFileImpl(path, "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return null; throw error; }
}

function stagingEvidenceFromContext(context, existing) {
  if (existing) return { ...existing, roomCreated: true, roomCorrelation: context.roomCorrelation };
  return {
    sourceSha: context.sourceSha,
    runId: context.runId,
    workerName: "three-kingdoms-ai-staging",
    versionId: context.versionId,
    roomCreated: true,
    roomCorrelation: context.roomCorrelation,
    smoke: null,
    failure: { code: "smoke_evidence_missing" },
    closure: null,
    measurement: "Functional normal-game validation; no performance metrics captured.",
  };
}

export async function runCleanup({
  baseUrl = process.env.GAME_TEST_URL ?? process.env.STAGING_URL,
  contextPath = process.env.STAGING_PRIVATE_ROOM_CONTEXT,
  evidencePath = `${process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging"}/normal-bot-game-smoke.json`,
  deploymentEvidencePath = `${process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging"}/deployment-evidence.json`,
  sourceSha = process.env.GITHUB_SHA?.toLowerCase() ?? null,
  runId = process.env.GITHUB_RUN_ID ?? null,
  readFileImpl = readFile,
  writeFileImpl = writeFile,
  mkdirImpl = mkdir,
  rmImpl = rm,
  fetchImpl = fetch,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (record) => console.log(JSON.stringify(record)),
  logError = (message) => console.error(message),
} = {}) {
  if (!contextPath) throw new Error("Private Staging cleanup context path is required.");
  let evidence = null;
  let evidenceReadFailed = false;
  try { evidence = await readJsonFile(evidencePath, readFileImpl); }
  catch { evidenceReadFailed = true; }
  let context = null;
  let contextReadFailed = false;
  let contextMissing = false;
  try { context = JSON.parse(await readFileImpl(contextPath, "utf8")); }
  catch (error) {
    if (error?.code === "ENOENT") contextMissing = true;
    else contextReadFailed = true;
  }

  const persistOutcome = async (outcome, baseEvidence = evidence) => {
    const updated = recordStagingRoomClosure(baseEvidence ?? {}, outcome);
    await mkdirImpl(dirname(evidencePath), { recursive: true });
    await writeFileImpl(evidencePath, `${JSON.stringify(updated, null, 2)}\n`);
    evidence = updated;
  };

  if (!context) {
    if (evidence?.roomCreated === true || evidenceReadFailed || contextReadFailed) {
      const reason = contextReadFailed ? "private_context_unreadable" : "created_context_missing";
      const diagnostics = { reason, attempts: 0, elapsedMs: 0,
        idleReset: false, revisionChangedDuringWait: false, status: "unknown", phase: "unknown", httpStatuses: [] };
      const fallbackEvidence = { ...(evidenceReadFailed ? { sourceSha, runId, roomCreated: true,
        failure: { code: "smoke_evidence_unreadable" } } : evidence),
      failure: evidence?.failure ?? { code: reason } };
      await persistOutcome({ closure: "unverified", roomCorrelation: evidence?.roomCorrelation, diagnostics }, fallbackEvidence);
      if (contextReadFailed) await rmImpl(contextPath, { force: true });
      logError(`Known-created Staging room has ${contextMissing ? "no" : "an unreadable"} private cleanup context; closure is unverified.`);
      throw cleanupError(reason, diagnostics);
    }
    if (evidence?.roomCreated === false) {
      const diagnostics = { reason: "no_room_created", attempts: 0, elapsedMs: 0,
        idleReset: false, revisionChangedDuringWait: false, status: "unknown", phase: "unknown", httpStatuses: [] };
      await persistOutcome({ closure: "not_created", diagnostics }, evidence);
      log({ event: "normal_bot_room_closed", closed: false, reason: "no_room_created" });
      return { closure: "not_created", diagnostics };
    }
    const diagnostics = { reason: "smoke_evidence_missing", attempts: 0, elapsedMs: 0,
      idleReset: false, revisionChangedDuringWait: false, status: "unknown", phase: "unknown", httpStatuses: [] };
    await persistOutcome({ closure: "unverified", diagnostics }, evidence);
    throw cleanupError("smoke_evidence_missing", diagnostics);
  }

  let deployment = null;
  try { deployment = await readJsonFile(deploymentEvidencePath, readFileImpl); } catch { /* the private room context remains authoritative for cleanup identity */ }
  const expectedSourceSha = sourceSha ?? evidence?.sourceSha ?? context.sourceSha;
  const expectedRunId = runId ?? evidence?.runId ?? context.runId;
  const expectedVersionId = deployment?.versionId ?? evidence?.versionId ?? context.versionId;
  evidence = stagingEvidenceFromContext(context, evidence);
  if (evidenceReadFailed && !evidence.failure) evidence.failure = { code: "smoke_evidence_unreadable" };
  let outcome;
  let primaryError = null;
  try {
    outcome = await closeRoom(context, { baseUrl, expectedRoomCorrelation: evidence.roomCorrelation,
      expectedSourceSha, expectedRunId, expectedVersionId, fetchImpl, now, sleep });
  } catch (error) {
    primaryError = error;
    outcome = { closure: "unverified", roomCorrelation: context.roomCorrelation,
      diagnostics: error?.cleanupDiagnostics ?? { reason: "cleanup_failed", attempts: 0, elapsedMs: 0,
        idleReset: false, revisionChangedDuringWait: false, status: "unknown", phase: "unknown", httpStatuses: [] } };
    if (!evidence.failure) evidence.failure = { code: `cleanup_${outcome.diagnostics.reason}` };
  }

  if (evidence.failure || primaryError) {
    try {
      await persistFinalServerDiagnostics({ context, baseUrl, evidence, failure: evidence.failure,
        expectedSourceSha, expectedRunId, expectedVersionId, fetchImpl, mkdirImpl, writeFileImpl, log });
    } catch {
      // Final read-only diagnostics add evidence but never change cleanup or smoke outcomes.
      logError("Final sanitized Staging server diagnostics could not be persisted.");
    }
  }

  let evidencePersisted = false;
  try {
    await persistOutcome(outcome, evidence);
    evidencePersisted = true;
    log({ event: "normal_bot_room_closed", closed: outcome.closure === "closed",
      closure: outcome.closure, roomCorrelation: outcome.roomCorrelation ?? null, diagnostics: outcome.diagnostics });
  } catch {
    logError("Sanitized Staging cleanup evidence could not be persisted.");
    throw new Error("Room cleanup evidence could not be persisted; private context was retained until runner disposal.");
  } finally {
    if (evidencePersisted) await rmImpl(contextPath, { force: true });
  }
  if (primaryError) throw primaryError;
  return outcome;
}

async function main() {
  await runCleanup();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    const reason = /^[a-z0-9_]{1,80}$/.test(error?.cleanupReason ?? "") ? error.cleanupReason : "cleanup_failed";
    console.error(`Normal Staging room cleanup failed (${reason}).`);
    process.exitCode = 1;
  });
}
