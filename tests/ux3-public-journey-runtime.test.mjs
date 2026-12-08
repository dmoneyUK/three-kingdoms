import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { readFileSync } from "node:fs";
import React from "react";
import ts from "typescript";
import TestRenderer, { act } from "react-test-renderer";
import { createPublicStageVisibleHoldPolicy, publicStageEffectFrameRevealTargetMatches, publicStageRevealCanRetire, publicStageRectFromTableLocal } from "../game/public-stage-layout.ts";
import { createPublicCardEffectFrameView, PublicCardDisplay, stationaryBattlefieldCardRect } from "../app/public-card-display.tsx";
import { canPlaceRetainedPublicActivity, canRetainPublicStageLayout, committedPublicStageLayout, PublicStageLayoutProvider, publicStageCoordinateSpaceForTable, sharedPublicStageMatchesElement } from "../app/public-stage-layout-context.tsx";
import { PublicActivityChip } from "../app/public-activity-chip.tsx";
import { hasExactZoneTransitionClaim, MOVE_DURATION_MS, PUBLIC_CARD_RECT_MOTION_CLASS,
  publicCardRectMotionStyle } from "../app/presentation/journeys/journey-utils.ts";
import { fixedPublicH4Band, parkedCardSize } from "../app/public-upper-anchor.ts";
import { publicStageCoordinateToTableLocal } from "../game/public-stage-layout.ts";
import { publicH4CardKindReference, publicH4Copy } from "../game/public-h4-copy.ts";
import { presentationNarrationForCommittedCopy } from "../app/presentation/journeys/attack-dodge-card-journey.tsx";

const transitionAttributes = [
  "data-public-zone-transition-event-id",
  "data-public-zone-transition-card-id",
  "data-public-zone-transition-destination",
  "data-public-zone-transition-owner-id",
  "data-public-zone-transition-slot",
];

const sourceId = "journey-source";
const viewerId = "journey-viewer";
const rootEventId = "journey-root-event";
const physicalCard = { id: "journey-weapon-card", kind: "ZhugeCrossbow", rank: "A", suit: "♠" };
const claim = {
  claimId: "journey-equipment-claim",
  eventId: rootEventId,
  physicalCardId: physicalCard.id,
  ownerId: sourceId,
  slot: "weapon",
  h4EventId: rootEventId,
};

test("public physical journeys share one table-local rect style and 380ms motion owner", async () => {
  assert.deepEqual(publicCardRectMotionStyle({ left: 12, top: 18, width: 90, height: 130 }), {
    left: 12, top: 18, width: 90, height: 130,
    "--public-card-journey-move-duration": `${MOVE_DURATION_MS}ms`,
  });
  assert.deepEqual(publicCardRectMotionStyle({ left: 1, top: 2, width: 3, height: 4 }, 0), {
    left: 1, top: 2, width: 3, height: 4, "--public-card-journey-move-duration": "0ms",
  });
  const renderer = await readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(renderer, new RegExp(`\\.${PUBLIC_CARD_RECT_MOTION_CLASS}\\{[^}]*transition:left[^}]*top[^}]*width[^}]*height[^}]*cubic-bezier\\(\\.2,\\.7,\\.2,1\\)`));
  assert.doesNotMatch(renderer, /\.public-card-journey-card\{[^}]*transition:left/);
});

test("Attack/Dodge presentation narration follows committed copy and yields to Negation", () => {
  const narration = { eventId: "response-1", headline: "Exact committed response." };
  assert.equal(presentationNarrationForCommittedCopy(narration, "Stale narration.", null), undefined,
    "stale narration cannot shadow a different committed H4 fact");
  assert.equal(presentationNarrationForCommittedCopy(narration, narration.headline, null), narration,
    "matching narration remains eligible when its committed headline is exact");
  assert.equal(presentationNarrationForCommittedCopy(narration, narration.headline, { eventId: "negation-1" }), undefined,
    "Negation keeps presentation ownership");
});

function fakeRect(left, top, width, height) {
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
}

