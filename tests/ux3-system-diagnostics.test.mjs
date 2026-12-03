import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import {
  Countdown,
  GameSystemMenu,
  PrivateDrawCountdown,
  StageSystemCluster,
  TraceDownloadControl,
} from "../app/components/game/game-system-controls.tsx";
import { derivePaceJourneyDiagnostics } from "../app/presentation/diagnostics/pace-journey-diagnostics.ts";
import {
  beginAttackDodgeUxTraceSession,
  exportAttackDodgeUxTrace,
  stopAttackDodgeUxTrace,
} from "../app/attack-dodge-ux-trace.ts";
import {
  usePublicPresentationTrace,
  usePublicPresentationTraceSampleRef,
} from "../app/presentation/diagnostics/use-public-presentation-trace.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

function preserveGlobals(keys) {
  const previous = Object.fromEntries(keys.map((key) => [key, globalThis[key]]));
  return () => {
    for (const key of keys) {
      if (previous[key] === undefined) delete globalThis[key];
      else globalThis[key] = previous[key];
    }
  };
}

function paceInput(overrides = {}) {
  return {
    scope: { roomCode: "ROOM1", viewerId: "viewer-1", sessionEpoch: 3 },
    action: null,
    pendingClaims: [],
    actionClaims: [],
    currentAction: { kind: "turn" },
    selectedCardPresent: false,
    activeEvent: null,
    queuedEventIds: [],
    cursor: null,
    obligations: [],
    seenEventIds: new Set(),
    presentedEventIds: new Set(),
    route: null,
    targetPreviewRequested: false,
    opponentInspectionRequested: false,
    expandedOpponentRequested: false,
    inspectorDeferred: false,
    groupPreviewRequested: false,
    targetCardPickerModal: false,
    currentJourneyHasPriority: false,
    rootActionTemporarilyBlocked: false,
    blockerReason: "none",
    publicDisplayEnabled: true,
    parkScopeKey: "park-1",
    park: {
      scopeKey: "park-1",
      result: "accepted",
      reason: "ready",
      ownerKind: "journey",
      exactRetirementScheduled: false,
      journeyReportAccepted: true,
    },
    ...overrides,
  };
}

test("Countdown preserves deadline, 250ms sampling, visibility, suppression and private draw key lifecycle", async () => {
  const restore = preserveGlobals(["window", "IS_REACT_ACT_ENVIRONMENT"]);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const originalNow = Date.now;
  let now = 1_000;
  let nextTimer = 0;
  const intervals = new Map();
  const cleared = [];
  globalThis.window = {
    setInterval(callback, delay) {
      const id = ++nextTimer;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) {
      cleared.push(id);
      intervals.delete(id);
    },
  };
  Date.now = () => now;
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Countdown, {
        durationMs: 9_000,
        deadline: 5_500,
        visibleAt: 1_200,
        label: "Continuing in",
        responseTimer: true,
      }));
    });
    assert.equal(renderer.toJSON(), null, "the response countdown remains hidden before visibleAt");
    assert.deepEqual([...intervals.values()].map((timer) => timer.delay), [250]);

    now = 2_000;
    await act(async () => intervals.get(1).callback());
    const responseTimer = renderer.root.findByProps({ role: "timer" });
    assert.equal(responseTimer.props["aria-label"], "Response Time 4 seconds");
    assert.equal(responseTimer.props["data-countdown-urgency"], "critical");

    await act(async () => renderer.update(React.createElement(Countdown, {
      durationMs: 9_000,
      deadline: 5_500,
      visibleAt: 1_200,
      label: "Continuing in",
      suppressed: true,
    })));
    assert.equal(renderer.toJSON(), null, "suppressed timers remain absent");
    assert.equal(intervals.size, 1, "suppression does not change the original timing effect");
    await act(async () => renderer.unmount());
    assert.deepEqual(cleared, [1]);

    now = 10_000;
    let privateRenderer;
    await act(async () => {
      privateRenderer = TestRenderer.create(React.createElement(PrivateDrawCountdown, {
        cards: [{ id: "physical-a" }],
        visible: true,
        deadline: 0,
        seat: null,
        durationMs: 2_000,
      }));
    });
    assert.equal(privateRenderer.root.findByProps({ role: "timer" }).props["aria-label"], "Cards close in 2 seconds");
    await act(async () => privateRenderer.update(React.createElement(PrivateDrawCountdown, {
      cards: [{ id: "physical-b" }],
      visible: true,
      deadline: 0,
      seat: null,
      durationMs: 2_000,
    })));
    assert.equal(cleared.at(-1), 2, "a physical-card key change cleans up the prior timer");
    assert.equal(intervals.size, 1, "the new card owns one replacement timer");
    await act(async () => privateRenderer.update(React.createElement(PrivateDrawCountdown, {
      cards: [{ id: "physical-b" }],
      visible: true,
      deadline: 0,
      seat: { kind: "response" },
      durationMs: 2_000,
    })));
    assert.equal(privateRenderer.toJSON(), null, "response/harvest seats suppress the private-draw timer");
    await act(async () => privateRenderer.unmount());
  } finally {
    Date.now = originalNow;
    restore();
  }
});

