import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { GameRoom } from "../app/page.tsx";
import { PublicCardDisplay } from "../app/public-card-display.tsx";
import { useGroupSettlementEffects, useGroupSettlementState } from "../app/presentation/lifecycle/use-group-settlement.ts";
import { useHarvestSettlementEffects, useHarvestSettlementState } from "../app/presentation/lifecycle/use-harvest-settlement.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { buildPresentationClientView } from "../game/presentation-client.ts";
import { normalizeRoomData } from "../game/room-safety.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installFakeWindow({ reducedMotion = false } = {}) {
  const previousWindow = globalThis.window;
  let nextId = 1;
  let now = 0;
  const timers = new Map();
  const window = {
    matchMedia: () => ({ matches: reducedMotion }),
    setTimeout(callback, delay = 0, ...args) {
      const id = nextId++;
      timers.set(id, { id, at: now + Math.max(0, Number(delay) || 0), callback, args, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const timer = timers.get(id);
      if (timer) timer.cleared = true;
    },
  };
  globalThis.window = window;
  return {
    timers,
    pending() { return [...timers.values()].filter((timer) => !timer.cleared); },
    advance(ms) {
      const target = now + ms;
      let count = 0;
      while (count++ < 100) {
        const timer = [...timers.values()].filter((candidate) => !candidate.cleared && candidate.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!timer) break;
        timer.cleared = true;
        now = timer.at;
        act(() => timer.callback(...timer.args));
      }
      assert.ok(count < 100, "fake settlement clock did not converge");
      now = target;
    },
    runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, `timer ${id} exists`);
      act(() => timer.callback(...timer.args));
    },
    restore() { globalThis.window = previousWindow; },
  };
}