function installLayoutEnvironment({ localPlayerId = null, hideConsole = false, driveAnimationFrames = false,
  tableOrigin = { left: 0, top: 0 }, tableScale = { x: 1, y: 1 }, tableHeight = 620,
  consoleRect = { left: 50, top: 560, width: 340, height: 30 } } = {}) {
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  const oldActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  const oldResizeObserver = globalThis.ResizeObserver;
  const oldHTMLElement = globalThis.HTMLElement;
  const oldDOMRect = globalThis.DOMRect;
  const oldGetComputedStyle = globalThis.getComputedStyle;
  class TestHTMLElement {}
  globalThis.DOMRect = class TestDOMRect {
    constructor(x, y, width, height) {
      Object.assign(this, { x, y, left: x, top: y, width, height, right: x + width, bottom: y + height });
    }
  };
  globalThis.HTMLElement = TestHTMLElement;
  const defaultStyle = {
    display: "block", visibility: "visible", opacity: "1", overflowX: "visible", overflowY: "visible",
    fontSize: "16px", lineHeight: "19px", marginTop: "0px", paddingTop: "0px", paddingBottom: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px", rowGap: "0px",
  };
  const fakeNode = (className = "", rect = fakeRect(0, 0, 1, 1)) => Object.assign(Object.create(TestHTMLElement.prototype), {
    tagName: "DIV",
    className,
    classList: { contains: (name) => className.split(/\s+/).includes(name) },
    dataset: {},
    style: { cssText: "", setProperty() {} },
    isConnected: true,
    inert: false,
    parentElement: null,
    append() {},
    remove() {},
    cloneNode() {
      const clone = fakeNode(this.className, this.getBoundingClientRect());
      clone.dataset = { ...this.dataset };
      clone.style = { ...this.style, setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
      return clone;
    },
    getAttribute(name) {
      if (name === "class") return this.className;
      if (!name.startsWith("data-")) return null;
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      return this.dataset[key] ?? null;
    },
    hasAttribute(name) { return this.getAttribute(name) !== null; },
    setAttribute(name, value) {
      if (name === "class") this.className = String(value);
      else if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        this.dataset[key] = String(value);
      }
    },
    removeAttribute(name) {
      if (name === "class") this.className = "";
      else if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        delete this.dataset[key];
      }
    },
    matches(selector) {
      return selector.split(",").some((item) => {
        const value = item.trim();
        if (value === ".public-card-journey-card[data-public-card-primary-card=\"true\"]")
          return this.classList.contains("public-card-journey-card") && this.dataset.publicCardPrimaryCard === "true";
        if (value === ".play-table") return this.classList.contains("play-table");
        return value.startsWith(".") && this.classList.contains(value.slice(1));
      });
    },
    contains(node) { return node === this || node?.parentElement === this; },
    querySelector(selector) { return selector === "b" ? fakeNode("public-card-probe-title") : null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getClientRects() { return this.isConnected && this.getBoundingClientRect().width > 0 ? [this.getBoundingClientRect()] : []; },
    getBoundingClientRect() {
      if (this.className.includes("public-card-display-journey-copy")) return fakeRect(0, 0, 424, 70);
      if (this.className.includes("public-activity-chip")) return fakeRect(0, 0, 340, 45);
      return rect;
    },
  });
  const upperSeat = fakeNode("opponent-player-card", fakeRect(tableOrigin.left + 180 * tableScale.x,
    tableOrigin.top + 20 * tableScale.y, 80 * tableScale.x, 90 * tableScale.y));
  upperSeat.dataset.playerAnchor = "upper-seat";
  const delayedAnchors = new Map();
  const mountedJourneyElements = new Map();
  const resizeObservers = new Set();
  const frameCallbacks = new Map();
  const windowListeners = new Map();
  let frameId = 0;
  const addDelayedAnchor = (id) => {
    const anchor = fakeNode("player-square", fakeRect(0, 0, 0, 0));
    anchor.dataset.playerAnchor = id;
    delayedAnchors.set(id, anchor);
    return {
      setRect(rect) { anchor.getBoundingClientRect = () => rect; },
      element: anchor,
    };
  };
  const setMountedJourneyEvents = (events) => {
    mountedJourneyElements.clear();
    for (const { eventId, cardId } of events) {
      const face = fakeNode("played-card", fakeRect(175, 220, 90, 135));
      const element = fakeNode("public-card-journey-card", fakeRect(175, 220, 90, 135));
      element.dataset.publicCardJourneyEventId = eventId;
      element.dataset.publicCardJourneyCardId = cardId;
      element.querySelector = (selector) => selector === ".played-card" ? face : null;
      element.closest = (selector) => selector === ".play-table" ? table : null;
      element.isConnected = true;
      element.getClientRects = () => [element.getBoundingClientRect()];
      mountedJourneyElements.set(eventId, element);
    }
  };
  let pacBandReads = 0;
  let activeConsoleRect = consoleRect;
  const consoleGuidance = fakeNode("console-guidance", fakeRect(consoleRect.left, consoleRect.top, consoleRect.width, consoleRect.height));
  consoleGuidance.getBoundingClientRect = () => {
    pacBandReads += 1;
    return hideConsole ? fakeRect(0, 0, 0, 0)
      : fakeRect(activeConsoleRect.left, activeConsoleRect.top, activeConsoleRect.width, activeConsoleRect.height);
  };
  const board = fakeNode("player-board", fakeRect(tableOrigin.left, tableOrigin.top, 440 * tableScale.x, tableHeight * tableScale.y));
  board.dataset.playerCount = "4";
  const equipmentFace = fakeNode("local-zone-card", fakeRect(176, 510, 34, 51));
  equipmentFace.dataset.equipmentId = physicalCard.id;
  const equipmentSlot = fakeNode("local-equipment-slot", fakeRect(176, 510, 34, 51));
  equipmentSlot.dataset.playerEquipmentSlotOwner = sourceId;
  equipmentSlot.dataset.slot = "weapon";
  equipmentSlot.querySelectorAll = (selector) => selector === "[data-equipment-id]" ? [equipmentFace] : [];
  const table = fakeNode("play-table", fakeRect(tableOrigin.left, tableOrigin.top, 440 * tableScale.x, tableHeight * tableScale.y));
  const localHero = fakeNode("local-hero-card", fakeRect(185, 300, 70, 80));
  const localDock = fakeNode("local-player-dock", fakeRect(180, 280, 80, 120));
  localDock.dataset.playerAnchor = localPlayerId ?? "journey-source";
  localDock.classList = { contains: (name) => name === "local-player-dock" };
  localDock.querySelector = (selector) => selector === ".local-hero-card" ? localHero : null;
  Object.assign(table, {
    clientWidth: 440, clientHeight: tableHeight, offsetWidth: 440, offsetHeight: tableHeight, clientLeft: 0, clientTop: 0,
    dataset: { publicStageLayoutScope: "journey-root-event" },
    append() {},
    closest() { return null; },
    querySelector(selector) { return selector === ".player-board" ? board : null; },
    querySelectorAll(selector) {
      if (selector === ".player-board > [data-player-anchor]") return [upperSeat];
      return [];
    },
  });
  globalThis.document = {
    visibilityState: "visible",
    addEventListener() {},
    removeEventListener() {},
    createElement() { return fakeNode(); },
    querySelector(selector) {
      if (selector === ".play-table") return table;
      if (selector === ".local-player-dock .console-guidance") return hideConsole ? null : consoleGuidance;
      if (selector === ".player-board") return board;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === ".play-table") return [table];
      if (selector === "[data-player-equipment-slot-owner][data-slot]") return [equipmentSlot];
      if (selector === "[data-player-anchor]") return [...(localPlayerId ? [localDock, upperSeat] : [upperSeat]), ...delayedAnchors.values()];
      if (selector === "[data-public-card-journey-event-id]") return [...mountedJourneyElements.values()];
      return [];
    },
  };
  globalThis.window = {
    location: { search: "" },
    innerWidth: 440,
    innerHeight: 894,
    matchMedia: () => ({ matches: false }),
    getComputedStyle(node) { return { ...defaultStyle, ...node?.style }; },
    addEventListener(type, callback) {
      const listeners = windowListeners.get(type) ?? new Set();
      listeners.add(callback);
      windowListeners.set(type, listeners);
    },
    removeEventListener(type, callback) { windowListeners.get(type)?.delete(callback); },
    requestAnimationFrame(callback) {
      if (!driveAnimationFrames) return 1;
      const id = ++frameId;
      frameCallbacks.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id) { frameCallbacks.delete(id); },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  };
  globalThis.getComputedStyle = (node) => globalThis.window.getComputedStyle(node);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = driveAnimationFrames ? class TestResizeObserver {
    constructor(callback) { this.callback = callback; resizeObservers.add(this); }
    observe() {}
    disconnect() { resizeObservers.delete(this); }
  } : undefined;
  const restore = () => {
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
    if (oldActEnvironment === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    else globalThis.IS_REACT_ACT_ENVIRONMENT = oldActEnvironment;
    if (oldResizeObserver === undefined) delete globalThis.ResizeObserver;
    else globalThis.ResizeObserver = oldResizeObserver;
    if (oldHTMLElement === undefined) delete globalThis.HTMLElement;
    else globalThis.HTMLElement = oldHTMLElement;
    if (oldDOMRect === undefined) delete globalThis.DOMRect;
    else globalThis.DOMRect = oldDOMRect;
    if (oldGetComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = oldGetComputedStyle;
  };
  return {
    restore, table, consoleGuidance, createNode: fakeNode, pacBandReads: () => pacBandReads, addDelayedAnchor, setMountedJourneyEvents,
    setConsoleRect(rect) { activeConsoleRect = rect; },
    get activityRect() { return fakeRect(activeConsoleRect.left, activeConsoleRect.top - 45, 340, 45); },
    triggerResizeObservers() { for (const observer of [...resizeObservers]) observer.callback([]); },
    dispatchWindow(type) { for (const callback of windowListeners.get(type) ?? []) callback(); },
    flushAnimationFrameBatch() {
      const callbacks = [...frameCallbacks.values()];
      frameCallbacks.clear();
      callbacks.forEach((callback) => callback(performance.now()));
      return callbacks.length;
    },
  };
}

function actionFor(motion = { type: "single-target", scopeKey: rootEventId, freshEventIds: [rootEventId] }) {
  return {
    key: "journey-action",
    rootEventId,
    sourceId,
    targetId: null,
    cardFace: physicalCard,
    cardKind: physicalCard.kind,
    cardLabel: "Zhuge Crossbow",
    ariaLabel: "Journey source equipped Zhuge Crossbow.",
    motion,
  };
}

function publicCardDisplayProps(action, renderViewerId = viewerId) {
  return {
    action,
    enabled: true,
    sourceName: "Journey source",
    targetName: null,
    compactPlayerNamesById: {},
    roomCode: "ROOM",
    viewerId: renderViewerId,
    viewerSeat: 0,
  };
}

test("mounted PublicCardDisplay keeps full CardFace copy and uses name-first density for direct and grouped Duel miniatures", async () => {
  const environment = installLayoutEnvironment();
  window.matchMedia = (query) => ({ matches: query.includes("(max-width: 700px)") });
  const groupActorId = "duel-density-group-actor";
  const directActorId = "duel-density-direct-actor";
  environment.addDelayedAnchor(groupActorId).setRect(fakeRect(28, 120, 74, 90));
  environment.addDelayedAnchor(directActorId).setRect(fakeRect(338, 120, 74, 90));
  const groupedCards = [
    { id: "duel-density-dodge", kind: "Dodge", rank: "8", suit: "♥" },
    { id: "duel-density-negation", kind: "Negation", rank: "2", suit: "♣" },
  ];
  const directCard = { id: "duel-density-draw-two", kind: "DrawTwo", rank: "10", suit: "♦" };
  const action = actionFor({ type: "duel", scopeKey: "duel-density-scope", freshEventIds: [rootEventId] });
  action.cardFace = { id: "duel-density-root", kind: "Duel", rank: "A", suit: "♠" };
  action.cardKind = "Duel";
  action.responses = [
    { eventId: "duel-density-group-event", ordinal: 1, actorId: groupActorId, actorName: "Group actor",
      cardFaces: groupedCards, ariaLabel: "Group actor answered with a two-card Duel response." },
    { eventId: "duel-density-direct-event", ordinal: 2, actorId: directActorId, actorName: "Direct actor",
      cardFace: directCard, ariaLabel: "Direct actor answered with DrawTwo." },
  ];
  const inspected = [];
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PublicCardDisplay, {
        ...publicCardDisplayProps(action),
        onInspectCard: (card) => inspected.push(card),
      }));
    });

    const rootJourney = renderer.root.findByProps({ "data-public-card-journey-event-id": rootEventId });
    assert.equal(rootJourney.props["data-public-card-journey-size"], "duel-reveal");
    assert.ok(rootJourney.props.className.split(" ").includes(PUBLIC_CARD_RECT_MOTION_CLASS));
    const fullFace = rootJourney.findByProps({ className: "played-card duel black-suit" });
    assert.equal(fullFace.props["data-card-face-density"], "full");
    assert.match(fullFace.findByType("strong").children.join(""), / card$/, "full-size CardFace retains its category text");

    const groupJourney = renderer.root.findByProps({ "data-public-card-journey-event-id": "duel-density-group-event" });
    assert.equal(groupJourney.props["data-public-card-journey-size"], "thumbnail");
    const groupedFaces = groupJourney.findAll((node) => node.props["data-card-face-density"] === "miniature");
    assert.equal(groupedFaces.length, 2, "both physical members of a grouped public response receive compact density");
    const groupedWrappers = groupJourney.findAll((node) => node.props.className === "public-card-duel-physical-face");
    assert.deepEqual(groupedWrappers.map((face) => face.props["data-public-card-effect-frame-card-id"]), groupedCards.map((face) => face.id));
    for (const [index, face] of groupedFaces.entries()) {
      assert.equal(face.findAllByType("strong").length, 0, "thumbnail cards omit category text entirely");
      assert.equal(face.findByProps({ className: "card-name-mark" }).children.join(""),
        index === 0 ? "Dodge" : "Negation");
      const badge = face.findByProps({ className: "card-rank-suit" });
      assert.ok(badge.props.children.length > 0, "rank and suit remain present");
    }

    const directJourney = renderer.root.findByProps({ "data-public-card-journey-event-id": "duel-density-direct-event" });
    const directFace = directJourney.findByProps({ "data-card-face-density": "miniature" });
    assert.equal(directFace.findAllByType("strong").length, 0, "the direct physical response also omits category text");
    assert.equal(directFace.findByProps({ className: "card-name-mark" }).children.join("").replace(/\u00ad/g, ""), "Something Out of Nothing");
    assert.equal(directJourney.props["data-public-card-journey-card-id"], directCard.id);

    const groupClick = groupJourney.props.onClick;
    assert.equal(typeof groupClick, "function", "parked grouped cards retain their existing inspection callback");
    groupClick({
      target: { closest: () => ({ dataset: { publicCardEffectFrameCardId: groupedCards[1].id } }) },
      currentTarget: {},
    });
    assert.deepEqual(inspected, [groupedCards[1]], "group inspection still resolves the clicked physical face by its committed ID");

    const faceSource = readFileSync(new URL("../app/card-face.tsx", import.meta.url), "utf8");
    const displaySource = readFileSync(new URL("../app/public-card-display.tsx", import.meta.url), "utf8");
    const sequenceCss = readFileSync(new URL("../app/sequence-overrides.css", import.meta.url), "utf8");
    const globalsCss = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
    assert.match(faceSource, /density\?: "full" \| "miniature"/);
    assert.match(faceSource, /data-card-face-density=\{density\}/);
    assert.match(displaySource, /<CardFace card=\{face\} density=\{size === "thumbnail" \? "miniature" : "full"\} \/>/);
    assert.match(sequenceCss, /:is\(\.played-card, \.game-card\)\s*\{\s*container-type: inline-size;/);
    assert.match(sequenceCss, /:is\(\.played-card, \.game-card\) > \.card-rank-suit\s*\{[\s\S]*?flex-direction: column;[\s\S]*?width: 25cqi;[\s\S]*?height: 33\.333cqi;[\s\S]*?padding: 1\.667cqi 1\.667cqi 5cqi;[\s\S]*?border: 1\.667cqi solid currentColor;[\s\S]*?clip-path: polygon\(0 0, 100% 0, 100% 78%, 50% 100%, 0 78%\);/);
    assert.match(sequenceCss, /\.card-rank-suit > \.card-rank-suit-glyph\s*\{[\s\S]*?font-size: 10cqi;/);
    assert.doesNotMatch(`${sequenceCss}\n${globalsCss}`, /--card-mark-/);
    assert.match(sequenceCss, /\.played-card\[data-card-face-density="miniature"\] \.card-name-mark[\s\S]*?overflow-wrap: normal;[\s\S]*?word-break: normal;/);
    assert.doesNotMatch(sequenceCss, /public-thumbnail/);
    assert.doesNotMatch(sequenceCss, /\.harvest-card-choice \.card-rank-suit\s*\{\s*--card-mark-direction/);
    assert.doesNotMatch(sequenceCss, /\.local-zone-card > \.played-card \.card-name-mark|\.local-zone-card > \.played-card > strong/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    environment.restore();
  }
});

test("mounted Bumper Harvest compact response keeps its physical card identity, name and inspection callback", async () => {
  const environment = installLayoutEnvironment();
  window.innerWidth = 440;
  window.matchMedia = (query) => ({ matches: query.includes("(max-width: 700px)") || query.includes("(max-width: 520px)") });
  const responseActorId = "harvest-density-response-actor";
  const responseAnchor = environment.addDelayedAnchor(responseActorId);
  responseAnchor.setRect(fakeRect(338, 120, 74, 90));
  const responseHero = environment.createNode("opponent-hero-card", fakeRect(350, 128, 50, 56));
  responseAnchor.element.querySelector = (selector) => selector === ".opponent-hero-card" ? responseHero : null;
  const harvest = { id: "harvest-density-root", kind: "BumperHarvest", rank: "3", suit: "♣" };
  const response = { id: "harvest-density-response", kind: "BorrowedSword", rank: "10", suit: "♥" };
  const action = actionFor({ type: "single-target", scopeKey: "harvest-density-scope", freshEventIds: [rootEventId] });
  action.cardFace = harvest;
  action.cardKind = harvest.kind;
  action.responses = [{ eventId: "harvest-density-response-event", ordinal: 1, actorId: responseActorId,
    actorName: "Harvest responder", cardFace: response, ariaLabel: "Harvest responder negated Bumper Harvest." }];
  const inspected = [];
  let renderer;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PublicCardDisplay, {
        ...publicCardDisplayProps(action),
        onInspectCard: (card) => inspected.push(card),
      }));
    });
    const journey = renderer.root.findByProps({ "data-public-card-journey-event-id": "harvest-density-response-event" });
    assert.equal(journey.props["data-public-card-journey-role"], "response");
    assert.equal(journey.props["data-public-card-journey-size"], "thumbnail");
    assert.equal(journey.props["data-public-card-compact-response"], "true",
      "the actual mounted Harvest response uses its narrower mobile history footprint");
    assert.equal(journey.props["data-public-card-journey-card-id"], response.id);
    const face = journey.findByProps({ "data-card-face-density": "miniature" });
    assert.equal(face.findAllByType("strong").length, 0);
    assert.equal(face.findByProps({ className: "card-name-mark" }).children.join(""), "Borrowed Sword");
    assert.equal(face.findByProps({ className: "card-rank-suit" }).props.children.length > 0, true,
      "the compact red 10 rank and suit remain mounted");
    assert.equal(typeof journey.props.onClick, "function", `the actual compact response remains inspectable: ${JSON.stringify({
      phase: journey.props["data-public-card-journey-phase"],
      layoutPending: journey.props["data-public-card-journey-layout-pending"],
      inspectable: journey.props["data-public-card-inspectable"],
      left: journey.props["data-public-card-journey-target-left"],
      top: journey.props["data-public-card-journey-target-top"],
      width: journey.props["data-public-card-journey-target-width"],
      height: journey.props["data-public-card-journey-target-height"],
      className: journey.props.className,
    })}`);
    journey.props.onClick({ target: { closest: () => null }, currentTarget: {} });
    assert.deepEqual(inspected, [response], "inspection still resolves to the exact physical Borrowed Sword");
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    environment.restore();
  }
});

