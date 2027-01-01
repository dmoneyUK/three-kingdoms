import assert from "node:assert/strict";
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { createHmac, randomBytes } from "node:crypto";
import { dirname } from "node:path";
import {
  BOT_PROGRESS_PROFILES,
  BOT_SMOKE_DEADLINE_MS,
  BOT_SMOKE_WATCHDOG_MS,
  advanceBotProgressTracker,
  botProgressTimingSummary,
  createBotProgressTracker,
  selectBotHeadlessProfile,
} from "../bot-headless-observer.mjs";
import { createStagingServerDiagnosticsEvidence } from "../../scripts/ai-staging-hosted-evidence.mjs";
import { botTestLifecycleCleanupDeadline } from "../../worker/bot-test-lifecycle.ts";

const baseUrl = process.env.GAME_TEST_URL ?? process.env.STAGING_URL ?? "http://localhost:3137";
const REQUEST_TIMEOUT_MS = 10_000;
const FULL_MATCH_DEADLINE_MS = 780_000; // D71: explicit ad hoc only; never invoked automatically.
export const FOUR_BOT_SMOKE_HANDS_BY_SEAT = Object.freeze({
  0: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"]),
  1: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"]),
  2: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"]),
  3: Object.freeze(["Attack", "Attack", "Dodge", "Dodge"]),
});

function safeError(status, data) {
  if (status === 0 || status >= 500) return `transport-${status || "error"}`;
  const message = data && typeof data.error === "string" ? data.error : `http-${status}`;
  return message.replace(/[A-Z0-9]{5}/g, "<room>").slice(0, 160);
}

async function jsonFetch(url, init = {}, deadlineAt = null) {
  const remainingMs = deadlineAt === null ? REQUEST_TIMEOUT_MS : deadlineAt - Date.now();
  if (remainingMs <= 0) return { status: 0, data: null, timedOut: true };
  const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, remainingMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* Report a bounded status only. */ }
    return { status: response.status, data, timedOut: false };
  } catch (error) {
    return { status: 0, data: null, timedOut: error?.name === "AbortError" };
  } finally {
    clearTimeout(timer);
  }
}

function post(action, values = {}, deadlineAt = null) {
  return jsonFetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...values }),
  }, deadlineAt);
}

function lifecycleEvidence(result, expectedRoomId, httpStatus = null, transportTimedOut = null) {
  const identityMatches = result?.roomId === expectedRoomId;
  const closure = identityMatches && ["pending", "closed", "already_terminal", "failed"].includes(result?.closure)
    ? result.closure : "unverified";
  return {
    roomId: expectedRoomId ?? null,
    closure,
    httpStatus: Number.isSafeInteger(httpStatus) && httpStatus >= 0 && httpStatus <= 599 ? httpStatus : null,
    transportTimedOut: typeof transportTimedOut === "boolean" ? transportTimedOut : null,
    runtimeIdle: identityMatches && typeof result.runtimeIdle === "boolean" ? result.runtimeIdle : null,
    pendingWorkCount: identityMatches && Number.isSafeInteger(result.pendingWorkCount) ? result.pendingWorkCount : null,
    claimedWorkCount: identityMatches && Number.isSafeInteger(result.claimedWorkCount) ? result.claimedWorkCount : null,
    leaseActive: identityMatches && typeof result.leaseActive === "boolean" ? result.leaseActive : null,
    alarmCleared: identityMatches && typeof result.alarmCleared === "boolean" ? result.alarmCleared : null,
  };
}

function lifecycleCleanupError(message, roomId, result, httpStatus = null, transportTimedOut = null) {
  const evidence = lifecycleEvidence(result, roomId, httpStatus, transportTimedOut);
  const error = new Error(`${message}: ${JSON.stringify(evidence)}`);
  error.lifecycleEvidence = evidence;
  return error;
}

async function closeAuthorizedTestRoom({ code, token, roomId, smokeStartedAt, fallbackArmed, postRequest = post }) {
  const deadlineAt = fallbackArmed
    ? botTestLifecycleCleanupDeadline(smokeStartedAt, Date.now())
    : Date.now() + 20_000;
  let latest = null;
  let latestStatus = null;
  let latestTimedOut = null;
  while (Date.now() < deadlineAt) {
    const response = await postRequest("stop_all_bot_test", { code, token, roomId }, deadlineAt);
    latest = response.data;
    latestStatus = response.status;
    latestTimedOut = response.timedOut === true;
    if (response.status === 200 && latest && ["closed", "already_terminal"].includes(latest.closure)
      && latest.roomId === roomId && latest.runtimeIdle === true && latest.pendingWorkCount === 0
          && latest.claimedWorkCount === 0 && latest.leaseActive === false && latest.alarmCleared === true) {
      return { ...latest, httpStatus: response.status, transportTimedOut: response.timedOut === true };
    }
    if (response.status !== 202 || latest?.closure !== "pending") {
      throw lifecycleCleanupError(`Test Mode room closure failed: status=${response.status}`, roomId, latest,
        response.status, response.timedOut === true);
    }
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(250, remainingMs)));
  }
  throw lifecycleCleanupError("Test Mode room closure exceeded its bounded cleanup deadline", roomId, latest,
    latestStatus, latestTimedOut);
}

function observe(code, token, deadlineAt = null) {
  const query = new URLSearchParams({ code, token, botRuntimeObserver: "1" });
  return jsonFetch(`${baseUrl}/api/rooms?${query}`, {}, deadlineAt);
}

function throwProgressFailure(result, label = "Bot runtime failure") {
  const failure = result.failure ?? { code: "unknown_failure", trace: {} };
  const classification = failure.trace?.deadlineClassification;
  const failureLabel = failure.code === "smoke_deadline"
    ? classification === "budget_exceeded_with_recent_progress"
      ? "Hosted integration budget exceeded with recent progress"
      : "Hosted integration stalled at its fixed budget"
    : label;
  const error = new Error(`${failureLabel}: ${JSON.stringify(failure)}`);
  error.botSmokeFailure = { code: failure.code, trace: failure.trace };
  throw error;
}

