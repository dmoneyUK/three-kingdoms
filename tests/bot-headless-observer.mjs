export const BOT_STALL_GRACE_MS = 10_000;
export const BOT_CHECKPOINT_DEADLINE_MS = 60_000;
export const BOT_SMOKE_DEADLINE_MS = 180_000;
export const BOT_SMOKE_WATCHDOG_MS = 210_000;
export const BOT_PROGRESS_PROFILES = Object.freeze({
  LOCAL_SUSTAINED: "local-sustained",
  HOSTED_INTEGRATION: "hosted-integration",
  FULL_MATCH: "full-match-ad-hoc",
});

const validProfiles = new Set(Object.values(BOT_PROGRESS_PROFILES));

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

function resolveProfile(profile) {
  if (validProfiles.has(profile)) return profile;
  throw new TypeError(`Unknown Bot progression test profile: ${String(profile)}`);
}

/** Pure CLI selection: the automated --run path is hosted integration; sustained progression stays local. */
export function selectBotHeadlessProfile(args = []) {
  if (args.includes("--full-match")) return { profile: BOT_PROGRESS_PROFILES.FULL_MATCH, fullMatch: true };
  if (args.includes("--run")) return { profile: BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION, fullMatch: false };
  return { profile: BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED, fullMatch: false };
}

function elapsedFrom(startedAt, timestamp) {
  return Number.isSafeInteger(timestamp) ? Math.max(0, timestamp - startedAt) : null;
}

export function botProgressTimingSummary(tracker) {
  const durations = [...(tracker.observerRequestDurationsMs ?? [])].sort((left, right) => left - right);
  const median = durations.length === 0 ? null : durations.length % 2 === 1
    ? durations[Math.floor(durations.length / 2)]
    : (durations[durations.length / 2 - 1] + durations[durations.length / 2]) / 2;
  const percentile = (fraction) => durations.length
    ? durations[Math.max(0, Math.ceil(fraction * durations.length) - 1)] : null;
  const firstPlayingMs = elapsedFrom(tracker.startedAt, tracker.firstPlayingAt);
  const postSetupStartToPlayingMs = firstPlayingMs !== null && Number.isSafeInteger(tracker.setupAndStartMs)
    ? Math.max(0, firstPlayingMs - tracker.setupAndStartMs) : null;
  return {
    setupAndStartMs: tracker.setupAndStartMs,
    postSetupStartToPlayingMs,
    startRequestWallMs: tracker.startRequestWallMs ?? null,
    firstPlayingMs,
    firstHandoffMs: elapsedFrom(tracker.startedAt, tracker.firstHandoffAt),
    successorProofMs: elapsedFrom(tracker.startedAt, tracker.successorProofAt),
    observerRequestCount: tracker.observerRequestCount ?? 0,
    observerRequestWallMs: {
      samples: durations.length,
      min: durations[0] ?? null,
      median,
      p50Ms: percentile(0.50),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99),
      max: durations.at(-1) ?? null,
    },
  };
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

function hasHealthyHostedObligation(observation) {
  if (observation.eligibleBot === true) {
    const runtime = observation.runtime ?? {};
    const activeDurableRuntime = activeRuntimeStates.has(runtime.state) && runtime.durable === true;
    const currentWork = observation.work?.matchesCurrentAction === true
      && ["pending", "claimed"].includes(observation.work?.status);
    const hasWake = finiteTime(runtime.dueAt) !== null || finiteTime(runtime.watchdogAt) !== null || currentWork;
    return activeDurableRuntime && hasWake;
  }
  const kind = canonicalKind(observation);
  const canonicalTimer = finiteTime(observation.canonicalDueAt) !== null && kind !== null;
  const immediateCheckpoint = kind !== null && immediateCheckpointKinds.has(kind);
  return (canonicalTimer || immediateCheckpoint) && hasDurableTimerWake(observation);
}

