const safeLabelPattern = /^[a-zA-Z0-9_.:-]{1,80}$/;
const NORMAL_GAME_MODE = "normal-human-plus-three-bots";

function safeNumber(source, key, target = key) {
  const value = source?.[key];
  return Number.isSafeInteger(value) && value >= 0 ? { [target]: value } : {};
}

function safeBoolean(source, key, target = key) {
  return typeof source?.[key] === "boolean" ? { [target]: source[key] } : {};
}

function safeRoomCorrelation(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null;
}

function safeCleanupRecord(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const result = {};
  if (typeof source.reason === "string" && /^[a-z0-9_]{1,80}$/.test(source.reason)) result.reason = source.reason;
  Object.assign(result, safeNumber(source, "attempts"));
  Object.assign(result, safeNumber(source, "elapsedMs"));
  Object.assign(result, safeBoolean(source, "idleReset"));
  Object.assign(result, safeBoolean(source, "revisionChangedDuringWait"));
  if (["lobby", "playing", "finished", "unknown"].includes(source.status)) result.status = source.status;
  if (typeof source.phase === "string" && /^[a-z0-9_-]{1,40}$/.test(source.phase)) result.phase = source.phase;
  if (Array.isArray(source.httpStatuses)) {
    result.httpStatuses = source.httpStatuses.filter((status) => Number.isSafeInteger(status) && status >= 0 && status <= 599).slice(0, 8);
  }
  return Object.keys(result).length ? result : null;
}

function safeSmokeResult(source) {
  if (!source || typeof source !== "object" || Array.isArray(source) || source.mode !== NORMAL_GAME_MODE) return null;
  const result = { mode: NORMAL_GAME_MODE };
  for (const field of ["elapsedMs", "humanSeatCount", "botSeatCount", "selectedBotHeroes", "botGameActions", "revisionCount", "humanActions"]) {
    Object.assign(result, safeNumber(source, field));
  }
  for (const field of ["heroSelectionCompleted", "botTurnHandoff", "stableHumanDecision", "privateIsolation"]) Object.assign(result, safeBoolean(source, field));
  if (typeof source.status === "string" && safeLabelPattern.test(source.status)) result.status = source.status;
  if (typeof source.phase === "string" && safeLabelPattern.test(source.phase)) result.phase = source.phase;
  return result;
}

function safeFailure(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const failure = {};
  if (typeof source.code === "string" && safeLabelPattern.test(source.code)) failure.code = source.code;
  if (typeof source.phase === "string" && safeLabelPattern.test(source.phase)) failure.phase = source.phase;
  if (typeof source.status === "string" && safeLabelPattern.test(source.status)) failure.status = source.status;
  for (const field of ["elapsedMs", "selectedBotHeroes", "botGameActions", "revisionCount"]) Object.assign(failure, safeNumber(source, field));
  return Object.keys(failure).length ? failure : null;
}

const PRIVATE_SERVER_DIAGNOSTIC_KEYS = new Set([
  "roomCode", "roomId", "playerId", "botId", "hostId", "token", "tokenHash", "cardId", "cardIds",
  "hand", "handCards", "role", "pendingJson", "raw", "rawError", "exception", "stack", "url", "name",
  "message", "errorMessage", "secret", "credential",
]);

