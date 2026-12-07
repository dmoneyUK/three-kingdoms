import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PublicJudgementCardTransition,
  PublicJudgementOriginalReveal,
} from "../app/components/game/zones/judgement-transition-view.tsx";
import { PublicDiscardCardTransition } from "../app/components/game/zones/discard-transition-view.tsx";
import { PublicHandRevealCardTransition } from "../app/components/game/zones/hand-reveal-transition-view.tsx";
import { CardAcquisitionSettlementResultLayer } from "../app/components/game/zones/card-acquisition-result-view.tsx";
import { LocalPlayerDock } from "../app/components/game/local-player-dock.tsx";
import {
  markPrivateStealResultSeen,
  privateStealParticipantScope,
  privateStealResultWasSeen,
} from "../app/presentation/lifecycle/private-acquisition-seen.ts";
import {
  centerRelativeToTable,
  findAnchor,
  findEquipmentSlotAnchor,
  publicResultNominalCenter,
} from "../app/components/game/zones/zone-view-geometry.ts";

const pageSource = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
const judgementViewSource = readFileSync(new URL("../app/components/game/zones/judgement-transition-view.tsx", import.meta.url), "utf8");
const discardViewSource = readFileSync(new URL("../app/components/game/zones/discard-transition-view.tsx", import.meta.url), "utf8");
const handRevealViewSource = readFileSync(new URL("../app/components/game/zones/hand-reveal-transition-view.tsx", import.meta.url), "utf8");
const acquisitionResultViewSource = readFileSync(new URL("../app/components/game/zones/card-acquisition-result-view.tsx", import.meta.url), "utf8");
const concealedCardBackSource = readFileSync(new URL("../app/concealed-card-back.tsx", import.meta.url), "utf8");
const sequenceOverrideSource = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");
const privateAcquisitionSeenSource = readFileSync(new URL("../app/presentation/lifecycle/private-acquisition-seen.ts", import.meta.url), "utf8");
const acquisitionTypesSource = readFileSync(new URL("../app/presentation/projection/acquisition-types.ts", import.meta.url), "utf8");
const geometrySource = readFileSync(new URL("../app/components/game/zones/zone-view-geometry.ts", import.meta.url), "utf8");

const card = { id: "lightning-physical", kind: "Lightning", suit: "♠", rank: "2" };
const privateAcquisitionCard = { id: "synthetic-private-acquisition-face", kind: "Peach", suit: "♥", rank: "7" };
const publicEquipmentCard = { id: "synthetic-public-equipment-face", kind: "ZhugeCrossbow", suit: "♦", rank: "5" };
const event = {
  id: "judgement-event-original", type: "card", action: "activate", actorId: "source-player",
  card, publicSequence: 24, presentation: true,
};
const discardCards = [card, { id: "second-physical-card", kind: "Dodge", suit: "♥", rank: "3" }];
const discardEvent = { id: "public-discard-event", type: "cards", cards: discardCards };

function discardRoute(overrides = {}) {
  return {
    kind: "public-discard-transition", claimId: "discard-claim", eventId: discardEvent.id,
    scope: { roomCode: "ROOM", viewerId: "viewer", generation: "g1" },
    transitions: discardCards.map((item) => ({
      physicalCardId: item.id,
      from: { zone: "HAND", ownerId: "source-player" },
      to: { zone: "DISCARD", ownerId: null },
    })),
    ...overrides,
  };
}

const handRevealEvent = { id: "public-hand-reveal-event", type: "card", action: "reveal", card };

function handRevealRoute(overrides = {}) {
  return {
    kind: "public-hand-reveal-transition", claimId: "hand-reveal-claim",
    scope: { roomCode: "ROOM", viewerId: "viewer", generation: "g1" },
    eventId: handRevealEvent.id, physicalCardId: card.id,
    sourcePlayerId: "source-player", destinationPlayerId: "target-player",
    ...overrides,
  };
}

