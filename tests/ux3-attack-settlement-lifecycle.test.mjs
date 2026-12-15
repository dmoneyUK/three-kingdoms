import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  beginAttackDodgeUxTraceSession,
  exportAttackDodgeUxTrace,
  stopAttackDodgeUxTrace,
} from "../app/attack-dodge-ux-trace.ts";
import {
  ATTACK_HIT_SETTLEMENT_FADE_MS,
  ATTACK_HIT_SETTLEMENT_READ_MS,
  useAttackHitSettlementEffects,
  useAttackHitSettlementState,
} from "../app/presentation/lifecycle/use-attack-hit-settlement.ts";
import {
  ATTACK_DODGE_SETTLEMENT_FADE_MS,
  ATTACK_DODGE_SETTLEMENT_READ_MS,
  useAttackDodgeSettlementEffects,
  useAttackDodgeSettlementState,
} from "../app/presentation/lifecycle/use-attack-dodge-settlement.ts";

import {
  persistRetiredAttackDodgeComposition,
  readRetiredAttackDodgeComposition,
  retiredAttackDodgeCompositionStorageSnapshot,
  subscribeRetiredAttackDodgeComposition,
} from "../game/attack-dodge-settlement-lifecycle.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installBrowserFixture({ reducedMotion = false } = {}) {
  const prior = {
    window: globalThis.window,
    document: globalThis.document,
    performance: Object.getOwnPropertyDescriptor(globalThis, "performance"),
  };
  let now = 0;
  let nextId = 1;
  const frames = new Map();
  const timers = new Map();
  const local = new Map();
  const session = new Map();
  const nativePerformance = prior.performance?.value ?? globalThis.performance;
  const storage = (values) => ({
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  });
  const window = {
    localStorage: storage(local),
    sessionStorage: storage(session),
    matchMedia: () => ({ matches: reducedMotion }),
    getComputedStyle(element) {
      return {
        display: element.visible === false ? "none" : "block",
        visibility: "visible",
        opacity: "1",
      };
    },
    requestAnimationFrame(callback) {
      const id = nextId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(callback, delay = 0) {
      const id = nextId++;
      timers.set(id, { id, at: now + Math.max(0, Number(delay) || 0), callback, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const timer = timers.get(id);
      if (timer) timer.cleared = true;
    },
    addEventListener() {},
    removeEventListener() {},
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 3,
    visualViewport: null,
  };
  globalThis.window = window;
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => [],
  };
  Object.defineProperty(globalThis, "performance", {
    configurable: true,
    value: new Proxy(nativePerformance, {
      get(target, property) {
        if (property === "now") return () => now;
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    }),
  });
  return {
    frames,
    timers,
    local,
    session,
    set now(value) { now = value; },
    stepFrame(timestamp) {
      now = timestamp;
      const callbacks = [...frames.values()];
      frames.clear();
      act(() => callbacks.forEach((callback) => callback(timestamp)));
    },
    advanceTimers(ms) {
      const target = now + ms;
      let count = 0;
      while (count++ < 100) {
        const timer = [...timers.values()]
          .filter((candidate) => !candidate.cleared && candidate.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!timer) break;
        timer.cleared = true;
        now = timer.at;
        act(() => timer.callback());
      }
      assert.ok(count < 100, "fake attack settlement timers did not converge");
      now = target;
    },
    runEvenIfCleared(id) {
      const timer = timers.get(id);
      assert.ok(timer, "saved timer callback exists");
      act(() => timer.callback());
    },
    pendingFrames() { return frames.size; },
    pendingTimers() { return [...timers.values()].filter((timer) => !timer.cleared); },
    restore() {
      globalThis.window = prior.window;
      globalThis.document = prior.document;
      if (prior.performance) Object.defineProperty(globalThis, "performance", prior.performance);
      else delete globalThis.performance;
    },
  };
}

function visibleNode(dataset = {}, children = {}) {
  return {
    dataset: { ...dataset },
    visible: true,
    getBoundingClientRect: () => ({ left: 10, top: 10, right: 130, bottom: 90, width: 120, height: 80 }),
    querySelector(selector) { return children[selector] ?? null; },
  };
}

function installHitComposition(environment, overrides = {}) {
  const cardFace = visibleNode();
  const result = visibleNode();
  const primary = visibleNode({ publicCardJourneyPhase: "parked" }, { ".played-card": cardFace });
  const display = visibleNode({
    publicCardReady: "true",
    publicCardSettlementEventId: "hit-result",
    publicCardRootEventId: "attack-root",
    publicCardTargetId: "target-player",
    publicCardId: "physical-attack",
    ...overrides,
  }, {
    "[data-public-card-primary-card='true']": primary,
    '[data-public-card-result="ATTACK_DAMAGE_APPLIED"]': result,
  });
  globalThis.document.querySelectorAll = (selector) => selector === '[data-public-card-display="true"]' ? [display] : [];
  return { display, primary, cardFace, result };
}

function attackHitHold() {
  return {
    eventId: "hit-result",
    exiting: false,
    firstRenderedAt: null,
    lifecycle: {
      roomCode: "ROOM",
      phase: "play",
      turnSeat: 0,
      eventId: "hit-result",
      rootEventId: "attack-root",
      rootResolutionId: "attack-resolution",
      rootCardId: "physical-attack",
      targetId: "target-player",
      publicActionEventIds: ["attack-root", "hit-result"],
    },
  };
}

function renderHitOwner(environment, { ready = true, retirementReason = null } = {}) {
  const reports = [];
  const retirements = [];
  let input = { eventId: "hit-result", ready, retirementReason };
  let current = null;
  let renderer;
  function HitOwner() {
    const [state, setState] = useAttackHitSettlementState();
    current = { state, setState };
    useAttackHitSettlementEffects({
      activeAttackHitSettlement: state,
      setActiveAttackHitSettlement: setState,
      activeAttackHitSettlementEventId: input.eventId,
      activeAttackHitSettlementExiting: state?.exiting ?? false,
      attackHitSettlementSuperseded: false,
      publicCardDisplayReady: input.ready,
      onPublicCounterReadVisible: React.useCallback((...args) => reports.push(args), []),
      recordAttackHitSettlementRetirement: React.useCallback((hold) => retirements.push(hold), []),
      attackHitSettlementRetirementReason: input.retirementReason,
    });
    return null;
  }
  act(() => { renderer = TestRenderer.create(React.createElement(HitOwner)); });
  return {
    reports,
    retirements,
    get state() { return current?.state ?? null; },
    setState(next) { act(() => current.setState(next)); },
    update(next) {
      input = { ...input, ...next };
      act(() => renderer.update(React.createElement(HitOwner)));
    },
    close() { act(() => renderer.unmount()); },
  };
}

function attackDodgeProof() {
  return {
    responseEventId: "dodge-response",
    rootEventId: "attack-root",
    rootResolutionId: "attack-resolution",
    responseResolutionId: "dodge-resolution",
    interactionId: "attack-interaction",
    rootFrameId: "attack-frame",
    rootSourceId: "attacker",
    targetId: "target-player",
    responseActorId: "target-player",
    turnSeatAtCommit: 0,
  };
}

function attackDodgeAction(proof = attackDodgeProof()) {
  return {
    key: "attack-dodge",
    rootEventId: proof.rootEventId,
    sourceId: proof.rootSourceId,
    targetId: proof.targetId,
    cardFace: { id: "physical-attack", kind: "Attack", suit: "spade", rank: "7" },
    response: {
      eventId: proof.responseEventId,
      actorId: proof.responseActorId,
      cardFace: { id: "physical-dodge", kind: "Dodge", suit: "heart", rank: "2" },
    },
    settlement: { eventId: proof.responseEventId, outcome: "ATTACK_BLOCKED_BY_DODGE", exiting: false },
  };
}

function installDodgeComposition(overrides = {}) {
  const cardFace = visibleNode();
  const result = visibleNode();
  const primary = visibleNode({ publicCardJourneyPhase: "parked" }, { ".played-card": cardFace });
  const display = visibleNode({
    publicCardReady: "true",
    publicCardEventId: "dodge-response",
    publicCardSettlementEventId: "dodge-response",
    publicCardSettlementOutcome: "ATTACK_BLOCKED_BY_DODGE",
    publicCardRootEventId: "attack-root",
    publicCardActorId: "target-player",
    publicCardId: "physical-dodge",
    ...overrides,
  }, {
    "[data-public-card-primary-card='true']": primary,
    '[data-public-card-result="ATTACK_BLOCKED_BY_DODGE"]': result,
  });
  globalThis.document.querySelectorAll = (selector) => selector === '[data-public-card-display="true"]' ? [display] : [];
  return { display, primary, cardFace, result };
}

function renderDodgeOwner(environment, overrides = {}) {
  const proof = attackDodgeProof();
  const reports = [];
  let publications = 0;
  let input = {
    eventId: proof.responseEventId,
    action: attackDodgeAction(proof),
    candidate: { proof, rootEvent: {}, responseEvent: {} },
    persistedRetired: new Set(),
    reason: null,
    currentActionKind: "response",
    roomCode: "ROOM",
    sessionInstance: null,
    sessionEpoch: 0,
    publicActionEvents: [{ eventId: "attack-root", timelineIndex: 0 }, { eventId: "dodge-response", timelineIndex: 1 }],
    ...overrides,
  };
  let current = null;
  let renderer;
  function DodgeOwner() {
    const state = useAttackDodgeSettlementState();
    const composition = React.useRef({ roomCode: "ROOM", instance: input.sessionInstance, sessionEpoch: input.sessionEpoch, eventIds: new Set(), cardIds: new Set() });
    const publish = React.useCallback((next) => { publications++; composition.current = next; }, []);
    const visible = input.reason ? null : state.activeAttackDodgeSettlement;
    const visibleId = visible?.eventId ?? null;
    const phase = visible?.phase ?? null;
    useAttackDodgeSettlementEffects({
      ...state,
      attackDodgeHoldSupersessionReason: input.reason,
      roomPhase: "play",
      roomTurnSeat: 0,
      currentActionKind: input.currentActionKind,
      currentActionTriggerEvent: undefined,
      publishRetiredAttackDodgeComposition: publish,
      activeAttackDodgeSettlementEventId: input.eventId,
      publicCardDisplayReady: true,
      publicCardDisplayAction: input.action,
      attackDodgeDisplayCandidate: input.candidate,
      persistedRetiredAttackDodgeEvents: input.persistedRetired,
      attackDodgeSettlementAlreadyActive: visibleId === input.eventId,
      attackDodgePublicActions: input.publicActionEvents,
      roomCode: input.roomCode,
      sessionInstance: input.sessionInstance,
      sessionEpoch: input.sessionEpoch,
      visibleActiveAttackDodgeSettlement: visible,
      activeAttackDodgeSettlementReadingEventId: phase === "reading" ? visibleId : null,
      activeAttackDodgeSettlementRemainingMs: phase === "reading" ? visible.remainingMs : null,
      activeAttackDodgeSettlementExitingEventId: phase === "exiting" ? visibleId : null,
      onPublicCounterReadVisible: React.useCallback((...args) => reports.push(args), []),
      retiredAttackDodgeComposition: composition,
    });
    current = { ...state, composition };
    return null;
  }
  act(() => { renderer = TestRenderer.create(React.createElement(DodgeOwner)); });
  return {
    reports,
    get state() { return current?.activeAttackDodgeSettlement ?? null; },
    get captured() { return current?.attackDodgeSettlementCapturedEventIds.current ?? new Set(); },
    get capturedSnapshot() { return current?.attackDodgeSettlementCapturedEventIdsSnapshot ?? new Set(); },
    get composition() { return current?.composition.current; },
    get publications() { return publications; },
    captureReadCleanup() {
      // Keep the cleanup registered by the real reading effect before React
      // unmounts this owner, as the fixture does for the timer and RAF.
      const held = current.activeAttackDodgeSettlement;
      assert.ok(held, "the cleanup belongs to an active Dodge reading hold");
      const fiber = renderer.root.findByType(DodgeOwner)._fiber;
      for (const entry of [fiber, fiber.alternate]) {
        const last = entry?.updateQueue?.lastEffect;
        if (!last) continue;
        let effect = last.next;
        do {
          if (effect.deps?.[0] === held && effect.deps[1] === held.eventId
            && effect.deps[2] === held.remainingMs && typeof effect.inst?.destroy === "function") {
            return effect.inst.destroy;
          }
          effect = effect.next;
        } while (effect !== last.next);
      }
      assert.fail("Expected the mounted Dodge reading effect's cleanup");
    },
    setState(next) { act(() => current.setActiveAttackDodgeSettlement(next)); },
    update(next) {
      input = { ...input, ...next };
      act(() => renderer.update(React.createElement(DodgeOwner)));
    },
    close() { act(() => renderer.unmount()); },
  };
}

test("Attack Hit waits for the exact parked physical face, stable frames, readiness, and then retires", () => {
  const environment = installBrowserFixture();
  const composition = installHitComposition(environment);
  const owner = renderHitOwner(environment, { ready: false });
  try {
    owner.setState({ ...attackHitHold(), firstRenderedAt: 12 });
    assert.equal(owner.state.firstRenderedAt, null, "readiness loss resets the visible hold");
    assert.equal(environment.pendingFrames(), 0, "not-ready state schedules no frame check");

    owner.update({ ready: true });
    composition.display.dataset.publicCardRootEventId = "wrong-root";
    environment.stepFrame(16);
    environment.stepFrame(32);
    assert.equal(owner.reports.length, 0, "wrong root identity cannot start a read");

    composition.display.dataset.publicCardRootEventId = "attack-root";
    composition.display.dataset.publicCardTargetId = "wrong-target";
    environment.stepFrame(48);
    environment.stepFrame(64);
    assert.equal(owner.reports.length, 0, "wrong target identity cannot start a read");

    composition.display.dataset.publicCardTargetId = "target-player";
    composition.display.dataset.publicCardId = "wrong-card";
    environment.stepFrame(80);
    environment.stepFrame(96);
    assert.equal(owner.reports.length, 0, "wrong physical CardFace cannot start a read");

    composition.display.dataset.publicCardId = "physical-attack";
    composition.primary.dataset.publicCardJourneyPhase = "moving";
    environment.stepFrame(112);
    environment.stepFrame(128);
    assert.equal(owner.reports.length, 0, "a non-parked card cannot start a read");

    composition.primary.dataset.publicCardJourneyPhase = "parked";
    environment.stepFrame(144);
    assert.equal(owner.reports.length, 0, "one visible frame is insufficient");
    environment.stepFrame(160);
    assert.deepEqual(owner.reports, [["attack-hit:hit-result", ATTACK_HIT_SETTLEMENT_READ_MS, true]]);
    assert.equal(owner.state.firstRenderedAt, 160);

    owner.update({ ready: false });
    assert.equal(owner.state.firstRenderedAt, null, "a readiness pause clears accumulated visible time");
    owner.update({ ready: true });
    environment.stepFrame(176);
    environment.stepFrame(192);
    assert.equal(owner.reports.length, 2, "resumed visible composition starts a fresh stable read");
    environment.stepFrame(2_192);
    assert.equal(owner.state.exiting, true, "normal motion enters the existing fade phase");
    assert.equal(owner.retirements.length, 0, "retirement waits for the fade");
    environment.advanceTimers(ATTACK_HIT_SETTLEMENT_FADE_MS);
    assert.equal(owner.state, null);
    assert.equal(owner.retirements.length, 1);
    assert.equal(owner.retirements[0].rootEventId, "attack-root");
  } finally {
    owner.close();
    environment.restore();
  }
});

test("Attack Hit reduced motion retires after the full visible read without a fade", () => {
  const environment = installBrowserFixture({ reducedMotion: true });
  installHitComposition(environment);
  const owner = renderHitOwner(environment);
  try {
    owner.setState(attackHitHold());
    environment.stepFrame(16);
    environment.stepFrame(32);
    assert.equal(owner.reports.length, 1);
    environment.stepFrame(32 + ATTACK_HIT_SETTLEMENT_READ_MS);
    assert.equal(owner.state, null);
    assert.equal(owner.retirements.length, 1);
    assert.equal(environment.pendingTimers().length, 0);
  } finally {
    owner.close();
    environment.restore();
  }
});

test("Attack/Dodge captures one proven response and preserves root/response/card retirement identity", () => {
  const environment = installBrowserFixture();
  const owner = renderDodgeOwner(environment);
  try {
    assert.equal(owner.state.phase, "reading");
    assert.equal(owner.state.eventId, "dodge-response");
    assert.equal(owner.state.lifecycle.rootEventId, "attack-root");
    assert.equal(owner.state.lifecycle.responseEventId, "dodge-response");
    assert.deepEqual([...owner.captured], ["dodge-response"]);
    assert.deepEqual([...owner.capturedSnapshot], ["dodge-response"]);
    assert.deepEqual([...owner.composition.eventIds].sort(), ["attack-root", "dodge-response"]);
    assert.deepEqual([...owner.composition.cardIds].sort(), ["physical-attack", "physical-dodge"]);

    owner.setState(null);
    owner.update({ candidate: { ...attackDodgeProof() } });
    assert.equal(owner.state, null, "a duplicate same-event proof cannot be recaptured after local state clears");
    assert.deepEqual([...owner.captured], ["dodge-response"]);
  } finally {
    owner.close();
    environment.restore();
  }
});

test("Attack/Dodge waits for exact actor and parked response CardFace, pauses hidden time, and fades", () => {
  const environment = installBrowserFixture();
  const composition = installDodgeComposition({ publicCardActorId: "wrong-actor" });
  const owner = renderDodgeOwner(environment);
  try {
    assert.equal(owner.state.phase, "reading");
    environment.stepFrame(16);
    environment.stepFrame(32);
    assert.equal(owner.reports.length, 0, "wrong response actor cannot start a visible read");

    composition.display.dataset.publicCardActorId = "target-player";
    composition.display.dataset.publicCardId = "wrong-card";
    environment.stepFrame(48);
    environment.stepFrame(64);
    assert.equal(owner.reports.length, 0, "wrong physical Dodge cannot start a visible read");

    composition.display.dataset.publicCardId = "physical-dodge";
    composition.primary.dataset.publicCardJourneyPhase = "moving";
    environment.stepFrame(80);
    environment.stepFrame(96);
    assert.equal(owner.reports.length, 0, "unparked Dodge cannot start a visible read");

    composition.primary.dataset.publicCardJourneyPhase = "parked";
    environment.stepFrame(112);
    assert.equal(owner.reports.length, 0, "Dodge also requires two stable visible frames");
    environment.stepFrame(128);
    assert.deepEqual(owner.reports, [["attack-dodge:dodge-response", ATTACK_DODGE_SETTLEMENT_READ_MS, true]]);

    composition.cardFace.visible = false;
    composition.result.visible = false;
    environment.stepFrame(228);
    assert.equal(owner.state.remainingMs, ATTACK_DODGE_SETTLEMENT_READ_MS - 100);
    composition.cardFace.visible = true;
    composition.result.visible = true;
    environment.stepFrame(244);
    environment.stepFrame(260);
    assert.deepEqual(owner.reports.at(-1), ["attack-dodge:dodge-response", ATTACK_DODGE_SETTLEMENT_READ_MS - 100, true]);

    environment.advanceTimers(ATTACK_DODGE_SETTLEMENT_READ_MS - 100);
    assert.equal(owner.state.phase, "exiting");
    assert.equal(owner.state.remainingMs, 0);
    const saved = [...environment.local.values()].find((value) => String(value).includes("attack-root"));
    assert.ok(saved, "read completion persists the retired proof composition");
    environment.advanceTimers(ATTACK_DODGE_SETTLEMENT_FADE_MS);
    assert.equal(owner.state.phase, "complete");
    assert.equal(environment.pendingTimers().length, 0);
  } finally {
    owner.close();
    environment.restore();
  }
});

test("persisted retirement blocks replay after owner remount and reduced motion completes without fade", () => {
  const environment = installBrowserFixture({ reducedMotion: true });
  installDodgeComposition();
  const first = renderDodgeOwner(environment);
  try {
    environment.stepFrame(16);
    environment.stepFrame(32);
    environment.advanceTimers(ATTACK_DODGE_SETTLEMENT_READ_MS);
    assert.equal(first.state.phase, "complete");
  } finally {
    first.close();
  }

  const storedComposition = [...environment.local.values()]
    .map((value) => JSON.parse(value))
    .find((value) => value.eventIds?.includes("dodge-response"));
  assert.ok(storedComposition, "read completion writes the room-scoped persistent tombstone");
  assert.deepEqual([...storedComposition.eventIds].sort(), ["attack-root", "dodge-response"]);
  const persisted = new Set(storedComposition.eventIds);
  const remounted = renderDodgeOwner(environment, { persistedRetired: persisted });
  try {
    assert.equal(remounted.state, null, "persisted retired proof is not replayed after remount");
    assert.deepEqual([...remounted.captured], []);
    assert.equal(environment.pendingTimers().length, 0, "reduced motion does not create an exit timer");
  } finally {
    remounted.close();
    environment.restore();
  }
});

test("superseded Dodge retirement emits one trace record matching the stored proof identity", () => {
  const environment = installBrowserFixture();
  const owner = renderDodgeOwner(environment);
  beginAttackDodgeUxTraceSession();
  try {
    owner.update({ reason: "turn-advanced" });
    owner.update({ currentActionKind: "turn" });
    const trace = JSON.parse(exportAttackDodgeUxTrace());
    const records = trace.entries.filter((entry) => entry.stage === "attack-dodge-settlement-retired");
    assert.equal(records.length, 1);
    assert.equal(records[0].data.reason, "turn-advanced");
    assert.equal(records[0].data.rootEventId, "attack-root");
    assert.equal(records[0].data.responseEventId, "dodge-response");
    assert.deepEqual([...owner.composition.eventIds].sort(), ["attack-root", "dodge-response"]);
  } finally {
    stopAttackDodgeUxTrace("test-complete");
    owner.close();
    environment.restore();
  }
});

test("A to B to A scope changes isolate stale Dodge callbacks from the current retirement composition", () => {
  const environment = installBrowserFixture();
  installDodgeComposition();
  const owner = renderDodgeOwner(environment);
  try {
    environment.stepFrame(16);
    environment.stepFrame(32);
    const firstScopeTimer = environment.pendingTimers()[0];
    assert.ok(firstScopeTimer);

    owner.update({ roomCode: "ROOM-B", reason: "room-changed" });
    const proofB = {
      ...attackDodgeProof(),
      responseEventId: "dodge-response-B",
      rootEventId: "attack-root-B",
      rootResolutionId: "attack-resolution-B",
      responseResolutionId: "dodge-resolution-B",
      interactionId: "attack-interaction-B",
      rootFrameId: "attack-frame-B",
    };
    const actionB = attackDodgeAction(proofB);
    installDodgeComposition({
      publicCardEventId: proofB.responseEventId,
      publicCardSettlementEventId: proofB.responseEventId,
      publicCardRootEventId: proofB.rootEventId,
      publicCardActorId: proofB.responseActorId,
      publicCardId: "physical-dodge-B",
    });
    actionB.response.cardFace.id = "physical-dodge-B";
    owner.update({
      roomCode: "ROOM-B",
      reason: null,
      eventId: proofB.responseEventId,
      action: actionB,
      candidate: { proof: proofB, rootEvent: {}, responseEvent: {} },
      publicActionEvents: [
        { eventId: proofB.rootEventId, timelineIndex: 0 },
        { eventId: proofB.responseEventId, timelineIndex: 1 },
      ],
    });
    assert.equal(owner.state.eventId, proofB.responseEventId);
    assert.equal(owner.composition.roomCode, "ROOM-B");
    environment.runEvenIfCleared(firstScopeTimer.id);
    assert.equal(owner.state.eventId, proofB.responseEventId, "stale A callback cannot advance B state");
    assert.equal(owner.composition.roomCode, "ROOM-B", "stale A callback cannot replace B retirement composition");

    environment.stepFrame(48);
    environment.stepFrame(64);
    const secondScopeTimer = environment.pendingTimers()[0];
    assert.ok(secondScopeTimer);
    owner.update({ roomCode: "ROOM", reason: "room-changed" });
    const proofA2 = {
      ...attackDodgeProof(),
      responseEventId: "dodge-response-A2",
      rootEventId: "attack-root-A2",
      rootResolutionId: "attack-resolution-A2",
      responseResolutionId: "dodge-resolution-A2",
      interactionId: "attack-interaction-A2",
      rootFrameId: "attack-frame-A2",
    };
    const actionA2 = attackDodgeAction(proofA2);
    actionA2.response.cardFace.id = "physical-dodge-A2";
    installDodgeComposition({
      publicCardEventId: proofA2.responseEventId,
      publicCardSettlementEventId: proofA2.responseEventId,
      publicCardRootEventId: proofA2.rootEventId,
      publicCardActorId: proofA2.responseActorId,
      publicCardId: "physical-dodge-A2",
    });
    owner.update({
      roomCode: "ROOM",
      reason: null,
      eventId: proofA2.responseEventId,
      action: actionA2,
      candidate: { proof: proofA2, rootEvent: {}, responseEvent: {} },
      publicActionEvents: [
        { eventId: proofA2.rootEventId, timelineIndex: 0 },
        { eventId: proofA2.responseEventId, timelineIndex: 1 },
      ],
    });
    assert.equal(owner.state.eventId, proofA2.responseEventId);
    assert.equal(owner.composition.roomCode, "ROOM");
    environment.runEvenIfCleared(secondScopeTimer.id);
    assert.equal(owner.state.eventId, proofA2.responseEventId, "stale B callback cannot advance the returned A scope");
    assert.equal(owner.composition.roomCode, "ROOM", "stale B callback cannot overwrite the returned A composition");
    assert.deepEqual([...owner.composition.eventIds].sort(), ["attack-root-A2", "dodge-response-A2"]);
  } finally {
    owner.close();
    environment.restore();
  }
});

test("C03 protected Dodge supersession, expiry and a late A timer stay in the originating tombstone", () => {
  const environment = installBrowserFixture({ reducedMotion: true });
  const instanceA = "a".repeat(64);
  const instanceB = "b".repeat(64);
  const legacyKey = "wtk.attack-dodge-retired.v1:ROOM";
  const legacy = JSON.stringify({ version: 1, roomCode: "ROOM", eventIds: ["legacy-id"], cardIds: [] });
  environment.local.set(legacyKey, legacy);
  installDodgeComposition();
  let owner = renderDodgeOwner(environment, { sessionInstance: instanceA, sessionEpoch: 11 });
  const persisted = (instance) => readRetiredAttackDodgeComposition(window.localStorage, "ROOM", instance);
  try {
    environment.stepFrame(16);
    environment.stepFrame(32);
    const originalReadTimer = environment.pendingTimers()[0];
    assert.ok(originalReadTimer);
    const originalFrame = [...environment.frames.values()][0];
    assert.ok(originalFrame);
    const originalOwner = owner;
    const originalCleanup = owner.captureReadCleanup();
    assert.equal(originalOwner.state.sessionEpoch, 11, "the hold keeps its original session epoch");
    owner.update({ reason: "turn-advanced" });
    assert.deepEqual(persisted(instanceA).eventIds, ["attack-root", "dodge-response"]);
    assert.deepEqual(persisted(instanceB).eventIds, []);
    assert.equal(environment.local.get(legacyKey), legacy);
    owner.close();

    owner = renderDodgeOwner(environment, {
      sessionInstance: instanceB,
      sessionEpoch: 12,
      persistedRetired: new Set(persisted(instanceB).eventIds),
    });
    assert.equal(owner.state.eventId, "dodge-response", "B may reuse A's event ID");
    assert.equal(owner.state.phase, "reading");
    const originalReports = originalOwner.reports.length;
    const oldPublications = originalOwner.publications;
    const currentPublications = owner.publications;
    const currentComposition = owner.composition;
    const currentEventIds = [...currentComposition.eventIds];
    const currentCardIds = [...currentComposition.cardIds];
    const currentState = owner.state;
    const storageBefore = [...environment.local];
    environment.runEvenIfCleared(originalReadTimer.id);
    act(() => originalFrame(48));
    act(() => originalCleanup());
    assert.equal(originalOwner.reports.length, originalReports);
    assert.equal(originalOwner.publications, oldPublications);
    assert.equal(owner.publications, currentPublications);
    assert.strictEqual(owner.composition, currentComposition);
    assert.deepEqual([...owner.composition.eventIds], currentEventIds);
    assert.deepEqual([...owner.composition.cardIds], currentCardIds);
    assert.strictEqual(owner.state, currentState);
    assert.deepEqual([...environment.local], storageBefore);
    assert.equal(owner.state.sessionEpoch, 12);
    assert.equal(owner.state.phase, "reading");
    assert.deepEqual(persisted(instanceB).eventIds, []);

    environment.stepFrame(48);
    environment.stepFrame(64);
    environment.advanceTimers(ATTACK_DODGE_SETTLEMENT_READ_MS);
    assert.equal(owner.state.phase, "complete");
    assert.deepEqual(persisted(instanceB).eventIds, ["attack-root", "dodge-response"]);
    assert.equal(environment.local.get(legacyKey), legacy);
    assert.equal(environment.local.size, 3);
    owner.close();

    owner = renderDodgeOwner(environment, {
      sessionInstance: instanceA,
      sessionEpoch: 13,
      persistedRetired: new Set(persisted(instanceA).eventIds),
    });
    assert.equal(owner.state, null, "a same-instance remount respects its persisted public IDs");
    environment.runEvenIfCleared(originalReadTimer.id);
    act(() => originalFrame(environment.pendingTimers().length + 10_000));
    const returnPublications = owner.publications;
    act(() => originalCleanup());
    assert.equal(owner.publications, returnPublications);
    assert.equal(owner.state, null);
    assert.equal(owner.reports.length, 0);
    assert.deepEqual(persisted(instanceA).eventIds, ["attack-root", "dodge-response"]);
  } finally {
    owner.close();
    environment.restore();
  }
});

test("C03 protected public tombstones retain the cap and stay isolated across cross-tab reload", () => {
  const environment = installBrowserFixture();
  const instanceA = "a".repeat(64);
  const instanceB = "b".repeat(64);
  const listeners = new Set();
  window.addEventListener = (name, fn) => { if (name === "storage") listeners.add(fn); };
  window.removeEventListener = (name, fn) => { if (name === "storage") listeners.delete(fn); };
  const storage = window.localStorage;
  const received = [];
  const unsubscribe = subscribeRetiredAttackDodgeComposition("CAP", () =>
    received.push(retiredAttackDodgeCompositionStorageSnapshot("CAP", instanceA)), instanceA);
  try {
    const ids = Array.from({ length: 130 }, (_, index) => `event-${index}`);
    const capped = persistRetiredAttackDodgeComposition(storage, "CAP", [...ids, ids[0]], ids, instanceA);
    assert.equal(capped.eventIds.length, 128);
    assert.equal(capped.eventIds[0], "event-2");
    assert.equal(capped.cardIds.length, 128);
    const [keyA] = environment.local.keys();
    const crossTab = JSON.stringify({ version: 2, roomCode: "CAP", eventIds: ["from-other-tab"], cardIds: [] });
    storage.setItem(keyA, crossTab);
    for (const dispatch of listeners) dispatch({ key: keyA, newValue: crossTab });
    assert.equal(received.at(-1), crossTab);
    assert.equal(retiredAttackDodgeCompositionStorageSnapshot("CAP", instanceB), null);
    unsubscribe();
    assert.equal(listeners.size, 0);
    const reloaded = JSON.stringify({ version: 2, roomCode: "CAP", eventIds: ["reloaded"], cardIds: [] });
    storage.setItem(keyA, reloaded);
    assert.equal(retiredAttackDodgeCompositionStorageSnapshot("CAP", instanceA), reloaded);
    persistRetiredAttackDodgeComposition(storage, "CAP", ["legacy"], []);
    persistRetiredAttackDodgeComposition(storage, "CAP", ["other-instance"], [], instanceB);
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, "CAP", instanceA).eventIds, ["reloaded"]);
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, "CAP", instanceB).eventIds, ["other-instance"]);
    assert.deepEqual(readRetiredAttackDodgeComposition(storage, "CAP").eventIds, ["legacy"]);

    const memory = subscribeRetiredAttackDodgeComposition("BLOCKED", () => {}, instanceA);
    const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    persistRetiredAttackDodgeComposition(blocked, "BLOCKED", ["first"], [], instanceA);
    persistRetiredAttackDodgeComposition(blocked, "BLOCKED", ["second"], [], instanceA);
    assert.deepEqual(JSON.parse(retiredAttackDodgeCompositionStorageSnapshot("BLOCKED", instanceA)).eventIds, ["first", "second"]);
    memory();
  } finally {
    unsubscribe();
    environment.restore();
  }
});