// Local deadline evidence only. Revision correlations stay in memory and only
// their per-epoch cardinality is reported. No additional observer requests.
function createLocalDeadlineEvidence(startedAt, deadlineMs) {
  const epochs = new Map();
  const intervals = new Map();
  const observerSpanLimit = 64;
  const observerSpans = [];
  let observerWallMs = 0;
  let observerRequests = 0;
  let maxObserverRequestWallMs = 0;
  let maxSampleGapMs = 0;
  let unavailableSamples = 0;
  let repeatedRevisionSamples = 0;
  let changedRevisionSamples = 0;
  let last = null;
  let previous = null;
  const enumValue = (value, allowed) => allowed.includes(value) ? value : null;
  const label = (value, allowed) => value == null ? "none" : enumValue(value, allowed) ?? "other";
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const actions = ["turn", "none", "response", "trigger", "dying", "harvest", "target_card", "borrowed_sword",
    "card_distribution", "deck_reorder", "negation_window", "shared_response_window"];
  const phases = ["draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw", "play", "play-struck",
    "response", "dying", "resolving", "discard", "finished"];
  const workStates = ["pending", "claimed", "waiting_for_human", "consumed", "unsupported", "stale", "failed"];
  const dueState = (value, now) => count(value) === null ? "none" : value > now ? "future" : "due";
  const bucketFor = labels => {
    let key = JSON.stringify(labels);
    if (!intervals.has(key) && intervals.size >= 24) {
      key = "overflow";
      labels = { group: "other" };
    }
    if (!intervals.has(key)) intervals.set(key, { ...labels, requests: 0, observerWallMs: 0,
      intervals: 0, waitingMs: 0, actionOrReadyMs: 0, unknownMs: 0 });
    return intervals.get(key);
  };
  return {
    observe(view, now, durationMs) {
      const wallMs = Math.min(BOT_SMOKE_WATCHDOG_MS, Math.max(0, durationMs));
      observerWallMs += wallMs;
      maxObserverRequestWallMs = Math.max(maxObserverRequestWallMs, wallMs);
      observerRequests += 1;
      // Preserve only bounded, anonymous request intervals. The final diagnostic
      // read can finish after the deadline and is kept separate from its budget.
      const startOffsetMs = now - durationMs - startedAt;
      const endOffsetMs = now - startedAt;
      observerSpans.push({
        startOffsetMs: Number.isSafeInteger(startOffsetMs) && startOffsetMs >= 0 ? startOffsetMs : null,
        endOffsetMs: Number.isSafeInteger(endOffsetMs) && endOffsetMs >= 0 ? endOffsetMs : null,
        epoch: count(view?.publicEpoch),
      });
      if (observerSpans.length > observerSpanLimit) observerSpans.shift();
      const elapsedMs = Math.min(BOT_SMOKE_WATCHDOG_MS, Math.max(0, now - startedAt));
      const previousEpoch = previous?.epoch ?? null;
      const sampleGapMs = previous ? Math.max(0, elapsedMs - previous.elapsedMs) : 0;
      // Attribute each sampled interval to its preceding observation. Due times stay in memory.
      if (previous) {
        const delta = sampleGapMs;
        maxSampleGapMs = Math.max(maxSampleGapMs, delta);
        const revision = typeof view?.revisionCorrelation === "string" ? view.revisionCorrelation : null;
        if (revision && previous.revision) {
          if (revision === previous.revision) repeatedRevisionSamples += 1;
          else changedRevisionSamples += 1;
        }
        const bucket = previous.bucket;
        bucket.intervals += 1;
        if (!previous.available) bucket.unknownMs += delta;
        else if (previous.running || previous.dueAt === null && previous.eligible) bucket.actionOrReadyMs += delta;
        else if (previous.dueAt === null) bucket.waitingMs += delta;
        else {
          const waiting = Math.min(delta, Math.max(0, previous.dueAt - startedAt - previous.elapsedMs));
          bucket.waitingMs += waiting;
          bucket.actionOrReadyMs += delta - waiting;
        }
      }
      const bucket = bucketFor(view ? {
        action: label(view.currentActionKind, actions), phase: label(view.phase, phases),
        work: label(view.work?.status, workStates), canonicalDue: dueState(view.canonicalDueAt, now),
        runtimeDue: dueState(view.runtime?.dueAt, now),
      } : { group: "unavailable" });
      bucket.requests += 1;
      bucket.observerWallMs += wallMs;
      const dueTimes = view ? [view.canonicalDueAt, view.runtime?.dueAt].filter(value => count(value) !== null) : [];
      if (!view) unavailableSamples += 1;
      const epoch = count(view?.publicEpoch);
      previous = { bucket, elapsedMs, epoch, available: Boolean(view), eligible: view?.eligibleBot === true,
        revision: typeof view?.revisionCorrelation === "string" ? view.revisionCorrelation : null,
        running: view?.work?.status === "claimed" || view?.runtime?.state === "running",
        dueAt: dueTimes.length ? Math.min(...dueTimes) : null };
      if (!view) return;
      if (epoch !== null) {
        const sample = epochs.get(epoch) ?? { firstMs: elapsedMs, lastMs: elapsedMs, samples: 0,
          revisions: new Set(), firstPlayingMs: null, lastPlayingMs: null, playingSamples: 0,
          playingRevisions: new Set(), maxObserverRequestWallMs: 0, maxSampleGapMs: 0, actions: new Map() };
        sample.lastMs = elapsedMs;
        sample.samples += 1;
        sample.maxObserverRequestWallMs = Math.max(sample.maxObserverRequestWallMs, wallMs);
        // Only consecutive observations of this epoch contribute to its gap.
        if (previousEpoch === epoch) sample.maxSampleGapMs = Math.max(sample.maxSampleGapMs, sampleGapMs);
        if (typeof view.revisionCorrelation === "string") sample.revisions.add(view.revisionCorrelation);
        const action = label(view.currentActionKind, actions);
        const actionSample = sample.actions.get(action) ?? { samples: 0, playingSamples: 0, revisions: new Set() };
        actionSample.samples += 1;
        if (typeof view.revisionCorrelation === "string") actionSample.revisions.add(view.revisionCorrelation);
        if (view.status === "playing") {
          sample.firstPlayingMs ??= elapsedMs;
          sample.lastPlayingMs = elapsedMs;
          sample.playingSamples += 1;
          actionSample.playingSamples += 1;
          if (typeof view.revisionCorrelation === "string") sample.playingRevisions.add(view.revisionCorrelation);
        }
        sample.actions.set(action, actionSample);
        epochs.set(epoch, sample);
      }
      last = { elapsedMs,
        runtime: enumValue(view.runtime?.state, ["idle", "scheduled", "retry_scheduled", "issued", "running", "failed"]),
        work: enumValue(view.work?.status, ["pending", "claimed", "waiting_for_human", "consumed", "unsupported", "stale", "failed"]),
        pendingCount: count(view.work?.pendingCount), claimedCount: count(view.work?.claimedCount) };
    },
    summary() {
      // These are observation-completion gaps, not execution times or a count of all committed revisions.
      return { observerRequests, observerWallMs, maxObserverRequestWallMs, maxSampleGapMs, unavailableSamples,
        deadlineOffsetMs: deadlineMs, observerSpanEvidence: { limit: observerSpanLimit,
          omitted: Math.max(0, observerRequests - observerSpans.length), entries: observerSpans },
        repeatedRevisionSamples, changedRevisionSamples, sampledIntervals: [...intervals.values()],
        epochs: [...epochs].map(([epoch, sample]) => ({ epoch, firstMs: sample.firstMs, lastMs: sample.lastMs,
          samples: sample.samples, revisionCount: sample.revisions.size, firstPlayingMs: sample.firstPlayingMs,
          lastPlayingMs: sample.lastPlayingMs, playingSamples: sample.playingSamples,
          playingRevisionCount: sample.playingRevisions.size, maxObserverRequestWallMs: sample.maxObserverRequestWallMs,
          maxSampleGapMs: sample.maxSampleGapMs, actions: [...sample.actions].map(([action, value]) => ({
            action, samples: value.samples, playingSamples: value.playingSamples, revisionCount: value.revisions.size,
          })) })), last };
    },
  };
}