test("system menu retains focus escape, confirm-exit, ordered messages and countdown slots", async () => {
  const restore = preserveGlobals(["window", "IS_REACT_ACT_ENVIRONMENT"]);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let confirmResult = false;
  globalThis.window = { confirm: () => confirmResult };
  let leaves = 0;
  let toggles = 0;
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(GameSystemMenu, {
        onLeave: () => { leaves += 1; },
        messages: [{ id: "m1", message: "First message" }, { id: "m2", message: "Second message" }],
        messagesCollapsed: false,
        onToggleMessages: () => { toggles += 1; },
      }));
    });
    const actions = renderer.root.findByProps({ id: "stage-system-menu-actions" });
    assert.equal(actions.props.hidden, true);
    await act(async () => renderer.root.findByProps({ "aria-label": "System menu" }).props.onClick());
    assert.equal(actions.props.hidden, false);
    const messageList = renderer.root.findByProps({ id: "stage-system-game-messages-list" });
    assert.deepEqual(messageList.findAllByType("p").map((entry) => entry.findByType("span").children.join("")), ["First message", "Second message"]);
    await act(async () => renderer.root.findByProps({ className: "stage-system-game-messages-toggle" }).props.onClick());
    assert.equal(toggles, 1);
    assert.equal(renderer.root.findByProps({ className: "stage-system-game-messages-list" }).props["aria-live"], "polite");

    const exitButton = renderer.root.findByProps({ className: "stage-system-exit" });
    await act(async () => exitButton.props.onKeyDown({ key: "Escape" }));
    assert.equal(renderer.root.findByProps({ "aria-label": "System menu" }).props["aria-expanded"], false);
    await act(async () => renderer.root.findByProps({ "aria-label": "System menu" }).props.onClick());
    await act(async () => renderer.root.findByProps({ className: "stage-system-exit" }).props.onClick());
    assert.equal(leaves, 0, "declining confirmation does not leave the game");
    confirmResult = true;
    await act(async () => renderer.root.findByProps({ className: "stage-system-exit" }).props.onClick());
    assert.equal(leaves, 1, "only confirmed exit invokes the existing leave callback");

    let cluster;
    await act(async () => {
      cluster = TestRenderer.create(React.createElement(StageSystemCluster, {
        publicResponseTimerPending: true,
        eventTimer: React.createElement("span", { id: "event-timer" }),
        responseTimer: React.createElement("span", { id: "response-timer" }),
      }));
    });
    assert.equal(cluster.root.findByProps({ className: "stage-system-cluster" }).props["data-public-response-timer-pending"], "true");
    assert.deepEqual(cluster.root.findAllByType("span").map((item) => item.props.id), ["event-timer", "response-timer"]);
    await act(async () => cluster.unmount());
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    restore();
  }
});