function hostedFunctionalCheckpointsMet(tracker) {
  return tracker.heroComplete && tracker.playingSeen && tracker.firstPlayingEpoch !== null
    && tracker.handoffEpoch !== null && tracker.successorRevisions.size >= 2
    && tracker.successorPlayObserved && tracker.revisions.size >= 15;
}

function deadlineClassification(observation, tracker, now) {
  const recentlyProgressed = now - tracker.lastProgressAt <= BOT_CHECKPOINT_DEADLINE_MS;
  return recentlyProgressed && hasHealthyHostedObligation(observation)
    ? "budget_exceeded_with_recent_progress" : "stalled";
}

function safeTrace(observation, tracker, now, expectedDueAt) {
  const runtime = observation.runtime ?? {};
  const work = observation.work ?? {};
  const epochs = Array.from(tracker.epochs).sort((left, right) => left - right).slice(-16);
  return {
    profile: tracker.profile,
    roomId: safeRoomId(observation.roomId),
    status: safeLabel(observation.status),
    phase: safeLabel(observation.phase),
    currentActionKind: safeLabel(observation.currentActionKind),
    revisionCorrelation: safeLabel(observation.revisionCorrelation),
    publicEpoch: Number.isSafeInteger(observation.publicEpoch) ? observation.publicEpoch : null,
    firstPlayingEpoch: tracker.firstPlayingEpoch,
    lastPlayingEpoch: tracker.lastPlayingEpoch,
    handoffEpoch: tracker.handoffEpoch,
    observedEpochs: epochs,
    observedPlayingEpochs: Array.from(tracker.playingEpochs).sort((left, right) => left - right).slice(-16),
    observedRevisionCount: tracker.revisions.size,
    observedPlayingRevisionCount: tracker.playingRevisions.size,
    successorRevisionCount: tracker.successorRevisions.size,
    successorPlayObserved: tracker.successorPlayObserved,
    eligibleBot: observation.eligibleBot === true,
    humanEligible: observation.humanEligible === true,
    canonicalObligationKind: canonicalKind(observation),
    canonicalDueAt: finiteTime(observation.canonicalDueAt),
    expectedDueAt,
    runtime: {
      state: safeLabel(runtime.state),
      durable: runtime.durable === true,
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
    phaseTiming: botProgressTimingSummary(tracker),
    transitions: tracker.transitions.slice(-12),
    ...(observation.overallTimeout === true ? {
      deadlineClassification: deadlineClassification(observation, tracker, now),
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
  const revision = typeof observation.revisionCorrelation === "string" && observation.revisionCorrelation
    ? observation.revisionCorrelation : null;
  const epochBackwards = observation.status === "playing" && Number.isSafeInteger(observation.publicEpoch)
    && previous.lastPlayingEpoch !== null && observation.publicEpoch < previous.lastPlayingEpoch;
  const progressed = previous.progressKey === null || !epochBackwards && key !== previous.progressKey;
  const canonicalDueAt = finiteTime(observation.canonicalDueAt);
  const immediateCheckpoint = immediateCheckpointKinds.has(canonicalKind(observation));
  const timerOnly = observation.status === "playing" && observation.eligibleBot !== true
    && (canonicalDueAt !== null || immediateCheckpoint);
  const timerKey = timerOnly
    ? `${progressed ? key : previous.progressKey ?? key}|${observation.currentActionKind ?? ""}|${canonicalKind(observation) ?? ""}|${canonicalDueAt ?? "immediate"}` : null;
  const timerObservedAt = timerKey === null ? null
    : timerKey === previous.timerCheckpointKey && Number.isSafeInteger(previous.timerObservedAt)
      ? previous.timerObservedAt : now;
  const activeNoOwner = observation.allBotMode === true
    && (observation.status === "playing" || observation.status === "heroes")
    && observation.eligibleBot !== true && canonicalDueAt === null && !immediateCheckpoint;
  const progressIdentity = progressed ? key : previous.progressKey ?? key;
  const noActionKey = activeNoOwner ? progressIdentity : null;
  const noActionSince = noActionKey === null ? null
    : noActionKey === previous.noActionKey && Number.isSafeInteger(previous.noActionSince)
      ? previous.noActionSince : now;
  const requestDuration = Number.isFinite(observation.observerRequestDurationMs)
    && observation.observerRequestDurationMs >= 0 ? Math.round(observation.observerRequestDurationMs) : null;
  const observerRequestDurationsMs = [...(previous.observerRequestDurationsMs ?? [])];
  if (requestDuration !== null) {
    observerRequestDurationsMs.push(requestDuration);
    if (observerRequestDurationsMs.length > 800) observerRequestDurationsMs.shift();
  }
  const tracker = {
    startedAt: previous.startedAt,
    profile: previous.profile,
    setupAndStartMs: previous.setupAndStartMs,
    startRequestWallMs: previous.startRequestWallMs ?? null,
    progressKey: progressed ? key : previous.progressKey,
    lastProgressAt: progressed ? now : previous.lastProgressAt,
    timerCheckpointKey: timerKey,
    timerObservedAt,
    noActionKey,
    noActionSince,
    epochs: new Set(previous.epochs),
    revisions: new Set(previous.revisions),
    playingEpochs: new Set(previous.playingEpochs),
    playingRevisions: new Set(previous.playingRevisions),
    successorRevisions: new Set(previous.successorRevisions),
    lastRevisionCorrelation: previous.lastRevisionCorrelation ?? null,
    heroComplete: previous.heroComplete || observation.heroComplete === true,
    playingSeen: previous.playingSeen || observation.status === "playing",
    firstPlayingEpoch: previous.firstPlayingEpoch ?? null,
    lastPlayingEpoch: previous.lastPlayingEpoch ?? null,
    handoffEpoch: previous.handoffEpoch ?? null,
    firstPlayingAt: previous.firstPlayingAt ?? null,
    firstHandoffAt: previous.firstHandoffAt ?? null,
    successorProofAt: previous.successorProofAt ?? null,
    successorPlayObserved: previous.successorPlayObserved === true,
    hostedSuccess: previous.hostedSuccess === true,
    observerRequestCount: (previous.observerRequestCount ?? 0) + (requestDuration === null ? 0 : 1),
    observerRequestDurationsMs,
    transitions: [...(previous.transitions ?? [])],
    transitionKey: previous.transitionKey ?? null,
  };
  if (Number.isSafeInteger(observation.publicEpoch)) {
    addBounded(tracker.epochs, observation.publicEpoch, 16);
    if (observation.status === "playing") {
      tracker.firstPlayingEpoch ??= observation.publicEpoch;
      tracker.firstPlayingAt ??= now;
      if (tracker.lastPlayingEpoch === null || observation.publicEpoch >= tracker.lastPlayingEpoch) {
        const monotonicPlayingSample = tracker.lastPlayingEpoch === null || observation.publicEpoch >= tracker.lastPlayingEpoch;
        if (tracker.lastPlayingEpoch === null || observation.publicEpoch > tracker.lastPlayingEpoch) {
          if (tracker.handoffEpoch === null && observation.publicEpoch > tracker.firstPlayingEpoch) {
            tracker.handoffEpoch = observation.publicEpoch;
            tracker.firstHandoffAt = now;
          }
          tracker.lastPlayingEpoch = observation.publicEpoch;
        }
        addBounded(tracker.playingEpochs, observation.publicEpoch, 16);
        if (revision) addBounded(tracker.playingRevisions, revision, 1_024);
        const revisionChanged = revision !== null && revision !== (previous.lastRevisionCorrelation ?? null);
        if (tracker.handoffEpoch !== null && observation.publicEpoch === tracker.handoffEpoch
          && monotonicPlayingSample && revisionChanged) {
          addBounded(tracker.successorRevisions, revision, 1_024);
          if (observation.phase === "play" || typeof observation.phase === "string" && observation.phase.startsWith("play-")) {
            tracker.successorPlayObserved = true;
          }
          if (tracker.successorProofAt === null && tracker.successorRevisions.size >= 2 && tracker.successorPlayObserved) {
            tracker.successorProofAt = now;
          }
        }
      }
    }
  }
  if (revision) {
    addBounded(tracker.revisions, revision, 1_024);
    tracker.lastRevisionCorrelation = revision;
  }
  const transition = transitionRecord(observation, now, previous.startedAt);
  const transitionIdentity = { ...transition };
  delete transitionIdentity.elapsedMs;
  const transitionKey = JSON.stringify(transitionIdentity);
  if (transitionKey !== tracker.transitionKey) {
    tracker.transitions.push(transition);
    if (tracker.transitions.length > 12) tracker.transitions.shift();
    tracker.transitionKey = transitionKey;
  }

  const expectedDueAt = expectedWake(observation);
  const result = { tracker, progressed, success: false, failure: null, lastProgressAt: tracker.lastProgressAt };
  const fail = (code) => { result.failure = { code, trace: safeTrace(observation, tracker, now, expectedDueAt) }; };
  const localCheckpointsMet = tracker.heroComplete && tracker.playingSeen
    && tracker.epochs.size >= 4 && tracker.revisions.size >= 15;
  const hostedCheckpointsMet = hostedFunctionalCheckpointsMet(tracker);
  const terminalCheckpointWasAlreadyAccepted = previous.profile === BOT_PROGRESS_PROFILES.FULL_MATCH
    && observation.status === "finished"
    || previous.profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION && previous.hostedSuccess
    || previous.profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED && localCheckpointsMet;

  if (observation.overallTimeout === true) fail("smoke_deadline");
  else if (observation.requestTimedOut === true) fail("observer_request_timeout");
  else if (terminalStatuses.has(observation.status) && !terminalCheckpointWasAlreadyAccepted) fail("smoke_ended_before_checkpoints");
  else if (observation.runtime?.state === "failed") fail("runtime_failed");
  else if (terminalStatuses.has(observation.status)) {
    if (previous.profile === BOT_PROGRESS_PROFILES.FULL_MATCH && observation.status === "finished") {
      // The explicit ad hoc full-match runner owns terminal validation.
    } else if (previous.profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION && previous.hostedSuccess) {
      result.success = true;
    } else if (previous.profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED && localCheckpointsMet) {
      result.success = true;
    } else fail("smoke_ended_before_checkpoints");
  }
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

  if (!result.failure && !result.success) {
    if (previous.profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED && localCheckpointsMet) result.success = true;
    else if (previous.profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION && hostedCheckpointsMet
      && hasHealthyHostedObligation(observation)) result.success = true;
  }
  tracker.hostedSuccess = previous.hostedSuccess || previous.profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION
    && result.success === true;
  result.phaseTiming = botProgressTimingSummary(tracker);

  return result;
}

export function createBotProgressTracker(startedAt, profile = BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED,
  { setupAndStartAt = null, startRequestWallMs = null } = {}) {
  const resolvedProfile = resolveProfile(profile);
  return { startedAt, profile: resolvedProfile,
    setupAndStartMs: elapsedFrom(startedAt, setupAndStartAt),
    startRequestWallMs: Number.isFinite(startRequestWallMs) && startRequestWallMs >= 0 ? Math.round(startRequestWallMs) : null,
    progressKey: null, lastProgressAt: startedAt, timerCheckpointKey: null,
    timerObservedAt: null, noActionKey: null, noActionSince: null, epochs: new Set(), revisions: new Set(),
    heroComplete: false, playingSeen: false, firstPlayingEpoch: null, lastPlayingEpoch: null,
    playingEpochs: new Set(), playingRevisions: new Set(), successorRevisions: new Set(), lastRevisionCorrelation: null,
    handoffEpoch: null, firstPlayingAt: null, firstHandoffAt: null, successorProofAt: null,
    successorPlayObserved: false, hostedSuccess: false, observerRequestCount: 0, observerRequestDurationsMs: [],
    transitions: [], transitionKey: null };
}