function containsUnsafeDiagnosticValue(value, privateValues, depth = 0, parentKey = null) {
  if (depth > 12) return true;
  if (typeof value === "string") {
    return value.length > 4_096
      || /[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i.test(value)
      || privateValues.some((secret) => typeof secret === "string" && secret.length >= 5 && value.includes(secret));
  }
  if (value === null || typeof value === "number" || typeof value === "boolean") return false;
  if (Array.isArray(value)) return value.length > 512 || value.some((item) => containsUnsafeDiagnosticValue(item, privateValues, depth + 1));
  if (typeof value !== "object") return true;
  return Object.entries(value).some(([key, item]) => {
    const legacyPublicHandCount = key === "hand" && parentKey === "candidateCounts" && Number.isSafeInteger(item) && item >= 0;
    return PRIVATE_SERVER_DIAGNOSTIC_KEYS.has(key) && !legacyPublicHandCount
      || key.length > 80 || containsUnsafeDiagnosticValue(item, privateValues, depth + 1, key);
  });
}

/** Keep the existing server export only when its privacy allowlist remains intact. */
export function createStagingServerDiagnosticsEvidence({ sourceSha, runId, versionId,
  httpStatus, diagnostics, failure, privateValues = [] }) {
  const validEnvelope = httpStatus === 200 && diagnostics && typeof diagnostics === "object"
    && !Array.isArray(diagnostics) && diagnostics.schemaVersion === 2 && diagnostics.source === "server"
    && Array.isArray(diagnostics.records) && diagnostics.records.length <= 512
    && diagnostics.currentState && typeof diagnostics.currentState === "object";
  const safe = validEnvelope && !containsUnsafeDiagnosticValue(diagnostics, privateValues);
  return {
    sourceSha: typeof sourceSha === "string" && /^[a-f0-9]{40}$/i.test(sourceSha) ? sourceSha.toLowerCase() : null,
    runId: typeof runId === "string" && /^\d{1,24}$/.test(runId) ? runId : null,
    versionId: typeof versionId === "string" && /^[a-f0-9-]{36}$/i.test(versionId) ? versionId.toLowerCase() : null,
    readStatus: safe ? "ok" : httpStatus === 200 ? "unsafe_or_malformed_payload" : "unavailable",
    httpStatus: Number.isSafeInteger(httpStatus) && httpStatus >= 0 && httpStatus <= 599 ? httpStatus : null,
    failure: safeFailure(failure),
    ...(safe ? { diagnostics } : {}),
  };
}

export function createHostedSmokeEvidenceCapture() {
  return { roomCreated: false, roomCorrelation: null, sourceSha: null, runId: null, versionId: null,
    smoke: null, failure: null, closure: null };
}

/** Capture fixed, redacted records. Room codes, credentials, hands and roles are never persisted. */
export function captureHostedSmokeRecord(capture, line) {
  let record;
  try { record = JSON.parse(String(line)); } catch { return capture; }
  if (!record || typeof record !== "object" || Array.isArray(record)) return capture;
  if (record.event === "normal_bot_room_created" && record.roomCreated === true) {
    capture.roomCreated = true;
    capture.roomCorrelation = safeRoomCorrelation(record.roomCorrelation);
    capture.sourceSha = typeof record.sourceSha === "string" && /^[a-f0-9]{40}$/i.test(record.sourceSha) ? record.sourceSha.toLowerCase() : null;
    capture.runId = typeof record.runId === "string" && /^\d{1,24}$/.test(record.runId) ? record.runId : null;
    capture.versionId = typeof record.versionId === "string" && /^[a-f0-9-]{36}$/i.test(record.versionId) ? record.versionId.toLowerCase() : null;
  } else if (record.event === "normal_bot_game_failure") {
    capture.failure = safeFailure(record.failure);
  } else if (record.event === "normal_bot_room_closed") {
    capture.closure = record.closed === true ? "closed" : "unverified";
  } else if (record.mode === NORMAL_GAME_MODE) {
    capture.smoke = safeSmokeResult(record);
  }
  return capture;
}

export function createStagingHostedSmokeEvidence({ sourceSha, deployment, capture }) {
  return {
    sourceSha: typeof sourceSha === "string" && /^[a-f0-9]{40}$/i.test(sourceSha) ? sourceSha.toLowerCase() : null,
    runId: typeof capture.runId === "string" && /^\d{1,24}$/.test(capture.runId) ? capture.runId : null,
    workerName: deployment.workerName === "three-kingdoms-ai-staging" ? deployment.workerName : null,
    versionId: typeof deployment.versionId === "string" && /^[a-f0-9-]{36}$/i.test(deployment.versionId) ? deployment.versionId.toLowerCase() : null,
    roomCreated: capture.roomCreated === true,
    roomCorrelation: safeRoomCorrelation(capture.roomCorrelation),
    smoke: safeSmokeResult(capture.smoke),
    failure: safeFailure(capture.failure),
    closure: ["closed", "not_created", "unverified"].includes(capture.closure) ? capture.closure : null,
    measurement: "Functional normal-game validation; no performance metrics captured.",
  };
}

export function recordStagingRoomClosure(evidence, outcome) {
  const closure = outcome?.closure === "closed" || outcome?.closure === "not_created"
    ? outcome.closure : "unverified";
  return {
    sourceSha: typeof evidence?.sourceSha === "string" && /^[a-f0-9]{40}$/i.test(evidence.sourceSha) ? evidence.sourceSha.toLowerCase() : null,
    runId: typeof evidence?.runId === "string" && /^\d{1,24}$/.test(evidence.runId) ? evidence.runId : null,
    workerName: evidence?.workerName === "three-kingdoms-ai-staging" ? evidence.workerName : null,
    versionId: typeof evidence?.versionId === "string" && /^[a-f0-9-]{36}$/i.test(evidence.versionId) ? evidence.versionId.toLowerCase() : null,
    roomCreated: evidence?.roomCreated === true,
    smoke: safeSmokeResult(evidence?.smoke),
    failure: safeFailure(evidence?.failure),
    closure,
    roomCorrelation: safeRoomCorrelation(outcome?.roomCorrelation) ?? safeRoomCorrelation(evidence?.roomCorrelation),
    cleanup: safeCleanupRecord(outcome?.diagnostics),
    measurement: "Functional normal-game validation; no performance metrics captured.",
  };
}
