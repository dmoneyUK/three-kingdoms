import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import Home from "../app/page.tsx";
import { RoomCommandGateway } from "../app/room-session/room-command-gateway.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { useRoomDeadlineWatchers } from "../app/room-session/use-room-entry-session.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const pageSource = read("../app/page.tsx");
const gameRoomSource = read("../app/components/game/game-room.tsx");
const hookSource = read("../app/room-session/use-room-entry-session.ts");
const landingSource = read("../app/components/room-entry/landing-view.tsx");

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function installBrowserEnvironment(storage) {
  const documentListeners = new Map();
  const windowListeners = new Map();
  const addListener = (listeners, type, listener) => {
    const current = listeners.get(type) ?? new Set();
    current.add(listener);
    listeners.set(type, current);
  };
  const removeListener = (listeners, type, listener) => {
    const current = listeners.get(type);
    current?.delete(listener);
    if (current?.size === 0) listeners.delete(type);
  };
  const document = {
    visibilityState: "visible",
    addEventListener(type, listener) { addListener(documentListeners, type, listener); },
    removeEventListener(type, listener) { removeListener(documentListeners, type, listener); },
  };
  const window = {
    localStorage: storage,
    sessionStorage: memoryStorage(),
    addEventListener(type, listener) { addListener(windowListeners, type, listener); },
    removeEventListener(type, listener) { removeListener(windowListeners, type, listener); },
  };
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    fetch: globalThis.fetch,
    act: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  globalThis.document = document;
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return {
    document,
    window,
    dispatchVisibility() { for (const listener of documentListeners.get("visibilitychange") ?? []) listener(); },
    restore() {
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      if (previous.window === undefined) delete globalThis.window;
      else globalThis.window = previous.window;
      if (previous.fetch === undefined) delete globalThis.fetch;
      else globalThis.fetch = previous.fetch;
      if (previous.act === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
      else globalThis.IS_REACT_ACT_ENVIRONMENT = previous.act;
    },
  };
}

function lobbyRoom(code, name = "Player") {
  return {
    code,
    status: "lobby",
    meId: "player-1",
    isHost: true,
    maxPlayers: 4,
    players: [{ id: "player-1", name, seat: 0, isHost: true, generalReady: false }],
    timeline: [],
  };
}

async function flushAsyncWork() {
  for (let index = 0; index < 6; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

function instrumentOwners() {
  const originals = {
    setCallbacks: RoomCommandGateway.prototype.setCallbacks,
    restoreSavedSession: RoomCommandGateway.prototype.restoreSavedSession,
    dispose: RoomCommandGateway.prototype.dispose,
    setSession: RoomSessionStore.prototype.setSession,
    publish: RoomSessionStore.prototype.publish,
  };
  const gateways = new Set();
  const restoredGateways = [];
  const disposedGateways = [];
  const stores = new Set();
  RoomCommandGateway.prototype.setCallbacks = function (callbacks) {
    gateways.add(this);
    return originals.setCallbacks.call(this, callbacks);
  };
  RoomCommandGateway.prototype.restoreSavedSession = function (...args) {
    restoredGateways.push(this);
    return originals.restoreSavedSession.apply(this, args);
  };
  RoomCommandGateway.prototype.dispose = function (...args) {
    disposedGateways.push(this);
    return originals.dispose.apply(this, args);
  };
  RoomSessionStore.prototype.setSession = function (...args) {
    stores.add(this);
    return originals.setSession.apply(this, args);
  };
  RoomSessionStore.prototype.publish = function (...args) {
    stores.add(this);
    return originals.publish.apply(this, args);
  };
  return {
    gateways,
    restoredGateways,
    disposedGateways,
    stores,
    restore() {
      Object.assign(RoomCommandGateway.prototype, {
        setCallbacks: originals.setCallbacks,
        restoreSavedSession: originals.restoreSavedSession,
        dispose: originals.dispose,
      });
      Object.assign(RoomSessionStore.prototype, {
        setSession: originals.setSession,
        publish: originals.publish,
      });
    },
  };
}

test("G2 Home composes one session owner and preserves the existing route boundary", () => {
  const homeStart = pageSource.indexOf("export default function Home()");
  assert.ok(homeStart >= 0, "the Home declaration remains present in page.tsx");
  const home = pageSource.slice(homeStart);
  const sessionContract = hookSource.slice(hookSource.indexOf("type RoomEntrySession"), hookSource.indexOf("export function useRoomEntrySession"));
  assert.match(home, /^export default function Home\(\) \{\n {2}const \{/,
    "the new hook occupies Home's original first-hook slot");
  assert.match(pageSource, /import \{ useRoomEntrySession \} from "\.\/room-session\/use-room-entry-session"/);
  assert.match(home, /const\s*\{[\s\S]*?\}\s*=\s*useRoomEntrySession\(\);/);
  assert.match(home, /const presentationTurnKey = \[room\.code, room\.meId, room\.publicPresentationTurn\?\.epoch \?\? 0, room\.publicPresentationTurn\?\.retireAll \? "finished" : "active"\]\.join\(":"\)/);
  assert.match(home, /const gameRoomKey = sessionView\.instance === null \? presentationTurnKey\s*: JSON\.stringify\(\[sessionView\.instance, sessionView\.epoch, presentationTurnKey\]\)/);
  assert.match(home, /<GameRoomErrorBoundary key=\{gameRoomKey\} room=\{room\}/);
  assert.match(home, /<GameRoom room=\{room\} roomSessionStore=\{roomSessionStore\} sessionEpoch=\{sessionView\.epoch\} sessionInstance=\{sessionView\.instance\}/);
  assert.match(home, /onAction=\{send\}/);
  assert.match(home, /onRefreshRoom=\{\(\) => fetchRoom\(\{/);
  assert.match(gameRoomSource, /AutomaticNormalDrawController/);
  assert.doesNotMatch(hookSource, /AutomaticNormalDrawController/);
  assert.equal((hookSource.match(/new RoomCommandGateway<Room>\(/g) ?? []).length, 1);
  assert.equal((hookSource.match(/new RoomSessionStore<Room>\(reducePublicGameHistory\)/g) ?? []).length, 1);
  assert.match(hookSource, /onClock: roomSessionStore\.setClock/);
  assert.match(hookSource, /gateway\.setReadVisibility\(visible\)/);
  assert.doesNotMatch(sessionContract, /RoomCommandGateway|gateway|token|sessionToken/,
    "the explicit view/session result does not expose the transport owner or credential");
  assert.doesNotMatch(hookSource, /from ["'][^"']*(?:page(?:\.tsx)?|components\/game\/game-room)["']/,
    "the session hook has no page or GameRoom dependency");
  assert.doesNotMatch(landingSource, /RoomCommandGateway|RoomSessionStore|sessionToken|\btoken\b|from ["'][^"']*page(?:\.tsx)?["']/,
    "the landing leaf has no transport, credential, or page dependency");
  assert.match(hookSource, /roomPoll:\s*8000/);
  assert.match(hookSource, /activeGamePoll:\s*2000/);
  assert.match(hookSource, /activePoll:\s*1000/);
  assert.match(hookSource, /hiddenPoll:\s*60000/);
  assert.match(hookSource, /presenceHeartbeat:\s*60000/);
  assert.match(hookSource, /inactivityCheck:\s*60000/);
  assert.match(hookSource, /durationMs = PUBLIC_NEGATION_COUNTER_READ_MS/);
  assert.doesNotMatch(pageSource, /const UI_TIMING\s*=/,
    "the route no longer owns GameRoom timing constants");
  assert.doesNotMatch(gameRoomSource.slice(gameRoomSource.indexOf("const UI_TIMING ="), gameRoomSource.indexOf("const NO_SKILL_EFFECT_SETTLEMENTS")),
    /\b(?:roomPoll|activeGamePoll|activePoll|hiddenPoll|presenceHeartbeat|inactivityCheck)\s*:/,
    "only Home network cadence leaves the shared GameRoom timing object");
  assert.match(landingSource, /name\.trim\(\)\.length < 2/);
  assert.match(landingSource, /slice\(0, 20\)/);
  assert.match(landingSource, /toUpperCase\(\)\.replace\(\/\[\^A-Z0-9\]\/g, ""\)\.slice\(0, 5\)/);
  assert.match(landingSource, /event\.preventDefault\(\);\s*onJoin\(\)/);
});

test("mounted Home submits create, retains one Gateway/store across rerender, handles visibility, and disposes", async () => {
  const storage = memoryStorage();
  const browser = installBrowserEnvironment(storage);
  const owners = instrumentOwners();
  const requests = [];
  const timeoutDelays = [];
  const originalSetTimeout = globalThis.setTimeout;
  const originalSetInterval = globalThis.setInterval;
  globalThis.setTimeout = (callback, delay, ...args) => {
    timeoutDelays.push(Number(delay));
    return originalSetTimeout(callback, delay, ...args);
  };
  globalThis.setInterval = (callback, delay, ...args) => originalSetInterval(callback, delay, ...args);
  globalThis.fetch = async (input, init = {}) => {
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    assert.equal(headers.has("X-WTK-Read-Mode"), false);
    assert.equal(headers.has("If-None-Match"), false);
    const request = { url: String(input), method, body: init.body ? JSON.parse(String(init.body)) : null };
    requests.push(request);
    if (method === "POST") return Response.json({ token: "session-token-secret", room: lobbyRoom("ROOM1", "Alice") });
    return Response.json(lobbyRoom("ROOM1", "Alice"));
  };
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Home));
      await flushAsyncWork();
    });
    let nameInput = renderer.root.findAllByType("input")[0];
    await act(async () => { nameInput.props.onChange({ target: { value: "Alice" } }); });
    let hostButton = renderer.root.findAllByType("button").find((button) => button.props.className === "gold-button");
    assert.equal(hostButton.props.disabled, false);
    await act(async () => { await hostButton.props.onClick(); await flushAsyncWork(); });
    assert.deepEqual(requests.filter((request) => request.method === "POST" && request.body?.action === "create").map(({ body }) => ({ action: body.action, name: body.name, code: body.code })), [
      { action: "create", name: "Alice", code: "" },
    ]);
    assert.match(JSON.stringify(renderer.toJSON()), /ROOM1/);
    assert.doesNotMatch(JSON.stringify(renderer.toJSON()), /session-token-secret|privateRole|myHand/);

    await act(async () => { renderer.update(React.createElement(Home)); await flushAsyncWork(); });
    assert.equal(owners.gateways.size, 1, "the mounted Home retains one Gateway on rerender");
    assert.equal(owners.stores.size, 1, "the mounted Home retains one RoomSessionStore");
    assert.equal(owners.restoredGateways.length, 1);
    assert.equal(owners.restoredGateways[0], [...owners.gateways][0]);
    assert.ok(timeoutDelays.includes(8000), "visible lobby polling retains its 8-second cadence");

    const getsBeforeVisibilityResume = requests.filter((request) => request.method === "GET").length;
    await act(async () => {
      browser.document.visibilityState = "hidden";
      browser.dispatchVisibility();
      await flushAsyncWork();
    });
    assert.ok(timeoutDelays.includes(60000), "hidden polling retains its 60-second cadence");
    await act(async () => {
      browser.document.visibilityState = "visible";
      browser.dispatchVisibility();
      await flushAsyncWork();
    });
    assert.ok(requests.filter((request) => request.method === "GET").length > getsBeforeVisibilityResume,
      "visibility resume performs a fresh Room read");

    await act(async () => { renderer.unmount(); await flushAsyncWork(); });
    assert.deepEqual(owners.disposedGateways, [...owners.gateways], "unmount disposes the sole Gateway");
  } finally {
    if (renderer) {
      try { await act(async () => renderer.unmount()); } catch { /* preserve the original assertion failure */ }
    }
    globalThis.setTimeout = originalSetTimeout;
    globalThis.setInterval = originalSetInterval;
    owners.restore();
    browser.restore();
  }
});

test("mounted Home restores a saved session through its existing Gateway", async () => {
  const storage = memoryStorage({
    "three-realms-session": JSON.stringify({ code: "ABCDE", token: "saved-session-secret", name: "Saved Name" }),
  });
  const browser = installBrowserEnvironment(storage);
  const owners = instrumentOwners();
  const requests = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    requests.push({ url: String(input), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : null });
    return Response.json(lobbyRoom("ABCDE", "Saved Name"));
  };
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Home));
      await flushAsyncWork();
    });
    assert.equal(requests.filter((request) => request.method === "GET").length, 1,
      "the saved session is restored through the Gateway on mount");
    assert.match(JSON.stringify(renderer.toJSON()), /ABCDE/);
    assert.doesNotMatch(JSON.stringify(renderer.toJSON()), /saved-session-secret|privateRole|myHand/);
    assert.equal(owners.gateways.size, 1);

    await act(async () => { renderer.unmount(); await flushAsyncWork(); });
  } finally {
    if (renderer) {
      try { await act(async () => renderer.unmount()); } catch { /* preserve the original assertion failure */ }
    }
    globalThis.fetch = previousFetch;
    owners.restore();
    browser.restore();
  }
});

