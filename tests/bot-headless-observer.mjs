export const BOT_STALL_GRACE_MS = 10_000;
export const BOT_CHECKPOINT_DEADLINE_MS = 60_000;
export const BOT_SMOKE_DEADLINE_MS = 180_000;
export const BOT_SMOKE_WATCHDOG_MS = 210_000;

const activeRuntimeStates = new Set(["scheduled", "retry_scheduled", "issued", "running"]);
const terminalStatuses = new Set(["finished", "closed", "terminal"]);
const immediateCheckpointKinds = new Set(["defeat_handoff", "recovery_checkpoint", "turn_end_checkpoint"]);

function finiteTime(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function safeLabel(value) {
  return typeof value === "string" && /^[a-zA-Z0-9_.:-]{1,80}$/.test(value) ? value : null;
}

function safeRoomId(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value : null;
}

function safeLastError(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stage = safeLabel(value.stage);
  const code = safeLabel(value.code);
  return stage || code ? { ...(stage ? { stage } : {}), ...(code ? { code } : {}) } : null;
}

function canonicalKind(observation) {
  return safeLabel(observation.canonicalObligationKind);
}

function expectedWake(observation) {
  const canonicalDueAt = finiteTime(observation.canonicalDueAt);
  if (observation.eligibleBot !== true) {
    if (canonicalDueAt !== null) return canonicalDueAt;
    const kind = canonicalKind(observation);
    if (kind && immediateCheckpointKinds.has(kind)) {
      const runtimeDueAt = finiteTime(observation.runtime?.dueAt);
      return activeRuntimeStates.has(observation.runtime?.state) && observation.runtime?.durable === true
        ? runtimeDueAt : null;
    }
    return null;
  }

  const currentActionWork = observation.work?.matchesCurrentAction === true;
  const runtimeHasWake = activeRuntimeStates.has(observation.runtime?.state)
    && observation.runtime?.durable !== false;
  const candidates = [
    canonicalDueAt,
    runtimeHasWake ? observation.runtime?.dueAt : null,
    runtimeHasWake ? observation.runtime?.watchdogAt : null,
    currentActionWork ? observation.work?.nextDueAt : null,
    currentActionWork ? observation.work?.leaseUntil : null,
  ].map(finiteTime).filter((value) => value !== null);
  return candidates.length ? Math.min(...candidates) : null;
}

function hasDurableTimerWake(observation) {
  const state = observation.runtime?.state;
  if (!activeRuntimeStates.has(state) || observation.runtime?.durable !== true) return false;
  const canonicalDueAt = finiteTime(observation.canonicalDueAt);
  if (canonicalDueAt !== null) {
    if (finiteTime(observation.runtime?.dueAt) === canonicalDueAt) return true;
  } else if (immediateCheckpointKinds.has(canonicalKind(observation))
    && finiteTime(observation.runtime?.dueAt) !== null) return true;
  return (state === "issued" || state === "running")
    && typeof observation.runtime?.ticketId === "string"
    && finiteTime(observation.runtime?.watchdogAt) !== null;
}

function progressKey(observation) {
  const revision = typeof observation.revisionCorrelation === "string" ? observation.revisionCorrelation : "";
  const epoch = Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : "";
  return `${revision}|${epoch}`;
}

function transitionRecord(observation, now, startedAt) {
  return {
    elapsedMs: Math.max(0, now - startedAt),
    status: safeLabel(observation.status),
    phase: safeLabel(observation.phase),
    revisionCorrelation: safeLabel(observation.revisionCorrelation),
    publicEpoch: Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : null,
    eligibleBot: observation.eligibleBot === true,
    humanEligible: observation.humanEligible === true,
    canonicalObligationKind: canonicalKind(observation),
    canonicalDueAt: finiteTime(observation.canonicalDueAt),
    runtimeState: safeLabel(observation.runtime?.state),
    runtimeDueAt: finiteTime(observation.runtime?.dueAt),
    workStatus: safeLabel(observation.work?.status),
  };
}

function safeTrace(observation, tracker, now, expectedDueAt) {
  const runtime = observation.runtime ?? {};
  const work = observation.work ?? {};
  const epochs = Array.from(tracker.epochs).sort((left, right) => left - right).slice(-16);
  return {
    roomId: safeRoomId(observation.roomId),
    status: safeLabel(observation.status),
    phase: safeLabel(observation.phase),
    currentActionKind: safeLabel(observation.currentActionKind),
    revisionCorrelation: safeLabel(observation.revisionCorrelation),
    publicEpoch: Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : null,
    firstPlayingEpoch: tracker.firstPlayingEpoch,
    lastPlayingEpoch: tracker.lastPlayingEpoch,
    observedEpochs: epochs,
    observedRevisionCount: tracker.revisions.size,
    eligibleBot: observation.eligibleBot === true,
    humanEligible: observation.humanEligible === true,
    canonicalObligationKind: canonicalKind(observation),
    canonicalDueAt: finiteTime(observation.canonicalDueAt),
    expectedDueAt,
    runtime: {
      state: safeLabel(runtime.state),
      generation: Number.isSafeInteger(runtime.generation) ? runtime.generation : null,
      dueAt: finiteTime(runtime.dueAt),
      ticketId: safeLabel(runtime.ticketId),
      watchdogAt: finiteTime(runtime.watchdogAt),
      attempt: Number.isSafeInteger(runtime.attempt) ? runtime.attempt : null,
      lastError: safeLastError(runtime.lastError),
    },
    work: {
      status: safeLabel(work.status),
      pendingCount: Number.isSafeInteger(work.pendingCount) ? work.pendingCount : 0,
      claimedCount: Number.isSafeInteger(work.claimedCount) ? work.claimedCount : 0,
      matchesCurrentAction: work.matchesCurrentAction === true,
      nextDueAt: finiteTime(work.nextDueAt),
      leaseUntil: finiteTime(work.leaseUntil),
      attempts: Number.isSafeInteger(work.attempts) ? work.attempts : 0,
    },
    lastProgressAt: tracker.lastProgressAt,
    lastProgressAgeMs: Math.max(0, now - tracker.lastProgressAt),
    elapsedMs: Math.max(0, now - tracker.startedAt),
    transitions: tracker.transitions.slice(-12),
    ...(observation.overallTimeout === true ? {
      finalObservationAvailable: observation.finalObservationAvailable !== false,
      finalObservationStatus: Number.isSafeInteger(observation.finalObservationStatus)
        ? observation.finalObservationStatus : null,
    } : {}),
  };
}

function addBounded(set, value, limit) {
  if (set.has(value)) return;
  set.add(value);
  if (set.size > limit) set.delete(set.values().next().value);
}

/** Pure fail-fast evaluator. Progress is an authoritative revision/epoch change only. */
export function advanceBotProgressTracker(previous, observation, now) {
  const key = progressKey(observation);
  const progressed = previous.progressKey === null || key !== previous.progressKey;
  const canonicalDueAt = finiteTime(observation.canonicalDueAt);
  const immediateCheckpoint = immediateCheckpointKinds.has(canonicalKind(observation));
  const timerOnly = observation.status === "playing" && observation.eligibleBot !== true
    && (canonicalDueAt !== null || immediateCheckpoint);
  const timerKey = timerOnly
    ? `${key}|${observation.currentActionKind ?? ""}|${canonicalKind(observation) ?? ""}|${canonicalDueAt ?? "immediate"}` : null;
  const timerObservedAt = timerKey === null ? null
    : timerKey === previous.timerCheckpointKey && Number.isSafeInteger(previous.timerObservedAt)
      ? previous.timerObservedAt : now;
  const activeNoOwner = observation.allBotMode === true
    && (observation.status === "playing" || observation.status === "heroes")
    && observation.eligibleBot !== true && canonicalDueAt === null && !immediateCheckpoint;
  const noActionKey = activeNoOwner ? key : null;
  const noActionSince = noActionKey === null ? null
    : noActionKey === previous.noActionKey && Number.isSafeInteger(previous.noActionSince)
      ? previous.noActionSince : now;
  const tracker = {
    startedAt: previous.startedAt,
    progressKey: key,
    lastProgressAt: progressed ? now : previous.lastProgressAt,
    timerCheckpointKey: timerKey,
    timerObservedAt,
    noActionKey,
    noActionSince,
    epochs: new Set(previous.epochs),
    revisions: new Set(previous.revisions),
    heroComplete: previous.heroComplete || observation.heroComplete === true,
    playingSeen: previous.playingSeen || observation.status === "playing",
    firstPlayingEpoch: previous.firstPlayingEpoch ?? null,
    lastPlayingEpoch: previous.lastPlayingEpoch ?? null,
    transitions: [...(previous.transitions ?? [])],
    transitionKey: previous.transitionKey ?? null,
  };
  if (Number.isSafeInteger(observation.publicEpoch)) {
    addBounded(tracker.epochs, observation.publicEpoch, 16);
    if (observation.status === "playing") {
      tracker.firstPlayingEpoch ??= observation.publicEpoch;
      tracker.lastPlayingEpoch = observation.publicEpoch;
    }
  }
  if (typeof observation.revisionCorrelation === "string" && observation.revisionCorrelation) {
    addBounded(tracker.revisions, observation.revisionCorrelation, 1_024);
  }
  const transition = transitionRecord(observation, now, previous.startedAt);
  const transitionKey = JSON.stringify(transition);
  if (transitionKey !== tracker.transitionKey) {
    tracker.transitions.push(transition);
    if (tracker.transitions.length > 12) tracker.transitions.shift();
    tracker.transitionKey = transitionKey;
  }

  const expectedDueAt = expectedWake(observation);
  const result = { tracker, progressed, success: false, failure: null, lastProgressAt: tracker.lastProgressAt };
  const fail = (code) => { result.failure = { code, trace: safeTrace(observation, tracker, now, expectedDueAt) }; };
  const checkpointsMet = tracker.heroComplete && tracker.playingSeen
    && tracker.epochs.size >= 4 && tracker.revisions.size >= 15;

  if (checkpointsMet) result.success = true;
  else if (observation.requestTimedOut === true) fail("observer_request_timeout");
  else if (terminalStatuses.has(observation.status)) fail("smoke_ended_before_checkpoints");
  else if (observation.overallTimeout === true) fail("smoke_deadline");
  else if (observation.runtime?.state === "failed") fail("runtime_failed");
  else if (timerOnly) {
    const durableWake = hasDurableTimerWake(observation);
    const sameRevision = previous.progressKey !== null && !progressed;
    if (expectedDueAt !== null && sameRevision && now >= expectedDueAt + BOT_STALL_GRACE_MS) fail("timer_past_due");
    else if (!durableWake && now - timerObservedAt >= BOT_STALL_GRACE_MS) fail("timer_without_durable_wake");
    else if (durableWake && expectedDueAt !== null && now >= expectedDueAt
      && now - tracker.lastProgressAt > BOT_CHECKPOINT_DEADLINE_MS) fail("checkpoint_exceeded_smoke_budget");
  } else if (activeNoOwner) {
    if (now - noActionSince >= BOT_STALL_GRACE_MS) fail("all_bot_no_action_or_wake");
  } else if (observation.eligibleBot !== true) {
    if (observation.humanEligible !== true
      && (observation.status === "playing" || observation.status === "heroes")) fail("no_authoritative_owner");
  } else if (!activeRuntimeStates.has(observation.runtime?.state)
    || expectedDueAt === null && observation.work?.matchesCurrentAction !== true) {
    fail("eligible_bot_without_durable_wake");
  } else if (expectedDueAt !== null && now > expectedDueAt + BOT_STALL_GRACE_MS) {
    fail("eligible_bot_past_due");
  } else if (now - tracker.lastProgressAt > BOT_CHECKPOINT_DEADLINE_MS) {
    fail("checkpoint_exceeded_smoke_budget");
  }

  return result;
}

export function createBotProgressTracker(startedAt) {
  return { startedAt, progressKey: null, lastProgressAt: startedAt, timerCheckpointKey: null,
    timerObservedAt: null, noActionKey: null, noActionSince: null, epochs: new Set(), revisions: new Set(),
    heroComplete: false, playingSeen: false, firstPlayingEpoch: null, lastPlayingEpoch: null,
    transitions: [], transitionKey: null };
}
