import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import Home, { GameRoom, GameRoomErrorBoundary } from "../app/page.tsx";
import {
  admitVisiblePublicEventQueue,
  pendingSelfTargetActionWindow,
  timelineEventsFrom,
  useActivePublicEventTimer,
  usePresentedPublicEventIdsState,
  usePublicEventQueuePromotionEffect,
  usePublicEventQueueState,
  usePublicSelfTargetWindowState,
  useQueuedPublicH4FactsCleanupEffect,
  useQueuedPublicH4FactsState,
  useSelfTargetWindowCloseEffect,
} from "../app/presentation/lifecycle/use-public-event-queue.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";
import { RoomCommandGateway } from "../app/room-session/room-command-gateway.ts";
import { persistRetiredAttackDodgeComposition, readRetiredAttackDodgeComposition } from "../game/attack-dodge-settlement-lifecycle.ts";
import { buildPresentationClientView } from "../game/presentation-client.ts";
import { normalizeRoomData } from "../game/room-safety.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function applyUpdate(current, update) {
  return typeof update === "function" ? update(current) : update;
}

function runAdmission({ activeEvent = null, eventQueue = [], visible = [], immediatelyPresented = new Set(),
  judgements = [], queuedFacts = new Map(), projectedFacts = new Map(), optimisticPlay = false,
  selfTargetRevision = { current: 0 }, selfTargetEvents = [], presentedIds = new Set() }) {
  const state = { activeEvent, eventQueue, queuedFacts, presentedIds, selfTargetEvents, selfTargetClosing: false };
  const set = (key) => (update) => { state[key] = applyUpdate(state[key], update); };
  admitVisiblePublicEventQueue({
    activeEvent: state.activeEvent,
    eventQueue: state.eventQueue,
    visible,
    immediatelyPresented,
    judgements,
    queuedPublicH4Facts: state.queuedFacts,
    projectedPublicH4FactsById: projectedFacts,
    optimisticPlay,
    selfTargetWindowRevision: selfTargetRevision,
    setQueuedPublicH4Facts: set("queuedFacts"),
    setPresentedEventIds: set("presentedIds"),
    setSelfTargetWindowClosing: set("selfTargetClosing"),
    setActiveEvent: set("activeEvent"),
    setEventQueue: set("eventQueue"),
    setSelfTargetWindowEvents: set("selfTargetEvents"),
  });
  return { ...state, selfTargetRevision };
}

function installFakeClock() {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
    ResizeObserver: globalThis.ResizeObserver,
    localStorage: globalThis.localStorage,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
    dateNow: Date.now,
  };
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const setTimeout = (callback, delay = 0, ...args) => {
    const id = nextId++;
    timers.set(id, { id, at: now + Math.max(0, Number(delay) || 0), callback, args, cleared: false });
    return id;
  };
  const clearTimeout = (id) => {
    const timer = timers.get(id);
    if (timer) timer.cleared = true;
  };
  globalThis.setTimeout = setTimeout;
  globalThis.clearTimeout = clearTimeout;
  globalThis.setInterval = () => nextId++;
  globalThis.clearInterval = () => {};
  Date.now = () => now;
  globalThis.window = {
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval,
    requestAnimationFrame: (callback) => setTimeout(() => callback(now), 0),
    cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    confirm: () => false,
    innerWidth: 390, innerHeight: 844,
  };
  globalThis.document = {
    visibilityState: "visible", addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", display: "block", visibility: "visible", opacity: "1" });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return {
    pending() { return [...timers.values()].filter((timer) => !timer.cleared); },
    advance(ms) {
      const target = now + ms;
      let steps = 0;
      while (steps++ < 1000) {
        const timer = [...timers.values()].filter((candidate) => !candidate.cleared && candidate.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!timer) break;
        now = timer.at;
        timer.cleared = true;
        act(() => timer.callback(...timer.args));
      }
      assert.ok(steps < 1000, "fake lifecycle clock did not converge");
      now = target;
    },
    runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, `timer ${id} exists`);
      act(() => timer.callback(...timer.args));
    },
    restore() {
      globalThis.window = previous.window;
      globalThis.document = previous.document;
      globalThis.getComputedStyle = previous.getComputedStyle;
      globalThis.ResizeObserver = previous.ResizeObserver;
      globalThis.localStorage = previous.localStorage;
      globalThis.setTimeout = previous.setTimeout;
      globalThis.clearTimeout = previous.clearTimeout;
      globalThis.setInterval = previous.setInterval;
      globalThis.clearInterval = previous.clearInterval;
      Date.now = previous.dateNow;
    },
  };
}