test("mounted LandingView uppercases, filters, truncates and submits a valid join code", async () => {
  const storage = memoryStorage();
  const browser = installBrowserEnvironment(storage);
  const requests = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const method = init.method ?? "GET";
    requests.push({ method, body: init.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ token: "join-session-secret", room: lobbyRoom("AB123", "Alice") });
  };
  let renderer;
  try {
    await act(async () => { renderer = TestRenderer.create(React.createElement(Home)); await flushAsyncWork(); });
    const inputs = renderer.root.findAllByType("input");
    await act(async () => {
      inputs[0].props.onChange({ target: { value: "Alice" } });
      inputs[1].props.onChange({ target: { value: "ab-1 2!3456" } });
    });
    const updatedInputs = renderer.root.findAllByType("input");
    assert.equal(updatedInputs[1].props.value, "AB123");
    assert.equal(updatedInputs[1].props.maxLength, 5);
    const joinButton = renderer.root.findAllByType("button").find((button) => button.props.children === "Join Game");
    assert.equal(joinButton.props.disabled, false);
    let defaultPrevented = false;
    const form = renderer.root.findByType("form");
    await act(async () => {
      await form.props.onSubmit({ preventDefault() { defaultPrevented = true; } });
      await flushAsyncWork();
    });
    assert.equal(defaultPrevented, true);
    assert.deepEqual(requests.filter((request) => request.method === "POST" && request.body?.action === "join").map(({ body }) => ({ action: body.action, name: body.name, code: body.code })), [
      { action: "join", name: "Alice", code: "AB123" },
    ]);
    assert.doesNotMatch(JSON.stringify(renderer.toJSON()), /join-session-secret|saved-session-secret/);
  } finally {
    if (renderer) {
      try { await act(async () => renderer.unmount()); } catch { /* preserve the original assertion failure */ }
    }
    globalThis.fetch = previousFetch;
    browser.restore();
  }
});

