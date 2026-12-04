import assert from "node:assert/strict";
import {
  BOT_PROGRESS_PROFILES,
  BOT_SMOKE_DEADLINE_MS,
  BOT_SMOKE_WATCHDOG_MS,
  advanceBotProgressTracker,
  botProgressTimingSummary,
  createBotProgressTracker,
  selectBotHeadlessProfile,
} from "../bot-headless-observer.mjs";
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
  onRoomCreated, onObservation, postRequest = post } = {}) {
  if (![BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED, BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION, BOT_PROGRESS_PROFILES.FULL_MATCH].includes(profile)) {
    throw new TypeError(`Unsupported four-Bot progression profile: ${String(profile)}`);
  }
  if (fullMatch !== (profile === BOT_PROGRESS_PROFILES.FULL_MATCH)) {
    throw new TypeError("Full-match ad hoc mode must be selected separately from the two smoke profiles.");
  }
  if (profile === BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION && deadlineMs > BOT_SMOKE_DEADLINE_MS) {
    throw new RangeError(`Hosted integration smoke cannot exceed ${BOT_SMOKE_DEADLINE_MS}ms.`);
  }
  const startedAt = Date.now();
  const overallDeadline = startedAt + deadlineMs;
  const created = await postRequest("create", { name: "Headless Test Controller" }, overallDeadline);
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
    let latestResult = null;
    let last = null;
    let deadlineObservationAvailable = false;
    let deadlineDiagnosticRead = false;
    while (Date.now() < overallDeadline) {
      const requestStartedAt = Date.now();
      const response = await observe(code, token, overallDeadline);
      const now = Date.now();
      const observerRequestDurationMs = now - requestStartedAt;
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
      if (latestResult.failure) throwProgressFailure(latestResult, "Bot runtime failed at the fixed smoke deadline");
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

if (process.argv.includes("--run")) {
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