function withMinimalZoneDom(run) {
  const originals = {
    window: globalThis.window,
    document: globalThis.document,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  const timers = new Map();
  const documentListenersAdded = [];
  const documentListenersRemoved = [];
  let nextTimerId = 1;
  globalThis.window = {
    innerWidth: 390,
    innerHeight: 844,
    setTimeout(callback) { const id = nextTimerId++; timers.set(id, callback); return id; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    visibilityState: "visible",
    hidden: false,
    querySelector: () => null,
    addEventListener: (name, callback) => documentListenersAdded.push([name, callback]),
    removeEventListener: (name, callback) => documentListenersRemoved.push([name, callback]),
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    return run({ timers, documentListenersAdded, documentListenersRemoved });
  } finally {
    if (originals.window === undefined) delete globalThis.window; else globalThis.window = originals.window;
    if (originals.document === undefined) delete globalThis.document; else globalThis.document = originals.document;
    if (originals.actEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = originals.actEnvironment;
  }
}

function revealRoute(overrides = {}) {
  return {
    kind: "judgement-reveal", claimedBy: "PublicJudgementCardReveal", claimId: "original-claim",
    scope: { roomCode: "ROOM", viewerId: "viewer", generation: "g1" },
    eventId: event.id, physicalCardId: card.id, publicSequence: 24,
    ...overrides,
  };
}

function zoneRoute(overrides = {}) {
  return {
    kind: "zone-transition", claimedBy: "PublicPhysicalCardTransition", claimId: "zone-claim",
    scope: { roomCode: "ROOM", viewerId: "viewer", generation: "g1" },
    eventId: event.id, physicalCardId: card.id, sourceEventId: event.id,
    ownerId: "target-player", destination: "DISCARD",
    from: { zone: "JUDGEMENT", ownerId: "target-player" },
    ...overrides,
  };
}

function makeBox({ className = "", dataset = {}, rect = { left: 20, top: 30, width: 390, height: 600 } } = {}) {
  return {
    className,
    dataset: { ...dataset },
    style: { setProperty() {} },
    offsetWidth: 108,
    offsetHeight: 156,
    clientWidth: rect.width,
    clientHeight: rect.height,
    clientLeft: 0,
    clientTop: 0,
    isConnected: true,
    getBoundingClientRect: () => ({ ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }),
    querySelector: () => null,
    querySelectorAll: () => [],
    contains: () => false,
    closest: () => null,
  };
}

function withMountedEnvironment(run) {
  const originals = {
    window: globalThis.window,
    document: globalThis.document,
    resizeObserver: globalThis.ResizeObserver,
    mutationObserver: globalThis.MutationObserver,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  const resizeObservers = [];
  const mutationObservers = [];
  const listenersAdded = [];
  const listenersRemoved = [];
  const cancelledFrames = [];
  const pendingFrames = new Map();
  let nextFrameId = 1;
  const table = makeBox({ className: "play-table" });
  const ownerAnchor = makeBox({ dataset: { playerAnchor: "target-player" } });
  ownerAnchor.closest = (selector) => selector === "[data-player-anchor]" ? ownerAnchor : null;
  const judgementAnchor = makeBox({ dataset: { judgementId: card.id }, rect: { left: 210, top: 240, width: 42, height: 62 } });
  judgementAnchor.closest = (selector) => selector === "[data-player-anchor]" ? ownerAnchor : null;
  const anchors = [
    makeBox({ dataset: { drawAnchor: "true" }, rect: { left: 40, top: 60, width: 20, height: 20 } }),
    judgementAnchor,
    makeBox({ dataset: { discardAnchor: "true" }, rect: { left: 350, top: 540, width: 20, height: 20 } }),
    ownerAnchor,
  ];
  const shell = makeBox({ className: "game-shell" });
  shell.querySelector = (selector) => selector === ".play-table" ? table : null;
  shell.querySelectorAll = (selector) => {
    if (selector === "[data-draw-anchor]") return anchors.filter((node) => node.dataset.drawAnchor);
    if (selector === "[data-judgement-id]") return anchors.filter((node) => node.dataset.judgementId);
    if (selector === "[data-discard-anchor]") return anchors.filter((node) => node.dataset.discardAnchor);
    if (selector === "[data-player-anchor]") return anchors.filter((node) => node.dataset.playerAnchor);
    if (selector === "[data-card-origin-anchor]") return [];
    return [];
  };
  table.closest = (selector) => selector === ".game-shell" ? shell : null;
  table.querySelectorAll = () => [];
  const visualViewportListeners = [];
  const visualViewport = {
    addEventListener: (name, callback) => visualViewportListeners.push([name, callback]),
    removeEventListener: (name, callback) => {
      const index = visualViewportListeners.findIndex(([currentName, currentCallback]) => currentName === name && currentCallback === callback);
      if (index >= 0) visualViewportListeners.splice(index, 1);
    },
  };
  globalThis.window = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport,
    requestAnimationFrame(callback) {
      const id = nextFrameId++;
      pendingFrames.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { cancelledFrames.push(id); pendingFrames.delete(id); },
    addEventListener: (name, callback) => listenersAdded.push([name, callback]),
    removeEventListener: (name, callback) => listenersRemoved.push([name, callback]),
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
  };
  globalThis.document = {
    body: makeBox(),
    visibilityState: "visible",
    querySelector: (selector) => selector === ".game-shell" ? shell : selector === ".play-table" ? table : null,
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.observed = []; this.disconnected = false; resizeObservers.push(this); }
    observe(node) { this.observed.push(node); }
    unobserve(node) { this.observed = this.observed.filter((item) => item !== node); }
    disconnect() { this.disconnected = true; }
  };
  globalThis.MutationObserver = class {
    constructor(callback) { this.callback = callback; this.disconnected = false; mutationObservers.push(this); }
    observe() {}
    disconnect() { this.disconnected = true; }
  };

  const nodes = [];
  const createNodeMock = (element) => {
    const node = makeBox({ className: element.props.className ?? "" });
    for (const [key, value] of Object.entries(element.props)) {
      if (!key.startsWith("data-")) continue;
      const datasetKey = key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      node.dataset[datasetKey] = value;
    }
    node.querySelector = (selector) => selector === ".played-card"
      ? nodes.find((candidate) => candidate.className.split(/\s+/).includes("played-card")) ?? null
      : null;
    node.closest = (selector) => selector === ".play-table" && node.className.includes("active-table-reveal")
      ? table
      : selector === ".game-shell" && node === table ? shell : null;
    nodes.push(node);
    return node;
  };
  try {
    return run({ resizeObservers, mutationObservers, listenersAdded, listenersRemoved, cancelledFrames, pendingFrames, visualViewportListeners, createNodeMock });
  } finally {
    if (originals.window === undefined) delete globalThis.window; else globalThis.window = originals.window;
    if (originals.document === undefined) delete globalThis.document; else globalThis.document = originals.document;
    if (originals.resizeObserver === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = originals.resizeObserver;
    if (originals.mutationObserver === undefined) delete globalThis.MutationObserver; else globalThis.MutationObserver = originals.mutationObserver;
    if (originals.actEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = originals.actEnvironment;
  }
}

function acquisitionFixture({ roomCode = "C3-SYNTHETIC-ROOM", viewerId = "taker-viewer", role = "TAKER", sourceZone = "hand", candidateHandFace = false } = {}) {
  const eventId = "synthetic-acquisition-event";
  const rootEventId = "synthetic-acquisition-root";
  const action = {
    eventId, rootEventId, acquisitionKind: "STEAL", sourceZone,
    ...(sourceZone === "equipment" ? { affectedCardFace: publicEquipmentCard } : {}),
    ...(sourceZone === "hand" && candidateHandFace ? { affectedCardFace: privateAcquisitionCard } : {}),
  };
  const candidate = { action, target: { name: "Synthetic Target" }, journeySettled: true };
  const participant = viewerId ? {
    semantics: "PRIVATE_PROVEN", roomCode, viewerId, role,
    settlementEventId: eventId, rootEventId, rootResolutionId: "synthetic-resolution",
    sourceId: "synthetic-source", targetId: "synthetic-target", acquisitionKind: "STEAL",
    sourceZone: "hand", physicalCardId: privateAcquisitionCard.id,
    committedAt: 1, eligibleUntil: Number.MAX_SAFE_INTEGER,
    ...(role === "TAKER" ? { transferId: "synthetic-transfer" } : {}),
    card: privateAcquisitionCard,
  } : null;
  return { roomCode, candidate, participant };
}

function withPrivateAcquisitionMountedEnvironment(run) {
  const originals = {
    window: globalThis.window,
    document: globalThis.document,
    resizeObserver: globalThis.ResizeObserver,
    actEnvironment: globalThis.IS_REACT_ACT_ENVIRONMENT,
  };
  const storage = new Map();
  const pendingFrames = new Map();
  const cancelledFrames = [];
  let nextFrameId = 1;
  const table = {
    clientWidth: 390, clientHeight: 600, offsetWidth: 390, offsetHeight: 600, clientLeft: 0, clientTop: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 600, width: 390, height: 600 }),
    querySelectorAll: () => [],
  };
  globalThis.window = {
    innerWidth: 390, innerHeight: 844,
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    requestAnimationFrame(callback) { const id = nextFrameId++; pendingFrames.set(id, callback); return id; },
    cancelAnimationFrame(id) { cancelledFrames.push(id); pendingFrames.delete(id); },
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
  };
  globalThis.document = {
    visibilityState: "visible",
    querySelector: () => null,
  };
  globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.disconnected = false; }
    observe() {}
    disconnect() { this.disconnected = true; }
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const createNodeMock = (element) => {
    const dataset = {};
    for (const [key, value] of Object.entries(element.props)) {
      if (key.startsWith("data-") && value !== undefined) {
        dataset[key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
      }
    }
    return {
      dataset,
      style: { visibility: "", left: "", top: "", width: "", height: "" },
      isConnected: true,
      getBoundingClientRect: () => ({ left: 20, top: 20, right: 110, bottom: 150, width: 90, height: 130 }),
      closest: (selector) => selector === ".play-table" && element.props.className?.includes("public-result-card") ? table : null,
    };
  };
  try {
    return run({ createNodeMock, storage, pendingFrames, cancelledFrames });
  } finally {
    if (originals.window === undefined) delete globalThis.window; else globalThis.window = originals.window;
    if (originals.document === undefined) delete globalThis.document; else globalThis.document = originals.document;
    if (originals.resizeObserver === undefined) delete globalThis.ResizeObserver; else globalThis.ResizeObserver = originals.resizeObserver;
    if (originals.actEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = originals.actEnvironment;
  }
}

test("GameRoom imports the actual extracted views and their owned helpers have one definition", () => {
  assert.match(pageSource, /from "\.\/zones\/judgement-transition-view"/);
  assert.match(pageSource, /<PublicJudgementOriginalReveal\b/);
  assert.match(pageSource, /<PublicJudgementCardTransition\b/);
  assert.match(pageSource, /from "\.\/zones\/discard-transition-view"/);
  assert.match(pageSource, /from "\.\/zones\/hand-reveal-transition-view"/);
  assert.match(pageSource, /<PublicDiscardCardTransition\b/);
  assert.match(pageSource, /<PublicHandRevealCardTransition\b/);
  assert.match(pageSource, /from "\.\/zones\/card-acquisition-result-view"/);
  assert.match(pageSource, /from "\.\.\/\.\.\/presentation\/lifecycle\/private-acquisition-seen"/);
  assert.match(pageSource, /from "\.\.\/\.\.\/presentation\/projection\/acquisition-types"/);
  assert.match(pageSource, /<CardAcquisitionSettlementResultLayer\b/);
  assert.match(pageSource, /<PublicSettlementCardResult\b/);
  assert.doesNotMatch(pageSource, /function (?:PublicDiscardCardTransition|PublicHandRevealCardTransition|publicResultNominalCenter|CardAcquisitionSettlementResultLayer|PublicSettlementCardResult|privateStealParticipantScope|privateStealResultWasSeen|markPrivateStealResultSeen)\b/);
  assert.doesNotMatch(pageSource, /function (?:PublicJudgementOriginalReveal|PublicJudgementCardTransition|measurePublicJudgementSafeCentre|observePublicJudgementSafeCentre|centerRelativeToTable|findAnchor|findEquipmentSlotAnchor)\b/);
  assert.match(judgementViewSource, /export function PublicJudgementOriginalReveal\b/);
  assert.match(judgementViewSource, /export function PublicJudgementCardTransition\b/);
  assert.match(discardViewSource, /export function PublicDiscardCardTransition\b/);
  assert.match(handRevealViewSource, /export function PublicHandRevealCardTransition\b/);
  assert.match(discardViewSource, /from "\.\/zone-view-geometry"/);
  assert.match(handRevealViewSource, /from "\.\/zone-view-geometry"/);
  assert.match(handRevealViewSource, /claimStart\(currentInputsRef\.current\.route\)/);
  assert.doesNotMatch(judgementViewSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(discardViewSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(handRevealViewSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.match(geometrySource, /export function publicResultNominalCenter\(table: HTMLElement\)/);
  assert.match(geometrySource, /export function findAnchor\b/);
  assert.match(geometrySource, /export function findEquipmentSlotAnchor\b/);
  assert.match(acquisitionResultViewSource, /export function CardAcquisitionSettlementResultLayer\b/);
  assert.match(acquisitionResultViewSource, /export function PublicSettlementCardResult\b/);
  assert.match(privateAcquisitionSeenSource, /const seenPrivateStealResultScopes = new Set<string>\(\)/);
  assert.match(privateAcquisitionSeenSource, /export function privateStealParticipantScope\b/);
  assert.match(privateAcquisitionSeenSource, /export function privateStealResultWasSeen\b/);
  assert.match(privateAcquisitionSeenSource, /export function markPrivateStealResultSeen\b/);
  assert.match(acquisitionTypesSource, /export type CardAcquisitionSettlementCandidate = \{/);
  assert.doesNotMatch(acquisitionResultViewSource, /from ["'][^"']*page(?:\.tsx)?["']/);
});

test("the actual Discard transition keeps every exact physical face and rejects a route with a missing card", () => {
  const route = discardRoute();
  const markup = renderToStaticMarkup(React.createElement(PublicDiscardCardTransition, {
    event: discardEvent, route, players: [], myTableIndex: 0, onPresented() {},
  }));
  assert.match(markup, /role="status" aria-label="Public discarded cards"/);
  for (const item of discardCards) {
    assert.match(markup, new RegExp(`data-public-zone-transition-card-id="${item.id}"`));
    assert.match(markup, new RegExp(`data-settlement-card-id="${item.id}"`));
    assert.match(markup, /class="active-table-reveal direct-discard public-discard-neutral"/);
  }
  assert.match(markup, /data-public-zone-transition-destination="DISCARD"/);
  assert.equal(renderToStaticMarkup(React.createElement(PublicDiscardCardTransition, {
    event: discardEvent,
    route: discardRoute({ transitions: [...route.transitions, { ...route.transitions[0], physicalCardId: "uncommitted-card" }] }),
    players: [], myTableIndex: 0, onPresented() {},
  })), "", "a route that names an absent physical face is withheld");
});

test("the actual Discard transition completes only after every exact animation and calls the claim once", () => withMinimalZoneDom(({ timers, documentListenersAdded, documentListenersRemoved }) => {
  const route = discardRoute();
  const presented = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PublicDiscardCardTransition, {
      event: discardEvent, route, players: [], myTableIndex: 0,
      onPresented: (nextRoute) => presented.push(nextRoute),
    }), { createNodeMock: () => null });
  });
  try {
    const first = renderer.root.findByProps({ "data-public-zone-transition-card-id": discardCards[0].id });
    const second = renderer.root.findByProps({ "data-public-zone-transition-card-id": discardCards[1].id });
    const target = {};
    act(() => first.props.onAnimationEnd({ target: {}, currentTarget: target, animationName: "revealedCardsToDiscard" }));
    act(() => first.props.onAnimationEnd({ target, currentTarget: target, animationName: "other" }));
    assert.deepEqual(presented, [], "unrelated target/name does not complete the entire group");
    act(() => first.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardsToDiscard" }));
    assert.deepEqual(presented, [], "one completed CardFace does not retire a multi-card claim");
    act(() => second.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardsToDiscard" }));
    act(() => second.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardsToDiscard" }));
    assert.deepEqual(presented, [route], "the exact claim retires only once when every card finishes");
  } finally {
    act(() => renderer.unmount());
  }
  assert.equal(timers.size, 0, "the bounded fallback timer is cleared on unmount");
  assert.deepEqual(documentListenersRemoved, documentListenersAdded, "the visibility listener is removed");
}));

test("the actual Hand Reveal keeps its exact public CardFace, accessibility contract and once-only animation completion", () => withMinimalZoneDom(() => {
  const route = handRevealRoute();
  const markup = renderToStaticMarkup(React.createElement(PublicHandRevealCardTransition, {
    event: handRevealEvent, route, players: [], myTableIndex: 0,
    claimStart: () => true, onPresented() {},
  }));
  assert.match(markup, /role="status" aria-label="Publicly revealed card transferred to hand"/);
  assert.match(markup, /class="active-table-reveal public-hand-transfer public-hand-transfer-preflight"/);
  assert.match(markup, /data-public-zone-transition-event-id="public-hand-reveal-event"/);
  assert.match(markup, /data-public-zone-transition-card-id="lightning-physical"/);
  assert.match(markup, /data-public-zone-transition-destination="HAND"/);
  assert.match(markup, /data-settlement-card-id="lightning-physical"/);

  const presented = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PublicHandRevealCardTransition, {
      event: handRevealEvent, route, players: [], myTableIndex: 0,
      claimStart: () => true,
      onPresented: (nextRoute) => presented.push(nextRoute),
    }), { createNodeMock: () => null });
  });
  try {
    const reveal = renderer.root.findByProps({ "data-public-zone-transition-destination": "HAND" });
    const target = {};
    act(() => reveal.props.onAnimationEnd({ target: {}, currentTarget: target, animationName: "revealedCardToHand" }));
    assert.deepEqual(presented, [], "an unrelated DOM target cannot retire the route");
    act(() => reveal.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardsToDiscard" }));
    assert.deepEqual(presented, [], "a different transition animation cannot retire the route");
    act(() => reveal.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardToHand" }));
    act(() => reveal.props.onAnimationEnd({ target, currentTarget: target, animationName: "revealedCardToHand" }));
    assert.deepEqual(presented, [route], "the matching physical-card animation completes once");
  } finally {
    act(() => renderer.unmount());
  }
}));

test("the shared nominal result centre fails closed when the table has no measured public seat", () => withMinimalZoneDom(() => {
  assert.equal(publicResultNominalCenter(makeBox()), null,
    "missing public seat geometry does not fabricate a nominal card centre");
}));

test("the actual original and replacement Judgement reveals retain exact claim, event, card, and accessible identity", () => {
  const original = renderToStaticMarkup(React.createElement(PublicJudgementOriginalReveal, { event, route: revealRoute() }));
  assert.match(original, /role="status" aria-label="Public Judgement card revealed"/);
  assert.match(original, /data-public-card-owner="PublicJudgementCardReveal"/);
  assert.match(original, /data-public-judgement-reveal-event-id="judgement-event-original"/);
  assert.match(original, /data-public-judgement-reveal-card-id="lightning-physical"/);
  assert.match(original, /data-public-judgement-reveal-sequence="24"/);
  assert.match(original, /data-settlement-card-id="lightning-physical"/);

  const replacementEvent = { ...event, id: "judgement-event-replacement", card: { ...card, id: "replacement-lightning" }, publicSequence: 25 };
  const replacement = renderToStaticMarkup(React.createElement(PublicJudgementOriginalReveal, {
    event: replacementEvent,
    route: revealRoute({ claimId: "replacement-claim", eventId: replacementEvent.id, physicalCardId: replacementEvent.card.id, publicSequence: 25 }),
  }));
  assert.match(replacement, /data-public-judgement-reveal-event-id="judgement-event-replacement"/);
  assert.match(replacement, /data-public-judgement-reveal-card-id="replacement-lightning"/);
  assert.match(replacement, /data-public-judgement-reveal-sequence="25"/);

  assert.equal(renderToStaticMarkup(React.createElement(PublicJudgementOriginalReveal, {
    event, route: revealRoute({ eventId: "different-event" }),
  })), "", "a route for a different committed event is hidden");
  assert.equal(renderToStaticMarkup(React.createElement(PublicJudgementOriginalReveal, {
    event, route: revealRoute({ physicalCardId: "different-physical-card" }),
  })), "", "a route for a different physical CardFace is hidden");
});

test("a committed zone transition renders the exact physical face and completes only its expected destination animation", () => withMountedEnvironment(({ createNodeMock }) => {
  const presented = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PublicJudgementCardTransition, {
      event, card, route: zoneRoute(), players: [], myTableIndex: 0,
      skipCentralRevealAfterPriorRead: false, onPresented: (route) => presented.push(route),
    }), { createNodeMock });
  });
  try {
    const reveal = renderer.root.findByProps({ "data-public-zone-transition-card-id": card.id });
    assert.match(reveal.props.className, /direct-discard public-discard-neutral/);
    assert.equal(reveal.props["data-settlement-event-id"], event.id);
    assert.equal(reveal.props["data-public-zone-transition-event-id"], event.id);
    assert.equal(reveal.props["data-public-zone-transition-destination"], "DISCARD");
    assert.ok(renderer.root.findByProps({ "data-settlement-card-id": card.id }), "the exact physical CardFace is rendered");

    const currentTarget = {};
    act(() => reveal.props.onAnimationEnd({ target: {}, currentTarget, animationName: "revealedCardsToDiscard" }));
    act(() => reveal.props.onAnimationEnd({ target: currentTarget, currentTarget, animationName: "judgementCardToZone" }));
    assert.equal(presented.length, 0, "unrelated targets and animation names do not complete the claim");
    act(() => reveal.props.onAnimationEnd({ target: currentTarget, currentTarget, animationName: "revealedCardsToDiscard" }));
    assert.deepEqual(presented, [zoneRoute()]);
  } finally {
    act(() => renderer.unmount());
  }
}));

test("a prior committed reveal suppresses a duplicate centre face and retires the exact claim once attached", () => withMountedEnvironment(({ createNodeMock }) => {
  const presented = [];
  const route = zoneRoute({
    claimId: "prior-reveal-claim", destination: "JUDGEMENT",
    from: { zone: "HAND", ownerId: "source-player" }, ownerId: "target-player",
  });
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PublicJudgementCardTransition, {
      event, card, route, players: [], myTableIndex: 0,
      skipCentralRevealAfterPriorRead: true, onPresented: (nextRoute) => presented.push(nextRoute),
    }), { createNodeMock });
  });
  try {
    assert.equal(renderer.toJSON(), null, "the already-viewed physical card is not shown a second time");
    assert.deepEqual(presented, [route], "the exact transition claim is retired after its destination is attached");
  } finally {
    act(() => renderer.unmount());
  }
}));

