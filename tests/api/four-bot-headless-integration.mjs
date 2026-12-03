import assert from "node:assert/strict";
import {
  BOT_SMOKE_DEADLINE_MS,
  advanceBotProgressTracker,
  createBotProgressTracker,
} from "../bot-headless-observer.mjs";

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

async function jsonFetch(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* Report a bounded status only. */ }
    return { status: response.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

function post(action, values = {}) {
  return jsonFetch(`${baseUrl}/api/rooms`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...values }),
  });
}

function observe(code, token) {
  const query = new URLSearchParams({ code, token, botRuntimeObserver: "1" });
  return jsonFetch(`${baseUrl}/api/rooms?${query}`);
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
  assert.doesNotMatch(serialized, /"(?:hand|role|token|pending_json|private)"\s*:/i,
    "the public projection must omit private fields while allowing canonical public timer names such as discard_turn_handoff");
}

export async function runFourBotHeadless({ fullMatch = false, deadlineMs = fullMatch ? FULL_MATCH_DEADLINE_MS : BOT_SMOKE_DEADLINE_MS, onRoomCreated } = {}) {
  const startedAt = Date.now();
  const created = await post("create", { name: "Headless Test Controller" });
  assert.equal(created.status, 201, `all-Bot Test Mode create failed: ${safeError(created.status, created.data)}`);
  const code = created.data?.room?.code;
  const token = created.data?.token;
  assert.match(String(code), /^[A-Z0-9]{5}$/, "Test Mode must return an opaque room code");
  assert.equal(typeof token, "string", "Test Mode must return an authenticated controller credential");
  if (typeof onRoomCreated === "function") await onRoomCreated({ code, token });

  const enabled = await post("enable_all_bot_test_mode", { code, token });
  assert.equal(enabled.status, 200, `all-Bot Test Mode enable failed: ${safeError(enabled.status, enabled.data)}`);
  assert.equal(enabled.data.room.isTestController, true);
  assert.equal(enabled.data.room.players.length, 0, "the controller never occupies a player seat");
  for (let index = 0; index < 4; index += 1) {
    const added = await post("add_bot", { code, token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, `Bot ${index + 1} admission failed: ${safeError(added.status, added.data)}`);
  }
  const fifth = await post("add_bot", { code, token, requestId: crypto.randomUUID() });
  assert.equal(fifth.status, 409, "Test Mode must reject a fifth Bot seat");
  const configured = await post("configure_test_hands", {
    code, token, presetId: "custom", handsBySeat: FOUR_BOT_SMOKE_HANDS_BY_SEAT, expectedRevision: 0,
  });
  assert.equal(configured.status, 200, `Test Mode fixture configuration failed: ${safeError(configured.status, configured.data)}`);

  const started = await post("start", { code, token });
  assert.equal(started.status, 200, `canonical all-Bot start failed: ${safeError(started.status, started.data)}`);
  assert.equal(started.data?.room?.players?.length, 4, "canonical start must contain four seated Bots");
  assert.equal(started.data?.room?.isTestController, true);
  assert.equal(started.data?.room?.myHand?.length, 0, "controller has no private hand projection");
  assert.ok(started.data.room.players.every((player) => player.isBot === true && player.isTestPlayer !== true));

  let tracker = createBotProgressTracker(startedAt);
  let latestResult = null;
  let last = null;
  const overallDeadline = startedAt + deadlineMs;
  while (Date.now() < overallDeadline) {
    const response = await observe(code, token);
    const now = Date.now();
    if (response.status !== 200 || !response.data || typeof response.data !== "object") {
      const result = advanceBotProgressTracker(tracker, { requestTimedOut: response.status === 0,
        roomId: null, status: null, phase: null, eligibleBot: false, runtime: { state: "failed" }, work: {} }, now);
      throw new Error(`headless observer failed: ${JSON.stringify(result.failure ?? { status: response.status, error: safeError(response.status, response.data) })}`);
    }
    const view = response.data;
    assertObserverPrivacy(view);
    last = view;
    const result = advanceBotProgressTracker(tracker, { ...view, allBotMode: true }, now);
    tracker = result.tracker;
    latestResult = result;
    if (result.failure) throw new Error(`Bot runtime stalled: ${JSON.stringify(result.failure)}`);
    if (!fullMatch && result.success) break;
    if (fullMatch && view.status === "finished") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  // Take one final read at the fixed deadline so a failure carries the latest
  // sanitized runtime state before the independent 210-second watchdog.
  if (!fullMatch && !latestResult?.success && Date.now() >= overallDeadline) {
    const response = await observe(code, token);
    const now = Date.now();
    if (response.status === 200 && response.data && typeof response.data === "object") {
      assertObserverPrivacy(response.data);
      last = response.data;
      latestResult = advanceBotProgressTracker(tracker,
        { ...last, allBotMode: true, overallTimeout: true }, now);
    } else {
      latestResult = advanceBotProgressTracker(tracker, {
        ...(last ?? {}), allBotMode: true, overallTimeout: true,
        finalObservationAvailable: false, finalObservationStatus: response.status,
      }, now);
    }
    tracker = latestResult.tracker;
    if (latestResult.failure) throw new Error(`Bot runtime stalled: ${JSON.stringify(latestResult.failure)}`);
  }

  assert.ok(last, "the smoke must receive an authenticated observer result");
  const finalTracker = tracker;
  if (fullMatch) assert.equal(last.status, "finished", `ad hoc full match did not finish before its explicit deadline`);
  else {
    assert.equal(finalTracker.heroComplete, true, "all four genuine Bot Heroes must be selected");
    assert.equal(finalTracker.playingSeen, true, "the canonical engine must enter play");
    assert.ok(finalTracker.epochs.size >= 4, `expected four public turn epochs; observed ${finalTracker.epochs.size}`);
    assert.ok(finalTracker.revisions.size >= 15, `expected 15 committed action revisions; observed ${finalTracker.revisions.size}`);
  }
  return {
    mode: fullMatch ? "full-match-ad-hoc" : "hosted-smoke",
    elapsedMs: Date.now() - startedAt,
    status: last.status,
    phase: last.phase,
    heroComplete: finalTracker.heroComplete,
    turnEpochs: finalTracker.epochs.size,
    committedRevisions: finalTracker.revisions.size,
    privateIsolation: true,
  };
}

if (process.argv.includes("--run")) {
  const fullMatch = process.argv.includes("--full-match");
  runFourBotHeadless({ fullMatch })
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.error(error instanceof Error ? error.message.slice(0, 4_000) : "four-Bot headless integration failed");
      process.exitCode = 1;
    });
}
