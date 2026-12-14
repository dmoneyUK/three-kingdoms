import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { privateStealParticipantScope } from "../app/presentation/lifecycle/private-acquisition-seen.ts";
import {
  useAcquisitionSettlementFade,
  useDismantleSettlementFade,
  usePrivateStealSettlementReactivation,
  useRetaliationSettlementJourneyReadiness,
  useTargetCardSettlementRetirement,
  useTargetCardSettlementState,
  useTargetCardSettlementVisibleRead,
} from "../app/presentation/lifecycle/use-target-card-settlement.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function installBrowserFixture() {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    MutationObserver: globalThis.MutationObserver,
  };
  let nextId = 1;
  const frames = new Map();
  const timers = new Map();
  const listeners = new Map();
  const observers = [];
  const selectors = new Map();
  let now = 0;
  const window = {
    innerWidth: 1000,
    innerHeight: 1000,
    sessionStorage: { getItem: () => null, setItem() {} },
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    requestAnimationFrame(callback) {
      const id = nextId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(callback, delay = 0) {
      const id = nextId++;
      timers.set(id, { id, at: now + delay, callback });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };
  const document = {
    body: {},
    visibilityState: "visible",
    querySelectorAll(selector) { return selectors.get(selector) ?? []; },
    addEventListener(type, callback) {
      const entries = listeners.get(type) ?? new Set();
      entries.add(callback);
      listeners.set(type, entries);
    },
    removeEventListener(type, callback) { listeners.get(type)?.delete(callback); },
  };
  class FakeMutationObserver {
    constructor(callback) {
      this.callback = callback;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, options) { this.target = target; this.options = options; }
    disconnect() { this.disconnected = true; }
    notify() { if (!this.disconnected) act(() => this.callback()); }
  }
  globalThis.window = window;
  globalThis.document = document;
  globalThis.MutationObserver = FakeMutationObserver;
  return {
    frames,
    timers,
    listeners,
    observers,
    selectors,
    setSelector(selector, elements) { selectors.set(selector, elements); },
    stepFrame(timestamp) {
      now = timestamp;
      const callbacks = [...frames.values()];
      frames.clear();
      act(() => callbacks.forEach((callback) => callback(timestamp)));
    },
    advanceTimers(ms) {
      const target = now + ms;
      let iterations = 0;
      while (iterations++ < 20) {
        const next = [...timers.values()].filter((timer) => timer.at <= target)
          .sort((left, right) => left.at - right.at || left.id - right.id)[0];
        if (!next) break;
        timers.delete(next.id);
        now = next.at;
        act(() => next.callback());
      }
      assert.ok(iterations < 20, "fake target-card timers did not converge");
      now = target;
    },
    dispatch(type) { act(() => [...(listeners.get(type) ?? [])].forEach((callback) => callback())); },
    restore() {
      globalThis.window = previous.window;
      globalThis.document = previous.document;
      globalThis.MutationObserver = previous.MutationObserver;
    },
  };
}

function visibleElement(dataset = {}, { label, rect = { left: 100, top: 100, right: 200, bottom: 160, width: 100, height: 60 } } = {}) {
  return {
    dataset: { ...dataset },
    isConnected: true,
    parentElement: null,
    getBoundingClientRect: () => rect,
    getAttribute: (name) => name === "aria-label" ? label ?? null : null,
    querySelector(selector) { return selector === '[data-public-card-announcement="true"]' ? this.announcement ?? null : null; },
    matches: () => false,
  };
}

function cardAcquisitionCandidate({ eventId = "result-event", acquisitionKind = "STEAL", sourceZone = "hand" } = {}) {
  return {
    action: { eventId, acquisitionKind, sourceZone },
    exiting: false,
    journeySettled: false,
    h4VisibleSinceMs: null,
  };
}

function defaultInputs() {
  return {
    outcome: "DISMANTLE_RESOLVED",
    publicActivityKind: "turn",
    publicCardDisplayReady: true,
    publicH4Owner: { eventId: "result-event", owner: "PublicInteractionAnnouncementLayer" },
    retaliationSettlementH4Active: false,
    roomCode: "ROOM",
    roomStatus: "playing",
    publicInteractionAccessibleLabel: "The result is visible",
    stealSettlementCandidate: null,
    activeDismantleSettlementEventKey: null,
    activeDismantleSettlementRetirementReason: null,
    currentPrivateStealSettlementScope: null,
    privateStealViewerSwitchPending: false,
    activeStealSettlementHasNewerH4Owner: false,
    activeStealSettlementHasNewerDiscardTransition: false,
    clientRootEventId: undefined,
    actionRevision: "revision-1",
    serverNow: 100,
    activePrivateStealParticipantResult: null,
    cardAcquisitionSettlements: [],
    timeline: [],
    activeStealSettlementMustHide: false,
  };
}

function renderTargetCardProbe(inputs = defaultInputs(), { strictMode = false } = {}) {
  const environment = installBrowserFixture();
  let current = null;
  let root;
  function Probe() {
    const state = useTargetCardSettlementState();
    const activeTargetCardSettlement = inputs.outcome === "DISMANTLE_RESOLVED"
      ? state.activeDismantleSettlement : state.activeStealSettlement;
    const activeTargetCardSettlementEventId = activeTargetCardSettlement?.eventId ?? null;
    usePrivateStealSettlementReactivation({
      activePrivateStealParticipantResult: inputs.activePrivateStealParticipantResult,
      privateStealViewerSwitchPending: inputs.privateStealViewerSwitchPending,
      roomCode: inputs.roomCode,
      viewerId: "source",
      actionRevision: inputs.actionRevision,
      serverNow: inputs.serverNow,
      cardAcquisitionSettlements: inputs.cardAcquisitionSettlements,
      timeline: inputs.timeline,
      stealSettlementCandidate: inputs.stealSettlementCandidate,
      setActiveStealSettlementRef: state.setActiveStealSettlementRef,
    });
    useRetaliationSettlementJourneyReadiness({
      activeStealSettlement: state.activeStealSettlement,
      activeStealSettlementMustHide: inputs.activeStealSettlementMustHide,
      retaliationSettlementH4Active: inputs.retaliationSettlementH4Active,
      publicH4Owner: inputs.publicH4Owner,
      stealSettlementCandidate: inputs.stealSettlementCandidate,
      setActiveStealSettlementRef: state.setActiveStealSettlementRef,
    });
    useTargetCardSettlementRetirement({
      activeDismantleSettlement: state.activeDismantleSettlement,
      activeDismantleSettlementEventKey: inputs.activeDismantleSettlementEventKey,
      activeDismantleSettlementRetirementReason: inputs.activeDismantleSettlementRetirementReason,
      retiredDismantleSettlementIds: state.retiredDismantleSettlementIds,
      activeStealSettlement: state.activeStealSettlement,
      currentPrivateStealSettlementScope: inputs.currentPrivateStealSettlementScope,
      privateStealViewerSwitchPending: inputs.privateStealViewerSwitchPending,
      activeStealSettlementHasNewerH4Owner: inputs.activeStealSettlementHasNewerH4Owner,
      activeStealSettlementHasNewerDiscardTransition: inputs.activeStealSettlementHasNewerDiscardTransition,
      clientRootEventId: inputs.clientRootEventId,
      actionRevision: inputs.actionRevision,
      roomCode: inputs.roomCode,
      setActiveDismantleSettlementRef: state.setActiveDismantleSettlementRef,
      setActiveStealSettlementRef: state.setActiveStealSettlementRef,
    });
    useTargetCardSettlementVisibleRead({
      activeTargetCardSettlement,
      activeTargetCardSettlementEventId,
      activeTargetCardSettlementJourneySettled: Boolean(activeTargetCardSettlement?.journeySettled),
      activeTargetCardSettlementExiting: Boolean(activeTargetCardSettlement?.exiting),
      activeTargetCardSettlementOutcome: inputs.outcome,
      activeStealSettlementMustHide: inputs.activeStealSettlementMustHide,
      publicActivityKind: inputs.publicActivityKind,
      publicCardDisplayReady: inputs.publicCardDisplayReady,
      publicH4Owner: inputs.publicH4Owner,
      retaliationSettlementH4Active: inputs.retaliationSettlementH4Active,
      roomCode: inputs.roomCode,
      roomStatus: inputs.roomStatus,
      stealSettlementCandidate: inputs.stealSettlementCandidate,
      publicInteractionAccessibleLabel: inputs.publicInteractionAccessibleLabel,
      setActiveDismantleSettlementRef: state.setActiveDismantleSettlementRef,
      setActiveStealSettlementRef: state.setActiveStealSettlementRef,
    });
    useDismantleSettlementFade({
      activeDismantleSettlement: state.activeDismantleSettlement,
      retiredDismantleSettlementIds: state.retiredDismantleSettlementIds,
      setActiveDismantleSettlementRef: state.setActiveDismantleSettlementRef,
    });
    useAcquisitionSettlementFade({
      activeStealSettlement: state.activeStealSettlement,
      setActiveStealSettlementRef: state.setActiveStealSettlementRef,
    });
    current = { state, activeTargetCardSettlement };
    return React.createElement("output", { "data-event-id": activeTargetCardSettlement?.eventId ?? "" });
  }
  const tree = () => strictMode ? React.createElement(React.StrictMode, null, React.createElement(Probe)) : React.createElement(Probe);
  act(() => { root = TestRenderer.create(tree(), strictMode ? { unstable_strictMode: true } : undefined); });
  return {
    environment,
    get current() { return current; },
    setDismantle(next) { act(() => current.state.setActiveDismantleSettlement(next)); },
    setSteal(next) { act(() => current.state.setActiveStealSettlement(next)); },
    update(next) {
      Object.assign(inputs, next);
      act(() => root.update(tree()));
    },
    close() { act(() => root.unmount()); },
  };
}

function dismantleState(patch = {}) {
  return {
    eventId: "result-event", roomCode: "ROOM", rootEventId: "root-event", actionRevision: "revision-1",
    turnSeat: 0, sourceSeat: 0, publicSequence: 12, exiting: false, journeySettled: true, h4VisibleSinceMs: null,
    ...patch,
  };
}

function acquisitionState(patch = {}) {
  return {
    eventId: "result-event", roomCode: "ROOM", rootEventId: "root-event", actionRevision: "revision-1",
    exiting: false, journeySettled: true, h4VisibleSinceMs: null,
    ...patch,
  };
}

test("Dismantle read waits for the exact event/outcome, two visible frames and unblocked H4, then preserves the 3s read and retirement fade", () => {
  const lifecycle = renderTargetCardProbe();
  const env = lifecycle.environment;
  const copy = visibleElement({
    publicH4EventId: "result-event", publicCardAnnouncementEventId: "result-event",
    publicCardResult: "DISMANTLE_RESOLVED", publicCardAnnouncementDelivery: "VISIBLE",
  });
  const display = visibleElement({ publicCardSettlementEventId: "different-event", publicCardSettlementOutcome: "STEAL_RESOLVED", publicCardReady: "true" });
  assert.equal(display.querySelector('[data-public-card-announcement="true"]'), null,
    "the real H4 is a sibling of the public card display, not its descendant");
  env.setSelector('[data-public-card-display="true"]', [display]);
  env.setSelector('[data-public-card-announcement="true"]', [copy]);
  let overlays = [visibleElement({}, { rect: { left: 110, top: 110, right: 190, bottom: 150, width: 80, height: 40 } })];
  env.setSelector(".public-activity-chip, .visible-countdown, .opponent-inspection-floating-shell, .card-details-panel, .hero-details-panel, .card-pool-target-stage", overlays);
  try {
    lifecycle.setDismantle(dismantleState());
    env.stepFrame(0);
    env.stepFrame(16);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.h4VisibleSinceMs, null, "a different event cannot start the read");
    display.dataset.publicCardSettlementEventId = "result-event";
    env.stepFrame(32);
    env.stepFrame(48);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.h4VisibleSinceMs, null, "a different outcome cannot start the read");
    display.dataset.publicCardSettlementOutcome = "DISMANTLE_RESOLVED";
    env.stepFrame(56);
    env.stepFrame(60);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.h4VisibleSinceMs, null, "an intersecting overlay blocks the read");
    overlays = [];
    env.setSelector(".public-activity-chip, .visible-countdown, .opponent-inspection-floating-shell, .card-details-panel, .hero-details-panel, .card-pool-target-stage", overlays);
    env.stepFrame(64);
    env.stepFrame(80);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.h4VisibleSinceMs, 80, "the exact visible result starts after two stable frames");
    env.stepFrame(3_079);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.exiting, false, "the full 3s read remains available");
    env.stepFrame(3_080);
    assert.equal(lifecycle.current.state.activeDismantleSettlement.exiting, true);
    assert.equal(env.timers.size, 1, "the original separate fade timer is retained");
    env.advanceTimers(150);
    assert.equal(lifecycle.current.state.activeDismantleSettlement, null);
    assert.equal(lifecycle.current.state.retiredDismantleSettlementIds.current.size, 1, "the exact settlement identity is retired before clearing");
  } finally {
    lifecycle.close();
    env.restore();
  }
});