function renderLifecycle(family, { reducedMotion = false, strictMode = false } = {}) {
  const clock = installFakeWindow({ reducedMotion });
  let input = { eventId: null, ready: false };
  let current = null;
  function GroupProbe() {
    const [state, setState] = useGroupSettlementState();
    const setStateRef = React.useRef(setState);
    current = { state, setStateRef };
    useGroupSettlementEffects({
      activeGroupSettlement: state,
      activeGroupSettlementEventId: input.eventId,
      activeGroupSettlementExiting: state?.exiting === true,
      publicCardDisplayReady: input.ready,
      setActiveGroupSettlementRef: setStateRef,
    });
    return React.createElement("output", { "data-event-id": state?.eventId ?? "", "data-exiting": state?.exiting ? "true" : "false" });
  }
  function HarvestProbe() {
    const [state, setState] = useHarvestSettlementState();
    const setStateRef = React.useRef(setState);
    current = { state, setStateRef };
    useHarvestSettlementEffects({
      activeBumperHarvestSettlement: state,
      activeBumperHarvestSettlementEventId: input.eventId,
      activeBumperHarvestSettlementExiting: state?.exiting === true,
      publicCardDisplayReady: input.ready,
      setActiveBumperHarvestSettlementRef: setStateRef,
    });
    return React.createElement("output", { "data-event-id": state?.eventId ?? "", "data-exiting": state?.exiting ? "true" : "false" });
  }
  const Probe = family === "group" ? GroupProbe : HarvestProbe;
  let root;
  const tree = () => strictMode
    ? React.createElement(React.StrictMode, null, React.createElement(Probe))
    : React.createElement(Probe);
  act(() => { root = TestRenderer.create(tree(), strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    clock,
    get state() { return current?.state ?? null; },
    setState(next) { act(() => current.setStateRef.current(next)); },
    update(next) {
      input = { ...input, ...next };
      act(() => root.update(tree()));
    },
    close() { act(() => root.unmount()); },
  };
}

function installGameRoomEnvironment() {
  const previous = {
    window: globalThis.window, document: globalThis.document, getComputedStyle: globalThis.getComputedStyle,
    ResizeObserver: globalThis.ResizeObserver, localStorage: globalThis.localStorage,
  };
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, setInterval, clearInterval,
    requestAnimationFrame: (callback) => setTimeout(() => callback(Date.now()), 0),
    cancelAnimationFrame: clearTimeout, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    confirm: () => false,
  };
  globalThis.document = { visibilityState: "visible", addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", display: "block", visibility: "visible", opacity: "1" });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return () => {
    globalThis.window = previous.window;
    globalThis.document = previous.document;
    globalThis.getComputedStyle = previous.getComputedStyle;
    globalThis.ResizeObserver = previous.ResizeObserver;
    globalThis.localStorage = previous.localStorage;
  };
}

function roomWithTimeline(code, timeline) {
  return normalizeRoomData({
    code, status: "playing", maxPlayers: 4, isHost: true, isTestController: true, meId: "source", myRole: "Lord", myHeroOptions: [],
    players: [
      { id: "source", name: "SOURCE", seat: 0, hero: "gan-ning", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
      { id: "target", name: "TARGET", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
      { id: "target-two", name: "TARGET TWO", seat: 2, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
    ],
    myHand: [], turnSeat: 0, deckCount: 30, discardTop: null, log: [], timeline,
    isMyTurn: true, actionPlayerId: "source", actionReason: "Play a card", isMyAction: true,
    actionRevision: "ux3-lifecycle-revision", phase: "play",
    currentAction: { version: 3, kind: "turn", actorId: "source", deadline: 0, reason: "Play a card", legalActions: ["play_card", "end_turn"] },
  });
}

function groupProof() {
  return {
    semantics: "PROVEN", eventId: "group-final", rootEventId: "group-root", rootResolutionId: "group-resolution",
    interactionId: "group-interaction", groupFrameId: "group-frame", sourceId: "source", cardKind: "RainingArrows",
    participants: [{ playerId: "target", order: 1, status: "RESOLVED", outcome: "DAMAGED" }],
  };
}

function groupTimeline(proof = groupProof()) {
  const { eventId, ...eventProof } = proof;
  return [
    { type: "card", id: "group-root", player: "SOURCE", target: "Everyone", action: "play", resolutionId: "group-resolution", card: { id: "physical-raining-card", kind: "RainingArrows", suit: "♠", rank: "7" } },
    { type: "message", id: eventId ?? "group-final", message: "Raining Arrows finishes resolving.", importance: "essential", finalResult: true, resolutionId: "group-resolution", publicGroupSettlement: eventProof },
  ];
}

function harvestProof(eventId = "harvest-final", rootEventId = "harvest-root") {
  return {
    semantics: "PROVEN", eventId, rootEventId, rootResolutionId: `${eventId}-resolution`, interactionId: `${eventId}-interaction`,
    rootFrameId: `${eventId}-frame`, sourceId: "source",
    participants: [{ playerId: "target", order: 1, status: "RESOLVED", outcome: "CHOSE_CARD" }],
  };
}

function harvestTimeline(proof) {
  const { eventId, ...eventProof } = proof;
  return [
    { type: "card", id: proof.rootEventId, player: "SOURCE", target: "Everyone", action: "play", resolutionId: proof.rootResolutionId, card: { id: `${proof.rootEventId}-physical-card`, kind: "BumperHarvest", suit: "♦", rank: "8" }, bumperHarvestRoot: { semantics: "PROVEN", sourceId: "source", cardId: `${proof.rootEventId}-physical-card`, interactionId: proof.interactionId, rootFrameId: proof.rootFrameId } },
    { type: "message", id: eventId, message: "Bumper Harvest finishes resolving.", importance: "essential", finalResult: true, resolutionId: proof.rootResolutionId, publicBumperHarvestSettlement: eventProof },
  ];
}

function clientView(room, { groupSettlements = [], bumperHarvestSettlements = [] } = {}) {
  return { ...buildPresentationClientView(room.presentationSnapshot ?? null, room.meId), groupSettlements, bumperHarvestSettlements };
}

function gameRoomElement(room, presentationView, roomSessionStore) {
  roomSessionStore.setSession({ roomCode: room.code, viewerId: room.meId, epoch: 1, active: true });
  roomSessionStore.publish(room);
  return React.createElement(GameRoom, {
    room, roomSessionStore, sessionEpoch: 1, presentationView, busy: false, error: "", onAction: async () => true,
    onRefreshRoom: async () => room, onLeave() {}, onPublicCounterReadVisible() {},
  });
}

function currentPublicCardAction(renderer) {
  return renderer.root.findAllByType(PublicCardDisplay)[0]?.props.action ?? null;
}

test("Group and Harvest settlement timers preserve their separate normal and reduced-motion read windows", () => {
  const group = renderLifecycle("group");
  const groupClock = group.clock;
  try {
    group.setState({ eventId: "group-event", exiting: false });
    group.update({ eventId: "group-event", ready: false });
    assert.equal(groupClock.pending().length, 0, "Group read does not start before public display readiness");
    group.update({ ready: true });
    assert.equal(groupClock.pending()[0].at, 2_250, "Group keeps the 2.4s read with the 150ms fade reserved");
    groupClock.advance(2_250);
    assert.deepEqual(group.state, { eventId: "group-event", exiting: true });
    assert.equal(groupClock.pending()[0].at, 2_400, "Group uses its separate 150ms fade timer");
    groupClock.advance(150);
    assert.equal(group.state, null);
  } finally {
    group.close();
    groupClock.restore();
  }

  const reducedGroup = renderLifecycle("group", { reducedMotion: true });
  const reducedGroupClock = reducedGroup.clock;
  try {
    reducedGroup.setState({ eventId: "group-reduced", exiting: false });
    reducedGroup.update({ eventId: "group-reduced", ready: true });
    assert.equal(reducedGroupClock.pending()[0].at, 2_400, "reduced-motion Group still receives the full Group read");
    reducedGroupClock.advance(2_400);
    assert.equal(reducedGroup.state, null, "reduced-motion Group skips the fade phase");
  } finally {
    reducedGroup.close();
    reducedGroupClock.restore();
  }

  const harvest = renderLifecycle("harvest");
  const harvestClock = harvest.clock;
  try {
    harvest.setState({ eventId: "harvest-event", exiting: false });
    harvest.update({ eventId: "harvest-event", ready: true });
    assert.equal(harvestClock.pending()[0].at, 450, "Harvest keeps its 600ms read minus the 150ms fade");
    harvestClock.advance(450);
    assert.deepEqual(harvest.state, { eventId: "harvest-event", exiting: true });
    harvestClock.advance(150);
    assert.equal(harvest.state, null);
  } finally {
    harvest.close();
    harvestClock.restore();
  }

  const reducedHarvest = renderLifecycle("harvest", { reducedMotion: true });
  const reducedHarvestClock = reducedHarvest.clock;
  try {
    reducedHarvest.setState({ eventId: "harvest-reduced", exiting: false });
    reducedHarvest.update({ eventId: "harvest-reduced", ready: true });
    assert.equal(reducedHarvestClock.pending()[0].at, 120, "reduced-motion Harvest keeps its shorter 120ms path");
    reducedHarvestClock.advance(120);
    assert.equal(reducedHarvest.state, null, "reduced-motion Harvest skips the fade phase");
  } finally {
    reducedHarvest.close();
    reducedHarvestClock.restore();
  }
});

test("same-event updates retain one read timer; event replacement and unmount clean up the prior timer", () => {
  const lifecycle = renderLifecycle("group");
  const clock = lifecycle.clock;
  try {
    lifecycle.setState({ eventId: "first-event", exiting: false });
    lifecycle.update({ eventId: "first-event", ready: true });
    const firstTimer = clock.pending()[0];
    lifecycle.update({ ready: true });
    assert.equal(clock.pending().length, 1, "same event identity does not restart or duplicate its timer");
    lifecycle.update({ ready: false });
    assert.equal(firstTimer.cleared, true, "readiness loss cancels the in-flight read timer");
    assert.equal(clock.pending().length, 0, "readiness loss leaves no active Group timer");
    lifecycle.update({ ready: true });
    const resumedTimer = clock.pending()[0];
    assert.notEqual(resumedTimer.id, firstTimer.id, "readiness recovery starts one new read window");

    lifecycle.setState({ eventId: "replacement-event", exiting: false });
    lifecycle.update({ eventId: "replacement-event", ready: true });
    const replacementTimer = clock.pending()[0];
    assert.notEqual(replacementTimer.id, firstTimer.id);
    assert.equal(firstTimer.cleared, true, "replacement cleans up the previous event timer");
    clock.runEvenIfCleared(firstTimer.id);
    assert.deepEqual(lifecycle.state, { eventId: "replacement-event", exiting: false }, "a stale callback cannot clear the replacement event");
    lifecycle.close();
    assert.equal(clock.pending().length, 0, "unmount cancels the active event timer");
  } finally {
    lifecycle.close();
    clock.restore();
  }
});

test("StrictMode settlement setup remains single-owner and cancels timers on cleanup", () => {
  const lifecycle = renderLifecycle("harvest", { strictMode: true });
  const clock = lifecycle.clock;
  try {
    lifecycle.setState({ eventId: "strict-harvest", exiting: false });
    lifecycle.update({ eventId: "strict-harvest", ready: true });
    assert.equal(clock.pending().length, 1, "StrictMode leaves one active Harvest read timer");
    lifecycle.close();
    assert.equal(clock.pending().length, 0, "StrictMode unmount cleans the outstanding timer");
  } finally {
    lifecycle.close();
    clock.restore();
  }
});

test("mounted GameRoom admits delayed Group proof once, rejects duplicate proof, and does not replay an already-seen public event", async () => {
  const restore = installGameRoomEnvironment();
  let renderer;
  let duplicate;
  let alreadySeen;
  const store = new RoomSessionStore();
  try {
    const empty = roomWithTimeline("UX3-GROUP-INGRESS", []);
    const emptyView = clientView(empty);
    await act(async () => {
      renderer = TestRenderer.create(gameRoomElement(empty, emptyView, store));
      await Promise.resolve();
    });

    const committed = roomWithTimeline(empty.code, groupTimeline());
    await act(async () => {
      renderer.update(gameRoomElement(committed, clientView(committed), store));
      await Promise.resolve();
    });
    assert.equal(currentPublicCardAction(renderer)?.settlement, undefined, "fresh committed Group event waits while its projection proof is delayed");

    const proof = groupProof();
    await act(async () => {
      renderer.update(gameRoomElement(committed, clientView(committed, { groupSettlements: [proof] }), store));
      await Promise.resolve();
    });
    assert.deepEqual(currentPublicCardAction(renderer)?.settlement, {
      eventId: proof.eventId, outcome: "GROUP_RESOLVED", exiting: false,
    }, "the real GameRoom ingress hands the delayed exact proof to the existing public display owner");
    await act(async () => renderer.unmount());
    renderer = null;

    await act(async () => {
      duplicate = TestRenderer.create(gameRoomElement(committed, clientView(committed, { groupSettlements: [proof, proof] }), store));
      await Promise.resolve();
    });
    assert.equal(currentPublicCardAction(duplicate)?.settlement, undefined, "two matching proofs fail closed instead of activating a public settlement");
    await act(async () => duplicate.unmount());
    duplicate = null;

    await act(async () => {
      alreadySeen = TestRenderer.create(gameRoomElement(committed, clientView(committed, { groupSettlements: [proof] }), store));
      await Promise.resolve();
    });
    assert.equal(currentPublicCardAction(alreadySeen)?.settlement, undefined, "a public result already present at mount is not replayed as a fresh event");
    await act(async () => alreadySeen.unmount());
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    if (duplicate) await act(async () => duplicate.unmount());
    if (alreadySeen) await act(async () => alreadySeen.unmount());
    restore();
  }
});

test("mounted GameRoom keeps Harvest admission tied to the fresh event and its unique same-update proof", async () => {
  const restore = installGameRoomEnvironment();
  let renderer;
  const store = new RoomSessionStore();
  try {
    const firstProof = harvestProof();
    const empty = roomWithTimeline("UX3-HARVEST-INGRESS", []);
    await act(async () => {
      renderer = TestRenderer.create(gameRoomElement(empty, clientView(empty), store));
      await Promise.resolve();
    });

    const firstTimeline = harvestTimeline(firstProof);
    const firstCommitted = roomWithTimeline(empty.code, firstTimeline);
    await act(async () => {
      renderer.update(gameRoomElement(firstCommitted, clientView(firstCommitted), store));
      await Promise.resolve();
    });
    await act(async () => {
      renderer.update(gameRoomElement(firstCommitted, clientView(firstCommitted, { bumperHarvestSettlements: [firstProof] }), store));
      await Promise.resolve();
    });
    assert.equal(currentPublicCardAction(renderer)?.settlement, undefined, "a proof arriving after its Harvest event is not retained in a new queue");

    const secondProof = harvestProof("harvest-final-second", "harvest-root-second");
    const bothCommitted = roomWithTimeline(empty.code, [...firstTimeline, ...harvestTimeline(secondProof)]);
    await act(async () => {
      renderer.update(gameRoomElement(bothCommitted, clientView(bothCommitted, { bumperHarvestSettlements: [firstProof, secondProof] }), store));
      await Promise.resolve();
    });
    assert.deepEqual(currentPublicCardAction(renderer)?.settlement, {
      eventId: secondProof.eventId, outcome: "BUMPER_HARVEST_RESOLVED", exiting: false,
    }, "Harvest activates only for the exact fresh final event with its unique proof present");
    await act(async () => renderer.unmount());
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test("lifecycle extraction keeps shared Group pending-proof admission in the existing GameRoom ingress", () => {
  const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  const groupHookSource = readFileSync(new URL("../app/presentation/lifecycle/use-group-settlement.ts", import.meta.url), "utf8");
  const harvestHookSource = readFileSync(new URL("../app/presentation/lifecycle/use-harvest-settlement.ts", import.meta.url), "utf8");
  assert.match(pageSource, /const pendingGroupSettlementEventIds = useRef\(new Set<string>\(\)\)/);
  assert.match(pageSource, /if \(event\.type === "message" && event\.finalResult === true && event\.publicGroupSettlement\?\.semantics === "PROVEN"\) \{\s*pendingGroupSettlementEventIds\.current\.add\(event\.id\);/);
  assert.match(pageSource, /pendingGroupSettlementEventIds\.current\.delete\(freshGroupSettlements\[0\]\.eventId\)/);
  assert.match(pageSource, /useGroupSettlementEffects\([\s\S]*?\);\s*const activeBumperHarvestSettlementEventId/);
  assert.match(pageSource, /useHarvestSettlementEffects\([\s\S]*?\);\s*const activeAttackDodgeSettlementEventId/);
  assert.match(groupHookSource, /GROUP_SETTLEMENT_READ_MS - \(reducedMotion \? 0 : INTERACTION_SETTLEMENT_FADE_MS\)/);
  assert.match(harvestHookSource, /reducedMotion \? HARVEST_SETTLEMENT_REDUCED_READ_MS : HARVEST_SETTLEMENT_READ_MS - INTERACTION_SETTLEMENT_FADE_MS/);
  assert.match(groupHookSource, /\}, \[activeGroupSettlement\?\.eventId, activeGroupSettlement\?\.exiting, activeGroupSettlementEventId, publicCardDisplayReady\]\);/);
  assert.match(groupHookSource, /\}, \[activeGroupSettlement\?\.eventId, activeGroupSettlementExiting, activeGroupSettlementEventId\]\);/);
  assert.match(harvestHookSource, /\}, \[activeBumperHarvestSettlement\?\.eventId, activeBumperHarvestSettlement\?\.exiting, activeBumperHarvestSettlementEventId, publicCardDisplayReady\]\);/);
  assert.match(harvestHookSource, /\}, \[activeBumperHarvestSettlement\?\.eventId, activeBumperHarvestSettlementExiting, activeBumperHarvestSettlementEventId\]\);/);
});
