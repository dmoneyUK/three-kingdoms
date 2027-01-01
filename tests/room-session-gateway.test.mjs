import { isLocalProdigalHealerRead, localProdigalHealerPostIntent, isLocalProdigalHealerPending, isLocalProdigalHealerSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalJianxiongRead, localJianxiongPostIntent, isLocalJianxiongSuccessor } from "../app/room-session/local-room-read-capability.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveTestControllerHeroViewer, RoomCommandGateway } from "../app/room-session/room-command-gateway.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { estimateRoomClock } from "../app/room-session/room-clock.ts";
import { isLocalFrostPending, isLocalFrostPostHint, isLocalFrostSuccessor, isLocalDrawTwoPostHint, isLocalDrawTwoSuccessor, isLocalEightTrigramsPostHint, isLocalEightTrigramsResponsePostHint, isLocalEightTrigramsResponseSuccessor, isLocalEightTrigramsSuccessor, isLocalJijiangDamagePostHint, isLocalJijiangDamageSuccessor, isLocalJijiangDodgeSuccessor, isLocalLightningPostHint, isLocalLightningSuccessor, localRoomReadCapability, isLocalKirinPending, isLocalKirinPostHint, isLocalKirinSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalGuoJiaLegacyPostHint, isLocalGuoJiaLegacySuccessor, isLocalGreenDragonPostHint, isLocalGreenDragonSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalCavalryPending, isLocalCavalryPostHint, isLocalCavalryRead, isLocalCavalrySuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalStargazingPostHint, isLocalStargazingSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalYinYangPostHint, isLocalYinYangSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalTargetHandPostHint, isLocalTargetHandSuccessor, isLocalTargetPublicRead, isLocalTargetPublicPostHint, isLocalTargetPublicSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalBorrowedSwordRead, isLocalBorrowedSwordPostHint, isLocalBorrowedSwordSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalDeflectionRead, localDeflectionPostIntent, isLocalDeflectionSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { provenDeflectionActions } from "../game/presentation-snapshot.ts";
import { isLocalAxePending, isLocalAxePostHint, isLocalAxeSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalDyingPostHint, isLocalDyingWindowRead, ownsCanonicalDyingExpiry } from "../app/room-session/local-room-read-capability.ts";
import { isLocalCommittedLossWindow, isLocalCommittedLossSuccessor, localCommittedLossPostIntent } from "../app/room-session/local-room-read-capability.ts";
import { isLocalTriumphantRead, isLocalTriumphantPostHint, isLocalTriumphantSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalDauntlessRead, localDauntlessPostIntent, isLocalDauntlessPending, isLocalDauntlessSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalZhihengRead, localZhihengPostIntent, isLocalZhihengSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalBetrothmentRead, localBetrothmentPostIntent, isLocalBetrothmentPending, isLocalBetrothmentSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalSelfSacrificeRead, localSelfSacrificePostIntent, isLocalSelfSacrificePending, isLocalSelfSacrificeSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalRendeRead, localRendePostIntent, isLocalRendeRecipientRead, isLocalRendeSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { isLocalComposureRead, isLocalComposureSuccessor, isLocalComposureTurnRead, localComposurePostIntent } from "../app/room-session/local-room-read-capability.ts";
import { isLocalGanglieRead, isLocalGanglieSuccessor, localGangliePostIntent } from "../app/room-session/local-room-read-capability.ts";
import { isLocalPanFengAxeDefeatPending, isLocalPanFengAxeDefeatSuccessor, isLocalPanFengAxeLethalSuccessor, isLocalPanFengAxeRead, isLocalPanFengAxeSuccessor } from "../app/room-session/local-room-read-capability.ts";
import { normalizeRoomData } from "../game/room-safety.js";
import { isLocalRetaliationRead, isLocalRetaliationSuccessor, localRetaliationPostIntent } from "../app/room-session/local-room-read-capability.ts";
import { runSharedResponseExpiryAttempt } from "../game/shared-response-expiry.ts";
import { projectPublicJudgementPresentations } from "../game/public-judgement-presentation.ts";
import { isLocalLuoshenRead, isLocalLuoshenPending, isLocalLuoshenSuccessor, localLuoshenPostIntent } from "../app/room-session/local-room-read-capability.ts";
import { isLocalFanjianRead, isLocalFanjianPending, isLocalFanjianSuccessor, localFanjianPostIntent } from "../app/room-session/local-room-read-capability.ts";
import { PRIVATE_HAND_REVEAL_DURATION_MS } from "../game/private-hand.js";
import { reducePublicGameHistory } from "../app/room-session/public-game-history.ts";
import {
  decideRoomReadResponse,
  interpretRoomReadResponse,
  matchesIfNoneMatchTag,
  parseIfNoneMatch,
  parseNegotiatedReadHeaders,
} from "../app/room-session/room-read-response.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function room(code = "ABCDE", meId = "player-1", overrides = {}) {
  return {
    code,
    meId,
    status: "playing",
    phase: "play",
    actionRevision: "revision-1",
    currentAction: { kind: "play", deadline: 1_000 },
    players: [{ id: "player-1", isHost: true }, { id: "player-2" }],
    myHand: [{ id: `private-${meId}` }],
    privateRole: `role-${meId}`,
    isTestController: false,
    ...overrides,
  };
}

function json(payload, status = 200) {
  return Response.json(payload, { status });
}

function nextTurn() {
  return new Promise((resolve) => setImmediate(resolve));
}

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    values,
  };
}

function harness({ fetcher, code = "ABCDE", token = "credential-secret", callbacks = {}, clock } = {}) {
  const storage = memoryStorage({
    "three-realms-session": JSON.stringify({ code, token, name: "Player One" }),
  });
  const published = [];
  const roomAttempts = [];
  const sessionChanges = [];
  const busy = [];
  const errors = [];
  const connection = [];
  const traces = [];
  const gateway = new RoomCommandGateway({
    fetcher: fetcher ?? (async () => json(room(code))),
    normalize: (value) => value && typeof value === "object" ? value : null,
    storage: () => storage,
    now: clock?.now,
    setTimer: clock?.setTimer,
    clearTimer: clock?.clearTimer,
    timeoutMs: clock?.timeoutMs,
    callbacks: {
      onRoom: (value, source) => {
        const attempt = { value, source };
        roomAttempts.push(attempt);
        const accepted = callbacks.onRoom?.(value, source) ?? true;
        if (accepted) published.push(attempt);
        return accepted;
      },
      onSessionChange: (view, previous) => { sessionChanges.push({ view, previous }); callbacks.onSessionChange?.(view, previous); },
      onBusy: (value, action) => { busy.push({ value, action }); callbacks.onBusy?.(value, action); },
      onError: (value) => { errors.push(value); callbacks.onError?.(value); },
      onConnection: (value) => { connection.push(value); callbacks.onConnection?.(value); },
      onRetired: (value) => callbacks.onRetired?.(value),
      onSavedName: (value) => callbacks.onSavedName?.(value),
      trace: (event, data) => { traces.push({ event, data }); callbacks.trace?.(event, data); },
      traceId: () => callbacks.traceId?.() ?? null,
      onServerDiagnostic: (...args) => callbacks.onServerDiagnostic?.(...args),
    },
  });
  return { gateway, storage, published, roomAttempts, sessionChanges, busy, errors, connection, traces };
}

async function restore(h, value = room()) {
  return h.gateway.restoreSavedSession().then((result) => {
    assert.equal(result && result.meId, value.meId);
    return result;
  });
}

function fakeClock() {
  let time = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => time,
    timeoutMs: 15,
    setTimer: (callback, delay = 0) => {
      const timerId = ++id;
      timers.set(timerId, { callback, at: time + Number(delay) });
      return timerId;
    },
    clearTimer: (timerId) => timers.delete(timerId),
    tick: (duration) => {
      time += duration;
      let fired = true;
      while (fired) {
        fired = false;
        for (const [timerId, timer] of timers) {
          if (timer.at <= time) {
            timers.delete(timerId);
            timer.callback();
            fired = true;
            break;
          }
        }
      }
    },
    get pending() { return timers.size; },
  };
}

test("Home can attach callbacks to its stable Gateway before restoring a session", async () => {
  const storage = memoryStorage({
    "three-realms-session": JSON.stringify({ code: "ABCDE", token: "credential-secret", name: "Player One" }),
  });
  const published = [];
  const gateway = new RoomCommandGateway({
    fetcher: async () => json(room()),
    normalize: (value) => value && typeof value === "object" ? value : null,
    storage: () => storage,
  });
  gateway.setCallbacks({ onRoom: (value) => { published.push(value); return true; } });

  const restored = await gateway.restoreSavedSession();

  assert.equal(restored && restored.meId, "player-1");
  assert.equal(published.length, 1);
  assert.equal(published[0].myHand[0].id, "private-player-1");
});

test("default fetch preserves the platform receiver for create POST and restored GET", async () => {
  const previousFetch = globalThis.fetch;
  const previousSetTimeout = globalThis.setTimeout;
  const previousClearTimeout = globalThis.clearTimeout;
  const requests = [];
  globalThis.setTimeout = function (callback, delay, ...args) {
    return Reflect.apply(previousSetTimeout, globalThis, [callback, delay, ...args]);
  };
  globalThis.clearTimeout = function (timer, ...args) {
    return Reflect.apply(previousClearTimeout, globalThis, [timer, ...args]);
  };
  globalThis.fetch = function (input, init = {}) {
    assert.strictEqual(this, globalThis, "default fetch must receive the platform global");
    const method = init.method ?? "GET";
    requests.push({ input: String(input), method, body: init.body ? JSON.parse(String(init.body)) : null });
    if (method === "POST") return Promise.resolve(json({ room: room("NEW22"), token: "created-token" }));
    const query = new URL(String(input), "https://local.test").searchParams;
    return Promise.resolve(json(room(query.get("code") ?? "")));
  };

  try {
    const createGateway = new RoomCommandGateway({
      normalize: (value) => value && typeof value === "object" ? value : null,
      storage: () => memoryStorage(),
      callbacks: { onRoom: () => true },
    });
    assert.equal(await createGateway.command({ action: "create", name: "Player One", code: "" }), true);

    const restoredPublications = [];
    const restoreGateway = new RoomCommandGateway({
      normalize: (value) => value && typeof value === "object" ? value : null,
      storage: () => memoryStorage({
        "three-realms-session": JSON.stringify({ code: "ABCDE", token: "saved-token", name: "Player One" }),
      }),
      callbacks: { onRoom: (value, source) => { restoredPublications.push({ value, source }); return true; } },
    });
    const restored = await restoreGateway.restoreSavedSession();

    assert.equal(requests.filter((request) => request.method === "POST" && request.body?.action === "create").length, 1);
    assert.equal(requests.filter((request) => request.method === "GET").length, 1);
    assert.equal(restored?.code, "ABCDE");
    assert.equal(restoredPublications.length, 1);
    assert.equal(restoredPublications[0].source, "poll");
    assert.equal(restoredPublications[0].value.meId, restored.meId);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.setTimeout = previousSetTimeout;
    globalThis.clearTimeout = previousClearTimeout;
  }
});

test("default timers preserve the platform receiver and clear each scheduled timeout", async () => {
  const previousFetch = globalThis.fetch;
  const previousSetTimeout = globalThis.setTimeout;
  const previousClearTimeout = globalThis.clearTimeout;
  const scheduled = [];
  const cleared = [];
  globalThis.fetch = async () => json(room("ABCDE"));
  globalThis.setTimeout = function (callback, delay) {
    assert.strictEqual(this, globalThis, "default setTimeout must receive the platform global");
    const timer = scheduled.length + 1;
    scheduled.push({ timer, callback, delay });
    return timer;
  };
  globalThis.clearTimeout = function (timer) {
    assert.strictEqual(this, globalThis, "default clearTimeout must receive the platform global");
    cleared.push(timer);
  };

  try {
    const published = [];
    const gateway = new RoomCommandGateway({
      normalize: (value) => value && typeof value === "object" ? value : null,
      storage: () => memoryStorage({
        "three-realms-session": JSON.stringify({ code: "ABCDE", token: "saved-token", name: "Player One" }),
      }),
      callbacks: { onRoom: (value) => { published.push(value); return true; } },
    });
    const restored = await gateway.restoreSavedSession();

    assert.equal(restored?.meId, "player-1");
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].delay, 15_000);
    assert.deepEqual(cleared, [scheduled[0].timer]);
    assert.equal(published.length, 1);
    assert.equal(published[0].code, "ABCDE");
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.setTimeout = previousSetTimeout;
    globalThis.clearTimeout = previousClearTimeout;
  }
});

test("synchronous GET transport or timer failures do not strand a read flight", async () => {
  for (const failurePoint of ["fetch", "timer"]) {
    const storage = memoryStorage({
      "three-realms-session": JSON.stringify({ code: "ABCDE", token: "saved-token", name: "Player One" }),
    });
    let fetchCalls = 0;
    let timerCalls = 0;
    const published = [];
    const gateway = new RoomCommandGateway({
      fetcher: () => {
        fetchCalls++;
        if (failurePoint === "fetch" && fetchCalls === 1) throw new Error("synchronous fetch failure");
        return Promise.resolve(json(room("ABCDE")));
      },
      normalize: (value) => value && typeof value === "object" ? value : null,
      storage: () => storage,
      setTimer: () => {
        timerCalls++;
        if (failurePoint === "timer" && timerCalls === 1) throw new Error("synchronous timer failure");
        return timerCalls;
      },
      clearTimer: () => {},
      callbacks: { onRoom: (value) => { published.push(value); return true; } },
    });

    assert.equal(await gateway.restoreSavedSession(), false, `${failurePoint} failure should fail closed`);
    const recovered = await gateway.refresh({ reason: `recover-after-sync-${failurePoint}-failure` });
    assert.equal(recovered?.meId, "player-1", `${failurePoint} failure must allow the next GET`);
    assert.equal(gateway.stale, false);
    assert.equal(published.length, 1);
    assert.equal(fetchCalls, failurePoint === "fetch" ? 2 : 1);
  }
});

test("a synchronous command timer failure releases the submission lock for retry", async () => {
  let timerCalls = 0;
  let postCalls = 0;
  const gateway = new RoomCommandGateway({
    fetcher: async (_input, init = {}) => {
      assert.equal(init.method, "POST");
      postCalls++;
      return json({ room: room("NEW22"), token: "created-token" });
    },
    normalize: (value) => value && typeof value === "object" ? value : null,
    storage: () => memoryStorage(),
    setTimer: () => {
      timerCalls++;
      if (timerCalls === 1) throw new Error("synchronous timer failure");
      return timerCalls;
    },
    clearTimer: () => {},
    callbacks: { onRoom: () => true },
  });
  const create = { action: "create", name: "Player One", code: "" };

  assert.equal(await gateway.command(create), false);
  assert.equal(postCalls, 0);
  assert.equal(await gateway.command(create), true);
  assert.equal(postCalls, 1);
});

test("same identity and generation coalesce one GET and publish once", async () => {
  const pending = deferred();
  let calls = 0;
  const h = harness({ fetcher: async () => { calls++; return pending.promise; } });
  const first = h.gateway.restoreSavedSession();
  const second = h.gateway.refresh({ reason: "same-poll" });
  assert.equal(calls, 1);
  pending.resolve(json(room()));
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one, two);
  assert.equal(calls, 1);
  assert.equal(h.published.length, 1);
});

test("concurrent fresh deadline reads share one read dispatched after their barrier", async () => {
  const freshRead = deferred();
  let calls = 0;
  const h = harness({ fetcher: async () => {
    calls++;
    return calls === 1 ? json(room()) : freshRead.promise;
  } });
  await restore(h);
  const first = h.gateway.refresh({ forceFresh: true, reason: "response-deadline" });
  const second = h.gateway.refresh({ forceFresh: true, reason: "shared-window-expiry" });
  assert.equal(calls, 2, "one bootstrap read plus one fresh barrier read");
  freshRead.resolve(json(room("ABCDE", "player-1", { currentAction: { kind: "play", deadline: 8_000 } })));
  const [one, two] = await Promise.all([first, second]);
  assert.equal(one, two);
  assert.equal(h.published.length, 2);
});

test("independent rooms and viewers retain separate private projections and credentials", async () => {
  const calls = [];
  const fetcher = async (url) => {
    const query = new URL(String(url), "https://local.test").searchParams;
    calls.push({ code: query.get("code"), token: query.get("token") });
    const code = query.get("code");
    return json(room(code, code === "ROOM1" ? "viewer-one" : "viewer-two", { privateRole: code }));
  };
  const first = harness({ fetcher, code: "ROOM1", token: "secret-one" });
  const second = harness({ fetcher, code: "ROOM2", token: "secret-two" });
  await Promise.all([first.gateway.restoreSavedSession(), second.gateway.restoreSavedSession()]);
  assert.equal(first.gateway.view.viewerId, "viewer-one");
  assert.equal(second.gateway.view.viewerId, "viewer-two");
  assert.equal(first.published[0].value.privateRole, "ROOM1");
  assert.equal(second.published[0].value.privateRole, "ROOM2");
  assert.equal("token" in first.gateway.view, false);
  assert.deepEqual(new Set(calls.map((call) => call.token)), new Set(["secret-one", "secret-two"]));
  assert.equal(JSON.stringify(first.traces).includes("secret-one"), false);
  assert.equal(JSON.stringify(second.traces).includes("secret-two"), false);
});

test("viewer switch retires pending GET and publishes only the selected private view", async () => {
  const pendingOld = deferred();
  let getCount = 0;
  const h = harness({ fetcher: async () => {
    getCount++;
    if (getCount === 2) return pendingOld.promise;
    return json(room("ABCDE", getCount === 1 ? "player-1" : "player-2"));
  } });
  await restore(h);
  const obsolete = h.gateway.refresh({ forceFresh: true, reason: "old-view-read" });
  const selected = h.gateway.refresh({ viewerId: "player-2", forceFresh: true, reason: "test-viewer-switch" });
  assert.equal(h.gateway.view.viewerId, "player-2");
  pendingOld.resolve(json(room("ABCDE", "player-1", { myHand: [{ id: "old-private-card" }] })));
  assert.equal(await obsolete, false);
  assert.equal(await selected && h.gateway.view.viewerId, "player-2");
  assert.equal(h.published.at(-1).value.meId, "player-2");
  assert.equal(JSON.stringify(h.published).includes("old-private-card"), false);
});

test("non-test-room hero controller follows only the current controlled seat and returns to host", () => {
  const host = { id: "host", isHost: true };
  const seatTwo = { id: "test-seat-2", isTestPlayer: true };
  const seatThree = { id: "test-seat-3", isTestPlayer: true };
  const initial = room("ABCDE", "host", {
    status: "heroes",
    isTestController: true,
    isTestRoom: false,
    actionPlayerId: seatTwo.id,
    players: [host, seatTwo, seatThree],
  });

  const first = resolveTestControllerHeroViewer(initial, "host", null);
  assert.equal(first.targetViewerId, seatTwo.id);
  assert.deepEqual(first.pendingReturn, { roomCode: "ABCDE", viewerId: "host" });

  const next = resolveTestControllerHeroViewer({ ...initial, meId: seatTwo.id, actionPlayerId: seatThree.id }, seatTwo.id, first.pendingReturn);
  assert.equal(next.targetViewerId, seatThree.id);
  assert.deepEqual(next.pendingReturn, first.pendingReturn);

  const sameViewer = resolveTestControllerHeroViewer({ ...initial, meId: seatThree.id, actionPlayerId: seatThree.id }, seatThree.id, next.pendingReturn);
  assert.equal(sameViewer.targetViewerId, null);
  assert.deepEqual(sameViewer.pendingReturn, next.pendingReturn);

  const ended = resolveTestControllerHeroViewer({ ...initial, status: "playing", meId: seatThree.id }, seatThree.id, sameViewer.pendingReturn);
  assert.equal(ended.targetViewerId, "host");
  assert.deepEqual(ended.pendingReturn, sameViewer.pendingReturn);

  const restored = resolveTestControllerHeroViewer({ ...initial, status: "playing", meId: "host" }, "host", ended.pendingReturn);
  assert.equal(restored.targetViewerId, null);
  assert.equal(restored.pendingReturn, null);

  const testRoom = resolveTestControllerHeroViewer({ ...initial, isTestRoom: true }, "host", null);
  assert.equal(testRoom.targetViewerId, null);
  assert.equal(testRoom.pendingReturn, null);

  const humanSelector = resolveTestControllerHeroViewer({ ...initial, actionPlayerId: "human-seat", players: [host, { id: "human-seat" }] }, "host", null);
  assert.equal(humanSelector.targetViewerId, null, "a test controller never switches into a player outside its controlled roster");
});

test("TEST restore chooses the host gameplay view and hero advance follows the server-selected seat", async () => {
  let getCount = 0;
  let postCount = 0;
  const h = harness({ fetcher: async (url) => {
    if (String(url).includes("?")) {
      getCount++;
      const selected = new URL(String(url), "https://local.test").searchParams.get("testViewerId");
      if (getCount === 1) return json(room("ABCDE", "test-seat", {
        status: "playing",
        isTestController: true,
        players: [{ id: "host", isHost: true }, { id: "test-seat", isTestPlayer: true }],
      }));
      return json(room("ABCDE", selected ?? "host", {
        isTestController: true,
        players: [{ id: "host", isHost: true }, { id: "test-seat", isTestPlayer: true }],
      }));
    }
    postCount++;
    return json({ room: room("ABCDE", "test-seat-2", {
      status: "heroes",
      isTestController: true,
      players: [{ id: "host", isHost: true }, { id: "test-seat-2", isTestPlayer: true }],
    }) });
  } });
  await h.gateway.restoreSavedSession();
  assert.equal(h.gateway.view.viewerId, "host");
  assert.equal(getCount, 2);
  assert.equal(h.published.length, 1, "the non-host startup projection is never published");
  assert.equal(h.published[0].value.meId, "host");

  // Move into the hero-selection controller projection, then verify that a
  // server-selected test seat is the one bound after a hero confirmation.
  const heroRoom = room("ABCDE", "test-seat", {
    status: "heroes",
    isTestController: true,
    players: [{ id: "host", isHost: true }, { id: "test-seat", isTestPlayer: true }],
  });
  const switched = await h.gateway.refresh({ viewerId: "test-seat", forceFresh: true, reason: "hero-view" });
  assert.equal(switched && switched.meId, "test-seat");
  assert.equal(await h.gateway.command({ action: "choose_hero", name: "Player One", code: "ABCDE", room: heroRoom, extra: { heroId: "hero-a" } }), true);
  assert.equal(postCount, 1);
  assert.equal(h.gateway.view.viewerId, "test-seat-2");
  assert.equal(h.published.at(-1).value.meId, "test-seat-2");
});

test("temporary GET failure retains the session; explicit invalid session retires it", async () => {
  let calls = 0;
  const temporary = harness({ fetcher: async () => {
    calls++;
    return calls === 1 ? json({ error: "Unavailable" }, 503) : json(room());
  } });
  assert.equal(await temporary.gateway.restoreSavedSession(), false);
  assert.equal(temporary.gateway.view.active, true);
  assert.equal(temporary.gateway.stale, true);
  assert.notEqual(temporary.storage.getItem("three-realms-session"), null);
  assert.equal(await temporary.gateway.refresh({ forceFresh: true, reason: "retry-after-503" }) && temporary.gateway.stale, false);
  assert.equal(temporary.published.length, 1);

  let retiredReason = null;
  const invalid = harness({ fetcher: async () => json({ error: "Your player session is no longer valid." }, 403), callbacks: {
    onRetired: (reason) => { retiredReason = reason; },
  } });
  assert.equal(await invalid.gateway.restoreSavedSession(), false);
  assert.equal(invalid.gateway.view.active, false);
  assert.equal(invalid.storage.getItem("three-realms-session"), null);
  assert.equal(retiredReason, "invalid-session");
});

test("same-view Home publication guard can reject a late public turn", async () => {
  let allow = true;
  let gets = 0;
  const h = harness({ fetcher: async () => { gets++; return json(room("ABCDE", "player-1", { publicPresentationTurn: { epoch: gets, startPublicSequence: null } })); }, callbacks: {
    onRoom: () => allow,
  } });
  await restore(h);
  allow = false;
  assert.equal(await h.gateway.refresh({ forceFresh: true, reason: "retired-turn" }), false);
  assert.equal(h.published.length, 1);
  assert.equal(h.roomAttempts.length, 2);
  assert.equal(h.gateway.stale, true, "rejected projection requires a coordinator refresh before commands can continue");
});

test("heartbeat and inactivity maintenance never publish a Room", async () => {
  let posts = 0;
  const h = harness({ fetcher: async (url) => String(url).includes("?") ? json(room()) : (posts++, json({ ok: true })) });
  await restore(h);
  const count = h.published.length;
  assert.equal(await h.gateway.command({ action: "heartbeat", name: "Player One", code: "ABCDE" }), true);
  await h.gateway.expireInactiveRoom();
  assert.equal(posts, 2);
  assert.equal(h.published.length, count);
});

test("leave and rejoin ignore late POST storage, error, and busy side effects", async () => {
  const oldPost = deferred();
  const newPost = deferred();
  let getCount = 0;
  let postCount = 0;
  const h = harness({ fetcher: async (url) => {
    if (String(url).includes("?")) { getCount++; return json(room(getCount === 1 ? "ABCDE" : "NEW22", "player-1")); }
    postCount++;
    return postCount === 1 ? oldPost.promise : newPost.promise;
  } });
  await restore(h);
  const late = h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() });
  h.gateway.retire("left");
  const rejoin = h.gateway.command({ action: "join", name: "New Player", code: "NEW22" });
  await nextTurn();
  assert.equal(h.busy.at(-1).value, true);
  oldPost.resolve(json({ room: room("ABCDE"), token: "old-token" }));
  assert.equal(await late, false);
  assert.equal(h.busy.at(-1).value, true, "late finally cannot unlock the new submission");
  assert.equal(h.storage.getItem("three-realms-session"), null, "old response cannot save its credential");
  assert.equal(h.errors.every((value) => value === ""), true, "old response cannot set an error");
  newPost.resolve(json({ room: room("NEW22"), token: "new-token" }));
  assert.equal(await rejoin, true);
  const saved = JSON.parse(h.storage.getItem("three-realms-session"));
  assert.deepEqual(saved, { code: "NEW22", token: "new-token", name: "New Player" });
  assert.equal(h.gateway.view.roomCode, "NEW22");
});

test("a pre-write GET cannot overwrite the POST acknowledgement", async () => {
  const pendingRead = deferred();
  let getCount = 0;
  let postCount = 0;
  const h = harness({ fetcher: async (url) => {
    if (String(url).includes("?")) {
      getCount++;
      return getCount === 1 ? json(room()) : pendingRead.promise;
    }
    postCount++;
    return json({ room: room("ABCDE", "player-1", { actionRevision: "revision-2" }) });
  } });
  await restore(h);
  const oldRead = h.gateway.refresh({ reason: "deadline-read" });
  const action = h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() });
  assert.equal(await action, true);
  pendingRead.resolve(json(room("ABCDE", "player-1", { actionRevision: "old-revision", myHand: [{ id: "late-old-card" }] })));
  assert.equal(await oldRead, false);
  assert.equal(postCount, 1);
  assert.equal(h.published.at(-1).value.actionRevision, "revision-2");
  assert.equal(JSON.stringify(h.published).includes("late-old-card"), false);
});

test("accepted Gateway Room and public history stay atomic when a late GET is rejected", async () => {
  const pendingRead = deferred();
  let getCount = 0;
  const historyRow = (number) => ({
    type: "card",
    id: "00000000-0000-4000-8000-" + String(number).padStart(12, "0"),
    publicSequence: number,
    player: "PLAYER ONE",
    target: "PLAYER TWO",
    action: "play",
    presentation: true,
    card: { id: "private-physical-" + number, kind: "Attack", rank: "7", suit: "♥" },
  });
  const makeRoom = (events, revision) => room("ABCDE", "player-1", {
    actionRevision: revision,
    players: [{ id: "player-1", name: "PLAYER ONE", isHost: true, alive: true, role: null }, { id: "player-2", name: "PLAYER TWO", alive: true, role: null }],
    timeline: events,
  });
  const initial = makeRoom([historyRow(1)], "revision-1");
  const committed = makeRoom([historyRow(1), historyRow(2)], "revision-2");
  const stale = makeRoom([historyRow(1), historyRow(3)], "stale-revision");
  const store = new RoomSessionStore(reducePublicGameHistory);
  const h = harness({
    fetcher: async (url) => {
      if (String(url).includes("?")) {
        getCount++;
        return getCount === 1 ? json(initial) : pendingRead.promise;
      }
      return json({ room: committed });
    },
    callbacks: {
      onSessionChange: (view) => { store.setSession(view); },
      onRoom: (value) => store.publish(value),
    },
  });
  await restore(h, initial);
  const firstHistory = store.getHistorySnapshot();
  assert.deepEqual(firstHistory.rows.map(({ id }) => id), [historyRow(1).id]);

  const oldRead = h.gateway.refresh({ reason: "deadline-read" });
  const action = h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: initial });
  assert.equal(await action, true);
  assert.deepEqual(store.getSnapshot().timeline.map(({ id }) => id), committed.timeline.map(({ id }) => id));
  assert.deepEqual(store.getHistorySnapshot().rows.map(({ id }) => id), [historyRow(1).id, historyRow(2).id]);

  pendingRead.resolve(json(stale));
  assert.equal(await oldRead, false);
  assert.deepEqual(store.getSnapshot().timeline.map(({ id }) => id), committed.timeline.map(({ id }) => id));
  assert.deepEqual(store.getHistorySnapshot().rows.map(({ id }) => id), [historyRow(1).id, historyRow(2).id]);
  assert.equal(JSON.stringify(store.getHistorySnapshot()).includes("private-physical"), false);
});

test("stale response-timer 409 reads after its barrier and preserves timer recovery success", async () => {
  const obsolete = deferred();
  const fresh = deferred();
  let getCount = 0;
  let postCount = 0;
  const h = harness({ fetcher: async (url) => {
    if (String(url).includes("?")) {
      getCount++;
      if (getCount === 1) return json(room());
      return getCount === 2 ? obsolete.promise : fresh.promise;
    }
    postCount++;
    return json({ error: "The response timer is stale.", stale: true }, 409);
  } });
  await restore(h);
  const prior = h.gateway.refresh({ reason: "pre-deadline" });
  const timer = h.gateway.command({ action: "start_response_timer", name: "Player One", code: "ABCDE", room: room() });
  await nextTurn();
  assert.equal(getCount, 3, "the post-409 fresh GET is distinct from the pre-barrier read");
  obsolete.resolve(json(room("ABCDE", "player-1", { actionRevision: "obsolete" })));
  assert.equal(await prior, false);
  fresh.resolve(json(room("ABCDE", "player-1", { actionRevision: "fresh-after-409" })));
  assert.equal(await timer, true);
  assert.equal(postCount, 1, "the stale timer command is never replayed");
  assert.equal(h.published.at(-1).value.actionRevision, "fresh-after-409");
});

test("a timed-out POST is sent once, then requires a fresh authenticated read", async () => {
  const clock = fakeClock();
  let postCount = 0;
  let getCount = 0;
  const h = harness({ clock, fetcher: async (url, init = {}) => {
    if (String(url).includes("?")) { getCount++; return json(room()); }
    postCount++;
    return new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    });
  } });
  await restore(h);
  const command = h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() });
  clock.tick(15);
  assert.equal(await command, false);
  assert.equal(postCount, 1);
  assert.equal(getCount, 2, "the command performs one authoritative read after the unknown outcome");
  assert.equal(h.gateway.stale, false, "fresh room state releases the command gate");
});

test("stale gameplay 409 and business 409 keep their own errors and never replay", async () => {
  for (const error of ["This action is stale.", "The room is full."]) {
    let posts = 0;
    let gets = 0;
    const h = harness({ fetcher: async (url) => {
      if (String(url).includes("?")) { gets++; return json(room()); }
      posts++;
      return json({ error }, 409);
    } });
    await restore(h);
    assert.equal(await h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() }), false);
    assert.equal(posts, 1);
    assert.equal(gets, 2, "the write barrier recovers the current room without replaying the POST");
    assert.equal(h.errors.at(-1), error);
  }
});

test("overlapping preview or timer maintenance and human writes drain to one fresh GET", async () => {
  for (const maintenanceAction of ["preview_harvest", "advance_timers"]) {
    const maintenancePost = deferred();
    const humanPost = deferred();
    let gets = 0;
    const h = harness({ fetcher: async (url, init = {}) => {
      if (String(url).includes("?")) { gets++; return json(room("ABCDE", "player-1", { actionRevision: `fresh-${gets}` })); }
      const action = JSON.parse(init.body).action;
      return action === maintenanceAction ? maintenancePost.promise : humanPost.promise;
    } });
    await restore(h);
    const maintenance = h.gateway.command({ action: maintenanceAction, name: "Player One", code: "ABCDE", room: room() });
    const human = h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() });
    humanPost.resolve(json({ room: room("ABCDE", "player-1", { actionRevision: "human-ack" }) }));
    await Promise.resolve();
    maintenancePost.resolve(json({ room: room("ABCDE", "player-1", { actionRevision: `${maintenanceAction}-old` }) }));
    const results = await Promise.all([maintenance, human]);
    assert.deepEqual(results, [true, true]);
    assert.equal(gets, 2, "exactly one post-drain GET follows the two conflicting writes");
    assert.equal(h.published.some((entry) => ["preview_harvest-old", "advance_timers-old", "human-ack"].includes(entry.value.actionRevision)), false);
    assert.equal(h.published.at(-1).value.actionRevision, "fresh-2");
  }
});

test("a human submission is locked per session while another viewer remains independent", async () => {
  const firstPost = deferred();
  const secondPost = deferred();
  let posts = 0;
  const fetcher = async (url) => {
    if (String(url).includes("?")) return json(room(String(url).includes("ROOM2") ? "ROOM2" : "ABCDE", String(url).includes("ROOM2") ? "player-2" : "player-1"));
    posts++;
    return posts === 1 ? firstPost.promise : secondPost.promise;
  };
  const first = harness({ fetcher, code: "ABCDE", token: "first" });
  const second = harness({ fetcher, code: "ROOM2", token: "second" });
  await Promise.all([first.gateway.restoreSavedSession(), second.gateway.restoreSavedSession()]);
  const firstAction = first.gateway.command({ action: "play_card", name: "One", code: "ABCDE", room: room() });
  assert.equal(await first.gateway.command({ action: "play_card", name: "One", code: "ABCDE", room: room() }), false);
  const secondAction = second.gateway.command({ action: "play_card", name: "Two", code: "ROOM2", room: room("ROOM2", "player-2") });
  assert.equal(posts, 2, "a separate viewer session is not held by the first session lock");
  firstPost.resolve(json({ room: room("ABCDE", "player-1", { actionRevision: "first-ack" }) }));
  secondPost.resolve(json({ room: room("ROOM2", "player-2", { actionRevision: "second-ack" }) }));
  assert.deepEqual(await Promise.all([firstAction, secondAction]), [true, true]);
});

test("same action revision does not suppress new deadlines or preview facts", async () => {
  let posts = 0;
  const h = harness({ fetcher: async (url) => {
    if (String(url).includes("?")) return json(room("ABCDE", "player-1", { actionRevision: "same" }));
    posts++;
    return json({ room: room("ABCDE", "player-1", {
      actionRevision: "same",
      currentAction: { kind: "play", deadline: 9_000, preview: { cardCount: 2 } },
    }) });
  } });
  await restore(h);
  assert.equal(await h.gateway.command({ action: "play_card", name: "Player One", code: "ABCDE", room: room() }), true);
  const accepted = h.published.at(-1).value;
  assert.equal(accepted.actionRevision, "same");
  assert.equal(accepted.currentAction.deadline, 9_000);
  assert.deepEqual(accepted.currentAction.preview, { cardCount: 2 });
  assert.equal(posts, 1);
});

test("Home delegates transport and sole publication to the Gateway while retaining cadence", () => {
  const page = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const session = readFileSync(new URL("../app/room-session/use-room-entry-session.ts", import.meta.url), "utf8");
  const homeStart = page.indexOf("export default function Home()");
  assert.ok(homeStart >= 0, "the Home declaration remains present in page.tsx");
  const home = page.slice(homeStart);
  assert.match(home, /useRoomEntrySession\(\)/);
  assert.match(session, /gateway\.command\(\{ action, name, code, extra, context, room: currentRoom \}\)/);
  assert.match(session, /gateway\.refresh\(options\)/);
  assert.match(session, /gateway\.setCallbacks\(\{/);
  assert.match(session, /gateway\.expireInactiveRoom\(\)/);
  assert.match(session, /acceptPublicPresentationTurn\(nextRoom\)/);
  assert.match(session, /visibility-resume/);
  assert.match(session, /ROOM_ENTRY_TIMING\.hiddenPoll/);
  assert.match(session, /ROOM_ENTRY_TIMING\.activeGamePoll/);
  assert.match(session, /resolveTestControllerHeroViewer\(room, sessionView\.viewerId, automaticHeroViewerReturnRef\.current\)/);
  assert.match(session, /test-controller-hero-view/);
  assert.match(session, /test-controller-host-restore/);
  assert.equal(session.includes("fetch(\"/api/rooms\""), false);
  assert.equal(session.includes("localStorage"), false);
  assert.equal(session.includes("new RoomPollRecovery"), false);
  assert.equal((session.match(/roomSessionStore\.publish\(/g) ?? []).length, 1, "only the Gateway publication callback writes Home's Room snapshot");
  assert.doesNotMatch(session, /setRoom\(/, "Home has no parallel useState Room publisher");
});

const v1Tag = Object.freeze({ weak: true, opaque: `wtk1-${"a".repeat(64)}` });
const v1Instance = "b".repeat(64);
const validReadHeaders = () => new Headers({
  "X-WTK-Read-Mode": "v1",
  ETag: `W/"${v1Tag.opaque}"`,
  "X-WTK-Room-Instance": v1Instance,
  "X-WTK-Server-Now": "1700000000000",
});

function readScope(overrides = {}) {
  return Object.freeze({
    roomCode: "ABCDE",
    effectiveViewerId: "player-1",
    instance: v1Instance,
    epoch: 2,
    generation: 3,
    sessionIdentity: "session-identity-1",
    ...overrides,
  });
}

function negotiatedContext(overrides = {}) {
  const scope = readScope();
  const body = Object.freeze({ code: "ABCDE", meId: "player-1", actionRevision: "revision-1" });
  return {
    captured: scope,
    current: scope,
    retired: false,
    activeWriteConflict: false,
    sentTag: v1Tag,
    accepted: Object.freeze({ mode: "v1", tag: v1Tag, instance: v1Instance, scope, body }),
    fallbackAlreadyUsed: false,
    forceFresh: false,
    trace: false,
    ...overrides,
  };
}

test("If-None-Match parser is bounded, handles quoted commas and weakly compares opaque tags", () => {
  const parsed = parseIfNoneMatch(` W/"other,opaque" , "${v1Tag.opaque}" `);
  assert.equal(parsed.kind, "tags");
  assert.deepEqual(parsed.tags, [
    { weak: true, opaque: "other,opaque" },
    { weak: false, opaque: v1Tag.opaque },
  ]);
  assert.equal(matchesIfNoneMatchTag(parsed, v1Tag), true, "weak comparison ignores the W/ prefix");
  assert.equal(matchesIfNoneMatchTag(parseIfNoneMatch("*"), v1Tag), false, "wildcard is not an optimization match");
  assert.equal(parseIfNoneMatch(null).kind, "invalid");
  assert.equal(parseIfNoneMatch("").kind, "invalid");
  assert.equal(parseIfNoneMatch(`"${"a".repeat(4097)}"`).kind, "invalid");
  assert.equal(parseIfNoneMatch(Array.from({ length: 17 }, (_, index) => `"tag-${index}"`).join(",")).kind, "invalid");
  assert.equal(parseIfNoneMatch(`"ok", *`).kind, "invalid");
  assert.equal(parseIfNoneMatch('"bad\nvalue"').kind, "invalid");
});

test("negotiated response headers accept only exact v1 metadata and safe decimal time", () => {
  assert.deepEqual(parseNegotiatedReadHeaders(validReadHeaders()), {
    kind: "valid",
    mode: "v1",
    tag: v1Tag,
    instance: v1Instance,
    serverNow: 1_700_000_000_000,
  });
  assert.deepEqual(parseNegotiatedReadHeaders(new Headers()), { kind: "invalid", reason: "not-advertised" });
  assert.deepEqual(parseNegotiatedReadHeaders(new Headers({ "X-WTK-Read-Mode": "v1" })), { kind: "invalid", reason: "partial" });

  const cases = [
    [new Headers({ "X-WTK-Read-Mode": "v2", ETag: `W/"${v1Tag.opaque}"`, "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "1" }), "read-mode"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: `"${v1Tag.opaque}"`, "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "1" }), "etag"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: "W/\"wtk1-short\"", "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "1" }), "etag"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: `W/"${v1Tag.opaque}"`, "X-WTK-Room-Instance": "bad,instance", "X-WTK-Server-Now": "1" }), "instance"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: `W/"${v1Tag.opaque}"`, "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "-1" }), "server-time"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: `W/"${v1Tag.opaque}"`, "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "9007199254740992" }), "server-time"],
    [new Headers({ "X-WTK-Read-Mode": "v1", ETag: `W/"${v1Tag.opaque}"`, "X-WTK-Room-Instance": v1Instance, "X-WTK-Server-Now": "1e3" }), "server-time"],
  ];
  for (const [headers, reason] of cases) assert.deepEqual(parseNegotiatedReadHeaders(headers), { kind: "invalid", reason });

  const duplicateTime = new Headers();
  duplicateTime.append("X-WTK-Read-Mode", "v1");
  duplicateTime.append("ETag", `W/"${v1Tag.opaque}"`);
  duplicateTime.append("X-WTK-Room-Instance", v1Instance);
  duplicateTime.append("X-WTK-Server-Now", "1");
  duplicateTime.append("X-WTK-Server-Now", "2");
  assert.deepEqual(parseNegotiatedReadHeaders(duplicateTime), { kind: "invalid", reason: "server-time" });
  const oldSpelling = validReadHeaders();
  oldSpelling.delete("X-WTK-Room-Instance");
  oldSpelling.set("X-WTK-Instance", v1Instance);
  assert.deepEqual(parseNegotiatedReadHeaders(oldSpelling), { kind: "invalid", reason: "partial" });
  assert.deepEqual(parseNegotiatedReadHeaders({ get() { throw new Error("sensitive header source"); } }), { kind: "invalid", reason: "unreadable" });
});

test("legacy response adapter parses JSON before reading ok and Gateway keeps headers outside the live contract", async () => {
  const order = [];
  const response = Response.json(room());
  Object.defineProperty(response, "json", { value: async () => { order.push("json"); return room(); } });
  Object.defineProperty(response, "ok", { get() { order.push("ok"); return true; } });
  Object.defineProperty(response, "headers", { get() { throw new Error("legacy path must not read response headers"); } });
  let requestInit;
  let requestUrl;
  const h = harness({ fetcher: async (url, init) => { requestUrl = String(url); requestInit = init; return response; } });

  assert.equal((await h.gateway.restoreSavedSession()).meId, "player-1");
  assert.deepEqual(order, ["json", "ok"]);
  assert.equal(requestInit.headers, undefined);
  assert.doesNotMatch(requestUrl, /If-None-Match|X-WTK-Read-Mode/);
  assert.equal(h.published.length, 1);
  assert.equal(h.traces.some(({ data }) => JSON.stringify(data).includes(v1Tag.opaque)), false);
});

test("Gateway keeps its response trace event before body parsing without reading response.ok", async () => {
  const order = [];
  const response = Response.json(room());
  Object.defineProperty(response, "json", { value: async () => { order.push("json"); return room(); } });
  Object.defineProperty(response, "ok", { get() { order.push("ok"); return true; } });
  const h = harness({
    fetcher: async () => response,
    callbacks: {
      traceId: () => "trace-order-test",
      trace: (event) => { if (event === "room-poll-response") order.push(event); },
    },
  });

  assert.equal((await h.gateway.restoreSavedSession()).meId, "player-1");
  assert.deepEqual(order, ["room-poll-response", "json", "ok"]);
  const responseTrace = h.traces.find(({ event }) => event === "room-poll-response");
  assert.deepEqual(responseTrace.data, { traceId: "trace-order-test", status: 200, ok: true });
});

test("legacy 304 is parsed once as a temporary error and never triggers a fallback GET", async () => {
  let requests = 0;
  let jsonCalls = 0;
  const response = new Response(null, { status: 304 });
  Object.defineProperty(response, "json", { value: async () => { jsonCalls++; throw new SyntaxError("body absent"); } });
  Object.defineProperty(response, "headers", { get() { throw new Error("legacy path must not read response headers"); } });
  const h = harness({ fetcher: async () => { requests++; return response; } });

  assert.equal(await h.gateway.restoreSavedSession(), false);
  assert.equal(requests, 1);
  assert.equal(jsonCalls, 1);
  assert.equal(h.published.length, 0);
  assert.equal(h.connection.at(-1), true);
});

test("malformed legacy JSON on success and error statuses stays temporary without retry", async () => {
  for (const status of [200, 500]) {
    let requests = 0;
    const malformed = new Response("not-json", { status });
    const h = harness({ fetcher: async () => { requests++; return malformed.clone(); } });

    assert.equal(await h.gateway.restoreSavedSession(), false);
    assert.equal(requests, 1);
    assert.equal(h.connection.at(-1), true);
    assert.equal(h.gateway.view.active, true, "malformed JSON does not retire the saved session");
    assert.equal(h.published.length, 0);
  }
});

test("valid synthetic 304 skips JSON and returns the identical accepted body with candidate metadata only", async () => {
  const context = negotiatedContext();
  const contextBefore = JSON.stringify(context);
  const response = new Response(null, { status: 304, headers: validReadHeaders() });
  let jsonCalls = 0;
  Object.defineProperty(response, "json", { value: async () => { jsonCalls++; throw new Error("304 body must not be read"); } });
  const result = await interpretRoomReadResponse(response, {
    kind: "negotiated",
    decision: context,
  });

  assert.equal(result.kind, "reuse-accepted-body");
  assert.equal(result.body, context.accepted.body);
  assert.equal(result.serverNow, 1_700_000_000_000);
  assert.equal(jsonCalls, 0);
  assert.equal(JSON.stringify(context), contextBefore, "the adapter does not mutate accepted body or caller scope");
});

test("synthetic 304 rejects mismatches with one fallback decision and ignores stale captures", () => {
  const validHeaders = parseNegotiatedReadHeaders(validReadHeaders());
  const base = negotiatedContext();
  const decision = (context, headers = validHeaders, ok = false) => decideRoomReadResponse({
    kind: "negotiated",
    stage: "before-body",
    status: 304,
    ok,
    headers,
    context,
  });

  assert.equal(decision({ ...base, accepted: null }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, sentTag: null }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, fallbackAlreadyUsed: true, accepted: null }).kind, "temporary-error");
  assert.equal(decision({ ...base, forceFresh: true }).kind, "request-unconditional-fallback");
  assert.equal(decision(base, { kind: "invalid", reason: "partial" }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, accepted: { ...base.accepted, instance: "c".repeat(64) } }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, accepted: { ...base.accepted, tag: { weak: true, opaque: "wtk1-other" } } }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, accepted: { ...base.accepted, scope: readScope({ effectiveViewerId: "player-2" }) } }).kind, "request-unconditional-fallback");
  assert.equal(decision({ ...base, current: readScope({ generation: 4 }) }).kind, "ignore-stale");
  assert.equal(decision({ ...base, retired: true }).kind, "ignore-stale");
  assert.equal(decision({ ...base, activeWriteConflict: true }).kind, "ignore-stale");
  assert.equal(decision(base, validHeaders, true).kind, "request-unconditional-fallback");
});

test("synthetic 200 yields candidate data only after current-scope body validation", async () => {
  const body = room();
  const validateBody = (value) => value && typeof value === "object" && value.meId === "player-1"
    ? { kind: "valid", normalizedBody: value, roomCode: "ABCDE", effectiveViewerId: "player-1" }
    : { kind: "invalid", reason: "invalid-body" };
  const response = Response.json(body, { headers: validReadHeaders() });
  const result = await interpretRoomReadResponse(response, {
    kind: "negotiated",
    decision: negotiatedContext(),
    validateBody,
  });
  assert.equal(result.kind, "candidate-body");
  assert.deepEqual(result.body, body);

  for (const changedScope of [
    { generation: 4 },
    { epoch: 3 },
    { sessionIdentity: "session-identity-2" },
    { roomCode: "VWXYZ" },
    { effectiveViewerId: "player-2" },
  ]) {
    const stale = await interpretRoomReadResponse(Response.json(body, { headers: validReadHeaders() }), {
      kind: "negotiated",
      decision: negotiatedContext({ current: readScope(changedScope) }),
      validateBody,
    });
    assert.equal(stale.kind, "ignore-stale", `stale ${Object.keys(changedScope)[0]} is ignored`);
  }

  const missingBodyValidation = await interpretRoomReadResponse(Response.json(body, { headers: validReadHeaders() }), {
    kind: "negotiated",
    decision: negotiatedContext(),
  });
  assert.equal(missingBodyValidation.kind, "request-unconditional-fallback");

  const invalidHeaders = validReadHeaders();
  invalidHeaders.set("X-WTK-Read-Mode", "unsupported");
  const invalidMetadata = await interpretRoomReadResponse(Response.json(body, { headers: invalidHeaders }), {
    kind: "negotiated",
    decision: negotiatedContext(),
    validateBody,
  });
  assert.equal(invalidMetadata.kind, "request-unconditional-fallback");

  const mismatchedViewer = await interpretRoomReadResponse(Response.json(body, { headers: validReadHeaders() }), {
    kind: "negotiated",
    decision: negotiatedContext(),
    validateBody: () => ({ kind: "valid", normalizedBody: body, roomCode: "ABCDE", effectiveViewerId: "player-2" }),
  });
  assert.equal(mismatchedViewer.kind, "request-unconditional-fallback");

  const denied = await interpretRoomReadResponse(Response.json({ error: "not allowed" }, { status: 403, headers: validReadHeaders() }), {
    kind: "negotiated",
    decision: negotiatedContext(),
    validateBody,
  });
  assert.equal(denied.kind, "legacy-error");
  assert.notEqual(denied.kind, "candidate-body");

  const mismatch = await interpretRoomReadResponse(Response.json(body, { headers: validReadHeaders() }), {
    kind: "negotiated",
    decision: negotiatedContext({ captured: readScope({ roomCode: "VWXYZ" }), current: readScope({ roomCode: "VWXYZ" }) }),
    validateBody,
  });
  assert.equal(mismatch.kind, "request-unconditional-fallback");

  const legacy = await interpretRoomReadResponse(Response.json(body), { kind: "legacy" });
  assert.equal(legacy.kind, "legacy-body");
  assert.deepEqual(legacy.body, body);
});

test("Gateway reuses U1 and Home gates local room capabilities", () => {
  const gateway = readFileSync(new URL("../app/room-session/room-command-gateway.ts", import.meta.url), "utf8");
  const responseHelper = readFileSync(new URL("../app/room-session/room-read-response.ts", import.meta.url), "utf8");
  const homeSession = readFileSync(new URL("../app/room-session/use-room-entry-session.ts", import.meta.url), "utf8");
  const localCapability = readFileSync(new URL("../app/room-session/local-room-read-capability.ts", import.meta.url), "utf8");
  const readStart = gateway.indexOf("private async performRead(");
  const readEnd = gateway.indexOf("private activeWrites(", readStart);
  assert.ok(readStart >= 0 && readEnd > readStart);
  const performRead = gateway.slice(readStart, readEnd);
  assert.equal((gateway.match(/interpretRoomReadResponse\(/g) ?? []).length, 1);
  assert.match(performRead, /interpretRoomReadResponse\(response, context\)/);
  assert.doesNotMatch(performRead, /response\.headers|response\.json|parseNegotiatedReadHeaders|parseIfNoneMatch/);
  assert.match(homeSession, /new RoomCommandGateway<Room>\(/);
  assert.match(localCapability, /wtkLocalRoomRead === "v1"/);
  assert.match(localCapability, /room\?\.status === "lobby" && !room\.isTestRoom && !room\.isTestController/);
  assert.doesNotMatch(homeSession, /If-None-Match|X-WTK-Read-Mode/);
  assert.doesNotMatch(responseHelper, /roomSessionStore|room-session-store|Date\.now|performance\.now|setTimeout|localStorage/);
});

const wireTag = `W/"${v1Tag.opaque}"`;
const wireNow = 1_700_000_000_000;

function v1Response({ status = 200, value = room(), headers = {}, onJson } = {}) {
  const wireHeaders = validReadHeaders();
  for (const [name, header] of Object.entries(headers)) {
    if (header === null) wireHeaders.delete(name);
    else wireHeaders.set(name, header);
  }
  const response = status === 304
    ? new Response(null, { status, headers: wireHeaders })
    : Response.json(value, { status, headers: wireHeaders });
  if (onJson) Object.defineProperty(response, "json", { value: onJson });
  return response;
}

function v1Harness({ isLocalZhihengPostIntent, canRefreshLocalZhihengFromPost, validateLocalZhihengResult, isLocalDauntlessPostIntent, canRefreshLocalDauntlessFromPost, canWaitForLocalDauntlessRead, validateLocalDauntlessResult, isLocalBetrothmentPostIntent, canRefreshLocalBetrothmentFromPost, canWaitForLocalBetrothmentRead, validateLocalBetrothmentResult, isLocalRendePostIntent, isLocalRendeRecipientRead, canRefreshLocalRendeFromPost, validateLocalRendeResult, localJianxiongPostIntent, retainLocalJianxiongResult, isLocalProdigalHealerSelection, validateLocalProdigalHealerResult, canWaitForLocalProdigalHealerRead, canRefreshLocalProdigalHealerFromPost, localComposurePostIntent: composurePostIntent, isLocalComposureClockReady, retainLocalComposureResult, allowLegacyComposureRead, localGangliePostIntent: gangliePostIntent, isLocalGanglieClockReady, retainLocalGanglieResult, allowLegacyGanglieRead, localLuoshenPostIntent: luoshenPostIntent, isLocalLuoshenClockReady, retainLocalLuoshenResult, canWaitForLocalLuoshenRead, localFanjianPostIntent: fanjianPostIntent, isLocalFanjianClockReady, retainLocalFanjianResult, canWaitForLocalFanjianRead, validateLocalTriumphantResult, canRefreshLocalTriumphantFromPost, localDeflectionPostIntent: deflectionIntent, retainLocalDeflectionResult, validateLocalCommittedLossResult, canRefreshLocalCommittedLossFromPost, validateLocalSelfSacrificeResult, canWaitForLocalSelfSacrificeRead, canRefreshLocalSelfSacrificeFromPost, onSessionChange, readCapability = "v1", retainLocalCoherentResult, retainLocalAxeResult, retainLocalBorrowedSwordResult, canRefreshLocalAxeFromPost, canWaitForLocalAxeRead, allowLegacyDrawTwoRead, allowLegacyDyingRead, allowLegacyTargetPublicRead, allowLegacyBorrowedSwordRead, canRefreshLocalJijiangDamageFromPost, canRefreshLocalDrawTwoFromPost, canRefreshLocalDyingFromPost, canRefreshLocalLightningFromPost, canRefreshLocalEightTrigramsFromPost, canRefreshLocalCavalryFromPost, canWaitForLocalCavalryRead, canRefreshLocalEquipmentFromPost, canRefreshLocalTargetHandFromPost, canRefreshLocalTargetPublicFromPost, canRefreshLocalBorrowedSwordFromPost, retainLocalTargetPublicResult, canRefreshLocalYinYangFromPost, canRefreshLocalGreenDragonFromPost, canRefreshLocalGuoJiaLegacyFromPost, canRefreshLocalRetaliationFromPost, canRefreshLocalStargazingFromPost, canWaitForLocalEquipmentRead } = {}) {
  const steps = [];
  const requests = [];
  const roomCalls = [];
  const roomNotifications = [];
  const clockNotifications = [];
  const connection = [];
  const errors = [];
  const retired = [];
  const storage = memoryStorage({
    "three-realms-session": JSON.stringify({ code: "ABCDE", token: "component-token", name: "Player One" }),
  });
  const store = new RoomSessionStore(reducePublicGameHistory);
  let wall = 100;
  let monotonic = 100;
  let acceptRoom = true;
  let traceId = null;
  const gateway = new RoomCommandGateway({
    readCapability,
    isLocalZhihengPostIntent,
    canRefreshLocalZhihengFromPost,
    validateLocalZhihengResult,
    validateLocalTriumphantResult,
    canRefreshLocalTriumphantFromPost,
    validateLocalSelfSacrificeResult,
    isLocalDauntlessPostIntent,
    canRefreshLocalDauntlessFromPost,
    canWaitForLocalDauntlessRead,
    validateLocalDauntlessResult,
    isLocalBetrothmentPostIntent,
    canRefreshLocalBetrothmentFromPost,
    canWaitForLocalBetrothmentRead,
    validateLocalBetrothmentResult,
    isLocalProdigalHealerSelection,
    validateLocalProdigalHealerResult,
    canWaitForLocalProdigalHealerRead,
    canRefreshLocalProdigalHealerFromPost,
    isLocalRendePostIntent,
    isLocalRendeRecipientRead,
    canRefreshLocalRendeFromPost,
    validateLocalRendeResult,
    canWaitForLocalSelfSacrificeRead,
    canRefreshLocalSelfSacrificeFromPost,
    validateLocalCommittedLossResult,
    canRefreshLocalCommittedLossFromPost,
    retainLocalCoherentResult,
    retainLocalAxeResult,
    retainLocalBorrowedSwordResult,
    localDeflectionPostIntent: deflectionIntent,
    retainLocalDeflectionResult,
    canRefreshLocalAxeFromPost,
    canWaitForLocalAxeRead,
    allowLegacyDrawTwoRead,
    allowLegacyDyingRead,
    allowLegacyTargetPublicRead,
    allowLegacyBorrowedSwordRead,
    canRefreshLocalJijiangDamageFromPost,
    canRefreshLocalDrawTwoFromPost,
    canRefreshLocalDyingFromPost,
    canRefreshLocalLightningFromPost,
    canRefreshLocalEightTrigramsFromPost,
    canRefreshLocalCavalryFromPost,
    canWaitForLocalCavalryRead,
    canRefreshLocalEquipmentFromPost,
    canRefreshLocalTargetHandFromPost,
    canRefreshLocalTargetPublicFromPost,
    retainLocalTargetPublicResult,
    canRefreshLocalBorrowedSwordFromPost,
    canRefreshLocalYinYangFromPost,
    canRefreshLocalGreenDragonFromPost,
    canRefreshLocalGuoJiaLegacyFromPost,
    canRefreshLocalRetaliationFromPost,
    canRefreshLocalStargazingFromPost,
    canWaitForLocalEquipmentRead,
    localJianxiongPostIntent,
    retainLocalJianxiongResult,
    localComposurePostIntent: composurePostIntent,
    isLocalComposureClockReady,
    retainLocalComposureResult,
    allowLegacyComposureRead,
    localGangliePostIntent: gangliePostIntent,
    isLocalGanglieClockReady,
    retainLocalGanglieResult,
    allowLegacyGanglieRead,
    localLuoshenPostIntent: luoshenPostIntent,
    isLocalLuoshenClockReady,
    retainLocalLuoshenResult,
    canWaitForLocalLuoshenRead,
    localFanjianPostIntent: fanjianPostIntent,
    isLocalFanjianClockReady,
    retainLocalFanjianResult,
    canWaitForLocalFanjianRead,
    storage: () => storage,
    now: () => wall,
    monotonicNow: () => monotonic,
    fetcher: async (url, init) => {
      const headers = new Headers(init.headers);
      requests.push({
        url: new URL(url, "http://component.invalid"),
        method: init.method ?? "GET",
        body: init.body ? JSON.parse(String(init.body)) : null,
        mode: headers.get("X-WTK-Read-Mode"),
        tag: headers.get("If-None-Match"),
        cache: init.cache,
        signal: init.signal,
      });
      if (!steps.length) throw new Error("No controlled response queued");
      return steps.shift()();
    },
    callbacks: {
      onSessionChange(view, previous) {
        store.setSession(view);
        onSessionChange?.(view, previous, gateway, store);
      },
      onRoom(value, source, view) {
        roomCalls.push({ value, source });
        return acceptRoom && store.publish(value, view);
      },
      onClock: store.setClock,
      onConnection: (interrupted) => connection.push(interrupted),
      onError: error => errors.push(error),
      onRetired: (category) => retired.push(category),
      traceId: () => traceId,
    },
  });
  store.subscribe(() => roomNotifications.push(store.getSnapshot()));
  store.subscribeClock(() => clockNotifications.push(store.getClockSnapshot()));
  return {
    gateway, store, requests, roomCalls, roomNotifications, clockNotifications, connection, errors, retired, storage,
    queue: (...responses) => steps.push(...responses.map((result) => typeof result === "function" ? result : () => result)),
    advance: (elapsed) => { monotonic += elapsed; },
    setWall: (value) => { wall = value; },
    now: () => monotonic,
    acceptRoom: (value) => { acceptRoom = value; },
    setTrace: (value) => { traceId = value; },
  };
}

async function bindV1Harness(h) {
  h.queue(json(room("ABCDE", "player-1", { serverNow: 1 })));
  assert.equal((await h.gateway.restoreSavedSession()).serverNow, 1);
  assert.equal(h.requests[0].mode, null);
  assert.equal(h.requests[0].url.searchParams.has("testViewerId"), false);
  assert.equal(h.store.getClockSnapshot(), null);
}

async function establishV1(h) {
  await bindV1Harness(h);
  h.queue(v1Response());
  const accepted = await h.gateway.refresh();
  assert.strictEqual(accepted, h.store.getSnapshot());
  assert.equal(accepted.serverNow, wireNow);
  assert.equal(h.requests[1].tag, null);
  assert.equal(h.requests[1].mode, "v1");
  assert.equal(h.requests[1].url.searchParams.get("testViewerId"), "player-1");
  assert.equal(h.requests[1].cache, "no-store");
  return accepted;
}

test("local lobby capability retires its instance before publishing a non-lobby read", async () => {
  const h = v1Harness({
    readCapability: (candidate) => (candidate ?? h.store.getSnapshot())?.status === "lobby" ? "v1" : undefined,
  });
  const lobby = room("ABCDE", "player-1", { status: "lobby" });
  const heroes = room("ABCDE", "player-1", { status: "heroes" });
  h.queue(json(lobby));
  await h.gateway.restoreSavedSession();
  h.queue(v1Response({ value: lobby }));
  await h.gateway.refresh();
  const previous = h.gateway.view;
  h.queue(json(heroes), json(heroes));
  const result = await h.gateway.refresh();
  assert.equal(result.status, "heroes");
  assert.equal(h.gateway.view.instance, null);
  assert.ok(h.gateway.view.epoch > previous.epoch);
  assert.equal(h.store.getClockSnapshot(), null);
  assert.deepEqual(h.requests.slice(-2).map(({ mode, tag }) => [mode, tag]), [["v1", wireTag], [null, null]]);
  assert.equal(h.roomCalls.filter(({ value }) => value.status === "heroes").length, 1);
});

test("bound legacy retirement requires a fresh read and ignores trace and late responses", async () => {
  let capability = "v1";
  const h = v1Harness({ readCapability: () => capability });
  const accepted = await establishV1(h);
  const previous = h.gateway.view;
  const hint = room("ABCDE", "player-1", { status: "heroes", actionRevision: "hint" });
  const fresh = { ...hint, actionRevision: "fresh" };

  capability = undefined;
  h.setTrace("explicit-trace");
  h.queue(json({ room: hint, attackDodgeUxTrace: { stage: "test" } }));
  assert.equal(await h.gateway.refresh(), false);
  assert.equal(h.requests.at(-1).url.searchParams.get("uxTraceId"), "explicit-trace");
  assert.deepEqual(h.gateway.view, previous);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  h.setTrace(null);

  const late = deferred();
  const jsonStarted = deferred();
  capability = "v1";
  h.queue(v1Response({ onJson: () => { jsonStarted.resolve(); return late.promise; } }));
  const oldRead = h.gateway.refresh();
  await jsonStarted.promise;
  capability = undefined;
  h.queue(json(hint), () => {
    assert.equal(h.gateway.view.instance, null);
    assert.ok(h.gateway.view.epoch > previous.epoch);
    assert.equal(h.store.getClockSnapshot(), null);
    assert.equal(h.store.getSnapshot(), null, "the retirement hint was not published");
    return json(fresh);
  });
  const recovered = await h.gateway.refresh({ forceFresh: true });
  assert.equal(recovered.actionRevision, "fresh");
  late.resolve(room("ABCDE", "player-1", { actionRevision: "late" }));
  assert.equal(await oldRead, false);
  assert.strictEqual(h.store.getSnapshot(), recovered);
  assert.equal(h.roomCalls.some(({ value }) => value.actionRevision === "hint" || value.actionRevision === "late"), false);
  assert.deepEqual(h.requests.slice(-2).map(({ mode, tag }) => [mode, tag]), [[null, null], [null, null]]);
});

test("local coherent reads require an advertised clock and retain POST and trace barriers", async () => {
  const h = v1Harness({
    readCapability: (candidate) => {
      const current = candidate ?? h.store.getSnapshot();
      return current?.status === "lobby" ? "v1" : current?.status === "playing" ? "local-coherent" : undefined;
    },
  });
  const lobby = room("ABCDE", "player-1", { status: "lobby" });
  const playing = room("ABCDE", "player-1", { status: "playing", actionRevision: "playing" });
  h.queue(json(lobby));
  await h.gateway.restoreSavedSession();
  h.queue(v1Response({ value: lobby }));
  await h.gateway.refresh();
  const previous = h.gateway.view;
  h.queue(json(playing), json(playing));
  await h.gateway.refresh();
  assert.equal(h.gateway.view.instance, null);
  assert.ok(h.gateway.view.epoch > previous.epoch);
  assert.equal(h.store.getClockSnapshot(), null);

  h.queue(json(playing));
  assert.equal(await h.gateway.refresh(), false, "unadvertised JSON cannot bind a clock");
  assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
  assert.equal(h.gateway.view.instance, null, "unadvertised JSON cannot bind a v1 instance");
  assert.equal(h.store.getClockSnapshot(), null);

  h.setTrace("trace-component");
  h.queue(json({ room: playing, attackDodgeUxTrace: { id: "trace-component" } }));
  assert.ok(await h.gateway.refresh({ forceFresh: true }));
  assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], [null, null]);
  assert.equal(h.requests.at(-1).url.searchParams.get("uxTraceId"), "trace-component");
  h.setTrace(null);
  h.queue(v1Response({ value: playing }));
  assert.ok(await h.gateway.refresh({ forceFresh: true }));
  assert.equal(h.gateway.view.instance, v1Instance);
  assert.ok(h.store.getClockSnapshot());

  const oldGet = deferred();
  const post = deferred();
  const fresh = deferred();
  h.queue(() => oldGet.promise, () => post.promise, () => fresh.promise);
  const stale = h.gateway.refresh();
  const command = h.gateway.command({ action: "end_turn", name: "Player One", code: "ABCDE", room: playing });
  oldGet.resolve(json(playing));
  assert.equal(await stale, false);
  const afterPost = { ...playing, actionRevision: "after-post" };
  post.resolve(json({ room: afterPost }));
  await nextTurn();
  assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
  fresh.resolve(v1Response({ value: afterPost }));
  assert.equal(await command, true);
  assert.equal(h.store.getSnapshot().actionRevision, "after-post");
});

test("B01 accepted 200 and 304 share the Room reference while only the clock notifies", async () => {
  const h = v1Harness();
  const accepted = await establishV1(h);
  const history = h.store.getHistorySnapshot();
  const roomCalls = h.roomCalls.length;
  const roomNotifications = h.roomNotifications.length;
  const clock = h.store.getClockSnapshot();
  const saved = h.storage.getItem("three-realms-session");
  let jsonCalls = 0;
  h.queue(
    () => { throw new TypeError("disconnected"); },
    v1Response({ status: 304, headers: { "X-WTK-Server-Now": String(wireNow + 500) }, onJson: () => { jsonCalls++; } }),
  );
  assert.equal(await h.gateway.refresh(), false);
  assert.equal(h.gateway.stale, true);
  assert.strictEqual(await h.gateway.refresh(), accepted);
  assert.equal(h.gateway.stale, false);
  assert.deepEqual(h.connection.slice(-2), [true, false]);
  assert.equal(h.requests.at(-1).tag, wireTag);
  assert.equal(jsonCalls, 0);
  assert.equal(h.roomCalls.length, roomCalls);
  assert.equal(h.roomNotifications.length, roomNotifications);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  assert.strictEqual(h.store.getHistorySnapshot(), history);
  assert.equal(accepted.serverNow, wireNow);
  assert.equal(h.store.getClockSnapshot().serverEpochMs, wireNow + 500);
  assert.deepEqual(h.clockNotifications, [clock, h.store.getClockSnapshot()]);
  assert.equal(h.storage.getItem("three-realms-session"), saved);
});

test("B02 invalid responses trigger exactly one unconditional request in the coalesced flight", async (t) => {
  const instance = "c".repeat(64);
  const bad = [
    ["missing tag", () => v1Response({ status: 304, headers: { ETag: null } })],
    ["mismatched tag", () => v1Response({ status: 304, headers: { ETag: `W/"wtk1-${"d".repeat(64)}"` } })],
    ["invalid server time", () => v1Response({ headers: { "X-WTK-Server-Now": "9007199254740992" } })],
    ["invalid instance format", () => v1Response({ headers: { "X-WTK-Room-Instance": "not-a-digest" } })],
    ["malformed JSON", () => new Response("bad json", { headers: validReadHeaders() })],
    ["wrong viewer", () => v1Response({ value: room("ABCDE", "player-2") })],
    ["wrong room", () => v1Response({ value: room("VWXYZ") })],
    ["invalid room body", () => v1Response({ value: { code: "ABCDE", meId: "player-1" } })],
  ];
  for (const [name, response] of bad) await t.test(name, async () => {
    const h = v1Harness();
    await establishV1(h);
    const recovery = deferred();
    h.queue(response, () => recovery.promise);
    const before = h.roomCalls.length;
    const first = h.gateway.refresh();
    await nextTurn();
    assert.equal(h.requests.length, 4);
    const joined = h.gateway.refresh();
    assert.deepEqual(h.requests.slice(-2).map(({ mode, tag }) => [mode, tag]), [["v1", wireTag], ["v1", null]]);
    assert.strictEqual(h.requests[2].signal, h.requests[3].signal);
    recovery.resolve(v1Response({ value: room("ABCDE", "player-1", { actionRevision: "recovered" }) }));
    const result = await first;
    assert.strictEqual(await joined, result);
    assert.equal(result.actionRevision, "recovered");
    assert.equal(h.roomCalls.length, before + 1);
  });

  const h = v1Harness();
  const accepted = await establishV1(h);
  h.queue(
    v1Response({ status: 304, headers: { ETag: null } }),
    v1Response({ value: room("ABCDE", "player-2"), headers: { "X-WTK-Room-Instance": instance } }),
  );
  assert.equal(await h.gateway.refresh(), false);
  assert.deepEqual(h.requests.slice(-2).map(({ tag }) => tag), [wireTag, null]);
  assert.equal(h.requests.length, 4);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  assert.equal(h.gateway.view.active, true);
  assert.equal(h.connection.at(-1), true);
});

test("B02 legacy first compatibility, no established downgrade, and trace never negotiates", async () => {
  const h = v1Harness();
  await bindV1Harness(h);
  h.queue(json(room("ABCDE", "player-1", { serverNow: 2 })), v1Response());
  assert.equal((await h.gateway.refresh()).serverNow, 2);
  assert.equal(h.store.getClockSnapshot(), null);
  const accepted = await h.gateway.refresh();
  assert.equal(h.requests.at(-1).tag, null);
  h.queue(json(room()), json(room()));
  assert.equal(await h.gateway.refresh(), false);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  assert.deepEqual(h.requests.slice(-2).map(({ tag }) => tag), [wireTag, null]);
  h.setTrace("trace-component");
  h.queue(json(room()));
  assert.equal(await h.gateway.refresh(), false);
  assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], [null, null]);
  assert.equal(h.requests.at(-1).url.searchParams.get("uxTraceId"), "trace-component");
  assert.equal(h.store.getClockSnapshot(), null);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  h.setTrace(null);
  h.queue(v1Response());
  assert.ok(await h.gateway.refresh());
  assert.equal(h.requests.at(-1).tag, null);
});

test("B03 forceFresh supersedes in-flight JSON and ignores the old 304", async () => {
  const h = v1Harness();
  const initial = await establishV1(h);
  const delayed = deferred();
  const jsonStarted = deferred();
  h.queue(v1Response({ onJson: () => { jsonStarted.resolve(); return delayed.promise; } }));
  const stale = h.gateway.refresh();
  await jsonStarted.promise;
  h.queue(v1Response({ headers: { "X-WTK-Server-Now": String(wireNow + 1) } }));
  const current = await h.gateway.refresh({ forceFresh: true });
  assert.notStrictEqual(current, initial);
  assert.equal(h.requests[2].signal.aborted, true);
  assert.equal(h.requests[3].tag, null);
  delayed.resolve(room("ABCDE", "player-1", { actionRevision: "late" }));
  assert.equal(await stale, false);
  assert.strictEqual(h.store.getSnapshot(), current);
  assert.equal(h.store.getClockSnapshot().serverEpochMs, wireNow + 1);

  const late304 = deferred();
  h.queue(() => late304.promise);
  const pending = h.gateway.refresh();
  h.gateway.retire();
  late304.resolve(v1Response({ status: 304 }));
  assert.equal(await pending, false);
  assert.equal(h.requests.length, 5);
  assert.equal(h.store.getSnapshot(), null);
  assert.equal(h.store.getClockSnapshot(), null);
});

test("B03 POST invalidates the validator, quarantines old reads, and drains to one full GET", async () => {
  const h = v1Harness();
  const initial = await establishV1(h);
  const oldGet = deferred();
  const post = deferred();
  const fresh = deferred();
  h.queue(() => oldGet.promise, () => post.promise, () => fresh.promise);
  const stale = h.gateway.refresh();
  const command = h.gateway.command({ action: "end_turn", name: "Player One", code: "ABCDE", room: initial });
  const recovery = h.gateway.refresh();
  assert.deepEqual(h.requests.map(({ method, tag }) => [method, tag]).slice(-2), [["GET", wireTag], ["POST", null]]);
  assert.equal(h.store.getClockSnapshot(), null);
  oldGet.resolve(v1Response({ status: 304 }));
  assert.equal(await stale, false);
  assert.equal(h.requests.length, 4);
  post.resolve(json({ room: room("ABCDE", "player-1", { actionRevision: "post", serverNow: 2 }) }));
  await nextTurn();
  assert.equal(h.requests.length, 5);
  assert.equal(h.requests.at(-1).tag, null);
  assert.equal(h.store.getSnapshot().actionRevision, "post");
  assert.equal(h.store.getClockSnapshot(), null);
  fresh.resolve(v1Response({ value: room("ABCDE", "player-1", { actionRevision: "post-drain" }) }));
  assert.equal(await command, true);
  assert.strictEqual(await recovery, h.store.getSnapshot());
  assert.equal(h.store.getSnapshot().actionRevision, "post-drain");
  assert.equal(h.store.getClockSnapshot().serverEpochMs, wireNow);
});

test("B03 a viewer switch discards the old validator and an in-flight POST body", async () => {
  const h = v1Harness();
  const initial = await establishV1(h);
  const post = deferred();
  h.queue(() => post.promise, v1Response({ value: room("ABCDE", "player-2") }));
  const command = h.gateway.command({ action: "end_turn", name: "Player One", code: "ABCDE", room: initial });
  const switched = h.gateway.refresh({ viewerId: "player-2", forceFresh: true });
  assert.equal(h.store.getSnapshot(), null);
  assert.equal(h.store.getClockSnapshot(), null);
  post.resolve(json({ token: "old-returned-token", room: room() }));
  assert.equal(await command, false);
  assert.strictEqual(await switched, h.store.getSnapshot());
  assert.equal(h.store.getSnapshot().meId, "player-2");
  assert.equal(h.store.getClockSnapshot().viewerId, "player-2");
  assert.equal(h.requests.at(-1).tag, null);
  assert.equal(h.requests.at(-1).url.searchParams.get("token"), "component-token");
});

test("B03 a credential change for the same viewer requires a full read in the new epoch", async () => {
  const h = v1Harness();
  const initial = await establishV1(h);
  const oldEpoch = h.gateway.view.epoch;
  const refresh = deferred();
  h.queue(json({ token: "rotated-component-token", room: room() }), () => refresh.promise);
  const command = h.gateway.command({ action: "end_turn", name: "Player One", code: "ABCDE", room: initial });
  await nextTurn();
  assert.ok(h.gateway.view.epoch > oldEpoch);
  assert.equal(h.requests.at(-1).url.searchParams.get("token"), "rotated-component-token");
  assert.equal(h.requests.at(-1).tag, null);
  assert.equal(h.store.getClockSnapshot(), null);
  refresh.resolve(v1Response());
  assert.equal(await command, true);
  assert.equal(h.store.getClockSnapshot().epoch, h.gateway.view.epoch);
});

test("B04 clock boundaries use monotonic time, bounded freshness, and a new read after resume", async () => {
  const h = v1Harness();
  await bindV1Harness(h);
  assert.equal(estimateRoomClock(h.store.getClockSnapshot(), h.now(), true), null);
  h.queue(() => { h.advance(10_000); return v1Response(); });
  assert.ok(await h.gateway.refresh());
  const first = h.store.getClockSnapshot();
  assert.equal(first.rttMs, 10_000);
  h.setWall(-200_000);
  h.advance(30_000);
  assert.deepEqual(estimateRoomClock(first, h.now(), true), { lower: wireNow + 30_000, upper: wireNow + 40_000 });
  h.advance(0.01);
  assert.equal(estimateRoomClock(first, h.now(), true), null);

  h.queue(
    () => { h.advance(10_001); return v1Response({ status: 304 }); },
    () => { h.advance(10_001); return v1Response(); },
  );
  assert.equal(await h.gateway.refresh(), false);
  assert.deepEqual(h.requests.slice(-2).map(({ tag }) => tag), [wireTag, null]);
  assert.strictEqual(h.store.getClockSnapshot(), first);
  assert.equal(estimateRoomClock(first, h.now(), true), null);

  h.gateway.setReadVisibility(false);
  assert.equal(h.store.getClockSnapshot(), null);
  const whileHidden = deferred();
  h.queue(() => whileHidden.promise, v1Response());
  const hiddenRead = h.gateway.refresh();
  h.gateway.setReadVisibility(true);
  const resumed = h.gateway.refresh({ forceFresh: true, reason: "visibility-resume" });
  whileHidden.resolve(v1Response({ headers: { "X-WTK-Server-Now": String(wireNow - 1) } }));
  assert.equal(await hiddenRead, false);
  assert.ok(await resumed);
  assert.equal(h.requests.at(-1).tag, null);
  assert.equal(h.store.getClockSnapshot().serverEpochMs, wireNow);
});

test("B05 current denial and authoritative grant loss retire, 503 and rejected Store publication cannot commit a clock", async () => {
  for (const [response, reason, conditional] of [
    [new Response(null, { status: 403 }), "invalid-session", true],
    [new Response(null, { status: 404 }), "missing-room", true],
    [json(room("ABCDE", null)), "invalid-session", false],
  ]) {
    const h = v1Harness();
    await establishV1(h);
    h.queue(response);
    assert.equal(await h.gateway.refresh({ forceFresh: !conditional }), false);
    assert.deepEqual(h.retired, [reason]);
    assert.equal(h.gateway.view.active, false);
    assert.equal(h.storage.getItem("three-realms-session"), null);
    assert.equal(h.store.getClockSnapshot(), null);
    assert.equal(h.store.getSnapshot(), null);
  }

  const h = v1Harness();
  const initial = await establishV1(h);
  const first = h.store.getClockSnapshot();
  h.queue(json({ error: "temporary" }, 503), v1Response());
  assert.equal(await h.gateway.refresh(), false);
  assert.strictEqual(h.store.getSnapshot(), initial);
  assert.strictEqual(h.store.getClockSnapshot(), first);
  assert.ok(estimateRoomClock(first, h.now(), true));
  assert.equal(h.retired.length, 0);
  h.acceptRoom(false);
  assert.equal(await h.gateway.refresh(), false);
  assert.strictEqual(h.store.getSnapshot(), initial);
  assert.equal(h.store.getClockSnapshot(), null);
  h.acceptRoom(true);
  h.queue(v1Response());
  assert.ok(await h.gateway.refresh());
  assert.equal(h.requests.at(-1).tag, null);
});

test("B06 Room-less POSTs leave the accepted core and make the next normal GET unconditional", async () => {
  for (const post of [
    (gateway) => gateway.command({ action: "heartbeat", name: "Player One", code: "ABCDE" }),
    (gateway) => gateway.expireInactiveRoom(),
    (gateway) => gateway.downloadServerDiagnostics(),
  ]) {
    const h = v1Harness();
    const initial = await establishV1(h);
    h.queue(json({ success: true }));
    await post(h.gateway);
    assert.equal(h.requests.length, 3);
    assert.equal(h.requests.at(-1).method, "POST");
    assert.equal(h.requests.at(-1).mode, null);
    assert.strictEqual(h.store.getSnapshot(), initial);
    assert.equal(h.store.getClockSnapshot(), null);
    h.queue(v1Response());
    assert.ok(await h.gateway.refresh());
    assert.equal(h.requests.at(-1).tag, null);
  }
});

test("C01 instance transition publishes one current pair and coalesces refresh reentry", async () => {
  const transitions = [];
  const reentered = [];
  const h = v1Harness({ onSessionChange(view, previous, gateway, store) {
    if (view.instance == null) return;
    transitions.push({ view, previous, room: store.getSnapshot(), clock: store.getClockSnapshot() });
    reentered.push(gateway.refresh(), gateway.refresh({ forceFresh: true, reason: "reentered-session-change" }));
  } });
  await bindV1Harness(h);
  const unsubscribe = h.store.subscribePaired(() => {
    const pair = h.store.getPairedSnapshot();
    if (pair.sessionView.instance !== v1Instance) return;
    reentered.push(h.gateway.refresh(), h.gateway.refresh({ forceFresh: true, reason: "reentered-store" }));
  });
  const oldEpoch = h.gateway.view.epoch;
  const oldRoomCount = h.roomCalls.length;
  const oldReads = h.requests.length;
  h.queue(v1Response());
  const room = await h.gateway.refresh();
  assert.equal(transitions.length, 1);
  assert.equal(h.requests.length - oldReads, 1);
  assert.equal(h.roomCalls.length - oldRoomCount, 1);
  unsubscribe();
  assert.equal(reentered.length, 6, "view change, accepted Room and session callback each reenter both ways");
  for (const joined of await Promise.all(reentered)) assert.strictEqual(joined, room);
  assert.deepEqual(transitions[0], {
    view: h.gateway.view,
    previous: { roomCode: "ABCDE", viewerId: "player-1", epoch: oldEpoch, active: true, instance: null },
    room: null,
    clock: null,
  });
  assert.equal(h.gateway.view.epoch, oldEpoch + 1);
  assert.equal(h.gateway.view.instance, v1Instance);
  const pair = h.store.getPairedSnapshot();
  assert.strictEqual(h.store.getPairedSnapshot(), pair);
  assert.strictEqual(pair.room, room);
  assert.deepEqual(pair.sessionView, h.gateway.view);
  assert.equal(h.store.getClockSnapshot().epoch, pair.sessionView.epoch);
  assert.equal(h.store.getClockSnapshot().generation, 0);
  assert.equal(h.store.getClockSnapshot().instance, v1Instance);
  h.queue(v1Response({ status: 304 }));
  assert.strictEqual(await h.gateway.refresh(), room);
  assert.equal(h.requests.length - oldReads, 2, "cleanup removed the completed alias without affecting the next read");
  assert.equal(h.requests.at(-1).tag, wireTag);
});

test("C01 reentrant callers settle false on retirement or rejected Room publication", async () => {
  for (const disposition of ["retired", "rejected"]) {
    const reentered = [];
    let transitionCount = 0;
    let intercept = true;
    const h = v1Harness({ onSessionChange(view, previous, gateway) {
      if (view.instance === null || !intercept) return;
      transitionCount++;
      reentered.push(gateway.refresh(), gateway.refresh({ forceFresh: true }));
      if (disposition === "retired") gateway.retire("left", false);
    } });
    await bindV1Harness(h);
    const unsubscribe = h.store.subscribePaired(() => {
      const pair = h.store.getPairedSnapshot();
      if (pair.sessionView.instance === v1Instance && pair.room === null) {
        reentered.push(h.gateway.refresh(), h.gateway.refresh({ forceFresh: true }));
      }
    });
    if (disposition === "rejected") h.acceptRoom(false);
    h.queue(v1Response());
    const requestsBefore = h.requests.length;
    const roomAttemptsBefore = h.roomCalls.length;
    assert.equal(await h.gateway.refresh(), false);
    unsubscribe();
    assert.equal(reentered.length, 4);
    assert.deepEqual(await Promise.all(reentered), [false, false, false, false]);
    assert.equal(transitionCount, 1);
    assert.equal(h.requests.length - requestsBefore, 1);
    assert.equal(h.roomCalls.length - roomAttemptsBefore, disposition === "retired" ? 0 : 1);
    assert.equal(h.store.getSnapshot(), null);
    assert.equal(h.store.getClockSnapshot(), null);
    assert.equal(h.requests.at(-1).signal.aborted, disposition === "retired");

    intercept = false;
    if (disposition === "retired") {
      h.queue(json(room()));
      assert.ok(await h.gateway.restoreSavedSession());
    }
    h.acceptRoom(true);
    h.queue(v1Response({ value: room("ABCDE", "player-1", { actionRevision: "later" }) }));
    const later = await h.gateway.refresh();
    assert.equal(later.actionRevision, "later");
    assert.equal(h.requests.at(-1).tag, null);
    assert.strictEqual(h.store.getSnapshot(), later);
  }
});

test("C01 stale POST and its drain cannot affect a retired negotiated session", async () => {
  const h = v1Harness();
  await establishV1(h);
  const post = deferred();
  h.queue(() => post.promise);
  const heartbeat = h.gateway.command({ action: "heartbeat", code: "ABCDE", name: "Player One" });
  const drained = h.gateway.refresh({ forceFresh: true });
  h.gateway.retire();
  post.resolve(json({ ok: true }));
  assert.equal(await heartbeat, false);
  assert.equal(await drained, false);
  assert.equal(h.requests.length, 3);
  assert.equal(h.store.getSnapshot(), null);
  assert.equal(h.store.getClockSnapshot(), null);
});

test("C02 a revoked protected viewer cannot fall back to a legacy auto-selected seat", async () => {
  const h = v1Harness();
  await bindV1Harness(h);
  h.queue(v1Response({ value: room("ABCDE", "player-1", { isTestController: true }) }));
  assert.ok(await h.gateway.refresh());
  h.setTrace("trace-controller-scope");
  h.queue(json({ error: "That test viewer is not controlled by this session." }, 403));
  assert.equal(await h.gateway.refresh(), false);
  assert.equal(h.requests.length, 3);
  assert.deepEqual(h.retired, ["invalid-session"]);
  assert.equal(h.store.getSnapshot(), null);
  assert.equal(h.store.getClockSnapshot(), null);
});

test("C01 A to B to A admits only a full authorized response in a new epoch", async () => {
  const h = v1Harness();
  const first = await establishV1(h);
  const firstEpoch = h.gateway.view.epoch;
  const alternate = "c".repeat(64);
  const late = deferred();
  const requestCount = h.requests.length;
  h.queue(() => late.promise, v1Response({ value: room("ABCDE", "player-1", { actionRevision: "alternate" }),
    headers: { "X-WTK-Room-Instance": alternate } }));
  const staleRead = h.gateway.refresh();
  const accepted = await h.gateway.refresh({ forceFresh: true });
  assert.equal(accepted.actionRevision, "alternate");
  assert.notStrictEqual(accepted, first);
  assert.equal(h.gateway.view.instance, alternate);
  assert.equal(h.gateway.view.epoch, firstEpoch + 1);
  late.resolve(v1Response({ status: 304 }));
  assert.equal(await staleRead, false);
  assert.strictEqual(h.store.getSnapshot(), accepted);
  assert.equal(h.requests[requestCount].signal.aborted, true);
  assert.equal(h.requests[requestCount + 1].tag, null);

  h.queue(v1Response({ status: 304 }), v1Response({ value: room("ABCDE", "player-1", { actionRevision: "return" }) }));
  const countBeforeReturn = h.roomCalls.length;
  const returned = await h.gateway.refresh();
  assert.equal(h.requests.length - requestCount, 4);
  assert.deepEqual(h.requests.slice(-2).map(({ tag }) => tag), [wireTag, null]);
  assert.equal(h.roomCalls.length - countBeforeReturn, 1);
  assert.equal(returned.actionRevision, "return");
  assert.equal(h.gateway.view.epoch, firstEpoch + 2);
  assert.equal(h.gateway.view.instance, v1Instance);
  assert.equal(h.store.getClockSnapshot().epoch, firstEpoch + 2);
});

test("C02 rejects an unconfirmed different instance and clears on rejected authorized publication", async () => {
  const h = v1Harness();
  const first = await establishV1(h);
  const alternate = "c".repeat(64);
  const initialEpoch = h.gateway.view.epoch;
  h.queue(v1Response({ status: 304, headers: { "X-WTK-Room-Instance": alternate } }),
    v1Response({ headers: { "X-WTK-Server-Now": "invalid" } }));
  assert.equal(await h.gateway.refresh(), false);
  assert.equal(h.gateway.view.epoch, initialEpoch);
  assert.equal(h.gateway.view.instance, v1Instance);
  assert.strictEqual(h.store.getSnapshot(), first);
  assert.equal(h.store.getClockSnapshot(), null);

  h.acceptRoom(false);
  const next = v1Response({ headers: { "X-WTK-Room-Instance": alternate } });
  h.queue(next);
  assert.equal(await h.gateway.refresh(), false);
  assert.equal(h.gateway.view.epoch, initialEpoch + 1);
  assert.equal(h.gateway.view.instance, alternate);
  assert.equal(h.store.getSnapshot(), null);
  assert.equal(h.store.getClockSnapshot(), null);
  assert.equal(h.gateway.stale, true);
});

test("local coherent reads require the current viewer's proven DrawTwo Negation root", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const document = { body: { dataset: { wtkLocalRoomRead: "v1" } } };
  Object.defineProperty(globalThis, "document", { configurable: true, value: document });
  try {
    const identity = { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: 3 };
    const scene = {
      ...identity, semantics: "PROVEN", stage: "NEGATION", rootFrameId: "frame", activeFrameId: "frame",
      sourceId: "drawer", activeSourceId: "drawer", targetIds: ["drawer"], activeTargetIds: ["drawer"],
    };
    const rootCard = { interactionId: "interaction", frameId: "frame", sourceId: "drawer", targetId: "drawer", cardKind: "DrawTwo" };
    const chain = { semantics: "PROVEN", interactionId: "interaction", frameId: "frame", rootCard, nodes: [] };
    const snapshot = { identity, interaction: scene, reactionChain: chain };
    const current = room("ABCDE", "viewer", {
      currentAction: { kind: "response", actorId: "viewer", negationWindowId: "window" },
      presentationSnapshot: snapshot,
    });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, currentAction: { ...current.currentAction, actorId: "other" } }), undefined);
    assert.equal(localRoomReadCapability({ ...current, presentationSnapshot: { ...snapshot, reactionChain: {
      ...chain, rootCard: { ...rootCard, cardKind: "Dismantle" },
    } } }), undefined);
    assert.equal(localRoomReadCapability({ ...current, presentationSnapshot: { ...snapshot, interaction: {
      ...scene, activeFrameId: "other-frame",
    } } }), undefined);
    document.body.dataset.wtkLocalRoomRead = undefined;
    assert.equal(localRoomReadCapability(current), undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local DrawTwo successor uses a fresh read until the action revision changes", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const identity = { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: 3 };
    const interaction = { ...identity, semantics: "PROVEN", stage: "NEGATION", rootFrameId: "frame", activeFrameId: "frame",
      sourceId: "player-1", activeSourceId: "player-1", targetIds: ["player-1"], activeTargetIds: ["player-1"] };
    const rootCard = { interactionId: "interaction", frameId: "frame", sourceId: "player-1", targetId: "player-1", cardKind: "DrawTwo" };
    const window = room("ABCDE", "player-1", { actionRevision: "window", isTestController: true,
      currentAction: { version: 3, kind: "response", actorId: "player-1", negationWindowId: "window", legalActions: ["decline_response"] },
      presentationSnapshot: { identity, interaction, reactionChain: { ...identity, semantics: "PROVEN", frameId: "frame", rootCard } } });
    const h = v1Harness({
      readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      retainLocalCoherentResult: (candidate) => isLocalDrawTwoSuccessor(h.store.getSnapshot(), candidate),
      canRefreshLocalDrawTwoFromPost: (current, candidate, view) => view.active && Boolean(view.instance)
        && view.viewerId === current.meId && view.roomCode === current.code && isLocalDrawTwoPostHint(current, candidate),
    });
    const successor = room("ABCDE", "player-1", { actionRevision: "successor", currentAction: { version: 3, kind: "turn", actorId: "player-1" } });
    const postHint = { ...successor, meId: "player-2", isTestController: true };
    assert.equal(isLocalDrawTwoPostHint(window, postHint), true);
    assert.equal(isLocalDrawTwoPostHint(window, { ...postHint, code: "OTHER" }), false);
    assert.equal(isLocalDrawTwoSuccessor(window, { ...successor, meId: "player-2" }), false);
    assert.equal(isLocalDrawTwoSuccessor(window, { ...successor, code: "OTHER" }), false);
    h.queue(json(window));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: window }));
    await h.gateway.refresh();
    const before = h.roomCalls.length;
    h.queue(json({ room: postHint }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "window", "the POST hint was not published");
      assert.equal(h.store.getClockSnapshot(), null, "the write invalidated the old clock");
      return v1Response({ value: successor });
    });
    assert.equal(await h.gateway.command({ action: "decline_response", name: "Player One", code: "ABCDE", room: window }), true);
    assert.equal(h.roomCalls.length, before + 1, "the POST room waits for its authoritative fresh read");
    assert.equal(h.roomCalls.at(-1).source, "poll");
    assert.equal(h.store.getSnapshot().actionRevision, "successor");
    assert.ok(h.store.getClockSnapshot());
    assert.equal(h.gateway.hasLocalCoherentResult, true);
    h.queue(v1Response({ value: successor }));
    await h.gateway.refresh();
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).tag, null);
    const next = room("ABCDE", "player-1", { actionRevision: "next" });
    h.queue(v1Response({ value: next }), json(next));
    await h.gateway.refresh();
    assert.equal(h.store.getSnapshot().actionRevision, "next");
    assert.equal(h.store.getClockSnapshot(), null);
    assert.equal(h.gateway.hasLocalCoherentResult, false);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local DrawTwo legacy probe keeps the authorized legacy session usable", async () => {
  const h = v1Harness({
    readCapability: () => "local-coherent",
    allowLegacyDrawTwoRead: () => true,
  });
  const current = room("ABCDE", "player-1");
  h.queue(json(current));
  await h.gateway.restoreSavedSession();
  h.queue(json(current));
  assert.ok(await h.gateway.refresh());
  assert.equal(h.requests.at(-1).mode, "v1");
  assert.equal(h.gateway.view.instance, null);
  assert.equal(h.store.getClockSnapshot(), null);
  h.queue(json(current));
  assert.ok(await h.gateway.refresh());
  assert.equal(h.requests.at(-1).mode, null);
});

test("canonical dying expiry requires the fresh scoped owner and preserves legacy timer behavior", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const window = { semantics: "PROVEN", mode: "DYING_PEACH", windowId: "window",
      requesterId: "player-2", targetId: "player-2", openedAt: wireNow - 8000, deadline: wireNow, stage: "COLLECTING" };
    const current = room("ABCDE", "player-1", {
      phase: "dying", players: [{ id: "player-1", name: "One" }, { id: "player-2", name: "Two" }],
      pending: { kind: "dying" }, pendingDying: { kind: "dying", targetId: "player-2", deadline: wireNow },
      currentAction: { version: 3, kind: "dying", actorId: "player-1", deadline: wireNow,
        sharedWindow: { windowId: "window", locked: false, choice: null }, legalActions: ["respond", "skip_rescue"] },
      presentationSnapshot: { sharedResponseWindow: window },
    });
    const marked = { ...current, presentationSnapshot: {
      sharedResponseWindow: { ...window, expiryOwner: "canonical_server_v1" },
    } };
    assert.equal(localRoomReadCapability(current), "local-coherent", "an unmarked window can negotiate its first scoped read");
    assert.equal(isLocalDyingWindowRead({ ...current, currentAction: { ...current.currentAction, deadline: wireNow + 1 } }), false);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      allowLegacyDyingRead: isLocalDyingWindowRead,
      canRefreshLocalDyingFromPost: (current, candidate, view, action) => view.active && Boolean(view.instance)
        && view.roomCode === current.code && view.viewerId === current.meId && isLocalDyingPostHint(current, candidate, action) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: marked }));
    await h.gateway.refresh({ forceFresh: true });
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.ok(h.gateway.view.instance);
    let fresh = null;
    let advances = 0;
    const owns = () => {
      const paired = h.store.getPairedSnapshot();
      const sample = h.store.getClockSnapshot();
      const reading = estimateRoomClock(sample, h.now(), true);
      return ownsCanonicalDyingExpiry({ expected: window, freshRoom: fresh, clockRoom: paired.room,
        session: paired.sessionView, clock: reading && sample ? { ...reading, generation: sample.generation } : null });
    };
    const attempt = () => runSharedResponseExpiryAttempt({
      expected: window, readCurrentWindow: async () => {
        const result = await h.gateway.refresh({ forceFresh: true, reason: "shared-response-expiry" });
        if (!result) return false;
        fresh = result;
        return result.presentationSnapshot.sharedResponseWindow;
      },
      serverOwnsExpiry: owns, advanceTimers: async () => { advances++; }, isCurrent: () => true,
      now: () => wireNow, scheduleDeadline: () => {}, retry: () => {},
    });
    h.queue(v1Response({ value: marked }));
    assert.equal(await attempt(), "retry");
    assert.equal(advances, 0);
    const paired = h.store.getPairedSnapshot();
    const clock = { lower: wireNow, generation: 0 };
    const proof = { expected: window, freshRoom: paired.room, clockRoom: paired.room, session: paired.sessionView, clock };
    assert.equal(ownsCanonicalDyingExpiry(proof), true);
    assert.equal(ownsCanonicalDyingExpiry({ ...proof, clock: null }), false);
    assert.equal(ownsCanonicalDyingExpiry({ ...proof, clockRoom: { ...paired.room } }), false);
    assert.equal(ownsCanonicalDyingExpiry({ ...proof, session: { ...paired.sessionView, viewerId: "player-2" } }), false);
    assert.equal(ownsCanonicalDyingExpiry({ ...proof, expected: { ...window, windowId: "other" } }), false);
    assert.equal(ownsCanonicalDyingExpiry({ ...proof, expected: { ...window, deadline: wireNow + 1 } }), false);
    assert.equal(isLocalDyingPostHint(paired.room, current, "respond"), true);
    assert.equal(isLocalDyingPostHint(paired.room, current, "skip_rescue"), true);
    assert.equal(isLocalDyingPostHint(current, current, "skip_rescue"), false, "unmarked POSTs keep the original path");
    const locked = { ...current, currentAction: { ...current.currentAction, actorId: null, legalActions: [],
      sharedWindow: { windowId: "window", locked: true, choice: "pass" } } };
    h.queue(json({ room: locked }), () => {
      assert.strictEqual(h.store.getSnapshot(), paired.room, "the private POST hint was not published");
      assert.equal(h.store.getClockSnapshot(), null, "the POST invalidated the previous clock");
      return v1Response({ value: locked });
    });
    assert.equal(await h.gateway.command({ action: "skip_rescue", name: "One", code: "ABCDE", room: paired.room }), true);
    assert.equal(h.store.getSnapshot().currentAction.sharedWindow.locked, true);
    assert.ok(h.store.getClockSnapshot());
    assert.equal(h.gateway.view.instance, paired.sessionView.instance);
    h.queue(v1Response({ value: marked }));
    await h.gateway.refresh({ forceFresh: true });
    h.queue(v1Response({ value: current }), v1Response({ value: current }));
    assert.equal(await attempt(), "retry");
    assert.equal(advances, 1, "unmarked windows keep the original timer path");

    const legacy = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? legacy.store.getSnapshot()),
      allowLegacyDyingRead: isLocalDyingWindowRead });
    legacy.queue(json(current));
    await legacy.gateway.restoreSavedSession();
    legacy.queue(json(current));
    assert.ok(await legacy.gateway.refresh({ forceFresh: true }));
    assert.equal(legacy.gateway.view.instance, null);
    legacy.queue(json(current));
    assert.ok(await legacy.gateway.refresh());
    assert.equal(legacy.requests.at(-1).mode, null, "legacy servers retain an unnegotiated session");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Jijiang physical Dodge waits for the same scoped successor read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const root = { semantics: "PROVEN", action: "ATTACK", interactionId: "interaction", checkpointId: "checkpoint",
      rootFrameId: "frame", rootEventId: "attack", sourceId: "lord", physicalActorId: "helper", targetId: "target" };
    const current = room("ABCDE", "target", { actionRevision: "attack-revision",
      currentAction: { version: 3, kind: "response", actorId: "target", requirement: "dodge", legalActions: ["respond"],
        options: [{ providerId: "card", satisfies: "dodge", activation: "implicit", label: "Dodge",
          selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge"] } }] },
      presentationSnapshot: { identity: { interactionId: "interaction", checkpointId: "checkpoint" }, rootAction: root,
        sharedResponseContributions: [{ semantics: "PROVEN", mode: "INFLUENCING_ATTACK", eventId: "attack", windowId: "window",
          actorId: "helper", requesterId: "lord", targetId: "target", effectiveKind: "Attack", cardIds: ["attack-card"] }] } });
    const proof = { semantics: "PROVEN", counterRelation: "BLOCKS_TARGET_EFFECT", interactionId: "interaction", rootFrameId: "frame",
      rootEventId: "attack", rootSourceId: "lord", targetId: "target", responseActorId: "target", rootCardKind: "Attack",
      responseCardKind: "Dodge", responseEventId: "dodge-event", rootResolutionId: "resolution", responseResolutionId: "resolution" };
    const successor = room("ABCDE", "target", { actionRevision: "after-dodge", currentAction: { version: 3, kind: "turn", actorId: "lord", legalActions: [] },
      presentationSnapshot: { attackDodgeResponses: [proof] } });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(isLocalJijiangDodgeSuccessor(current, successor), true);
    assert.equal(isLocalJijiangDodgeSuccessor(current, { ...successor, meId: "other" }), false);
    assert.equal(isLocalJijiangDodgeSuccessor(current, { ...successor, presentationSnapshot: {
      attackDodgeResponses: [{ ...proof, rootEventId: "other" }],
    } }), false);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      retainLocalCoherentResult: (candidate, view) => Boolean(view.instance && view.viewerId === h.store.getSnapshot()?.meId
        && view.roomCode === h.store.getSnapshot()?.code) && isLocalJijiangDodgeSuccessor(h.store.getSnapshot(), candidate) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: current }));
    await h.gateway.refresh();
    const before = h.roomCalls.length;
    h.queue(json({ room: successor }), v1Response({ value: successor }));
    assert.equal(await h.gateway.command({ action: "respond", name: "Player One", code: "ABCDE", room: current }), true);
    assert.equal(h.roomCalls.length, before + 1);
    assert.equal(h.roomCalls.at(-1).source, "poll");
    assert.equal(h.store.getSnapshot().actionRevision, "after-dodge");
    assert.ok(h.store.getClockSnapshot());
    assert.equal(h.gateway.hasLocalCoherentResult, true);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }

});

test("local Jijiang declined Dodge reads the proven damage successor in the target scope", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 1 };
    const root = { semantics: "PROVEN", action: "ATTACK", interactionId: "interaction", checkpointId: "checkpoint",
      rootFrameId: "frame", rootEventId: "attack", sourceId: "lord", physicalActorId: "helper", targetId: "target" };
    const current = room("ABCDE", "target", { isTestController: true, actionRevision: "attack-revision",
      currentAction: { version: 3, kind: "response", actorId: "target", requirement: "dodge", legalActions: ["decline_response"] },
      presentationSnapshot: { identity, rootAction: root,
        sharedResponseContributions: [{ semantics: "PROVEN", mode: "INFLUENCING_ATTACK", eventId: "attack", windowId: "window",
          actorId: "helper", requesterId: "lord", targetId: "target", effectiveKind: "Attack", cardIds: ["attack-card"] }] } });
    const fact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "attack", frameId: "frame",
      identity, category: "DAMAGE_APPLIED", actorId: "lord", affectedPlayerIds: ["target"],
      committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "attack", identity,
        source: { kind: "damage", label: "Attack", cardKind: "Attack" },
        changes: [{ kind: "DAMAGE_APPLIED", playerId: "target", amount: 1 }] } };
    const successor = room("ABCDE", "target", { isTestController: true, actionRevision: "after-damage",
      currentAction: { version: 3, kind: "turn", actorId: "lord", legalActions: [] },
      presentationSnapshot: { retainedPublicEvent: fact } });
    const foreign = { ...successor, meId: "lord", myHand: [{ id: "foreign-private" }] };
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(isLocalJijiangDamagePostHint(current, foreign), true);
    assert.equal(isLocalJijiangDamageSuccessor(current, foreign), false);
    assert.equal(isLocalJijiangDamageSuccessor(current, successor), true);
    assert.equal(isLocalJijiangDamageSuccessor(current, { ...successor, presentationSnapshot: {
      retainedPublicEvent: { ...fact, rootEventId: "other" },
    } }), false);
    assert.equal(isLocalJijiangDamageSuccessor(current, { ...successor, presentationSnapshot: {
      retainedPublicEvent: { ...fact, committedOutcome: undefined },
    } }), false);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalJijiangDamageFromPost: (previousRoom, candidate) => isLocalJijiangDamagePostHint(previousRoom, candidate),
      retainLocalCoherentResult: (candidate) => isLocalJijiangDamageSuccessor(h.store.getSnapshot(), candidate) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: current }));
    await h.gateway.refresh();
    const before = h.roomCalls.length;
    h.queue(json({ room: foreign }), v1Response({ value: successor }));
    assert.equal(await h.gateway.command({ action: "decline_response", name: "Player One", code: "ABCDE", room: current }), true);
    assert.equal(h.roomCalls.length, before + 1);
    assert.equal(h.roomCalls.at(-1).source, "poll");
    assert.equal(h.store.getSnapshot().meId, "target");
    assert.equal(h.store.getSnapshot().actionRevision, "after-damage");
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "target");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Lightning judgement reads the proven damage and resumed draw in the current scope", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const causal = { interactionId: "interaction", frameId: "frame" };
    const sourceCard = { id: "lightning", kind: "Lightning", suit: "♠", rank: "A" };
    const original = { semantics: "PROVEN", visibility: "PUBLIC", judgementId: "judgement", eventId: "judgement",
      phase: "ORIGINAL", status: "PROVISIONAL", targetId: "judger", judgingPlayerId: "judger",
      purpose: "lightning", continuationKind: "delayed", sourceCard, resolutionId: "resolution", causal,
      effectiveCard: { id: "original", kind: "Dodge", suit: "♥", rank: "2" } };
    const replacementCard = { id: "replacement", kind: "Attack", suit: "♠", rank: "7" };
    const final = { ...original, eventId: "replacement-event", phase: "REPLACEMENT", status: "FINAL",
      judgementStatus: "satisfied", effectiveCard: replacementCard, replacement: { eventId: "replacement-event",
        actorId: "sima", materialOwnerId: "sima", physicalCardId: "replacement", fromZone: "HAND",
        toZone: "JUDGEMENT", effectId: "sima_yi_guicai" } };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const outcome = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "replacement-event",
      frameId: "frame", identity, source: { kind: "damage", label: "Lightning" },
      changes: [{ kind: "DAMAGE_APPLIED", playerId: "judger", amount: 3 }] };
    const damage = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "replacement-event",
      resolutionId: "resolution", frameId: "frame", identity, category: "DAMAGE_APPLIED",
      affectedPlayerIds: ["judger"], committedOutcome: outcome };
    const players = [{ id: "sima", name: "Sima", hero: "simayi" }, { id: "judger", name: "Judger", hero: "cao-cao" }];
    const current = room("ABCDE", "sima", { players, isTestController: true, actionRevision: "choice",
      currentAction: { version: 3, kind: "trigger", actorId: "sima", triggerEvent: "judgement_revealed",
        legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "sima_yi_guicai", label: "Necromancy", selection: null }],
        presentation: { resolutionId: "resolution", readyAfterEventId: "judgement" } },
      presentationSnapshot: { publicJudgementPresentations: [original] } });
    const successor = room("ABCDE", "sima", { players, isTestController: true, phase: "draw", actionRevision: "resumed",
      currentAction: { version: 3, kind: "turn", actorId: "judger", legalActions: [] },
      presentationSnapshot: { publicJudgementPresentations: [original, final], retainedPublicEventFacts: [damage] } });
    const foreign = { ...successor, meId: "host", myHand: [{ id: "foreign-private" }] };
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, players: players.map((player) =>
      player.id === "judger" ? { ...player, hero: "guo-jia" } : player) }), undefined);
    assert.equal(isLocalLightningPostHint(current, foreign), true);
    assert.equal(isLocalLightningSuccessor(current, foreign), false);
    assert.equal(isLocalLightningSuccessor(current, successor), true);
    assert.equal(isLocalLightningSuccessor(current, { ...successor, presentationSnapshot: {
      publicJudgementPresentations: [original, { ...final, judgementId: "other" }], retainedPublicEventFacts: [damage],
    } }), false);
    assert.equal(isLocalLightningSuccessor(current, { ...successor, presentationSnapshot: {
      publicJudgementPresentations: [original, final], retainedPublicEventFacts: [{ ...damage, committedOutcome: undefined }],
    } }), false);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalLightningFromPost: (previousRoom, candidate) => isLocalLightningPostHint(previousRoom, candidate),
      retainLocalCoherentResult: (candidate) => isLocalLightningSuccessor(h.store.getSnapshot(), candidate) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: current }));
    await h.gateway.refresh();
    const before = h.roomCalls.length;
    h.queue(json({ room: foreign }), v1Response({ value: successor }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Player One", code: "ABCDE", room: current,
      extra: { providerId: "sima_yi_guicai", cardId: "replacement" } }), true);
    assert.equal(h.roomCalls.length, before + 1);
    assert.equal(h.roomCalls.at(-1).source, "poll");
    assert.equal(h.store.getSnapshot().meId, "sima");
    assert.equal(h.store.getSnapshot().actionRevision, "resumed");
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "sima");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Eight Trigrams uses the proven judgement and a clocked viewer read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const players = [{ id: "source", name: "Source", isBot: false }, { id: "target", name: "Target", isBot: false }];
    const identity = { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: 1 };
    const root = { semantics: "PROVEN", action: "ATTACK", cardKind: "Attack", physicalCardKind: "Attack",
      interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame", checkpointId: "checkpoint",
      presentationRevision: 1, rootEventId: "attack", sourceId: "source", targetId: "target" };
    const rootEvent = { type: "card", id: "attack", resolutionId: "resolution", publicSequence: 1,
      player: "Source", target: "Target", action: "play", presentation: true,
      card: { id: "attack-card", kind: "Attack", suit: "♠", rank: "7" } };
    const current = room("ABCDE", "target", { players, actionRevision: "attack-revision", timeline: [rootEvent],
      currentAction: { version: 3, kind: "response", actorId: "target", requirement: "dodge",
        legalActions: ["respond", "decline_response"], options: [{ providerId: "eight_trigrams_dodge", label: "Eight Trigrams", activation: "explicit", satisfies: "dodge", selection: null }] },
      presentationSnapshot: { identity, rootAction: root, publicCardEffects: [] } });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, meId: "source" }), undefined);
    const judged = (suit, status) => {
      const card = { id: "judgement-card", kind: "Peach", suit, rank: "4" };
      const event = { type: "card", id: "judgement", resolutionId: "resolution", publicSequence: 2,
        player: "Target", target: "Target", action: "reveal", judgement: true, presentation: true, card,
        publicJudgementPresentation: { semantics: "PROVEN", visibility: "PUBLIC", judgementId: "judgement",
          targetId: "target", judgingPlayerId: "target", purpose: "eight_trigrams", continuationKind: "response",
          originatingAction: { eventId: "attack", resolutionId: "resolution" }, causal: { interactionId: "interaction", frameId: "frame" },
          stage: "FINAL", originalStatus: status, finalStatus: status } };
      const facts = projectPublicJudgementPresentations([rootEvent, event], [], players);
      assert.equal(facts.length, 1);
      const effect = { semantics: "PROVEN", eventId: "judgement", effectId: "eight_trigrams_dodge", effectClass: "JUDGEMENT",
        activationOwnerId: "target", targetId: "target", rootEventId: "attack", rootResolutionId: "resolution",
        materials: [{ cardId: card.id, ownerId: null, fromZone: "DECK", toZone: "JUDGEMENT" }], cards: [card],
        ...(status === "satisfied" ? { resultingCardKind: "Dodge", outcome: "JUDGEMENT_SUCCEEDED_AS_DODGE" } : { outcome: "JUDGEMENT_FAILED" }) };
      const nextIdentity = { ...identity, checkpointId: "next", presentationRevision: 2 };
      return room("ABCDE", "target", { players, actionRevision: status, timeline: [rootEvent, event],
        currentAction: status === "satisfied" ? { version: 3, kind: "turn", actorId: "source", legalActions: [] }
          : { version: 3, kind: "response", actorId: "target", requirement: "dodge", legalActions: ["respond", "decline_response"],
            options: [{ providerId: "card", label: "Dodge", activation: "implicit", satisfies: "dodge", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["dodge"] } }] },
        presentationSnapshot: { identity: nextIdentity, rootAction: status === "satisfied" ? null : { ...root, ...nextIdentity },
          publicJudgementPresentations: facts, publicCardEffects: [effect] } });
    };
    const red = judged("♥", "satisfied");
    const black = judged("♣", "unsatisfied");
    assert.equal(isLocalEightTrigramsSuccessor(current, red), true);
    assert.equal(isLocalEightTrigramsSuccessor(current, black), true);
    assert.equal(isLocalEightTrigramsSuccessor(current, { ...red, presentationSnapshot: { ...red.presentationSnapshot,
      publicCardEffects: [{ ...red.presentationSnapshot.publicCardEffects[0], rootEventId: "other" }] } }), false);
    assert.equal(localRoomReadCapability(black), "local-coherent");
    const hit = { ...red, actionRevision: "hit", presentationSnapshot: { attackHitSettlements: [{ semantics: "PROVEN",
      eventId: "hit-event", rootEventId: "attack", rootResolutionId: "resolution", sourceId: "source", targetId: "target",
      outcome: "ATTACK_DAMAGE_APPLIED" }] } };
    assert.equal(isLocalEightTrigramsResponseSuccessor(black, hit), true);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      retainLocalCoherentResult: (candidate) => isLocalEightTrigramsSuccessor(h.store.getSnapshot(), candidate)
        || isLocalEightTrigramsResponseSuccessor(h.store.getSnapshot(), candidate),
      canRefreshLocalEightTrigramsFromPost: (prior, candidate, view, action, provider) => Boolean(view.instance)
        && (action === "respond" && provider === "eight_trigrams_dodge" ? isLocalEightTrigramsPostHint(prior, candidate)
          : (action === "decline_response" || action === "respond" && provider === "card") && isLocalEightTrigramsResponsePostHint(prior, candidate)),
    });
    h.queue(json(current));
    assert.ok(await h.gateway.restoreSavedSession(), "legacy restore succeeds");
    h.queue(v1Response({ value: current }));
    assert.ok(await h.gateway.refresh(), "protected initial read succeeds");
    assert.equal(h.gateway.view.instance, v1Instance, "the selected read binds the instance");
    assert.equal(localRoomReadCapability(h.store.getSnapshot()), "local-coherent", "normalized room retains the selected capability");
    const before = h.roomCalls.length;
    h.queue(json({ room: black }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "attack-revision", "the POST did not publish an unclocked result");
      assert.equal(h.store.getClockSnapshot(), null);
      return v1Response({ value: black });
    });
    assert.equal(await h.gateway.command({ action: "respond", name: "Target", code: "ABCDE", room: current,
      extra: { providerId: "eight_trigrams_dodge" } }), true);
    assert.equal(h.roomCalls.length, before + 1);
    assert.equal(h.roomCalls.at(-1).source, "poll");
    assert.ok(h.store.getClockSnapshot());
    h.queue(json({ room: hit }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "unsatisfied");
      return v1Response({ value: hit });
    });
    assert.equal(await h.gateway.command({ action: "decline_response", name: "Target", code: "ABCDE", room: black }), true);
    assert.equal(h.store.getSnapshot().actionRevision, "hit");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Kirin choice waits for the scoped physical discard and original Attack result", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const bow = { id: "bow", kind: "KirinBow", suit: "♥", rank: "5" };
    const mount = { id: "mount", kind: "Shadowrunner", suit: "♠", rank: "A" };
    const players = [{ id: "source", name: "Source", alive: true, hp: 4, isTestPlayer: true, equipmentCards: [bow] },
      { id: "target", name: "Target", alive: true, hp: 3, isTestPlayer: true, equipmentCards: [mount] }];
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 1 };
    const scene = { semantics: "PROVEN", stage: "DAMAGE", effect: "card", interactionId: "interaction",
      rootFrameId: "frame", activeFrameId: "frame", parentFrameId: null, checkpointId: "checkpoint",
      presentationRevision: 1, sourceId: "source", activeSourceId: "source", decisionActorId: "source",
      targetIds: ["target"], activeTargetIds: ["target"], continuity: { relation: "ROOT_FRAME" },
      participantRoles: { sourceId: "source", originalTargetIds: ["target"], activeTargetIds: ["target"] } };
    const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, phase: "response", players,
      actionRevision: "choice", currentAction: { version: 3, kind: "trigger", actorId: "source", triggerEvent: "damage_about_to_apply",
        legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "kirin_bow_damage_about_to_apply", label: "Kirin Bow",
          selection: { type: "target_cards", targetId: "target", min: 1, max: 1, eligibleKeys: ["mount"] } }] },
      presentationSnapshot: { identity, interaction: scene } });
    const pending = { ...current, phase: "resolving", actionRevision: "pending", currentAction: { version: 3, kind: "none", actorId: null } };
    const fact = (eventId, category, order, source, changes) => ({ semantics: "PROVEN", visibility: "PUBLIC", eventId,
      rootEventId: "attack", resolutionId: "resolution", frameId: "frame", identity, category, order, actorId: "source",
      affectedPlayerIds: ["target"], committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId,
        rootEventId: "attack", frameId: "frame", identity, source, changes } });
    const damage = fact("damage", "DAMAGE_APPLIED", 3, { kind: "damage", label: "Attack", cardKind: "Attack" },
      [{ kind: "DAMAGE_APPLIED", playerId: "target", amount: 1 }]);
    const discard = fact("discard", "EFFECT_APPLIED", 2, { kind: "equipment", label: "Kirin Bow" },
      [{ kind: "CARD_DISCARDED", playerId: "target", amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" }]);
    const effect = { semantics: "PROVEN", effectId: "kirin_bow_damage_about_to_apply", effectClass: "EFFECT",
      eventId: "discard", rootEventId: "attack", rootResolutionId: "resolution", activationOwnerId: "source", targetId: "target",
      source: { kind: "equipment", providerId: "kirin_bow_damage_about_to_apply" }, outcome: "MOUNT_DISCARDED_DAMAGE_CONTINUES",
      materials: [{ cardId: "mount", ownerId: "target", fromZone: "EQUIPMENT", toZone: "DISCARD" }], cards: [mount] };
    const hit = { semantics: "PROVEN", eventId: "damage", rootEventId: "attack", rootResolutionId: "resolution",
      sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED" };
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, presentationSnapshot: { identity, interaction: { ...scene, activeFrameId: "other" } } }), undefined);
    for (const apply of [true, false]) {
      const successor = { ...current, phase: "play", actionRevision: "resumed",
        currentAction: { version: 3, kind: "turn", actorId: "source", legalActions: [] },
        players: [players[0], { ...players[1], equipmentCards: apply ? [] : [mount] }],
        presentationSnapshot: { attackHitSettlements: [hit], publicEventFacts: [],
          retainedPublicEventFacts: apply ? [discard, damage] : [damage], publicCardEffects: apply ? [effect] : [] } };
      assert.equal(isLocalKirinSuccessor(current, successor), true);
      assert.equal(isLocalKirinSuccessor(current, { ...successor, presentationSnapshot: { ...successor.presentationSnapshot,
        retainedPublicEventFacts: [{ ...damage, identity: { ...identity, rootFrameId: "other" } }] } }), false);
      if (apply) assert.equal(isLocalKirinSuccessor(current, { ...successor, presentationSnapshot: {
        ...successor.presentationSnapshot, publicCardEffects: [] } }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalEquipmentFromPost: (previousRoom, candidate) => isLocalKirinPostHint(previousRoom, candidate),
        canWaitForLocalEquipmentRead: (candidate) => isLocalKirinPending(h.store.getSnapshot(), candidate),
        retainLocalCoherentResult: (candidate) => isLocalKirinSuccessor(h.store.getSnapshot(), candidate) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession(), "restore the selected viewer");
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh(), "bind the coherent instance");
      assert.equal(localRoomReadCapability(h.store.getSnapshot()), "local-coherent");
      assert.equal(h.gateway.stale, false);
      const before = h.roomCalls.length, currentRoom = h.store.getSnapshot();
      h.queue(json({ room: { ...pending, meId: "host" } }), v1Response({ value: pending }));
      assert.equal(await h.gateway.command({ action: apply ? "trigger" : "decline_trigger", name: "Player One",
        code: "ABCDE", room: currentRoom, extra: apply ? { providerId: "kirin_bow_damage_about_to_apply", cardKeys: ["mount"] } : {} }), true);
      assert.equal(h.roomCalls.length, before);
      assert.equal(h.store.getClockSnapshot(), null);
      assert.equal(h.store.getSnapshot(), currentRoom);
      h.queue(v1Response({ value: successor }));
      await h.gateway.refresh({ forceFresh: true });
      assert.equal(h.roomCalls.length, before + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "resumed");
      assert.equal(h.requests.at(-1).mode, "v1");
      assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "source");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Frost Sword waits for the scoped prevention or original Attack damage", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const sword = { id: "sword", kind: "FrostSword", suit: "♠", rank: "2" };
    const attack = { id: "attack-card", kind: "Attack", suit: "♥", rank: "5" };
    const cards = [{ id: "paid-1", kind: "Dodge", suit: "♠", rank: "A" }, { id: "paid-2", kind: "Peach", suit: "♥", rank: "3" }];
    const players = [{ id: "source", name: "Source", alive: true, hp: 4, isTestPlayer: true, equipmentCards: [sword] },
      { id: "target", name: "Target", alive: true, hp: 3, isTestPlayer: true, equipmentCards: [] }];
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 1 };
    const scene = { semantics: "PROVEN", stage: "DAMAGE", effect: "card", interactionId: "interaction",
      rootFrameId: "frame", activeFrameId: "frame", parentFrameId: null, checkpointId: "checkpoint", presentationRevision: 1,
      sourceId: "source", activeSourceId: "source", decisionActorId: "source", targetIds: ["target"], activeTargetIds: ["target"],
      continuity: { relation: "ROOT_FRAME" }, participantRoles: { sourceId: "source", originalTargetIds: ["target"], activeTargetIds: ["target"] } };
    const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, phase: "response", players, actionRevision: "choice",
      pendingFrostSword: { kind: "frost_sword", sourceId: "source", targetId: "target", actorId: "source", sequenceStartCardId: attack.id },
      timeline: [{ type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack }],
      currentAction: { version: 3, kind: "trigger", actorId: "source", triggerEvent: "damage_about_to_apply", legalActions: ["trigger", "decline_trigger"],
        presentation: { resolutionId: "resolution", readyAfterEventId: "root" },
        triggerOptions: [{ effectId: "frost_sword_damage_about_to_apply", label: "Frost Sword",
          selection: { type: "target_cards", targetId: "target", min: 2, max: 2, eligibleKeys: ["hand:0", "hand:1"] } }] },
      presentationSnapshot: { identity, interaction: scene } });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, timeline: [{ ...current.timeline[0], id: "other" }] }), undefined);
    assert.equal(localRoomReadCapability({ ...current, timeline: [{ ...current.timeline[0], playedAs: "attack" }] }), undefined);
    const pending = { ...current, phase: "resolving", actionRevision: "pending", currentAction: { version: 3, kind: "none", actorId: null } };
    const fact = (eventId, category, source, changes) => ({ semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root",
      resolutionId: "resolution", frameId: "frame", identity, category, actorId: "source", affectedPlayerIds: ["target"],
      committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root", identity, source, changes } });
    const discard = fact("discard", "EFFECT_APPLIED", { kind: "equipment", label: "Frost Sword" },
      [{ kind: "CARD_DISCARDED", playerId: "target", amount: 2, fromZone: "HAND", toZone: "DISCARD" }]);
    const damage = fact("damage", "DAMAGE_APPLIED", { kind: "damage", label: "Attack", cardKind: "Attack" },
      [{ kind: "DAMAGE_APPLIED", playerId: "target", amount: 1 }]);
    const effect = { semantics: "PROVEN", effectId: "frost_sword_damage_about_to_apply", effectClass: "EFFECT", eventId: "discard",
      rootEventId: "root", rootResolutionId: "resolution", activationOwnerId: "source", targetId: "target",
      source: { kind: "equipment", providerId: "frost_sword_damage_about_to_apply" }, outcome: "DAMAGE_PREVENTED", cards,
      materials: cards.map((card) => ({ cardId: card.id, ownerId: "target", fromZone: "HAND", toZone: "DISCARD" })) };
    const hit = { semantics: "PROVEN", eventId: "damage", rootEventId: "root", rootResolutionId: "resolution",
      sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED" };
    for (const apply of [true, false]) {
      const successor = { ...current, phase: "play", actionRevision: "resumed", currentAction: { version: 3, kind: "turn", actorId: "source" },
        presentationSnapshot: { attackHitSettlements: apply ? [] : [hit], publicEventFacts: [],
          retainedPublicEventFacts: apply ? [discard] : [damage], publicCardEffects: apply ? [effect] : [] } };
      assert.equal(isLocalFrostSuccessor(current, successor), true);
      assert.equal(isLocalFrostSuccessor(current, { ...successor, presentationSnapshot: {
        ...successor.presentationSnapshot, retainedPublicEventFacts: [] } }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalEquipmentFromPost: (previousRoom, candidate) => isLocalFrostPostHint(previousRoom, candidate),
        canWaitForLocalEquipmentRead: (candidate) => isLocalFrostPending(h.store.getSnapshot(), candidate),
        retainLocalCoherentResult: (candidate) => isLocalFrostSuccessor(h.store.getSnapshot(), candidate) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh());
      const before = h.roomCalls.length, currentRoom = h.store.getSnapshot();
      h.queue(json({ room: { ...pending, meId: "host" } }), v1Response({ value: pending }));
      assert.equal(await h.gateway.command({ action: apply ? "trigger" : "decline_trigger", name: "Player One", code: "ABCDE",
        room: currentRoom, extra: apply ? { providerId: "frost_sword_damage_about_to_apply", cardKeys: ["hand:0", "hand:1"] } : {} }), true);
      assert.equal(h.roomCalls.length, before);
      assert.equal(h.store.getSnapshot(), currentRoom);
      assert.equal(h.store.getClockSnapshot(), null);
      h.queue(v1Response({ value: successor }));
      await h.gateway.refresh({ forceFresh: true });
      assert.equal(h.roomCalls.length, before + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "resumed");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Axe choice waits for the clocked original Attack result or declined Dodge", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const axe = { id: "axe", kind: "RockCleavingAxe", suit: "♥", rank: "5" };
    const cost = { id: "cost", kind: "Peach", suit: "♠", rank: "A" };
    const players = [{ id: "source", name: "Source", seat: 0, alive: true, isBot: false, isTestPlayer: false, equipmentCards: [axe] },
      { id: "target", name: "Target", seat: 1, alive: true, isBot: false, isTestPlayer: false, equipmentCards: [] }];
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 1 };
    const dodge = { semantics: "PROVEN", counterRelation: "BLOCKS_TARGET_EFFECT", interactionId: "interaction", rootFrameId: "frame",
      rootEventId: "attack", rootResolutionId: "resolution", rootSourceId: "source", targetId: "target", responseActorId: "target",
      rootCardKind: "Attack", responseCardKind: "Dodge", responseEventId: "dodge", responseResolutionId: "resolution", turnSeatAtCommit: 0 };
    const timeline = [{ id: "attack", type: "card", action: "play", resolutionId: "resolution", card: { id: "attack-card", kind: "Attack", suit: "♣", rank: "7" } },
      { id: "dodge", type: "card", action: "play", actorId: "target", resolutionId: "resolution", card: { id: "dodge-card", kind: "Dodge", suit: "♦", rank: "2" } }];
    const current = room("ABCDE", "source", { isTestRoom: false, players, myHand: [cost], timeline, turnSeat: 0, phase: "response",
      actionRevision: "choice", currentAction: { version: 3, kind: "trigger", actorId: "source", triggerEvent: "attack_dodged",
        legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "rock_cleaving_axe_attack_dodged", label: "Use Rock Cleaving Axe",
          selection: { type: "cards", min: 2, max: 2, eligibleCardIds: ["cost", "axe"] } }] },
      presentationSnapshot: { identity: null, interaction: null, attackDodgeResponses: [dodge] } });
    const pending = { ...current, phase: "resolving", actionRevision: "pending", currentAction: { version: 3, kind: "none" } };
    const effect = { semantics: "PROVEN", effectId: "rock_cleaving_axe_attack_dodged", effectClass: "COST", eventId: "payment",
      rootEventId: "attack", rootResolutionId: "resolution", activationOwnerId: "source", targetId: "target",
      source: { kind: "equipment", providerId: "rock_cleaving_axe_attack_dodged" }, outcome: "FORCED_HIT", cards: [cost, axe],
      materials: [{ cardId: "cost", ownerId: "source", fromZone: "HAND", toZone: "DISCARD" },
        { cardId: "axe", ownerId: "source", fromZone: "EQUIPMENT", toZone: "DISCARD" }] };
    const hit = { semantics: "PROVEN", eventId: "damage", rootEventId: "attack", rootResolutionId: "resolution",
      sourceId: "source", targetId: "target", outcome: "ATTACK_DAMAGE_APPLIED" };
    const damage = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "attack", resolutionId: "resolution",
      identity, category: "DAMAGE_APPLIED", actorId: "source", affectedPlayerIds: ["target"], committedOutcome: {
        semantics: "PROVEN", visibility: "PUBLIC", source: { kind: "damage", cardKind: "Attack" },
        changes: [{ kind: "DAMAGE_APPLIED", playerId: "target", amount: 1 }] } };
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, presentationSnapshot: { ...current.presentationSnapshot,
      attackDodgeResponses: [{ ...dodge, responsePhysicalCardKind: "Attack" }] } }), undefined);
    for (const apply of [true, false]) {
      const intent = apply ? { kind: "apply", cardIds: ["cost", "axe"] } : { kind: "decline" };
      const successor = { ...current, phase: "play", actionRevision: "resumed", currentAction: { version: 3, kind: "turn", actorId: "source" },
        presentationSnapshot: { attackDodgeResponses: [dodge], publicCardEffects: apply ? [effect] : [],
          attackHitSettlements: apply ? [hit] : [], publicEventFacts: apply ? [damage] : [] } };
      assert.equal(isLocalAxeSuccessor(current, successor, intent), true);
      assert.equal(isLocalAxeSuccessor(current, successor, apply ? { kind: "decline" } : { kind: "apply", cardIds: ["cost", "axe"] }), false);
      if (apply) assert.equal(isLocalAxeSuccessor(current, { ...successor, presentationSnapshot: {
        ...successor.presentationSnapshot, publicCardEffects: [{ ...effect, materials: [effect.materials[0], effect.materials[0]] }] } }, intent), false);
      if (apply) assert.equal(isLocalAxeSuccessor(current, successor, { kind: "apply", cardIds: ["cost", "other"] }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalAxeFromPost: (previousRoom, candidate) => isLocalAxePostHint(previousRoom, candidate),
        canWaitForLocalAxeRead: (candidate) => isLocalAxePending(h.store.getSnapshot(), candidate),
        retainLocalAxeResult: (candidate, _view, submitted, revision) => h.store.getSnapshot()?.actionRevision === revision
          && isLocalAxeSuccessor(h.store.getSnapshot(), candidate, submitted) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh());
      const before = h.roomCalls.length, currentRoom = h.store.getSnapshot();
      assert.equal(localRoomReadCapability(currentRoom), "local-coherent", "the normalized current choice remains eligible");
      h.queue(json({ room: pending }), v1Response({ value: pending }));
      assert.equal(await h.gateway.command({ action: apply ? "trigger" : "decline_trigger", name: "Player One", code: "ABCDE",
        room: currentRoom, extra: apply ? { providerId: "rock_cleaving_axe_attack_dodged", cardKeys: ["cost", "axe"] } : {} }), true);
      assert.equal(h.roomCalls.length, before);
      assert.equal(h.store.getSnapshot(), currentRoom);
      assert.equal(h.store.getClockSnapshot(), null);
      h.queue(v1Response({ value: successor }));
      await h.gateway.refresh({ forceFresh: true });
      assert.equal(h.store.getSnapshot().actionRevision, "resumed");
      assert.equal(h.requests.at(-1).mode, "v1");
      assert.equal(h.requests.at(-1).tag, null);
      assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "source");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("Borrowed Sword uses the proven viewer's physical response and a clocked fresh read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const rootCard = { id: "root-card", kind: "BorrowedSword", suit: "♥", rank: "5" };
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const weapon = { id: "weapon", kind: "SerpentSpear", suit: "♣", rank: "K" };
    const identity = { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: 2 };
    const childIdentity = { ...identity, checkpointId: "child-checkpoint", presentationRevision: 3 };
    const factIdentity = { ...childIdentity, rootFrameId: "frame" };
    const scene = { semantics: "PROVEN", interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame",
      checkpointId: "checkpoint", presentationRevision: 2, stage: "SEQUENTIAL_CHOICE", effect: "Borrowed Sword",
      sourceId: "source", activeSourceId: "source", decisionActorId: "source", activeResolverId: "source",
      activeTargetIds: ["holder"], continuity: { relation: "ROOT_FRAME" } };
    const chain = { semantics: "PROVEN", interactionId: "interaction", frameId: "frame", rootEffectState: "ACTIVE",
      rootCard: { interactionId: "interaction", frameId: "frame", sourceId: "source", targetId: "holder", cardKind: "BorrowedSword" },
      publicEventLinks: { root: { eventId: "root", resolutionId: "resolution" } } };
    const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, isMyAction: true, phase: "response",
      actionRevision: "choice", publicPresentationTurn: { epoch: 4, startPublicSequence: null },
      players: ["source", "holder", "victim"].map((id) => ({ id, name: id, alive: true, isTestPlayer: true,
        equipmentCards: id === "holder" ? [weapon] : [] })),
      timeline: [{ type: "card", id: "root", actorId: "source", resolutionId: "resolution", action: "play", card: rootCard }],
      pendingBorrowedSword: { kind: "borrowed_sword", sourceId: "source", actorId: "source", targetId: "holder", holderId: "holder",
        stage: "choose_target", weaponId: "weapon", eligibleTargetIds: ["victim"] },
      currentAction: { version: 3, kind: "borrowed_sword", actorId: "source", legalActions: ["choose_borrowed_sword_target"] },
      presentationSnapshot: { identity, interaction: scene, reactionChain: chain } });
    const forced = { ...current, meId: "holder", actionRevision: "forced", myHand: [attack],
      pendingBorrowedSword: { ...current.pendingBorrowedSword, actorId: "holder", targetId: "victim", stage: "force_attack", eligibleTargetIds: [] },
      currentAction: { version: 3, kind: "response", actorId: "holder", requirement: "attack", legalActions: ["respond", "decline_response"],
      options: [{ providerId: "card", satisfies: "attack", activation: "implicit", label: "Attack",
        selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["attack"] } }] },
      presentationSnapshot: { identity: childIdentity, reactionChain: chain, interaction: { ...scene, stage: "FORCED_ACTION",
        checkpointId: childIdentity.checkpointId, presentationRevision: childIdentity.presentationRevision, sourceId: "holder",
        effect: "borrowed_sword_attack", parentFrameId: "frame",
        rootOrigin: { frameId: "frame", sourceId: "source", effect: "Borrowed Sword", targetIds: ["holder"] },
        activeFrameId: "child", activeSourceId: "holder", activeTargetIds: ["victim"], decisionActorId: "holder",
        activeResolverId: "holder", continuity: { relation: "CHILD_FRAME" } } } };
    assert.equal(isLocalBorrowedSwordRead(current), true);
    assert.equal(isLocalBorrowedSwordRead(forced), true);
    assert.equal(isLocalBorrowedSwordRead({ ...forced, meId: "source" }), false);
    assert.equal(isLocalBorrowedSwordRead({ ...forced, presentationSnapshot: { ...forced.presentationSnapshot,
      reactionChain: { ...chain, rootEffectState: "BLOCKED" } } }), false);
    assert.equal(isLocalBorrowedSwordRead({ ...forced, presentationSnapshot: { ...forced.presentationSnapshot,
      interaction: { ...forced.presentationSnapshot.interaction, parentFrameId: "other" } } }), false);
    assert.equal(isLocalBorrowedSwordPostHint(forced, forced, "respond", { providerId: "card", cardId: "attack" }), true);
    assert.equal(isLocalBorrowedSwordPostHint(forced, forced, "respond", { providerId: "card", cardId: "other" }), false);
    assert.equal(isLocalBorrowedSwordPostHint(forced, forced, "respond", { providerId: "unknown", cardId: "attack" }), false);
    assert.equal(isLocalBorrowedSwordPostHint(forced, forced, "decline_response", {}), true);
    assert.equal(isLocalBorrowedSwordPostHint(current, current, "choose_borrowed_sword_target", { targetId: "other" }), false);
    const choiceEvent = { type: "message", id: "choice-event", actorId: "source", publicSequence: 21, message: "choice" };
    const choiceFact = { semantics: "PROVEN", visibility: "PUBLIC", identity: factIdentity, eventId: "choice-event", order: 21,
      interactionId: "interaction", frameId: "child", parentFrameId: "frame", rootEventId: "root", category: "EFFECT_APPLIED",
      actorId: "source", affectedPlayerIds: ["victim"], effect: { kind: "target_choice", label: "Borrowed Sword" } };
    const successor = { ...forced, meId: "source", myHand: [], isMyAction: false,
      currentAction: { version: 3, kind: "none", actorId: "holder", legalActions: [] },
      timeline: [...current.timeline, choiceEvent],
      presentationSnapshot: { ...forced.presentationSnapshot, publicEventFacts: [choiceFact], publicCardEffects: [] } };
    const chooseIntent = { kind: "choose", targetId: "victim" };
    assert.equal(isLocalBorrowedSwordSuccessor(current, successor, chooseIntent, "choice"), true);
    assert.equal(isLocalBorrowedSwordSuccessor(current, successor, { kind: "choose", targetId: "other" }, "choice"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, successor, chooseIntent, "stale"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...successor, timeline: current.timeline }, chooseIntent, "choice"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...successor, presentationSnapshot: { ...successor.presentationSnapshot,
      interaction: { ...successor.presentationSnapshot.interaction, interactionId: "other" } } }, chooseIntent, "choice"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...successor, players: successor.players.map((player) => player.id === "holder"
      ? { ...player, equipmentCards: [{ ...weapon, rank: "Q" }] } : player) }, chooseIntent, "choice"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...successor, presentationSnapshot: { ...successor.presentationSnapshot,
      publicEventFacts: [{ ...choiceFact, rootEventId: "other" }] } }, chooseIntent, "choice"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...successor, meId: "other" }, chooseIntent, "choice"), false);
    const transferEvent = { type: "message", id: "transfer-event", actorId: "source", publicSequence: 22,
      resolutionId: "resolution", message: "transfer" };
    const transferFact = { ...choiceFact, eventId: "transfer-event", order: 22, resolutionId: "resolution",
      category: "CARD_TRANSFERRED", affectedPlayerIds: ["holder"], effect: { kind: "equipment_to_hand", label: "Serpent Spear" },
      committedOutcome: { source: { kind: "equipment", label: "Serpent Spear" },
        changes: [{ kind: "CARD_TRANSFERRED", fromPlayerId: "holder", toPlayerId: "source", amount: 1, fromZone: "EQUIPMENT", toZone: "HAND" }] } };
    const resolved = { ...forced, phase: "play", actionRevision: "resolved", isMyAction: false, pendingBorrowedSword: null,
      players: current.players.map((player) => ({ ...player, equipmentCards: [] })),
      timeline: [...current.timeline, choiceEvent, transferEvent],
      presentationSnapshot: { identity: null, interaction: null, reactionChain: null,
        publicEventFacts: [], retainedPublicEventFacts: [transferFact], publicCardEffects: [] } };
    assert.equal(isLocalBorrowedSwordSuccessor(forced, resolved, { kind: "decline" }, "forced"), true);
    assert.equal(isLocalBorrowedSwordSuccessor(forced, { ...resolved, presentationSnapshot: { ...resolved.presentationSnapshot,
      rootAction: { action: "ATTACK", sourceId: "holder", targetId: "victim", rootEventId: "new-attack" } } },
    { kind: "attack", providerId: "card", cardIds: ["attack"] }, "forced"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(forced, { ...resolved, players: current.players }, { kind: "decline" }, "forced"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(forced, { ...resolved, presentationSnapshot: { ...resolved.presentationSnapshot,
      retainedPublicEventFacts: [{ ...transferFact, frameId: "other" }] } }, { kind: "decline" }, "forced"), false);
    const directTransfer = { ...resolved, meId: "source", myHand: [weapon],
      timeline: [...current.timeline, transferEvent, { type: "card", id: "receipt", action: "gain", presentation: false,
        privateToPlayerId: "source", card: weapon, privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "receipt",
          cardId: "weapon", recipientId: "source", sourceZone: "equipment", sourcePlayerId: "holder", destinationZone: "hand",
          interactionId: "interaction", frameId: "frame" } }],
      presentationSnapshot: { ...resolved.presentationSnapshot, retainedPublicEventFacts: [{ ...transferFact,
        identity: { ...identity, rootFrameId: "frame" }, frameId: "frame", parentFrameId: undefined }] } };
    assert.equal(isLocalBorrowedSwordSuccessor(current, directTransfer, chooseIntent, "choice"), true);
    assert.equal(isLocalBorrowedSwordSuccessor(current, { ...directTransfer, timeline: directTransfer.timeline.slice(0, -1) },
      chooseIntent, "choice"), false);
    const materials = [{ id: "material-a", kind: "Dodge", suit: "♠", rank: "2" },
      { id: "material-b", kind: "Peach", suit: "♥", rank: "3" }];
    const spearIntent = { kind: "attack", providerId: "serpent_spear_attack", cardIds: materials.map((card) => card.id) };
    const spearDecision = { ...forced, myHand: materials, currentAction: { ...forced.currentAction,
      options: [{ providerId: "serpent_spear_attack", satisfies: "attack", activation: "explicit", label: "Serpent Spear",
        selection: { type: "cards", min: 2, max: 2, eligibleCardIds: spearIntent.cardIds } }] } };
    const spearProof = { semantics: "PROVEN", visibility: "PUBLIC",
      borrowedSwordEventId: "root", borrowedSwordResolutionId: "resolution", borrowedSwordCardId: rootCard.id,
      attackEventId: "attack-event", attackResolutionId: "attack-resolution",
      borrowerId: "source", holderId: "holder", forcedTargetId: "victim",
      providerId: "serpent_spear_attack", effectiveKind: "Attack",
      materials: materials.map((card) => ({ cardId: card.id, ownerId: "holder", fromZone: "HAND", toZone: "DISCARD" })) };
    const spearEffect = { semantics: "PROVEN", effectClass: "CONVERSION", effectId: "serpent_spear_attack",
      eventId: "attack-event", activationOwnerId: "holder", targetId: "victim", resultingCardKind: "Attack",
      outcome: "AS_ATTACK", rootEventId: "root", rootResolutionId: "resolution", materials: spearProof.materials,
      attackContext: { kind: "BORROWED_SWORD", providerId: "holder", borrowerId: "source", holderId: "holder",
        semanticActorId: "holder", targetId: "victim", borrowedSwordEventId: "root",
        borrowedSwordResolutionId: "resolution", borrowedSwordCardId: rootCard.id } };
    const spearAttack = { type: "cards", id: "attack-event", actorId: "holder", action: "play",
      cards: materials, playedAs: "attack", resolutionId: "attack-resolution", publicSequence: 22,
      publicCardEffects: [spearEffect], borrowedSwordFollowUp: spearProof };
    const spearFact = { semantics: "PROVEN", visibility: "PUBLIC", category: "CARD_PLAYED",
      eventId: "attack-event", resolutionId: "attack-resolution", rootEventId: "attack-event",
      frameId: "attack-frame", order: 22, actorId: "holder", affectedPlayerIds: ["victim"],
      identity: { interactionId: "attack-interaction", rootFrameId: "attack-frame",
        checkpointId: "attack-checkpoint", presentationRevision: 0 }, borrowedSwordFollowUp: spearProof };
    const spearResult = { ...forced, actionRevision: "attack-result", pendingBorrowedSword: null, myHand: [],
      timeline: [...current.timeline, spearAttack],
      presentationSnapshot: { identity: { interactionId: "attack-interaction" },
        interaction: { semantics: "PROVEN", effect: "borrowed_sword", stage: "ATTACK_RESPONSE", rootFrameId: "attack-frame",
          activeFrameId: "attack-frame", continuity: { relation: "ROOT_FRAME" }, interactionId: "attack-interaction" },
        rootAction: { action: "ATTACK", cardKind: "Attack", sourceId: "holder", targetId: "victim", conversionId: "serpent_spear_attack",
          materialCardIds: spearIntent.cardIds, rootEventId: "attack-event", rootFrameId: "attack-frame", interactionId: "attack-interaction" },
        publicEventFacts: [spearFact], publicCardEffects: [] } };
    assert.equal(isLocalBorrowedSwordSuccessor(spearDecision, spearResult, spearIntent, "forced"), true);
    assert.equal(isLocalBorrowedSwordSuccessor(spearDecision, { ...spearResult,
      timeline: [...current.timeline, { ...spearAttack, borrowedSwordFollowUp: undefined }],
      presentationSnapshot: { ...spearResult.presentationSnapshot, publicEventFacts: [] } }, spearIntent, "forced"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(spearDecision, { ...spearResult,
      timeline: [...current.timeline, { ...spearAttack, publicCardEffects: [{ ...spearEffect,
        attackContext: { ...spearEffect.attackContext, borrowedSwordEventId: "other" } }] }] }, spearIntent, "forced"), false);
    assert.equal(isLocalBorrowedSwordSuccessor(spearDecision, { ...spearResult,
      timeline: [...current.timeline, { ...spearAttack, publicCardEffects: [{ ...spearEffect,
        attackContext: { ...spearEffect.attackContext, providerId: "other" } }] }] }, spearIntent, "forced"), false);
    const legacy = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? legacy.store.getSnapshot()),
      allowLegacyBorrowedSwordRead: isLocalBorrowedSwordRead });
    legacy.queue(json(current));
    assert.ok(await legacy.gateway.restoreSavedSession());
    legacy.queue(json(current));
    assert.ok(await legacy.gateway.refresh(), "an authorized legacy room remains readable");
    assert.equal(legacy.store.getClockSnapshot(), null);
    legacy.queue(json(current));
    assert.ok(await legacy.gateway.refresh());
    assert.deepEqual([legacy.requests.at(-1).mode, legacy.requests.at(-1).tag], [null, null]);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalBorrowedSwordFromPost: (before, after, _view, action, extra) => isLocalBorrowedSwordPostHint(before, after, action, extra),
      retainLocalBorrowedSwordResult: (candidate, _view, intent, revision) => isLocalBorrowedSwordSuccessor(h.store.getSnapshot(), candidate, intent, revision) });
    h.queue(json(current));
    assert.ok(await h.gateway.restoreSavedSession());
    h.queue(v1Response({ value: current }));
    assert.ok(await h.gateway.refresh());
    const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred(), readStarted = deferred();
    assert.equal(isLocalBorrowedSwordRead(before), true);
    assert.ok(h.store.getClockSnapshot());
    h.queue(json({ room: { ...current, meId: "host", actionRevision: "foreign" } }), () => {
      readStarted.resolve();
      return fresh.promise;
    });
    const command = h.gateway.command({ action: "choose_borrowed_sword_target", name: "Player One", code: "ABCDE",
      room: before, extra: { targetId: "victim" } });
    await Promise.race([readStarted.promise, command.then(() => { throw new Error("Fresh read did not start"); })]);
    try {
      assert.equal(h.roomCalls.length, count);
      assert.equal(h.store.getSnapshot(), before);
      assert.equal(h.store.getClockSnapshot(), null);
      assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
    } finally { fresh.resolve(v1Response({ value: successor })); }
    assert.equal(await command, true);
    assert.equal(h.roomCalls.length, count + 1);
    assert.equal(h.store.getSnapshot().actionRevision, "forced");
    assert.ok(h.store.getClockSnapshot());

    const recovery = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? recovery.store.getSnapshot()),
      canRefreshLocalBorrowedSwordFromPost: (before, after, _view, action, extra) => isLocalBorrowedSwordPostHint(before, after, action, extra),
      retainLocalBorrowedSwordResult: (candidate, _view, intent, revision) => isLocalBorrowedSwordSuccessor(recovery.store.getSnapshot(), candidate, intent, revision) });
    recovery.queue(json(current));
    assert.ok(await recovery.gateway.restoreSavedSession());
    recovery.queue(v1Response({ value: current }));
    assert.ok(await recovery.gateway.refresh());
    const original = recovery.store.getPairedSnapshot();
    const publishedCount = recovery.roomCalls.length;
    const unproven = { ...successor, presentationSnapshot: { ...successor.presentationSnapshot, publicEventFacts: [] } };
    const recovered = deferred(), recoveryStarted = deferred();
    recovery.queue(json({ room: current }), v1Response({ value: unproven }), () => {
      recoveryStarted.resolve();
      return recovered.promise;
    });
    const recoveringCommand = recovery.gateway.command({ action: "choose_borrowed_sword_target", name: "Player One", code: "ABCDE",
      room: original.room, extra: { targetId: "victim" } });
    await Promise.race([recoveryStarted.promise, recoveringCommand.then(() => { throw new Error("Authorized recovery did not start"); })]);
    try {
      const retired = recovery.store.getPairedSnapshot(), request = recovery.requests.at(-1);
      assert.equal(recovery.roomCalls.length, publishedCount, "unproven GET must not publish");
      assert.equal(retired.room, null);
      assert.equal(recovery.store.getClockSnapshot(), null);
      assert.ok(retired.sessionView.epoch > original.sessionView.epoch);
      assert.equal(retired.sessionView.viewerId, original.sessionView.viewerId);
      assert.equal(retired.sessionView.instance, null);
      assert.equal(recovery.requests.at(-2).signal.aborted, true);
      assert.deepEqual([request.method, request.mode, request.tag, request.cache], ["GET", null, null, "no-store"]);
      assert.equal(request.url.searchParams.get("code"), "ABCDE");
      assert.equal(request.url.searchParams.get("testViewerId"), "source");
      assert.equal(request.url.searchParams.get("token") === "component-token", true);
    } finally { recovered.resolve(json({ ...successor, actionRevision: "recovered" })); }
    assert.equal(await recoveringCommand, true);
    assert.equal(recovery.roomCalls.length, publishedCount + 1);
    assert.equal(recovery.store.getSnapshot().actionRevision, "recovered");
    assert.equal(recovery.store.getPairedSnapshot().sessionView.viewerId, "source");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local target hand choices publish only the authorized public discard or private acquisition", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = { id: "selected", kind: "Dodge", suit: "♠", rank: "A" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const players = [{ id: "source", name: "Source", alive: true, isTestPlayer: true },
      { id: "target", name: "Target", alive: true, isTestPlayer: true }];
    for (const kind of ["Dismantle", "Steal"]) {
      const rootCard = { id: "root-card", kind, suit: "♥", rank: "5" };
      const rootEvent = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: rootCard };
      const root = { semantics: "PROVEN", action: "STRATAGEM", cardKind: kind, sourceId: "source", targetId: "target",
        rootEventId: "root", interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
      const scene = { semantics: "PROVEN", stage: "SETTLEMENT", interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame",
        checkpointId: "checkpoint", presentationRevision: 2, sourceId: "source", activeSourceId: "source", decisionActorId: "source",
        activeResolverId: "source", targetIds: ["target"], activeTargetIds: ["target"], continuity: { relation: "ROOT_FRAME" } };
      const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, phase: "response", players,
        actionRevision: "choice", timeline: [rootEvent], pendingTargetCard: { kind: "target_card", sourceId: "source", actorId: "source", targetId: "target", cardKind: kind },
        currentAction: { version: 3, kind: "target_card", actorId: "source", legalActions: ["choose_target_card"],
          targetCardSelection: { targetId: "target", eligibleKeys: ["hand:0"] } }, presentationSnapshot: { identity, interaction: scene, rootAction: root } });
      const proof = { semantics: "PROVEN", eventId: "settlement", rootEventId: "root", rootResolutionId: "resolution", sourceId: "source", targetId: "target",
        sourceZone: "hand", affectedCardOwnerId: "target", destinationZone: kind === "Steal" ? "hand" : "discard", destinationOwnerId: kind === "Steal" ? "source" : null,
        ...(kind === "Steal" ? { outcome: "STEAL_RESOLVED" } : { outcome: "DISMANTLE_RESOLVED", affectedCardFace: card,
          rootInteractionId: "interaction", rootFrameId: "frame", resultingCardKind: "Dismantle" }) };
      const receipt = { semantics: "PRIVATE_PROVEN", roomCode: "ABCDE", viewerId: "source", role: "TAKER", settlementEventId: "settlement",
        rootEventId: "root", rootResolutionId: "resolution", sourceId: "source", targetId: "target", sourceZone: "hand", physicalCardId: card.id,
        transferId: "transfer", committedAt: wireNow - 10, eligibleUntil: wireNow + 11990, card };
      const transfer = { type: "card", id: "transfer", action: "gain", presentation: false, privateToPlayerId: "source", card,
        privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "transfer", cardId: card.id, recipientId: "source", sourceZone: "hand",
          sourcePlayerId: "target", rootEventId: "root", rootResolutionId: "resolution", destinationZone: "hand", committedAt: wireNow - 10 } };
      const successor = { ...current, phase: "play", actionRevision: "resumed", currentAction: { version: 3, kind: "turn", actorId: "source" },
        myHand: kind === "Steal" ? [card] : [], timeline: [rootEvent, kind === "Steal" ? transfer
          : { type: "card", id: "settlement", action: "discard", resolutionId: "resolution", card }],
        ...(kind === "Steal" ? { privateStealParticipantResult: receipt, privateStealResult: { semantics: "PRIVATE_PROVEN", roomCode: "ABCDE",
          eventId: "settlement", rootEventId: "root", rootResolutionId: "resolution", sourceId: "source", targetId: "target", sourceZone: "hand", card } } : {}),
        presentationSnapshot: { dismantleSettlements: kind === "Dismantle" ? [proof] : [], stealSettlements: kind === "Steal" ? [proof] : [] } };
      assert.equal(localRoomReadCapability(current), "local-coherent");
      assert.equal(isLocalTargetHandPostHint(current, { ...current, meId: "host" }, 1), false);
      assert.equal(isLocalTargetHandSuccessor(current, successor), true);
      assert.equal(isLocalTargetHandSuccessor(current, { ...successor, meId: "other" }), false);
      if (kind === "Steal") assert.equal(isLocalTargetHandSuccessor(current, { ...successor,
        privateStealParticipantResult: { ...receipt, viewerId: "other" } }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalTargetHandFromPost: (current, candidate, _view, index) => isLocalTargetHandPostHint(current, candidate, index),
        retainLocalCoherentResult: (candidate) => isLocalTargetHandSuccessor(h.store.getSnapshot(), candidate) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh());
      const currentRoom = h.store.getSnapshot(), before = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...current, meId: "host", actionRevision: "foreign" } }), () => fresh.promise);
      const command = h.gateway.command({ action: "choose_target_card", name: "Player One", code: "ABCDE", room: currentRoom,
        extra: { targetCardZone: "hand", targetCardIndex: 0 } });
      await nextTurn();
      assert.equal(h.roomCalls.length, before);
      assert.equal(h.store.getSnapshot(), currentRoom);
      assert.equal(h.store.getClockSnapshot(), null);
      assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      fresh.resolve(v1Response({ value: successor }));
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, before + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "resumed");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("Lv Meng Composure preserves the hand and advances only from the bound clocked read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const hand = [{ id: "hand-1", kind: "Peach", suit: "♥", rank: "7" }, { id: "hand-2", kind: "Dodge", suit: "♠", rank: "8" },
      { id: "hand-3", kind: "Peach", suit: "♦", rank: "9" }];
    const players = [{ id: "player-1", name: "Lv Meng", seat: 0, hero: "lü-meng", hp: 2, alive: true },
      { id: "player-2", name: "Next", seat: 1, hero: "liu-bei", hp: 4, alive: true }];
    const turn = room("ABCDE", "player-1", { players, myHand: hand, turnSeat: 0, pending: null, isMyTurn: true, isMyAction: true,
      actionPlayerId: "player-1", publicPresentationTurn: { epoch: 4, startPublicSequence: null },
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["end_turn"] } });
    const offered = { ...turn, phase: "response", actionRevision: "offered", pending: { kind: "trigger" },
      currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: "discard_phase", deadline: 0,
        legalActions: ["trigger", "decline_trigger"], declineAction: "decline_trigger",
        triggerOptions: [{ effectId: "lu_meng_keji", label: "Composure", selection: null, allowDecline: true }],
        presentation: { resolutionId: null, readyAfterEventId: "notice" } } };
    const armed = { ...offered, currentAction: { ...offered.currentAction, deadline: 1_700_000_030_000 } };
    const resolving = { ...turn, phase: "resolving", actionRevision: "resolving", isMyTurn: false, isMyAction: false,
      actionPlayerId: null, currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
    const next = { ...resolving, phase: "draw", turnSeat: 1, actionRevision: "next", actionPlayerId: "player-2",
      publicPresentationTurn: { epoch: 5, startPublicSequence: null },
      currentAction: { version: 3, kind: "turn", actorId: "player-2", legalActions: [] } };
    const discard = { ...turn, phase: "discard", actionRevision: "discard",
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["discard_cards"] } };
    const normalized = (value) => normalizeRoomData(value);
    const before = normalized(turn), offer = normalized(offered);
    assert.equal(isLocalComposureTurnRead(before), true);
    assert.equal(isLocalComposureRead(offer), true);
    assert.equal(localComposurePostIntent(offer, "trigger", { providerId: "lu_meng_keji" }), "apply");
    assert.equal(localComposurePostIntent(offer, "trigger", { providerId: "other" }), null);
    assert.equal(localComposurePostIntent(offer, "start_response_timer", {}), "arm");
    assert.equal(localComposurePostIntent(normalized(armed), "start_response_timer", {}), null);
    assert.equal(isLocalComposureSuccessor(offer, normalized(armed), "arm"), true);
    assert.equal(isLocalComposureSuccessor(offer, normalized({ ...armed, actionRevision: "other" }), "arm"), false);
    assert.equal(isLocalComposureSuccessor(offer, normalized({ ...armed, currentAction: { ...armed.currentAction,
      presentation: { resolutionId: null, readyAfterEventId: "other" } } }), "arm"), false);
    assert.equal(isLocalComposureSuccessor(before, normalized(discard), "open"), true);
    assert.equal(isLocalComposureSuccessor(offer, normalized(discard), "decline"), true);
    assert.equal(isLocalComposureSuccessor(offer, normalized({ ...next, myHand: hand.slice(1) }), "apply"), false);
    assert.equal(isLocalComposureSuccessor(offer, normalized({ ...next, turnSeat: 0 }), "apply"), false);

    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      allowLegacyComposureRead: (candidate) => isLocalComposureTurnRead(candidate) || isLocalComposureRead(candidate),
      isLocalComposureClockReady: (view) => {
        const clock = h.store.getClockSnapshot();
        return Boolean(clock && clock.epoch === view.epoch && clock.instance === view.instance && clock.viewerId === view.viewerId);
      },
      localComposurePostIntent: (current, view, action, extra) => h.store.getSnapshot() === current && view.active
        && view.viewerId === current.meId ? localComposurePostIntent(current, action, extra) : null,
      retainLocalComposureResult: (current, candidate, view, intent) => view.active && view.instance
        && h.store.getSnapshot()?.meId === view.viewerId && isLocalComposureSuccessor(current, candidate, intent)
        ? intent === "apply" && candidate.publicPresentationTurn.epoch === current.publicPresentationTurn.epoch ? "continuing" : "complete" : null });
    h.queue(json(turn), v1Response({ value: turn }));
    assert.ok(await h.gateway.restoreSavedSession());
    assert.ok(await h.gateway.refresh({ forceFresh: true }));
    const bound = h.store.getPairedSnapshot(), count = h.roomCalls.length, fresh = deferred();
    h.store.setClock(null);
    h.queue(v1Response({ value: turn }), json({ room: offered }), () => fresh.promise);
    const open = h.gateway.command({ action: "end_turn", name: "Player One", code: "ABCDE", room: bound.room });
    await nextTurn();
    try {
      assert.equal(h.store.getSnapshot().actionRevision, bound.room.actionRevision);
      assert.equal(h.roomCalls.length, count + 1, "only the clock recovery GET may publish before the offer");
      assert.deepEqual([h.requests.at(-1).method, h.requests.at(-1).mode, h.requests.at(-1).tag], ["GET", "v1", null]);
    } finally { fresh.resolve(v1Response({ value: offered })); }
    assert.equal(await open, true);
    assert.equal(h.store.getSnapshot().currentAction.triggerOptions[0].effectId, "lu_meng_keji");
    const armRead = deferred(), beforeArm = h.store.getSnapshot();
    h.queue(json({ room: resolving }), () => armRead.promise);
    const arm = h.gateway.command({ action: "start_response_timer", name: "Player One", code: "ABCDE", room: beforeArm });
    await nextTurn();
    try {
      assert.equal(h.store.getSnapshot(), beforeArm, "the timer POST is not an authoritative read");
      assert.deepEqual([h.requests.at(-1).method, h.requests.at(-1).mode, h.requests.at(-1).tag], ["GET", "v1", null]);
    } finally { armRead.resolve(v1Response({ value: armed })); }
    assert.equal(await arm, true);
    assert.equal(h.store.getSnapshot().actionRevision, beforeArm.actionRevision);
    assert.equal(h.store.getSnapshot().currentAction.deadline, armed.currentAction.deadline);
    assert.deepEqual(h.store.getSnapshot().myHand, hand);
    h.queue(json({ room: resolving }), v1Response({ value: resolving }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Player One", code: "ABCDE", room: h.store.getSnapshot(),
      extra: { providerId: "lu_meng_keji" } }), true);
    assert.equal(h.store.getSnapshot().phase, "resolving");
    h.queue(v1Response({ value: next }));
    assert.ok(await h.gateway.refresh({ forceFresh: true }));
    const final = h.store.getPairedSnapshot();
    assert.equal(final.room.turnSeat, 1);
    assert.deepEqual(final.room.myHand, hand);
    assert.equal(final.sessionView.epoch, bound.sessionView.epoch);
    assert.equal(final.sessionView.instance, bound.sessionView.instance);
    assert.ok(h.store.getClockSnapshot());
    assert.equal(h.requests.filter((request) => request.method === "POST").length, 3);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local public target choices publish only the selected movement from a fresh scoped read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    for (const [kind, zone] of [["Dismantle", "equipment"], ["Steal", "judgement"]]) {
      const card = { id: "selected", kind: zone === "equipment" ? "FrostSword" : "Lightning", suit: "♠", rank: "A" };
      const rootCard = { id: "root-card", kind, suit: "♥", rank: "5" };
      const rootEvent = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: rootCard };
      const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
      const root = { semantics: "PROVEN", action: "STRATAGEM", cardKind: kind, sourceId: "source", targetId: "target",
        rootEventId: "root", interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
      const scene = { semantics: "PROVEN", stage: "SETTLEMENT", interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame",
        checkpointId: "checkpoint", presentationRevision: 2, sourceId: "source", activeSourceId: "source", decisionActorId: "source",
        activeResolverId: "source", targetIds: ["target"], activeTargetIds: ["target"], continuity: { relation: "ROOT_FRAME" } };
      const players = [{ id: "source", name: "Source", alive: true, equipmentCards: [], judgementCards: [] },
        { id: "target", name: "Target", alive: true, equipmentCards: zone === "equipment" ? [card] : [], judgementCards: zone === "judgement" ? [card] : [] }];
      const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, phase: "response", players,
        actionRevision: "choice", timeline: [rootEvent], pendingTargetCard: { kind: "target_card", sourceId: "source", actorId: "source", targetId: "target", cardKind: kind },
        currentAction: { version: 3, kind: "target_card", actorId: "source", legalActions: ["choose_target_card"],
          targetCardSelection: { targetId: "target", eligibleKeys: [card.id] } }, presentationSnapshot: { identity, interaction: scene, rootAction: root } });
      const proof = { semantics: "PROVEN", eventId: "settlement", rootEventId: "root", rootResolutionId: "resolution", sourceId: "source", targetId: "target",
        sourceZone: zone, affectedCardOwnerId: zone === "equipment" ? "target" : null, affectedCardFace: card,
        destinationZone: kind === "Steal" ? "hand" : "discard", destinationOwnerId: kind === "Steal" ? "source" : null,
        outcome: kind === "Steal" ? "STEAL_RESOLVED" : "DISMANTLE_RESOLVED",
        ...(kind === "Dismantle" ? { rootInteractionId: "interaction", rootFrameId: "frame", rootPhysicalCard: rootCard, resultingCardKind: kind } : {}) };
      const settlement = kind === "Dismantle" ? { type: "card", id: "settlement", action: "discard", actorId: "target", resolutionId: "resolution", card,
        publicZoneTransitions: [{ semantics: "PROVEN", visibility: "PUBLIC", eventId: "settlement", sourceEventId: "settlement", rootEventId: "root",
          physicalCardId: card.id, from: { zone: "EQUIPMENT", ownerId: "target" }, to: { zone: "DISCARD", ownerId: null } }] }
        : { type: "message", id: "settlement", actorId: "source", resolutionId: "resolution", message: "Transferred" };
      const transfer = { type: "card", id: "transfer", action: "gain", presentation: false, privateToPlayerId: "source", card,
        privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "transfer", cardId: card.id, recipientId: "source", sourceZone: zone,
          sourcePlayerId: "target", destinationZone: "hand", rootEventId: "root", rootResolutionId: "resolution", committedAt: wireNow,
          revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS } };
      const successor = { ...current, phase: "play", actionRevision: "resumed", currentAction: { version: 3, kind: "turn", actorId: "source" },
        players: [players[0], { ...players[1], equipmentCards: [], judgementCards: [] }], myHand: kind === "Steal" ? [card] : [],
        timeline: [rootEvent, settlement, ...(kind === "Steal" ? [transfer] : [])],
        presentationSnapshot: { dismantleSettlements: kind === "Dismantle" ? [proof] : [], stealSettlements: kind === "Steal" ? [proof] : [] } };
      const intent = { zone, cardId: card.id };
      assert.equal(isLocalTargetPublicRead(current), true);
      assert.equal(isLocalTargetPublicSuccessor(current, successor, intent), true);
      assert.equal(isLocalTargetPublicSuccessor(current, { ...successor, meId: "other" }, intent), false);
      assert.equal(isLocalTargetPublicSuccessor(current, successor, { ...intent, cardId: "other" }), false);
      if (kind === "Steal") assert.equal(isLocalTargetPublicSuccessor(current, { ...successor, timeline: [rootEvent, settlement] }, intent), false);
      const h = v1Harness({ readCapability: (candidate) => {
        const value = candidate ?? h.store.getSnapshot();
        return localRoomReadCapability(value) ?? (isLocalTargetPublicRead(value) ? "local-coherent" : undefined);
      }, allowLegacyTargetPublicRead: isLocalTargetPublicRead,
      canRefreshLocalTargetPublicFromPost: (before, after, _view, selected) => isLocalTargetPublicPostHint(before, after, selected),
      retainLocalTargetPublicResult: (after, _view, selected) => isLocalTargetPublicSuccessor(h.store.getSnapshot(), after, selected) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      const unboundPair = h.store.getPairedSnapshot();
      assert.equal(h.gateway.isLocalTargetPublicTransportReady(unboundPair.room, unboundPair.sessionView), false);
      if (kind === "Dismantle") {
        const legacy = v1Harness({ readCapability: (candidate) => {
          const value = candidate ?? legacy.store.getSnapshot();
          return localRoomReadCapability(value) ?? (isLocalTargetPublicRead(value) ? "local-coherent" : undefined);
        }, allowLegacyTargetPublicRead: isLocalTargetPublicRead });
        legacy.queue(json(current));
        assert.ok(await legacy.gateway.restoreSavedSession());
        legacy.queue(json(current));
        assert.ok(await legacy.gateway.refresh({ forceFresh: true, reason: "legacy-target-probe" }));
        const legacyPair = legacy.store.getPairedSnapshot();
        assert.equal(legacyPair.sessionView.instance, null);
        assert.equal(legacy.gateway.isLocalTargetPublicTransportReady(legacyPair.room, legacyPair.sessionView), true);
      }
      h.queue(v1Response({ value: current }));
      const unbound = h.store.getSnapshot();
      assert.equal(await h.gateway.command({ action: "choose_target_card", name: "Player One", code: "ABCDE", room: unbound,
        extra: { targetCardZone: zone, targetCardId: card.id } }), false);
      assert.equal(h.requests.at(-1).method, "GET");
      assert.ok(h.store.getPairedSnapshot().sessionView.instance, "the probe must bind the current instance");
      const boundPair = h.store.getPairedSnapshot();
      assert.equal(h.gateway.isLocalTargetPublicTransportReady(boundPair.room, boundPair.sessionView), true);
      assert.equal(h.gateway.isLocalTargetPublicTransportReady(boundPair.room, { ...boundPair.sessionView, epoch: boundPair.sessionView.epoch - 1 }), false);
      assert.equal(h.gateway.isLocalTargetPublicTransportReady(boundPair.room, { ...boundPair.sessionView, instance: "other" }), false);
      const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred(), recovery = deferred();
      h.queue(json({ room: successor }), () => fresh.promise, () => recovery.promise);
      const command = h.gateway.command({ action: "choose_target_card", name: "Player One", code: "ABCDE", room: before,
        extra: { targetCardZone: zone, targetCardId: card.id } });
      await nextTurn();
      assert.equal(h.store.getSnapshot(), before);
      assert.equal(h.roomCalls.length, count);
      assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      if (kind === "Dismantle") {
        const finished = { ...successor, status: "finished", phase: "finished", actionRevision: "finished", currentAction: null, presentationSnapshot: null };
        fresh.resolve(v1Response({ value: finished }));
        await nextTurn();
        assert.equal(h.store.getSnapshot(), null, "the unproved response must not publish");
        assert.equal(h.roomCalls.length, count);
        assert.deepEqual([h.requests.at(-1).method, h.requests.at(-1).mode], ["GET", null]);
        recovery.resolve(json({ ...finished, actionRevision: "fresh-finished" }));
      } else {
        fresh.resolve(v1Response({ value: successor }));
      }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, count + 1);
      assert.equal(h.store.getSnapshot().actionRevision, kind === "Dismantle" ? "fresh-finished" : "resumed");
      if (kind === "Steal") assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Yin-Yang choices publish only the proven original Dodge window", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const sword = { id: "sword", kind: "YinYangSwords", suit: "♠", rank: "2" };
    const discarded = { id: "discarded", kind: "Dodge", suit: "♥", rank: "3" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const root = { semantics: "PROVEN", action: "ATTACK", physicalCardKind: "Attack", cardKind: "Attack",
      sourceId: "source", targetId: "target", rootEventId: "root", ...identity, activeFrameId: "frame" };
    const scene = { semantics: "PROVEN", stage: "ATTACK_RESPONSE", effect: "card", ...identity, activeFrameId: "frame",
      sourceId: "source", activeSourceId: "source", decisionActorId: "target", activeResolverId: "target",
      targetIds: ["target"], activeTargetIds: ["target"], continuity: { relation: "ROOT_FRAME" } };
    const rootEvent = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack };
    const players = [{ id: "source", name: "Source", alive: true, isTestPlayer: true, equipmentCards: [sword] },
      { id: "target", name: "Target", alive: true, isTestPlayer: true, equipmentCards: [] }];
    const current = room("ABCDE", "target", { isTestRoom: true, isTestController: true, phase: "response", players,
      actionRevision: "choice", timeline: [rootEvent],
      currentAction: { version: 3, kind: "trigger", actorId: "target", triggerEvent: "attack_targeted",
        legalActions: ["trigger"], presentation: { readyAfterEventId: "barrier", resolutionId: "resolution" },
        triggerOptions: [{ effectId: "yin_yang_swords_attack_targeted", label: "Yin-Yang Swords", allowDecline: false,
          selection: { type: "choice", choices: [{ id: "discard", label: "Discard" }, { id: "draw", label: "Draw" }],
            eligibleHandKeys: ["hand:0"], cardCountByChoice: { discard: 1 } } }] },
      presentationSnapshot: { identity, interaction: scene, rootAction: root } });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(isLocalYinYangPostHint(current, current, "discard", ["hand:1"]), false);
    for (const choice of ["discard", "draw"]) {
      const keys = choice === "discard" ? ["hand:0"] : undefined;
      const effect = { semantics: "PROVEN", effectId: "yin_yang_swords_attack_targeted", effectClass: "EFFECT",
        eventId: "result", rootEventId: "root", rootResolutionId: "resolution", activationOwnerId: "source", targetId: "target",
        source: { kind: "equipment", providerId: "yin_yang_swords_attack_targeted" }, outcome: "TARGET_DISCARDED",
        materials: [{ cardId: discarded.id, ownerId: "target", fromZone: "HAND", toZone: "DISCARD" }], cards: [discarded] };
      const fact = { semantics: "PROVEN", visibility: "PUBLIC", identity, frameId: "frame", eventId: "result",
        rootEventId: "root", actorId: "target",
        category: choice === "discard" ? "CARD_DISCARDED" : "SKILL_USED",
        affectedPlayerIds: [choice === "discard" ? "target" : "source"],
        ...(choice === "draw" ? { effect: { kind: "attacker_draw" } } : {}),
        committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "result", rootEventId: "root", identity, changes: [choice === "discard"
          ? { kind: "CARD_DISCARDED", playerId: "target", amount: 1, fromZone: "HAND", toZone: "DISCARD" }
          : { kind: "CARD_DRAWN", playerId: "source", amount: 1, fromZone: "DECK", toZone: "HAND" }] } };
      const successor = { ...current, actionRevision: "dodge", currentAction: { version: 3, kind: "response", actorId: "target",
        requirement: "dodge", legalActions: ["respond", "decline_response"] },
        timeline: [rootEvent, choice === "discard" ? { type: "card", id: "result", action: "discard", card: discarded }
          : { type: "message", id: "result", message: "Reaction resolved" }],
        presentationSnapshot: { identity, interaction: scene, rootAction: root,
          publicCardEffects: choice === "discard" ? [effect] : [], publicEventFacts: choice === "draw" ? [fact] : [] } };
      assert.equal(isLocalYinYangSuccessor(current, successor), true);
      assert.equal(isLocalYinYangSuccessor(current, { ...successor, meId: "other" }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalYinYangFromPost: (before, after, _view, selected, cards) => isLocalYinYangPostHint(before, after, selected, cards),
        retainLocalCoherentResult: (candidate) => isLocalYinYangSuccessor(h.store.getSnapshot(), candidate) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh());
      const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...current, meId: "host", actionRevision: "foreign" } }), () => fresh.promise);
      const command = h.gateway.command({ action: "trigger", name: "Player One", code: "ABCDE", room: before,
        extra: { providerId: "yin_yang_swords_attack_targeted", choice, ...(keys ? { cardKeys: keys } : {}) } });
      await nextTurn();
      try {
        assert.equal(h.roomCalls.length, count);
        assert.equal(h.store.getSnapshot(), before);
        assert.equal(h.store.getClockSnapshot(), null);
        assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      } finally { fresh.resolve(v1Response({ value: successor })); }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, count + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "dodge");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Green Dragon choices publish only the proven follow-up or resumed turn", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const follow = { id: "follow", kind: "Attack", suit: "♥", rank: "2" };
    const dodge = { id: "dodge", kind: "Dodge", suit: "♣", rank: "3" };
    const blade = { id: "blade", kind: "GreenDragonBlade", suit: "♠", rank: "4" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const scene = { semantics: "PROVEN", stage: "DAMAGE", effect: "card", ...identity, activeFrameId: "frame",
      parentFrameId: null, sourceId: "source", activeSourceId: "source", decisionActorId: "source", activeResolverId: "source",
      targetIds: ["target"], activeTargetIds: ["target"], continuity: { relation: "ROOT_FRAME" } };
    const proof = { semantics: "PROVEN", counterRelation: "BLOCKS_TARGET_EFFECT", interactionId: "interaction", rootFrameId: "frame",
      rootEventId: "root", rootResolutionId: "resolution", rootSourceId: "source", targetId: "target", responseActorId: "target",
      rootCardKind: "Attack", responseCardKind: "Dodge", responseEventId: "dodge-event", responseResolutionId: "resolution" };
    const rootEvent = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack };
    const dodgeEvent = { type: "card", id: "dodge-event", resolutionId: "resolution", action: "play", card: dodge };
    const current = room("ABCDE", "source", { isTestRoom: true, isTestController: true, phase: "response",
      players: [{ id: "source", name: "Source", alive: true, isTestPlayer: true, equipmentCards: [blade] },
        { id: "target", name: "Target", alive: true, hp: 3, isTestPlayer: true, equipmentCards: [] }],
      myHand: [follow], actionRevision: "choice", timeline: [rootEvent, dodgeEvent],
      currentAction: { version: 3, kind: "trigger", actorId: "source", triggerEvent: "attack_dodged",
        legalActions: ["trigger", "decline_trigger"], presentation: { readyAfterEventId: "barrier", resolutionId: "resolution" },
        triggerOptions: [{ effectId: "green_dragon_blade_attack_dodged", label: "Green Dragon Blade",
          selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["follow"] } }] },
      presentationSnapshot: { identity, interaction: scene, attackDodgeResponses: [proof], publicCardEffects: [] } });
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(isLocalGreenDragonPostHint(current, current, "trigger", "green_dragon_blade_attack_dodged", "wrong"), false);
    for (const apply of [true, false]) {
      const effect = { semantics: "PROVEN", effectId: "green_dragon_blade_attack_dodged", effectClass: "EFFECT",
        eventId: "follow-event", rootEventId: "root", rootResolutionId: "resolution", activationOwnerId: "source",
        targetId: "target", outcome: "FOLLOW_UP_ATTACK_PLAYED", cards: [follow],
        materials: [{ cardId: "follow", ownerId: "source", fromZone: "HAND", toZone: "DISCARD" }] };
      const nextIdentity = { interactionId: "next-interaction", rootFrameId: "next-frame", checkpointId: "next-checkpoint", presentationRevision: 3 };
      const successor = apply ? { ...current, actionRevision: "follow", myHand: [],
        currentAction: { version: 3, kind: "none", actorId: null },
        timeline: [...current.timeline, { type: "card", id: "follow-event", resolutionId: "resolution", action: "play", card: follow }],
        presentationSnapshot: { identity: nextIdentity, rootAction: { semantics: "PROVEN", action: "ATTACK",
          physicalCardKind: "Attack", rootEventId: "follow-event", sourceId: "source", targetId: "target", ...nextIdentity },
          interaction: { semantics: "PROVEN", stage: "ATTACK_RESPONSE", ...nextIdentity }, publicCardEffects: [effect] } }
        : { ...current, actionRevision: "resumed", phase: "play-struck",
          currentAction: { version: 3, kind: "turn", actorId: "source" } };
      assert.equal(isLocalGreenDragonSuccessor(current, successor), true);
      assert.equal(isLocalGreenDragonSuccessor(current, { ...successor, meId: "other" }), false);
      const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalGreenDragonFromPost: (before, after, _view, action, provider, cardId, cardIds) =>
          isLocalGreenDragonPostHint(before, after, action, provider, cardId, cardIds),
        retainLocalCoherentResult: (candidate) => isLocalGreenDragonSuccessor(h.store.getSnapshot(), candidate) });
      h.queue(json(current));
      assert.ok(await h.gateway.restoreSavedSession());
      h.queue(v1Response({ value: current }));
      assert.ok(await h.gateway.refresh());
      const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...current, meId: "host", actionRevision: "foreign" } }), () => fresh.promise);
      const command = h.gateway.command({ action: apply ? "trigger" : "decline_trigger", name: "Player One", code: "ABCDE", room: before,
        ...(apply ? { extra: { providerId: "green_dragon_blade_attack_dodged", cardId: "follow" } } : {}) });
      await nextTurn();
      try {
        assert.equal(h.roomCalls.length, count);
        assert.equal(h.store.getSnapshot(), before);
        assert.equal(h.store.getClockSnapshot(), null);
        assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      } finally { fresh.resolve(v1Response({ value: successor })); }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, count + 1);
      assert.equal(h.store.getSnapshot().actionRevision, successor.actionRevision);
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Guo Jia Legacy uses the viewer's clocked private distribution and resumes", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const card = { id: "arrival", kind: "Dodge", suit: "♥", rank: "2" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const fact = { semantics: "PROVEN", visibility: "PUBLIC", category: "DAMAGE_APPLIED", eventId: "damage",
      rootEventId: "root", resolutionId: "resolution", frameId: "frame", identity, actorId: "source", affectedPlayerIds: ["guo"],
      committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "root", identity,
        source: { kind: "damage", label: "Attack", cardKind: "Attack" },
        changes: [{ kind: "DAMAGE_APPLIED", playerId: "guo", amount: 1 }] } };
    const root = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack };
    const players = [{ id: "source", name: "Source", alive: true, hp: 4, isTestPlayer: true, equipmentCards: [] },
      { id: "guo", name: "Guo", hero: "guo-jia", alive: true, hp: 2, isTestPlayer: true, equipmentCards: [] }];
    const current = room("ABCDE", "guo", { isTestRoom: true, isTestController: true, phase: "response", players,
      myHand: [], actionRevision: "choice", serverNow: wireNow, timeline: [root],
      currentAction: { version: 3, kind: "trigger", actorId: "guo", triggerEvent: "damage_suffered",
        legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "guo_jia_legacy", label: "Legacy", selection: null }] },
      presentationSnapshot: { publicEventFacts: [fact], interaction: { semantics: "PROVEN", stage: "DAMAGE",
        interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame", sourceId: "source",
        activeSourceId: "source", activeResolverId: "guo", activeTargetIds: ["guo"] } } });
    const distribution = { ...current, actionRevision: "distribution", currentAction: { version: 3, kind: "card_distribution",
      actorId: "guo", legalActions: ["trigger"], distribution: { cards: [card, { ...card, id: "other-card" }], eligibleRecipientIds: ["source", "guo"] } } };
    const arrival = { type: "card", id: "transfer", action: "gain", presentation: false, privateToPlayerId: "guo", card,
      privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "transfer", cardId: card.id, recipientId: "guo",
        sourceZone: "distribution", sourcePlayerId: "guo", destinationZone: "hand", committedAt: wireNow - 10,
        revealUntil: wireNow + 2990, rootEventId: "root", interactionId: "interaction", frameId: "frame" } };
    const resumed = { ...current, phase: "play-struck", actionRevision: "resumed", myHand: [card], timeline: [root, arrival],
      currentAction: { version: 3, kind: "turn", actorId: "source", legalActions: [] },
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [fact] } };
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(localRoomReadCapability({ ...current, presentationSnapshot: { ...current.presentationSnapshot,
      interaction: { ...current.presentationSnapshot.interaction, interactionId: "other" } } }), undefined);
    assert.equal(localRoomReadCapability(distribution), "local-coherent");
    assert.equal(localRoomReadCapability(resumed), "local-coherent");
    assert.equal(localRoomReadCapability({ ...resumed, timeline: [root, { ...arrival, privateHandTransfer: { ...arrival.privateHandTransfer, frameId: "other" } }] }), undefined);
    assert.equal(isLocalGuoJiaLegacyPostHint(current, current, "trigger", "guo_jia_legacy"), true);
    assert.equal(isLocalGuoJiaLegacyPostHint(distribution, current, "trigger", "private_card_distribution"), true);
    assert.equal(isLocalGuoJiaLegacySuccessor(distribution, resumed), true);
    const otherCurrent = { ...current, meId: "source", myHand: [], currentAction: {
      version: 3, kind: "trigger", actorId: "guo", triggerEvent: "damage_suffered", legalActions: [] } };
    const otherResumed = { ...resumed, meId: "source", myHand: [card], timeline: [root, { ...arrival,
      privateToPlayerId: "source", privateHandTransfer: { ...arrival.privateHandTransfer, recipientId: "source" } }] };
    assert.equal(localRoomReadCapability(otherCurrent), "local-coherent");
    assert.equal(localRoomReadCapability(otherResumed), "local-coherent");
    assert.equal(isLocalGuoJiaLegacyPostHint(otherCurrent, otherResumed, "trigger", "guo_jia_legacy"), false);
    const olderFact = { ...fact, eventId: "older-damage", rootEventId: "older-root",
      identity: { ...identity, interactionId: "older-interaction", rootFrameId: "older-frame" }, frameId: "older-frame",
      committedOutcome: { ...fact.committedOutcome, eventId: "older-damage", rootEventId: "older-root" } };
    const olderRoot = { ...root, id: "older-root" };
    assert.equal(localRoomReadCapability({ ...otherResumed, timeline: [olderRoot, ...otherResumed.timeline],
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [olderFact, fact] } }), "local-coherent");
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalGuoJiaLegacyFromPost: (before, after, _view, action, provider) => isLocalGuoJiaLegacyPostHint(before, after, action, provider),
      retainLocalCoherentResult: (candidate) => isLocalGuoJiaLegacySuccessor(h.store.getSnapshot(), candidate) });
    h.queue(json(current)); assert.ok(await h.gateway.restoreSavedSession());
    h.queue(v1Response({ value: current })); assert.ok(await h.gateway.refresh());
    for (const [provider, successor] of [["guo_jia_legacy", distribution], ["private_card_distribution", resumed]]) {
      const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...before, meId: "source" } }), () => fresh.promise);
      const command = h.gateway.command({ action: "trigger", name: "Guo", code: "ABCDE", room: before, extra: { providerId: provider } });
      await nextTurn();
      try {
        assert.equal(h.store.getSnapshot(), before);
        assert.equal(h.roomCalls.length, count);
        assert.equal(h.store.getClockSnapshot(), null);
        assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      } finally { fresh.resolve(v1Response({ value: successor })); }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, count + 1);
      assert.ok(h.store.getClockSnapshot());
    }
    assert.equal(h.store.getSnapshot().myHand[0].id, card.id);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Stargazing uses the viewer's clocked private reorder and resumes", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const cards = ["A", "2", "3", "4"].map((rank) => ({ id: `deck-${rank}`, kind: "Attack", suit: "♠", rank }));
    const players = [{ id: "zhuge", name: "Zhuge", hero: "zhuge-liang", seat: 0, alive: true, isTestPlayer: true },
      ...[1, 2, 3].map((seat) => ({ id: `p${seat}`, name: `P${seat}`, seat, alive: true, isTestPlayer: true }))];
    const choice = room("ABCDE", "zhuge", { isTestRoom: true, isTestController: true, isMyTurn: true, isMyAction: true,
      turnSeat: 0, phase: "response", players, actionRevision: "choice", myHand: [],
      currentAction: { version: 3, kind: "trigger", actorId: "zhuge", triggerEvent: "turn_start", legalActions: ["trigger", "decline_trigger"],
        triggerOptions: [{ effectId: "zhuge_liang_stargazing", label: "Stargazing", selection: null }] } });
    const reorder = { ...choice, actionRevision: "reorder", currentAction: { version: 3, kind: "deck_reorder", actorId: "zhuge",
      legalActions: ["trigger"], deckReorder: { cards, minTop: 0, maxTop: 4 } } };
    const resumed = { ...choice, phase: "draw", actionRevision: "draw", currentAction: { version: 3, kind: "turn", actorId: "zhuge", legalActions: [] } };
    assert.equal(localRoomReadCapability(choice), "local-coherent");
    assert.equal(localRoomReadCapability(reorder), "local-coherent");
    assert.equal(localRoomReadCapability({ ...reorder, meId: "p1" }), undefined);
    assert.equal(localRoomReadCapability({ ...reorder, currentAction: { ...reorder.currentAction,
      deckReorder: { ...reorder.currentAction.deckReorder, cards: [cards[0], cards[0], ...cards.slice(2)] } } }), undefined);
    assert.equal(isLocalStargazingPostHint(choice, choice, "decline_trigger", undefined), true);
    assert.equal(isLocalStargazingSuccessor(choice, resumed), true);
    assert.equal(isLocalStargazingSuccessor(reorder, resumed), true);
    assert.equal(isLocalStargazingSuccessor(reorder, { ...resumed, meId: "p1" }), false);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalStargazingFromPost: (before, after, _view, action, provider) => isLocalStargazingPostHint(before, after, action, provider),
      retainLocalCoherentResult: (candidate) => isLocalStargazingSuccessor(h.store.getSnapshot(), candidate) });
    h.queue(json(choice)); assert.ok(await h.gateway.restoreSavedSession());
    h.queue(v1Response({ value: choice })); assert.ok(await h.gateway.refresh());
    for (const [provider, successor] of [["zhuge_liang_stargazing", reorder], ["private_deck_reorder", resumed]]) {
      const before = h.store.getSnapshot(), count = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...before, meId: "p1" } }), () => fresh.promise);
      const command = h.gateway.command({ action: "trigger", name: "Zhuge", code: "ABCDE", room: before,
        extra: { providerId: provider, ...(provider === "private_deck_reorder" ? { topCardIds: [cards[0].id], bottomCardIds: cards.slice(1).map((card) => card.id) } : {}) } });
      await nextTurn();
      try {
        assert.equal(h.store.getSnapshot(), before);
        assert.equal(h.roomCalls.length, count);
        assert.equal(h.store.getClockSnapshot(), null);
        assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      } finally { fresh.resolve(v1Response({ value: successor })); }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, count + 1);
      assert.ok(h.store.getClockSnapshot());
    }
    assert.equal(h.store.getSnapshot().phase, "draw");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Retaliation publishes only the authorized clocked physical transfer", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const card = { id: "selected", kind: "Dodge", suit: "♥", rank: "3" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const damage = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "root",
      resolutionId: "resolution", frameId: "frame", identity, category: "DAMAGE_APPLIED", actorId: "player-2",
      affectedPlayerIds: ["player-1"], committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC",
        eventId: "damage", rootEventId: "root", identity, source: { kind: "damage", label: "Attack", cardKind: "Attack" },
        changes: [{ kind: "DAMAGE_APPLIED", playerId: "player-1", amount: 1 }] } };
    const players = [{ id: "player-1", name: "Viewer", hero: "simayi", alive: true, handCount: 2, equipmentCards: [], judgementCards: [] },
      { id: "player-2", name: "Attacker", alive: true, handCount: 1, equipmentCards: [], judgementCards: [] }];
    const current = room("ABCDE", "player-1", { phase: "response", isMyAction: true, players,
      currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: "damage_suffered",
        legalActions: ["trigger", "decline_trigger"], triggerOptions: [{ effectId: "sima_yi_fankui", label: "Retaliation",
          selection: { type: "target_cards", targetId: "player-2", min: 1, max: 1, eligibleKeys: ["hand:0"] } }] },
      timeline: [{ type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack }],
      presentationSnapshot: { interaction: { semantics: "PROVEN", interactionId: "interaction", rootFrameId: "frame" },
        publicEventFacts: [damage], cardAcquisitionSettlements: [] } });
    const proof = { semantics: "PROVEN", acquisitionKind: "RETALIATION", providerId: "sima_yi_fankui",
      eventId: "settlement", rootEventId: "root", rootResolutionId: "resolution", interactionId: "interaction", rootFrameId: "frame",
      sourceId: "player-1", targetId: "player-2", sourceZone: "hand", affectedCardOwnerId: "player-2",
      destinationZone: "hand", destinationOwnerId: "player-1", outcome: "RETALIATION_RESOLVED" };
    const receipt = { semantics: "PRIVATE_PROVEN", acquisitionKind: "RETALIATION", roomCode: "ABCDE", viewerId: "player-1",
      role: "TAKER", settlementEventId: "settlement", rootEventId: "root", rootResolutionId: "resolution",
      sourceId: "player-1", targetId: "player-2", sourceZone: "hand", physicalCardId: card.id,
      transferId: "transfer", committedAt: wireNow - 1, eligibleUntil: wireNow + 12000, card };
    const transfer = { type: "card", id: "transfer", action: "gain", presentation: false, privateToPlayerId: "player-1", card,
      privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "transfer", cardId: card.id, recipientId: "player-1",
        sourceZone: "hand", sourcePlayerId: "player-2", destinationZone: "hand", rootEventId: "root", rootResolutionId: "resolution" } };
    const successor = { ...current, phase: "play", actionRevision: "revision-2",
      currentAction: { version: 3, kind: "turn", actorId: "player-2", legalActions: [] },
      myHand: [card], timeline: [...current.timeline, transfer],
      privateStealParticipantResult: receipt, privateStealResult: { semantics: "PRIVATE_PROVEN", roomCode: "ABCDE",
        eventId: "settlement", rootEventId: "root", rootResolutionId: "resolution", sourceId: "player-1",
        targetId: "player-2", sourceZone: "hand", card },
      presentationSnapshot: { ...current.presentationSnapshot, cardAcquisitionSettlements: [proof] } };
    assert.equal(isLocalRetaliationRead(current), true);
    assert.equal(isLocalRetaliationRead({ ...current, presentationSnapshot: { ...current.presentationSnapshot,
      interaction: { ...current.presentationSnapshot.interaction, rootFrameId: "other-frame" } } }), false);
    const intent = localRetaliationPostIntent(current, "trigger", "sima_yi_fankui", ["hand:0"]);
    assert.equal(Boolean(intent), true);
    assert.equal(isLocalRetaliationSuccessor(current, successor, intent), true);
    assert.equal(isLocalRetaliationSuccessor(current, { ...successor, privateStealParticipantResult: null }, intent), false);
    const publicCard = { ...card, id: "equipment", kind: "GreenDragonBlade" };
    const publicCurrent = { ...current, players: [players[0], { ...players[1], equipmentCards: [publicCard] }],
      currentAction: { ...current.currentAction, triggerOptions: [{ ...current.currentAction.triggerOptions[0],
        selection: { ...current.currentAction.triggerOptions[0].selection, eligibleKeys: [publicCard.id] } }] } };
    const publicIntent = localRetaliationPostIntent(publicCurrent, "trigger", "sima_yi_fankui", [publicCard.id]);
    const publicSuccessor = { ...successor, myHand: [publicCard], privateStealParticipantResult: null, privateStealResult: null,
      timeline: [current.timeline[0], { ...transfer, card: publicCard, privateHandTransfer: {
        ...transfer.privateHandTransfer, cardId: publicCard.id, sourceZone: "equipment" } }],
      presentationSnapshot: { ...current.presentationSnapshot, cardAcquisitionSettlements: [{
        ...proof, sourceZone: "equipment", affectedCardFace: publicCard,
      }] } };
    assert.equal(Boolean(publicIntent), true);
    assert.equal(isLocalRetaliationSuccessor(publicCurrent, publicSuccessor, publicIntent), true);
    assert.equal(isLocalRetaliationSuccessor(publicCurrent, { ...publicSuccessor, myHand: [] }, publicIntent), false);
    let pendingIntent = null;
    const h = v1Harness({
      readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalRetaliationFromPost: (before, after, view, action, provider, keys) => {
        pendingIntent = localRetaliationPostIntent(before, action, provider, keys);
        return Boolean(pendingIntent && view.instance && after.code === before.code);
      },
      retainLocalCoherentResult: (candidate) => Boolean(pendingIntent && isLocalRetaliationSuccessor(h.store.getSnapshot(), candidate, pendingIntent)),
    });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    assert.equal(localRoomReadCapability(h.store.getSnapshot()), "local-coherent");
    h.queue(v1Response({ value: current }));
    await h.gateway.refresh();
    assert.ok(h.gateway.view.instance);
    const before = h.store.getSnapshot(), calls = h.roomCalls.length, fresh = deferred();
    h.queue(json({ room: successor }), () => fresh.promise);
    const command = h.gateway.command({ action: "trigger", name: "Viewer", code: "ABCDE", room: before,
      extra: { providerId: "sima_yi_fankui", cardKeys: ["hand:0"] } });
    await nextTurn();
    assert.equal(h.roomCalls.length, calls);
    assert.equal(h.store.getSnapshot(), before);
    assert.equal(h.store.getClockSnapshot(), null);
    fresh.resolve(v1Response({ value: successor }));
    assert.equal(await command, true);
    assert.equal(h.roomCalls.length, calls + 1);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local committed loss publishes only a scoped clocked successor", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    for (const equipment of [true, false]) {
      const effectId = equipment ? "sun_shangxiang_daredevil" : "lu_xun_second_wind";
      const event = equipment ? "equipment_lost" : "hand_lost", zone = equipment ? "equipment" : "hand";
      const card = { id: "physical", kind: equipment ? "GreenDragonBlade" : "Dodge", suit: "♥", rank: "3" };
      const rootCard = { id: "root-card", kind: equipment ? "Dismantle" : "Attack", suit: "♠", rank: "A" };
      const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
      const change = equipment
        ? { kind: "CARD_DISCARDED", playerId: "player-1", amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" }
        : { kind: "CARD_TRANSFERRED", fromPlayerId: "player-1", toPlayerId: "player-2", amount: 1, fromZone: "HAND", toZone: "HAND" };
      const fact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "loss", rootEventId: "root", identity,
        category: equipment ? "CARD_DISCARDED" : "SKILL_USED",
        affectedPlayerIds: equipment ? ["player-1"] : ["player-1", "player-2"],
        committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "loss", rootEventId: "root", identity, changes: [change] } };
      const proof = { semantics: "PROVEN", eventId: "loss", rootEventId: "root", rootResolutionId: "resolution",
        sourceId: "player-2", targetId: "player-1", sourceZone: zone, affectedCardOwnerId: "player-1",
        destinationZone: equipment ? "discard" : "hand", destinationOwnerId: equipment ? null : "player-2",
        outcome: equipment ? "DISMANTLE_RESOLVED" : "RETALIATION_RESOLVED",
        ...(equipment ? { affectedCardFace: card } : { acquisitionKind: "RETALIATION", providerId: "sima_yi_fankui",
          interactionId: "interaction", rootFrameId: "frame" }) };
      const origin = { semantics: "PROVEN", originEventId: "loss", triggerNoticeEventId: "notice",
        event, affectedPlayerId: "player-1", lossZone: zone, count: 1 };
      const timeline = [
        { type: "card", id: "root", action: "play", card: rootCard, resolutionId: "resolution" },
        equipment
          ? { type: "card", id: "loss", action: "discard", card, resolutionId: "resolution", publicDismantleSettlement: proof }
          : { type: "message", id: "loss", message: "Public transfer", resolutionId: "resolution", publicCardAcquisitionSettlement: proof },
        { type: "message", id: "notice", message: "Trigger available" },
      ];
      const receipt = equipment ? null : { semantics: "PRIVATE_PROVEN", acquisitionKind: "RETALIATION", roomCode: "ABCDE",
        viewerId: "player-1", role: "FORMER_OWNER", settlementEventId: "loss", rootEventId: "root", rootResolutionId: "resolution",
        sourceId: "player-2", targetId: "player-1", sourceZone: "hand", physicalCardId: card.id,
        committedAt: wireNow - 1, eligibleUntil: wireNow + 12000, card };
      const raw = room("ABCDE", "player-1", { phase: "response", isMyAction: true, serverNow: wireNow,
        players: [{ id: "player-1", name: "Viewer", hero: equipment ? "sun-shangxiang" : "lu-xun", alive: true, equipmentCards: [], judgementCards: [] },
          { id: "player-2", name: "Source", alive: true, equipmentCards: [], judgementCards: [] }],
        myHand: [], timeline, privateStealParticipantResult: receipt,
        currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: event, triggerOrigin: origin,
          presentation: { resolutionId: "resolution", readyAfterEventId: "notice" }, legalActions: ["trigger", "decline_trigger"],
          triggerOptions: [{ effectId, label: "Trigger", selection: null }] },
        presentationSnapshot: { publicEventFacts: [fact], dismantleSettlements: equipment ? [proof] : [],
          stealSettlements: [], cardAcquisitionSettlements: equipment ? [] : [proof] } });
      const current = normalizeRoomData(raw);
      assert.deepEqual(current.currentAction.triggerOrigin, origin);
      assert.equal(isLocalCommittedLossWindow(current), true);
      const intent = localCommittedLossPostIntent(current, "trigger", effectId, undefined);
      assert.ok(intent);
      assert.ok(localCommittedLossPostIntent(current, "decline_trigger", undefined, undefined));
      assert.equal(localCommittedLossPostIntent(current, "trigger", "other", undefined), null);
      assert.equal(localCommittedLossPostIntent({ ...current, currentAction: { ...current.currentAction, triggerOrigin: undefined } }, "trigger", effectId, undefined), null);
      assert.equal(localCommittedLossPostIntent({ ...current, presentationSnapshot: { ...current.presentationSnapshot, publicEventFacts: [fact, fact] } }, "trigger", effectId, undefined), null);
      if (equipment) {
        const steal = { ...proof, outcome: "STEAL_RESOLVED", destinationZone: "hand", destinationOwnerId: "player-2" };
        const stealFact = { ...fact, category: "CARD_TRANSFERRED", committedOutcome: { ...fact.committedOutcome,
          changes: [{ kind: "CARD_TRANSFERRED", fromPlayerId: "player-1", toPlayerId: "player-2", amount: 1, fromZone: "EQUIPMENT", toZone: "HAND" }] } };
        const stealRoom = { ...current, timelineHistory: undefined, timeline: [
          { ...timeline[0], card: { ...rootCard, kind: "Steal" } }, { type: "message", id: "loss", message: "Public transfer", resolutionId: "resolution" }, timeline[2],
        ], presentationSnapshot: { ...current.presentationSnapshot, publicEventFacts: [stealFact], dismantleSettlements: [],
          stealSettlements: [steal], cardAcquisitionSettlements: [{ ...steal, acquisitionKind: "STEAL", providerId: "steal_card" }] } };
        assert.ok(localCommittedLossPostIntent(stealRoom, "trigger", effectId, undefined), "the shared Steal owner is counted once");
        assert.equal(localCommittedLossPostIntent({ ...stealRoom, presentationSnapshot: { ...stealRoom.presentationSnapshot,
          cardAcquisitionSettlements: [steal, steal] } }, "trigger", effectId, undefined), null, "duplicate shared proofs still fail closed");
      }
      const successor = { ...raw, phase: "play", actionRevision: "revision-2", isMyAction: false,
        currentAction: { version: 3, kind: "turn", actorId: "player-2", legalActions: [] } };
      const normalizedSuccessor = normalizeRoomData(successor);
      assert.equal(isLocalCommittedLossSuccessor(current, normalizedSuccessor, intent), true);
      assert.equal(isLocalCommittedLossSuccessor(current, { ...normalizedSuccessor, meId: "player-2" }, intent), false);
      assert.equal(isLocalCommittedLossSuccessor(current, { ...normalizedSuccessor, presentationSnapshot: { ...current.presentationSnapshot, publicEventFacts: [] } }, intent), false);
      let pending = null, checked = null, postAccepted = false, callbackInvoked = false;
      const h = v1Harness({
        readCapability: candidate => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        canRefreshLocalCommittedLossFromPost: (before, after, view, action, provider, keys) => {
          callbackInvoked = true;
          pending = localCommittedLossPostIntent(before, action, provider, keys);
          postAccepted = Boolean(pending && view.instance && after.code === before.code);
          return postAccepted;
        },
        validateLocalCommittedLossResult: candidate => {
          checked = pending ? isLocalCommittedLossSuccessor(h.store.getSnapshot(), candidate, pending) : null;
          return checked;
        },
      });
      h.queue(json(raw));
      await h.gateway.restoreSavedSession();
      h.queue(v1Response({ value: raw }));
      await h.gateway.refresh();
      assert.ok(h.gateway.view.instance);
      const before = h.store.getSnapshot(), calls = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: successor }), () => fresh.promise);
      const command = h.gateway.command({ action: "trigger", name: "Viewer", code: "ABCDE", room: before, extra: { providerId: effectId } });
      await nextTurn();
      assert.equal(h.store.getSnapshot(), before);
      fresh.resolve(v1Response({ value: successor }));
      const result = await command;
      if (!result) console.error("committed-loss stages", { equipment, callbackInvoked, postAccepted, checked, errors: h.errors,
        requests: h.requests.map(({ method, mode }) => ({ method, mode })), bound: Boolean(h.gateway.view.instance),
        revisionChanged: h.store.getSnapshot()?.actionRevision === "revision-2" });
      assert.equal(result, true);
      assert.equal(h.roomCalls.length, calls + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("Da Qiao Deflection publishes the exact hand or equipped Weapon payment and redirect only from a clocked read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const payment = { id: "payment", kind: "Peach", suit: "♥", rank: "3" };
    const other = { id: "other", kind: "Dodge", suit: "♣", rank: "7" };
    const identity = { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: 2 };
    const scene = { ...identity, semantics: "PROVEN", rootFrameId: "frame", activeFrameId: "frame",
      stage: "ATTACK_RESPONSE", effect: "card", continuity: { relation: "ROOT_FRAME" },
      sourceId: "player-2", activeSourceId: "player-2", targetIds: ["player-1"], activeTargetIds: ["player-1"],
      decisionActorId: "player-1", activeResolverId: "player-1" };
    const root = { ...identity, semantics: "PROVEN", action: "ATTACK", cardKind: "Attack", physicalCardKind: "Attack",
      rootFrameId: "frame", activeFrameId: "frame", rootEventId: "root", sourceId: "player-2", targetId: "player-1" };
    const players = [
      { id: "player-1", name: "Da Qiao", seat: 0, hero: "daqiao", alive: true, equipmentCards: [] },
      { id: "player-2", name: "Attacker", seat: 1, alive: true, equipmentCards: [] },
      { id: "player-3", name: "Recipient", seat: 2, alive: true, equipmentCards: [] },
    ];
    const rootEvent = { type: "card", id: "root", action: "play", card: attack, resolutionId: "resolution" };
    const before = room("ABCDE", "player-1", { phase: "response", turnSeat: 1, isMyAction: true, players,
      publicPresentationTurn: { epoch: 4, startPublicSequence: null }, myHand: [payment, other], timeline: [rootEvent],
      currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: "attack_targeted",
        legalActions: ["trigger", "decline_trigger"], presentation: { resolutionId: "resolution", readyAfterEventId: "notice" },
        triggerOptions: [{ effectId: "daqiao_deflection", label: "Deflection",
          selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["payment", "other"], targetIds: ["player-3"] } }] },
      presentationSnapshot: { identity, interaction: scene, rootAction: root, deflectionActions: [] } });
    const nextIdentity = { ...identity, checkpointId: "next", presentationRevision: 3 };
    const proof = { semantics: "PROVEN", effectId: "daqiao_deflection", eventId: "cost-event", costCardId: payment.id,
      costCard: payment, actorId: "player-1", rootEventId: "root", rootResolutionId: "resolution", rootCardId: attack.id,
      interactionId: "interaction", rootFrameId: "frame", sourceId: "player-2", originalTargetId: "player-1", replacementTargetId: "player-3" };
    const costEvent = { type: "cards", id: "cost-event", action: "discard", cards: [payment], resolutionId: "resolution" };
    const after = { ...before, actionRevision: "revision-2", isMyAction: false, myHand: [other], timeline: [rootEvent, costEvent],
      currentAction: { version: 3, kind: "response", actorId: "player-3", legalActions: [] },
      presentationSnapshot: { identity: nextIdentity, interaction: { ...scene, ...nextIdentity, activeTargetIds: ["player-3"],
        decisionActorId: "player-3", activeResolverId: "player-3" },
        rootAction: { ...root, ...nextIdentity, targetId: "player-3" }, deflectionActions: provenDeflectionActions([proof]) } };
    const current = normalizeRoomData(before), successor = normalizeRoomData(after);
    const extra = { providerId: "daqiao_deflection", cardIds: [payment.id], targetId: "player-3" };
    assert.equal(isLocalDeflectionRead(current), true);
    const intent = localDeflectionPostIntent(current, "trigger", extra);
    assert.deepEqual(intent, { cardId: payment.id, targetId: "player-3" });
    assert.equal(localDeflectionPostIntent(current, "trigger", { ...extra, cardIds: ["equipment"] }), null);
    assert.equal(localDeflectionPostIntent(current, "trigger", { ...extra, targetId: "player-2" }), null);
    assert.equal(isLocalDeflectionRead({ ...current, isMyAction: false }), false);
    assert.equal(isLocalDeflectionSuccessor(current, successor, intent, current.actionRevision), true);
    assert.equal(isLocalDeflectionSuccessor(current, { ...successor, meId: "player-2" }, intent, current.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(current, { ...successor, timeline: [rootEvent] }, intent, current.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(current, { ...successor, myHand: [payment, other] }, intent, current.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(current, { ...successor, presentationSnapshot: { ...successor.presentationSnapshot,
      deflectionActions: [proof, proof] } }, intent, current.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(current, { ...successor, presentationSnapshot: { ...successor.presentationSnapshot,
      deflectionActions: [null] } }, intent, current.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(current, successor, { ...intent, cardId: other.id }, current.actionRevision), false);
    const weapon = { id: "equipped-weapon", kind: "BlueSteelSword", suit: "♠", rank: "2" };
    const equippedPlayers = [{ ...players[0], equipmentCards: [weapon] }, ...players.slice(1)];
    const equippedBefore = { ...before, players: equippedPlayers, currentAction: { ...before.currentAction,
      triggerOptions: [{ ...before.currentAction.triggerOptions[0], selection: {
        ...before.currentAction.triggerOptions[0].selection, eligibleCardIds: [payment.id, other.id, weapon.id],
      } }] } };
    const equippedProof = { ...proof, costCardId: weapon.id, costCard: weapon };
    const equippedAfter = { ...after, players, myHand: before.myHand,
      timeline: [rootEvent, { ...costEvent, cards: [weapon] }], presentationSnapshot: {
        ...after.presentationSnapshot, deflectionActions: provenDeflectionActions([equippedProof]),
      } };
    const equippedExtra = { ...extra, cardIds: [weapon.id] };
    const equippedCurrent = normalizeRoomData(equippedBefore), equippedSuccessor = normalizeRoomData(equippedAfter);
    const equippedIntent = localDeflectionPostIntent(equippedCurrent, "trigger", equippedExtra);
    assert.deepEqual(equippedIntent, { cardId: weapon.id, targetId: "player-3" });
    assert.equal(isLocalDeflectionSuccessor(equippedCurrent, equippedSuccessor, equippedIntent, equippedCurrent.actionRevision), true);
    assert.equal(isLocalDeflectionSuccessor(equippedCurrent, { ...equippedSuccessor, players: equippedPlayers }, equippedIntent, equippedCurrent.actionRevision), false);
    assert.equal(isLocalDeflectionSuccessor(equippedCurrent, { ...equippedSuccessor, timeline: [rootEvent, costEvent] }, equippedIntent, equippedCurrent.actionRevision), false);
    assert.equal(localDeflectionPostIntent({ ...equippedCurrent, myHand: [...equippedCurrent.myHand, weapon] }, "trigger", equippedExtra), null);
    assert.equal(localDeflectionPostIntent({ ...equippedCurrent, players: [players[0], { ...players[1], equipmentCards: [weapon] }, players[2]] }, "trigger", equippedExtra), null);
    const armor = { ...weapon, kind: "NioShield" };
    assert.equal(localDeflectionPostIntent({ ...equippedCurrent, players: [{ ...players[0], equipmentCards: [armor] }, ...players.slice(1)] }, "trigger", equippedExtra), null);
    for (const [initial, result, submission] of [[before, after, extra], [equippedBefore, equippedAfter, equippedExtra]]) {
      const h = v1Harness({
        readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        localDeflectionPostIntent: (value, _view, action, selection) => localDeflectionPostIntent(value, action, selection),
        retainLocalDeflectionResult: (value, _view, selected, revision) => isLocalDeflectionSuccessor(h.store.getSnapshot(), value, selected, revision),
      });
      h.queue(json(initial));
      assert.ok(await h.gateway.restoreSavedSession());
      assert.equal(h.gateway.view.instance, null);
      h.queue(v1Response({ value: initial }));
      const unbound = h.store.getSnapshot();
      assert.equal(await h.gateway.command({ action: "trigger", name: "Da Qiao", code: "ABCDE", room: unbound, extra: submission }), false);
      assert.equal(h.requests.at(-1).method, "GET");
      assert.ok(h.gateway.view.instance);
      const saved = h.store.getSnapshot(), calls = h.roomCalls.length, fresh = deferred();
      h.queue(json({ room: { ...result, actionRevision: "untrusted-post", presentationSnapshot: { ...result.presentationSnapshot, deflectionActions: [] } } }), () => fresh.promise);
      const command = h.gateway.command({ action: "trigger", name: "Da Qiao", code: "ABCDE", room: saved, extra: submission });
      await nextTurn();
      try {
        assert.strictEqual(h.store.getSnapshot(), saved);
        assert.equal(h.roomCalls.length, calls);
        assert.deepEqual([h.requests.at(-1).mode, h.requests.at(-1).tag], ["v1", null]);
      } finally { fresh.resolve(v1Response({ value: result })); }
      assert.equal(await command, true);
      assert.equal(h.roomCalls.length, calls + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local damage reactions publish only proven clocked outcomes", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const fact = (eventId, category, actorId, affectedPlayerIds, extra = {}) => ({
      semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root", frameId: "frame",
      identity, resolutionId: "resolution", category, actorId, affectedPlayerIds, ...extra,
    });
    const outcome = (eventId, category, actorId, affectedPlayerIds, source, changes) => ({
      semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root", frameId: "frame",
      identity, order: 2, category, actorId, affectedPlayerIds, source, changes,
    });
    const root = fact("root", "CARD_PLAYED", "player-1", ["player-2"]);
    const damage = fact("damage", "DAMAGE_APPLIED", "player-1", ["player-2"], {
      committedOutcome: outcome("damage", "DAMAGE_APPLIED", "player-1", ["player-2"],
        { kind: "damage", label: "Attack", cardKind: "Attack" }, [{ kind: "DAMAGE_APPLIED", playerId: "player-2", amount: 1 }]),
    });
    const recovery = fact("recovery", "SKILL_USED", "player-1", ["player-1"], {
      effect: { kind: "recover_player" },
      committedOutcome: outcome("recovery", "SKILL_USED", "player-1", ["player-1"],
        { kind: "other", label: "Triumphant" }, [{ kind: "HP_RECOVERED", playerId: "player-1", amount: 1 }]),
    });
    const timeline = [
      { type: "card", id: "root", action: "play", player: "Source", target: "Hua Xiong",
        card: { id: "red-attack", kind: "Attack", suit: "♥", rank: "A" }, resolutionId: "resolution" },
      { type: "message", id: "damage", message: "Damage", resolutionId: "resolution" },
      { type: "message", id: "notice", message: "Optional reaction", resolutionId: "resolution" },
    ];
    const raw = room("ABCDE", "player-1", { phase: "response", isMyAction: true, isMyTurn: true, serverNow: wireNow,
      players: [{ id: "player-1", name: "Source", hero: "liu-bei", alive: true },
        { id: "player-2", name: "Hua Xiong", hero: "huaxiong", alive: true }], timeline,
      currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: "damage_suffered",
        legalActions: ["trigger", "decline_trigger"], presentation: { resolutionId: "resolution", readyAfterEventId: "notice" },
        triggerOptions: [{ effectId: "hua_xiong_triumphant", label: "Triumphant",
          selection: { type: "choice", choices: [{ id: "recover", label: "Recover 1 HP" }, { id: "draw", label: "Draw 1 card" }], eligibleHandKeys: [] } }] },
      presentationSnapshot: { publicEventFacts: [root, damage], interaction: { semantics: "PROVEN", stage: "DAMAGE",
        interactionId: "interaction", rootFrameId: "frame", activeFrameId: "frame", parentFrameId: null,
        activeSourceId: "player-1", activeResolverId: "player-1", decisionActorId: "player-1", activeTargetIds: ["player-2"] } },
    });
    const current = normalizeRoomData(raw);
    const recoveryEvent = { type: "message", id: "recovery", message: "Triumphant resolved", effectNotice: true,
      resolutionId: "resolution", publicFact: { semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED",
        interactionId: "interaction", frameId: "frame", rootEventId: "root", actorId: "player-1",
        affectedPlayerIds: ["player-1"], committedIdentity: identity, effect: { kind: "recover_player", effectId: "hua_xiong_triumphant" } } };
    const successor = normalizeRoomData({ ...raw, phase: "play-struck", actionRevision: "revision-2", timeline: [...timeline, recoveryEvent],
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["play_card"] },
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [root, damage, recovery] } });
    assert.equal(isLocalTriumphantRead(current), true);
    assert.equal(localRoomReadCapability(current), "local-coherent");
    assert.equal(isLocalTriumphantPostHint(current, successor, "trigger", "hua_xiong_triumphant", "recover"), true);
    assert.equal(isLocalTriumphantPostHint(current, successor, "trigger", "hua_xiong_triumphant", "draw"), false);
    assert.equal(isLocalTriumphantSuccessor(current, successor), true);
    assert.equal(isLocalTriumphantSuccessor(current, { ...successor, meId: "player-2" }), false);
    assert.equal(isLocalTriumphantSuccessor(current, { ...successor, presentationSnapshot: {
      ...successor.presentationSnapshot, retainedPublicEventFacts: [root, damage],
    } }), false);
    let scope = null;
    const h = v1Harness({
      readCapability: candidate => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      canRefreshLocalTriumphantFromPost: (before, after, view, action, provider, choice) => {
        if (!view.instance || !isLocalTriumphantPostHint(before, after, action, provider, choice)) return false;
        scope = { epoch: view.epoch, instance: view.instance, viewerId: view.viewerId };
        return true;
      },
      validateLocalTriumphantResult: (candidate, view) => scope ? Boolean(view.epoch === scope.epoch
        && view.instance === scope.instance && view.viewerId === scope.viewerId
        && isLocalTriumphantSuccessor(h.store.getSnapshot(), candidate)) : null,
    });
    h.queue(json(raw));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: raw }));
    await h.gateway.refresh();
    assert.ok(h.gateway.view.instance);
    const before = h.store.getSnapshot(), calls = h.roomCalls.length, fresh = deferred();
    h.queue(json({ room: successor }), () => fresh.promise);
    const command = h.gateway.command({ action: "trigger", name: "Source", code: "ABCDE", room: before,
      extra: { providerId: "hua_xiong_triumphant", choice: "recover" } });
    await nextTurn();
    assert.equal(h.store.getSnapshot(), before);
    fresh.resolve(v1Response({ value: successor }));
    assert.equal(await command, true);
    assert.equal(h.roomCalls.length, calls + 1);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
    assert.ok(h.store.getClockSnapshot());

    const source = "player-1", target = "player-2";
    const ganglieDamage = { ...damage, actorId: source, affectedPlayerIds: [target],
      committedOutcome: outcome("damage", "DAMAGE_APPLIED", source, [target],
        { kind: "damage", label: "Attack", cardKind: "Attack" }, [{ kind: "DAMAGE_APPLIED", playerId: target, amount: 1 }]) };
    const judgedCard = { id: "judged", kind: "Dodge", suit: "♠", rank: "2" };
    const reveal = { type: "card", id: "judgement", action: "reveal", judgement: true, player: "Xiahou", target: "Xiahou",
      card: judgedCard, resolutionId: "resolution" };
    const notice = { type: "message", id: "result", message: "Judgement", finalResult: true, actorId: target, resolutionId: "resolution" };
    const judgement = { semantics: "PROVEN", visibility: "PUBLIC", judgementId: "judgement",
      eventId: "judgement", phase: "ORIGINAL", status: "FINAL", targetId: target, judgingPlayerId: target,
      purpose: "ganglie", continuationKind: "damage_suffered", originatingAction: { eventId: "root", resolutionId: "resolution" },
      resolutionId: "resolution", causal: { interactionId: "interaction", frameId: "frame" }, judgementStatus: "satisfied",
      originalCard: judgedCard, effectiveCard: judgedCard };
    const gangliePlayers = [{ id: source, name: "Source", seat: 0, hero: "liu-bei", hp: 4, alive: true, isTestPlayer: true },
      { id: target, name: "Xiahou", seat: 1, hero: "xiahou-dun", hp: 3, alive: true, isTestPlayer: true }];
    const scene = { semantics: "PROVEN", stage: "DAMAGE", interactionId: "interaction", rootFrameId: "frame",
      activeFrameId: "frame", parentFrameId: null, activeSourceId: source, activeResolverId: target,
      decisionActorId: target, activeTargetIds: [target] };
    const initialTimeline = [{ ...timeline[0], target: "Xiahou" }, timeline[1]];
    const ganglieTimeline = [...initialTimeline, reveal, notice];
    const offered = normalizeRoomData(room("ABCDE", target, { isTestRoom: true, isTestController: true,
      phase: "response", isMyAction: true, isMyTurn: false, turnSeat: 0, players: gangliePlayers, serverNow: wireNow,
      publicPresentationTurn: { epoch: 1, startPublicSequence: null }, pending: { kind: "trigger" }, actionRevision: "offer",
      timeline: initialTimeline, currentAction: { version: 3, kind: "trigger", actorId: target, deadline: 0,
        triggerEvent: "damage_suffered", legalActions: ["trigger", "decline_trigger"], presentation: { resolutionId: "resolution", readyAfterEventId: "damage" },
        triggerOptions: [{ effectId: "xiahou_dun_ganglie", label: "Stauchness", selection: null }] },
      presentationSnapshot: { publicEventFacts: [ganglieDamage], interaction: scene } }));
    const choiceAction = { version: 3, kind: "trigger", actorId: source, deadline: wireNow + 10000,
      triggerEvent: "damage_suffered", legalActions: ["trigger"], presentation: { resolutionId: "resolution", readyAfterEventId: "result" },
      triggerOptions: [{ effectId: "xiahou_dun_ganglie", label: "Stauchness", allowDecline: false,
        selection: { type: "choice", choices: [{ id: "discard_two", label: "Discard" }, { id: "take_damage", label: "Damage" }],
          eligibleHandKeys: ["hand:0", "hand:1"], cardCountByChoice: { discard_two: 2 } } }] };
    const choiceScene = { ...scene, activeSourceId: target, activeResolverId: source, decisionActorId: source, activeTargetIds: [source] };
    const otherChoice = { ...offered, isMyAction: false, actionRevision: "choice", timelineHistory: ganglieTimeline, timeline: ganglieTimeline,
      currentAction: { ...choiceAction, legalActions: [], triggerOptions: [] },
      presentationSnapshot: { publicEventFacts: [ganglieDamage], interaction: choiceScene, publicJudgementPresentations: [judgement] } };
    const ownChoice = { ...otherChoice, meId: source, isMyAction: true, isMyTurn: true, actionRevision: "source-choice",
      myHand: [{ id: "private-source", kind: "Dodge", suit: "♥", rank: "A" }], currentAction: choiceAction };
    const consequence = { ...damage, eventId: "consequence", actorId: target, affectedPlayerIds: [source],
      committedOutcome: outcome("consequence", "DAMAGE_APPLIED", target, [source],
        { kind: "damage", label: "Stauchness" }, [{ kind: "DAMAGE_APPLIED", playerId: source, amount: 1 }]) };
    const resumedTimeline = [...ganglieTimeline, { type: "message", id: "consequence", message: "Damage", resolutionId: "resolution",
      publicFact: { category: "DAMAGE_APPLIED", committedIdentity: identity } }];
    const resumed = { ...ownChoice, phase: "play-struck", pending: null, actionRevision: "resumed",
      players: gangliePlayers.map(p => p.id === source ? { ...p, hp: 3 } : p),
      currentAction: { version: 3, kind: "turn", actorId: source, legalActions: ["play_card"] },
      timeline: resumedTimeline, timelineHistory: resumedTimeline,
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [ganglieDamage, consequence] } };
    assert.equal(isLocalGanglieRead(offered), true);
    assert.equal(localGangliePostIntent(offered, "trigger", { providerId: "xiahou_dun_ganglie" }), "judge");
    assert.equal(localGangliePostIntent(offered, "start_response_timer", {}), "arm");
    assert.equal(isLocalGanglieSuccessor(offered, { ...offered, currentAction: { ...offered.currentAction, deadline: wireNow + 10000 } }, "arm"), true);
    assert.equal(isLocalGanglieSuccessor(offered, otherChoice, "judge"), true);
    assert.equal(isLocalGanglieSuccessor(offered, { ...otherChoice, presentationSnapshot: {
      ...otherChoice.presentationSnapshot, publicJudgementPresentations: [{ ...judgement, judgementStatus: "unsatisfied" }],
    } }, "judge"), false);
    assert.equal(isLocalGanglieRead(ownChoice), true);
    assert.equal(localGangliePostIntent(ownChoice, "trigger", { providerId: "xiahou_dun_ganglie", choice: "take_damage" }), "take_damage");
    assert.equal(localGangliePostIntent(ownChoice, "trigger", { providerId: "xiahou_dun_ganglie", choice: "discard_two" }), null);
    assert.equal(isLocalGanglieSuccessor(ownChoice, resumed, "take_damage"), true);
    assert.equal(isLocalGanglieSuccessor(ownChoice, { ...resumed, presentationSnapshot: {
      ...resumed.presentationSnapshot, retainedPublicEventFacts: [ganglieDamage, { ...consequence, rootEventId: "other" }],
    } }, "take_damage"), false);
    const lethalChoice = { ...ownChoice, players: gangliePlayers.map(p => p.id === source ? { ...p, hp: 1 } : p) };
    const deadline = wireNow + 8000;
    const dyingWindow = { semantics: "PROVEN", mode: "DYING_PEACH", windowId: "ganglie-window",
      requesterId: source, targetId: source, openedAt: wireNow, deadline, stage: "COLLECTING", expiryOwner: "canonical_server_v1" };
    const lethalDying = { ...resumed, phase: "dying", pending: { kind: "dying" },
      pendingDying: { kind: "dying", sourceId: target, targetId: source, deadline },
      players: gangliePlayers.map(p => p.id === source ? { ...p, hp: 0 } : p),
      currentAction: { version: 3, kind: "dying", actorId: source, deadline,
        sharedWindow: { windowId: dyingWindow.windowId, locked: false, choice: null }, legalActions: ["respond", "skip_rescue"] },
      presentationSnapshot: { ...resumed.presentationSnapshot, sharedResponseWindow: dyingWindow,
        interaction: { semantics: "PROVEN", stage: "DYING", interactionId: "interaction", rootFrameId: "frame",
          activeFrameId: "frame", parentFrameId: null, sourceId: source, targetIds: [target],
          activeSourceId: target, activeTargetIds: [source], activeResolverId: null } } };
    assert.equal(isLocalGanglieRead(lethalChoice), true);
    assert.equal(localGangliePostIntent(lethalChoice, "trigger", { providerId: "xiahou_dun_ganglie", choice: "take_damage" }), "take_damage");
    assert.equal(isLocalGanglieSuccessor(lethalChoice, lethalDying, "take_damage"), true);
    assert.equal(isLocalDyingPostHint(lethalDying, lethalDying, "respond"), true);
    assert.equal(isLocalDyingPostHint(lethalDying, lethalDying, "skip_rescue"), true);
    assert.equal(isLocalGanglieSuccessor(lethalChoice, { ...lethalDying, presentationSnapshot: {
      ...lethalDying.presentationSnapshot, interaction: { ...lethalDying.presentationSnapshot.interaction, interactionId: "other" },
    } }, "take_damage"), false);
    assert.equal(isLocalGanglieSuccessor(lethalChoice, { ...lethalDying, presentationSnapshot: {
      ...lethalDying.presentationSnapshot, sharedResponseWindow: { ...dyingWindow, expiryOwner: undefined },
    } }, "take_damage"), false);
    assert.equal(isLocalGanglieSuccessor(lethalChoice, { ...lethalDying, presentationSnapshot: {
      ...lethalDying.presentationSnapshot, retainedPublicEventFacts: [ganglieDamage, { ...consequence, rootEventId: "other" }],
    } }, "take_damage"), false);
    assert.equal(isLocalGanglieSuccessor(ownChoice, lethalDying, "take_damage"), false);
    const g = v1Harness({ readCapability: candidate => localRoomReadCapability(candidate ?? g.store.getSnapshot()),
      allowLegacyGanglieRead: isLocalGanglieRead,
      localGangliePostIntent: (current, view, action, extra) => g.store.getSnapshot() === current
        && view.active && view.viewerId === current.meId ? localGangliePostIntent(current, action, extra) : null,
      isLocalGanglieClockReady: view => Boolean(view.instance && g.store.getClockSnapshot()?.instance === view.instance),
      retainLocalGanglieResult: (current, candidate, view, intent) => view.viewerId === current.meId
        && g.store.getSnapshot()?.meId === view.viewerId && isLocalGanglieSuccessor(current, candidate, intent) });
    g.queue(json(offered));
    await g.gateway.restoreSavedSession();
    g.queue(v1Response({ value: offered }));
    await g.gateway.refresh();
    const gBefore = g.store.getSnapshot(), gFresh = deferred();
    g.queue(json({ room: ownChoice }), () => gFresh.promise);
    const ganglieCommand = g.gateway.command({ action: "trigger", name: "Xiahou", code: "ABCDE", room: gBefore,
      extra: { providerId: "xiahou_dun_ganglie" } });
    await nextTurn();
    assert.equal(g.store.getSnapshot(), gBefore);
    gFresh.resolve(v1Response({ value: otherChoice }));
    assert.equal(await ganglieCommand, true);
    assert.equal(g.store.getSnapshot().meId, target);
    assert.equal(g.requests.at(-1).url.searchParams.get("testViewerId"), target);
    assert.ok(g.store.getClockSnapshot());

    // The same existing damage-read regression also covers the mandatory Pan Feng draw.
    const axeIdentity = { interactionId: "axe-interaction", rootFrameId: "axe-frame", checkpointId: "axe-checkpoint", presentationRevision: 2 };
    const attackCard = { id: "axe-attack", kind: "Attack", suit: "♠", rank: "7" };
    const heldCard = { id: "axe-held", kind: "Dodge", suit: "♥", rank: "A" };
    const drawn = [{ id: "axe-draw-1", kind: "Peach", suit: "♥", rank: "2" },
      { id: "axe-draw-2", kind: "Attack", suit: "♣", rank: "3" }];
    const axeRoot = { type: "card", id: "axe-root", action: "play", actorId: source, player: "Source",
      target: "Target", card: attackCard, resolutionId: "axe-resolution" };
    const axeScene = { semantics: "PROVEN", stage: "ATTACK_RESPONSE", interactionId: "axe-interaction",
      rootFrameId: "axe-frame", activeFrameId: "axe-frame", parentFrameId: null, checkpointId: "axe-checkpoint",
      presentationRevision: 2, continuity: { relation: "ROOT_FRAME" }, sourceId: source, activeSourceId: source,
      targetIds: [target], activeTargetIds: [target], decisionActorId: target, activeResolverId: target };
    const axeBefore = normalizeRoomData(room("ABCDE", source, { isTestRoom: true, isTestController: true,
      phase: "response", isMyTurn: true, isMyAction: false, turnSeat: 0, serverNow: wireNow,
      publicPresentationTurn: { epoch: 1, startPublicSequence: null },
      players: [{ id: source, name: "Source", seat: 0, hero: "pan-feng", hp: 4, alive: true, isTestPlayer: true },
        { id: target, name: "Target", seat: 1, hero: "liu-bei", hp: 3, alive: true, isTestPlayer: true }],
      myHand: [heldCard], timeline: [axeRoot], pending: { kind: "response" },
      pendingAttack: { kind: "attack", sourceId: source, targetId: target, sequenceStartCardId: attackCard.id },
      currentAction: { version: 3, kind: "response", actorId: target, legalActions: [] },
      presentationSnapshot: { identity: { interactionId: "axe-interaction", checkpointId: "axe-checkpoint", presentationRevision: 2 },
        interaction: axeScene, rootAction: { semantics: "PROVEN", action: "ATTACK", cardKind: "Attack", physicalCardKind: "Attack",
          interactionId: "axe-interaction", rootFrameId: "axe-frame", activeFrameId: "axe-frame", checkpointId: "axe-checkpoint",
          presentationRevision: 2, rootEventId: "axe-root", sourceId: source, targetId: target } } }));
    const axeFact = (eventId, category, actorId, affectedPlayerIds, sourceProof, changes, extra = {}) => ({
      semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "axe-root", resolutionId: "axe-resolution",
      frameId: "axe-frame", identity: axeIdentity, category, actorId, affectedPlayerIds, ...extra,
      committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "axe-root", frameId: "axe-frame",
        identity: axeIdentity, category, actorId, affectedPlayerIds, source: sourceProof, changes },
    });
    const axeDamage = axeFact("axe-damage", "DAMAGE_APPLIED", source, [target],
      { kind: "damage", label: "Attack", cardKind: "Attack" }, [{ kind: "DAMAGE_APPLIED", playerId: target, amount: 1 }]);
    const axeSkill = axeFact("axe-skill", "SKILL_USED", source, [source], { kind: "skill", label: "Axe of Insanity" },
      [{ kind: "CARD_DRAWN", playerId: source, amount: 2, fromZone: "DECK", toZone: "HAND" }],
      { label: "Axe of Insanity", effect: { kind: "draw_cards" } });
    const axeHit = { semantics: "PROVEN", eventId: "axe-damage", rootEventId: "axe-root",
      rootResolutionId: "axe-resolution", sourceId: source, targetId: target, outcome: "ATTACK_DAMAGE_APPLIED" };
    const axeNotice = (fact) => ({ type: "message", id: fact.eventId, message: "Committed",
      resolutionId: "axe-resolution", publicFact: { semantics: "PROVEN", visibility: "PUBLIC", category: fact.category,
        interactionId: "axe-interaction", frameId: "axe-frame", rootEventId: "axe-root", actorId: source } });
    const receipts = drawn.map((card, index) => ({ type: "card", id: `axe-receipt-${index}`, action: "draw",
      drawPlayerId: source, privateToPlayerId: source, presentation: false, card,
      privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: `axe-receipt-${index}`, cardId: card.id,
        recipientId: source, sourceZone: "deck", destinationZone: "hand", committedAt: wireNow,
        revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS, rootEventId: "axe-root",
        rootResolutionId: "axe-resolution", interactionId: "axe-interaction", frameId: "axe-frame" } }));
    const axeAfter = { ...axeBefore, phase: "play-struck", pending: null, pendingAttack: null, isMyAction: true,
      actionRevision: "axe-after", players: axeBefore.players.map(p => p.id === target ? { ...p, hp: 2 } : p),
      myHand: [heldCard, ...drawn], currentAction: { version: 3, kind: "turn", actorId: source, legalActions: ["play_card"] },
      timelineHistory: [axeRoot, axeNotice(axeDamage), axeNotice(axeSkill), ...receipts],
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [axeDamage, axeSkill],
        attackHitSettlements: [axeHit] } };
    assert.equal(isLocalPanFengAxeRead(axeBefore), true);
    assert.equal(localRoomReadCapability(axeBefore), "local-coherent");
    assert.equal(isLocalPanFengAxeSuccessor(axeBefore, axeAfter), true);
    assert.equal(isLocalPanFengAxeSuccessor(axeBefore, { ...axeAfter, meId: target }), false);
    assert.equal(isLocalPanFengAxeSuccessor(axeBefore, { ...axeAfter, publicPresentationTurn: { epoch: 2 } }), false);
    assert.equal(isLocalPanFengAxeSuccessor(axeBefore, { ...axeAfter, timelineHistory: [
      axeRoot, axeNotice(axeDamage), axeNotice(axeSkill), receipts[0],
      { ...receipts[1], privateHandTransfer: { ...receipts[1].privateHandTransfer, rootResolutionId: "other" } },
    ] }), false);
    assert.equal(isLocalPanFengAxeSuccessor(axeBefore, { ...axeAfter, myHand: [heldCard, drawn[0], { ...drawn[1], suit: "♦" }] }), false);
    assert.equal(isLocalPanFengAxeRead({ ...axeBefore, pendingAttack: { ...axeBefore.pendingAttack, sequenceStartCardId: "other" } }), false);

    const lethalBefore = { ...axeBefore, players: axeBefore.players.map(p => p.id === source ? { ...p, hp: 1 } : p) };
    const loss = axeFact("axe-loss", "SKILL_USED", source, [source],
      { kind: "skill", label: "Axe of Insanity" }, [{ kind: "HP_LOST_TO_EFFECT", playerId: source, amount: 1 }],
      { label: "Axe of Insanity", effect: { kind: "lose_hp" } });
    const window = { semantics: "PROVEN", windowId: "axe-dying-window", mode: "DYING_PEACH",
      requesterId: source, targetId: source, openedAt: wireNow, deadline: wireNow + 8000,
      stage: "COLLECTING", expiryOwner: "canonical_server_v1" };
    const dyingScene = { ...axeScene, stage: "DYING", activeSourceId: null, activeResolverId: null,
      decisionActorId: null, activeTargetIds: [source] };
    const dying = { ...lethalBefore, phase: "dying", actionRevision: "axe-dying", pending: { kind: "dying" },
      pendingAttack: null, pendingDying: { kind: "dying", sourceId: null, targetId: source, origin: null,
        recoveryNeeded: 1, deadline: window.deadline },
      players: lethalBefore.players.map(p => ({ ...p, hp: p.id === source ? 0 : 2 })),
      currentAction: { version: 3, kind: "dying", actorId: null, deadline: window.deadline,
        sharedWindow: { windowId: window.windowId, locked: false, choice: null }, legalActions: [] },
      timelineHistory: [axeRoot, axeNotice(axeDamage), axeNotice(loss)],
      presentationSnapshot: { identity: { interactionId: axeIdentity.interactionId, checkpointId: axeIdentity.checkpointId,
        presentationRevision: axeIdentity.presentationRevision }, interaction: dyingScene, sharedResponseWindow: window,
        publicEventFacts: [], retainedPublicEventFacts: [axeDamage, loss], attackHitSettlements: [axeHit] } };
    const peach = { id: "axe-rescue-peach", kind: "Peach", suit: "♥", rank: "4" };
    const rescue = axeFact("axe-rescue", "CARD_PLAYED", target, [source], { kind: "card", label: "Peach" },
      [{ kind: "HP_RECOVERED", playerId: source, amount: 1 }], { label: "Peach" });
    const rescueEvent = { type: "card", id: "axe-rescue", action: "play", actorId: target, card: peach,
      resolutionId: "axe-resolution" };
    const contribution = { semantics: "PROVEN", eventId: rescueEvent.id, windowId: window.windowId,
      mode: "DYING_PEACH", actorId: target, requesterId: source, targetId: source,
      cardIds: [peach.id], effectiveKind: "Peach", message: "Rescued" };
    const recovered = { ...dying, phase: "resolving", actionRevision: "axe-recovery",
      players: dying.players.map(p => p.id === source ? { ...p, hp: 1 } : p),
      timelineHistory: [...dying.timelineHistory, rescueEvent],
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [axeDamage, loss, rescue],
        attackHitSettlements: [axeHit], sharedResponseContributions: [contribution] } };
    const axeResumed = { ...recovered, phase: "play-struck", actionRevision: "axe-resumed", pending: null,
      pendingDying: null, isMyTurn: true, isMyAction: true,
      currentAction: { version: 3, kind: "turn", actorId: source, legalActions: ["play_card"] } };
    assert.equal(isLocalPanFengAxeRead(lethalBefore), true);
    assert.equal(isLocalPanFengAxeSuccessor(lethalBefore, axeResumed), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, recovered), true);
    assert.equal(isLocalPanFengAxeLethalSuccessor(recovered, axeResumed), true);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, axeResumed), true);
    const defeatProof = { semantics: "PROVEN", visibility: "PUBLIC", rootEventId: axeRoot.id,
      rootResolutionId: axeRoot.resolutionId, interactionId: axeIdentity.interactionId, frameId: axeIdentity.rootFrameId,
      costEventId: loss.eventId, noRescueEventId: "axe-no-rescue", defeatEventId: "axe-defeat", defeatedPlayerId: source,
      sourceId: null, nextPlayerId: target, nextSeat: 1, turnEpoch: 1, nextTurnEpoch: 2,
      schedulingRevision: 5, projectionRevision: 5 };
    const defeated = { ...dying, phase: "draw", actionRevision: "axe-defeat", pending: null, pendingDying: null,
      turnSeat: 1, publicPresentationTurn: { epoch: 2, startPublicSequence: null }, isMyTurn: false, isMyAction: false,
      players: dying.players.map(p => p.id === source ? { ...p, alive: false } : p), myHand: [],
      currentAction: { version: 3, kind: "turn", actorId: target, legalActions: [] }, publicPanFengDefeat: defeatProof,
      presentationSnapshot: { ...dying.presentationSnapshot, interaction: null, sharedResponseWindow: undefined } };
    const defeatPending = { ...dying, phase: "resolving", actionRevision: "axe-paid-checkpoint",
      turnSeat: null, pending: null, pendingDying: null, isMyTurn: false, isMyAction: false,
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] },
      presentationSnapshot: { ...dying.presentationSnapshot, interaction: null, sharedResponseWindow: undefined } };
    assert.equal(isLocalPanFengAxeDefeatPending(dying, defeatPending), true);
    assert.equal(isLocalPanFengAxeDefeatPending(dying, defeated), false);
    assert.equal(isLocalPanFengAxeDefeatPending(dying, { ...defeatPending, meId: target }), false);
    assert.equal(isLocalPanFengAxeDefeatPending(dying, { ...defeatPending, turnSeat: 0 }), false);
    assert.equal(isLocalPanFengAxeDefeatPending(dying, { ...defeatPending, players: dying.players.map(p =>
      p.id === source ? { ...p, hp: 1 } : p) }), false);
    assert.equal(isLocalPanFengAxeDefeatPending(dying, { ...defeatPending, presentationSnapshot: {
      ...defeatPending.presentationSnapshot, retainedPublicEventFacts: [axeDamage, { ...loss, rootEventId: "other" }] } }), false);
    assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, defeated), true);
    assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, { ...recovered, publicPanFengDefeat: defeatProof }), false);
    assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, { ...defeated, publicPanFengDefeat: undefined }), false);
    for (const patch of [{ rootEventId: "other" }, { costEventId: "other" }, { sourceId: target },
      { nextPlayerId: source }, { nextTurnEpoch: 3 }, { frameId: "other" }]) {
      assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, { ...defeated, publicPanFengDefeat: { ...defeatProof, ...patch } }), false);
    }
    assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, { ...defeated, meId: target }), false);
    assert.equal(isLocalPanFengAxeDefeatSuccessor(dying, { ...defeated, timelineHistory: [
      { ...axeRoot, card: { ...attackCard, suit: "♥" } }, ...dying.timelineHistory.slice(1),
    ] }), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor({ ...dying, presentationSnapshot: {
      ...dying.presentationSnapshot, sharedResponseWindow: { ...window, expiryOwner: undefined } } }, axeResumed), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed, meId: target }), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed, presentationSnapshot: {
      ...axeResumed.presentationSnapshot, sharedResponseContributions: [{ ...contribution, windowId: "other" }] } }), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed, presentationSnapshot: {
      ...axeResumed.presentationSnapshot, retainedPublicEventFacts: [axeDamage, loss, { ...rescue, rootEventId: "other" }] } }), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed, presentationSnapshot: {
      ...axeResumed.presentationSnapshot, attackHitSettlements: [axeHit, axeHit] } }), false);
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed, myHand: [] }), false);
    const selfDying = { ...dying, myHand: [heldCard, peach] };
    const selfRescue = axeFact("axe-rescue", "CARD_PLAYED", source, [source], { kind: "card", label: "Peach" },
      [{ kind: "HP_RECOVERED", playerId: source, amount: 1 }], { label: "Peach" });
    const selfResumed = { ...axeResumed, timelineHistory: [...dying.timelineHistory, { ...rescueEvent, actorId: source }],
      presentationSnapshot: { ...axeResumed.presentationSnapshot, retainedPublicEventFacts: [axeDamage, loss, selfRescue],
        sharedResponseContributions: [{ ...contribution, actorId: source }] } };
    assert.equal(isLocalPanFengAxeLethalSuccessor(selfDying, selfResumed), true);
    assert.equal(isLocalPanFengAxeLethalSuccessor(selfDying, { ...selfResumed, myHand: [heldCard, peach] }), false);
    const firstAid = axeFact("axe-rescue", "CARD_PLAYED", target, [source], { kind: "skill", label: "First Aid" },
      [{ kind: "HP_RECOVERED", playerId: source, amount: 1 }], { label: "First Aid" });
    assert.equal(isLocalPanFengAxeLethalSuccessor(dying, { ...axeResumed,
      timelineHistory: [...dying.timelineHistory, { ...rescueEvent, card: heldCard, playedAs: "peach" }],
      presentationSnapshot: { ...axeResumed.presentationSnapshot, retainedPublicEventFacts: [axeDamage, loss, firstAid],
        sharedResponseContributions: [{ ...contribution, cardIds: [heldCard.id] }] } }), true);
    const axeGateway = v1Harness({
      readCapability: candidate => localRoomReadCapability(candidate ?? axeGateway.store.getSnapshot()),
      retainLocalCoherentResult: (candidate, view) => {
        const pair = axeGateway.store.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.viewerId === source && view.roomCode === "ABCDE"
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalPanFengAxeSuccessor(pair.room, candidate));
      },
    });
    axeGateway.queue(json(axeBefore));
    await axeGateway.gateway.restoreSavedSession();
    axeGateway.queue(v1Response({ value: axeBefore }));
    await axeGateway.gateway.refresh();
    const axeInstance = axeGateway.gateway.view.instance;
    axeGateway.queue(v1Response({ value: { ...axeAfter, timeline: axeAfter.timelineHistory } }));
    await axeGateway.gateway.refresh({ forceFresh: true });
    assert.ok(axeInstance);
    assert.equal(axeGateway.gateway.view.instance, axeInstance);
    assert.equal(axeGateway.requests.at(-1).mode, "v1");
    assert.equal(axeGateway.requests.at(-1).tag, null);
    assert.equal(axeGateway.requests.at(-1).cache, "no-store");
    assert.equal(axeGateway.store.getClockSnapshot()?.instance, axeInstance);
    assert.equal(axeGateway.store.getSnapshot().actionRevision, "axe-after");
    assert.equal(axeGateway.store.getSnapshot().timelineHistory.find(event => event.id === "axe-damage").publicAttackHitSettlement, undefined);
    const lethalGateway = v1Harness({
      readCapability: candidate => localRoomReadCapability(candidate ?? lethalGateway.store.getSnapshot()),
      retainLocalCoherentResult: (candidate, view) => {
        const pair = lethalGateway.store.getPairedSnapshot();
        return Boolean(view.active && view.instance && view.viewerId === source && view.roomCode === "ABCDE"
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalPanFengAxeLethalSuccessor(pair.room, candidate));
      },
    });
    lethalGateway.queue(json({ ...dying, timeline: dying.timelineHistory }));
    await lethalGateway.gateway.restoreSavedSession();
    lethalGateway.queue(v1Response({ value: { ...dying, timeline: dying.timelineHistory } }));
    await lethalGateway.gateway.refresh();
    const lethalInstance = lethalGateway.gateway.view.instance;
    for (const next of [recovered, axeResumed]) {
      lethalGateway.queue(v1Response({ value: { ...next, timeline: next.timelineHistory } }));
      await lethalGateway.gateway.refresh({ forceFresh: true });
      assert.equal(lethalGateway.gateway.view.instance, lethalInstance);
      assert.equal(lethalGateway.requests.at(-1).mode, "v1");
      assert.equal(lethalGateway.requests.at(-1).tag, null);
      assert.equal(lethalGateway.store.getClockSnapshot()?.instance, lethalInstance);
      assert.equal(lethalGateway.store.getSnapshot().actionRevision, next.actionRevision);
    }
    let pendingClockCleared = false, successorClockCleared = false;
    const defeatGateway = v1Harness({
      readCapability: candidate => localRoomReadCapability(candidate ?? defeatGateway.store.getSnapshot()),
      canWaitForLocalAxeRead: (candidate, view) => {
        const pair = defeatGateway.store.getPairedSnapshot();
        const accepted = Boolean(view.active && view.instance && pair.sessionView.epoch === view.epoch
          && pair.sessionView.instance === view.instance && pair.sessionView.viewerId === view.viewerId
          && isLocalPanFengAxeDefeatPending(pair.room, candidate));
        if (accepted) pendingClockCleared = defeatGateway.store.getClockSnapshot() === null;
        return accepted;
      },
      retainLocalCoherentResult: (candidate, view) => {
        const pair = defeatGateway.store.getPairedSnapshot();
        const accepted = Boolean(view.active && view.instance && view.viewerId === source && view.roomCode === "ABCDE"
          && pair.sessionView.epoch === view.epoch && pair.sessionView.instance === view.instance
          && pair.sessionView.viewerId === view.viewerId && isLocalPanFengAxeDefeatSuccessor(pair.room, candidate));
        if (accepted) successorClockCleared = defeatGateway.store.getClockSnapshot() === null;
        return accepted;
      },
    });
    defeatGateway.queue(json({ ...dying, timeline: dying.timelineHistory }));
    await defeatGateway.gateway.restoreSavedSession();
    defeatGateway.queue(v1Response({ value: { ...dying, timeline: dying.timelineHistory } }));
    await defeatGateway.gateway.refresh();
    const defeatInstance = defeatGateway.gateway.view.instance;
    const defeatBefore = defeatGateway.store.getSnapshot();
    assert.ok(defeatGateway.store.getClockSnapshot());
    defeatGateway.queue(v1Response({ value: { ...defeatPending, timeline: defeatPending.timelineHistory } }));
    assert.equal(await defeatGateway.gateway.refresh({ forceFresh: true }), false);
    assert.equal(pendingClockCleared, true);
    assert.equal(defeatGateway.store.getSnapshot(), defeatBefore);
    assert.equal(defeatGateway.gateway.view.instance, defeatInstance);
    defeatGateway.queue(v1Response({ value: { ...defeated, timeline: defeated.timelineHistory,
      publicPanFengDefeat: { ...defeatProof, privateNoise: "discarded" } } }));
    await defeatGateway.gateway.refresh({ forceFresh: true });
    assert.equal(successorClockCleared, true);
    assert.ok(defeatInstance);
    assert.equal(defeatGateway.gateway.view.instance, defeatInstance);
    assert.equal(defeatGateway.requests.at(-1).mode, "v1");
    assert.equal(defeatGateway.requests.at(-1).tag, null);
    assert.equal(defeatGateway.requests.at(-1).cache, "no-store");
    assert.equal(defeatGateway.store.getClockSnapshot()?.instance, defeatInstance);
    assert.equal(defeatGateway.store.getSnapshot().actionRevision, defeated.actionRevision);
    assert.deepEqual(defeatGateway.store.getSnapshot().publicPanFengDefeat, defeatProof);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Dauntless binds the physical Basic cost and rooted damage to the next clocked turn", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = { id: "cost", kind: "Dodge", suit: "♠", rank: "7" };
    const kept = { id: "kept", kind: "Attack", suit: "♣", rank: "8" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const extra = { providerId: "yue_jin_dauntless", cardId: card.id };
    const raw = room("ABCDE", "player-1", { phase: "response", turnSeat: 0, isMyTurn: false, isMyAction: true,
      isTestController: true, isTestRoom: true, pending: { kind: "trigger" }, publicPresentationTurn: { epoch: 3, startPublicSequence: null },
      presentationSnapshot: { publicEventFacts: [] }, timeline: [], myHand: [card, kept],
      players: [{ id: "player-1", name: "Yue", hero: "yue-jin", seat: 1, alive: true, hp: 3, maxHp: 4, isTestPlayer: true, equipmentCards: [] },
        { id: "player-2", name: "Ending", seat: 0, alive: true, hp: 3, maxHp: 4, isHost: true, equipmentCards: [] },
        { id: "player-3", name: "Next", seat: 2, alive: true, hp: 4, maxHp: 4, equipmentCards: [] }],
      currentAction: { version: 3, kind: "trigger", actorId: "player-1", triggerEvent: "turn_end", legalActions: ["trigger", "decline_trigger"],
        triggerOptions: [{ effectId: extra.providerId, label: "Dauntless", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["cost"] } }] } });
    const cost = { type: "cards", id: "root", action: "discard", presentation: true, cards: [card],
      publicCardEffects: [{ semantics: "PROVEN", eventId: "root", effectId: extra.providerId, effectClass: "COST",
        activationOwnerId: "player-1", targetId: "player-2", source: { kind: "skill", label: "Dauntless", providerId: extra.providerId },
        outcome: "ACTIVATION_COST", materials: [{ cardId: "cost", ownerId: "player-1", fromZone: "HAND", toZone: "DISCARD" }] }] };
    const damage = { type: "message", id: "damage", message: "Damage", publicFact: { semantics: "PROVEN", visibility: "PUBLIC",
      category: "DAMAGE_APPLIED", rootEventId: "root", actorId: "player-1", affectedPlayerIds: ["player-2"], label: "Dauntless", amount: 1,
      effect: { kind: "damage_applied" }, interactionId: "interaction", frameId: "frame", committedIdentity: identity,
      committedOutcome: { source: { kind: "skill", label: "Dauntless" }, changes: [{ kind: "DAMAGE_APPLIED", playerId: "player-2", amount: 1 }] } } };
    const paid = { ...raw, phase: "resolving", turnSeat: 0, actionRevision: "revision-2", isMyAction: false, pending: null,
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] }, myHand: [kept],
      players: raw.players.map(player => player.id === "player-2" ? { ...player, hp: 2 } : player), timeline: [cost, damage] };
    const done = { ...paid, phase: "draw", turnSeat: 2, actionRevision: "revision-3",
      publicPresentationTurn: { epoch: 4, startPublicSequence: null },
      currentAction: { version: 3, kind: "turn", actorId: "player-3", legalActions: [] } };
    const before = normalizeRoomData(raw), pending = normalizeRoomData(paid), successor = normalizeRoomData(done);
    const intent = localDauntlessPostIntent(before, "trigger", extra);
    assert.equal(isLocalDauntlessRead(before), true);
    assert.equal(localRoomReadCapability(before), "local-coherent");
    assert.equal(isLocalDauntlessRead({ ...before, isTestRoom: false }), true);
    assert.ok(intent);
    assert.equal(localDauntlessPostIntent(before, "trigger", { ...extra, cardIds: ["cost"] }), null);
    assert.equal(isLocalDauntlessPending(before, pending, intent), true);
    assert.equal(isLocalDauntlessSuccessor(before, successor, intent), true);
    assert.equal(isLocalDauntlessSuccessor(before, { ...successor, meId: "player-2" }, intent), false);
    assert.equal(isLocalDauntlessSuccessor(before, { ...successor, myHand: [card] }, intent), false);
    assert.equal(isLocalDauntlessSuccessor(before, { ...successor, timelineHistory: [cost,
      { ...damage, publicFact: { ...damage.publicFact, rootEventId: "other" } }] }, intent), false);
    const equippedNegative = { ...before, players: before.players.map(player =>
      player.id === "player-2" ? { ...player, equipmentCards: [card] } : player) };
    assert.equal(isLocalDauntlessRead(equippedNegative), false);
    assert.notEqual(localRoomReadCapability(equippedNegative), "local-coherent");
    let scope = null;
    const h = v1Harness({ readCapability: candidate => candidate === undefined
      && h.gateway.view.viewerId === "player-1" && h.store.getSnapshot()?.meId !== "player-1"
      ? "local-coherent" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      isLocalDauntlessPostIntent: (current, action, payload) => Boolean(current && localDauntlessPostIntent(current, action, payload)),
      canRefreshLocalDauntlessFromPost: (current, view, action, payload) => {
        const selected = localDauntlessPostIntent(current, action, payload);
        if (!selected) return false;
        scope = { room: current, view, intent: selected };
        return true;
      },
      canWaitForLocalDauntlessRead: (candidate, view) => Boolean(scope && view.epoch === scope.view.epoch
        && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
        && isLocalDauntlessPending(scope.room, candidate, scope.intent)),
      validateLocalDauntlessResult: (candidate, view) => scope ? Boolean(view.epoch === scope.view.epoch
        && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
        && isLocalDauntlessSuccessor(scope.room, candidate, scope.intent)) : null,
    });
    const host = { ...raw, meId: "player-2", myHand: [], isMyAction: false,
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
    h.queue(json(host));
    assert.equal((await h.gateway.restoreSavedSession()).meId, "player-2");
    h.queue(v1Response({ value: raw }));
    const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    const original = h.store.getSnapshot(), instance = h.gateway.view.instance;
    assert.ok(instance);
    h.queue(json({ room: host }), v1Response({ value: paid }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Yue", code: "ABCDE", room: selected, extra }), true);
    assert.equal(h.store.getSnapshot(), original);
    h.queue(v1Response({ value: done }));
    assert.equal(Boolean(await h.gateway.refresh({ forceFresh: true })), true);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-3");
    assert.equal(h.gateway.view.instance, instance);
    assert.equal(h.store.getClockSnapshot()?.instance, instance);

    // The equipment choice belongs to the ending viewer. The public cost
    // omits its root links until the acknowledged effect supplies them.
    const weapon = { id: "weapon", kind: "GreenDragonBlade", suit: "♠", rank: "Q" };
    const origin = { semantics: "PROVEN", effectId: "yue_jin_dauntless", originEventId: "root",
      rootEventId: "root", rootResolutionId: "resolution", triggerNoticeEventId: "notice",
      sourceId: "player-1", targetId: "player-2" };
    const publicCost = { ...cost, resolutionId: "resolution" };
    const notice = { type: "message", id: "notice", resolutionId: "resolution", message: "Choose Equipment" };
    const equipmentRaw = { ...raw, meId: "player-2", myHand: [kept], timeline: [publicCost, notice],
      players: raw.players.map(player => player.id === "player-2" ? { ...player, equipmentCards: [weapon] } : player),
      currentAction: { version: 3, kind: "trigger", actorId: "player-2", triggerEvent: "turn_end",
        legalActions: ["trigger", "decline_trigger"], turnEndCostOrigin: origin, presentation: { resolutionId: "resolution", readyAfterEventId: "notice" },
        triggerOptions: [{ effectId: "yue_jin_dauntless", label: "Dauntless",
          selection: { type: "target_cards", targetId: "player-2", min: 1, max: 1, eligibleKeys: ["weapon"] } }] } };
    const effect = { type: "cards", id: "effect", resolutionId: "resolution", action: "discard", cards: [weapon],
      publicCardEffects: [{ semantics: "PROVEN", eventId: "effect", effectId: "yue_jin_dauntless", effectClass: "EFFECT",
        activationEventId: "root", rootEventId: "root", rootResolutionId: "resolution",
        activationOwnerId: "player-1", targetId: "player-2", source: { kind: "skill", label: "Dauntless", providerId: "yue_jin_dauntless" },
        outcome: "DAMAGE_PREVENTED", materials: [{ cardId: "weapon", ownerId: "player-2", fromZone: "EQUIPMENT", toZone: "DISCARD" }] }] };
    const equipmentPending = { ...equipmentRaw, phase: "resolving", actionRevision: "revision-2", isMyAction: false,
      pending: null, currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] },
      players: equipmentRaw.players.map(player => player.id === "player-2" ? { ...player, equipmentCards: [] } : player),
      timeline: [publicCost, notice, effect] };
    const equipmentDone = { ...equipmentPending, phase: "draw", turnSeat: 2, actionRevision: "revision-3",
      publicPresentationTurn: { epoch: 4, startPublicSequence: null },
      currentAction: { version: 3, kind: "turn", actorId: "player-3", legalActions: [] } };
    let equipmentScope = null;
    const eq = v1Harness({ readCapability: candidate => candidate === undefined
      && eq.gateway.view.viewerId === "player-2" && eq.store.getSnapshot()?.meId !== "player-2"
      ? "local-coherent" : localRoomReadCapability(candidate ?? eq.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      isLocalDauntlessPostIntent: (current, action, payload) => Boolean(current && localDauntlessPostIntent(current, action, payload)),
      canRefreshLocalDauntlessFromPost: (current, view, action, payload) => {
        const selected = localDauntlessPostIntent(current, action, payload);
        if (!selected) return false;
        equipmentScope = { room: current, view, intent: selected };
        return true;
      },
      canWaitForLocalDauntlessRead: (candidate, view) => Boolean(equipmentScope && view.epoch === equipmentScope.view.epoch
        && view.instance === equipmentScope.view.instance && view.viewerId === equipmentScope.view.viewerId
        && isLocalDauntlessPending(equipmentScope.room, candidate, equipmentScope.intent)),
      validateLocalDauntlessResult: (candidate, view) => equipmentScope ? Boolean(view.epoch === equipmentScope.view.epoch
        && view.instance === equipmentScope.view.instance && view.viewerId === equipmentScope.view.viewerId
        && isLocalDauntlessSuccessor(equipmentScope.room, candidate, equipmentScope.intent)) : null,
    });
    const legacyHost = { ...raw, meId: "player-1", myHand: [], isMyAction: false,
      players: raw.players.map(player => ({ ...player, isHost: player.id === "player-1" })),
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
    eq.queue(json(legacyHost));
    await eq.gateway.restoreSavedSession();
    eq.queue(v1Response({ value: equipmentRaw }));
    const equipped = await eq.gateway.refresh({ viewerId: "player-2", forceFresh: true });
    assert.deepEqual(equipped.currentAction.turnEndCostOrigin, origin);
    assert.equal(isLocalDauntlessRead(equipped), true);
    const choice = { providerId: "yue_jin_dauntless", cardKeys: ["weapon"] };
    const equipIntent = localDauntlessPostIntent(equipped, "trigger", choice);
    assert.ok(equipIntent);
    assert.equal(localDauntlessPostIntent(equipped, "trigger", { ...choice, cardId: "weapon" }), null);
    assert.equal(localDauntlessPostIntent(equipped, "trigger", { ...choice, cardKeys: ["cost"] }), null);
    assert.equal(isLocalDauntlessPending(equipped, normalizeRoomData(equipmentPending), equipIntent), true);
    const unlinkedEvent = { ...effect };
    delete unlinkedEvent.resolutionId;
    const unlinkedProof = { ...effect.publicCardEffects[0] };
    delete unlinkedProof.activationEventId;
    delete unlinkedProof.rootEventId;
    delete unlinkedProof.rootResolutionId;
    const unacknowledged = { ...equipmentPending, timeline: [publicCost, notice,
      { ...unlinkedEvent, publicCardEffects: [unlinkedProof] }] };
    assert.equal(isLocalDauntlessPending(equipped, normalizeRoomData(unacknowledged), equipIntent), true);
    assert.equal(isLocalDauntlessSuccessor(equipped, normalizeRoomData({ ...unacknowledged, phase: "draw",
      turnSeat: 2, publicPresentationTurn: { epoch: 4, startPublicSequence: null },
      currentAction: equipmentDone.currentAction }), equipIntent), false);
    const eqDone = normalizeRoomData(equipmentDone);
    assert.equal(isLocalDauntlessSuccessor(equipped, eqDone, equipIntent), true);
    assert.equal(isLocalDauntlessSuccessor(equipped, { ...eqDone, meId: "player-1" }, equipIntent), false);
    assert.equal(isLocalDauntlessSuccessor(equipped, { ...eqDone, timelineHistory: [publicCost, notice,
      { ...effect, publicCardEffects: [{ ...effect.publicCardEffects[0], activationEventId: "other" }] }] }, equipIntent), false);
    assert.equal(isLocalDauntlessRead({ ...equipped, currentAction: { ...equipped.currentAction,
      turnEndCostOrigin: { ...origin, triggerNoticeEventId: "other" } } }), false);
    eq.queue(json({ room: equipmentPending }), v1Response({ value: equipmentPending }));
    assert.equal(await eq.gateway.command({ action: "trigger", name: "Ending", code: "ABCDE", room: equipped, extra: choice }), true);
    assert.equal(eq.store.getSnapshot(), equipped);
    eq.queue(v1Response({ value: equipmentDone }));
    assert.equal(Boolean(await eq.gateway.refresh({ forceFresh: true })), true);
    assert.equal(eq.store.getSnapshot().actionRevision, "revision-3");
    assert.equal(eq.store.getClockSnapshot()?.instance, eq.gateway.view.instance);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Betrothment binds two Hand costs and actual recoveries to the clocked viewer", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = id => ({ id, kind: "Dodge", suit: "♠", rank: "7" });
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const extra = { providerId: "sun_shangxiang_betrothment", cardIds: ["a", "b"], targetId: "player-2" };
    for (const hp of [2, 3]) {
      const raw = room("ABCDE", "player-1", { phase: "play-struck", turnSeat: 0, isMyTurn: true, isMyAction: true,
        isTestController: true, isTestRoom: true, pending: null, publicPresentationTurn: { epoch: 3, startPublicSequence: null },
        presentationSnapshot: { publicEventFacts: [] },
        players: [{ id: "player-1", name: "Sun", hero: "sun-shangxiang", seat: 0, alive: true, hp, maxHp: 3, isTestPlayer: true },
          { id: "player-2", name: "Target", hero: "guan-yu", seat: 1, alive: true, hp: 2, maxHp: 4, isHost: true }],
        myHand: [card("a"), card("b"), card("c")], timeline: [],
        currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["trigger", "end_turn"],
          triggerOptions: [{ effectId: "sun_shangxiang_betrothment", label: "Betrothment",
            selection: { type: "cards", min: 2, max: 2, eligibleCardIds: ["a", "b", "c"], targetIds: ["player-2"] } }] } });
      const changes = [{ kind: "CARD_DISCARDED", playerId: "player-1", amount: 2, fromZone: "HAND", toZone: "DISCARD" },
        ...(hp < 3 ? [{ kind: "HP_RECOVERED", playerId: "player-1", amount: 1 }] : []),
        { kind: "HP_RECOVERED", playerId: "player-2", amount: 1 }];
      const fact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "outcome", rootEventId: "cost", frameId: "frame",
        identity, category: "SKILL_USED", label: "Betrothment", actorId: "player-1", affectedPlayerIds: ["player-1", "player-2"],
        effect: { kind: "skill_use" }, committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "outcome",
          rootEventId: "cost", frameId: "frame", identity, category: "SKILL_USED", actorId: "player-1",
          affectedPlayerIds: ["player-1", "player-2"], source: { kind: "skill", label: "Betrothment" }, changes } };
      const cost = { type: "cards", id: "cost", action: "discard", presentation: true, cards: [card("a"), card("b")],
        publicCardEffects: [{ semantics: "PROVEN", eventId: "cost", effectId: extra.providerId, effectClass: "COST",
          activationOwnerId: "player-1", targetId: "player-2", source: { kind: "skill", label: "Betrothment", providerId: extra.providerId },
          outcome: hp < 3 ? "SOURCE_AND_TARGET_RECOVERED" : "TARGET_RECOVERED",
          materials: ["a", "b"].map(cardId => ({ cardId, ownerId: "player-1", fromZone: "HAND", toZone: "DISCARD" })) }] };
      const notice = { type: "message", id: "outcome", message: "Betrothment", publicFact: {
        semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", label: "Betrothment", rootEventId: "cost",
        actorId: "player-1", interactionId: "interaction", frameId: "frame", committedIdentity: identity } };
      const pending = { ...raw, phase: "resolving", turnSeat: null, actionRevision: "revision-2", isMyTurn: false, isMyAction: false,
        currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] },
        players: [{ ...raw.players[0], hp: Math.min(hp + 1, 3) }, { ...raw.players[1], hp: 3 }],
        myHand: [card("c")], timeline: [cost, notice], presentationSnapshot: { publicEventFacts: [fact] } };
      const done = { ...pending, phase: raw.phase, turnSeat: raw.turnSeat, actionRevision: "revision-3", isMyTurn: true, isMyAction: true,
        currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["end_turn"] } };
      const before = normalizeRoomData(raw), paid = normalizeRoomData(pending), successor = normalizeRoomData(done);
      const intent = localBetrothmentPostIntent(before, "trigger", extra);
      assert.equal(isLocalBetrothmentRead(before), true);
      assert.ok(intent);
      assert.equal(localBetrothmentPostIntent(before, "trigger", { ...extra, cardIds: ["a", "a"] }), null);
      assert.equal(isLocalBetrothmentPending(before, paid, intent), true);
      assert.equal(isLocalBetrothmentSuccessor(before, successor, intent), true);
      assert.equal(isLocalBetrothmentSuccessor(before, { ...successor, meId: "player-2" }, intent), false);
      assert.equal(isLocalBetrothmentSuccessor(before, { ...successor, myHand: [card("a")] }, intent), false);
      assert.equal(isLocalBetrothmentSuccessor(before, { ...successor, timelineHistory: [
        { ...cost, publicCardEffects: [{ ...cost.publicCardEffects[0], targetId: "other" }] }, notice,
      ] }, intent), false);
      let scope = null;
      const h = v1Harness({ readCapability: candidate => candidate === undefined && !h.store.getSnapshot()
        && h.gateway.view.viewerId === "player-1" ? "v1" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
        isLocalComposureClockReady: view => Boolean(view.instance),
        isLocalBetrothmentPostIntent: (current, action, payload) => Boolean(localBetrothmentPostIntent(current, action, payload)),
        canRefreshLocalBetrothmentFromPost: (current, view, action, payload) => {
          const selected = localBetrothmentPostIntent(current, action, payload);
          if (!selected) return false;
          scope = { room: current, view, intent: selected };
          return true;
        },
        canWaitForLocalBetrothmentRead: (candidate, view) => Boolean(scope && view.epoch === scope.view.epoch
          && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
          && isLocalBetrothmentPending(scope.room, candidate, scope.intent)),
        validateLocalBetrothmentResult: (candidate, view) => scope ? Boolean(view.epoch === scope.view.epoch
          && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
          && isLocalBetrothmentSuccessor(scope.room, candidate, scope.intent)) : null,
      });
      const host = { ...raw, meId: "player-2", myHand: [], isMyTurn: false, isMyAction: false,
        currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
      h.queue(json(raw), json(host));
      assert.equal((await h.gateway.restoreSavedSession()).meId, "player-2");
      h.queue(v1Response({ value: raw }));
      const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
      const original = h.store.getSnapshot(), calls = h.roomCalls.length, instance = h.gateway.view.instance;
      assert.ok(instance);
      h.queue(json({ room: host }), v1Response({ value: pending }));
      assert.equal(await h.gateway.command({ action: "trigger", name: "Sun", code: "ABCDE", room: selected, extra }), true);
      assert.equal(h.store.getSnapshot(), original, "the POST and resolving checkpoint stay unpublished");
      assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
      h.queue(v1Response({ value: done }));
      assert.equal(Boolean(await h.gateway.refresh({ forceFresh: true })), true);
      assert.equal(h.roomCalls.length, calls + 1);
      assert.equal(h.store.getSnapshot().actionRevision, "revision-3");
      assert.equal(h.gateway.view.instance, instance);
      assert.ok(h.store.getClockSnapshot());
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Prodigal Healer binds the paid cost and recovery to the clocked viewer read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = { id: "cost-card", kind: "Dodge", suit: "♠", rank: "7" };
    const kept = { id: "kept-card", kind: "Attack", suit: "♣", rank: "8" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const changes = [
      { kind: "CARD_DISCARDED", playerId: "player-1", amount: 1, fromZone: "HAND", toZone: "DISCARD" },
      { kind: "HP_RECOVERED", playerId: "player-2", amount: 1 },
    ];
    const rawFact = { semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", label: "Prodigal Healer",
      rootEventId: "cost", frameId: "frame", interactionId: "interaction", actorId: "player-1",
      affectedPlayerIds: ["player-2"], effect: { kind: "skill_use" }, committedIdentity: identity,
      committedOutcome: { source: { kind: "skill", label: "Prodigal Healer" }, changes } };
    const fact = { ...rawFact, eventId: "result", identity, committedOutcome: {
      ...rawFact.committedOutcome, semantics: "PROVEN", visibility: "PUBLIC", eventId: "result",
      rootEventId: "cost", frameId: "frame", actorId: "player-1", identity,
    } };
    const effect = { semantics: "PROVEN", eventId: "cost", effectId: "hua_tuo_prodigal_healer", effectClass: "COST",
      activationOwnerId: "player-1", targetId: "player-2", outcome: "RECOVERY_APPLIED",
      source: { kind: "skill", label: "Prodigal Healer", providerId: "hua_tuo_prodigal_healer" },
      materials: [{ cardId: card.id, ownerId: "player-1", fromZone: "HAND", toZone: "DISCARD" }] };
    const raw = room("ABCDE", "player-1", { phase: "play", turnSeat: 0, isMyTurn: true, isMyAction: true,
      isTestController: true, isTestRoom: true, myHand: [card, kept], timeline: [],
      players: [{ id: "player-1", name: "Hua Tuo", hero: "hua-tuo", seat: 0, alive: true, hp: 3, maxHp: 3, isTestPlayer: true },
        { id: "player-2", name: "Target", hero: "guan-yu", seat: 1, alive: true, hp: 2, maxHp: 4, isHost: true }],
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["trigger", "end_turn"],
        triggerOptions: [{ effectId: "hua_tuo_prodigal_healer", label: "Prodigal Healer",
          selection: { type: "cards", min: 1, max: 1, eligibleCardIds: [card.id, kept.id], targetIds: ["player-2"] } }] } });
    const timeline = [
      { type: "cards", id: "cost", action: "discard", player: "Hua Tuo", target: "Hua Tuo", resolutionId: "resolution",
        cards: [card], publicCardEffects: [effect] },
      { type: "message", id: "result", message: "Prodigal Healer", resolutionId: "resolution", actorId: "player-1", publicFact: rawFact },
    ];
    const done = { ...raw, actionRevision: "revision-2", myHand: [kept], timeline,
      players: [raw.players[0], { ...raw.players[1], hp: 3 }],
      currentAction: { ...raw.currentAction, triggerOptions: [] },
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [fact], publicCardEffects: [{ ...effect, cards: [card] }] } };
    const pending = { ...done, phase: "resolving", isMyTurn: false, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] } };
    const before = normalizeRoomData(raw), after = normalizeRoomData(done);
    const extra = { providerId: "hua_tuo_prodigal_healer", cardId: card.id, targetId: "player-2" };
    assert.equal(isLocalProdigalHealerRead(before), true);
    const intent = localProdigalHealerPostIntent(before, "trigger", extra);
    assert.ok(intent);
    assert.deepEqual(localProdigalHealerPostIntent(before, "trigger", {
      providerId: extra.providerId, cardIds: [card.id], targetId: extra.targetId,
    }), intent);
    assert.equal(localProdigalHealerPostIntent(before, "trigger", { ...extra, cardIds: [card.id] }), null);
    assert.equal(localProdigalHealerPostIntent(before, "trigger", { ...extra, cardIds: [kept.id] }), null);
    assert.equal(isLocalProdigalHealerPending(before, normalizeRoomData(pending), intent), true);
    assert.equal(isLocalProdigalHealerSuccessor(before, after, intent), true);
    assert.equal(isLocalProdigalHealerSuccessor(before, { ...after, meId: "player-2" }, intent), false);
    assert.equal(isLocalProdigalHealerSuccessor(before, { ...after, myHand: [card] }, intent), false);
    assert.equal(isLocalProdigalHealerSuccessor(before, { ...after, presentationSnapshot: {
      ...after.presentationSnapshot, retainedPublicEventFacts: [],
    } }, intent), false);
    let scope = null;
    const matches = view => scope && h.store.getSnapshot() === scope.room && view.active
      && view.epoch === scope.epoch && view.instance === scope.instance && view.viewerId === scope.viewerId;
    const h = v1Harness({ readCapability: candidate => candidate === undefined && !h.store.getSnapshot()
      && h.gateway.view.viewerId === "player-1" ? "v1" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalProdigalHealerSelection: (current, action, submitted) => Boolean(localProdigalHealerPostIntent(current, action, submitted)),
      isLocalComposureClockReady: view => Boolean(view.instance),
      canRefreshLocalProdigalHealerFromPost: (current, view, action, submitted) => {
        const readIntent = localProdigalHealerPostIntent(current, action, submitted);
        if (!readIntent) return false;
        scope = { room: current, intent: readIntent, epoch: view.epoch, instance: view.instance, viewerId: view.viewerId };
        return true;
      },
      canWaitForLocalProdigalHealerRead: (candidate, view) => Boolean(matches(view)
        && isLocalProdigalHealerPending(scope.room, candidate, scope.intent)),
      validateLocalProdigalHealerResult: (candidate, view) => scope ? Boolean(matches(view)
        && isLocalProdigalHealerSuccessor(scope.room, candidate, scope.intent)) : null,
    });
    h.queue(json(raw), json(raw));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: raw }));
    await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    const original = h.store.getSnapshot(), instance = h.gateway.view.instance;
    assert.ok(instance);
    const requestCount = h.requests.length;
    assert.equal(await h.gateway.command({ action: "trigger", name: "Hua Tuo", code: "ABCDE", room: original,
      extra: { ...extra, cardIds: [kept.id] } }), false);
    assert.equal(h.requests.length, requestCount);
    h.queue(json({ room: { ...pending, meId: "player-2", myHand: [] } }), v1Response({ value: pending }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Hua Tuo", code: "ABCDE", room: original, extra }), true);
    const post = h.requests.find(request => request.method === "POST" && request.body?.action === "trigger");
    assert.ok(post);
    assert.deepEqual(post.body.cardIds, [card.id]);
    assert.equal("cardId" in post.body, false);
    assert.equal(h.store.getSnapshot(), original, "the POST and pending checkpoint are not published");
    h.queue(v1Response({ value: done }));
    assert.equal(Boolean(await h.gateway.refresh({ forceFresh: true })), true);
    assert.equal(h.gateway.view.instance, instance);
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).tag, null);
    assert.equal(h.store.getClockSnapshot()?.instance, instance);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Benevolence binds two physical gifts and recovery to the clocked viewer", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = id => ({ id, kind: "Dodge", suit: "♠", rank: "7" });
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const fact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "root", rootEventId: "root", frameId: "frame",
      identity, category: "SKILL_USED", label: "Benevolence", actorId: "player-1", affectedPlayerIds: ["player-1", "player-2"],
      effect: { kind: "skill_use" }, committedOutcome: {
        semantics: "PROVEN", visibility: "PUBLIC", eventId: "root", rootEventId: "root", frameId: "frame", identity,
        category: "SKILL_USED", actorId: "player-1", affectedPlayerIds: ["player-1", "player-2"],
        source: { kind: "skill", label: "Benevolence" }, changes: [
          { kind: "CARD_TRANSFERRED", fromPlayerId: "player-1", toPlayerId: "player-2", amount: 2, fromZone: "HAND", toZone: "HAND" },
          { kind: "HP_RECOVERED", playerId: "player-1", amount: 1 },
        ],
      } };
    const notice = { type: "message", id: "root", message: "Benevolence", publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", label: "Benevolence", rootEventId: "root",
      actorId: "player-1", interactionId: "interaction", frameId: "frame",
    } };
    const arrival = id => ({ type: "card", id: `transfer-${id}`, action: "gain", presentation: false,
      privateToPlayerId: "player-2", card: card(id), privateHandTransfer: {
        semantics: "PRIVATE_PROVEN", transferId: `transfer-${id}`, cardId: id, recipientId: "player-2",
        sourceZone: "hand", sourcePlayerId: "player-1", destinationZone: "hand", committedAt: wireNow,
        revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS, rootEventId: "root", interactionId: "interaction", frameId: "frame",
      } });
    const raw = room("ABCDE", "player-1", { phase: "play", turnSeat: 0, isMyTurn: true, isMyAction: true,
      isTestController: true, isTestRoom: true, pending: null, publicPresentationTurn: { epoch: 3, startPublicSequence: null },
      players: [{ id: "player-1", name: "Liu Bei", hero: "liu-bei", seat: 0, alive: true, hp: 2, maxHp: 4, isTestPlayer: true },
        { id: "player-2", name: "Host", seat: 1, alive: true, hp: 4, maxHp: 4, isHost: true }],
      myHand: [card("a"), card("b"), card("c")], timeline: [],
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["trigger", "end_turn"],
        triggerOptions: [{ effectId: "liu_bei_rende", label: "Benevolence",
          selection: { type: "cards", min: 1, max: 3, eligibleCardIds: ["a", "b", "c"], targetIds: ["player-2"] } }] } });
    const done = { ...raw, actionRevision: "revision-2", players: [{ ...raw.players[0], hp: 3 }, raw.players[1]],
      myHand: [card("c")], timeline: [notice], presentationSnapshot: { publicEventFacts: [fact] } };
    const recipient = { ...done, meId: "player-2", serverNow: wireNow, isMyTurn: false, isMyAction: false,
      myHand: [card("a"), card("b")], timeline: [notice, arrival("a"), arrival("b")] };
    const extra = { providerId: "liu_bei_rende", cardIds: ["a", "b"], targetId: "player-2" };
    const before = normalizeRoomData(raw), after = normalizeRoomData(done);
    const intent = localRendePostIntent(before, "trigger", extra);
    assert.equal(isLocalRendeRead(before), true);
    assert.ok(intent);
    assert.equal(localRendePostIntent(before, "trigger", { ...extra, cardIds: ["a", "a"] }), null);
    assert.equal(isLocalRendeSuccessor(before, after, intent), true);
    assert.equal(isLocalRendeSuccessor(before, { ...after, meId: "player-2" }, intent), false);
    assert.equal(isLocalRendeSuccessor(before, { ...after, myHand: [card("a")] }, intent), false);
    assert.equal(isLocalRendeRecipientRead(normalizeRoomData(recipient)), true);
    const oldIdentity = { ...identity, interactionId: "old-interaction", rootFrameId: "old-frame", checkpointId: "old-checkpoint" };
    const oldFact = { ...fact, eventId: "old-root", rootEventId: "old-root", frameId: "old-frame", identity: oldIdentity,
      committedOutcome: { ...fact.committedOutcome, eventId: "old-root", rootEventId: "old-root", frameId: "old-frame", identity: oldIdentity } };
    const oldNotice = { ...notice, id: "old-root", publicFact: { ...notice.publicFact,
      rootEventId: "old-root", interactionId: "old-interaction", frameId: "old-frame" } };
    assert.equal(isLocalRendeRecipientRead(normalizeRoomData({ ...recipient,
      timeline: [oldNotice, ...recipient.timeline], presentationSnapshot: { publicEventFacts: [oldFact, fact] },
    })), true, "a historical gift does not shadow the current private receipts");
    assert.equal(isLocalRendeRecipientRead(normalizeRoomData({ ...recipient, timeline: [notice, arrival("a")] })), false);
    assert.equal(isLocalRendeRecipientRead(normalizeRoomData({ ...recipient, serverNow: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS })), false);
    assert.equal(isLocalRendeRecipientRead(after), false);

    let scope = null;
    const h = v1Harness({ readCapability: candidate => candidate === undefined && !h.store.getSnapshot()
      && h.gateway.view.viewerId === "player-1" ? "v1" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      isLocalRendePostIntent: (current, action, payload) => Boolean(localRendePostIntent(current, action, payload)),
      isLocalRendeRecipientRead,
      canRefreshLocalRendeFromPost: (current, view, action, payload) => {
        const selected = localRendePostIntent(current, action, payload);
        if (!selected) return false;
        scope = { room: current, view, intent: selected };
        return true;
      },
      validateLocalRendeResult: (candidate, view) => scope ? Boolean(view.epoch === scope.view.epoch
        && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
        && isLocalRendeSuccessor(scope.room, candidate, scope.intent)) : null,
    });
    const host = { ...raw, meId: "player-2", myHand: [], isMyTurn: false, isMyAction: false,
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
    h.queue(json(raw), json(host));
    assert.equal((await h.gateway.restoreSavedSession()).meId, "player-2");
    h.queue(v1Response({ value: raw }));
    const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    assert.ok(h.gateway.view.instance);
    const original = h.store.getSnapshot(), calls = h.roomCalls.length;
    h.queue(json({ room: { ...host, actionRevision: "revision-2" } }), v1Response({ value: done }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Liu Bei", code: "ABCDE", room: selected, extra }), true);
    assert.notStrictEqual(h.store.getSnapshot(), original);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
    assert.equal(h.roomCalls.length, calls + 1);
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Self Sacrifice publishes only the clocked paid draw and resumed Play", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const change = { kind: "HP_COST_LOST", playerId: "player-1", amount: 1 };
    const fact = (eventId, changes) => ({ semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root",
      frameId: "frame", identity, category: "SKILL_USED", label: "Self Sacrifice", actorId: "player-1",
      affectedPlayerIds: ["player-1"], effect: { kind: "skill_use" }, committedOutcome: {
        semantics: "PROVEN", visibility: "PUBLIC", eventId, rootEventId: "root", frameId: "frame", identity, actorId: "player-1",
        source: { kind: "skill", label: "Self Sacrifice" }, changes,
      } });
    const root = fact("root", [change]);
    const completed = fact("completed", [change, { kind: "CARD_DRAWN", playerId: "player-1", amount: 2, fromZone: "DECK", toZone: "HAND" }]);
    const notice = (id) => ({ type: "message", id, message: "Self Sacrifice", publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", label: "Self Sacrifice", rootEventId: "root",
      actorId: "player-1", interactionId: "interaction", frameId: "frame",
    } });
    const card = (id) => ({ id, kind: "Dodge", suit: "♠", rank: "7" });
    const arrival = (id) => ({ type: "card", id: `transfer-${id}`, action: "draw", presentation: false,
      privateToPlayerId: "player-1", card: card(id), privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: `transfer-${id}`,
        cardId: id, recipientId: "player-1", sourceZone: "deck", destinationZone: "hand", committedAt: wireNow,
        revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS, rootEventId: "root", interactionId: "interaction", frameId: "frame" } });
    const raw = room("ABCDE", "player-1", { phase: "play", turnSeat: 0, isMyTurn: true, isMyAction: true,
      isTestController: true, isTestRoom: true,
      players: [{ id: "player-1", name: "Huang Gai", hero: "huang-gai", seat: 0, alive: true, hp: 3, isTestPlayer: true },
        { id: "player-2", name: "Other", seat: 1, alive: true, hp: 4, isHost: true }], myHand: [card("old")], timeline: [],
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["trigger", "end_turn"],
        triggerOptions: [{ effectId: "huang_gai_kurou", label: "Self Sacrifice", selection: null }] } });
    const pending = { ...raw, phase: "resolving", actionRevision: "revision-2", isMyTurn: false, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] }, players: [{ ...raw.players[0], hp: 2 }, raw.players[1]],
      timeline: [notice("root")], presentationSnapshot: { publicEventFacts: [root] } };
    const done = { ...pending, phase: "play", actionRevision: "revision-3", isMyTurn: true, isMyAction: true,
      currentAction: raw.currentAction, myHand: [...raw.myHand, card("new-a"), card("new-b")],
      timeline: [notice("root"), arrival("new-a"), arrival("new-b"), notice("completed")],
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [root, completed] } };
    const before = normalizeRoomData(raw), paid = normalizeRoomData(pending), successor = normalizeRoomData(done);
    assert.equal(isLocalSelfSacrificeRead(before), true);
    const intent = localSelfSacrificePostIntent(before, paid, "trigger", "huang_gai_kurou");
    assert.ok(intent);
    assert.equal(isLocalSelfSacrificePending(before, paid, intent), true);
    assert.equal(isLocalSelfSacrificeSuccessor(before, successor, intent), true);
    const short = normalizeRoomData({ ...done, myHand: done.myHand.slice(0, 2), timeline: [notice("root"), arrival("new-a"), notice("completed")],
      presentationSnapshot: { publicEventFacts: [], retainedPublicEventFacts: [root, fact("completed", [change,
        { kind: "CARD_DRAWN", playerId: "player-1", amount: 1, fromZone: "DECK", toZone: "HAND" }])] } });
    assert.equal(isLocalSelfSacrificeSuccessor(before, short, intent), true);
    assert.equal(isLocalSelfSacrificeSuccessor(before, { ...successor, meId: "player-2" }, intent), false);
    assert.equal(isLocalSelfSacrificeSuccessor(before, { ...successor, myHand: successor.myHand.slice(0, 2) }, intent), false);
    assert.equal(isLocalSelfSacrificeSuccessor(before, { ...successor, presentationSnapshot: {
      ...successor.presentationSnapshot, retainedPublicEventFacts: [root],
    } }, intent), false);
    let scope = null;
    const intentForRead = (candidate, view) => scope && h.store.getSnapshot() === scope.room && view.active
      && view.epoch === scope.epoch && view.instance === scope.instance && view.viewerId === scope.viewerId
      ? localSelfSacrificePostIntent(scope.room, candidate, "trigger", "huang_gai_kurou") : null;
    const h = v1Harness({ readCapability: candidate => candidate === undefined && !h.store.getSnapshot()
      && h.gateway.view.viewerId === "player-1" ? "v1" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      canRefreshLocalSelfSacrificeFromPost: (current, view, action, provider) => {
        if (!isLocalSelfSacrificeRead(current) || action !== "trigger" || provider !== "huang_gai_kurou") return false;
        scope = { room: current, epoch: view.epoch, instance: view.instance, viewerId: view.viewerId };
        return true;
      },
      canWaitForLocalSelfSacrificeRead: (candidate, view) => {
        const readIntent = intentForRead(candidate, view);
        return Boolean(readIntent && isLocalSelfSacrificePending(scope.room, candidate, readIntent));
      },
      validateLocalSelfSacrificeResult: (candidate, view) => {
        if (!scope) return null;
        const readIntent = intentForRead(candidate, view);
        return Boolean(readIntent && isLocalSelfSacrificeSuccessor(scope.room, candidate, readIntent));
      },
    });
    const host = { ...raw, meId: "player-2", myHand: [], isMyTurn: false, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] } };
    h.queue(json(raw), json(host));
    const restored = await h.gateway.restoreSavedSession();
    assert.equal(restored && restored.meId, "player-2", "restore binds the controller host");
    h.queue(v1Response({ value: raw }));
    const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    const pair = h.store.getPairedSnapshot(), view = h.gateway.view;
    assert.equal(selected && selected.meId, "player-1");
    assert.equal(pair.room, selected);
    assert.equal(pair.sessionView.epoch, view.epoch);
    assert.equal(pair.sessionView.viewerId, "player-1");
    assert.ok(view.instance);
    assert.equal(pair.sessionView.instance, view.instance);
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
    const original = h.store.getSnapshot(), calls = h.roomCalls.length;
    // A successful POST can return the controller's host fallback. It is a
    // refresh hint only; the selected viewer's GET supplies the paid proof.
    const hostFallback = { ...pending, meId: "player-2", myHand: [] };
    assert.equal(localSelfSacrificePostIntent(before, normalizeRoomData(hostFallback), "trigger", "huang_gai_kurou"), null);
    h.queue(json({ room: hostFallback }), v1Response({ value: pending }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Huang Gai", code: "ABCDE", room: original,
      extra: { providerId: "huang_gai_kurou" } }), true);
    assert.equal(h.store.getSnapshot(), original, "the host POST and paid checkpoint are not published");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
    assert.equal(h.requests.at(-1).mode, "v1");
    h.queue(v1Response({ value: done }));
    assert.equal(Boolean(await h.gateway.refresh({ forceFresh: true })), true);
    assert.equal(h.roomCalls.length, calls + 1);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-3");
    assert.equal(h.store.getSnapshot().meId, "player-1");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Cavalry binds the public Judgement and clocked viewer read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const players = [
      { id: "ma", name: "Ma", hero: "ma-chao", seat: 0, alive: true, isBot: false, isTestPlayer: false },
      { id: "target", name: "Target", hero: "zhao-yun", seat: 1, alive: true, isBot: false, isTestPlayer: false },
      { id: "sima", name: "Sima", hero: "simayi", seat: 2, alive: true, isBot: false, isTestPlayer: false },
    ];
    const rootEvent = { type: "card", id: "attack", resolutionId: "resolution", publicSequence: 1, player: "Ma", target: "Target",
      action: "play", presentation: true, card: { id: "attack-card", kind: "Attack", suit: "♠", rank: "7" } };
    const identity = { interactionId: "interaction", checkpointId: "cp1", presentationRevision: 1 };
    const scene = { semantics: "PROVEN", ...identity, rootFrameId: "frame", activeFrameId: "frame", stage: "ATTACK_RESPONSE",
      continuity: { relation: "ROOT_FRAME" }, sourceId: "ma", activeSourceId: "ma", effect: "card", targetIds: ["target"],
      activeTargetIds: ["target"], decisionActorId: "ma", activeResolverId: "target" };
    const root = { semantics: "PROVEN", ...identity, action: "ATTACK", cardKind: "Attack", physicalCardKind: "Attack",
      rootFrameId: "frame", activeFrameId: "frame", rootEventId: "attack", sourceId: "ma", targetId: "target" };
    const base = { players, phase: "response", turnSeat: 0, isMyAction: true, isTestRoom: false, isTestController: false,
      publicPresentationTurn: { epoch: 4, startPublicSequence: 0 }, myHand: [] };
    const current = room("ABCDE", "ma", { ...base, actionRevision: "attack-rev", timeline: [rootEvent],
      currentAction: { version: 3, kind: "trigger", actorId: "ma", deadline: 1000, legalActions: ["trigger", "decline_trigger"],
        triggerEvent: "attack_targeted", triggerOptions: [{ effectId: "ma_chao_cavalry", label: "Cavalry", selection: null }],
        presentation: { resolutionId: "resolution", readyAfterEventId: "notice" } },
      presentationSnapshot: { identity, interaction: scene, rootAction: root } });
    const originalCard = { id: "original", kind: "Peach", suit: "♥", rank: "4" };
    const replacementCard = { id: "replacement", kind: "Dodge", suit: "♣", rank: "2" };
    const original = (stage, replaced = false, black = false) => ({
      type: "card", id: "judgement", publicSequence: 2, resolutionId: "resolution", player: "Ma", target: "Ma",
      card: black ? { ...originalCard, suit: "♠" } : originalCard, action: "reveal", judgement: true, presentation: true,
      publicJudgementPresentation: { semantics: "PROVEN", visibility: "PUBLIC", judgementId: "judgement",
        targetId: "ma", judgingPlayerId: "ma", purpose: "cavalry", continuationKind: "attack_targeted",
        originatingAction: { eventId: "attack", resolutionId: "resolution" }, causal: { interactionId: "interaction", frameId: "frame" },
        stage, originalStatus: black ? "unsatisfied" : "satisfied", ...(stage === "FINAL" ? { finalStatus: replaced || black ? "unsatisfied" : "satisfied" } : {}),
        ...(replaced ? { replacementEventId: "replacement-event", replacementActorId: "sima" } : {}) },
    });
    const replacementProof = { semantics: "PROVEN", eventId: "replacement-event", effectId: "sima_yi_guicai", effectClass: "JUDGEMENT",
      activationOwnerId: "sima", targetId: "ma", outcome: "REPLACED_JUDGEMENT", rootEventId: "judgement", rootResolutionId: "resolution",
      interactionId: "interaction", rootFrameId: "frame",
      materials: [{ cardId: "replacement", ownerId: "sima", fromZone: "HAND", toZone: "JUDGEMENT" }] };
    const replacement = { type: "card", id: "replacement-event", publicSequence: 3, resolutionId: "resolution", player: "Sima",
      target: "Ma", card: replacementCard, action: "reveal", judgement: true, presentation: true, publicCardEffects: [replacementProof] };
    const pending = (viewer) => {
      const reveal = original("OPEN"), nextIdentity = { ...identity, checkpointId: "cp2", presentationRevision: 2 };
      const facts = projectPublicJudgementPresentations([rootEvent, reveal], [], players);
      return room("ABCDE", viewer, { ...base, actionRevision: "judgement-rev", isMyAction: viewer === "sima",
        myHand: viewer === "sima" ? [replacementCard] : [], timeline: [rootEvent, reveal],
        currentAction: { version: 3, kind: "trigger", actorId: "sima", deadline: 1000, legalActions: viewer === "sima" ? ["trigger", "decline_trigger"] : [],
          triggerEvent: "judgement_revealed", triggerOptions: viewer === "sima" ? [{ effectId: "sima_yi_guicai", label: "Necromancy",
            selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["replacement"] } }] : [],
          presentation: { resolutionId: "resolution", readyAfterEventId: "judgement" } },
        presentationSnapshot: { identity: nextIdentity, interaction: { ...scene, ...nextIdentity, stage: "JUDGEMENT",
          activeTargetIds: ["ma"], decisionActorId: "sima", activeResolverId: "sima" }, publicJudgementPresentations: facts } });
    };
    const settled = (viewer, replaced, black = false) => {
      const reveal = original("FINAL", replaced, black), timeline = [rootEvent, reveal, ...(replaced ? [replacement] : [])];
      const facts = projectPublicJudgementPresentations(timeline, replaced ? [{ ...replacementProof, cards: [replacementCard] }] : [], players);
      return room("ABCDE", viewer, { ...base, actionRevision: "settled-rev", myHand: [], timeline,
        currentAction: { version: 3, kind: replaced || black ? "response" : "turn", actorId: replaced || black ? "target" : "ma", legalActions: [] },
        presentationSnapshot: { publicJudgementPresentations: facts } });
    };
    const sourcePending = pending("ma"), simaPending = pending("sima"), red = settled("ma", false), black = settled("sima", true);
    assert.equal(isLocalCavalryRead(current), true);
    for (const missing of ["targetIds", "activeTargetIds", "continuity"]) {
      assert.equal(isLocalCavalryRead({ ...current, presentationSnapshot: { ...current.presentationSnapshot,
        interaction: { ...current.presentationSnapshot.interaction, [missing]: undefined } } }), false);
    }
    assert.equal(isLocalCavalryRead(sourcePending), true);
    assert.equal(isLocalCavalryRead(simaPending), true);
    assert.equal(isLocalCavalrySuccessor(current, sourcePending), true);
    assert.equal(isLocalCavalrySuccessor(current, red), true);
    assert.equal(isLocalCavalrySuccessor(current, settled("ma", false, true)), true);
    assert.equal(isLocalCavalrySuccessor(simaPending, black), true);
    assert.equal(isLocalCavalrySuccessor(simaPending, { ...black, meId: "target" }), false);
    assert.equal(isLocalCavalrySuccessor(simaPending, { ...black, publicPresentationTurn: { epoch: 5 } }), false);
    assert.equal(isLocalCavalrySuccessor(simaPending, { ...black, myHand: [replacementCard] }), false);
    assert.equal(isLocalCavalryRead({ ...current, presentationSnapshot: { ...current.presentationSnapshot,
      rootAction: { ...root, playedAs: "attack" } } }), false);
    assert.equal(isLocalCavalryPostHint(simaPending, black, "trigger", "sima_yi_guicai", "replacement"), true);
    assert.equal(isLocalCavalryPostHint(simaPending, black, "trigger", "sima_yi_guicai", "other"), false);
    assert.equal(isLocalCavalryPostHint(current, sourcePending, "trigger", "ma_chao_cavalry"), true);
    const resolving = { ...simaPending, phase: "resolving", actionRevision: "resolving-rev", currentAction: { kind: "none" } };
    assert.equal(isLocalCavalryPending(simaPending, resolving), true);
    const h = v1Harness({ readCapability: (candidate) => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      retainLocalCoherentResult: (candidate) => isLocalCavalrySuccessor(h.store.getSnapshot(), candidate),
      canRefreshLocalCavalryFromPost: (prior, candidate, view, action, provider, cardId, cardIds) => Boolean(view.instance)
        && isLocalCavalryPostHint(prior, candidate, action, provider, cardId, cardIds),
      canWaitForLocalCavalryRead: (candidate) => isLocalCavalryPending(h.store.getSnapshot(), candidate) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: current }));
    assert.ok(await h.gateway.refresh());
    h.queue(json({ room: sourcePending }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "attack-rev");
      return v1Response({ value: sourcePending });
    });
    assert.equal(await h.gateway.command({ action: "trigger", name: "Ma", code: "ABCDE", room: current,
      extra: { providerId: "ma_chao_cavalry" } }), true);
    assert.equal(h.store.getSnapshot().actionRevision, "judgement-rev");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Jianxiong publishes only the selected viewer's proven Attack card after a fresh read", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const attack = { id: "attack", kind: "Attack", suit: "♠", rank: "A" };
    const held = { id: "held", kind: "Dodge", suit: "♥", rank: "3" };
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const damage = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "damage", rootEventId: "root",
      resolutionId: "resolution", frameId: "frame", identity, category: "DAMAGE_APPLIED", actorId: "player-2",
      affectedPlayerIds: ["player-1"], committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC",
        eventId: "damage", rootEventId: "root", frameId: "frame", identity, actorId: "player-2",
        source: { kind: "damage", label: "Attack", cardKind: "Attack" },
        changes: [{ kind: "DAMAGE_APPLIED", playerId: "player-1", amount: 1 }] } };
    const root = { type: "card", id: "root", resolutionId: "resolution", action: "play", card: attack,
      publicFact: { semantics: "PROVEN", visibility: "PUBLIC", category: "CARD_PLAYED", actorId: "player-2",
        rootEventId: "root", committedIdentity: identity, affectedPlayerIds: ["player-1"],
        interactionId: "interaction", frameId: "frame" } };
    const players = [{ id: "player-1", name: "Cao Cao", hero: "cao-cao", seat: 1, alive: true, hp: 3, isTestPlayer: true },
      { id: "player-2", name: "Attacker", seat: 0, alive: true, hp: 4, isHost: true }];
    const current = room("ABCDE", "player-1", { phase: "response", turnSeat: 0, isMyAction: true, isTestRoom: true,
      isTestController: true, players, myHand: [held], publicPresentationTurn: { epoch: 1, startPublicSequence: null },
      pending: { kind: "trigger" }, currentAction: { version: 3, kind: "trigger", actorId: "player-1",
        triggerEvent: "damage_suffered", legalActions: ["trigger", "decline_trigger"], deadline: 1000,
        triggerOptions: [{ effectId: "cao_cao_jianxiong", label: "Treachery", selection: null }],
        presentation: { resolutionId: "resolution", readyAfterEventId: "notice" } },
      timeline: [root, { type: "message", id: "notice", message: "Treachery" }],
      presentationSnapshot: { interaction: { semantics: "PROVEN", stage: "DAMAGE", interactionId: "interaction",
        rootFrameId: "frame", activeFrameId: "frame", parentFrameId: null, activeSourceId: "player-2",
        activeResolverId: "player-1", decisionActorId: "player-1", activeTargetIds: ["player-1"] },
        publicEventFacts: [damage] } });
    const gain = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "gain", rootEventId: "root", frameId: "frame",
      identity, category: "SKILL_USED", label: "Treachery", actorId: "player-1", affectedPlayerIds: ["player-1"],
      effect: { kind: "gain_damage_cards", effectId: "cao_cao_jianxiong" }, committedOutcome: {
        semantics: "PROVEN", visibility: "PUBLIC", eventId: "gain", rootEventId: "root", frameId: "frame",
        identity, actorId: "player-1", source: { kind: "other", label: "Treachery" },
        changes: [{ kind: "CARD_GAINED", playerId: "player-1", amount: 1, fromZone: "DISCARD", toZone: "HAND" }] } };
    const arrival = { type: "card", id: "transfer", action: "gain", presentation: false, privateToPlayerId: "player-1",
      card: attack, privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "transfer", cardId: "attack",
        recipientId: "player-1", sourceZone: "damage_cards", sourcePlayerId: "player-2", destinationZone: "hand",
        committedAt: wireNow, revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS, rootEventId: "root",
        rootResolutionId: "resolution", interactionId: "interaction", frameId: "frame" } };
    const done = { ...current, phase: "play", actionRevision: "revision-2", pending: null, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] },
      myHand: [held, attack], timeline: [...current.timeline, { type: "message", id: "gain", message: "Treachery",
        publicFact: { semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", actorId: "player-1",
          rootEventId: "root", frameId: "frame", interactionId: "interaction",
          effect: { kind: "gain_damage_cards", effectId: "cao_cao_jianxiong" } } }, arrival],
      presentationSnapshot: { ...current.presentationSnapshot, retainedPublicEventFacts: [gain] } };
    const declined = { ...done, myHand: [held], timeline: current.timeline,
      presentationSnapshot: current.presentationSnapshot };
    assert.equal(isLocalJianxiongRead(current), true);
    assert.equal(localJianxiongPostIntent(current, "trigger", { providerId: "cao_cao_jianxiong" }), "apply");
    assert.equal(localJianxiongPostIntent(current, "decline_trigger", {}), "decline");
    assert.equal(localJianxiongPostIntent(current, "trigger", { providerId: "other" }), null);
    assert.equal(isLocalJianxiongSuccessor(current, done, "apply"), true);
    assert.equal(isLocalJianxiongSuccessor(current, declined, "decline"), true);
    assert.equal(isLocalJianxiongSuccessor(current, { ...done, meId: "player-2" }, "apply"), false);
    assert.equal(isLocalJianxiongSuccessor(current, { ...done, timeline: done.timeline.slice(0, -1) }, "apply"), false);
    assert.equal(isLocalJianxiongSuccessor(current, { ...done, myHand: [held, { ...attack, id: "other" }] }, "apply"), false);
    assert.equal(isLocalJianxiongSuccessor(current, { ...done, presentationSnapshot: { ...done.presentationSnapshot,
      retainedPublicEventFacts: [{ ...gain, frameId: "other" }] } }, "apply"), false);
    assert.equal(isLocalJianxiongSuccessor(current, done, "decline"), false);
    const h = v1Harness({
      readCapability: candidate => candidate === undefined && h.gateway.view.viewerId === "player-1"
        ? "local-coherent" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      localJianxiongPostIntent: (before, _view, action, extra) => localJianxiongPostIntent(before, action, extra),
      retainLocalJianxiongResult: (before, candidate, _view, intent) => isLocalJianxiongSuccessor(before, candidate, intent),
    });
    const host = { ...current, meId: "player-2", myHand: [], myRole: null, privateRole: null, isMyAction: false,
      pending: null, currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] },
      presentationSnapshot: null };
    h.queue(json(host));
    const restored = await h.gateway.restoreSavedSession();
    assert.equal(restored && restored.meId, "player-2", "restore binds the controller host");
    h.queue(v1Response({ value: current }));
    const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    const pair = h.store.getPairedSnapshot(), view = h.gateway.view, clock = h.store.getClockSnapshot();
    assert.equal(selected && selected.meId, "player-1");
    assert.equal(pair.room, selected);
    assert.equal(pair.sessionView.epoch, view.epoch);
    assert.equal(pair.sessionView.viewerId, "player-1");
    assert.ok(view.instance);
    assert.equal(pair.sessionView.instance, view.instance);
    assert.equal(h.requests.at(-1).mode, "v1");
    assert.equal(h.requests.at(-1).url.searchParams.get("testViewerId"), "player-1");
    assert.ok(clock);
    assert.equal(clock.epoch, view.epoch);
    assert.equal(clock.instance, view.instance);
    assert.equal(clock.viewerId, "player-1");
    const before = h.store.getSnapshot(), calls = h.roomCalls.length, fresh = deferred();
    const hostFallback = { ...declined, meId: "player-2", myHand: [] };
    h.queue(json({ room: hostFallback }), () => fresh.promise);
    const command = h.gateway.command({ action: "trigger", name: "Cao Cao", code: "ABCDE", room: before,
      extra: { providerId: "cao_cao_jianxiong" } });
    await nextTurn();
    assert.equal(h.roomCalls.length, calls);
    assert.equal(h.store.getSnapshot(), before);
    fresh.resolve(v1Response({ value: done }));
    assert.equal(await command, true);
    assert.equal(h.roomCalls.length, calls + 1);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Luoshen binds the public Judgement and the viewer's physical arrival", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const players = [
      { id: "zhen", name: "Zhen", hero: "zhen-ji", seat: 0, alive: true },
      { id: "sima", name: "Sima", hero: "simayi", seat: 1, alive: true },
    ];
    const original = { id: "original", kind: "Peach", suit: "♥", rank: "4" };
    const replacement = { id: "replacement", kind: "Dodge", suit: "♣", rank: "2" };
    const held = { id: "held", kind: "Attack", suit: "♠", rank: "7" };
    const notice = { type: "message", id: "offer", publicSequence: 1, message: "Zhen may use Godess of Luo River." };
    const activation = { type: "message", id: "activation", publicSequence: 2, actorId: "zhen",
      resolutionId: "resolution", message: "Zhen uses Godess of Luo River." };
    const reveal = stage => ({
      type: "card", id: "judgement", publicSequence: 3, resolutionId: "resolution", player: "Zhen", target: "Zhen",
      card: original, action: "reveal", judgement: true, presentation: true,
      publicJudgementPresentation: { semantics: "PROVEN", visibility: "PUBLIC", judgementId: "judgement",
        targetId: "zhen", judgingPlayerId: "zhen", purpose: "luoshen", continuationKind: "luoshen",
        originatingAction: { eventId: "activation", resolutionId: "resolution" }, resolutionId: "resolution",
        causal: { interactionId: "interaction", frameId: "frame" }, stage, originalStatus: "unsatisfied",
        ...(stage === "FINAL" ? { finalStatus: "satisfied", replacementEventId: "replace", replacementActorId: "sima" } : {}) },
    });
    const effect = { semantics: "PROVEN", eventId: "replace", effectId: "sima_yi_guicai", effectClass: "JUDGEMENT",
      activationOwnerId: "sima", targetId: "zhen", outcome: "REPLACED_JUDGEMENT",
      rootEventId: "judgement", rootResolutionId: "resolution", interactionId: "interaction", rootFrameId: "frame",
      materials: [{ cardId: replacement.id, ownerId: "sima", fromZone: "HAND", toZone: "JUDGEMENT" }] };
    const replaced = { type: "card", id: "replace", publicSequence: 4, resolutionId: "resolution", player: "Sima", target: "Zhen",
      card: replacement, action: "reveal", judgement: true, presentation: true, publicCardEffects: [effect] };
    const repeat = { type: "message", id: "repeat", publicSequence: 5, resolutionId: "resolution",
      message: "Zhen may use Godess of Luo River again." };
    const arrival = { type: "card", id: "arrival", player: "Zhen", target: "Zhen", card: replacement, action: "gain",
      presentation: false, privateToPlayerId: "zhen", privateHandTransfer: { semantics: "PRIVATE_PROVEN",
        transferId: "arrival", cardId: replacement.id, recipientId: "zhen", sourcePlayerId: "zhen",
        sourceZone: "judgement", destinationZone: "hand", rootEventId: "replace", rootResolutionId: "resolution",
        interactionId: "interaction", frameId: "frame", committedAt: 1000, revealUntil: 1000 + PRIVATE_HAND_REVEAL_DURATION_MS } };
    const base = { players, phase: "response", pending: { kind: "trigger" }, turnSeat: 0, isTestRoom: false,
      isTestController: false, publicPresentationTurn: { epoch: 4, startPublicSequence: 0 } };
    const trigger = (actorId, triggerEvent, readyAfterEventId, options, legalActions) => ({
      version: 3, kind: "trigger", actorId, triggerEvent, deadline: 1000, legalActions, triggerOptions: options,
      ...(legalActions.includes("decline_trigger") ? { declineAction: "decline_trigger" } : {}),
      presentation: { resolutionId: "resolution", readyAfterEventId },
    });
    const luoshen = [{ effectId: "zhen_ji_luoshen", label: "Godess of Luo River", selection: null, allowDecline: true }];
    const scene = { semantics: "PROVEN", stage: "JUDGEMENT", interactionId: "interaction", rootFrameId: "frame",
      activeFrameId: "frame", parentFrameId: null, sourceId: "zhen", activeSourceId: "zhen", activeTargetIds: ["zhen"],
      decisionActorId: "sima", activeResolverId: "sima" };
    const current = room("ABCDE", "zhen", { ...base, actionRevision: "offer-rev", isMyTurn: true, isMyAction: true,
      myHand: [held], timeline: [notice], presentationSnapshot: null,
      currentAction: trigger("zhen", "turn_start", "offer", luoshen, ["trigger", "decline_trigger"]) });
    const openTimeline = [notice, activation, reveal("OPEN")];
    const openFacts = projectPublicJudgementPresentations(openTimeline, [], players);
    const pending = viewer => room("ABCDE", viewer, { ...base, actionRevision: "judgement-rev",
      isMyTurn: viewer === "zhen", isMyAction: viewer === "sima", myHand: viewer === "zhen" ? [held] : [replacement],
      timeline: openTimeline, presentationSnapshot: { interaction: scene, publicJudgementPresentations: openFacts },
      currentAction: trigger("sima", "judgement_revealed", "judgement", viewer === "sima"
        ? [{ effectId: "sima_yi_guicai", label: "Necromancy", selection: { type: "cards", min: 1, max: 1, eligibleCardIds: ["replacement"] } }] : [],
        viewer === "sima" ? ["trigger", "decline_trigger"] : []) });
    const finalTimeline = [notice, activation, reveal("FINAL"), replaced, repeat];
    const finalFacts = projectPublicJudgementPresentations(finalTimeline, [{ ...effect, cards: [replacement] }], players);
    const resumed = viewer => room("ABCDE", viewer, { ...base, actionRevision: "repeat-rev", serverNow: 1100,
      isMyTurn: viewer === "zhen", isMyAction: viewer === "zhen",
      myHand: viewer === "zhen" ? [held, replacement] : [], timeline: viewer === "zhen" ? [...finalTimeline, arrival] : finalTimeline,
      presentationSnapshot: { interaction: { ...scene, decisionActorId: "zhen", activeResolverId: "zhen" },
        publicJudgementPresentations: finalFacts },
      currentAction: trigger("zhen", "turn_start", "repeat", viewer === "zhen" ? luoshen : [],
        viewer === "zhen" ? ["trigger", "decline_trigger"] : []) });
    const zhenPending = pending("zhen"), simaPending = pending("sima"), zhenRepeat = resumed("zhen"), simaRepeat = resumed("sima");
    assert.equal(isLocalLuoshenRead(current), true);
    assert.equal(isLocalLuoshenRead(zhenPending), true);
    assert.equal(isLocalLuoshenRead(simaPending), true);
    assert.equal(isLocalLuoshenSuccessor(current, zhenPending, { kind: "open" }), true);
    assert.equal(isLocalLuoshenSuccessor(zhenPending, zhenRepeat), true);
    assert.equal(isLocalLuoshenSuccessor(zhenPending, { ...zhenRepeat, timeline: finalTimeline }), false);
    assert.equal(isLocalLuoshenSuccessor(zhenPending, { ...zhenRepeat, meId: "sima" }), false);
    assert.equal(isLocalLuoshenSuccessor(simaPending, simaRepeat, { kind: "replace", cardId: "other" }), false);
    const choice = localLuoshenPostIntent(simaPending, "trigger", { providerId: "sima_yi_guicai", cardId: "replacement" });
    assert.deepEqual(choice, { kind: "replace", cardId: "replacement" });
    assert.equal(isLocalLuoshenSuccessor(simaPending, simaRepeat, choice), true);
    assert.equal(isLocalLuoshenPending(current, { ...current, phase: "resolving", pending: null, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] } }), true);
    const red = reveal("FINAL");
    red.publicJudgementPresentation = { ...red.publicJudgementPresentation, finalStatus: "unsatisfied",
      replacementEventId: undefined, replacementActorId: undefined };
    const redTimeline = [notice, activation, red];
    const draw = room("ABCDE", "zhen", { ...base, phase: "draw", pending: null, actionRevision: "draw-rev",
      isMyTurn: true, isMyAction: true, myHand: [held], timeline: redTimeline,
      currentAction: { version: 3, kind: "turn", actorId: "zhen", legalActions: ["draw"] },
      presentationSnapshot: { publicJudgementPresentations: projectPublicJudgementPresentations(redTimeline, [], players) } });
    assert.equal(isLocalLuoshenSuccessor(current, draw, { kind: "open" }), true);
    assert.deepEqual(localLuoshenPostIntent(draw, "draw", {}), { kind: "draw" });
    const drawn = [{ id: "d1", kind: "Dodge", suit: "♥", rank: "3" }, { id: "d2", kind: "Attack", suit: "♣", rank: "5" }];
    const drawFact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "draw-event", rootEventId: "draw-event",
      category: "EFFECT_APPLIED", actorId: "zhen", affectedPlayerIds: ["zhen"], effect: { kind: "draw_phase" },
      committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "draw-event", rootEventId: "draw-event",
        source: { kind: "phase", label: "Draw Phase" },
        changes: [{ kind: "CARD_DRAWN", playerId: "zhen", amount: 2, fromZone: "DECK", toZone: "HAND" }] } };
    const draws = drawn.map((card, i) => ({ type: "card", id: "arrival-" + i, card, action: "draw", presentation: false,
      privateToPlayerId: "zhen", privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "arrival-" + i,
        cardId: card.id, recipientId: "zhen", sourceZone: "deck", destinationZone: "hand", rootEventId: "draw-event",
        committedAt: 1000, revealUntil: 1000 + PRIVATE_HAND_REVEAL_DURATION_MS } }));
    const play = { ...draw, phase: "play", actionRevision: "play-rev", serverNow: 1100, myHand: [held, ...drawn],
      currentAction: { version: 3, kind: "turn", actorId: "zhen", legalActions: ["play_card"] },
      timeline: [...redTimeline, { type: "message", id: "draw-event", actorId: "zhen", publicFact: { category: "EFFECT_APPLIED" } }, ...draws],
      presentationSnapshot: { ...draw.presentationSnapshot, publicEventFacts: [drawFact] } };
    assert.equal(isLocalLuoshenSuccessor(draw, play, { kind: "draw" }), true);
    assert.equal(isLocalLuoshenSuccessor(draw, { ...play, timeline: play.timeline.slice(0, -1) }, { kind: "draw" }), false);
    const h = v1Harness({ readCapability: candidate => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      localLuoshenPostIntent: (value, _view, action, extra) => localLuoshenPostIntent(value, action, extra),
      isLocalLuoshenClockReady: () => true,
      retainLocalLuoshenResult: (before, after, _view, intent) => isLocalLuoshenSuccessor(before, after, intent) });
    h.queue(json(current));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: current }));
    assert.ok(await h.gateway.refresh());
    h.queue(json({ room: zhenPending }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "offer-rev");
      return v1Response({ value: zhenPending });
    });
    assert.equal(await h.gateway.command({ action: "trigger", name: "Zhen", code: "ABCDE", room: current,
      extra: { providerId: "zhen_ji_luoshen" } }), true);
    assert.equal(h.store.getSnapshot().actionRevision, "judgement-rev");
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Fanjian binds the public outcome and recipient-only physical arrival", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const selected = { id: "selected", kind: "Dodge", suit: "♦", rank: "2" };
    const sourceOther = { id: "source-other", kind: "Attack", suit: "♠", rank: "7" };
    const targetOther = { id: "target-other", kind: "Peach", suit: "♥", rank: "3" };
    const players = [
      { id: "zhou", name: "Zhou", hero: "zhou-yu", seat: 0, alive: true, hp: 4, maxHp: 4, handCount: 2 },
      { id: "target", name: "Target", hero: "caocao", seat: 1, alive: true, hp: 4, maxHp: 4, handCount: 1 },
    ];
    const action = { semantics: "PROVEN", effectId: "zhou_yu_fanjian", rootEventId: "root",
      sourceId: "zhou", targetId: "target", interactionId: "interaction", rootFrameId: "frame" };
    const root = { type: "message", id: "root", resolutionId: "root-resolution", message: "Sowing Distrust",
      publicSkillEffect: { effectId: action.effectId, sourceId: action.sourceId, targetId: action.targetId },
      publicFact: { semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", rootEventId: "root",
        actorId: "zhou", affectedPlayerIds: ["target"], effect: { kind: "targeted_skill" },
        interactionId: "interaction", frameId: "frame", committedIdentity: { interactionId: "interaction", rootFrameId: "frame" } } };
    const scene = { semantics: "PROVEN", stage: "SEQUENTIAL_CHOICE", interactionId: "interaction",
      rootFrameId: "frame", activeFrameId: "frame", parentFrameId: null, sourceId: "zhou",
      activeSourceId: "zhou", activeTargetIds: ["target"], decisionActorId: "target",
      activeResolverId: "target", continuity: { relation: "ROOT_FRAME", parentFrameId: null } };
    const selection = { type: "choice_and_target_cards", targetId: "zhou", min: 1, max: 1,
      choices: ["♥", "♦", "♣", "♠"].map(id => ({ id, label: id })), eligibleKeys: ["hand:0", "hand:1"] };
    const base = { players, turnSeat: 0, isTestRoom: false, isTestController: false, serverNow: 1100,
      publicPresentationTurn: { epoch: 4, startPublicSequence: 0 } };
    const normalized = value => normalizeRoomData(value, 1100);
    const offer = normalized(room("ABCDE", "zhou", { ...base, phase: "play", pending: null, actionRevision: "offer",
      isMyTurn: true, isMyAction: true, myHand: [selected, sourceOther], timeline: [],
      currentAction: { version: 3, kind: "turn", actorId: "zhou", deadline: 0, legalActions: ["trigger", "end_turn"],
        triggerOptions: [{ effectId: "zhou_yu_fanjian", label: "Sowing Distrust", selection: { type: "target", targetIds: ["target"] } }] } }));
    const window = viewer => normalized(room("ABCDE", viewer, { ...base, phase: "response", pending: { kind: "trigger" },
      actionRevision: "window", isMyTurn: viewer === "zhou", isMyAction: viewer === "target",
      myHand: viewer === "zhou" ? [selected, sourceOther] : [targetOther], timeline: [root],
      presentationSnapshot: { interaction: scene, skillEffectAction: action },
      currentAction: { version: 3, kind: "trigger", actorId: "target", deadline: 1000, triggerEvent: "hero_choice",
        legalActions: viewer === "target" ? ["trigger"] : [], presentation: { resolutionId: "root-resolution", readyAfterEventId: "root" },
        triggerOptions: viewer === "target" ? [{ effectId: "zhou_yu_fanjian_choice", label: "Choose", selection, allowDecline: false }] : [] } }));
    const sourceWindow = window("zhou"), targetWindow = window("target");
    const proof = { ...action, eventId: "result", outcome: "SUITS_DIFFERED", guess: "♥",
      revealEventId: "reveal", physicalCardId: selected.id, damage: { outcome: "DAMAGE_APPLIED", amount: 1, eventId: "damage" } };
    const reveal = { type: "card", id: "reveal", resolutionId: "reveal-resolution", action: "reveal", card: selected,
      publicZoneTransition: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "reveal", sourceEventId: "reveal",
        rootEventId: "root", physicalCardId: selected.id, from: { zone: "HAND", ownerId: "zhou" }, to: { zone: "HAND", ownerId: "target" } } };
    const result = { type: "message", id: "result", message: "Sowing Distrust resolved", importance: "essential", finalResult: true,
      publicSkillEffectSettlement: proof };
    const damage = { type: "message", id: "damage", message: "Damage", publicFact: { semantics: "PROVEN", visibility: "PUBLIC",
      category: "DAMAGE_APPLIED", rootEventId: "root", actorId: "zhou", affectedPlayerIds: ["target"], amount: 1,
      interactionId: "interaction", frameId: "frame", committedIdentity: { interactionId: "interaction", rootFrameId: "frame" },
      committedOutcome: { source: { kind: "damage", label: "Sowing Distrust" }, changes: [{ kind: "DAMAGE_APPLIED", playerId: "target", amount: 1 }] } } };
    const arrival = { type: "card", id: "arrival", action: "gain", presentation: false, privateToPlayerId: "target", card: selected,
      privateHandTransfer: { semantics: "PRIVATE_PROVEN", transferId: "arrival", cardId: selected.id, recipientId: "target",
        sourcePlayerId: "zhou", sourceZone: "hand", destinationZone: "hand", rootEventId: "reveal",
        rootResolutionId: "reveal-resolution", committedAt: 1000, revealUntil: 1000 + PRIVATE_HAND_REVEAL_DURATION_MS } };
    const settled = viewer => normalized(room("ABCDE", viewer, { ...base, phase: "play", pending: null, actionRevision: "settled",
      players: [{ ...players[0], handCount: 1 }, { ...players[1], hp: 3, handCount: 2 }],
      isMyTurn: viewer === "zhou", isMyAction: viewer === "zhou",
      myHand: viewer === "zhou" ? [sourceOther] : [targetOther, selected],
      timeline: [root, reveal, result, damage, ...(viewer === "target" ? [arrival] : [])],
      presentationSnapshot: { skillEffectSettlements: [proof] },
      currentAction: { version: 3, kind: "turn", actorId: "zhou", deadline: 0, legalActions: viewer === "zhou" ? ["end_turn"] : [] } }));
    const targetIntent = localFanjianPostIntent(targetWindow, "trigger",
      { providerId: "zhou_yu_fanjian_choice", choice: "♥", cardKeys: ["hand:0"] });
    assert.deepEqual(targetIntent, { kind: "choose", choice: "♥", cardKey: "hand:0" });
    assert.equal(isLocalFanjianRead(offer), true);
    assert.deepEqual(localFanjianPostIntent(offer, "trigger", { providerId: "zhou_yu_fanjian", targetId: "target" }),
      { kind: "open", targetId: "target" });
    assert.equal(localFanjianPostIntent(offer, "trigger", { providerId: "zhou_yu_fanjian", targetId: "other" }), null);
    assert.equal(localFanjianPostIntent(offer, "trigger", { providerId: "zhou_yu_fanjian", targetIds: ["target"] }), null);
    assert.equal(localFanjianPostIntent(offer, "trigger", { providerId: "zhou_yu_fanjian", targetId: "target", targetIds: ["target"] }), null);
    assert.equal(localFanjianPostIntent(offer, "trigger", { providerId: "zhou_yu_fanjian", targetId: "target", choice: "♥" }), null);
    assert.equal(isLocalFanjianRead(sourceWindow), true);
    assert.equal(isLocalFanjianRead(targetWindow), true);
    assert.equal(isLocalFanjianSuccessor(offer, sourceWindow, { kind: "open", targetId: "target" }), true);
    assert.equal(isLocalFanjianSuccessor(targetWindow, settled("target"), targetIntent), true);
    assert.equal(isLocalFanjianSuccessor(sourceWindow, settled("zhou")), true);
    assert.equal(isLocalFanjianSuccessor(targetWindow, settled("target"), { ...targetIntent, choice: "♠" }), false);
    assert.equal(isLocalFanjianSuccessor(targetWindow, { ...settled("target"), timelineHistory: [root, reveal, result, damage] }, targetIntent), false);
    assert.equal(isLocalFanjianSuccessor(sourceWindow, { ...settled("zhou"), timelineHistory: [root, reveal, result, damage, arrival] }), false);
    assert.equal(isLocalFanjianSuccessor(targetWindow, { ...settled("target"), players }, targetIntent), false);
    assert.equal(isLocalFanjianSuccessor(targetWindow, { ...settled("target"), serverNow: 999 }, targetIntent), false);
    const matchedProof = { ...proof, outcome: "SUITS_MATCHED", guess: "♦", damage: { outcome: "NO_DAMAGE", amount: 0 } };
    const matchedResult = { ...result, publicSkillEffectSettlement: matchedProof };
    const matched = { ...settled("target"), players: [{ ...players[0], handCount: 1 }, { ...players[1], handCount: 2 }],
      timelineHistory: [root, reveal, matchedResult, arrival], presentationSnapshot: { skillEffectSettlements: [matchedProof] } };
    assert.equal(isLocalFanjianSuccessor(targetWindow, matched, { ...targetIntent, choice: "♦" }), true);
    assert.equal(isLocalFanjianSuccessor(targetWindow, { ...matched, timelineHistory: [root, reveal, matchedResult,
      { ...arrival, privateHandTransfer: { ...arrival.privateHandTransfer, rootEventId: "other" } }] },
      { ...targetIntent, choice: "♦" }), false);
    assert.equal(isLocalFanjianPending(targetWindow, { ...targetWindow, phase: "resolving", pending: null, isMyAction: false,
      currentAction: { kind: "none", actorId: null, legalActions: [] } }), true);
    assert.equal(localFanjianPostIntent(targetWindow, "trigger", { providerId: "zhou_yu_fanjian_choice",
      choice: "♥", cardKeys: ["hand:9"] }), null);

    const h = v1Harness({ readCapability: candidate => localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      localFanjianPostIntent: (value, _view, action, extra) => localFanjianPostIntent(value, action, extra),
      isLocalFanjianClockReady: () => true,
      retainLocalFanjianResult: (before, after, _view, intent) => isLocalFanjianSuccessor(before, after, intent) });
    h.queue(json(offer));
    await h.gateway.restoreSavedSession();
    h.queue(v1Response({ value: offer }));
    assert.ok(await h.gateway.refresh());
    h.queue(json({ room: sourceWindow }), () => {
      assert.equal(h.store.getSnapshot().actionRevision, "offer");
      return v1Response({ value: sourceWindow });
    });
    assert.equal(await h.gateway.command({ action: "trigger", name: "Zhou", code: "ABCDE", room: h.store.getSnapshot(),
      extra: { providerId: "zhou_yu_fanjian", targetId: "target" } }), true);
    assert.equal(h.store.getSnapshot().actionRevision, "window");
    assert.equal(h.requests.find(request => request.method === "POST").body.targetId, "target");
    assert.equal(h.requests.find(request => request.method === "POST").body.targetIds, undefined);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});

test("local Equilibrium binds one Hand and one Equipment cost to two private draws", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: { dataset: { wtkLocalRoomRead: "v1" } } } });
  try {
    const card = (id, kind = "Dodge") => ({ id, kind, suit: "♠", rank: "7" });
    const handCost = card("hand-cost"), equipmentCost = card("equipment-cost", "BlueSteelSword");
    const draws = [card("draw-one"), card("draw-two", "Attack")];
    const identity = { interactionId: "interaction", rootFrameId: "frame", checkpointId: "checkpoint", presentationRevision: 2 };
    const extra = { providerId: "sun_quan_zhiheng", cardIds: [handCost.id, equipmentCost.id] };
    const raw = room("ABCDE", "player-1", { phase: "play", turnSeat: 0, isMyTurn: true, isMyAction: true,
      isTestController: true, isTestRoom: true, pending: null, publicPresentationTurn: { epoch: 3, startPublicSequence: null },
      presentationSnapshot: { publicEventFacts: [] }, serverNow: wireNow,
      players: [{ id: "player-1", name: "Sun", hero: "sun-quan", seat: 0, alive: true, isTestPlayer: true,
        equipmentCards: [equipmentCost] }, { id: "player-2", name: "Host", seat: 1, alive: true, isHost: true }],
      myHand: [handCost, card("kept")], timeline: [],
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["trigger", "end_turn"],
        triggerOptions: [{ effectId: "sun_quan_zhiheng", label: "Equilibrium",
          selection: { type: "cards", min: 1, max: 3, eligibleCardIds: [handCost.id, "kept", equipmentCost.id] } }] } });
    const changes = [
      { kind: "CARD_DISCARDED", playerId: "player-1", amount: 1, fromZone: "HAND", toZone: "DISCARD" },
      { kind: "CARD_DISCARDED", playerId: "player-1", amount: 1, fromZone: "EQUIPMENT", toZone: "DISCARD" },
      { kind: "CARD_DRAWN", playerId: "player-1", amount: 2, fromZone: "DECK", toZone: "HAND" },
    ];
    const fact = { semantics: "PROVEN", visibility: "PUBLIC", eventId: "outcome", rootEventId: "cost", frameId: "frame",
      identity, category: "SKILL_USED", label: "Equilibrium", actorId: "player-1", affectedPlayerIds: ["player-1"],
      effect: { kind: "skill_use" }, committedOutcome: { semantics: "PROVEN", visibility: "PUBLIC", eventId: "outcome",
        rootEventId: "cost", frameId: "frame", identity, category: "SKILL_USED", actorId: "player-1",
        affectedPlayerIds: ["player-1"], source: { kind: "skill", label: "Equilibrium" }, changes } };
    const cost = { type: "cards", id: "cost", action: "discard", presentation: true, cards: [handCost, equipmentCost],
      publicCardEffects: [{ semantics: "PROVEN", eventId: "cost", effectId: extra.providerId, effectClass: "COST",
        activationOwnerId: "player-1", source: { kind: "skill", label: "Equilibrium", providerId: extra.providerId },
        outcome: "DRAW_COUNT_MATCHES_DISCARDED", materials: [
          { cardId: handCost.id, ownerId: "player-1", fromZone: "HAND", toZone: "DISCARD" },
          { cardId: equipmentCost.id, ownerId: "player-1", fromZone: "EQUIPMENT", toZone: "DISCARD" },
        ] }] };
    const notice = { type: "message", id: "outcome", message: "Equilibrium", publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", category: "SKILL_USED", label: "Equilibrium", rootEventId: "cost",
      actorId: "player-1", interactionId: "interaction", frameId: "frame", committedIdentity: identity } };
    const arrivals = draws.map((draw, index) => ({ type: "card", id: "arrival-" + index, action: "draw", card: draw,
      presentation: false, privateToPlayerId: "player-1", drawPlayerId: "player-1", privateHandTransfer: {
        semantics: "PRIVATE_PROVEN", transferId: "arrival-" + index, cardId: draw.id, recipientId: "player-1",
        sourceZone: "deck", destinationZone: "hand", rootEventId: "cost", interactionId: "interaction", frameId: "frame",
        committedAt: wireNow, revealUntil: wireNow + PRIVATE_HAND_REVEAL_DURATION_MS } }));
    const done = { ...raw, actionRevision: "revision-2", players: [{ ...raw.players[0], equipmentCards: [] }, raw.players[1]],
      myHand: [card("kept"), ...draws], timeline: [cost, notice, ...arrivals],
      presentationSnapshot: { publicEventFacts: [fact] },
      currentAction: { version: 3, kind: "turn", actorId: "player-1", legalActions: ["end_turn"] } };
    const before = normalizeRoomData(raw), after = normalizeRoomData(done);
    const intent = localZhihengPostIntent(before, "trigger", extra);
    assert.equal(isLocalZhihengRead(before), true);
    assert.ok(intent);
    assert.equal(localZhihengPostIntent(before, "trigger", { ...extra, cardIds: [handCost.id, "kept"] }), null);
    assert.equal(isLocalZhihengSuccessor(before, after, intent), true);
    assert.equal(isLocalZhihengSuccessor(before, { ...after, meId: "player-2" }, intent), false);
    assert.equal(isLocalZhihengSuccessor(before, { ...after, timelineHistory: [cost, notice, arrivals[0]] }, intent), false);
    assert.equal(isLocalZhihengSuccessor(before, { ...after, timelineHistory: [cost, notice, arrivals[0],
      { ...arrivals[1], privateHandTransfer: { ...arrivals[1].privateHandTransfer, frameId: "other" } }] }, intent), false);
    let scope = null;
    const h = v1Harness({ readCapability: candidate => candidate === undefined && !h.store.getSnapshot()
      && h.gateway.view.viewerId === "player-1" ? "v1" : localRoomReadCapability(candidate ?? h.store.getSnapshot()),
      isLocalComposureClockReady: view => Boolean(view.instance),
      isLocalZhihengPostIntent: (current, action, payload) => Boolean(localZhihengPostIntent(current, action, payload)),
      canRefreshLocalZhihengFromPost: (current, view, action, payload) => {
        const selected = localZhihengPostIntent(current, action, payload);
        if (!selected) return false;
        scope = { room: current, view, intent: selected };
        return true;
      },
      validateLocalZhihengResult: (candidate, view) => scope ? Boolean(view.epoch === scope.view.epoch
        && view.instance === scope.view.instance && view.viewerId === scope.view.viewerId
        && isLocalZhihengSuccessor(scope.room, candidate, scope.intent)) : null,
    });
    const host = { ...raw, meId: "player-2", myHand: [], isMyTurn: false, isMyAction: false,
      currentAction: { version: 3, kind: "none", actorId: null, legalActions: [] } };
    h.queue(json(raw), json(host));
    assert.equal((await h.gateway.restoreSavedSession()).meId, "player-2");
    h.queue(v1Response({ value: raw }));
    const selected = await h.gateway.refresh({ viewerId: "player-1", forceFresh: true });
    const original = h.store.getSnapshot(), instance = h.gateway.view.instance;
    assert.ok(instance);
    h.queue(json({ room: host }), v1Response({ value: done }));
    assert.equal(await h.gateway.command({ action: "trigger", name: "Sun", code: "ABCDE", room: selected, extra }), true);
    assert.equal(h.store.getSnapshot().actionRevision, "revision-2");
    assert.notEqual(h.store.getSnapshot(), original, "only the authorized fresh GET publishes");
    assert.equal(h.gateway.view.instance, instance);
    assert.ok(h.store.getClockSnapshot());
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
});