test("ordinary concealed Steal retires after the exact placed result completes its visible 3s read", () => {
  const lifecycle = renderTargetCardProbe({
    ...defaultInputs(),
    outcome: "STEAL_RESOLVED",
    stealSettlementCandidate: cardAcquisitionCandidate({ acquisitionKind: "STEAL", sourceZone: "hand" }),
  });
  const env = lifecycle.environment;
  const copy = visibleElement({
    publicH4EventId: "result-event", publicCardAnnouncementEventId: "result-event",
    publicCardAnnouncementDelivery: "VISIBLE",
  });
  const duplicate = visibleElement({ ...copy.dataset });
  const wrongCopy = visibleElement({
    publicH4EventId: "other-event", publicCardAnnouncementEventId: "other-event",
    publicCardResult: "STEAL_RESOLVED", publicCardAnnouncementDelivery: "VISIBLE",
  });
  const outcomeMismatch = visibleElement({
    publicH4EventId: "result-event", publicCardAnnouncementEventId: "result-event",
    publicCardResult: "DISMANTLE_RESOLVED", publicCardAnnouncementDelivery: "VISIBLE",
  });
  const display = visibleElement({ publicCardSettlementEventId: "result-event", publicCardSettlementOutcome: "STEAL_RESOLVED", publicCardReady: "true" });
  const resultCard = visibleElement({ publicResultEventId: "result-event", publicResultLayout: "placed", publicResultCardId: "private-card" });
  assert.equal(display.querySelector('[data-public-card-announcement="true"]'), null,
    "the real H4 is a sibling of the public card display, not its descendant");
  env.setSelector('[data-public-card-display="true"]', [display]);
  env.setSelector('[data-public-card-announcement="true"]', [wrongCopy]);
  env.setSelector("[data-public-result-event-id]", [resultCard]);
  env.setSelector(".public-activity-chip, .visible-countdown, .opponent-inspection-floating-shell, .card-details-panel, .hero-details-panel, .card-pool-target-stage", []);
  try {
    lifecycle.setSteal(acquisitionState({ journeySettled: true }));
    env.stepFrame(0);
    env.stepFrame(16);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "a different H4 event cannot start the read");
    env.setSelector('[data-public-card-announcement="true"]', [outcomeMismatch]);
    env.stepFrame(32);
    env.stepFrame(48);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "an explicit conflicting outcome fails closed");
    env.setSelector('[data-public-card-announcement="true"]', [copy, duplicate]);
    env.stepFrame(56);
    env.stepFrame(60);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "ambiguous exact-event H4 copies fail closed");
    env.setSelector('[data-public-card-announcement="true"]', [copy]);
    env.stepFrame(64);
    env.stepFrame(80);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, 80,
      "a unique visible sibling H4 with the exact event starts the read when its optional outcome marker is absent");
    env.stepFrame(3_079);
    assert.equal(lifecycle.current.state.activeStealSettlement.exiting, false, "the complete 3s visible read remains available");
    env.stepFrame(3_080);
    assert.equal(lifecycle.current.state.activeStealSettlement.exiting, true, "the exact settlement exits after its 3s visible read");
    assert.equal(env.timers.size, 1, "the existing fade owns the final retirement interval");
    env.advanceTimers(150);
    assert.equal(lifecycle.current.state.activeStealSettlement, null, "the acquisition presentation retires without a room refresh");
  } finally {
    lifecycle.close();
    env.restore();
  }
});