test("Judgement observers, resize listeners, and scheduled frames are cleaned up on unmount", () => withMountedEnvironment((environment) => {
  const { createNodeMock, resizeObservers, mutationObservers, listenersAdded, listenersRemoved, cancelledFrames, pendingFrames, visualViewportListeners } = environment;
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(PublicJudgementOriginalReveal, { event, route: revealRoute() }), { createNodeMock });
  });
  assert.equal(resizeObservers.length, 1);
  assert.equal(mutationObservers.length, 1);
  assert.ok(pendingFrames.size > 0, "the original observer schedule is pending before cleanup");
  assert.ok(listenersAdded.some(([name]) => name === "resize"));

  act(() => renderer.unmount());

  assert.ok(resizeObservers.every((observer) => observer.disconnected));
  assert.ok(mutationObservers.every((observer) => observer.disconnected));
  assert.equal(listenersRemoved.length, listenersAdded.length);
  assert.equal(visualViewportListeners.length, 0);
  assert.ok(cancelledFrames.length > 0);
  assert.equal(pendingFrames.size, 0);
}));

test("shared zone geometry keeps table-relative centres and exact semantic anchor selection", () => {
  const table = { getBoundingClientRect: () => ({ left: 100, top: 200 }) };
  const element = { getBoundingClientRect: () => ({ left: 130, top: 250, width: 20, height: 10 }) };
  assert.deepEqual(centerRelativeToTable(table, element), { x: 40, y: 55 });

  const expected = { dataset: { judgementId: "physical-judgement" } };
  const other = { dataset: { judgementId: "other" } };
  const root = { querySelectorAll: (selector) => selector === "[data-judgement-id]" ? [other, expected] : [] };
  assert.equal(findAnchor(root, "data-judgement-id", "physical-judgement"), expected);
  assert.equal(findAnchor(root, "data-judgement-id", "missing"), null);

  const wrongSlot = { dataset: { playerEquipmentSlotOwner: "player", slot: "armour" } };
  const weapon = { dataset: { playerEquipmentSlotOwner: "player", slot: "weapon" } };
  const slots = { querySelectorAll: () => [wrongSlot, weapon] };
  assert.equal(findEquipmentSlotAnchor(slots, "player", "weapon"), weapon);
  assert.equal(findEquipmentSlotAnchor(slots, "other-player", "weapon"), null);
});

