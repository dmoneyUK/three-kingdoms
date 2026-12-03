export const BOT_STALL_GRACE_MS = 10_000;
export const BOT_CHECKPOINT_DEADLINE_MS = 60_000;
export const BOT_SMOKE_DEADLINE_MS = 180_000;
export const BOT_SMOKE_WATCHDOG_MS = 210_000;

const activeRuntimeStates = new Set(["scheduled", "retry_scheduled", "issued", "running"]);

function finiteTime(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function expectedWake(observation) {
  const currentActionWork = observation.work?.matchesCurrentAction === true;
  const candidates = [
    observation.canonicalDueAt,
    observation.runtime?.dueAt,
    observation.runtime?.watchdogAt,
    currentActionWork ? observation.work?.nextDueAt : null,
    currentActionWork ? observation.work?.leaseUntil : null,
  ].map(finiteTime).filter((value) => value !== null);
  return candidates.length ? Math.min(...candidates) : null;
}

function progressKey(observation) {
  const revision = typeof observation.revisionCorrelation === "string" ? observation.revisionCorrelation : "";
  const epoch = Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : "";
  return `${revision}|${epoch}`;
}

function safeTrace(observation, elapsedMs, expectedDueAt) {
  return {
    roomId: typeof observation.roomId === "string" ? observation.roomId : null,
    status: observation.status ?? null,
    phase: observation.phase ?? null,
    currentActionKind: observation.currentActionKind ?? null,
    revisionCorrelation: observation.revisionCorrelation ?? null,
    publicEpoch: Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : null,
    eligibleBot: observation.eligibleBot === true,
    expectedDueAt,
    runtime: {
      state: observation.runtime?.state ?? null,
      generation: observation.runtime?.generation ?? null,
      dueAt: observation.runtime?.dueAt ?? null,
      ticketId: observation.runtime?.ticketId ?? null,
      watchdogAt: observation.runtime?.watchdogAt ?? null,
      attempt: observation.runtime?.attempt ?? null,
      lastError: observation.runtime?.lastError ?? null,
    },
    work: {
      pendingCount: observation.work?.pendingCount ?? 0,
      claimedCount: observation.work?.claimedCount ?? 0,
      matchesCurrentAction: observation.work?.matchesCurrentAction === true,
      nextDueAt: observation.work?.nextDueAt ?? null,
      leaseUntil: observation.work?.leaseUntil ?? null,
      attempts: observation.work?.attempts ?? 0,
    },
    elapsedMs,
  };
}

/** Pure fail-fast evaluator. Progress is an authoritative revision/epoch change only. */
export function advanceBotProgressTracker(previous, observation, now) {
  const key = progressKey(observation);
  const progressed = previous.progressKey === null || key !== previous.progressKey;
  const tracker = {
    progressKey: key,
    lastProgressAt: progressed ? now : previous.lastProgressAt,
    epochs: new Set(previous.epochs),
    revisions: new Set(previous.revisions),
    heroComplete: previous.heroComplete || observation.heroComplete === true,
    playingSeen: previous.playingSeen || observation.status === "playing",
  };
  if (Number.isSafeInteger(observation.publicEpoch)) tracker.epochs.add(observation.publicEpoch);
  if (typeof observation.revisionCorrelation === "string" && observation.revisionCorrelation) tracker.revisions.add(observation.revisionCorrelation);

  const elapsedMs = Math.max(0, now - previous.startedAt);
  const expectedDueAt = expectedWake(observation);
  const result = { tracker, progressed, success: false, failure: null, lastProgressAt: tracker.lastProgressAt };
  const fail = (code) => { result.failure = { code, trace: safeTrace(observation, elapsedMs, expectedDueAt) }; };

  if (observation.requestTimedOut === true) fail("observer_request_timeout");
  else if (observation.runtime?.state === "failed") fail("runtime_failed");
  else if (observation.status === "finished" || observation.eligibleBot !== true) {
    // A canonical terminal room, a legitimate human decision, or a canonical
    // future hold is not a Bot stall.
  } else if (!activeRuntimeStates.has(observation.runtime?.state)
    || expectedDueAt === null && observation.work?.matchesCurrentAction !== true) {
    fail("eligible_bot_without_durable_wake");
  } else if (expectedDueAt !== null && now > expectedDueAt + BOT_STALL_GRACE_MS) {
    fail("eligible_bot_past_due");
  } else if (now - tracker.lastProgressAt > BOT_CHECKPOINT_DEADLINE_MS) {
    fail("checkpoint_exceeded_smoke_budget");
  }

  result.success = !result.failure && tracker.heroComplete && tracker.playingSeen
    && tracker.epochs.size >= 4 && tracker.revisions.size >= 15;
  return result;
}

export function createBotProgressTracker(startedAt) {
  return { startedAt, progressKey: null, lastProgressAt: startedAt, epochs: new Set(), revisions: new Set(), heroComplete: false, playingSeen: false };
}