function assertObserverPrivacy(view) {
  assert.deepEqual(Object.keys(view).sort(), [
    "allBotMode", "canonicalDueAt", "canonicalObligationKind", "currentActionKind", "eligibleBot",
    "heroComplete", "humanEligible", "phase", "publicEpoch", "revisionCorrelation", "roomId", "runtime",
    "seatCount", "selectedHeroCount", "status", "work",
  ].sort(), "headless observer must return its whitelisted public runtime projection only");
  assert.equal(view.allBotMode, true, "the four-Bot smoke explicitly identifies its all-Bot mode");
  assert.equal(view.humanEligible, false, "the non-seated controller is never treated as a human action owner");
  const serialized = JSON.stringify(view);
  if (/"(?:hand|role|token|pending_json|private)"\s*:/i.test(serialized)) {
    throw new Error("The public projection exposed private data; response details are redacted.");
  }
}

export async function runFourBotHeadless({ fullMatch = false,
  profile = fullMatch ? BOT_PROGRESS_PROFILES.FULL_MATCH : BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED,
  deadlineMs = fullMatch ? FULL_MATCH_DEADLINE_MS : BOT_SMOKE_DEADLINE_MS,
  localC07D1AwaitEvidence = false, onRoomCreated, onObservation, onLocalDeadline, postRequest = post } = {}) {
  if (![BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED, BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION, BOT_PROGRESS_PROFILES.FULL_MATCH].includes(profile)) {
    throw new TypeError(`Unsupported four-Bot progression profile: ${String(profile)}`);
  }
  if (fullMatch !== (profile === BOT_PROGRESS_PROFILES.FULL_MATCH)) {
    throw new TypeError("Full-match ad hoc mode must be selected separately from the two smoke profiles.");
  }
  if (localC07D1AwaitEvidence && profile !== BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED) {
    throw new TypeError("C07 D1 evidence is limited to the local sustained test.");
  }
  if (profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION && deadlineMs > BOT_SMOKE_DEADLINE_MS) {
    throw new RangeError(`Hosted integration smoke cannot exceed ${BOT_SMOKE_DEADLINE_MS}ms.`);
  }
  const startedAt = Date.now();
  const overallDeadline = startedAt + deadlineMs;
  const created = await postRequest("create", {
    name: localC07D1AwaitEvidence ? "C07 D1 local smoke" : "Headless Test Controller",
  }, overallDeadline);
  assert.equal(created.status, 201, `all-Bot Test Mode create failed: ${safeError(created.status, created.data)}`);
  const code = created.data?.room?.code;
  const token = created.data?.token;
  assert.match(String(code), /^[A-Z0-9]{5}$/, "Test Mode must return an opaque room code");
  assert.equal(typeof token, "string", "Test Mode must return an authenticated controller credential");
  const enabled = await postRequest("enable_all_bot_test_mode", { code, token }, overallDeadline);
  assert.equal(enabled.status, 200, `all-Bot Test Mode enable failed: ${safeError(enabled.status, enabled.data)}`);
  const roomId = enabled.data?.roomId;

  let result;
  let originalFailure = null;
  let cleanupFailure = null;
  let closure = null;
  let smokeStartedAt = Date.now();
  let fallbackArmed = false;
  try {
    assert.match(String(roomId), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      "authorized Test Mode enable must return the immutable room UUID for exact cleanup");
    if (typeof onRoomCreated === "function") await onRoomCreated({ roomId });
    assert.equal(enabled.data.room.isTestController, true);
    assert.equal(enabled.data.room.players.length, 0, "the controller never occupies a player seat");
    for (let index = 0; index < 4; index += 1) {
      const added = await postRequest("add_bot", { code, token, requestId: crypto.randomUUID() }, overallDeadline);
      assert.equal(added.status, 201, `Bot ${index + 1} admission failed: ${safeError(added.status, added.data)}`);
    }
    const fifth = await postRequest("add_bot", { code, token, requestId: crypto.randomUUID() }, overallDeadline);
    assert.equal(fifth.status, 409, "Test Mode must reject a fifth Bot seat");
    const configured = await postRequest("configure_test_hands", {
      code, token, presetId: "custom", handsBySeat: FOUR_BOT_SMOKE_HANDS_BY_SEAT, expectedRevision: 0,
    }, overallDeadline);
    assert.equal(configured.status, 200, `Test Mode fixture configuration failed: ${safeError(configured.status, configured.data)}`);

    const hostedLifecycle = profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION;
    smokeStartedAt = Date.now();
    fallbackArmed = hostedLifecycle;
    const startRequestStartedAt = Date.now();
    const started = await postRequest("start", { code, token, ...(hostedLifecycle ? { smokeLifecycle: true } : {}) }, overallDeadline);
    const startRequestWallMs = Date.now() - startRequestStartedAt;
    assert.equal(started.status, 200, `canonical all-Bot start failed: ${safeError(started.status, started.data)}`);
    assert.equal(started.data?.room?.players?.length, 4, "canonical start must contain four seated Bots");
    assert.equal(started.data?.room?.isTestController, true);
    assert.equal(started.data?.room?.myHand?.length, 0, "controller has no private hand projection");
    assert.ok(started.data.room.players.every((player) => player.isBot === true && player.isTestPlayer !== true));
    assert.ok(started.data.room.players.every((player) => player.handCards?.length === 0),
      "the deterministic fixture does not expose any Bot's private opening hand");
    assert.equal(JSON.stringify(started.data.room).includes("hosted-v1"), false,
      "the internal fixture marker is not part of the controller or public room projection");

    const setupAndStartAt = Date.now();
    if (setupAndStartAt >= overallDeadline) {
      throw new Error(`Four-Bot smoke deadline reached during setup; elapsedMs=${setupAndStartAt - startedAt}`);
    }
    let tracker = createBotProgressTracker(startedAt, profile, { setupAndStartAt, startRequestWallMs });
    const localDeadlineEvidence = profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED
      ? createLocalDeadlineEvidence(startedAt, deadlineMs) : null;
    let latestResult = null;
    let last = null;
    let deadlineObservationAvailable = false;
    let deadlineDiagnosticRead = false;
    while (Date.now() < overallDeadline) {
      const requestStartedAt = Date.now();
      const response = await observe(code, token, overallDeadline);
      const now = Date.now();
      const observerRequestDurationMs = now - requestStartedAt;
      localDeadlineEvidence?.observe(response.status === 200 && response.data && typeof response.data === "object"
        ? response.data : null, now, observerRequestDurationMs);
      const atDeadline = now >= overallDeadline;
      if (atDeadline) deadlineDiagnosticRead = true;
      if (response.status !== 200 || !response.data || typeof response.data !== "object") {
        const result = advanceBotProgressTracker(tracker, { requestTimedOut: response.status === 0,
          ...(atDeadline ? { overallTimeout: true } : {}), observerRequestDurationMs,
          roomId: null, status: null, phase: null, eligibleBot: false, runtime: { state: "failed" }, work: {} }, now);
        tracker = result.tracker;
        latestResult = result;
        if (atDeadline && result.failure?.code === "smoke_deadline") break;
        throwProgressFailure(result, `headless observer failed: ${safeError(response.status, response.data)}`);
      }
      const view = response.data;
      assertObserverPrivacy(view);
      last = view;
      if (typeof onObservation === "function") await onObservation({ roomId: view.roomId,
        status: view.status, phase: view.phase, publicEpoch: view.publicEpoch });
      if (atDeadline) deadlineObservationAvailable = true;
      const result = advanceBotProgressTracker(tracker, { ...view, allBotMode: true,
        observerRequestDurationMs, ...(atDeadline ? { overallTimeout: true } : {}) }, now);
      tracker = result.tracker;
      latestResult = result;
      if (result.failure) {
        if (atDeadline && result.failure.code === "smoke_deadline") break;
        throwProgressFailure(result, "Bot runtime failed before the Hosted Integration checkpoints");
      }
      if (!fullMatch && result.success) break;
      if (fullMatch && view.status === "finished") break;
      const remainingMs = overallDeadline - Date.now();
      if (remainingMs > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(250, remainingMs)));
    }

    // Take one final read at the fixed deadline so a failure carries the latest
    // sanitized runtime state before the independent 210-second watchdog.
    if (!fullMatch && !latestResult?.success && Date.now() >= overallDeadline
      && !deadlineObservationAvailable && (!deadlineDiagnosticRead || latestResult?.failure?.code === "smoke_deadline")) {
      const diagnosticDeadline = Math.min(startedAt + BOT_SMOKE_WATCHDOG_MS, Date.now() + REQUEST_TIMEOUT_MS);
      const requestStartedAt = Date.now();
      const response = await observe(code, token, diagnosticDeadline);
      const now = Date.now();
      const observerRequestDurationMs = now - requestStartedAt;
      localDeadlineEvidence?.observe(response.status === 200 && response.data && typeof response.data === "object"
        ? response.data : null, now, observerRequestDurationMs);
      deadlineDiagnosticRead = true;
      if (response.status === 200 && response.data && typeof response.data === "object") {
        assertObserverPrivacy(response.data);
        last = response.data;
        latestResult = advanceBotProgressTracker(tracker,
          { ...last, allBotMode: true, observerRequestDurationMs, overallTimeout: true }, now);
      } else {
        latestResult = advanceBotProgressTracker(tracker, {
          ...(last ?? {}), allBotMode: true, overallTimeout: true,
          requestTimedOut: response.status === 0, observerRequestDurationMs,
          finalObservationAvailable: false, finalObservationStatus: response.status,
        }, now);
      }
      tracker = latestResult.tracker;
      if (latestResult.failure && localDeadlineEvidence && latestResult.failure.code === "smoke_deadline") {
        latestResult.failure.trace.localDeadlineEvidence = localDeadlineEvidence.summary();
      }
      if (latestResult.failure) throwProgressFailure(latestResult, "Bot runtime failed at the fixed smoke deadline");
    }
    if (latestResult?.failure?.code === "smoke_deadline" && localDeadlineEvidence) {
      latestResult.failure.trace.localDeadlineEvidence = localDeadlineEvidence.summary();
    }
    if (latestResult?.failure) throwProgressFailure(latestResult, "Bot runtime failed before Hosted Integration checkpoints");

    assert.ok(last, "the smoke must receive an authenticated observer result");
    const finalTracker = tracker;
    if (fullMatch) assert.equal(last.status, "finished", `ad hoc full match did not finish before its explicit deadline`);
    else if (profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED) {
      assert.equal(finalTracker.heroComplete, true, "all four genuine Bot Heroes must be selected");
      assert.equal(finalTracker.playingSeen, true, "the canonical engine must enter play");
      assert.ok(finalTracker.epochs.size >= 4, `expected four public turn epochs; observed ${finalTracker.epochs.size}`);
      assert.ok(finalTracker.revisions.size >= 15, `expected 15 committed action revisions; observed ${finalTracker.revisions.size}`);
    } else {
      assert.equal(finalTracker.heroComplete, true, "all four genuine Bot Heroes must be selected");
      assert.equal(finalTracker.playingSeen, true, "the canonical engine must enter play");
      assert.notEqual(finalTracker.handoffEpoch, null, "a real monotonic playing-epoch handoff is required");
      assert.ok(finalTracker.successorRevisions.size >= 2, "two distinct authoritative revisions are required after handoff");
      assert.equal(finalTracker.successorPlayObserved, true, "the successor Bot must reach a play phase after handoff");
      assert.ok(finalTracker.revisions.size >= 15, `expected at least 15 distinct observed revision correlations; observed ${finalTracker.revisions.size}`);
      assert.ok(latestResult?.success, "the final in-budget observation must prove a healthy durable next obligation or prior-success terminal");
    }
    result = {
      mode: profile,
      roomId: last.roomId,
      elapsedMs: Date.now() - startedAt,
      status: last.status,
      phase: last.phase,
      heroComplete: finalTracker.heroComplete,
      privateIsolation: true,
    };
    if (profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION) {
      Object.assign(result, {
        firstPlayingEpoch: finalTracker.firstPlayingEpoch,
        handoffEpoch: finalTracker.handoffEpoch,
        lastPlayingEpoch: finalTracker.lastPlayingEpoch,
        observedPlayingEpochs: finalTracker.playingEpochs.size,
        observedRevisions: finalTracker.revisions.size,
        observedPlayingRevisions: finalTracker.playingRevisions.size,
        successorRevisions: finalTracker.successorRevisions.size,
        phaseTiming: botProgressTimingSummary(finalTracker),
      });
    } else {
      Object.assign(result, {
        turnEpochs: finalTracker.epochs.size,
        committedRevisions: finalTracker.revisions.size,
      });
    }
  } catch (error) {
    originalFailure = error;
    if (profile === BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED
      && error?.botSmokeFailure?.code === "smoke_deadline" && typeof onLocalDeadline === "function") {
      // Local failure evidence is best effort and must never change the failure or cleanup.
      try { onLocalDeadline({ roomId, deadlineAt: overallDeadline }); } catch { /* Evidence unavailable. */ }
    }
    if (profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION) {
      const failure = error?.botSmokeFailure ?? { code: "hosted_assertion_failed", trace: null };
      console.error(JSON.stringify({ event: "bot_smoke_failure", mode: profile, roomId,
        failure: { code: failure.code, trace: failure.trace } }));
    }
  } finally {
    if (typeof roomId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(roomId)) {
      cleanupFailure = new Error("Test Mode was enabled but its immutable room UUID is unavailable; cleanup identity cannot be proven.");
    } else {
      try {
        closure = await closeAuthorizedTestRoom({ code, token, roomId, smokeStartedAt, fallbackArmed, postRequest });
      } catch (error) {
        cleanupFailure = error;
      }
    }
  }
  if (originalFailure && cleanupFailure) {
    console.error(JSON.stringify({ event: "bot_smoke_cleanup", closureEvidence: cleanupFailure.lifecycleEvidence
      ?? lifecycleEvidence(closure, roomId, closure?.httpStatus, closure?.transportTimedOut) }));
    throw new AggregateError([originalFailure, cleanupFailure],
      `${originalFailure instanceof Error ? originalFailure.message : "Headless smoke failed"}; lifecycle cleanup also failed: ${cleanupFailure instanceof Error ? cleanupFailure.message : "unknown cleanup failure"}`);
  }
  if (originalFailure) {
    console.error(JSON.stringify({ event: "bot_smoke_cleanup", closureEvidence: lifecycleEvidence(closure, roomId,
      closure?.httpStatus, closure?.transportTimedOut) }));
    throw originalFailure;
  }
  if (cleanupFailure) {
    console.error(JSON.stringify({ event: "bot_smoke_cleanup", closureEvidence: cleanupFailure.lifecycleEvidence
      ?? lifecycleEvidence(closure, roomId, closure?.httpStatus, closure?.transportTimedOut) }));
    throw cleanupFailure;
  }
  Object.assign(result, {
    closure: closure?.closure ?? "unverified",
    closureEvidence: closure ? {
      roomId: closure.roomId,
      closure: closure.closure,
      httpStatus: closure.httpStatus ?? null,
      transportTimedOut: closure.transportTimedOut ?? false,
      runtimeIdle: closure.runtimeIdle,
      pendingWorkCount: closure.pendingWorkCount,
      claimedWorkCount: closure.claimedWorkCount,
      leaseActive: closure.leaseActive,
      alarmCleared: closure.alarmCleared === true,
    } : null,
  });
  return result;
}

