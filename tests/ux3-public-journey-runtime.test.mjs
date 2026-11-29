import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { readFileSync } from "node:fs";
import React from "react";
import ts from "typescript";
import TestRenderer, { act } from "react-test-renderer";
import { createPublicStageVisibleHoldPolicy, publicStageEffectFrameRevealTargetMatches, publicStageRevealCanRetire } from "../game/public-stage-layout.ts";
import { createPublicCardEffectFrameView, PublicCardDisplay } from "../app/public-card-display.tsx";
import { hasExactZoneTransitionClaim } from "../app/presentation/journeys/journey-utils.ts";
import { parkedCardSize } from "../app/public-upper-anchor.ts";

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

function fakeRect(left, top, width, height) {
  return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height };
}

function installLayoutEnvironment({ localPlayerId = null, hideConsole = false, driveAnimationFrames = false } = {}) {
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  const oldActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  const oldResizeObserver = globalThis.ResizeObserver;
  const defaultStyle = {
    display: "block", visibility: "visible", opacity: "1", overflowX: "visible", overflowY: "visible",
    fontSize: "16px", lineHeight: "19px", marginTop: "0px", paddingTop: "0px", paddingBottom: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px", rowGap: "0px",
  };
  const fakeNode = (className = "", rect = fakeRect(0, 0, 1, 1)) => ({
    className,
    classList: { contains: (name) => className.split(/\s+/).includes(name) },
    dataset: {},
    style: { cssText: "", setProperty() {} },
    inert: false,
    parentElement: null,
    append() {},
    remove() {},
    setAttribute() {},
    removeAttribute() {},
    querySelector(selector) { return selector === "b" ? fakeNode("public-card-probe-title") : null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() {
      if (this.className.includes("public-card-display-journey-copy")) return fakeRect(0, 0, 424, 70);
      if (this.className.includes("public-activity-chip")) return fakeRect(0, 0, 340, 45);
      return rect;
    },
  });
  const upperSeat = fakeNode("opponent-player-card", fakeRect(180, 20, 80, 90));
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
  const consoleGuidance = fakeNode("console-guidance", fakeRect(50, 560, 340, 30));
  consoleGuidance.getBoundingClientRect = () => {
    pacBandReads += 1;
    return hideConsole ? fakeRect(0, 0, 0, 0) : fakeRect(50, 560, 340, 30);
  };
  const board = fakeNode("player-board", fakeRect(0, 0, 440, 620));
  board.dataset.playerCount = "4";
  const equipmentFace = fakeNode("local-zone-card", fakeRect(176, 510, 34, 51));
  equipmentFace.dataset.equipmentId = physicalCard.id;
  const equipmentSlot = fakeNode("local-equipment-slot", fakeRect(176, 510, 34, 51));
  equipmentSlot.dataset.playerEquipmentSlotOwner = sourceId;
  equipmentSlot.dataset.slot = "weapon";
  equipmentSlot.querySelectorAll = (selector) => selector === "[data-equipment-id]" ? [equipmentFace] : [];
  const table = fakeNode("play-table", fakeRect(0, 0, 440, 620));
  const localHero = fakeNode("local-hero-card", fakeRect(185, 300, 70, 80));
  const localDock = fakeNode("local-player-dock", fakeRect(180, 280, 80, 120));
  localDock.dataset.playerAnchor = localPlayerId ?? "journey-source";
  localDock.classList = { contains: (name) => name === "local-player-dock" };
  localDock.querySelector = (selector) => selector === ".local-hero-card" ? localHero : null;
  Object.assign(table, {
    clientWidth: 440, clientHeight: 620, offsetWidth: 440, offsetHeight: 620, clientLeft: 0, clientTop: 0,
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
      if (selector === "[data-player-equipment-slot-owner][data-slot]") return [equipmentSlot];
      if (selector === "[data-player-anchor]") return [...(localPlayerId ? [localDock, upperSeat] : [upperSeat]), ...delayedAnchors.values()];
      if (selector === "[data-public-card-journey-event-id]") return [...mountedJourneyElements.values()];
      return [];
    },
  };
  globalThis.window = {
    innerWidth: 440,
    innerHeight: 894,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ ...defaultStyle }),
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
  };
  return {
    restore, table, consoleGuidance, pacBandReads: () => pacBandReads, addDelayedAnchor, setMountedJourneyEvents,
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
  const addedRuntimeScanPaths = ["app/public-activity-chip.tsx", "app/page.tsx"];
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
  assert.deepEqual(addedRuntimeBindings, [], "the PAC and page consumers have no unresolved runtime/value references");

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