test("Retaliation read rejects the wrong H4 owner, label and unplaced private result, resets when hidden, and cleans up under StrictMode", () => {
  const lifecycle = renderTargetCardProbe({
    ...defaultInputs(),
    outcome: "RETALIATION_RESOLVED",
    retaliationSettlementH4Active: true,
    publicH4Owner: { eventId: "result-event", owner: "ExpectedH4Owner" },
    publicInteractionAccessibleLabel: "Verified Retaliation result",
    stealSettlementCandidate: cardAcquisitionCandidate({ acquisitionKind: "RETALIATION" }),
  }, { strictMode: true });
  const env = lifecycle.environment;
  const copy = visibleElement({ publicH4EventId: "result-event", publicH4Owner: "WrongH4Owner", publicCardAnnouncementDelivery: "VISIBLE" }, { label: "Wrong narration" });
  const resultCard = visibleElement({ publicResultEventId: "result-event", publicResultLayout: "blocked", publicResultCardId: "private-card" });
  env.setSelector("[data-public-h4-event-id]", [copy]);
  env.setSelector("[data-public-result-event-id]", [resultCard]);
  env.setSelector('[data-public-card-display="true"]', []);
  env.setSelector(".public-activity-chip, .visible-countdown, .opponent-inspection-floating-shell, .card-details-panel, .hero-details-panel, .card-pool-target-stage", []);
  try {
    lifecycle.setSteal(acquisitionState());
    env.stepFrame(0);
    env.stepFrame(16);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "wrong owner and label fail closed");
    copy.dataset.publicH4Owner = "ExpectedH4Owner";
    lifecycle.update({ publicH4Owner: { eventId: "result-event", owner: "ExpectedH4Owner" } });
    env.stepFrame(32);
    env.stepFrame(48);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "wrong accessible copy still fails closed");
    copy.getAttribute = (name) => name === "aria-label" ? "Verified Retaliation result" : null;
    resultCard.dataset.publicResultLayout = "placed";
    lifecycle.update({ publicInteractionAccessibleLabel: "Verified Retaliation result", publicH4Owner: { eventId: "result-event", owner: "OtherOwner" } });
    lifecycle.update({ publicH4Owner: { eventId: "result-event", owner: "ExpectedH4Owner" } });
    env.stepFrame(64);
    env.stepFrame(80);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, 80, "exact H4 and placed result card start the read");
    globalThis.document.visibilityState = "hidden";
    env.dispatch("visibilitychange");
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, null, "hidden tab resets accumulated visible read");
    globalThis.document.visibilityState = "visible";
    env.dispatch("visibilitychange");
    env.stepFrame(5_000);
    env.stepFrame(5_016);
    assert.equal(lifecycle.current.state.activeStealSettlement.h4VisibleSinceMs, 5_016, "read restarts after the tab becomes visible");
    assert.equal(env.listeners.get("visibilitychange").size, 1);
  } finally {
    lifecycle.close();
    assert.equal(env.frames.size, 0, "unmount cancels the pending read frame");
    assert.equal(env.listeners.get("visibilitychange").size, 0, "unmount removes the visibility listener");
    env.restore();
  }
});