const NORMAL_GAME_MODE = "normal-human-plus-three-bots";
const NORMAL_GAME_SMOKE_MAX_MS = 180_000;
// The parent Hosted runner has a 180s hard stop; reserve 10s for failure diagnostics.
export const NORMAL_GAME_HOSTED_SMOKE_DEADLINE_MS = 170_000;
const NORMAL_GAME_OBSERVE_INTERVAL_MS = 1_000;

async function normalRoomState(code, token, deadlineAt) {
  const query = new URLSearchParams({ code, ...(token ? { token } : {}) });
  return jsonFetch(`${baseUrl}/api/rooms?${query.toString()}`, {}, deadlineAt);
}

async function normalRoomAudit(code, token, deadlineAt) {
  const query = new URLSearchParams({ code, token, audit: "1" });
  return jsonFetch(`${baseUrl}/api/rooms?${query.toString()}`, {}, deadlineAt);
}

function normalBotRoster(view) {
  return Array.isArray(view?.players) ? view.players.filter((player) => player?.isBot === true) : [];
}

function privateProjectionIsolated(view, anonymousView, hostId) {
  const bots = normalBotRoster(view);
  const anonymousBots = normalBotRoster(anonymousView);
  const safeBot = (player, viewerId) => player.id !== viewerId
    && !Object.hasOwn(player, "hand") && !Object.hasOwn(player, "roleCards")
    && Array.isArray(player.handCards) && player.handCards.length === 0
    && (player.role === null || player.role === "Lord" || player.alive === false);
  const anonymousHasNoPrivateProjection = anonymousView && Array.isArray(anonymousView.myHand)
    && anonymousView.myHand.length === 0
    && anonymousView.players?.every((player) => safeBot(player, null)
      && (player.role === null || player.role === "Lord"));
  return bots.length === 3 && bots.every((player) => safeBot(player, hostId))
    && anonymousBots.length === 3 && anonymousBots.every((player) => safeBot(player, null))
    && anonymousHasNoPrivateProjection;
}

