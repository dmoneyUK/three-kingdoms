const roomIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeLabelPattern = /^[a-zA-Z0-9_.:-]{1,80}$/;

function safeRoomId(value) {
  return typeof value === "string" && roomIdPattern.test(value) ? value : null;
}

function safeLabel(value) {
  return typeof value === "string" && safeLabelPattern.test(value) ? value : null;
}

function safeScalar(source, key, target = key) {
  const value = source?.[key];
  if (typeof value === "boolean" || Number.isSafeInteger(value) || value === null) return { [target]: value };
  const label = safeLabel(value);
  return label === null ? {} : { [target]: label };
}

function safeObject(source, fields) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  return Object.assign({}, ...fields.map((field) => safeScalar(source, field)));
}

function safePhaseTiming(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const timing = safeObject(source, ["setupAndStartMs", "postSetupStartToPlayingMs", "startRequestWallMs", "firstPlayingMs", "firstHandoffMs",
    "successorProofMs", "observerRequestCount"]);
  const requestWall = source.observerRequestWallMs;
  if (requestWall && typeof requestWall === "object" && !Array.isArray(requestWall)) {
    timing.observerRequestWallMs = safeObject(requestWall, ["samples", "min", "median", "p50Ms", "p95Ms", "p99Ms", "max"]);
  }
  return timing;
}

function safeTrace(source, expectedRoomId) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const trace = safeObject(source, ["profile", "status", "phase", "currentActionKind", "revisionCorrelation", "publicEpoch",
    "firstPlayingEpoch", "lastPlayingEpoch", "handoffEpoch", "observedRevisionCount", "observedPlayingRevisionCount",
    "successorRevisionCount", "successorPlayObserved", "eligibleBot", "humanEligible", "canonicalObligationKind",
    "canonicalDueAt", "expectedDueAt", "lastProgressAt", "lastProgressAgeMs", "elapsedMs",
    "deadlineClassification", "finalObservationAvailable", "finalObservationStatus"]);
  trace.roomId = safeRoomId(source.roomId) === expectedRoomId ? expectedRoomId : null;
  for (const key of ["observedEpochs", "observedPlayingEpochs"]) {
    if (Array.isArray(source[key])) trace[key] = source[key].filter(Number.isSafeInteger).slice(-16);
  }
  trace.runtime = safeObject(source.runtime, ["state", "durable", "generation", "dueAt", "ticketId", "watchdogAt", "attempt"]) ?? {};
  const lastError = safeObject(source.runtime?.lastError, ["stage", "code"]);
  if (lastError && Object.keys(lastError).length) trace.runtime.lastError = lastError;
  trace.work = safeObject(source.work, ["status", "pendingCount", "claimedCount", "matchesCurrentAction", "nextDueAt", "leaseUntil", "attempts"]) ?? {};
  trace.phaseTiming = safePhaseTiming(source.phaseTiming);
  if (Array.isArray(source.transitions)) {
    trace.transitions = source.transitions.slice(-12).map((entry) => safeObject(entry, ["elapsedMs", "status", "phase",
      "revisionCorrelation", "publicEpoch", "eligibleBot", "humanEligible", "canonicalObligationKind", "canonicalDueAt",
      "runtimeState", "runtimeDueAt", "workStatus"]));
  }
  return trace;
}

function safeClosureEvidence(source, expectedRoomId) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const id = safeRoomId(source.roomId);
  return {
    roomId: id === expectedRoomId ? expectedRoomId : null,
    closure: id === expectedRoomId && ["pending", "closed", "already_terminal", "failed"].includes(source.closure)
      ? source.closure : "unverified",
    httpStatus: Number.isSafeInteger(source.httpStatus) && source.httpStatus >= 0 && source.httpStatus <= 599 ? source.httpStatus : null,
    transportTimedOut: id === expectedRoomId && typeof source.transportTimedOut === "boolean" ? source.transportTimedOut : null,
    runtimeIdle: id === expectedRoomId && typeof source.runtimeIdle === "boolean" ? source.runtimeIdle : null,
    pendingWorkCount: id === expectedRoomId && Number.isSafeInteger(source.pendingWorkCount) ? source.pendingWorkCount : null,
    claimedWorkCount: id === expectedRoomId && Number.isSafeInteger(source.claimedWorkCount) ? source.claimedWorkCount : null,
    leaseActive: id === expectedRoomId && typeof source.leaseActive === "boolean" ? source.leaseActive : null,
    alarmCleared: id === expectedRoomId && typeof source.alarmCleared === "boolean" ? source.alarmCleared : null,
  };
}

function safeSmokeResult(source) {
  if (!source || typeof source !== "object" || Array.isArray(source) || source.mode !== "hosted-integration") return null;
  const roomId = safeRoomId(source.roomId);
  const result = safeObject(source, ["mode", "elapsedMs", "status", "phase", "heroComplete", "privateIsolation",
    "firstPlayingEpoch", "handoffEpoch", "lastPlayingEpoch", "observedPlayingEpochs", "observedRevisions",
    "observedPlayingRevisions", "successorRevisions"]);
  result.roomId = roomId;
  result.phaseTiming = safePhaseTiming(source.phaseTiming);
  result.closureEvidence = safeClosureEvidence(source.closureEvidence, roomId);
  return result;
}

export function createHostedSmokeEvidenceCapture() {
  return { roomId: null, smoke: null, failure: null, closureEvidence: null };
}

/** Capture only the fixed, sanitized records emitted by the headless Test Mode runner. */
export function captureHostedSmokeRecord(capture, line) {
  let record;
  try { record = JSON.parse(String(line)); } catch { return capture; }
  if (!record || typeof record !== "object" || Array.isArray(record)) return capture;
  if (record.event === "test_room_created") {
    capture.roomId = safeRoomId(record.roomId);
  } else if (record.event === "bot_smoke_failure") {
    const roomId = safeRoomId(record.roomId);
    const failure = record.failure;
    capture.failure = {
      code: typeof failure?.code === "string" && safeLabelPattern.test(failure.code) ? failure.code : "unclassified_smoke_failure",
      roomId: roomId === capture.roomId ? roomId : null,
      trace: safeTrace(failure?.trace, roomId),
    };
  } else if (record.event === "bot_smoke_cleanup") {
    capture.closureEvidence = safeClosureEvidence(record.closureEvidence, capture.roomId);
  } else if (record.mode === "hosted-integration") {
    capture.smoke = safeSmokeResult(record);
    if (capture.smoke?.closureEvidence) capture.closureEvidence = capture.smoke.closureEvidence;
  }
  return capture;
}

export function createStagingHostedSmokeEvidence({ sourceSha, deployment, capture, timings, tailCapture }) {
  const safeTailCapture = safeObject(tailCapture, ["completeRecordCount", "incompleteRecord", "oversizedRecordCount"]);
  return {
    sourceSha,
    workerName: deployment.workerName,
    versionId: deployment.versionId,
    roomId: capture.roomId,
    smoke: capture.smoke,
    failure: capture.failure,
    closureEvidence: capture.closureEvidence,
    timings,
    tailCapture: safeTailCapture,
    measurement: "Sanitized Worker/D1/Queue wall milliseconds; not CPU.",
  };
}