test("trace download keeps the generated fallback and revokes its object URL on unmount", async () => {
  const restore = preserveGlobals(["document", "IS_REACT_ACT_ENVIRONMENT"]);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  const created = [];
  const revoked = [];
  let clicked = 0;
  let removed = 0;
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: () => { created.push("blob:trace-1"); return "blob:trace-1"; } });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: (url) => revoked.push(url) });
  globalThis.document = {
    body: { append() {} },
    createElement: () => ({ click() { clicked += 1; }, remove() { removed += 1; } }),
  };
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(TraceDownloadControl, {
        buttonClassName: "trace-button",
        fallbackClassName: "trace-fallback",
      }));
    });
    await act(async () => renderer.root.findByProps({ className: "trace-button" }).props.onClick());
    assert.deepEqual(created, ["blob:trace-1"]);
    assert.equal(clicked, 1);
    assert.equal(removed, 1);
    const fallback = renderer.root.findByProps({ className: "trace-fallback" });
    assert.equal(fallback.props.href, "blob:trace-1");
    assert.match(fallback.props.download, /^wtk-game-ux-trace-.*\.json$/);
    assert.equal(renderer.root.findByProps({ role: "status" }).children.join(""), "Download requested. If it did not appear, tap Save trace file below.");
    await act(async () => renderer.unmount());
    assert.deepEqual(revoked, ["blob:trace-1"]);
  } finally {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: oldCreate });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: oldRevoke });
    restore();
  }
});