export function humanActionForSmoke(view, hostId) {
  const current = view?.currentAction;
  if (!current || !Array.isArray(current.legalActions) || current.actorId !== hostId) return null;
  const legal = new Set(current.legalActions);
  if (view.status === "heroes" || legal.has("choose_hero")) {
    const heroId = view.myHeroOptions?.[0]?.id;
    return heroId ? { action: "choose_hero", values: { heroId } } : { unsupported: true };
  }
  if (legal.has("draw")) return { action: "draw" };
  if (legal.has("discard_cards")) {
    const me = view.players?.find((player) => player.id === hostId);
    const required = Math.max(0, (view.myHand?.length ?? 0) - Number(me?.hp ?? 0));
    return { action: "discard_cards", values: { cardIds: (view.myHand ?? []).slice(0, required).map((card) => card.id) } };
  }
  if (legal.has("decline_trigger")) return { action: "decline_trigger" };
  if (legal.has("skip_rescue")) {
    const windowId = current.sharedWindow?.windowId;
    return { action: "skip_rescue", values: windowId ? { windowId } : {} };
  }
  if (legal.has("decline_response")) {
    const windowId = current.negationWindowId ?? current.sharedWindow?.windowId;
    const values = windowId ? { windowId } : {};
    if (current.negationWindowId) values.context = { actionRevision: view.actionRevision, meId: hostId,
      phase: view.phase, pendingKind: "response", actorId: view.actionPlayerId ?? null, windowId };
    return { action: "decline_response", values };
  }
  if (legal.has("respond")) {
    const option = (current.options ?? []).find((candidate) => candidate?.selection?.eligibleCardIds?.length);
    if (!option || option.selection?.type !== "cards") return { unsupported: true };
    const cardIds = option.selection.eligibleCardIds.slice(0, option.selection.min);
    if (cardIds.length !== option.selection.min) return { unsupported: true };
    const values = { providerId: option.providerId, ...(cardIds.length === 1 ? { cardId: cardIds[0] } : { cardIds }) };
    if (current.negationWindowId) values.context = { actionRevision: view.actionRevision, meId: hostId,
      phase: view.phase, pendingKind: "response", actorId: view.actionPlayerId ?? null, windowId: current.negationWindowId };
    return { action: "respond", values };
  }
  if (legal.has("choose_borrowed_sword_target")) {
    const choice = current.borrowedSwordTargets?.find((candidate) => candidate.targetIds?.length);
    return choice ? { action: "choose_borrowed_sword_target", values: { cardId: choice.cardId, targetId: choice.targetIds[0] } } : { unsupported: true };
  }
  if (legal.has("choose_target_card")) {
    const key = current.targetCardSelection?.eligibleKeys?.[0];
    if (key?.startsWith("hand:")) return { action: "choose_target_card", values: { targetCardZone: "hand", targetCardIndex: Number(key.slice(5)) } };
    const target = view.players?.find((player) => player.id === current.targetCardSelection?.targetId);
    if (target?.equipmentCards?.some((card) => card.id === key)) return { action: "choose_target_card", values: { targetCardZone: "equipment", targetCardId: key } };
    if (target?.judgementCards?.some((card) => card.id === key)) return { action: "choose_target_card", values: { targetCardZone: "judgement", targetCardId: key } };
    return { unsupported: true };
  }
  if (legal.has("choose_harvest")) {
    const availableIds = new Set(view.pendingHarvest?.availableIds ?? []);
    const choice = view.pendingHarvest?.revealed?.find((card) => availableIds.has(card.id));
    return choice ? { action: "choose_harvest", values: { cardId: choice.id } } : { unsupported: true };
  }
  if (legal.has("end_turn")) return { action: "end_turn" };
  return { unsupported: true };
}