test("Retaliation journey observer admits only the exact visible H4 owner and disconnects on cleanup", () => {
  const lifecycle = renderTargetCardProbe({
    ...defaultInputs(),
    outcome: "RETALIATION_RESOLVED",
    publicH4Owner: { eventId: "result-event", owner: "ExpectedH4Owner" },
    retaliationSettlementH4Active: true,
    stealSettlementCandidate: cardAcquisitionCandidate({ acquisitionKind: "RETALIATION" }),
  });
  const env = lifecycle.environment;
  const copy = visibleElement({ publicH4EventId: "result-event", publicH4Owner: "WrongH4Owner", publicCardAnnouncementDelivery: "VISIBLE" });
  env.setSelector("[data-public-h4-event-id]", [copy]);
  try {
    lifecycle.setSteal(acquisitionState({ journeySettled: false }));
    const observer = env.observers.at(-1);
    assert.ok(observer && !observer.disconnected);
    assert.equal(lifecycle.current.state.activeStealSettlement.journeySettled, false, "wrong owner does not satisfy journey arrival");
    copy.dataset.publicH4Owner = "ExpectedH4Owner";
    observer.notify();
    assert.equal(lifecycle.current.state.activeStealSettlement.journeySettled, true, "visible matching H4 settles the committed journey");
    lifecycle.close();
    assert.equal(observer.disconnected, true, "observer is disconnected on unmount");
  } finally {
    env.restore();
  }
});