async function renderJourney(action, renderViewerId = viewerId) {
  let renderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(PublicCardDisplay, publicCardDisplayProps(action, renderViewerId)));
  });
  const cards = renderer.root.findAll((node) => node.props["data-public-card-journey-event-id"]);
  return { renderer, cards };
}

function zoneValues(node) {
  return transitionAttributes.map((attribute) => node.props[attribute]);
}

function assertCommonPublicRectMotion(node, context) {
  assert.ok(node.props.className.split(" ").includes(PUBLIC_CARD_RECT_MOTION_CLASS), `${context} uses the shared rect-motion CSS owner`);
  for (const key of ["left", "top", "width", "height"]) {
    assert.ok(Number.isFinite(Number.parseFloat(node.props.style[key])), `${context} exposes shared ${key} geometry`);
  }
  assert.match(node.props.style["--public-card-journey-move-duration"], /^\d+ms$/, `${context} carries the shared motion duration`);
}

function mountableStageNodeMatches(node, selector) {
  return selector.split(",").some((part) => {
    const classes = [...part.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((match) => match[1]);
    const attributes = [...part.matchAll(/\[([^\]=]+)(?:=["']?([^\]"']+)["']?)?\]/g)];
    return classes.every((name) => node.classList.contains(name)) && attributes.every(([, name, value]) => {
      const actual = node.getAttribute(name);
      return value === undefined ? actual !== null : actual === value;
    });
  });
}