class FakeElement {
  constructor({ className = "", attributes = {}, dataset = {}, rect = { left: 0, top: 0, width: 100, height: 40 }, parent = null } = {}) {
    this.tagName = "DIV";
    this.className = className;
    this.attributes = new Map(Object.entries(attributes));
    this.dataset = dataset;
    this.rect = rect;
    this.parentElement = parent;
    this.isConnected = true;
  }
  getAttribute(name) {
    if (name === "class") return this.className || null;
    return this.attributes.get(name) ?? null;
  }
  matches(selector) {
    return selector.split(",").some((part) => {
      const value = part.trim();
      if (value === ".played-card") return this.className.split(/\s+/u).includes("played-card");
      if (value === ".active-table-reveal") return this.className.split(/\s+/u).includes("active-table-reveal");
      if (value === "[data-public-card-display]") return this.attributes.has("data-public-card-display");
      if (value === "[data-public-card-journey-event-id]") return this.attributes.has("data-public-card-journey-event-id");
      return false;
    });
  }
  closest(selector) {
    if (this.matches(selector)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }
  querySelector(selector) {
    if (selector === ".played-card") return this.face ?? null;
    return null;
  }
  querySelectorAll(selector) {
    return this.childrenForSelector?.(selector) ?? [];
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.rect;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  getClientRects() {
    return [this.getBoundingClientRect()];
  }
}

function installTraceBrowser() {
  const restore = preserveGlobals(["document", "window", "HTMLElement", "getComputedStyle", "IS_REACT_ACT_ENVIRONMENT"]);
  const values = new Map();
  const sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const intervals = new Map();
  const clearedIntervals = [];
  let intervalId = 0;
  const window = {
    sessionStorage,
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 3,
    visualViewport: { width: 390, height: 844, scale: 1 },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    setInterval(callback, delay) {
      const id = ++intervalId;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval(id) {
      clearedIntervals.push(id);
      intervals.delete(id);
    },
  };
  const shell = new FakeElement({ className: "game-shell" });
  const table = new FakeElement({ className: "play-table", attributes: { "data-seat-topology": "top-row" }, parent: shell });
  const stage = new FakeElement({ className: "interaction-stage", parent: shell });
  const author = new FakeElement({ className: "local-player-dock", attributes: { "data-player-anchor": "author-1" }, parent: shell });
  author.dataset.playerAnchor = "author-1";
  const privateHandRail = new FakeElement({
    className: "local-hand-rail",
    attributes: { "data-private-hand-card-id": "private-hand-secret", "data-player-anchor": "viewer-1" },
    parent: shell,
  });
  privateHandRail.dataset.playerAnchor = "viewer-1";
  const owner = new FakeElement({
    className: "public-card-display",
    attributes: {
      "data-public-card-display": "true",
      "data-public-card-renderer-kind": "attack-dodge-journey",
      "data-public-card-event-id": "root-event-1",
      "data-public-card-interaction-id": "interaction-1",
      "data-public-card-root-frame-id": "root-frame-1",
      "data-public-card-checkpoint-id": "checkpoint-1",
      "data-public-card-presentation-revision": "7",
      "data-public-card-root-event-id": "root-event-1",
      "data-public-card-id": "physical-card-1",
      "data-public-card-actor-id": "author-1",
    },
    dataset: {
      publicCardRendererKind: "attack-dodge-journey",
      publicCardEventId: "root-event-1",
      publicCardActorId: "author-1",
      publicCardMotion: "slide",
      publicCardInteractionId: "interaction-1",
      publicCardRootFrameId: "root-frame-1",
      publicCardCheckpointId: "checkpoint-1",
      publicCardPresentationRevision: "7",
      publicCardRootEventId: "root-event-1",
      publicCardId: "physical-card-1",
    },
    parent: shell,
  });
  const face = new FakeElement({ className: "played-card", rect: { left: 120, top: 220, width: 76, height: 108 }, parent: owner });
  const journey = new FakeElement({
    className: "public-card-journey-card",
    attributes: {
      "data-public-card-journey-event-id": "root-event-1",
      "data-public-card-journey-card-id": "physical-card-1",
      "data-public-card-journey-actor-id": "author-1",
      "data-public-card-journey-phase": "FULL",
      "data-public-card-journey-target-left": "300",
      "data-public-card-journey-target-top": "500",
      "data-public-card-journey-target-width": "48",
      "data-public-card-journey-target-height": "68",
      "data-private-hand-card-id": "private-hand-secret",
    },
    dataset: {
      publicCardJourneyEventId: "root-event-1",
      publicCardJourneyCardId: "physical-card-1",
      publicCardJourneyActorId: "author-1",
      publicCardJourneyPhase: "FULL",
      publicCardJourneyTargetLeft: "300",
      publicCardJourneyTargetTop: "500",
      publicCardJourneyTargetWidth: "48",
      publicCardJourneyTargetHeight: "68",
    },
    rect: { left: 120, top: 220, width: 76, height: 108 },
    parent: owner,
  });
  journey.face = face;
  const rootChildren = { owner, journey, table, stage, author, privateHandRail };
  shell.contains = (element) => {
    let current = element;
    while (current) {
      if (current === shell) return true;
      current = current.parentElement;
    }
    return false;
  };
  shell.querySelector = (selector) => ({
    ".play-table": table,
    ".interaction-stage": stage,
    ".public-card-display": owner,
  })[selector] ?? null;
  shell.querySelectorAll = (selector) => {
    if (selector.includes(".interaction-stage") && selector.includes(".visible-countdown")) return [stage, owner, journey, privateHandRail];
    if (selector.includes("data-public-card-journey-event-id")) return [journey];
    if (selector === ".public-zone-transition-layer") return [];
    if (selector === ".public-card-display") return [owner];
    if (selector === ".interaction-stage") return [stage];
    if (selector === ".play-table") return [table];
    if (selector === ".opponent-player-card") return [];
    if (selector === ".local-player-dock") return [author];
    if (selector === ".console-guidance") return [];
    if (selector === ".local-hand-rail") return [privateHandRail];
    if (selector === ".visible-countdown" || selector === ".public-activity-chip") return [];
    return [];
  };
  for (const element of Object.values(rootChildren)) element.childrenForSelector = shell.querySelectorAll;
  globalThis.window = window;
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    querySelector: (selector) => selector === ".game-shell" ? shell : null,
  };
  globalThis.HTMLElement = FakeElement;
  globalThis.getComputedStyle = () => ({ display: "block", visibility: "visible", opacity: "1", zIndex: "auto" });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  return { restore, intervals, clearedIntervals };
}

test("disabled public trace installs no DOM sampler", async () => {
  const restore = preserveGlobals(["document", "window", "IS_REACT_ACT_ENVIRONMENT"]);
  let documentReads = 0;
  let timers = 0;
  globalThis.document = { querySelector() { documentReads += 1; return null; } };
  globalThis.window = { setInterval() { timers += 1; return 1; }, clearInterval() {} };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  function Probe() {
    const sampleRef = usePublicPresentationTraceSampleRef();
    usePublicPresentationTrace(null, "ROOM1", sampleRef);
    return null;
  }
  let renderer;
  try {
    await act(async () => { renderer = TestRenderer.create(React.createElement(Probe)); });
    assert.equal(documentReads, 0);
    assert.equal(timers, 0);
    await act(async () => renderer.unmount());
  } finally {
    restore();
  }
});

test("public trace records exact public identity and bounds while deduping and cleaning up", async () => {
  const browser = installTraceBrowser();
  const originalPerformanceNow = globalThis.performance.now;
  globalThis.performance.now = () => 500;
  let renderer;
  let sessionId;
  try {
    sessionId = beginAttackDodgeUxTraceSession();
    assert.ok(sessionId);
    const before = JSON.parse(exportAttackDodgeUxTrace()).entries.length;
    const snapshot = (viewerId) => JSON.stringify({
      presentation: {
        interaction: {
          interactionId: "interaction-1",
          rootFrameId: "root-frame-1",
          checkpointId: "checkpoint-1",
          presentationRevision: 7,
          stage: "RESPONSE",
          currentParticipantId: "target-1",
        },
        groupRootCardProof: {
          server: { semantics: "PROVEN", interactionId: "interaction-1", rootFrameId: "root-frame-1", rootEventId: "root-event-1", rootCardId: "physical-card-1", sourceId: "author-1" },
          client: { semantics: "PROVEN", interactionId: "interaction-1", rootFrameId: "root-frame-1", rootEventId: "root-event-1", rootCardId: "physical-card-1", sourceId: "author-1" },
        },
      },
      publicCardDisplay: {
        eventId: "root-event-1",
        publicCardId: "physical-card-1",
        publicActorId: "author-1",
        rootEventId: "root-event-1",
        rootCardId: "physical-card-1",
        actualAuthorId: "author-1",
        interactionId: "interaction-1",
        rootFrameId: "root-frame-1",
        checkpointId: "checkpoint-1",
        presentationRevision: 7,
        publicViewerId: viewerId,
        currentParticipantId: "target-1",
        semanticStage: "RESPONSE",
        phaseNotice: "Dodge response",
        rootCardKind: "Attack",
        candidateRendererKind: "attack-dodge-journey",
        candidateMotionType: "slide",
        settlementOutcome: "hit",
        responseEventId: "response-event-1",
      },
    });
    // eslint-disable-next-line react/prop-types
    function Probe({ json, roomCode }) {
      const sampleRef = usePublicPresentationTraceSampleRef();
      usePublicPresentationTrace(json, roomCode, sampleRef);
      return null;
    }
    await act(async () => { renderer = TestRenderer.create(React.createElement(Probe, { json: snapshot("viewer-1"), roomCode: "ROOM1" })); });
    assert.deepEqual([...browser.intervals.values()].map((timer) => timer.delay), [500]);
    const timer = [...browser.intervals.values()][0];
    let entries = JSON.parse(exportAttackDodgeUxTrace()).entries.slice(before);
    assert.equal(entries.filter((entry) => entry.stage === "presentation-dom").length, 1);
    await act(async () => timer.callback());
    await act(async () => timer.callback());

    entries = JSON.parse(exportAttackDodgeUxTrace()).entries.slice(before);
    let domEntries = entries.filter((entry) => entry.stage === "presentation-dom");
    assert.equal(domEntries.length, 2, "the first follow-up records the prior sample, then identical snapshots are signature-deduped");
    const dom = domEntries[0].data;
    assert.equal(dom.publicRootIdentity.comparison.serverProofMatchesInteraction.interactionId, true);
    assert.equal(dom.publicRootIdentity.comparison.clientProofMatchesServer.physicalCardId, true);
    assert.equal(dom.publicRootIdentity.comparison.presenterMatchesServer.actualAuthorId, true);
    assert.equal(dom.sameRootCounts.total, 1);
    assert.equal(dom.sameRootInstances[0].publicCardId, "physical-card-1");
    assert.equal(dom.sameRootInstances[0].publicActorId, "author-1");
    assert.equal(dom.sameRootInstances[0].sizeClass, "FULL");
    assert.deepEqual(dom.geometry.find((item) => item.kind === "hand-rail-bounds-only"), {
      kind: "hand-rail-bounds-only",
      playerId: "viewer-1",
      rect: { left: 0, top: 0, width: 100, height: 40, right: 100, bottom: 40 },
    });
    const serialized = JSON.stringify(domEntries);
    assert.equal(serialized.includes("private-hand-secret"), false, "unlisted private DOM attributes are not captured");

    await act(async () => renderer.update(React.createElement(Probe, { json: snapshot("viewer-2"), roomCode: "ROOM1" })));
    assert.equal(browser.clearedIntervals.length, 1, "snapshot change cleans up the previous sampler");
    assert.equal(browser.intervals.size, 1);
    entries = JSON.parse(exportAttackDodgeUxTrace()).entries.slice(before);
    domEntries = entries.filter((entry) => entry.stage === "presentation-dom");
    assert.equal(domEntries.length, 3, "the replacement effect emits one new viewer-scoped snapshot");
    assert.equal(domEntries.at(-1).data.layoutTransitionSample.viewerChanged, true,
      "the original sample ref carries viewer identity across effect replacement");

    await act(async () => renderer.unmount());
    assert.equal(browser.clearedIntervals.length, 2, "unmount clears the active 500ms sampler");
    assert.equal(browser.intervals.size, 0);
    const allNewTrace = JSON.stringify(JSON.parse(exportAttackDodgeUxTrace()).entries.slice(before));
    assert.equal(allNewTrace.includes("private-hand-secret"), false);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    if (sessionId) stopAttackDodgeUxTrace("test-complete");
    globalThis.performance.now = originalPerformanceNow;
    browser.restore();
  }
});

test("PACE journey diagnostics remain observational and return no commit or authorization decision", () => {
  const ready = derivePaceJourneyDiagnostics(paceInput());
  const blocked = derivePaceJourneyDiagnostics(paceInput({
    currentJourneyHasPriority: true,
    rootActionTemporarilyBlocked: true,
    blockerReason: "current-required-journey",
    targetPreviewRequested: true,
  }));
  assert.equal(ready.dom.rootBlocked, "false");
  assert.equal(blocked.dom.rootBlocked, "true");
  assert.equal(blocked.dom.foregroundPriority, "true");
  assert.equal(blocked.trace.blockerReason, "current-required-journey");
  assert.equal(Object.hasOwn(blocked, "allowed"), false);
  assert.equal(Object.hasOwn(blocked, "commit"), false);
  assert.match(read("../app/presentation/diagnostics/pace-journey-diagnostics.ts"), /export function derivePaceJourneyDiagnostics/);
  assert.match(read("../app/interaction/next-operation-commit-gate.ts"), /export function deriveNextOperationCommitGate/);
});