test("root replacement and action revision changes retire the active acquisition state", () => {
  for (const changed of [{ clientRootEventId: "new-root" }, { actionRevision: "revision-2" }]) {
    const lifecycle = renderTargetCardProbe();
    const env = lifecycle.environment;
    try {
      lifecycle.setSteal(acquisitionState());
      assert.equal(lifecycle.current.state.activeStealSettlement?.eventId, "result-event");
      lifecycle.update(changed);
      assert.equal(lifecycle.current.state.activeStealSettlement, null, "superseded identity is retired before it can continue reading");
    } finally {
      lifecycle.close();
      env.restore();
    }
  }
});

function privateResult({ eligibleUntil = 1_000 } = {}) {
  return {
    semantics: "PRIVATE_PROVEN", roomCode: "ROOM", viewerId: "source", role: "TAKER",
    settlementEventId: "result-event", rootEventId: "root-event", rootResolutionId: "resolution-1",
    sourceId: "source", targetId: "target", acquisitionKind: "STEAL", sourceZone: "hand",
    physicalCardId: "private-physical-card", committedAt: 100, eligibleUntil, transferId: "private-transfer",
    card: { id: "private-physical-card", kind: "Peach" },
  };
}

function validPrivateSettlementInputs(overrides = {}) {
  const result = privateResult();
  const action = {
    semantics: "PROVEN", eventId: "result-event", rootEventId: "root-event", rootResolutionId: "resolution-1",
    sourceId: "source", targetId: "target", sourceZone: "hand", outcome: "STEAL_RESOLVED",
    acquisitionKind: "STEAL", providerId: "steal_card",
  };
  return {
    ...defaultInputs(),
    activePrivateStealParticipantResult: result,
    currentPrivateStealSettlementScope: privateStealParticipantScope(result),
    cardAcquisitionSettlements: [action],
    timeline: [
      { type: "card", id: "root-event", player: "SOURCE", target: "TARGET", action: "play", resolutionId: "resolution-1", card: { id: "steal-root-card", kind: "Steal" } },
      { type: "message", id: "result-event", message: "Steal resolves", finalResult: true, resolutionId: "resolution-1", publicStealSettlement: { semantics: "PROVEN", rootEventId: "root-event", rootResolutionId: "resolution-1", sourceId: "source", targetId: "target", sourceZone: "hand" } },
    ],
    stealSettlementCandidate: cardAcquisitionCandidate(),
    ...overrides,
  };
}