function mountProductionPublicStage(environment, action, primaryRect = fakeRect(175, 220, 90, 135), {
  withActivity = false, sourceName = "Journey source", targetName = null,
} = {}) {
  const nodes = [];
  let display = null;
  const originalTableQuery = environment.table.querySelectorAll.bind(environment.table);
  const originalTableFind = environment.table.querySelector.bind(environment.table);
  const originalDocumentQuery = document.querySelectorAll.bind(document);
  const originalDocumentFind = document.querySelector.bind(document);
  const relevant = (props) => props["data-public-card-display"] === "true"
    || props["data-public-card-primary-card"] === "true"
    || props["data-public-card-announcement"] === "true"
    || props["data-public-activity-chip"] === "true"
    || String(props.className ?? "").includes("played-card");
  const keyOf = (props) => JSON.stringify([props.className ?? "", props["data-public-card-journey-event-id"] ?? "",
    props["data-public-card-announcement-event-id"] ?? "", props["data-public-card-display"] ?? "",
    props["data-public-activity-chip"] ?? ""]);
  const isDescendant = (node, parent) => {
    for (let current = node.parentElement; current; current = current.parentElement) if (current === parent) return true;
    return false;
  };
  const attach = (node) => {
    node.closest = (selector) => selector === ".play-table" ? environment.table
      : selector === ".public-card-display" ? display : node.classList.contains(selector.slice(1)) ? node : null;
    node.querySelectorAll = (selector) => nodes.filter((candidate) => candidate.isConnected
      && isDescendant(candidate, node) && mountableStageNodeMatches(candidate, selector));
    node.querySelector = (selector) => node.querySelectorAll(selector)[0] ?? null;
    node.contains = (candidate) => candidate === node || isDescendant(candidate, node);
  };
  const query = (base, selector) => [
    ...nodes.filter((node) => node.isConnected && (!base || node.closest(".play-table") === base)
      && mountableStageNodeMatches(node, selector)),
    ...(base ? originalTableQuery(selector) : originalDocumentQuery(selector)),
  ];
  environment.table.querySelectorAll = (selector) => query(environment.table, selector);
  environment.table.querySelector = (selector) => environment.table.querySelectorAll(selector)[0] ?? originalTableFind(selector);
  document.querySelectorAll = (selector) => query(null, selector);
  document.querySelector = (selector) => selector === ".public-card-display" ? display : originalDocumentFind(selector);

  const applyProps = (node, props) => {
    node.className = props.className ?? "";
    const nextData = {};
    for (const [name, value] of Object.entries(props)) {
      if (!name.startsWith("data-") || value == null) continue;
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      nextData[key] = String(value);
      if (node.__reactData?.[key] !== String(value)) node.dataset[key] = String(value);
    }
    for (const key of Object.keys(node.__reactData ?? {})) if (!(key in nextData)) delete node.dataset[key];
    node.__reactData = nextData;
    const style = JSON.stringify(props.style ?? {});
    if (style !== node.__reactStyle) {
      node.style = { ...props.style, setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
      node.__reactStyle = style;
    }
  };
  const createNodeMock = ({ props = {} }) => {
    if (!relevant(props)) return null;
    const className = props.className ?? "";
    const rect = props["data-public-card-primary-card"] === "true" || className.includes("public-card-journey-card")
      ? primaryRect : props["data-public-card-announcement"] === "true" ? fakeRect(40, 20, 360, 52)
        : props["data-public-activity-chip"] === "true" ? environment.activityRect : fakeRect(0, 0, 1, 1);
    const node = environment.createNode(className, rect);
    if (props["data-public-activity-chip"] === "true") {
      node.offsetWidth = rect.width;
      node.offsetHeight = rect.height;
    }
    node.__stageNodeKey = keyOf(props);
    node.__reactData = {};
    node.__reactStyle = "{}";
    applyProps(node, props);
    attach(node);
    nodes.push(node);
    return node;
  };
  const children = [React.createElement(PublicCardDisplay, {
    ...publicCardDisplayProps(action), sourceName, targetName, key: "display",
  })];
  if (withActivity) children.push(React.createElement(PublicActivityChip, {
    key: "activity", status: { kind: "response", text: "Waiting for response" }, roomId: "ROOM", viewerId, seatLayoutKey: "4",
  }));
  const renderer = TestRenderer.create(React.createElement(PublicStageLayoutProvider, {
    roomId: "ROOM", scopeId: action.rootEventId, viewerId, interactionId: action.interactionId ?? null,
  }, React.createElement(React.Fragment, null, ...children)), { createNodeMock });
  const stage = {
    renderer, nodes, get display() { return display; },
    get primary() { return nodes.findLast((node) => node.isConnected && node.dataset.publicCardPrimaryCard === "true") ?? null; },
    get h4() { return nodes.findLast((node) => node.isConnected && node.dataset.publicCardAnnouncement === "true"
      && node.dataset.publicCardAnnouncementEventId === action.rootEventId) ?? null; },
    get activity() { return nodes.findLast((node) => node.isConnected && node.dataset.publicActivityChip === "true") ?? null; },
    sync() {
      const active = new Set();
      const hosts = renderer.root.findAll((node) => typeof node.type === "string" && relevant(node.props));
      for (const host of hosts) {
        const key = keyOf(host.props);
        let node = nodes.find((candidate) => candidate.__stageNodeKey === key && !active.has(candidate));
        if (!node) node = createNodeMock({ props: host.props });
        applyProps(node, host.props);
        node.__stageNodeKey = key;
        node.isConnected = true;
        active.add(node);
        if (node.dataset.publicCardDisplay === "true") display = node;
      }
      for (const node of nodes) node.isConnected = active.has(node);
      for (const node of active) node.parentElement = node === display || node.classList.contains("public-activity-chip")
        ? environment.table : node.classList.contains("played-card") ? this.primary : display;
    },
    restore() {
      environment.table.querySelectorAll = originalTableQuery;
      environment.table.querySelector = originalTableFind;
      document.querySelectorAll = originalDocumentQuery;
      document.querySelector = originalDocumentFind;
    },
  };
  return stage;
}

test("real PublicCardDisplay binds equipment claims only to the exact physical Journey card", async () => {
  const environment = installLayoutEnvironment();
  let renderers = [];
  try {
    const ordinaryAction = actionFor({
      type: "attack-dodge", scopeKey: "ordinary-attack-scope", rootFresh: true, responseFresh: false, deflectionFresh: false,
    });
    ordinaryAction.cardFace = { id: "journey-ordinary-attack", kind: "Attack", rank: "7", suit: "♠" };
    ordinaryAction.cardKind = "Attack";
    ordinaryAction.targetId = "journey-target";
    const ordinary = await renderJourney(ordinaryAction);
    renderers.push(ordinary.renderer);
    const ordinaryRoot = ordinary.cards.find((node) => node.props["data-public-card-journey-event-id"] === rootEventId);
    assert.ok(ordinaryRoot, "an ordinary Attack uses the production Attack/Dodge Journey renderer");
    assertCommonPublicRectMotion(ordinaryRoot, "ordinary Attack");
    assert.deepEqual(zoneValues(ordinaryRoot), [undefined, undefined, undefined, undefined, undefined]);

    const exactAction = actionFor({ type: "zone-transition", scopeKey: claim.claimId, freshEventIds: [rootEventId] });
    exactAction.zoneTransition = claim;
    exactAction.interactionId = "journey-interaction";
    exactAction.rootFrameId = "journey-root-frame";
    exactAction.visibleHoldPolicy = createPublicStageVisibleHoldPolicy({
      semantics: "PROVEN",
      identity: {
        roomId: "ROOM", rootEventId, interactionId: exactAction.interactionId, eventId: rootEventId,
        cardId: physicalCard.id, viewerId, rootFrameId: exactAction.rootFrameId, h4EventId: rootEventId,
        phase: "REVEAL", materialCardIds: [physicalCard.id], frame: null,
      },
      completion: {
        kind: "EQUIPMENT_ARRIVAL", claimId: claim.claimId, eventId: rootEventId,
        physicalCardId: physicalCard.id, ownerId: sourceId, destination: "EQUIPMENT", slot: "weapon",
      },
    });
    assert.ok(exactAction.visibleHoldPolicy, "the fixture carries a valid server-proven visible-hold endpoint");
    assert.equal(hasExactZoneTransitionClaim(exactAction, rootEventId, physicalCard.id), true);
    const exact = await renderJourney(exactAction);
    renderers.push(exact.renderer);
    const exactRoot = exact.cards.find((node) => node.props["data-public-card-journey-event-id"] === rootEventId);
    assert.ok(exactRoot, "the exact equipment action uses the production Journey renderer");
    assertCommonPublicRectMotion(exactRoot, "Equipment zone arrival");
    assert.deepEqual(zoneValues(exactRoot), [rootEventId, physicalCard.id, "EQUIPMENT", sourceId, "weapon"]);

    const responseCard = { id: "unrelated-response-card", kind: "Negation", rank: "2", suit: "♣" };
    const withResponse = actionFor({ type: "zone-transition", scopeKey: claim.claimId, freshEventIds: [rootEventId] });
    Object.assign(withResponse, exactAction, {
      responses: [{ eventId: "unrelated-response-event", ordinal: 1, actorId: "response-player", actorName: "Response player",
        cardFace: responseCard, ariaLabel: "Response player used Negation." }],
    });
    const responseJourney = await renderJourney(withResponse);
    renderers.push(responseJourney.renderer);
    const unrelatedResponse = responseJourney.cards.find((node) => node.props["data-public-card-journey-event-id"] === "unrelated-response-event");
    assert.ok(unrelatedResponse, "the unrelated public response remains a physical Journey card");
    assert.deepEqual(zoneValues(unrelatedResponse), [undefined, undefined, undefined, undefined, undefined]);

    for (const mismatch of [
      { ...claim, eventId: "different-event", h4EventId: "different-event" },
      { ...claim, physicalCardId: "different-physical-card" },
    ]) {
      const mismatched = actionFor();
      mismatched.zoneTransition = mismatch;
      const result = await renderJourney(mismatched);
      renderers.push(result.renderer);
      const mismatchedRoot = result.cards.find((node) => node.props["data-public-card-journey-event-id"] === rootEventId);
      assert.ok(mismatchedRoot);
      assert.deepEqual(zoneValues(mismatchedRoot), [undefined, undefined, undefined, undefined, undefined]);
      assert.equal(hasExactZoneTransitionClaim({ ...actionFor({ type: "zone-transition", scopeKey: claim.claimId, freshEventIds: [] }), zoneTransition: mismatch }, rootEventId, physicalCard.id), false);
    }
  } finally {
    for (const renderer of renderers) await act(async () => renderer.unmount());
    environment.restore();
  }
});

test("mounted ordinary full-size reveal keeps authored CSS dimensions across scaled table origins", async () => {
  for (const scale of [0.96, 1.08]) {
    const origin = { left: 37, top: 53 };
    const environment = installLayoutEnvironment({ driveAnimationFrames: true, tableOrigin: origin,
      tableScale: { x: scale, y: scale } });
    let renderer;
    const attack = { id: `scaled-reveal-${scale}`, kind: "Attack", rank: "7", suit: "♠" };
    const action = actionFor({ type: "single-target", scopeKey: rootEventId, freshEventIds: [rootEventId] });
    action.cardFace = attack;
    action.cardKind = attack.kind;
    action.targetId = "journey-target";
      const nominalTarget = stationaryBattlefieldCardRect({ width: 90, height: 135 });
      assert.ok(nominalTarget, "the production stationary placement supplies the canonical client-space target");
    try {
      await act(async () => {
        renderer = TestRenderer.create(React.createElement(PublicStageLayoutProvider, {
          roomId: "ROOM", scopeId: rootEventId, viewerId, interactionId: null,
        }, React.createElement(PublicCardDisplay, publicCardDisplayProps(action))));
      });
      await act(async () => { environment.flushAnimationFrameBatch(); });
      const primary = renderer.root.findAll((node) => node.props["data-public-card-primary-card"] === "true"
        && node.props["data-public-card-journey-event-id"] === rootEventId)[0];
      assert.ok(primary, "the production renderer exposes the actual ordinary primary reveal");
      assert.equal(primary.props["data-public-card-journey-phase"], "reveal");
      assert.ok(Math.abs(primary.props.style.width - 90) < 0.001, `scale ${scale} retains the authored 90 CSS px width`);
      assert.ok(Math.abs(primary.props.style.height - 135) < 0.001, `scale ${scale} retains the authored 135 CSS px height`);
      const coordinates = { originLeft: origin.left, originTop: origin.top, borderLeft: 0, borderTop: 0,
        scaleX: scale, scaleY: scale };
      assert.ok(Math.abs(primary.props.style.left - publicStageCoordinateToTableLocal(nominalTarget.left, "x", coordinates)) < 0.001);
      assert.ok(Math.abs(primary.props.style.top - publicStageCoordinateToTableLocal(nominalTarget.top, "y", coordinates)) < 0.001);
    } finally {
      if (renderer) await act(async () => renderer.unmount());
      environment.restore();
    }
  }
});

test("mounted PublicCardDisplay withholds reveal clock for unsafe H4 paint and identity", async () => {
  const cases = ["hidden", "opacity-zero", "display-none", "hidden-ancestor", "disconnected",
    "one-visible-one-hidden-duplicate", "two-visible-duplicates", "wrong-owner", "wrong-event",
    "stale-generation", "shared-anchor", "hidden-face"];
  for (const mode of cases) {
    const environment = installLayoutEnvironment({ driveAnimationFrames: true, localPlayerId: sourceId });
    const action = actionFor({ type: "single-target", scopeKey: rootEventId, freshEventIds: [rootEventId] });
    const interactionId = "mounted-h4-interaction";
    action.interactionId = interactionId;
    action.rootFrameId = "mounted-h4-root-frame";
    action.visibleHoldPolicy = createPublicStageVisibleHoldPolicy({
      semantics: "PROVEN",
      identity: { roomId: "ROOM", rootEventId, interactionId, eventId: rootEventId, cardId: physicalCard.id,
        viewerId, rootFrameId: action.rootFrameId, h4EventId: rootEventId, phase: "REVEAL",
        materialCardIds: [physicalCard.id], frame: null },
      completion: { kind: "CENTRE_RETIRE" },
    });
    let stage;
    try {
      const target = stationaryBattlefieldCardRect({ width: 90, height: 135 });
      assert.ok(target, `${mode}: mounted consumer has a measured real primary target`);
      const targetRect = fakeRect(target.left, target.top, target.width, target.height);
      await act(async () => { stage = mountProductionPublicStage(environment, action, targetRect); });
      stage.sync();
      assert.ok(stage.primary, `${mode}: production primary is mounted`);
      assert.ok(stage.h4, `${mode}: production H4 is mounted`);
      const primary = stage.primary;
      const h4 = stage.h4;
      const primaryRect = primary.getBoundingClientRect;
      let primaryIdentity = primary.dataset.publicStageLayoutIdentity;
      const duplicateNodes = [];
      let staleSharedBaseline = null;
      let hiddenAncestor = null;
      let faultActive = true;
      const applyFault = () => {
        if (!faultActive) return;
        if (mode === "hidden") h4.style.visibility = "hidden";
        if (mode === "opacity-zero") h4.style.opacity = "0";
        if (mode === "display-none") h4.style.display = "none";
        if (mode === "hidden-ancestor") {
          hiddenAncestor ??= environment.createNode("mounted-hidden-h4-ancestor");
          hiddenAncestor.style.opacity = "0";
          h4.parentElement = hiddenAncestor;
        }
        if (mode === "disconnected") h4.isConnected = false;
        if ((mode === "one-visible-one-hidden-duplicate" || mode === "two-visible-duplicates") && duplicateNodes.length === 0) {
          const duplicate = environment.createNode("public-card-announcement", fakeRect(40, 20, 360, 52));
          Object.assign(duplicate.dataset, h4.dataset);
          duplicate.isConnected = true;
          duplicate.style.visibility = mode === "one-visible-one-hidden-duplicate" ? "hidden" : "visible";
          duplicate.parentElement = stage.display;
          duplicate.closest = (selector) => selector === ".play-table" ? environment.table
            : selector === ".public-card-display" ? stage.display : null;
          duplicateNodes.push(duplicate);
          stage.nodes.push(duplicate);
        }
        if (mode === "wrong-owner") h4.dataset.publicH4Owner = "OtherOwner";
        if (mode === "wrong-event") h4.dataset.publicH4EventId = "different-event";
        if (mode === "stale-generation") primary.dataset.publicStageLayoutIdentity = "stale-generation";
        if (mode === "shared-anchor") primary.getBoundingClientRect = () => fakeRect(target.left + 8, target.top, 90, 135);
        if (mode === "hidden-face") {
          const face = stage.nodes.find((node) => node.isConnected && node.classList.contains("played-card"));
          assert.ok(face, "the actual production CardFace is present in the mounted consumer");
          face.style.opacity = "0";
        }
      };
      const restoreFault = () => {
        faultActive = false;
        h4.style.visibility = "visible";
        h4.style.opacity = "1";
        h4.style.display = "block";
        h4.isConnected = true;
        h4.parentElement = stage.display;
        h4.dataset.publicH4Owner = "PublicCardDisplay";
        h4.dataset.publicH4EventId = rootEventId;
        if (primaryIdentity === undefined) delete primary.dataset.publicStageLayoutIdentity;
        else primary.dataset.publicStageLayoutIdentity = primaryIdentity;
        primary.getBoundingClientRect = primaryRect;
        for (const duplicate of duplicateNodes) duplicate.isConnected = false;
        const face = stage.nodes.find((node) => node.isConnected && node.classList.contains("played-card"));
        if (face) face.style.opacity = "1";
      };
      const flushFrames = async () => {
        for (let index = 0; index < 10; index += 1) {
          let count = 0;
          await act(async () => { count = environment.flushAnimationFrameBatch(); });
          stage.sync();
          applyFault();
          if (count === 0) break;
        }
      };
      if (mode === "stale-generation") {
        const face = stage.nodes.find((node) => node.isConnected && node.classList.contains("played-card"));
        assert.ok(face, "the real CardFace can hold the timer while the current generation is committed");
        face.style.opacity = "0";
        faultActive = false;
        await act(async () => { environment.dispatchWindow("resize"); });
        await flushFrames();
        staleSharedBaseline = committedPublicStageLayout(environment.table);
        assert.ok(staleSharedBaseline,
          `the mounted provider must commit the live generation before the primary is marked stale (status=${environment.table.dataset.publicStageLayoutStatus})`);
        primaryIdentity = primary.dataset.publicStageLayoutIdentity;
        faultActive = true;
      }
      applyFault();
      await flushFrames();
      const renderedPrimary = stage.renderer.root.findAll((node) => node.props["data-public-card-primary-card"] === "true"
        && node.props["data-public-card-journey-event-id"] === rootEventId)[0];
      assert.equal(renderedPrimary.props["data-public-card-journey-reveal-started-at"], undefined,
        `${mode}: unsafe real-consumer paint evidence cannot start the protected clock`);
      assert.equal(h4.isConnected, mode !== "disconnected", `${mode}: the fault remains present through the consumer check`);
      assert.equal(h4.dataset.publicH4Owner, mode === "wrong-owner" ? "OtherOwner" : "PublicCardDisplay");
      assert.equal(h4.dataset.publicH4EventId, mode === "wrong-event" ? "different-event" : rootEventId);
      assert.equal(duplicateNodes.length, mode.includes("duplicate") ? 1 : 0);
      if (mode === "stale-generation") {
        assert.equal(sharedPublicStageMatchesElement(environment.table, staleSharedBaseline), false,
          "a stale primary identity cannot claim its previous committed shared generation");
      }
      restoreFault();
      await act(async () => { environment.dispatchWindow("resize"); });
      await flushFrames();
      const recoveredPrimary = stage.renderer.root.findAll((node) => node.props["data-public-card-primary-card"] === "true"
        && node.props["data-public-card-journey-event-id"] === rootEventId)[0];
      const recoveredShared = committedPublicStageLayout(environment.table);
      assert.ok(recoveredPrimary.props["data-public-card-journey-reveal-started-at"],
        `${mode}: the mounted production consumer resumes after the fault is removed`);
      assert.ok(recoveredShared && sharedPublicStageMatchesElement(environment.table, recoveredShared),
        `${mode}: recovery publishes one generation matching the live primary`);
      await act(async () => stage.renderer.unmount());
      stage.restore();
    } finally {
      if (stage?.renderer) await act(async () => stage.renderer.unmount());
      stage?.restore();
      environment.restore();
    }
  }
});

test("mounted Attack/Dodge keeps a fresh centre reveal through delayed anchors and authentic interruption", async () => {
  const environment = installLayoutEnvironment({ driveAnimationFrames: true });
  let renderer;
  const parkedEvents = [];
  const onJourneyEventParked = (eventId) => parkedEvents.push(eventId);
  const attack = { id: "mounted-delayed-attack-card", kind: "Attack", rank: "7", suit: "♠" };
  const dodge = { id: "mounted-delayed-dodge-card", kind: "Dodge", rank: "8", suit: "♥" };
  const root = actionFor({ type: "attack-dodge", scopeKey: "mounted-delayed-anchor-scope",
    rootFresh: true, responseFresh: false, deflectionFresh: false });
  root.rootEventId = "mounted-delayed-attack-root";
  root.cardFace = attack;
  root.cardKind = "Attack";
  root.targetId = "journey-target";
  root.interactionId = "mounted-delayed-attack-interaction";
  const attackerAnchor = environment.addDelayedAnchor(sourceId);
  const defenderAnchor = environment.addDelayedAnchor("journey-target");
  environment.setMountedJourneyEvents([{ eventId: root.rootEventId, cardId: attack.id }]);
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PublicCardDisplay, {
        ...publicCardDisplayProps(root), onJourneyEventParked,
      }));
    });
    let rendered = () => renderer.root.findAll((node) => node.props["data-public-card-journey-event-id"]);
    let rootCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === root.rootEventId);
    assert.equal(rootCard.props["data-public-card-journey-phase"], "reveal");
    assert.equal(rootCard.props["data-public-card-journey-layout-pending"], "true");
    assert.equal(rootCard.props["data-public-card-journey-layout-reason"], "public-event-committed-awaiting-author-parking-anchor");
    assert.equal(rootCard.props["data-public-card-journey-reveal-started-at"], undefined);
    assert.equal(rootCard.props["data-public-card-journey-target-left"], undefined);
    assert.deepEqual(parkedEvents, [], "a new public Attack is not acknowledged while its author anchor is absent");

    const responseAction = {
      ...root,
      motion: { ...root.motion, responseFresh: true },
      response: {
        eventId: "mounted-delayed-dodge-event", actorId: "journey-target", actorName: "Journey target",
        cardFace: dodge, ariaLabel: "Journey target played Dodge.",
      },
    };
    environment.setMountedJourneyEvents([
      { eventId: root.rootEventId, cardId: attack.id },
      { eventId: responseAction.response.eventId, cardId: dodge.id },
    ]);
    await act(async () => renderer.update(React.createElement(PublicCardDisplay, {
      ...publicCardDisplayProps(responseAction), onJourneyEventParked,
    })));
    rendered = () => renderer.root.findAll((node) => node.props["data-public-card-journey-event-id"]);
    rootCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === root.rootEventId);
    let responseCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === responseAction.response.eventId);
    assert.equal(rootCard.props["data-public-card-journey-phase"], "parked", "the authentic Dodge interrupts the older Attack under the existing policy");
    assert.equal(responseCard.props["data-public-card-journey-phase"], "reveal", "the newest fresh response owns the centre reveal");
    assert.equal(responseCard.props["data-public-card-journey-layout-pending"], "true");
    assert.equal(responseCard.props["data-public-card-journey-reveal-started-at"], undefined);
    assert.deepEqual(parkedEvents, [], "no card is acknowledged while the real author anchors are missing");

    attackerAnchor.setRect(fakeRect(180, 20, 80, 90));
    defenderAnchor.setRect(fakeRect(180, 500, 80, 90));
    await act(async () => {
      environment.triggerResizeObservers();
      for (let frame = 0; frame < 12; frame += 1) {
        if (environment.flushAnimationFrameBatch() === 0) break;
      }
    });
    for (let frame = 0; frame < 6; frame += 1) {
      await act(async () => { environment.flushAnimationFrameBatch(); });
    }
    rendered = () => renderer.root.findAll((node) => node.props["data-public-card-journey-event-id"]);
    rootCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === root.rootEventId);
    responseCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === responseAction.response.eventId);
    assert.equal(rootCard.props["data-public-card-journey-layout-pending"], "false");
    assert.equal(responseCard.props["data-public-card-journey-phase"], "reveal");
    assert.equal(responseCard.props["data-public-card-journey-layout-pending"], "false");
    assert.ok(responseCard.props["data-public-card-journey-reveal-started-at"], "the reveal clock begins after measured anchors and a painted centre card");
    assert.deepEqual(parkedEvents, [root.rootEventId], "the interrupted Attack is acknowledged once after its parking anchor is measured");

    const revealStartedAt = responseCard.props["data-public-card-journey-reveal-started-at"];
    await act(async () => renderer.update(React.createElement(PublicCardDisplay, {
      ...publicCardDisplayProps({ ...responseAction, ariaLabel: "Refreshed authoritative response." }), onJourneyEventParked,
    })));
    responseCard = rendered().find((node) => node.props["data-public-card-journey-event-id"] === responseAction.response.eventId);
    assert.equal(responseCard.props["data-public-card-journey-reveal-started-at"], revealStartedAt,
      "a repeated proof refresh retains the accepted reveal without replay");
    assert.deepEqual(parkedEvents, [root.rootEventId]);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    environment.restore();
  }
});