test("private acquisition scopes isolate viewer, participant role, and room for one settlement event", () => {
  const taker = acquisitionFixture({ viewerId: "synthetic-taker", role: "TAKER" });
  const formerOwner = acquisitionFixture({ viewerId: "synthetic-owner", role: "FORMER_OWNER" });
  const otherViewer = acquisitionFixture({ viewerId: "synthetic-observer", role: "TAKER" });
  const otherRoom = acquisitionFixture({ roomCode: "C3-OTHER-ROOM", viewerId: "synthetic-taker", role: "TAKER" });
  assert.equal(taker.candidate.action.eventId, formerOwner.candidate.action.eventId,
    "the synthetic viewers share the same settled public event");
  const scopes = [taker, formerOwner, otherViewer, otherRoom].map(({ participant }) => privateStealParticipantScope(participant));
  assert.equal(new Set(scopes).size, 4, "room, viewer, and authorized role each participate in private scope identity");
  assert.ok(scopes.every((scope) => scope.includes(encodeURIComponent("synthetic-private-acquisition-face"))));
});

test("mounted private Hand result reveals once to its participants, then suppresses replay and stays anonymous for spectators", () => withPrivateAcquisitionMountedEnvironment(({ createNodeMock, cancelledFrames }) => {
  const { roomCode, candidate, participant } = acquisitionFixture({
    viewerId: "synthetic-authorized-taker", role: "TAKER", candidateHandFace: true,
  });
  const scope = privateStealParticipantScope(participant);
  assert.equal(privateStealResultWasSeen(scope), false, "a first authorized private result has not been retired");
  const render = (viewerParticipant) => TestRenderer.create(React.createElement(CardAcquisitionSettlementResultLayer, {
    roomCode, hidden: false, candidate, participant: viewerParticipant,
  }), { createNodeMock });

  let first;
  act(() => { first = render(participant); });
  const firstCard = first.root.findByProps({ "data-public-result-event-id": candidate.action.eventId });
  assert.equal(firstCard.props["data-public-result-face"], "private");
  assert.equal(firstCard.props["data-public-result-card-id"], privateAcquisitionCard.id,
    "the authorized participant receives the exact private CardFace during the initial reveal");
  assert.equal(first.root.findByProps({ "data-settlement-card-id": privateAcquisitionCard.id }).props["data-settlement-card-id"],
    privateAcquisitionCard.id);
  assert.match(first.root.findByProps({ className: "table-resolution-layer public-result-card-layer" }).props["aria-label"],
    /The card was added to your Hand\./);

  const formerOwner = acquisitionFixture({ roomCode, viewerId: "synthetic-former-owner", role: "FORMER_OWNER" }).participant;
  let ownerView;
  act(() => { ownerView = render(formerOwner); });
  const ownerResult = ownerView.root.findByProps({ "data-public-result-event-id": candidate.action.eventId });
  assert.equal(ownerResult.props["data-public-result-face"], "private");
  assert.equal(ownerResult.props["data-public-result-card-id"], privateAcquisitionCard.id);
  assert.match(ownerView.root.findByProps({ className: "table-resolution-layer public-result-card-layer" }).props["aria-label"],
    /The card was taken from your Hand\./);
  act(() => ownerView.unmount());

  markPrivateStealResultSeen(scope);
  assert.equal(privateStealResultWasSeen(scope), true);
  act(() => first.unmount());
  assert.ok(cancelledFrames.length > 0, "the first-visible tracker is cancelled on unmount");

  let revisited;
  act(() => { revisited = render(participant); });
  const revisitedCard = revisited.root.findByProps({ "data-public-result-event-id": candidate.action.eventId });
  assert.equal(revisitedCard.props["data-public-result-face"], "anonymous-back");
  assert.equal(revisitedCard.props["data-public-result-card-id"], undefined);
  assert.equal(revisited.root.findAllByProps({ "data-settlement-card-id": privateAcquisitionCard.id }).length, 0,
    "the historic private face is not replayed on remount");
  assert.equal(revisited.root.findByProps({ className: "table-resolution-layer public-result-card-layer" }).props["aria-label"],
    "Concealed Hand card result; identity hidden");
  act(() => revisited.unmount());

  let observer;
  act(() => { observer = render(null); });
  const observerCard = observer.root.findByProps({ "data-public-result-event-id": candidate.action.eventId });
  assert.equal(observerCard.props["data-public-result-face"], "anonymous-back");
  assert.equal(observerCard.props["data-public-result-card-id"], undefined);
  assert.equal(observer.root.findAllByProps({ "data-settlement-card-id": privateAcquisitionCard.id }).length, 0,
    "an unauthorized observer never receives the participant CardFace, even when the candidate carries the same private face");
  assert.match(observer.root.findByProps({ className: "table-resolution-layer public-result-card-layer" }).props["aria-label"],
    /A concealed Hand card was obtained/);
  act(() => observer.unmount());
}));