function smokeFailure(code, view, elapsedMs, counts = {}) {
  const failure = {
    code,
    status: typeof view?.status === "string" ? view.status : "UNKNOWN",
    phase: typeof view?.phase === "string" ? view.phase : "UNKNOWN",
    elapsedMs,
    selectedBotHeroes: counts.selectedBotHeroes ?? 0,
    botGameActions: counts.botGameActions ?? 0,
    revisionCount: counts.revisionCount ?? 0,
  };
  const error = new Error(`Normal Bot game smoke failed: ${JSON.stringify(failure)}`);
  error.normalSmokeFailure = failure;
  return error;
}

export function isStableHumanUntimedDecision(view, hostId) {
  const current = view?.currentAction;
  const legalActions = current?.legalActions;
  return view?.status === "playing"
    && typeof view.phase === "string" && view.phase.startsWith("play")
    && view.isMyAction === true
    && current?.kind === "turn"
    && current.actorId === hostId
    && current.deadline === 0
    && Array.isArray(legalActions)
    && (legalActions.includes("play_card") || legalActions.includes("end_turn"))
    && view.pending == null
    && view.publicDiscardHandoff == null
    && view.pendingNegation == null
    && view.sharedResponseWindow == null
    && view.responseCountdownVisibleAt === 0;
}

/**
 * Exercises the public normal room flow: one authenticated human seat, three
 * real Bot seats, canonical Hero selection, Worker-driven gameplay and a real
 * handoff back to the human. It never enables Test Mode or invokes a scheduler.
 */