test("private reactivation requires a current exact public proof and scope replacement retires only revoked owners", () => {
  const lifecycle = renderTargetCardProbe(validPrivateSettlementInputs());
  const env = lifecycle.environment;
  try {
    assert.equal(lifecycle.current.state.activeStealSettlement?.eventId, "result-event");
    assert.ok(lifecycle.current.state.activeStealSettlement.privateResultScope);
    assert.equal("physicalCardId" in lifecycle.current.state.activeStealSettlement, false, "private identity is not copied into public settlement state");
    const originalScope = lifecycle.current.state.activeStealSettlement.privateResultScope;
    lifecycle.update({ currentPrivateStealSettlementScope: "replacement-unseen-scope" });
    assert.equal(lifecycle.current.state.activeStealSettlement?.privateResultScope, originalScope, "an unseen replacement scope does not revoke the active owner");
    lifecycle.update({ currentPrivateStealSettlementScope: null });
    assert.equal(lifecycle.current.state.activeStealSettlement, null, "a missing replacement scope revokes the prior private owner");
  } finally {
    lifecycle.close();
    env.restore();
  }

  for (const invalid of [
    validPrivateSettlementInputs({ serverNow: 1_001 }),
    validPrivateSettlementInputs({ cardAcquisitionSettlements: [{ ...validPrivateSettlementInputs().cardAcquisitionSettlements[0], rootEventId: "wrong-root" }] }),
    validPrivateSettlementInputs({ activePrivateStealParticipantResult: { ...privateResult(), viewerId: "another-viewer" } }),
    validPrivateSettlementInputs({ roomCode: "ANOTHER-ROOM" }),
  ]) {
    const rejected = renderTargetCardProbe(invalid);
    try {
      assert.equal(rejected.current.state.activeStealSettlement, null, "expired or mismatched private proof cannot reactivate the settlement");
    } finally {
      rejected.close();
      rejected.environment.restore();
    }
  }
});
