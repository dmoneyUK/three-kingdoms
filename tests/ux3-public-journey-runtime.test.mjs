import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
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

function installLayoutEnvironment({ localPlayerId = null, hideConsole = false } = {}) {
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
      if (selector === "[data-player-anchor]") return localPlayerId ? [localDock, upperSeat] : [upperSeat];
      return [];
    },
  };
  globalThis.window = {
    innerWidth: 440,
    innerHeight: 894,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ ...defaultStyle }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
  };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = undefined;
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
  return { restore, table, consoleGuidance, pacBandReads: () => pacBandReads };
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