test("WP5-B3 leaves only the proven protected DrawTwo Negation deadline to the server", () => {
  const environment = installBrowserEnvironment(memoryStorage());
  environment.document.body = { dataset: { wtkLocalRoomRead: "v1" } };
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  let nextTimer = 0;
  globalThis.setTimeout = (callback) => {
    const id = ++nextTimer;
    timers.set(id, callback);
    return id;
  };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  const deadline = Date.now() - 1;
  const room = {
    code: "ROOM", meId: "viewer", status: "playing", phase: "response",
    currentAction: { kind: "response", actorId: "viewer", negationWindowId: "window", deadline },
    pendingNegation: { deadline },
    presentationSnapshot: {
      identity: { interactionId: "interaction", checkpointId: "checkpoint", presentationRevision: "revision" },
      interaction: { semantics: "PROVEN", stage: "NEGATION", interactionId: "interaction",
        checkpointId: "checkpoint", presentationRevision: "revision", rootFrameId: "frame", activeFrameId: "frame",
        sourceId: "source", activeSourceId: "source", targetIds: ["source"], activeTargetIds: ["source"] },
      reactionChain: { semantics: "PROVEN", interactionId: "interaction", frameId: "frame",
        rootCard: { cardKind: "DrawTwo", sourceId: "source", targetId: "source", interactionId: "interaction", frameId: "frame" } },
    },
  };
  let advances = 0;
  let renderer;
  const advanceTimers = async () => { advances += 1; return true; };
  const mount = (current, instance, protectedClock = true) => {
    const actionClock = protectedClock ? {
      getRoom: () => current,
      read: () => ({ lower: deadline + 1, generation: 0 }),
      subscribe: () => () => {},
      recover: () => {},
    } : undefined;
    function Probe() {
      useRoomDeadlineWatchers({ room: current, sessionView: {
        active: true, roomCode: "ROOM", viewerId: "viewer", epoch: 1, instance,
      }, pageVisible: true, actionClock, fetchRoom: async () => current, advanceTimers });
      return null;
    }
    act(() => { renderer = TestRenderer.create(React.createElement(Probe)); });
  };
  const unmount = () => { act(() => renderer.unmount()); renderer = null; };
  try {
    mount(room, "instance");
    assert.equal(timers.size, 0, "the proven protected window has no client expiry timer");
    assert.equal(advances, 0);
    unmount();

    const unproven = { ...room, presentationSnapshot: { ...room.presentationSnapshot,
      interaction: { ...room.presentationSnapshot.interaction, semantics: "UNKNOWN" } } };
    mount(unproven, "instance");
    assert.equal(timers.size, 1, "an unproven window retains its existing expiry timer");
    const [id, callback] = [...timers][0];
    timers.delete(id);
    act(callback);
    assert.equal(advances, 1);
    unmount();

    mount(room, null, false);
    assert.equal(timers.size, 1, "legacy sessions retain their existing expiry timer");
    const [legacyId, legacyCallback] = [...timers][0];
    timers.delete(legacyId);
    act(legacyCallback);
    assert.equal(advances, 2);
    unmount();
  } finally {
    if (renderer) unmount();
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
    environment.restore();
  }
});
