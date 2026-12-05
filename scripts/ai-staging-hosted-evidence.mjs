const safeLabelPattern = /^[a-zA-Z0-9_.:-]{1,80}$/;
const NORMAL_GAME_MODE = "normal-human-plus-three-bots";

function safeNumber(source, key, target = key) {
  const value = source?.[key];
  return Number.isSafeInteger(value) && value >= 0 ? { [target]: value } : {};
}

function safeBoolean(source, key, target = key) {
  return typeof source?.[key] === "boolean" ? { [target]: source[key] } : {};
}

function safeSmokeResult(source) {
  if (!source || typeof source !== "object" || Array.isArray(source) || source.mode !== NORMAL_GAME_MODE) return null;
  const result = { mode: NORMAL_GAME_MODE };
  for (const field of ["elapsedMs", "humanSeatCount", "botSeatCount", "selectedBotHeroes", "botGameActions", "revisionCount", "humanActions"]) {
    Object.assign(result, safeNumber(source, field));
  }
  for (const field of ["heroSelectionCompleted", "botTurnHandoff", "privateIsolation"]) Object.assign(result, safeBoolean(source, field));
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

export function createHostedSmokeEvidenceCapture() {
  return { roomCreated: false, smoke: null, failure: null, closure: null };
}

/** Capture fixed, redacted records. Room codes, credentials, hands and roles are never persisted. */
export function captureHostedSmokeRecord(capture, line) {
  let record;
  try { record = JSON.parse(String(line)); } catch { return capture; }
  if (!record || typeof record !== "object" || Array.isArray(record)) return capture;
  if (record.event === "normal_bot_room_created" && record.roomCreated === true) {
    capture.roomCreated = true;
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
    sourceSha,
    workerName: deployment.workerName,
    versionId: deployment.versionId,
    roomCreated: capture.roomCreated,
    smoke: capture.smoke,
    failure: capture.failure,
    closure: capture.closure,
    measurement: "Functional normal-game validation; no performance metrics captured.",
  };
}

export function recordStagingRoomClosure(evidence, closed) {
  return { ...evidence, closure: closed === true ? "closed" : "unverified" };
}