test("mounted PAC cannot retain or claim an older shared generation across a phase or identity change", async () => {
  const environment = installLayoutEnvironment({ driveAnimationFrames: true });
  const originalQuerySelectorAll = environment.table.querySelectorAll.bind(environment.table);
  const eventId = "generation-current-event";
  const cardId = "generation-current-card";
  const interactionId = "generation-current-interaction";
  const layout = {
    identity: "generation-current:1", variant: "fixed-bands", generation: 1,
    scene: { semantics: "PROVEN", roomId: "ROOM", scopeId: "generation-current-scope", interactionId,
      eventId, cardId, viewerId, phase: "REVEAL", generation: 1 },
    safeBounds: { left: 0, top: 0, right: 440, bottom: 620 },
    protectedRects: [],
    announcement: { left: 40, top: 20, right: 400, bottom: 100 },
    card: { left: 175, top: 220, right: 265, bottom: 355 },
    activity: { left: 50, top: 520, right: 390, bottom: 560 },
  };
  const shared = {
    layout, revealReady: true, primaryEventId: eventId, primaryCardId: cardId,
    announcementEventId: eventId, announcementCopyKey: "generation-copy", announcementAnchorEventId: null,
    primaryOffset: { left: 0, top: 0 }, tableRect: { left: 0, top: 0, right: 440, bottom: 620 },
  };
  const display = {
    className: "public-card-display", dataset: {
      publicCardRootEventId: layout.scene.scopeId, publicCardViewerId: viewerId,
      publicCardLayoutViewerId: viewerId, publicCardInteractionId: interactionId,
    },
    querySelectorAll: () => [],
  };
  const primary = Object.assign(Object.create(Object.getPrototypeOf(environment.table)), {
    className: "public-card-journey-card", dataset: {
      publicCardJourneyEventId: eventId, publicCardJourneyCardId: cardId,
      publicCardJourneyPhase: "reveal", publicCardJourneySize: "reveal", publicCardRoomId: "ROOM",
      publicStageLayoutIdentity: layout.identity, publicCardJourneyActorId: "upper-seat",
      publicCardPrimaryCard: "true",
    },
    classList: { contains: (name) => name === "public-card-journey-card" },
    isConnected: true,
    getAttribute(name) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      return this.dataset[key] ?? null;
    },
    getClientRects: () => [fakeRect(175, 220, 90, 135)],
    closest: (selector) => selector === ".public-card-display" ? display : null,
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => fakeRect(175, 220, 90, 135),
  });
  environment.table.dataset.publicStageLayoutScope = layout.scene.scopeId;
  environment.table.dataset.publicStageLayoutIdentity = layout.identity;
  environment.table.dataset.publicStageLayoutPhase = "reveal";
  environment.table.querySelectorAll = (selector) => selector.includes("data-public-card-primary-card")
    || selector === "[data-public-card-journey-event-id][data-public-card-journey-phase]"
    ? [primary] : originalQuerySelectorAll(selector);
  environment.table.querySelector = (selector) => selector === "[data-public-activity-chip='true']" ? null
    : selector === ".player-board" ? originalQuerySelectorAll(".player-board")[0] ?? null : null;
  primary.isConnected = true;
  const originalDocumentQuerySelectorAll = globalThis.document.querySelectorAll.bind(globalThis.document);
  globalThis.document.querySelectorAll = (selector) => selector.includes("data-public-card-journey-event-id")
    ? [primary] : originalDocumentQuerySelectorAll(selector);

  class TestMutationObserver {
    static instances = [];
    constructor(callback) { this.callback = callback; this.disconnected = false; TestMutationObserver.instances.push(this); }
    observe(target, options) { this.target = target; this.options = options; }
    disconnect() { this.disconnected = true; }
  }
  const oldMutationObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = TestMutationObserver;
  const chip = {
    className: "public-activity-chip", dataset: {}, textContent: "Waiting for response",
    style: { visibility: "hidden", setProperty() {} }, offsetWidth: 340, offsetHeight: 45,
    closest: (selector) => selector === ".play-table" ? environment.table : null,
    getBoundingClientRect: () => fakeRect(50, 515, 340, 45),
  };
  let renderer;
  try {
    assert.equal(canRetainPublicStageLayout(environment.table, shared), true,
      "the complete same-phase live generation retains its existing safe geometry");
    assert.equal(sharedPublicStageMatchesElement(environment.table, shared), true,
      "the committed identity is accepted only while it is on the actual primary");
    environment.table.dataset.publicStageLayoutIdentity = `${layout.identity}:newer`;
    assert.equal(canRetainPublicStageLayout(environment.table, shared), false,
      "a different table generation prevents retaining an old complete layout");
    environment.table.dataset.publicStageLayoutIdentity = layout.identity;
    primary.dataset.publicCardJourneyPhase = "parked";
    environment.table.dataset.publicStageLayoutPhase = "parked";
    assert.equal(canRetainPublicStageLayout(environment.table, shared), false,
      "a prior REVEAL cannot survive the actual primary's PARKED phase");
    assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, layout.activity), false,
      "the old REVEAL passive-placement exemption is not applied to an actual PARKED card");
    primary.dataset.publicCardJourneyPhase = "reveal";
    environment.table.dataset.publicStageLayoutPhase = "reveal";
    primary.dataset.publicCardRoomId = "OTHER-ROOM";
    assert.equal(canRetainPublicStageLayout(environment.table, shared), false,
      "retention fails closed when the current physical primary belongs to another room");
    primary.dataset.publicCardRoomId = "ROOM";

    await act(async () => {
      renderer = TestRenderer.create(React.createElement(PublicActivityChip, {
        status: { kind: "response", text: "Waiting for response" }, roomId: "ROOM", viewerId, seatLayoutKey: "4",
      }), { createNodeMock: (element) => element.type === "div" ? chip : null });
    });
    assert.equal(environment.flushAnimationFrameBatch(), 1, "the mounted production PAC has one initial placement frame");
    assert.notEqual(chip.dataset.publicActivityLayout, "shared-reveal",
      "a provider snapshot is not claimed unless its committed generation is on the live primary");
    assert.equal(chip.dataset.publicStageLayoutIdentity, undefined);
    const observer = TestMutationObserver.instances.find((instance) => instance.target === environment.table);
    assert.ok(observer, "the mounted PAC observes its actual table");
    observer.callback([
      { type: "attributes", target: environment.table, attributeName: "data-public-stage-layout-identity" },
      { type: "attributes", target: primary, attributeName: "data-public-stage-layout-identity" },
      { type: "attributes", target: chip, attributeName: "data-public-stage-layout-identity" },
    ]);
    assert.equal(environment.flushAnimationFrameBatch(), 1, "generation changes coalesce through one placement RAF");
    assert.equal(chip.dataset.publicStageLayoutIdentity, undefined,
      "a pending React primary commit never inherits stale shared identity from the PAC");
    await act(async () => renderer.unmount());
    assert.equal(observer.disconnected, true, "the generation observer is cleaned up on unmount");
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    globalThis.MutationObserver = oldMutationObserver;
    globalThis.document.querySelectorAll = originalDocumentQuerySelectorAll;
    environment.restore();
  }
});