export async function runNormalBotGameSmoke({ deadlineMs = NORMAL_GAME_SMOKE_MAX_MS,
  onRoomCreated, onProgress, onPrivateCheckpoint, onFailureDiagnostics,
  postRequest = post, getRequest = normalRoomState, auditRequest = normalRoomAudit } = {}) {
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs <= 0 || deadlineMs > NORMAL_GAME_SMOKE_MAX_MS) {
    throw new RangeError(`Normal Staging game smoke cannot exceed ${NORMAL_GAME_SMOKE_MAX_MS}ms.`);
  }
  const startedAt = Date.now();
  const deadlineAt = startedAt + deadlineMs;
  let latest = null;
  let roomCode = null;
  let roomToken = null;
  const revisions = new Set();
  let selectedBotHeroes = 0;
  let botGameActions = 0;
  let humanActions = 0;
  let hostId = null;
  let botIds = new Set();
  let heroSelectionCompleted = false;
  let botTurnHandoff = false;
  let stableHumanDecision = false;
  let privateIsolation = false;
  let lastProgressKey = "";
  const onProgressEvent = async (view) => {
    if (typeof view?.actionRevision === "string") revisions.add(view.actionRevision);
    if (typeof onPrivateCheckpoint === "function" && typeof view?.actionRevision === "string") {
      await onPrivateCheckpoint({ actionRevision: view.actionRevision, observedAt: Date.now() });
    }
    const next = {
      status: view?.status ?? "UNKNOWN",
      phase: view?.phase ?? "UNKNOWN",
      selectedBotHeroes,
      botGameActions,
      humanActions,
      revisionCount: revisions.size,
      elapsedMs: Date.now() - startedAt,
    };
    const key = JSON.stringify(next);
    if (key !== lastProgressKey) {
      lastProgressKey = key;
      if (typeof onProgress === "function") onProgress(next);
    }
  };
  const counts = () => ({ selectedBotHeroes, botGameActions, revisionCount: revisions.size });
  const assertResponse = (response, expected, operation) => {
    if (response.status !== expected) {
      const deadlineExpired = operation === "observe_gameplay" && response.timedOut === true && Date.now() >= deadlineAt;
      throw smokeFailure(deadlineExpired ? "stable_human_untimed_handoff_deadline"
        : `${operation}_${safeError(response.status, response.data)}`, latest, Date.now() - startedAt, counts());
    }
    return response.data;
  };

  try {
    const created = await postRequest("create", { name: "AI staging normal-game verifier" }, deadlineAt);
    const room = assertResponse(created, 201, "create").room;
    const code = room?.code;
    const token = created.data?.token;
    roomCode = code;
    roomToken = token;
    hostId = room?.meId;
    if (!/^[A-Z0-9]{5}$/.test(String(code)) || typeof token !== "string" || !hostId || room?.isTestRoom === true) {
      throw smokeFailure("normal_room_identity_invalid", room, Date.now() - startedAt, counts());
    }
    if (typeof onRoomCreated === "function") await onRoomCreated({ code, token, hostId });

    for (let index = 0; index < 3; index += 1) {
      assertResponse(await postRequest("add_bot", { code, token, requestId: crypto.randomUUID() }, deadlineAt), 201, "add_bot");
    }
    let viewResponse = await getRequest(code, token, deadlineAt);
    latest = assertResponse(viewResponse, 200, "read_lobby");
    const bots = normalBotRoster(latest);
    const occupiedSeats = Array.isArray(latest.players) ? latest.players : [];
    const humanSeats = occupiedSeats.filter((player) => player?.id === hostId && player?.isBot !== true && player?.isTestPlayer !== true);
    if (latest.isTestRoom === true || occupiedSeats.length !== 4 || humanSeats.length !== 1
      || bots.length !== 3 || bots.some((bot) => bot.isTestPlayer === true || !bot.id)) {
      throw smokeFailure("normal_bot_roster_invalid", latest, Date.now() - startedAt, counts());
    }
    botIds = new Set(bots.map(({ id }) => id));
    const started = await postRequest("start", { code, token }, deadlineAt);
    assertResponse(started, 200, "start");

    while (Date.now() < deadlineAt) {
      viewResponse = await getRequest(code, token, deadlineAt);
      latest = assertResponse(viewResponse, 200, "observe_hero_selection");
      const roster = normalBotRoster(latest);
      if (roster.length !== 3 || latest.isTestRoom === true) throw smokeFailure("normal_room_mode_changed", latest, Date.now() - startedAt, counts());
      selectedBotHeroes = roster.filter((bot) => bot.generalReady === true).length;
      await onProgressEvent(latest);
      if (latest.status === "playing") {
        heroSelectionCompleted = selectedBotHeroes === 3 && roster.every((bot) => bot.generalReady === true);
        break;
      }
      if (latest.status !== "heroes") throw smokeFailure("unexpected_status_during_hero_selection", latest, Date.now() - startedAt, counts());
      const humanChoice = latest.isMyAction && Array.isArray(latest.myHeroOptions) && latest.myHeroOptions.length
        ? { action: "choose_hero", values: { heroId: latest.myHeroOptions[0].id } }
        : null;
      if (humanChoice) {
        const result = await postRequest(humanChoice.action, { code, token, ...humanChoice.values }, deadlineAt);
        assertResponse(result, 200, "human_choose_hero");
        humanActions += 1;
      } else {
        await new Promise((resolve) => setTimeout(resolve, Math.min(NORMAL_GAME_OBSERVE_INTERVAL_MS, Math.max(0, deadlineAt - Date.now()))));
      }
    }
    if (!heroSelectionCompleted) throw smokeFailure("hero_selection_deadline", latest, Date.now() - startedAt, counts());

    const anonymous = await getRequest(code, "", deadlineAt);
    if (anonymous.status !== 200) throw smokeFailure("anonymous_projection_unavailable", latest, Date.now() - startedAt, counts());
    privateIsolation = privateProjectionIsolated(latest, anonymous.data, hostId);
    if (!privateIsolation) throw smokeFailure("private_projection_leak", latest, Date.now() - startedAt, counts());

    let lastAuditedActionRevision = null;
    let lastAuditedBotGameActions = 0;
    while (Date.now() < deadlineAt) {
      const actionRevision = typeof latest?.actionRevision === "string" ? latest.actionRevision : null;
      // The audit is a full history read. Re-read it only when canonical game
      // state advances; repeated observations of one revision add no evidence.
      if (actionRevision === null || actionRevision !== lastAuditedActionRevision) {
        const audit = await auditRequest(code, token, deadlineAt);
        if (audit.status !== 200 || !Array.isArray(audit.data?.audit)) {
          const deadlineExpired = audit.timedOut === true && Date.now() >= deadlineAt;
          throw smokeFailure(deadlineExpired ? "stable_human_untimed_handoff_deadline" : "game_audit_unavailable",
            latest, Date.now() - startedAt, counts());
        }
        lastAuditedBotGameActions = audit.data.audit.filter((entry) => botIds.has(entry.actor_id)
          && !["start", "choose_hero"].includes(entry.action)).length;
        if (actionRevision !== null) lastAuditedActionRevision = actionRevision;
      }
      botGameActions = lastAuditedBotGameActions;
      if (latest.status === "finished") throw smokeFailure("game_ended_before_bot_handoff", latest, Date.now() - startedAt, counts());
      if (botGameActions > 0 && isStableHumanUntimedDecision(latest, hostId)) {
        botTurnHandoff = true;
        stableHumanDecision = true;
        break;
      }
      if (latest.currentAction?.actorId === hostId && latest.isMyAction) {
        const action = humanActionForSmoke(latest, hostId);
        if (!action || action.unsupported) throw smokeFailure("unsupported_human_progress_action", latest, Date.now() - startedAt, counts());
        const result = await postRequest(action.action, { code, token, ...(action.values ?? {}) }, deadlineAt);
        if (result.status < 200 || result.status >= 300) {
          const deadlineExpired = result.timedOut === true && Date.now() >= deadlineAt;
          throw smokeFailure(deadlineExpired ? "stable_human_untimed_handoff_deadline"
            : `human_${safeError(result.status, result.data)}`, latest, Date.now() - startedAt, counts());
        }
        humanActions += 1;
      } else {
        await new Promise((resolve) => setTimeout(resolve, Math.min(NORMAL_GAME_OBSERVE_INTERVAL_MS, Math.max(0, deadlineAt - Date.now()))));
      }
      viewResponse = await getRequest(code, token, deadlineAt);
      latest = assertResponse(viewResponse, 200, "observe_gameplay");
      await onProgressEvent(latest);
    }
    if (!botTurnHandoff || !stableHumanDecision) {
      throw smokeFailure("stable_human_untimed_handoff_deadline", latest, Date.now() - startedAt, counts());
    }

    const result = {
      mode: NORMAL_GAME_MODE,
      elapsedMs: Date.now() - startedAt,
      status: latest.status,
      phase: latest.phase,
      humanSeatCount: 1,
      botSeatCount: botIds.size,
      selectedBotHeroes,
      heroSelectionCompleted,
      botGameActions,
      botTurnHandoff,
      stableHumanDecision,
      privateIsolation,
      revisionCount: revisions.size,
      humanActions,
    };
    return result;
  } catch (error) {
    if (roomCode && roomToken && typeof onFailureDiagnostics === "function") {
      const privateValues = [roomCode, roomToken, hostId,
        ...(Array.isArray(latest?.players) ? latest.players.map((player) => player?.id) : []),
        ...(Array.isArray(latest?.myHand) ? latest.myHand.map((card) => card?.id) : []),
        ...(Array.isArray(latest?.pendingHarvest?.revealed) ? latest.pendingHarvest.revealed.map((card) => card?.id) : []),
        ...(Array.isArray(latest?.pendingHarvest?.availableIds) ? latest.pendingHarvest.availableIds : [])];
      try {
        await onFailureDiagnostics({ code: roomCode, token: roomToken, failure: error?.normalSmokeFailure ?? null,
          privateValues: privateValues.filter((value) => typeof value === "string") });
      } catch { /* A diagnostic download must never mask the gameplay failure. */ }
    }
    if (error && typeof error === "object") {
      Object.defineProperty(error, "privateCleanupCheckpoint", {
        value: { actionRevision: typeof latest?.actionRevision === "string" ? latest.actionRevision : null },
        configurable: true,
      });
    }
    if (error?.normalSmokeFailure) throw error;
    throw smokeFailure("normal_game_transport_or_protocol_error", latest, Date.now() - startedAt, counts());
  }
}