test("visible Equipment acquisition keeps its public face independent of private participant projection", () => {
  const { roomCode, candidate, participant } = acquisitionFixture({
    viewerId: "synthetic-stale-participant", role: "TAKER", sourceZone: "equipment",
  });
  const markup = renderToStaticMarkup(React.createElement(CardAcquisitionSettlementResultLayer, {
    roomCode, hidden: false, candidate, participant,
  }));
  assert.match(markup, /role="img" aria-label="Steal obtained Zhuge Crossbow from Synthetic Target"/);
  assert.match(markup, /data-public-result-face="public"/);
  assert.match(markup, /data-public-result-card-id="synthetic-public-equipment-face"/);
  assert.match(markup, /data-settlement-card-id="synthetic-public-equipment-face"/);
  assert.doesNotMatch(markup, /synthetic-private-acquisition-face/);
  assert.equal(renderToStaticMarkup(React.createElement(CardAcquisitionSettlementResultLayer, {
    roomCode, hidden: true, candidate, participant,
  })), "", "the existing hide/revoke input continues to withhold the settlement view");
});

test("anonymous Steal result mounts the same canonical decorative back as Draw and target selection", () => {
  const { roomCode, candidate } = acquisitionFixture({ viewerId: "" });
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(CardAcquisitionSettlementResultLayer, {
      roomCode, hidden: false, candidate, participant: null,
    }));
  });
  try {
    const layer = renderer.root.findByProps({ className: "table-resolution-layer public-result-card-layer" });
    const result = renderer.root.findByProps({ "data-public-result-face": "anonymous-back" });
    assert.equal(layer.props.role, "img");
    assert.equal(layer.props["aria-label"], "A concealed Hand card was obtained from Synthetic Target");
    assert.equal(result.props["data-public-result-outcome"], "obtained");
    assert.equal(result.props["data-public-result-card-id"], undefined,
      "an anonymous Hand result never adds a private physical-card identity to the public view");
    assert.equal(result.findByProps({ className: "concealed-card-back public-card-result-back" }).props["data-public-result-back"], "true");
    assert.equal(result.findByProps({ className: "concealed-card-back public-card-result-back" }).props["aria-hidden"], "true");
  } finally {
    act(() => renderer.unmount());
  }
  assert.match(concealedCardBackSource, /type ConcealedCardBackRole = "target-pool" \| "draw" \| "public-result"/);
  assert.match(concealedCardBackSource, /data-public-draw-back="true"/);
  const sharedBackRule = sequenceOverrideSource.match(/\.game-shell \.concealed-card-back\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(sharedBackRule, /background: #e6e7e8 url\("\/assets\/ui\/card-back-bg\.webp"\) center \/ cover no-repeat;/);
  assert.match(sharedBackRule, /border: 1px solid #d9dce0;/);
  assert.match(sharedBackRule, /border-radius: 6px;/);
  assert.match(sharedBackRule, /filter: grayscale\(1\) brightness\(1\.12\) contrast\(\.92\);/);
  assert.match(sharedBackRule, /box-shadow: 0 4px 12px #0008;/);
  assert.doesNotMatch(sharedBackRule, /repeating-linear-gradient/);
  assert.doesNotMatch(sequenceOverrideSource, /\.public-card-result-back\s*\{/,
    "the result no longer owns a second, independently styled card-back implementation");
  assert.match(acquisitionResultViewSource, /<ConcealedCardBack backRole="public-result" \/>/);
});

test("mounted LocalPlayerDock renders real equipment and judgement CardFace miniatures", () => {
  const equipment = { id: "local-kirin-bow", kind: "KirinBow", suit: "♥", rank: "10" };
  const judgement = { id: "local-lightning", kind: "Lightning", suit: "♣", rank: "9" };
  const toggled = [];
  const inspected = [];
  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(LocalPlayerDock, {
      player: { id: "local-player", name: "Local Player", role: "LOYALIST", hp: 3, maxHp: 4,
        equipmentCards: [equipment], judgementCards: [judgement] },
      hero: null,
      interactionRoles: {},
      guidance: null,
      selfTargetable: false,
      selfTargetSelected: false,
      onSelfTarget() {},
      onHeroInfo() {},
      onInfoCard: (card) => inspected.push(card),
      equipmentSelection: { eligibleIds: [equipment.id], selectedIds: [], max: 1, disabled: false,
        onToggle: (cardId) => toggled.push(cardId) },
    }));
  });
  try {
    const faces = renderer.root.findAll((node) => node.props["data-card-face-density"] !== undefined);
    assert.equal(faces.length, 2);
    assert.deepEqual(faces.map((face) => face.props["data-card-face-density"]), ["miniature", "miniature"]);
    assert.deepEqual(faces.map((face) => face.findByProps({ className: "card-name-mark" }).children.join("").replace(/\u00ad/g, "")),
      ["Lightning", "Kirin Bow"]);
    assert.ok(faces.every((face) => face.findAllByType("strong").length === 0),
      "equipment and physical judgement miniatures omit category text");
    assert.equal(renderer.root.findByProps({ "data-equipment-id": equipment.id }).findByProps({
      "aria-label": "Select Kirin Bow",
    }).props.type, "button");
    const equipmentSelect = renderer.root.findByProps({ "aria-label": "Select Kirin Bow" });
    act(() => equipmentSelect.props.onClick());
    assert.deepEqual(toggled, [equipment.id], "the existing legal selection callback remains attached to its outer zone card");
    const equipmentInspect = renderer.root.findByProps({ className: "local-equipment-inspect-button" });
    act(() => equipmentInspect.props.onClick({ stopPropagation() {}, currentTarget: {} }));
    const judgementInfo = renderer.root.findByProps({ className: "zone-info-button" });
    act(() => judgementInfo.props.onClick({ stopPropagation() {}, currentTarget: {} }));
    assert.deepEqual(inspected, [equipment, judgement], "Equipment and Judgement inspection still resolve the exact physical cards");
  } finally {
    act(() => renderer.unmount());
  }
});