test("mounted PAC provider, solver and consumer share the measured Console seam across table geometry", async () => {
  const cases = [
    { scale: 1, gap: 14 }, { scale: 0.96, gap: 14 }, { scale: 1.08, gap: 14 },
    { scale: 1, gap: 0 }, { scale: 1, gap: -14 },
  ];
  const oldMutationObserver = globalThis.MutationObserver;
  class TestMutationObserver {
    constructor(callback) { this.callback = callback; }
    observe() {}
    disconnect() {}
  }
  globalThis.MutationObserver = TestMutationObserver;
  try {
    for (const { scale, gap } of cases) {
      const tableOrigin = { left: 23, top: 31 };
      const tableHeight = 600;
      const tableBottom = tableOrigin.top + tableHeight * scale;
      const consoleRect = { left: tableOrigin.left + (440 * scale - 340) / 2,
        top: tableBottom + gap, width: 340, height: 30 };
      const environment = installLayoutEnvironment({ driveAnimationFrames: true, tableOrigin,
        tableScale: { x: scale, y: scale }, tableHeight, consoleRect });
      const cardFace = { id: `pac-seam-${scale}-${gap}`, kind: "Attack", rank: "7", suit: "♠" };
      const action = actionFor({ type: "single-target", scopeKey: rootEventId, freshEventIds: [] });
      action.sourceId = "upper-seat";
      action.cardFace = cardFace;
      action.cardKind = cardFace.kind;
      action.targetId = "pac-seam-target";
      environment.setMountedJourneyEvents([{ eventId: rootEventId, cardId: cardFace.id }]);
      let stage;
      try {
        await act(async () => {
          stage = mountProductionPublicStage(environment, action, fakeRect(175, 220, 48, 72), { withActivity: true });
        });
        stage.sync();
        await act(async () => { environment.dispatchWindow("resize"); });
        assert.ok(stage.primary && stage.h4 && stage.activity, "the real provider, parked primary, H4 and PAC are mounted");
        const primaryHost = stage.renderer.root.findAll((node) => node.props["data-public-card-primary-card"] === "true"
          && node.props["data-public-card-journey-event-id"] === rootEventId)[0];
        assert.ok(primaryHost);
        assert.equal(primaryHost.props["data-public-card-journey-phase"], "parked");
        const coordinates = publicStageCoordinateSpaceForTable(environment.table);
        const style = primaryHost.props.style;
        const primaryClient = coordinates && publicStageRectFromTableLocal({ left: style.left, top: style.top,
          right: style.left + style.width, bottom: style.top + style.height }, coordinates);
        assert.ok(primaryClient, "the measured production parked primary has finite table-local coordinates");
        stage.primary.getBoundingClientRect = () => fakeRect(primaryClient.left, primaryClient.top,
          primaryClient.right - primaryClient.left, primaryClient.bottom - primaryClient.top);
        const h4Band = fixedPublicH4Band(environment.table);
        assert.ok(h4Band, "the production H4 anchor is measured for the actual parked author");
        stage.h4.getBoundingClientRect = () => fakeRect(h4Band.left, h4Band.top, h4Band.width, h4Band.height);

        const flushFrames = async () => {
          let total = 0;
          for (let index = 0; index < 12; index += 1) {
            let count = 0;
            await act(async () => { count = environment.flushAnimationFrameBatch(); });
            total += count;
            stage.sync();
            if (count === 0) break;
          }
          return total;
        };
        const flushedFrames = await flushFrames();
        const shared = committedPublicStageLayout(environment.table);
        const consoleTop = environment.consoleGuidance.getBoundingClientRect().top;
        const height = shared?.layout.activity.bottom - shared?.layout.activity.top;
        const safePac = shared ? { ...shared.layout.activity, top: consoleTop - height, bottom: consoleTop } : null;
        const safePacAccepted = Boolean(shared && safePac && canPlaceRetainedPublicActivity(environment.table, shared, safePac));
        const actual = { scale, gap, tableBottom, consoleTop, publishedPacBottom: shared?.layout.activity.bottom ?? null,
          providerStatus: environment.table.dataset.publicStageLayoutStatus ?? null,
          providerFailure: environment.table.dataset.publicStageLayoutFailure ?? null, safePacAccepted, flushedFrames };
        assert.ok(shared, `the actual provider/solver should publish this safe current PARKED scene: ${JSON.stringify(actual)}`);
        assert.deepEqual({ publishedPacBottom: shared.layout.activity.bottom, safePacAccepted },
          { publishedPacBottom: consoleTop, safePacAccepted: true },
          `the published PAC and retained consumer must accept the measured Console seam: ${JSON.stringify(actual)}`);
        assert.ok([shared.layout.activity.left, shared.layout.activity.top, shared.layout.activity.right,
          shared.layout.activity.bottom].every(Number.isFinite), "the shared PAC rectangle stays finite");
        assert.equal(shared.layout.scene.phase, "PARKED");
        assert.equal(shared.primaryEventId, rootEventId);
        assert.equal(shared.primaryCardId, cardFace.id);
        assert.equal(shared.announcementEventId, rootEventId, "the actual rendered H4 is part of the shared proof");
        assert.equal(sharedPublicStageMatchesElement(environment.table, shared), true,
          "the current table, parked primary and H4 proof accept the published Console seam");
        assert.equal(stage.activity.style.visibility, "visible");
        assert.equal(stage.activity.dataset.publicActivityLayout, "shared-parked");
        assert.equal(stage.activity.dataset.publicStageLayoutIdentity, shared.layout.identity);

        const originalDocumentQuery = document.querySelectorAll.bind(document);
        const safeControl = environment.createNode("card-pool-target-stage",
          fakeRect(safePac.left + 40, safePac.top + 8, 80, Math.max(1, safePac.bottom - safePac.top - 8)));
        document.querySelectorAll = (selector) => selector.includes(".card-pool-target-stage")
          ? [...originalDocumentQuery(selector), safeControl] : originalDocumentQuery(selector);
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false,
          "a real protected choice control still blocks an overlapping retained PAC");
        document.querySelectorAll = originalDocumentQuery;

        const originalRoom = stage.primary.dataset.publicCardRoomId;
        stage.primary.dataset.publicCardRoomId = "wrong-room";
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false, "wrong room fails closed");
        stage.primary.dataset.publicCardRoomId = originalRoom;
        const originalEvent = stage.primary.dataset.publicCardJourneyEventId;
        stage.primary.dataset.publicCardJourneyEventId = "wrong-event";
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false, "wrong event fails closed");
        stage.primary.dataset.publicCardJourneyEventId = originalEvent;
        const originalViewer = stage.display.dataset.publicCardLayoutViewerId;
        stage.display.dataset.publicCardLayoutViewerId = "wrong-viewer";
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false, "wrong viewer fails closed");
        stage.display.dataset.publicCardLayoutViewerId = originalViewer;
        const originalPhase = stage.primary.dataset.publicCardJourneyPhase;
        stage.primary.dataset.publicCardJourneyPhase = "move";
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false, "wrong phase fails closed");
        stage.primary.dataset.publicCardJourneyPhase = originalPhase;
        const originalIdentity = environment.table.dataset.publicStageLayoutIdentity;
        environment.table.dataset.publicStageLayoutIdentity = `${originalIdentity}:stale`;
        assert.equal(sharedPublicStageMatchesElement(environment.table, shared), false,
          "a wrong current table generation cannot be shared");
        environment.table.dataset.publicStageLayoutIdentity = originalIdentity;
        const originalPrimaryIdentity = stage.primary.dataset.publicStageLayoutIdentity;
        stage.primary.dataset.publicStageLayoutIdentity = `${originalPrimaryIdentity}:stale`;
        assert.equal(sharedPublicStageMatchesElement(environment.table, shared), false,
          "a primary that does not claim the current generation cannot be shared");
        stage.primary.dataset.publicStageLayoutIdentity = originalPrimaryIdentity;
        const originalDocumentFind = document.querySelector.bind(document);
        document.querySelector = (selector) => selector === ".local-player-dock .console-guidance"
          ? null : originalDocumentFind(selector);
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false,
          "a missing measured Console cannot authorize retention");
        document.querySelector = originalDocumentFind;
        environment.consoleGuidance.style.visibility = "hidden";
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false,
          "a hidden/unmeasurable Console cannot authorize retention");
        environment.consoleGuidance.style.visibility = "visible";
        environment.setConsoleRect({ ...consoleRect, height: 0 });
        assert.equal(canPlaceRetainedPublicActivity(environment.table, shared, safePac), false,
          "a zero-height Console measurement cannot authorize retention");
      } finally {
        if (stage?.renderer) await act(async () => stage.renderer.unmount());
        stage?.restore();
        environment.restore();
      }
    }
  } finally {
    if (oldMutationObserver === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = oldMutationObserver;
  }
});

test("real Kirin material parking uses the fixed PAC reserve and fails closed without it", async () => {
  const material = { id: "journey-kirin-material", kind: "KirinBow", rank: "5", suit: "♥" };
  const effect = {
    semantics: "PROVEN",
    eventId: rootEventId,
    effectId: "kirin_bow_damage_about_to_apply",
    effectClass: "EFFECT",
    activationOwnerId: sourceId,
    cards: [material],
    materials: [{ cardId: material.id, ownerId: sourceId, fromZone: "HAND", toZone: "DISCARD" }],
  };
  const frame = createPublicCardEffectFrameView(effect, {
    title: "KIRIN BOW · DAMAGE",
    accessibleLabel: "Journey source used Kirin Bow.",
    activationOwnerName: "Journey source",
    ownerNamesById: { [sourceId]: "Journey source" },
  });
  assert.ok(frame, "the frame is built from the actual accepted physical material");
  const makeAction = () => ({
    ...actionFor(),
    cardFace: material,
    cardKind: material.kind,
    publicCardEffectFrame: frame,
  });

  const available = installLayoutEnvironment({ localPlayerId: sourceId });
  const availableRenderers = [];
  try {
    const result = await renderJourney(makeAction(), sourceId);
    availableRenderers.push(result.renderer);
    const root = result.cards.find((node) => node.props["data-public-card-journey-event-id"] === rootEventId);
    assert.ok(root, "the real public Journey keeps the accepted material card");
    assert.equal(root.props["data-public-card-journey-card-id"], material.id);
    assert.equal(root.props["data-public-card-journey-actor-id"], sourceId);
    assert.equal(root.props["data-public-card-journey-effect-parking-placement"], "above-pac");
    const frameMaterial = root.findByProps({ className: "public-card-effect-frame-material" });
    const frameMaterialFace = frameMaterial.findByProps({ className: "played-card kirinbow red-suit" });
    assert.equal(frameMaterialFace.props["data-public-card-effect-frame-card-id"], material.id);
    assert.equal(frameMaterialFace.props["data-card-face-density"], "full");
    assert.equal(frameMaterialFace.findAllByType("strong").length, 1, "effect-frame CardFace retains full category text");
    const frameBadge = frameMaterialFace.findByProps({ className: "card-rank-suit" });
    assert.equal(frameBadge.children[0], "5");
    assert.equal(frameBadge.findByProps({ className: "card-rank-suit-glyph" }).children.join(""), "♥");
    assert.ok(available.pacBandReads() > 0, "the production Kirin branch measured the fixed PAC reserve");
    const size = parkedCardSize();
    assert.equal(Number(root.props["data-public-card-journey-target-left"]) + size.width / 2, 220,
      "the accepted material stays centered on its real local Hero anchor");
    assert.equal(Number(root.props["data-public-card-journey-target-top"]) + size.height, 507,
      "the existing eight pixel gap above the fixed PAC reserve is preserved");
  } finally {
    for (const renderer of availableRenderers) await act(async () => renderer.unmount());
    available.restore();
  }

  const unavailable = installLayoutEnvironment({ localPlayerId: sourceId, hideConsole: true });
  const unavailableRenderers = [];
  try {
    const result = await renderJourney(makeAction(), sourceId);
    unavailableRenderers.push(result.renderer);
    const root = result.cards.find((node) => node.props["data-public-card-journey-event-id"] === rootEventId);
    assert.equal(root, undefined,
      "without a measurable PAC reserve the public Journey fails closed instead of inventing an above-PAC slot");
  } finally {
    for (const renderer of unavailableRenderers) await act(async () => renderer.unmount());
    unavailable.restore();
  }
});