export async function writePrivateRoomContext(context, path = process.env.STAGING_PRIVATE_ROOM_CONTEXT) {
  if (!path) throw new Error("Staging private cleanup context path is required.");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(context)}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
}

if (process.argv.includes("--normal-bot-game")) {
  let privateContext = null;
  const saveFinalPrivateContext = async (actionRevision = null) => {
    if (!privateContext) return;
    await writePrivateRoomContext({ ...privateContext,
      idleSince: Date.now(),
      lastActionRevision: typeof actionRevision === "string" ? actionRevision : privateContext.lastActionRevision ?? null,
    });
  };
  runNormalBotGameSmoke({
    // Leave a bounded interval after a failed smoke to capture its read-only
    // server diagnostics before the parent watchdog terminates this process.
    deadlineMs: NORMAL_GAME_HOSTED_SMOKE_DEADLINE_MS,
    onRoomCreated: async ({ code, token, hostId }) => {
      const roomCorrelationKey = randomBytes(32).toString("hex");
      const roomCorrelation = createHmac("sha256", Buffer.from(roomCorrelationKey, "hex")).update(code).digest("hex");
      privateContext = {
        code, token, hostId, roomCorrelationKey, roomCorrelation,
        sourceSha: process.env.STAGING_SOURCE_SHA ?? null,
        runId: process.env.STAGING_RUN_ID ?? null,
        versionId: process.env.STAGING_VERSION_ID ?? null,
        createdAt: Date.now(), idleSince: Date.now(), lastActionRevision: null,
      };
      // The parent persists this non-secret marker before attempting the
      // private credential write, so a failed write cannot masquerade as
      // "no room was created" in the later cleanup step.
      console.log(JSON.stringify({ event: "normal_bot_room_created", roomCreated: true,
        roomCorrelation, sourceSha: privateContext.sourceSha, runId: privateContext.runId,
        versionId: privateContext.versionId }));
      await writePrivateRoomContext(privateContext);
    },
    onPrivateCheckpoint: async ({ actionRevision, observedAt }) => {
      if (privateContext) {
        privateContext.lastActionRevision = actionRevision;
        privateContext.idleSince = observedAt;
        await writePrivateRoomContext(privateContext);
      }
    },
    onProgress: (progress) => console.log(JSON.stringify({ event: "normal_bot_game_progress", ...progress })),
    onFailureDiagnostics: async ({ code, token, failure, privateValues }) => {
      const response = await post("download_server_diagnostics", { code, token }, Date.now() + REQUEST_TIMEOUT_MS);
      const evidence = createStagingServerDiagnosticsEvidence({
        sourceSha: process.env.STAGING_SOURCE_SHA,
        runId: process.env.STAGING_RUN_ID,
        versionId: process.env.STAGING_VERSION_ID,
        httpStatus: response.status,
        diagnostics: response.status === 200 ? response.data : null,
        failure,
        privateValues,
      });
      const diagnosticsPath = `${process.env.STAGING_EVIDENCE_DIR ?? ".wrangler/ai-staging"}/server-diagnostics-on-failure.json`;
      await mkdir(dirname(diagnosticsPath), { recursive: true });
      await writeFile(diagnosticsPath, `${JSON.stringify(evidence, null, 2)}\n`, { mode: 0o600 });
      const snapshot = evidence.diagnostics?.currentState;
      console.log(JSON.stringify({ event: "normal_bot_server_diagnostics_captured",
        readStatus: evidence.readStatus, httpStatus: evidence.httpStatus,
        recordCount: evidence.diagnostics?.recordCount ?? null,
        obligation: snapshot?.canonical?.obligation ?? null,
        actorSeat: snapshot?.canonical?.actorSeat ?? null,
        effect: snapshot?.canonical?.effect ?? null,
        workStatus: snapshot?.exactActionWork?.status ?? null,
        runtimeState: snapshot?.runtime?.state ?? null,
        runtimeErrorCode: snapshot?.runtime?.lastError?.code ?? null,
        alarmPresent: snapshot?.runtime?.alarmPresent ?? null,
      }));
    },
  })
    .then(async (result) => {
      await saveFinalPrivateContext();
      console.log(JSON.stringify(result));
    })
    .catch(async (error) => {
      await saveFinalPrivateContext(error?.privateCleanupCheckpoint?.actionRevision)
        .catch(() => console.error(JSON.stringify({ event: "normal_bot_room_context_persist_failed" })));
      if (error?.normalSmokeFailure) {
        console.error(JSON.stringify({ event: "normal_bot_game_failure", failure: error.normalSmokeFailure }));
      }
      console.error(error instanceof Error ? error.message.slice(0, 1_000) : "Normal Staging Bot game smoke failed.");
      process.exitCode = 1;
    });
}

if (process.argv.includes("--run") && !process.argv.includes("--normal-bot-game")) {
  const selection = selectBotHeadlessProfile(process.argv.slice(2));
  runFourBotHeadless({ ...selection,
    onRoomCreated: ({ roomId }) => console.log(JSON.stringify({ event: "test_room_created", roomId })),
  })
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.error(error instanceof Error ? error.message.slice(0, 4_000) : "four-Bot headless integration failed");
      process.exitCode = 1;
    });
}