function queueProbe({ strictMode = false, initialSelfTargetEvents = [] } = {}) {
  const clock = installFakeClock();
  let queueState;
  let timerOverrides = {};
  function Probe() {
    const queue = usePublicEventQueueState();
    const h4 = useQueuedPublicH4FactsState();
    const presented = usePresentedPublicEventIdsState([]);
    const selfTarget = usePublicSelfTargetWindowState(initialSelfTargetEvents, []);
    const timerContext = React.useRef({ context: "same-ref" });
    queueState = { ...queue, ...h4, ...presented, ...selfTarget };
    usePublicEventQueuePromotionEffect({
      optimisticPlay: null,
      activeEvent: queue.activeEvent,
      eventQueue: queue.eventQueue,
      setActiveEvent: queue.setActiveEvent,
      setEventQueue: queue.setEventQueue,
      setSelfTargetWindowEvents: selfTarget.setSelfTargetWindowEvents,
    });
    useActivePublicEventTimer({
      activeEventTimerEventId: queue.activeEvent?.id ?? "",
      activeEventTimerKind: queue.activeEvent?.type ?? "",
      activeEventTimerIdentity: queue.activeEvent?.id ?? "",
      activeEventDisplayDuration: timerOverrides.duration ?? 1000,
      activeEquipmentJourneyClaimId: timerOverrides.equipment ?? "",
      activeJudgementReplacementKey: timerOverrides.replacement ?? "",
      activeJudgementTransitionKey: timerOverrides.judgement ?? "",
      activePublicDiscardTransitionKey: timerOverrides.discard ?? "",
      activePublicHandRevealTransitionKey: timerOverrides.handReveal ?? "",
      presentationTimerDiagnosticContextRef: timerContext,
      setQueuedPublicH4Facts: h4.setQueuedPublicH4Facts,
      setPresentedEventIds: presented.setPresentedEventIds,
      setActiveEvent: queue.setActiveEvent,
    });
    useQueuedPublicH4FactsCleanupEffect({
      activeEvent: queue.activeEvent,
      eventQueue: queue.eventQueue,
      presentedEventIds: presented.presentedEventIds,
      setQueuedPublicH4Facts: h4.setQueuedPublicH4Facts,
    });
    useSelfTargetWindowCloseEffect({
      selfTargetWindowClosing: selfTarget.selfTargetWindowClosing,
      selfTargetWindowRevision: selfTarget.selfTargetWindowRevision,
      closeDelayMs: 700,
      setSelfTargetWindowEvents: selfTarget.setSelfTargetWindowEvents,
      setSelfTargetWindowStartId: selfTarget.setSelfTargetWindowStartId,
      setSelfTargetWindowClosing: selfTarget.setSelfTargetWindowClosing,
    });
    return React.createElement("output", {
      "data-active-event": queue.activeEvent?.id ?? "",
      "data-queue": queue.eventQueue.map((event) => event.id).join(","),
      "data-presented": [...presented.presentedEventIds].join(","),
      "data-h4": [...h4.queuedPublicH4Facts.keys()].join(","),
      "data-self-target-events": selfTarget.selfTargetWindowEvents.map((event) => event.id).join(","),
      "data-self-target-closing": selfTarget.selfTargetWindowClosing ? "true" : "false",
    });
  }
  let renderer;
  const tree = () => strictMode
    ? React.createElement(React.StrictMode, null, React.createElement(Probe))
    : React.createElement(Probe);
  act(() => { renderer = TestRenderer.create(tree(), strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    clock,
    get state() { return queueState; },
    get output() { return renderer.root.findByType("output").props; },
    setActive(event) { act(() => queueState.setActiveEvent(event)); },
    setQueue(events) { act(() => queueState.setEventQueue(events)); },
    setH4Facts(facts) { act(() => queueState.setQueuedPublicH4Facts(facts)); },
    setSelfTargetClosing(value) { act(() => queueState.setSelfTargetWindowClosing(value)); },
    updateTimer(next) {
      timerOverrides = { ...timerOverrides, ...next };
      act(() => renderer.update(tree()));
    },
    close() { act(() => renderer.unmount()); },
  };
}

function cardEvent(id, cardId = `${id}-physical`, resolutionId = id, kind = "Peach") {
  return {
    type: "card", id, player: "SOURCE", actorId: "source", target: "SOURCE", action: "play", resolutionId,
    card: { id: cardId, kind, suit: "♥", rank: "7" },
  };
}

function roomWithTimeline(code, timeline, overrides = {}) {
  const meId = overrides.meId ?? "source";
  const players = [
    { id: "source", name: "SOURCE", seat: 0, hero: "gan-ning", hp: 3, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: null, isHost: true, role: "Lord" },
    { id: "target", name: "TARGET", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
    { id: "target-two", name: "TARGET TWO", seat: 2, hero: "sun-quan", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Spy" },
  ];
  return normalizeRoomData({
    code, status: "playing", maxPlayers: 4, isHost: true, isTestRoom: false, isTestController: false, meId,
    myRole: "Lord", myHeroOptions: [], players, myHand: [], turnSeat: 0, deckCount: 30, discardTop: null,
    log: [], timeline, isMyTurn: true, actionPlayerId: meId, actionReason: "Play a card", isMyAction: true,
    actionRevision: "ux3-queue-revision", phase: "play",
    currentAction: { version: 3, kind: "turn", actorId: meId, deadline: 0, reason: "Play a card", legalActions: ["play_card", "end_turn"], canDeclareAttack: true },
    ...overrides,
  });
}

function gameRoomElement(room, store, onAction = async () => true) {
  store.setSession({ roomCode: room.code, viewerId: room.meId, epoch: 1, active: true });
  store.publish(room);
  return React.createElement(GameRoom, {
    key: `${room.code}:${room.meId}`,
    room,
    roomSessionStore: store,
    presentationView: buildPresentationClientView(room.presentationSnapshot ?? null, room.meId),
    busy: false,
    error: "",
    onAction,
    onRefreshRoom: async () => room,
    onLeave() {},
    onPublicCounterReadVisible() {},
  });
}

function queueDiagnostics(renderer) {
  return renderer.root.findAll((node) => Boolean(node.props?.presentationDiagnostics))[0]?.props.presentationDiagnostics ?? null;
}

test("self-target selectors use only their exact pending fields and timeline inputs", () => {
  const start = cardEvent("attack-root", "attack-card", "attack-resolution", "Attack");
  const hidden = { ...cardEvent("private-followup"), presentation: false };
  const later = cardEvent("attack-response", "dodge-card", "attack-resolution", "Dodge");
  const narrowInput = {
    pendingTargetCard: null, pendingNegation: null, pendingDuel: null,
    pendingAttack: { sourceId: "source", targetId: "target", sequenceStartCardId: "attack-card" },
    pendingGreenDragon: null, pendingRockCleaving: null, pendingFrostSword: null, pendingGroup: null,
    players: [{ id: "source", name: "SOURCE" }], timeline: [start, hidden, later],
  };
  assert.deepEqual(pendingSelfTargetActionWindow(narrowInput).map((event) => event.id), ["attack-root", "attack-response"]);
  assert.deepEqual(timelineEventsFrom([start, hidden, later], "attack-response").map((event) => event.id), ["attack-response"]);
  assert.deepEqual(timelineEventsFrom([start], "missing"), []);
});

test("public queue admission preserves poll-burst H4 order and one linked Judgement owner", () => {
  const resultOne = { id: "result-one", type: "message", resolutionId: "resolution-one", importance: "informational" };
  const ordinaryOne = { id: "ordinary-one", type: "card", resolutionId: "resolution-one" };
  const resultTwo = { id: "result-two", type: "message", resolutionId: "resolution-two", importance: "informational" };
  const ordinaryTwo = { id: "ordinary-two", type: "card", resolutionId: "resolution-two" };
  const factOne = { eventId: resultOne.id };
  const factTwo = { eventId: resultTwo.id };
  const ordered = runAdmission({
    visible: [resultOne, ordinaryOne, resultTwo, ordinaryTwo],
    projectedFacts: new Map([[resultOne.id, factOne], [resultTwo.id, factTwo]]),
  });
  assert.equal(ordered.activeEvent?.id, resultOne.id);
  assert.deepEqual(ordered.eventQueue.map((event) => event.id), [resultTwo.id, ordinaryTwo.id, ordinaryOne.id]);
  assert.deepEqual([...ordered.queuedFacts.keys()], [resultOne.id, resultTwo.id]);

  const activation = { id: "judgement-activation", type: "message", importance: "informational" };
  const original = { id: "judgement-original", type: "card", action: "reveal" };
  const linked = runAdmission({
    visible: [activation, original],
    judgements: [{ activationEventId: activation.id, judgementId: original.id }],
  });
  assert.equal(linked.activeEvent?.id, original.id, "the exact original reveal owns the shared queue slot");
  assert.equal(linked.presentedIds.has(activation.id), true, "the superseded activation is retired once");
  assert.equal(linked.eventQueue.length, 0);
});

test("new resolution retires only a stale informational active event and never releases PACE early", () => {
  const stale = { id: "stale-info", type: "message", resolutionId: "old-resolution", importance: "informational" };
  const incoming = cardEvent("new-card", "new-physical", "new-resolution");
  const informational = runAdmission({ activeEvent: stale, visible: [incoming] });
  assert.equal(informational.activeEvent?.id, incoming.id, "a fresh resolution replaces stale informational copy");
  assert.equal(informational.presentedIds.has(incoming.id), false, "queue admission does not claim the public event has been read or parked");

  const essential = { ...stale, id: "essential-active", importance: "essential" };
  const preserved = runAdmission({ activeEvent: essential, visible: [incoming] });
  assert.equal(preserved.activeEvent?.id, essential.id, "essential active copy is not cleared by the informational-only branch");
  assert.ok(preserved.eventQueue.some((event) => event.id === incoming.id));
});

test("queue timer holds H4 until read expiry, then retires exactly once; renderer exemptions keep the owner active", () => {
  const probe = queueProbe();
  const event = { id: "h4-active", type: "message", importance: "informational" };
  try {
    probe.setH4Facts(new Map([[event.id, { eventId: event.id }]]));
    probe.setActive(event);
    assert.equal(probe.output["data-presented"], "", "the event is not marked read when its timer starts");
    assert.ok(probe.output["data-h4"].includes(event.id), "the committed H4 fact stays available through the active read");
    assert.equal(probe.clock.pending().some((timer) => timer.at === 1000), true);
    probe.clock.advance(999);
    assert.equal(probe.output["data-active-event"], event.id);
    assert.equal(probe.output["data-presented"], "");
    probe.clock.advance(1);
    assert.equal(probe.output["data-active-event"], "");
    assert.equal(probe.output["data-presented"], event.id);
    assert.equal(probe.output["data-h4"], "", "the fact is cleared only after it is retired and no longer pending");

    for (const override of [
      { equipment: "equipment-claim" },
      { replacement: "replacement-key" },
      { judgement: "judgement-transition" },
      { discard: "discard-transition" },
      { handReveal: "hand-reveal-transition" },
    ]) {
      const exemptEvent = { id: `exempt-${Object.keys(override)[0]}`, type: "card" };
      probe.updateTimer(override);
      probe.setActive(exemptEvent);
      assert.equal(probe.clock.pending().length, 0, `${Object.keys(override)[0]} uses its renderer-owned completion`);
      probe.clock.advance(1200);
      assert.equal(probe.output["data-active-event"], exemptEvent.id, "timer exemption leaves the renderer owner active");
      probe.setActive(null);
      probe.updateTimer({ equipment: "", replacement: "", judgement: "", discard: "", handReveal: "" });
    }
  } finally {
    probe.close();
    probe.clock.restore();
  }
});

test("self-target close preserves a new card revision; stale timer callback cannot clear a replacement owner", () => {
  const initial = cardEvent("initial-self-target", "initial-card");
  const probe = queueProbe({ initialSelfTargetEvents: [initial] });
  try {
    probe.setSelfTargetClosing(true);
    const closeTimer = probe.clock.pending().find((timer) => timer.at === 700);
    assert.ok(closeTimer, "self-target close uses the original 700ms deadline");
    const incoming = cardEvent("new-self-target", "new-card");
    const state = runAdmission({
      activeEvent: null,
      visible: [incoming],
      selfTargetRevision: probe.state.selfTargetWindowRevision,
      selfTargetEvents: probe.state.selfTargetWindowEvents,
    });
    assert.equal(state.selfTargetRevision.current, 1, "new visible physical card increments the original revision ref");
    probe.clock.advance(700);
    assert.equal(probe.output["data-self-target-closing"], "false");
    assert.equal(probe.output["data-self-target-events"], initial.id, "the stale close cannot clear the protected window");

    const oldEvent = { id: "old-timed-event", type: "message" };
    const newEvent = { id: "replacement-event", type: "message" };
    probe.updateTimer({ duration: 2000 });
    probe.setActive(oldEvent);
    const oldTimer = probe.clock.pending().find((timer) => timer.at === 2700);
    assert.ok(oldTimer);
    probe.setActive(newEvent);
    probe.clock.runEvenIfCleared(oldTimer.id);
    assert.equal(probe.output["data-active-event"], newEvent.id, "an already-queued old callback cannot clear a different active event");
  } finally {
    probe.close();
    probe.clock.restore();
  }
});

test("StrictMode queue setup and unmount leave only the active timer and cancel it on cleanup", () => {
  const probe = queueProbe({ strictMode: true });
  let closed = false;
  try {
    probe.setActive({ id: "strict-active", type: "message" });
    assert.equal(probe.clock.pending().length, 1, "StrictMode leaves one active public-event read timer");
    probe.close();
    closed = true;
    assert.equal(probe.clock.pending().length, 0, "unmount cancels the exact queue-owned timer");
  } finally {
    if (!closed) probe.close();
    probe.clock.restore();
  }
});

test("mounted GameRoom does not replay mount-time events and promotes a fresh poll burst in order across scope changes", async () => {
  const clock = installFakeClock();
  let renderer;
  const store = new RoomSessionStore();
  try {
    const oldEvent = cardEvent("old-at-mount");
    const joined = roomWithTimeline("QUEUE-ROOM-A", [oldEvent]);
    await act(async () => { renderer = TestRenderer.create(gameRoomElement(joined, store)); await Promise.resolve(); });
    assert.equal(queueDiagnostics(renderer)?.activeType, null, "events present on mount have no new queue animation");

    const first = cardEvent("fresh-one", "fresh-one-card", "resolution-one");
    const second = cardEvent("fresh-two", "fresh-two-card", "resolution-two");
    const polled = roomWithTimeline(joined.code, [oldEvent, first, second]);
    await act(async () => { renderer.update(gameRoomElement(polled, store)); await Promise.resolve(); });
    clock.advance(0);
    assert.deepEqual(queueDiagnostics(renderer), { activeType: "card", queuedCount: 1, unseenCount: 1 },
      "one poll activates only one event and keeps the other ordered behind it");
    clock.advance(5000);
    assert.deepEqual(queueDiagnostics(renderer), { activeType: "card", queuedCount: 0, unseenCount: 1 },
      "the queued event is promoted only after the first read completes");

    const sameTimelineNewViewer = roomWithTimeline(joined.code, [oldEvent, first, second], { meId: "target", isMyAction: false, actionPlayerId: "source" });
    await act(async () => { renderer.update(gameRoomElement(sameTimelineNewViewer, store)); await Promise.resolve(); });
    clock.advance(0);
    assert.equal(queueDiagnostics(renderer)?.activeType, null,
      "viewer rejoin marks the existing timeline seen instead of replaying it from ingress");

    const switchedRoom = roomWithTimeline("QUEUE-ROOM-B", [oldEvent, first, second]);
    await act(async () => { renderer.update(gameRoomElement(switchedRoom, store)); await Promise.resolve(); });
    clock.advance(0);
    assert.equal(queueDiagnostics(renderer)?.activeType, null,
      "the normal room/session key remount marks old timeline events seen without a queue replay");
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    clock.restore();
  }
});

test("GameRoom retains one shared ingress, fresh/seen ownership and optimistic physical-card reconciliation", async () => {
  const clock = installFakeClock();
  let renderer;
  const store = new RoomSessionStore();
  const submitted = [];
  const onAction = async (action, extra) => { submitted.push({ action, extra }); return true; };
  try {
    const handCard = { id: "optimistic-physical-card", kind: "Peach", suit: "♥", rank: "Q" };
    const baseline = roomWithTimeline("QUEUE-OPTIMISTIC", [], {
      myHand: [handCard],
      currentAction: { version: 3, kind: "turn", actorId: "source", deadline: 0, reason: "Play a card", legalActions: ["play_card", "end_turn"], canDeclareAttack: true },
    });
    await act(async () => { renderer = TestRenderer.create(gameRoomElement(baseline, store, onAction)); await Promise.resolve(); });
    const select = renderer.root.findAllByType("button").find((button) => button.props["aria-label"] === "Select Peach");
    assert.ok(select, "the actual local Hand exposes the physical Peach card");
    await act(async () => { select.props.onClick(); await Promise.resolve(); });
    const play = renderer.root.findAllByType("button").find((button) => button.props.className === "primary" && button.props.children === "Play");
    assert.ok(play && !play.props.disabled, "the actual CurrentAction-authorized Play control is enabled");
    await act(async () => { play.props.onClick(); await Promise.resolve(); });
    assert.deepEqual(submitted.map(({ action }) => action), ["play_card"]);
    assert.deepEqual(queueDiagnostics(renderer), { activeType: null, queuedCount: 0, unseenCount: 0 },
      "the selected physical card owns the single immediate reveal");

    const committed = cardEvent("server-committed-peach", handCard.id, "server-resolution");
    const committedRoom = roomWithTimeline(baseline.code, [committed], { myHand: [] });
    await act(async () => { renderer.update(gameRoomElement(committedRoom, store, onAction)); await Promise.resolve(); });
    assert.equal(submitted.length, 1, "timeline reconciliation does not send another action");
    assert.deepEqual(queueDiagnostics(renderer), { activeType: null, queuedCount: 0, unseenCount: 0 },
      "the exact committed physical card is consumed by the current optimistic reveal instead of queued twice");
    clock.advance(5000);
    assert.deepEqual(queueDiagnostics(renderer), { activeType: null, queuedCount: 0, unseenCount: 0 },
      "the server echo does not create a second queued reveal after the optimistic read ends");
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    clock.restore();
  }
});

test("mounted Serpent Spear reconciliation consumes both exact physical cards from one committed group event", async () => {
  const clock = installFakeClock();
  let renderer;
  const store = new RoomSessionStore();
  const submitted = [];
  const onAction = async (action, extra) => { submitted.push({ action, extra }); return true; };
  const cards = [
    { id: "multi-card-one", kind: "Peach", suit: "♥", rank: "6" },
    { id: "multi-card-two", kind: "Dodge", suit: "♠", rank: "9" },
  ];
  const players = [
    { id: "source", name: "SOURCE", seat: 0, hero: "zhang-fei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 2, equipmentCards: [{ id: "serpent-spear", kind: "SerpentSpear", suit: "♠", rank: "Q" }], judgementCards: [], attackRange: 3, distance: null, isHost: true, role: "Lord" },
    { id: "target", name: "TARGET", seat: 1, hero: "liu-bei", hp: 4, maxHp: 4, alive: true, connected: true, handCount: 0, equipmentCards: [], judgementCards: [], attackRange: 1, distance: 1, isHost: false, role: "Rebel" },
  ];
  const currentAction = {
    version: 3, kind: "turn", actorId: "source", deadline: 0, reason: "Play a card",
    legalActions: ["play_card", "serpent_spear_attack", "end_turn"], canDeclareAttack: true,
    playTargetEligibility: [{ mode: "serpent_spear_attack", effectiveKind: "Attack", eligibleTargetIds: ["target"], rejections: [] }],
  };
  try {
    const baseline = roomWithTimeline("QUEUE-SERPENT", [], { players, myHand: cards, currentAction, maxPlayers: 2, isTestController: true });
    await act(async () => { renderer = TestRenderer.create(gameRoomElement(baseline, store, onAction)); await Promise.resolve(); });
    const serpent = renderer.root.findAllByType("button").find((button) => button.props["data-serpent-spear-control"] === "true");
    assert.ok(serpent && !serpent.props.disabled, "the server-authorized Serpent Spear capability is available");
    await act(async () => { serpent.props.onClick(); await Promise.resolve(); });
    const target = renderer.root.findAllByType("button").find((button) => button.props["aria-label"] === "Select TARGET");
    assert.ok(target, "the projected eligible target is selectable");
    await act(async () => { target.props.onClick(); await Promise.resolve(); });
    for (const name of ["Peach", "Dodge"]) {
      const select = renderer.root.findAllByType("button").find((button) => button.props["aria-label"] === `Select ${name}`);
      assert.ok(select, `${name} is a physical cost card in the viewer's Hand`);
      await act(async () => { select.props.onClick(); await Promise.resolve(); });
    }
    const primary = renderer.root.findByProps({ "data-action-slot": "primary" })
      .findAllByType("button").find((button) => button.props.children === "Confirm");
    assert.ok(primary && !primary.props.disabled, "the exact two-card and target selection authorizes one confirmation");
    await act(async () => { primary.props.onClick(); await Promise.resolve(); });
    assert.deepEqual(submitted.map(({ action }) => action), ["serpent_spear_attack"]);
    assert.deepEqual(submitted[0].extra.cardIds, cards.map((card) => card.id));
    assert.equal(queueDiagnostics(renderer)?.queuedCount, 0, "the optimistic two-card group owns its first presentation");

    const committedGroup = { id: "committed-serpent-group", type: "cards", player: "SOURCE", target: "TARGET", cards, action: "play", resolutionId: "serpent-resolution" };
    const committed = roomWithTimeline(baseline.code, [committedGroup], { players, myHand: [], currentAction });
    await act(async () => { renderer.update(gameRoomElement(committed, store, onAction)); await Promise.resolve(); });
    assert.equal(queueDiagnostics(renderer)?.queuedCount, 0,
      "both matching card IDs are removed from the optimistic presentation ref before queue admission");
    clock.advance(5000);
    assert.equal(queueDiagnostics(renderer)?.queuedCount, 0, "the committed group echo is not enqueued after the optimistic read ends");
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    clock.restore();
  }
});

test("queue module stays a leaf and the only GameRoom ingress keeps the original fresh filter and dependencies", () => {
  const moduleSource = readFileSync(new URL("../app/presentation/lifecycle/use-public-event-queue.ts", import.meta.url), "utf8");
  const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(moduleSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.match(moduleSource, /Pick<Room,[\s\S]*?"pendingTargetCard"[\s\S]*?"players"[\s\S]*?"timeline"/,
    "the only Room-shaped helper input is narrowed to the named pending fields, players and timeline");
  assert.match(pageSource, /const pendingSelfTargetActionWindowInput = \{\s*pendingTargetCard: room\.pendingTargetCard,[\s\S]*?pendingGroup: room\.pendingGroup,[\s\S]*?players: room\.players,\s*timeline: room\.timeline,\s*\};\s*const initialSelfTargetWindow = pendingSelfTargetActionWindow\(pendingSelfTargetActionWindowInput\)/,
    "GameRoom projects only the helper's pending-action fields, players and timeline across the boundary");
  assert.match(pageSource, /const livePendingSelfTargetEvents = pendingSelfTargetActionWindow\(pendingSelfTargetActionWindowInput\)/,
    "the live self-target scan reuses the same narrow projection");
  assert.doesNotMatch(pageSource, /pendingSelfTargetActionWindow\(room\)/,
    "the helper never receives the full viewer room object");
  assert.equal((pageSource.match(/const fresh = \(room\.timeline \?\? \[\]\)\.filter\(\(event\) => !seenEvents\.current\.has\(event\.id\)\);/g) ?? []).length, 1);
  assert.match(pageSource, /const visible = fresh\.filter\(\(event\) => \{[\s\S]*?optimisticallyPresentedCards\.current\.delete\(event\.card\.id\)[\s\S]*?const matched = event\.cards\.map\(\(card\) => optimisticallyPresentedCards\.current\.delete\(card\.id\)\)[\s\S]*?return true;\s*\}\);\s*admitVisiblePublicEventQueue\(/,
    "single and multi-card reconciliation remains in the original ingress before queue admission");
  assert.equal((pageSource.match(/useEffect\(\(\) => \{\s*if \(queuedPublicH4RoomCode\.current !== room\.code\)/g) ?? []).length, 1,
    "scope reset stays in the sole shared timeline effect");
});

test("C03 mounted Home remounts a paired protected instance with no old hand or queue", async () => {
  const clock = installFakeClock();
  const code = "ABCDE";
  const roomWithCard = (cardId, timeline = []) => roomWithTimeline(code, timeline, {
    myHand: [{ id: cardId, kind: "Peach", suit: "♥", rank: "7" }],
  });
  const values = new Map([["three-realms-session", JSON.stringify({ code, token: "component-token" })]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  window.localStorage = storage;
  const setCallbacks = RoomCommandGateway.prototype.setCallbacks;
  let callbacks;
  RoomCommandGateway.prototype.setCallbacks = function (next) {
    callbacks = next;
    return setCallbacks.call(this, next);
  };
  const originalFetch = globalThis.fetch;
  let stalePosts = 0;
  globalThis.fetch = async (url, options) => {
    if (options?.method === "POST") stalePosts++;
    return Response.json(roomWithCard("legacy-card"));
  };
  let renderer;
  try {
    await act(async () => { renderer = TestRenderer.create(React.createElement(Home)); });
    const store = renderer.root.findByType(GameRoom).props.roomSessionStore;
    const instanceA = "a".repeat(64);
    const instanceB = "b".repeat(64);
    const scope = { roomCode: code, viewerId: "source", active: true };
    const accept = async (instance, epoch, nextRoom) => {
      const view = { ...scope, instance, epoch };
      await act(async () => {
        // Deliver a controlled accepted transition to Home's real Gateway callbacks.
        callbacks.onSessionChange(view, store.getPairedSnapshot().sessionView);
        assert.equal(callbacks.onRoom(nextRoom, "poll", view), true);
      });
      return view;
    };
    const hasCard = (id) => renderer.root.findAll((node) => node.props["data-hand-card-id"] === id).length > 0;
    const viewA = await accept(instanceA, 3, roomWithCard("only-in-A"));
    const boundaryA = renderer.root.findByType(GameRoomErrorBoundary).instance;
    const staleOnAction = renderer.root.findByType(GameRoom).props.onAction;
    assert.equal(renderer.root.findByType(GameRoom).props.sessionInstance, instanceA);
    assert.equal(hasCard("only-in-A"), true);
    const reused = cardEvent("reused-public-id");
    await act(async () => store.publish(roomWithCard("only-in-A", [reused]), viewA));
    clock.advance(0);
    assert.equal(queueDiagnostics(renderer)?.activeType, "card");

    await act(async () => { persistRetiredAttackDodgeComposition(storage, code, ["retired-in-A"], ["public-card-in-A"], instanceA); });
    const viewB = await accept(instanceB, 4, roomWithCard("only-in-B"));
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, code, instanceA).eventIds, ["retired-in-A"]);
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, code, instanceB).eventIds, []);
    assert.notStrictEqual(renderer.root.findByType(GameRoomErrorBoundary).instance, boundaryA);
    assert.equal(renderer.root.findByType(GameRoom).props.sessionInstance, instanceB);
    assert.equal(renderer.root.findByType(GameRoom).props.sessionEpoch, viewB.epoch);
    assert.equal(hasCard("only-in-A"), false);
    assert.equal(hasCard("only-in-B"), true);
    const postsBefore = stalePosts;
    await act(async () => { assert.equal(await staleOnAction("end_turn"), false); });
    assert.equal(stalePosts, postsBefore, "a saved action callback from A cannot send a POST in B");
    assert.equal(queueDiagnostics(renderer)?.activeType, null);
    await act(async () => store.publish(roomWithCard("only-in-B", [reused]), viewB));
    clock.advance(0);
    assert.equal(queueDiagnostics(renderer)?.activeType, "card");
    await accept(instanceA, 5, roomWithCard("only-in-A"));
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, code, instanceA), {
      roomCode: code, eventIds: ["retired-in-A"], cardIds: ["public-card-in-A"],
    });
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, code, instanceB).eventIds, []);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    globalThis.fetch = originalFetch;
    RoomCommandGateway.prototype.setCallbacks = setCallbacks;
    clock.restore();
  }
});
