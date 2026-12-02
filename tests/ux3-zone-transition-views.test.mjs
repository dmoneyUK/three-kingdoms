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
import {
  centerRelativeToTable,
  findAnchor,
  findEquipmentSlotAnchor,
} from "../app/components/game/zones/zone-view-geometry.ts";

const pageSource = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const judgementViewSource = readFileSync(new URL("../app/components/game/zones/judgement-transition-view.tsx", import.meta.url), "utf8");
const geometrySource = readFileSync(new URL("../app/components/game/zones/zone-view-geometry.ts", import.meta.url), "utf8");

const card = { id: "lightning-physical", kind: "Lightning", suit: "♠", rank: "2" };
const event = {
  id: "judgement-event-original", type: "card", action: "activate", actorId: "source-player",
  card, publicSequence: 24, presentation: true,
};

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

test("GameRoom imports the actual extracted views and their owned helpers have one definition", () => {
  assert.match(pageSource, /from "\.\/components\/game\/zones\/judgement-transition-view"/);
  assert.match(pageSource, /from "\.\/components\/game\/zones\/zone-view-geometry"/);
  assert.match(pageSource, /<PublicJudgementOriginalReveal\b/);
  assert.match(pageSource, /<PublicJudgementCardTransition\b/);
  assert.doesNotMatch(pageSource, /function (?:PublicJudgementOriginalReveal|PublicJudgementCardTransition|measurePublicJudgementSafeCentre|observePublicJudgementSafeCentre|centerRelativeToTable|findAnchor|findEquipmentSlotAnchor)\b/);
  assert.match(judgementViewSource, /export function PublicJudgementOriginalReveal\b/);
  assert.match(judgementViewSource, /export function PublicJudgementCardTransition\b/);
  assert.doesNotMatch(judgementViewSource, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.match(geometrySource, /export function findAnchor\b/);
  assert.match(geometrySource, /export function findEquipmentSlotAnchor\b/);
});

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