test("effect-frame target identity fails closed for room, root, viewer, event, or physical-card mismatches", () => {
  const scene = {
    semantics: "PROVEN",
    roomId: "ROOM",
    scopeId: rootEventId,
    interactionId: "journey-interaction",
    eventId: rootEventId,
    cardId: physicalCard.id,
    viewerId,
    phase: "REVEAL",
    generation: 1,
  };
  const layout = {
    identity: "fixture-layout",
    variant: "fixed-bands",
    generation: 1,
    scene,
    safeBounds: { left: 0, top: 0, right: 440, bottom: 620 },
    protectedRects: [],
    announcement: { left: 40, top: 20, right: 400, bottom: 100 },
    card: { left: 175, top: 220, right: 265, bottom: 355 },
    activity: { left: 50, top: 520, right: 390, bottom: 560 },
  };
  const valid = {
    layout,
    roomId: "ROOM",
    rootEventId,
    interactionId: scene.interactionId,
    eventId: rootEventId,
    cardId: physicalCard.id,
    viewerId,
    primaryEventId: rootEventId,
    primaryCardId: physicalCard.id,
    announcementEventId: rootEventId,
    announcementAnchorEventId: null,
  };
  assert.equal(publicStageEffectFrameRevealTargetMatches(valid), true);
  for (const mismatch of [
    { roomId: "OTHER-ROOM" },
    { rootEventId: "OTHER-ROOT" },
    { viewerId: "OTHER-VIEWER" },
    { eventId: "OTHER-EVENT" },
    { cardId: "OTHER-PHYSICAL-CARD" },
  ]) assert.equal(publicStageEffectFrameRevealTargetMatches({ ...valid, ...mismatch }), false);
  assert.equal(publicStageRevealCanRetire({
    phase: "REVEAL", layoutPending: false, safePainted: false, viewerId,
    parkingTargetViewerId: viewerId, parkingTarget: { width: 90, height: 135 }, requireParkingTarget: true,
  }), false, "a missing or mismatched painted identity cannot start or retire the reveal clock");
});

function diagnosticIdentifier(source, diagnostic) {
  const start = diagnostic.start ?? 0;
  let found = null;
  const visit = (node) => {
    if (node.getStart(source) > start || node.end <= start) return;
    if (ts.isIdentifier(node)) {
      found = node;
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function diagnosticIsTypeOnlyReference(source, identifier) {
  const within = (outer, inner) => Boolean(outer
    && outer.getStart(source) <= inner.getStart(source) && outer.end >= inner.end);
  for (let ancestor = identifier.parent; ancestor; ancestor = ancestor.parent) {
    if (ts.isTypeQueryNode(ancestor) && within(ancestor.exprName, identifier)) return false;
    if (ts.isExpressionWithTypeArguments(ancestor)) {
      const heritage = ancestor.parent;
      const declaration = heritage?.parent;
      if (ts.isHeritageClause(heritage) && heritage.token === ts.SyntaxKind.ExtendsKeyword
        && (ts.isClassDeclaration(declaration) || ts.isClassExpression(declaration))) {
        return !within(ancestor.expression, identifier);
      }
    }
    if (ts.isTypeNode(ancestor)) return true;
    if (ts.isAsExpression(ancestor) && within(ancestor.type, identifier)) return true;
    if (ts.isTypeAssertionExpression(ancestor) && within(ancestor.type, identifier)) return true;
    if (ts.isSatisfiesExpression(ancestor) && within(ancestor.type, identifier)) return true;
  }
  return false;
}

test("runtime binding diagnostic classification respects TypeScript AST positions", () => {
  const source = ts.createSourceFile("binding-positions.ts", `
    type TypeName = MissingTypeName;
    type ValueQuery = typeof MissingTypeQuery;
    interface TypeHeritage extends MissingInterfaceBase {}
    class RuntimeHeritage extends MissingClassBase {}
    class TypeImplementation implements MissingImplementationType {}
    const cast = value as MissingCastType;
  `, ts.ScriptTarget.Latest, true);
  const identifiers = new Map();
  const visit = (node) => {
    if (ts.isIdentifier(node) && node.text.startsWith("Missing")) identifiers.set(node.text, node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingTypeName")), true);
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingInterfaceBase")), true);
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingImplementationType")), true);
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingCastType")), true);
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingTypeQuery")), false,
    "type queries resolve a value-space name and are not blanket-ignored");
  assert.equal(diagnosticIsTypeOnlyReference(source, identifiers.get("MissingClassBase")), false,
    "a class extends expression executes at runtime and is not blanket-ignored");
});

test("retained PAC signature and shared trace use the same client-space rectangle", () => {
  const file = path.resolve(process.cwd(), "app/public-activity-chip.tsx");
  const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let signatureTop = null;
  let tracedRect = null;
  const visit = (node) => {
    if (ts.isTemplateExpression(node) && node.head.text.includes("visible:retained:")) {
      signatureTop = node.templateSpans.at(-1)?.expression.getText(source) ?? null;
    }
    if (ts.isCallExpression(node) && node.expression.getText(source) === "recordAttackDodgeUxTrace"
      && node.arguments[0]?.getText(source) === '"public-activity-shared-transition"'
      && ts.isObjectLiteralExpression(node.arguments[1])) {
      const payload = node.arguments[1];
      const reason = payload.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText(source) === "reason");
      if (reason && ts.isPropertyAssignment(reason) && reason.initializer.getText(source) === '"same-scene-safe-reflow"') {
        const rect = payload.properties.find((property) => ts.isPropertyAssignment(property) && property.name.getText(source) === "rect");
        if (rect && ts.isPropertyAssignment(rect)) tracedRect = rect.initializer.getText(source);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(signatureTop, "activityClient.top");
  assert.equal(tracedRect, "activityClient");
});

test("TypeScript semantic bindings resolve across every touched Journey module and direct caller", () => {
  const cwd = process.cwd();
  const configPath = path.join(cwd, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined, "the project tsconfig is readable");
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, cwd, undefined, configPath);
  const originalEightPaths = [
    "app/public-card-display.tsx",
    "app/presentation/journeys/journey-utils.ts",
    "app/presentation/journeys/single-target-card-journey.tsx",
    "app/public-stage-layout-context.tsx",
    "app/presentation/journeys/attack-dodge-card-journey.tsx",
    "app/presentation/journeys/duel-card-journey.tsx",
    "app/presentation/announcement/public-card-announcement.tsx",
    "app/public-upper-anchor.ts",
  ];
  const addedRuntimeScanPaths = [
    "app/public-activity-chip.tsx",
    "app/page.tsx",
    "app/components/game/game-room.tsx",
    "app/presentation/lifecycle/private-hand-arrival-model.ts",
    "app/presentation/lifecycle/use-private-hand-arrivals.ts",
    "app/presentation/projection/attack-dodge.ts",
    "app/presentation/projection/duel.ts",
  ];
  const targetPaths = [...originalEightPaths, ...addedRuntimeScanPaths];
  const targetFiles = targetPaths.map((file) => path.resolve(cwd, file));
  const program = ts.createProgram({ rootNames: targetFiles, options: parsed.options });
  const unresolvedCodes = new Set([2304, 2552, 18004]);
  const diagnosticsByFile = new Map(targetFiles.map((file) => {
    const source = program.getSourceFile(file);
    assert.ok(source, `${path.relative(cwd, file)} is part of the semantic check`);
    return [file, { source, diagnostics: ts.getPreEmitDiagnostics(program, source)
      .filter((diagnostic) => unresolvedCodes.has(diagnostic.code)) }];
  }));
  const unresolved = originalEightPaths.flatMap((relativePath) => {
    const file = path.resolve(cwd, relativePath);
    const { source, diagnostics } = diagnosticsByFile.get(file);
    return diagnostics.map((diagnostic) => {
        const position = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
        return `${path.relative(cwd, file)}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")}`;
      });
  });
  assert.deepEqual(unresolved, [], "the original eight touched renderers, helpers, and Journey callers have no unresolved bindings");

  const addedRuntimeBindings = addedRuntimeScanPaths.flatMap((relativePath) => {
    const file = path.resolve(cwd, relativePath);
    const { source, diagnostics } = diagnosticsByFile.get(file);
    return diagnostics.flatMap((diagnostic) => {
      const identifier = diagnosticIdentifier(source, diagnostic);
      if (identifier && diagnosticIsTypeOnlyReference(source, identifier)) return [];
      const position = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      return [`${relativePath}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${identifier?.getText(source) ?? "<unresolved syntax>"}`];
    });
  });
  assert.deepEqual(addedRuntimeBindings, [], "the PAC, page and private arrival consumers have no unresolved runtime/value references");

  // D52 closes the former Journey-only scan gap.  Scan every first-party
  // runtime module in the merged AI/UX3 tree with the same project options;
  // unresolved names are ignored only when the AST proves they are type-only.
  // This keeps the original strict eight-file assertion above intact while
  // making the wider baseline explicit and reviewable.
  const runtimeDirectories = ["app", "game", "worker", "ai"].map((directory) => path.resolve(cwd, directory));
  const runtimeTargetFiles = parsed.fileNames.filter((file) => !file.endsWith(".d.ts")
    && runtimeDirectories.some((directory) => file === directory || file.startsWith(`${directory}${path.sep}`)));
  const runtimeProgram = ts.createProgram({ rootNames: runtimeTargetFiles, options: parsed.options });
  const runtimeFileSet = new Set(runtimeTargetFiles);
  const runtimeBindings = ts.getPreEmitDiagnostics(runtimeProgram)
    .filter((diagnostic) => unresolvedCodes.has(diagnostic.code) && diagnostic.file && runtimeFileSet.has(diagnostic.file.fileName))
    .flatMap((diagnostic) => {
      const source = diagnostic.file;
      const identifier = diagnosticIdentifier(source, diagnostic);
      if (identifier && diagnosticIsTypeOnlyReference(source, identifier)) return [];
      const position = source.getLineAndCharacterOfPosition(diagnostic.start ?? 0);
      return [`${path.relative(cwd, source.fileName)}:${position.line + 1}:${position.character + 1} TS${diagnostic.code} ${identifier?.getText(source) ?? "<unresolved syntax>"}`];
    });
  assert.deepEqual(runtimeBindings, [], "app/game/worker/ai have no unresolved runtime/value bindings beyond type-only baseline diagnostics");
  const checker = program.getTypeChecker();
  const pageSource = program.getSourceFile(path.resolve(cwd, "app/page.tsx"));
  assert.ok(pageSource, "the page is in the semantic program");
  const pageModuleSymbol = checker.getSymbolAtLocation(pageSource);
  assert.ok(pageModuleSymbol, "the page has a module symbol");
  const decisionPresentationType = checker.getExportsOfModule(pageModuleSymbol)
    .find((symbol) => symbol.name === "DecisionPresentation");
  assert.ok(decisionPresentationType, "the page compatibility export keeps DecisionPresentation available");
  assert.ok(decisionPresentationType.flags & ts.SymbolFlags.Alias,
    "DecisionPresentation remains a direct compatibility alias");
  const decisionPresentationTarget = checker.getAliasedSymbol(decisionPresentationType);
  assert.ok(decisionPresentationTarget.flags & ts.SymbolFlags.TypeAlias,
    "DecisionPresentation resolves to the canonical type alias");

  const singleTarget = program.getSourceFile(path.resolve(cwd, "app/presentation/journeys/single-target-card-journey.tsx"));
  const propNodeStarts = [];
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && node.name.getText(singleTarget) === "zoneTransition") propNodeStarts.push([node.getStart(singleTarget), node.end]);
    ts.forEachChild(node, visit);
  };
  visit(singleTarget);
  assert.equal(propNodeStarts.length, 1, "the real Journey caller passes one narrowly typed equipment claim");
  const propShapeDiagnostics = ts.getPreEmitDiagnostics(program, singleTarget).filter((diagnostic) =>
    diagnostic.start !== undefined && propNodeStarts.some(([start, end]) => diagnostic.start >= start && diagnostic.start < end));
  assert.deepEqual(propShapeDiagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, " ")), [],
    "the rendered zoneTransition claim matches PublicJourneyCard's prop type");
});

test("shared H4 generation wakeup and early-clear diagnostics stay scoped and fail closed", () => {
  const announcement = readFileSync(path.resolve(process.cwd(), "app/presentation/announcement/public-card-announcement.tsx"), "utf8");
  const layoutContext = readFileSync(path.resolve(process.cwd(), "app/public-stage-layout-context.tsx"), "utf8");
  const display = readFileSync(path.resolve(process.cwd(), "app/public-card-display.tsx"), "utf8");
  const observerStart = announcement.indexOf("const sharedPrimarySelector =");
  const observerEnd = announcement.indexOf("const revealTransfer =", observerStart);
  const generationObserver = announcement.slice(observerStart, observerEnd);
  assert.ok(observerStart >= 0 && observerEnd > observerStart);
  for (const attribute of [
    "data-public-stage-layout-scope", "data-public-stage-layout-status", "data-public-stage-layout-phase",
    "data-public-stage-layout-failure", "data-public-stage-layout-identity", "data-public-card-layout-viewer-id",
    "data-public-card-layout-pending", "data-public-card-root-event-id", "data-public-card-interaction-id",
    "data-public-card-viewer-id", "data-public-card-journey-phase",
  ]) assert.ok(generationObserver.includes(attribute), `generation observer watches ${attribute}`);
  assert.match(generationObserver, /anchorObserver\?\.observe\(sharedTable, \{ attributes: true, attributeFilter: tableGenerationAttributes \}\)/,
    "the shared table observer is attributes-only and has no subtree");
  assert.match(generationObserver, /anchorObserver\?\.observe\(display, \{ attributes: true, attributeFilter: displayGenerationAttributes, childList: true \}\)/,
    "the display observer watches only relevant attributes and its direct primary-card additions");
  assert.match(generationObserver, /anchorObserver\.observe\(primary, \{ attributes: true, attributeFilter: primaryGenerationAttributes \}\)/,
    "only exact current primary nodes are observed for generation identity and phase");
  assert.doesNotMatch(generationObserver, /data-public-card-announcement-delivery|data-public-h4-owner/,
    "the placement observer does not observe its own H4 delivery writes");
  assert.match(announcement, /const schedule = \(\) => \{[\s\S]*?if \(frame\) return;[\s\S]*?requestAnimationFrame\(/,
    "all generation and anchor wakeups remain coalesced through the existing single RAF");
  assert.match(announcement, /anchorObserver\?\.disconnect\(\)/,
    "the placement effect disconnects its generation observer on cleanup");

  const clearStart = layoutContext.indexOf("const clear = (reason?: string");
  const clearEnd = layoutContext.indexOf("const observeUnavailableGeometry", clearStart);
  const scopedClear = layoutContext.slice(clearStart, clearEnd);
  assert.ok(clearStart >= 0 && clearEnd > clearStart);
  assert.match(scopedClear, /if \(snapshotRef\.current && canRetainPublicStageLayout\(table, snapshotRef\.current\)\) return;/,
    "an existing safe shared layout is retained without writing an unavailable status");
  assert.match(scopedClear, /if \(reason && scopeId && roomId && viewerId\)/,
    "only a valid current scene receives an early-clear diagnostic");
  assert.match(scopedClear, /setData\(table, "data-public-stage-layout-status", "unavailable"\)/);
  assert.match(scopedClear, /JSON\.stringify\([\s\S]*?\)\.slice\(0, 2400\)/,
    "early-clear diagnostics are bounded");
  for (const reason of ["DISPLAY_MISSING", "PRIMARY_COUNT", "PRIMARY_PHASE_INVALID", "DISPLAY_LAYOUT_PENDING",
    "PRIMARY_IDENTITY_OR_RECT", "H4_AMBIGUOUS_OR_REQUIRED_H4_MISSING", "PAC_BAND_UNMEASURABLE",
    "CONSOLE_UNMEASURABLE", "H4_OR_PAC_DIMENSION_INVALID", "TABLE_COORDINATE_UNAVAILABLE"]) {
    assert.ok(layoutContext.includes(`clear("${reason}"`), `the provider records ${reason}`);
  }

  assert.match(display, /function connectedPublicH4EventCandidates\([\s\S]*?candidate\.dataset\.publicH4EventId === eventId \|\| candidate\.dataset\.publicCardAnnouncementEventId === eventId/,
    "duplicate checks count connected H4s matching either public event identity");
  assert.match(display, /h4Candidates\.length === 1 && announcements\.length === 1/,
    "effect-frame visible-H4 resolution rejects ambiguous connected candidates before selection");
  assert.match(display, /const matchingH4Candidate = matchingH4Candidates\.length === 1 \? matchingH4Candidates\[0\] : null/,
    "ordinary visible-H4 policy rejects a hidden or visible duplicate before paint checks");
  assert.match(display, /Math\.abs\(rect\.left - shared\.layout\.card\.left\)/,
    "shared primary coordinates compare client-space DOMRect edges to the client-space layout");
  assert.doesNotMatch(display, /localRect\.(?:left|top|right|bottom) - shared\.layout\.card\./,
    "table-local coordinates are not compared with the shared client-space rectangle");
});

test("mounted Attack/Dodge H4 keeps the proof-selected physical response over conflicting narration", async () => {
  const environment = installLayoutEnvironment();
  const responseEventId = "mounted-response-copy-dodge-event";
  const attacker = { id: sourceId, name: "Journey source" };
  const defender = { id: "journey-dodge-actor", name: "Journey defender" };
  const target = { id: "journey-target", name: "Journey target" };
  const attack = { id: "mounted-response-copy-attack", kind: "Attack", rank: "7", suit: "♠" };
  const dodge = { id: "mounted-response-copy-dodge", kind: "Dodge", rank: "8", suit: "♥" };
  const narration = publicH4Copy([
    defender, " played ", publicH4CardKindReference("Dodge"), " against ", attacker, "'s ",
    publicH4CardKindReference("Attack"), ".",
  ]);
  const action = actionFor({
    type: "attack-dodge", scopeKey: "mounted-response-copy-attack-scope",
    rootFresh: false, responseFresh: true, deflectionFresh: false,
  });
  Object.assign(action, {
    rootEventId: "mounted-response-copy-attack-event",
    sourceId: attacker.id,
    targetId: target.id,
    cardKind: "Attack",
    cardFace: attack,
    settlement: { eventId: responseEventId, outcome: "ATTACK_BLOCKED_BY_DODGE", exiting: false },
    response: {
      eventId: responseEventId, actorId: defender.id, actorName: defender.name, cardFace: dodge,
      semanticAction: "DODGE", ariaLabel: `${defender.name} played [${dodge.rank}${dodge.suit} Dodge] against ${attacker.name}'s [Attack] on ${target.name}`,
    },
    publicInteractionNarration: {
      eventId: responseEventId, rootEventId: action.rootEventId, actorId: defender.id,
      headline: narration.message, headlineSegments: narration.segments, compactHeadline: narration.message,
      accessibleLabel: narration.message, latestCommittedEventId: responseEventId,
    },
  });
  let stage;
  try {
    await act(async () => {
      stage = mountProductionPublicStage(environment, action, fakeRect(175, 220, 90, 135), {
        sourceName: attacker.name, targetName: target.name,
      });
    });
    stage.sync();
    const renderedH4 = () => stage.renderer.root.findAll((node) =>
      node.props["data-public-card-announcement"] === "true"
      && node.props["data-public-card-announcement-event-id"] === responseEventId).at(-1);
    const textOf = (node) => node.children.map((child) => typeof child === "string" ? child : textOf(child)).join("");
    const expected = `${defender.name} played [${dodge.rank}${dodge.suit} Dodge] against ${attacker.name}'s [${attack.rank}${attack.suit} Attack] on ${target.name}.`;
    const h4 = renderedH4();
    assert.ok(h4, "the production H4 renderer owns the selected response event");
    assert.equal(textOf(h4.findByType("b")), expected);
    assert.equal(h4.findByType("b").props["aria-label"], expected);
    assert.equal(h4.props["data-public-card-copy-source"], "resolved-response");
    assert.equal(h4.props["data-public-card-response-copy-status"], "matched");
    const updatedNarration = publicH4Copy([
      defender, " played ", publicH4CardKindReference("Dodge"), " against ", attacker, "'s ",
      publicH4CardKindReference("Attack"), " (updated narration).",
    ]);
    const updatedAction = {
      ...action,
      publicInteractionNarration: {
        ...action.publicInteractionNarration,
        headline: updatedNarration.message, headlineSegments: updatedNarration.segments,
        compactHeadline: updatedNarration.message, accessibleLabel: updatedNarration.message,
      },
    };
    await act(async () => {
      stage.renderer.update(React.createElement(PublicStageLayoutProvider, {
        roomId: "ROOM", scopeId: updatedAction.rootEventId, viewerId,
        interactionId: updatedAction.interactionId ?? null,
      }, React.createElement(React.Fragment, null, React.createElement(PublicCardDisplay, {
        ...publicCardDisplayProps(updatedAction), sourceName: attacker.name, targetName: target.name,
        key: "display",
      }))));
    });
    stage.sync();
    const rerenderedH4 = renderedH4();
    assert.ok(rerenderedH4, "the same-event rerender remains attached to the selected response");
    assert.equal(textOf(rerenderedH4.findByType("b")), expected,
      "updated kind-only narration cannot replace the selected physical response during measurement/render");
    assert.equal(rerenderedH4.findByType("b").props["aria-label"], expected);

  } finally {
    if (stage?.renderer) await act(async () => stage.renderer.unmount());
    environment.restore();
  }
});
