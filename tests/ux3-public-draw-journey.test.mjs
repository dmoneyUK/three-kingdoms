import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { publicStationaryCardPlacement } from "../app/public-upper-anchor.ts";
import { layoutPublicResultCards } from "../app/public-result-layout.ts";
import { publicStageRectFromTableLocal, publicStageRectToTableLocal } from "../game/public-stage-layout.ts";
import { CONCEALED_CARD_BACK_METRICS, concealedCardBackStyleVariables } from "../app/concealed-card-back.tsx";
import {
  projectPublicDrawJourney,
  samePublicDrawJourneyIdentity,
} from "../app/presentation/projection/public-draw-journey.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const identity = {
  interactionId: "draw-interaction",
  rootFrameId: "draw-root-frame",
  checkpointId: "draw-checkpoint",
  presentationRevision: 4,
};

test("target-pool backs keep their selection footprint while Draw uses public-result sizing", () => {
  assert.deepEqual(CONCEALED_CARD_BACK_METRICS, { width: 44, height: 66, gap: 3 });
  assert.deepEqual({
    width: concealedCardBackStyleVariables["--concealed-card-back-width"],
    height: concealedCardBackStyleVariables["--concealed-card-back-height"],
    gap: concealedCardBackStyleVariables["--concealed-card-back-gap"],
  }, { width: "44px", height: "66px", gap: "3px" });
  for (const amount of [1, 2, 3]) {
    const layout = layoutPublicResultCards(amount, { width: 400, height: 700 }, { centerX: 200, centerY: 350 }, {
      maxCardWidth: 90, minCardWidth: 42,
    });
    assert.ok(layout);
    assert.equal(layout.cardWidth, 90);
    assert.equal(layout.cardHeight, 130);
    assert.equal(layout.columns, amount);
  }
});

function resultGroupRect(layout) {
  return {
    left: Math.min(...layout.placements.map(({ centerX }) => centerX - layout.cardWidth / 2)),
    top: Math.min(...layout.placements.map(({ centerY }) => centerY - layout.cardHeight / 2)),
    right: Math.max(...layout.placements.map(({ centerX }) => centerX + layout.cardWidth / 2)),
    bottom: Math.max(...layout.placements.map(({ centerY }) => centerY + layout.cardHeight / 2)),
  };
}

function resultGroupGap(layout) {
  return layout.columns < 2 ? 0 : layout.placements[1].centerX - layout.placements[0].centerX - layout.cardWidth;
}

function testResultLayout(amount, center = { centerX: 200, centerY: 350 }, bounds = { width: 400, height: 700 }) {
  return layoutPublicResultCards(amount, bounds, center, { maxCardWidth: 90, minCardWidth: 42 });
}

function destinationRectFor(groupRect, targetRect) {
  const width = groupRect.right - groupRect.left;
  const height = groupRect.bottom - groupRect.top;
  const targetWidth = targetRect.right - targetRect.left;
  const targetHeight = targetRect.bottom - targetRect.top;
  const scale = Math.min(1, targetWidth / width, targetHeight / height);
  const scaledWidth = width * scale;
  const scaledHeight = height * scale;
  const centerX = (targetRect.left + targetRect.right) / 2;
  const centerY = (targetRect.top + targetRect.bottom) / 2;
  return { left: centerX - scaledWidth / 2, top: centerY - scaledHeight / 2,
    width: scaledWidth, height: scaledHeight, scale };
}

function outcomeChange(actorId, amount = 2, overrides = {}) {
  return { kind: "CARD_DRAWN", playerId: actorId, amount, fromZone: "DECK", toZone: "HAND", ...overrides };
}

function drawFixture({ kind = "normal-draw", amount = 2, eventId = "draw-result", order = 51,
  actorId = "opponent", rootEventId = kind === "normal-draw" ? eventId : "draw-root",
  resolutionId = "draw-resolution", overrides = {}, } = {}) {
  const effect = kind === "normal-draw"
    ? { kind: "draw_phase" }
    : { kind: "draw", label: "Something Out of Nothing" };
  const source = kind === "normal-draw"
    ? { kind: "phase", label: "Draw Phase" }
    : { kind: "card", label: "Something Out of Nothing" };
  const change = outcomeChange(actorId, amount);
  const event = {
    id: eventId, type: "message", publicSequence: order, resolutionId, actorId,
    finalResult: kind === "draw-two", effectNotice: kind === "draw-two",
    publicFact: {
      semantics: "PROVEN", visibility: "PUBLIC", interactionId: identity.interactionId,
      frameId: "draw-root-frame", rootEventId, category: "EFFECT_APPLIED", actorId,
      affectedPlayerIds: [actorId], committedIdentity: structuredClone(identity),
      effect, label: source.label,
      committedOutcome: { source, changes: [structuredClone(change)] },
    },
  };
  const boundFact = {
    semantics: "PROVEN", visibility: "PUBLIC", identity: structuredClone(identity),
    eventId, resolutionId, order, frameId: "draw-root-frame", rootEventId,
    category: "EFFECT_APPLIED", actorId, affectedPlayerIds: [actorId],
    label: source.label, effect,
    committedOutcome: {
      semantics: "PROVEN", visibility: "PUBLIC", eventId, identity: structuredClone(identity), order,
      rootEventId, frameId: "draw-root-frame", category: "EFFECT_APPLIED",
      actorId, affectedPlayerIds: [actorId], source, changes: [change],
    },
  };
  Object.assign(event, overrides.event ?? {});
  Object.assign(boundFact, overrides.fact ?? {});
  const root = kind === "draw-two" ? {
    id: rootEventId, type: "card", action: "play", publicSequence: order - 3,
    resolutionId, cardKind: "DrawTwo", presentation: true,
    ...(overrides.root ?? {}),
  } : null;
  return { event, fact: boundFact, root };
}

function projection(fixture, overrides = {}) {
  return projectPublicDrawJourney({
    scope: { roomCode: "ROOM-1", viewerId: "viewer", sessionEpoch: 3, turnEpoch: 9 },
    currentFacts: [fixture.fact], retainedFacts: [],
    timeline: [fixture.event, ...(fixture.root ? [fixture.root] : [])],
    freshEventIds: new Set([fixture.event.id]),
    publicOpponentIds: new Set(["opponent", "other-opponent"]),
    ...overrides,
  });
}

test("projects only bound normal Draw Phase counts 1–3 to public opponents", () => {
  for (const amount of [1, 2, 3]) {
    const fixture = drawFixture({ amount });
    const journey = projection(fixture);
    assert.deepEqual(journey, {
      scope: { roomCode: "ROOM-1", viewerId: "viewer", sessionEpoch: 3, turnEpoch: 9 },
      eventId: fixture.event.id, rootEventId: fixture.event.id,
      recipientId: "opponent", order: fixture.event.publicSequence,
      amount, kind: "normal-draw",
    });
    assert.equal("cardId" in journey, false);
    assert.equal("face" in journey, false);
  }
});

test("projects successful DrawTwo only from its exact preceding public root", () => {
  const fixture = drawFixture({ kind: "draw-two", amount: 2 });
  assert.equal(projection(fixture)?.kind, "draw-two");
  assert.equal(projection(fixture)?.rootEventId, fixture.root.id);
});

test("checks optional public DrawTwo root identity and causal linkage", () => {
  const valid = drawFixture({ kind: "draw-two" });
  valid.root.publicFactPresent = true;
  valid.root.publicFact = {
    semantics: "PROVEN", visibility: "PUBLIC", interactionId: identity.interactionId,
    frameId: "draw-root-frame", rootEventId: valid.root.id, category: "CARD_PLAYED",
    actorId: "opponent", committedIdentity: structuredClone(identity),
  };
  assert.equal(projection(valid)?.kind, "draw-two");
  const wrongInteraction = structuredClone(valid);
  wrongInteraction.root.publicFact.interactionId = "different-interaction";
  assert.equal(projection(wrongInteraction), null);
  const wrongFrame = structuredClone(valid);
  wrongFrame.root.publicFact.committedIdentity.rootFrameId = "different-frame";
  assert.equal(projection(wrongFrame), null);
  const missingFact = structuredClone(valid);
  delete missingFact.root.publicFact;
  assert.equal(projection(missingFact), null);
});

test("attributes production-shaped DrawTwo from its linked committed result and checks any root actor proof", () => {
  const productionRoot = drawFixture({ kind: "draw-two" });
  assert.equal("actorId" in productionRoot.root, false);
  assert.equal("publicFact" in productionRoot.root, false);
  assert.equal(projection(productionRoot)?.recipientId, "opponent",
    "the exact validated result binds its actor and root event without synthesizing root actor metadata");
  assert.equal(projection(productionRoot, { currentFacts: [], retainedFacts: [] }), null,
    "a matching root/resolution without the authoritative linked result is insufficient");

  const contradictoryActor = drawFixture({ kind: "draw-two", overrides: { root: { actorId: "other-opponent" } } });
  assert.equal(projection(contradictoryActor), null, "present root actor metadata must agree with the linked result");
  const malformedActor = drawFixture({ kind: "draw-two", overrides: { root: { actorId: 42 } } });
  assert.equal(projection(malformedActor), null, "present malformed root actor metadata must fail closed");

  const validatedLegacyRoot = drawFixture({ kind: "draw-two" });
  const rootFact = {
    semantics: "PROVEN", visibility: "PUBLIC", identity: structuredClone(identity),
    eventId: validatedLegacyRoot.root.id, resolutionId: validatedLegacyRoot.root.resolutionId,
    order: validatedLegacyRoot.root.publicSequence, frameId: "draw-root-frame",
    rootEventId: validatedLegacyRoot.root.id, category: "CARD_PLAYED", actorId: "opponent",
    affectedPlayerIds: ["opponent"],
  };
  validatedLegacyRoot.root.publicFactPresent = true;
  validatedLegacyRoot.root.publicFact = {
    ...rootFact, interactionId: identity.interactionId, committedIdentity: structuredClone(identity),
  };
  assert.equal(projection(validatedLegacyRoot, { currentFacts: [validatedLegacyRoot.fact, rootFact] })?.kind, "draw-two");

  for (const mutate of [
    (fixture) => { fixture.root.publicFact = { semantics: "PROVEN", visibility: "PUBLIC", interactionId: identity.interactionId,
      frameId: "wrong-frame", rootEventId: fixture.root.id, category: "CARD_PLAYED", actorId: "opponent" }; },
    (fixture) => { fixture.root.publicFact = { semantics: "PROVEN", visibility: "PUBLIC", interactionId: identity.interactionId,
      frameId: "draw-root-frame", rootEventId: fixture.root.id, category: "CARD_PLAYED", actorId: "other-opponent" }; },
    (fixture) => { fixture.root.publicFact = { semantics: "PROVEN", visibility: "PUBLIC", interactionId: identity.interactionId,
      frameId: "draw-root-frame", rootEventId: "different-root", category: "CARD_PLAYED", actorId: "opponent" }; },
  ]) {
    const fixture = drawFixture({ kind: "draw-two" });
    fixture.root.publicFactPresent = true;
    mutate(fixture);
    assert.equal(projection(fixture), null);
  }
});

test("the public Draw result keeps one exact canonical identity comparison", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/presentation/projection/public-draw-journey.ts", import.meta.url), "utf8");
  assert.equal((source.match(/!sameIdentity\(rawIdentity, bound\.identity\)/g) ?? []).length, 1);
  assert.doesNotMatch(source, /validatedRootProvesActor|projectedRootProvesActor/);
});

test("rejects optional raw timeline bindings that contradict the canonical Draw result", () => {
  const mutations = [
    (fixture) => { fixture.event.publicFact.eventId = "wrong-event"; },
    (fixture) => { fixture.event.publicFact.resolutionId = "wrong-resolution"; },
    (fixture) => { fixture.event.publicFact.order = 999; },
    (fixture) => { fixture.event.publicFact.identity = { ...identity, presentationRevision: 99 }; },
    (fixture) => { fixture.event.publicFact.committedOutcome.eventId = "wrong-event"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.order = 999; },
    (fixture) => { fixture.event.publicFact.committedOutcome.rootEventId = "wrong-root"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.frameId = "wrong-frame"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.category = "CARD_OBTAINED"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.actorId = "other-opponent"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.affectedPlayerIds = ["other-opponent"]; },
    (fixture) => { fixture.event.publicFact.committedOutcome.source.label = "Other effect"; },
    (fixture) => { fixture.event.publicFact.committedOutcome.changes[0].amount = 1; },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const fixture = drawFixture();
    mutate(fixture);
    assert.equal(projection(fixture), null, `contradictory optional binding ${index} must fail closed`);
  }
});

test("coalesces only equivalent current and retained replicas before candidate selection", () => {
  const fixture = drawFixture();
  const result = projection(fixture, { retainedFacts: [structuredClone(fixture.fact)] });
  assert.equal(result?.eventId, fixture.event.id);
  const conflict = structuredClone(fixture.fact);
  conflict.committedOutcome.changes[0].amount = 1;
  assert.equal(projection(fixture, { retainedFacts: [conflict] }), null);
});

test("rejects duplicate timeline IDs, public orders and same-order fact conflicts", () => {
  const fixture = drawFixture();
  assert.equal(projection(fixture, { timeline: [fixture.event, fixture.event] }), null);
  const duplicateOrder = { ...fixture.event, id: "other-public-event" };
  assert.equal(projection(fixture, { timeline: [fixture.event, duplicateOrder] }), null);
  const otherFact = structuredClone(fixture.fact);
  otherFact.eventId = "other-event";
  assert.equal(projection(fixture, { retainedFacts: [otherFact] }), null);
});

test("rejects missing, zero, oversized, noninteger, or non-DECK-to-HAND results", () => {
  for (const amount of [0, 4, 1.5]) {
    assert.equal(projection(drawFixture({ amount })), null, `amount ${amount}`);
  }
  for (const zone of [{ fromZone: "DISCARD" }, { toZone: "EQUIPMENT" }]) {
    const fixture = drawFixture();
    Object.assign(fixture.fact.committedOutcome.changes[0], zone);
    Object.assign(fixture.event.publicFact.committedOutcome.changes[0], zone);
    assert.equal(projection(fixture), null);
  }
});

test("rejects wrong actor, recipient, affected set, category, frame, root, order and revision", () => {
  const mutations = [
    (fixture) => { fixture.event.actorId = "other-opponent"; },
    (fixture) => { fixture.fact.actorId = "other-opponent"; fixture.fact.committedOutcome.actorId = "other-opponent"; },
    (fixture) => { fixture.fact.affectedPlayerIds = ["other-opponent"]; fixture.fact.committedOutcome.affectedPlayerIds = ["other-opponent"]; },
    (fixture) => { fixture.fact.category = "CARD_OBTAINED"; fixture.fact.committedOutcome.category = "CARD_OBTAINED"; fixture.event.publicFact.category = "CARD_OBTAINED"; },
    (fixture) => { fixture.event.publicFact.frameId = "wrong-frame"; },
    (fixture) => { fixture.event.publicFact.rootEventId = "wrong-root"; },
    (fixture) => { fixture.event.publicSequence += 1; },
    (fixture) => { fixture.event.publicFact.committedIdentity.presentationRevision += 1; },
    (fixture) => { fixture.fact.committedOutcome.identity.presentationRevision += 1; },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const fixture = drawFixture();
    mutate(fixture);
    assert.equal(projection(fixture), null, `mutation ${index} must fail closed`);
  }
});

test("rejects generic, skill, transfer, initial-deal, cancellation and unsupported-source events", () => {
  const unsupported = [
    { effect: { kind: "draw" }, source: { kind: "other" } },
    { effect: { kind: "draw" }, source: { kind: "skill", label: "Heroic" } },
    { effect: { kind: "draw" }, source: { kind: "phase", label: "Draw Phase" } },
  ];
  for (const fields of unsupported) {
    const fixture = drawFixture();
    Object.assign(fixture.fact, { effect: fields.effect });
    Object.assign(fixture.fact.committedOutcome, { source: fields.source });
    Object.assign(fixture.event.publicFact, { effect: fields.effect });
    Object.assign(fixture.event.publicFact.committedOutcome, { source: fields.source });
    assert.equal(projection(fixture), null);
  }
  const privateEvent = drawFixture();
  privateEvent.event.privateToPlayerId = "opponent";
  assert.equal(projection(privateEvent), null);
  const initialDeal = drawFixture();
  initialDeal.event.initialDeal = true;
  assert.equal(projection(initialDeal), null);
  const cancelled = drawFixture({ kind: "draw-two" });
  cancelled.event.finalResult = false;
  assert.equal(projection(cancelled), null);
});

test("rejects DrawTwo without a unique preceding public root, matching resolution or final success", () => {
  const badRoots = [
    { type: "cards" },
    { action: "discard" },
    { cardKind: "Steal" },
    { publicSequence: 99 },
    { resolutionId: "other-resolution" },
    { actorId: "other-opponent" },
  ];
  for (const root of badRoots) {
    const fixture = drawFixture({ kind: "draw-two" });
    Object.assign(fixture.root, root);
    assert.equal(projection(fixture), null, JSON.stringify(root));
  }
  const missingRoot = drawFixture({ kind: "draw-two" });
  assert.equal(projection(missingRoot, { timeline: [missingRoot.event] }), null);
  const duplicateRoot = drawFixture({ kind: "draw-two" });
  assert.equal(projection(duplicateRoot, { timeline: [duplicateRoot.event, duplicateRoot.root, { ...duplicateRoot.root }] }), null);
});

test("accepts positive DrawTwo after a restored Negation result, never its narration alone", () => {
  const fixture = drawFixture({ kind: "draw-two" });
  const restored = {
    id: "restored-notice", type: "message", publicSequence: 49,
    publicFact: { category: "EFFECT_RESTORED" },
  };
  assert.equal(projection(fixture, {
    timeline: [restored, fixture.root, fixture.event],
    freshEventIds: new Set([restored.id, fixture.root.id, fixture.event.id]),
  })?.kind, "draw-two");
  const narrationOnly = drawFixture({ kind: "draw-two" });
  narrationOnly.event.publicFact.committedOutcome.changes = [];
  narrationOnly.fact.committedOutcome.changes = [];
  assert.equal(projection(narrationOnly), null);
});

test("fails closed for own draw, initial-seen replay, stale scope and a newer incompatible action", () => {
  const fixture = drawFixture();
  assert.equal(projection(fixture, { scope: { ...fixture.fact.identity, roomCode: "ROOM-1", viewerId: "opponent", sessionEpoch: 1, turnEpoch: 1 } }), null);
  assert.equal(projection(fixture, { freshEventIds: new Set() }), null);
  assert.equal(projection(fixture, { scope: { roomCode: "ROOM-1", viewerId: "viewer", sessionEpoch: -1, turnEpoch: 2 } }), null);
  const later = { id: "later-play", type: "card", action: "play", publicSequence: 52, cardKind: "Attack" };
  assert.equal(projection(fixture, {
    timeline: [fixture.event, later], freshEventIds: new Set([fixture.event.id, later.id]),
  }), null);
});

test("chooses only the newest eligible co-arriving draw result", () => {
  const first = drawFixture({ eventId: "first-result", order: 51 });
  const second = drawFixture({ eventId: "second-result", order: 53, actorId: "other-opponent" });
  const secondRaw = structuredClone(second.fact);
  const result = projectPublicDrawJourney({
    scope: { roomCode: "ROOM-1", viewerId: "viewer", sessionEpoch: 3, turnEpoch: 9 },
    currentFacts: [first.fact, secondRaw], retainedFacts: [],
    timeline: [first.event, second.event],
    freshEventIds: new Set([first.event.id, second.event.id]),
    publicOpponentIds: new Set(["opponent", "other-opponent"]),
  });
  assert.equal(result?.eventId, "second-result");
});

test("candidate one-shot identity includes all scope and committed public fields", () => {
  const fixture = drawFixture();
  const first = projection(fixture);
  assert.equal(samePublicDrawJourneyIdentity(first, structuredClone(first)), true);
  assert.equal(samePublicDrawJourneyIdentity(first, { ...first, amount: 1 }), false);
  assert.equal(samePublicDrawJourneyIdentity(first, { ...first, scope: { ...first.scope, turnEpoch: 10 } }), false);
});

test("GameRoom composition has one fresh ingress and never imports private Hand or gameplay completion owners", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  const projectionSource = await readFile(new URL("../app/presentation/projection/public-draw-journey.ts", import.meta.url), "utf8");
  const view = await readFile(new URL("../app/presentation/journeys/public-draw-journey-view.tsx", import.meta.url), "utf8");
  const backLeaf = await readFile(new URL("../app/concealed-card-back.tsx", import.meta.url), "utf8");
  const stage = await readFile(new URL("../app/components/game/public-stage-view.tsx", import.meta.url), "utf8");
  const fastRunner = await readFile(new URL("../tests/run-fast-tests.mjs", import.meta.url), "utf8");
  assert.equal((source.match(/projectPublicDrawJourney\(/g) ?? []).length, 1);
  assert.match(source, /freshEventIds/);
  assert.match(source, /event\.actorId !== undefined \? \{ actorId: event\.actorId \} : \{\}/,
    "GameRoom must preserve malformed-present actor metadata for projector rejection");
  assert.match(source, /visibleInfoCard \|\| infoHero/);
  assert.doesNotMatch(projectionSource, /PrivateHandTransfer|privateHandEvents|myHand|GameplayAction|onAction|completePublic|PACE/i);
  assert.doesNotMatch(projectionSource, /card\.id|cardId|suit|rank|CardFace/i);
  assert.doesNotMatch(view, /\bmyHand\b|\bcardId\b|\bCardFace\b|\bonAction\b|\bPACE\b|\bsuit\b|\brank\b/i);
  assert.match(view, /ConcealedCardBack key=\{index\} backRole="draw"/);
  assert.match(backLeaf, /data-public-draw-back/);
  assert.match(view, /publicStageCoordinateSpaceForTable/);
  assert.match(view, /publicStageRectToTableLocal/);
  assert.match(view, /publicStationaryCardPlacement/);
  assert.match(stage, /drawJourney\?: ComponentProps/);
  assert.match(stage, /<PublicDrawJourneyView/);
  assert.equal((fastRunner.match(/tests\/ux3-public-draw-journey\.test\.mjs/g) ?? []).length, 1);
});

function mountedDrawDom(candidate, options = {}) {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const scaleX = options.scaleX ?? 2;
  const scaleY = options.scaleY ?? 2;
  const coordinates = { originLeft: 10, originTop: 20, borderLeft: 2, borderTop: 3, scaleX, scaleY };
  const fromLocal = (local) => rect(
    coordinates.originLeft + (local.left + coordinates.borderLeft) * scaleX,
    coordinates.originTop + (local.top + coordinates.borderTop) * scaleY,
    coordinates.originLeft + (local.right + coordinates.borderLeft) * scaleX,
    coordinates.originTop + (local.bottom + coordinates.borderTop) * scaleY,
  );
  const makeStyle = () => ({
    cssText: "", width: "", height: "", display: "block", visibility: "visible", opacity: "1",
    setProperty(key, value) { this[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value; },
  });
  const element = (className, dataset = {}, bounds = null, children = []) => {
    const node = {
      isConnected: true, className, dataset, style: makeStyle(), children, parentElement: null,
      classList: { contains: (value) => className.split(" ").includes(value) },
      setAttribute() {}, removeAttribute() {}, append(...items) { items.forEach((item) => { item.parentElement = this; this.children.push(item); }); },
      remove() { this.parentElement?.removeChild?.(this); this.isConnected = false; },
      removeChild(item) { this.children = this.children.filter((child) => child !== item); item.parentElement = null; },
      querySelectorAll(selector) {
        if (selector === ".opponent-hero-portrait") return children.filter((child) => child.classList.contains("opponent-hero-portrait"));
        return [];
      },
      querySelector(selector) {
        if (selector === "b") return this.children.find((child) => child.tagName === "B") ?? null;
        if (selector === ".public-negation-narration-support") return this.children.find((child) => child.className.includes("public-negation-narration-support")) ?? null;
        return null;
      },
      getBoundingClientRect() {
        if (bounds) return bounds;
        const width = Number.parseFloat(this.style.width) || 0;
        const height = this.className.includes("public-card-display") ? 66 : 56;
        return rect(0, 0, width * scaleX, height * scaleY);
      },
    };
    return node;
  };
  const portrait = element("opponent-hero-portrait", {}, fromLocal({ left: 187, top: 36, right: 213, bottom: 66 }));
  const anchor = element("opponent-player-card", { playerAnchor: candidate.recipientId },
    fromLocal(options.seatRect ?? { left: 130, top: 30, right: 270, bottom: 100 }), [portrait]);
  const h4 = element("public-interaction-event-announcement", { publicH4EventId: candidate.eventId },
    fromLocal({ left: 18, top: 112, right: 382, bottom: 154 }));
  h4.style.zIndex = "40";
  const activityChip = options.activityChip
    ? element("public-activity-chip", { publicActivityChip: "true" }, fromLocal(options.activityChip)) : null;
  if (activityChip) activityChip.style.zIndex = "35";
  const blockers = (options.blockers ?? []).map((bounds) => element("player-square", {}, bounds));
  const otherSeats = (options.otherSeats ?? []).map((bounds, index) => element(
    "opponent-player-card", { playerAnchor: `other-seat-${index}` }, bounds,
  ));
  const playerBoard = element("player-board", { playerCount: "4" }, fromLocal({ left: 0, top: 0, right: 400, bottom: 120 }));
  const consoleGuidance = element("console-guidance", {}, fromLocal({ left: 80, top: 620, right: 320, bottom: 660 }));
  const dock = element("local-player-dock", {}, fromLocal({ left: 0, top: 555, right: 400, bottom: 700 }));
  const seat = anchor;
  const activePhysical = [];
  const table = {
    isConnected: true, clientWidth: 400, clientHeight: 700, clientLeft: 2, clientTop: 3,
    offsetWidth: 400, offsetHeight: 700,
    getBoundingClientRect: () => rect(10, 20, 10 + 400 * scaleX, 20 + 700 * scaleY),
    append(node) { node.parentElement = this; node.isConnected = true; },
    removeChild(node) { node.parentElement = null; node.isConnected = false; },
    closest: () => null,
    querySelector(selector) { return selector === ".player-board" ? playerBoard : null; },
    querySelectorAll(selector) {
      if (selector === ".player-board > [data-player-anchor]") return [seat];
      if (selector === "[data-public-h4-event-id]") return options.missingH4 ? [] : [h4];
      if (selector.startsWith(".public-card-journey-card")) return activePhysical;
      if (selector === "[data-player-anchor]") return options.missingAnchor ? [] : [anchor];
      if (selector === "[data-public-activity-chip='true']") return activityChip ? [activityChip] : [];
      if (selector.includes(".opponent-player-card")) return [anchor, ...otherSeats, ...blockers, ...(activityChip ? [activityChip] : [])];
      return [];
    },
  };
  const stationaryRect = (drawCandidate) => {
    const layout = testResultLayout(drawCandidate.amount);
    const local = resultGroupRect(layout);
    return fromLocal(local);
  };
  let rootRect = null;
  const rootElement = {
    isConnected: true,
    closest: (selector) => selector === ".play-table" ? table : null,
    getBoundingClientRect: () => rootRect ?? stationaryRect(candidate),
  };
  const eventListeners = new Map();
  const mockWindow = {
    matchMedia: () => ({ matches: options.reducedMotion === true,
      addEventListener() {}, removeEventListener() {} }),
    innerWidth: 1200, innerHeight: 900,
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1",
      fontSize: "16px", lineHeight: "20px", marginTop: "4px", paddingTop: "0px", paddingBottom: "0px",
      borderTopWidth: "0px", borderBottomWidth: "0px", rowGap: "0px" }),
    addEventListener(type, callback) { eventListeners.set(type, callback); },
    removeEventListener(type) { eventListeners.delete(type); },
    visualViewport: null,
  };
  const mockDocument = {
    visibilityState: options.hidden ? "hidden" : "visible",
    createElement(tagName) {
      const node = element(tagName.toLowerCase(), {});
      node.tagName = tagName.toUpperCase();
      if (tagName === "b") node.children = [];
      return node;
    },
    querySelector(selector) {
      if (selector === ".local-player-dock .console-guidance") return consoleGuidance;
      if (selector === ".local-player-dock") return dock;
      return null;
    },
    querySelectorAll(selector) {
      return selector === ".card-details-panel, .hero-details-panel" && options.details
        ? [element("card-details-panel", {}, fromLocal({ left: 10, top: 20, right: 100, bottom: 180 }))] : [];
    },
    addEventListener() {}, removeEventListener() {},
  };
  return { table, rootElement, activePhysical, stationaryRect, coordinates, mockWindow, mockDocument, eventListeners,
    portrait, seat, h4, activityChip, blockers, otherSeats, consoleGuidance, dock, fromLocal,
    setRootRect: (nextRect) => { rootRect = nextRect; } };
}

async function withMountedView(candidate, options, run) {
  const { PublicDrawJourneyView } = await import("../app/presentation/journeys/public-draw-journey-view.tsx");
  const dom = mountedDrawDom(candidate, options);
  const oldWindow = globalThis.window;
  const oldDocument = globalThis.document;
  const setTimer = globalThis.setTimeout;
  const clearTimer = globalThis.clearTimeout;
  const setRaf = globalThis.requestAnimationFrame;
  const clearRaf = globalThis.cancelAnimationFrame;
  const frames = new Map();
  const timers = new Map();
  let nextFrame = 0;
  let nextTimer = 0;
  globalThis.window = dom.mockWindow;
  globalThis.document = dom.mockDocument;
  globalThis.requestAnimationFrame = (callback) => { const id = ++nextFrame; frames.set(id, callback); return id; };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  dom.mockWindow.requestAnimationFrame = globalThis.requestAnimationFrame;
  dom.mockWindow.cancelAnimationFrame = globalThis.cancelAnimationFrame;
  globalThis.setTimeout = (callback, delay = 0) => { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; };
  globalThis.clearTimeout = (id) => timers.delete(id);
  const harness = {
    dom, frames, timers,
    async frame() {
      const entry = frames.entries().next().value;
      assert.ok(entry, "the view requests a bounded paint frame");
      frames.delete(entry[0]);
      await act(async () => { entry[1](entry[0] * 16); });
    },
    async timer(delay) {
      const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
      assert.ok(entry, `the view schedules ${delay}ms visual timing`);
      timers.delete(entry[0]);
      await act(async () => { entry[1].callback(); });
    },
  };
  try { await run({ ...harness, PublicDrawJourneyView, TestRenderer }); }
  finally {
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
    globalThis.setTimeout = setTimer;
    globalThis.clearTimeout = clearTimer;
    globalThis.requestAnimationFrame = setRaf;
    globalThis.cancelAnimationFrame = clearRaf;
  }
}

test("mounted view uses the shared rect transition for a straight, proportional Draw move", async () => {
  const candidate = projection(drawFixture({ amount: 2 }));
  const cleared = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frames, timers, frame, timer }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame();
    const backs = rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true");
    assert.equal(backs.length, 2);
    assert.ok(backs.every((node) => node.props["aria-hidden"] === "true"));
    assert.ok(backs.every((node) => !Object.keys(node.props).some((key) => /card.*id|suit|rank/i.test(key))));
    assert.equal(rootNode.root.findAll((node) => node.props["role"] === "status").length, 0);
    await frame();
    let journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "reveal");
    assert.ok(journey.props.className.split(" ").includes("public-card-rect-motion"));
    const expectedLayout = testResultLayout(candidate.amount);
    const expectedRect = resultGroupRect(expectedLayout);
    const revealWidth = expectedRect.right - expectedRect.left;
    const revealHeight = expectedRect.bottom - expectedRect.top;
    assert.equal(journey.props.style.left, expectedRect.left);
    assert.equal(journey.props.style.top, expectedRect.top);
    assert.equal(journey.props.style.width, revealWidth);
    assert.equal(journey.props.style.height, revealHeight);
    assert.equal(journey.props.style["--concealed-card-back-width"], "48.387097%");
    assert.equal(journey.props.style["--concealed-card-back-height"], "100%");
    assert.equal(journey.props.style["--concealed-card-back-gap"], "3.225806%");
    assert.equal(journey.props.style["--public-card-journey-move-duration"], "0ms");
    assert.equal("transform" in journey.props.style, false);
    assert.equal("transition" in journey.props.style, false);
    assert.ok(!("data-public-card-journey-phase" in journey.props));
    assert.ok(timers.size > 0);
    await timer(800);
    journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "move");
    const target = publicStageRectToTableLocal({
      left: dom.seat.getBoundingClientRect().left, top: dom.seat.getBoundingClientRect().top,
      right: dom.seat.getBoundingClientRect().right, bottom: dom.seat.getBoundingClientRect().bottom,
    }, dom.coordinates);
    const destination = destinationRectFor(expectedRect, target);
    assert.ok(destination.scale > 0 && destination.scale < 1, "the result group shrinks uniformly into the measured seat");
    assert.deepEqual({ left: journey.props.style.left, top: journey.props.style.top,
      width: journey.props.style.width, height: journey.props.style.height }, {
      left: destination.left, top: destination.top, width: destination.width, height: destination.height,
    });
    assert.equal(journey.props.style["--concealed-card-back-width"], "48.387097%");
    assert.equal(journey.props.style["--concealed-card-back-height"], "100%");
    assert.equal(journey.props.style["--concealed-card-back-gap"], "3.225806%");
    assert.equal(journey.props.style["--public-card-journey-move-duration"], "380ms");
    assert.equal("transform" in journey.props.style, false);
    assert.equal("transition" in journey.props.style, false);
    const endpoint = publicStageRectFromTableLocal({
      left: destination.left, top: destination.top,
      right: destination.left + destination.width, bottom: destination.top + destination.height,
    }, dom.coordinates);
    dom.setRootRect(endpoint);
    await timer(380);
    assert.equal(rootNode.root.findAllByProps({ "data-public-draw-journey-event-id": candidate.eventId }).length, 0);
    assert.equal(cleared.length, 1);
    assert.equal(samePublicDrawJourneyIdentity(cleared[0], candidate), true);
    assert.equal(frames.size, 0);
    await act(async () => { rootNode.unmount(); });
    assert.equal(cleared.length, 1);
  });

  for (const amount of [1, 3]) {
    const scaledCandidate = projection(drawFixture({ amount }));
    const scopedClears = [];
    await withMountedView(scaledCandidate, {}, async ({ PublicDrawJourneyView, dom, frame }) => {
      let rootNode;
      await act(async () => {
        rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
          candidate: scaledCandidate, onCancel: (value) => scopedClears.push(value),
          coordinateSpace: dom.coordinates, stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
        }), { createNodeMock: () => dom.rootElement });
      });
      await frame();
      const backs = rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true");
      assert.equal(backs.length, amount);
      for (const back of backs) {
        assert.equal(back.type, "span");
        assert.equal(back.props.className, "concealed-card-back public-draw-journey-back");
        assert.equal(back.props["aria-hidden"], "true");
      }
      await frame();
      await act(async () => { rootNode.unmount(); });
      assert.equal(scopedClears.length, 1);
      assert.equal(samePublicDrawJourneyIdentity(scopedClears[0], scaledCandidate), true);
    });
  }
});

test("mounted side-seat route moves directly to its measured endpoint", async () => {
  const candidate = projection(drawFixture({ amount: 2, eventId: "side-seat-draw" }));
  const cleared = [];
  await withMountedView(candidate, { seatRect: { left: 24, top: 250, right: 112, bottom: 360 } }, async ({
    PublicDrawJourneyView, dom, frame, timer,
  }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    await timer(800);
    let journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    const station = publicStageRectToTableLocal(dom.stationaryRect(candidate), dom.coordinates);
    const seatRect = dom.seat.getBoundingClientRect();
    const target = publicStageRectToTableLocal({
      left: seatRect.left, top: seatRect.top, right: seatRect.right, bottom: seatRect.bottom,
    }, dom.coordinates);
    const startX = (station.left + station.right) / 2;
    const startY = (station.top + station.bottom) / 2;
    const targetX = (target.left + target.right) / 2;
    const targetY = (target.top + target.bottom) / 2;
    const group = testResultLayout(candidate.amount);
    const groupRect = resultGroupRect(group);
    assert.ok(Math.abs(targetX - startX) > Math.abs(targetY - startY), "the fixture represents a side seat");
    const destination = destinationRectFor(groupRect, target);
    assert.ok(destination.left !== groupRect.left && destination.top !== groupRect.top,
      "both table-local axes reach the same measured seat center in one transition");
    assert.deepEqual({ left: journey.props.style.left, top: journey.props.style.top,
      width: journey.props.style.width, height: journey.props.style.height }, {
      left: destination.left, top: destination.top, width: destination.width, height: destination.height,
    });
    assert.equal(journey.props.style["--public-card-journey-move-duration"], "380ms");
    assert.equal("transform" in journey.props.style, false);
    assert.ok(Math.abs(destination.left + destination.width / 2 - targetX) < 0.01);
    assert.ok(Math.abs(destination.top + destination.height / 2 - targetY) < 0.01);
    dom.setRootRect(publicStageRectFromTableLocal({ left: destination.left, top: destination.top,
      right: destination.left + destination.width, bottom: destination.top + destination.height }, dom.coordinates));
    await timer(380);
    assert.equal(cleared.length, 1);
    await act(async () => { rootNode.unmount(); });
  });
});

test("mounted Draw retires when its final painted rectangle misses the measured recipient", async () => {
  const candidate = projection(drawFixture({ amount: 2, eventId: "wrong-draw-endpoint" }));
  const interrupted = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frame, timer }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => interrupted.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    await timer(800);
    dom.setRootRect({ left: 50, top: 50, right: 80, bottom: 90, width: 30, height: 40 });
    await timer(380);
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 0);
    assert.equal(interrupted.length, 1, "an invalid painted endpoint consumes the one-shot candidate");
    await act(async () => { rootNode.unmount(); });
    assert.equal(interrupted.length, 1);
  });
});

test("mounted production lane preserves one rect and proportional backs across table scales", async () => {
  for (const [scaleX, scaleY] of [[1, 1], [0.5, 0.5], [2, 2], [0.65, 1.35]]) {
    for (const amount of [1, 2, 3]) {
      const candidate = projection(drawFixture({ amount, eventId: `draw-${scaleX}-${scaleY}-${amount}` }));
      const cleared = [];
      const fallbackCoordinates = scaleX === 2 && scaleY === 2 && amount === 3;
      await withMountedView(candidate, { scaleX, scaleY }, async ({ PublicDrawJourneyView, dom, frame, timer, frames }) => {
        const provisionalLayout = testResultLayout(amount);
        const provisionalRect = resultGroupRect(provisionalLayout);
        const width = provisionalRect.right - provisionalRect.left;
        const height = provisionalRect.bottom - provisionalRect.top;
        const placement = publicStationaryCardPlacement(dom.table, {
          width: width * scaleX, height: height * scaleY,
        }, dom.coordinates);
        assert.ok(placement, `real lane solver placement at scale ${scaleX}x${scaleY}, amount ${amount}`);
        const props = {
          candidate, onCancel: (value) => cleared.push(value),
          ...(!fallbackCoordinates ? { coordinateSpace: dom.coordinates } : {}),
        };
        let rootNode;
        await act(async () => {
          rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, props), {
            createNodeMock: () => dom.rootElement,
          });
        });
        await frame();
        await frame();
        let journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
        assert.equal(journey.props.style.width, width);
        assert.equal(journey.props.style.height, height);
        assert.equal(journey.props.style["--concealed-card-back-width"],
          `${Number((provisionalLayout.cardWidth / width * 100).toFixed(6))}%`);
        assert.equal(journey.props.style["--concealed-card-back-height"],
          `${Number((provisionalLayout.cardHeight / height * 100).toFixed(6))}%`);
        assert.equal(journey.props.style["--concealed-card-back-gap"],
          `${Number((resultGroupGap(provisionalLayout) / width * 100).toFixed(6))}%`);
        assert.ok(Math.abs(journey.props.style.left - placement.tableLocalRect.left) < 0.01);
        assert.ok(Math.abs(journey.props.style.top - placement.tableLocalRect.top) < 0.01);
        assert.ok(Math.abs(placement.tableLocalRect.right - placement.tableLocalRect.left - width) < 0.01);
        assert.ok(Math.abs(placement.tableLocalRect.bottom - placement.tableLocalRect.top - height) < 0.01);
        const convertedClient = publicStageRectToTableLocal(placement.clientRect, dom.coordinates);
        for (const key of ["left", "top", "right", "bottom"]) {
          assert.ok(Math.abs(convertedClient[key] - placement.tableLocalRect[key]) < 0.01, `${key} client/local pair`);
        }
        assert.equal(journey.findAll((node) => node.props["data-public-draw-back"] === "true").length, amount);

        await timer(800);
        journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
        const target = publicStageRectToTableLocal({
          left: dom.seat.getBoundingClientRect().left,
          top: dom.seat.getBoundingClientRect().top,
          right: dom.seat.getBoundingClientRect().right,
          bottom: dom.seat.getBoundingClientRect().bottom,
        }, dom.coordinates);
        const portraitTarget = publicStageRectToTableLocal({
          left: dom.portrait.getBoundingClientRect().left,
          top: dom.portrait.getBoundingClientRect().top,
          right: dom.portrait.getBoundingClientRect().right,
          bottom: dom.portrait.getBoundingClientRect().bottom,
        }, dom.coordinates);
        assert.ok(target && portraitTarget);
        assert.ok(Math.abs((target.top + target.bottom - portraitTarget.top - portraitTarget.bottom) / 2) > 12,
          "the mounted fixture distinguishes the recipient seat center from its portrait center");
        const destination = destinationRectFor(placement.tableLocalRect, target);
        assert.deepEqual({ left: journey.props.style.left, top: journey.props.style.top,
          width: journey.props.style.width, height: journey.props.style.height }, {
          left: destination.left, top: destination.top, width: destination.width, height: destination.height,
        });
        assert.equal(journey.props.style["--public-card-journey-move-duration"], "380ms");
        assert.equal(journey.props.style["--concealed-card-back-width"],
          `${Number((provisionalLayout.cardWidth / width * 100).toFixed(6))}%`);
        assert.equal(journey.props.style["--concealed-card-back-height"],
          `${Number((provisionalLayout.cardHeight / height * 100).toFixed(6))}%`);
        assert.equal("transform" in journey.props.style, false);
        assert.equal("transition" in journey.props.style, false);
        assert.ok(Math.abs(destination.left + destination.width / 2 - (target.left + target.right) / 2) < 0.01);
        assert.ok(Math.abs(destination.top + destination.height / 2 - (target.top + target.bottom) / 2) < 0.01);
        dom.setRootRect(publicStageRectFromTableLocal({ left: destination.left, top: destination.top,
          right: destination.left + destination.width, bottom: destination.top + destination.height }, dom.coordinates));
        await timer(380);
        await act(async () => { rootNode.unmount(); });
        assert.equal(cleared.length, 1);
        assert.equal(frames.size, 0);
        assert.equal(dom.eventListeners.size, 0);
      });
    }
  }
});

test("mounted view measures the live table when the provider has no scoped coordinate", async () => {
  const candidate = projection(drawFixture({ amount: 2 }));
  const cleared = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frame }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate,
        onCancel: (value) => cleared.push(value),
        stationaryRectForTest: ({ coordinates }) => {
          assert.deepEqual(coordinates, dom.coordinates);
          return dom.stationaryRect(candidate);
        },
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame();
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 2);
    await frame();
    const journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "reveal");
    await act(async () => { rootNode.unmount(); });
    assert.equal(cleared.length, 1);
    assert.equal(samePublicDrawJourneyIdentity(cleared[0], candidate), true);
  });
});

test("mounted view cancels for missing anchor, reduced motion, and an arriving foreground card", async () => {
  const candidate = projection(drawFixture({ amount: 1 }));
  for (const options of [{ missingAnchor: true }, { reducedMotion: true }, { hidden: true }]) {
    const cleared = [];
    await withMountedView(candidate, options, async ({ PublicDrawJourneyView, dom, frames, frame }) => {
      let rootNode;
      await act(async () => {
        rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
          candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
          stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
        }), { createNodeMock: () => dom.rootElement });
      });
      if (options.missingAnchor) {
        await frame(); await frame(); await frame();
      }
      assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 0);
      assert.equal(cleared.length, 1);
      assert.equal(samePublicDrawJourneyIdentity(cleared[0], candidate), true);
      await act(async () => { rootNode.unmount(); });
      assert.equal(cleared.length, 1);
      assert.equal(frames.size, 0);
    assert.equal(dom.eventListeners.size, 0);
    });
  }

  const cleared = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frame, frames }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    assert.equal(rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId }).props["data-public-draw-journey-phase"], "reveal");
    dom.activePhysical.push({ isConnected: true, getBoundingClientRect: () => ({ left: 400, top: 400, right: 500, bottom: 500, width: 100, height: 100 }) });
    await frame();
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 0);
    assert.equal(cleared.length, 1);
    await act(async () => { rootNode.unmount(); });
    assert.equal(cleared.length, 1);
    assert.equal(frames.size, 0);
    assert.equal(dom.eventListeners.size, 0);
  });
});

test("mounted view allows passive transit overlap while H4/PAC remain foreground", async () => {
  const candidate = projection(drawFixture({ kind: "draw-two", eventId: "moving-collision-draw" }));
  const movingBlocker = { left: 240, top: 345, right: 300, bottom: 405, width: 60, height: 60 };
  const interrupted = [];
  await withMountedView(candidate, { blockers: [movingBlocker], otherSeats: [movingBlocker] }, async ({
    PublicDrawJourneyView, dom, frame, timer, frames, timers,
  }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => interrupted.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    await timer(800);
    dom.setRootRect(movingBlocker);
    await frame();
    const journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "move");
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, candidate.amount,
      "passive control and non-recipient seat overlap does not veto the straight cosmetic path");
    assert.equal(journey.props.style.zIndex, 12);
    assert.equal(dom.h4.style.zIndex, "40");
    assert.equal(dom.activityChip, null);
    assert.equal(interrupted.length, 0);
    assert.ok(frames.size > 0);
    assert.ok(timers.size > 0);
    await act(async () => { rootNode.unmount(); });
    assert.equal(interrupted.length, 1);
  });

  const stationaryOverlap = [];
  const overlappingLayout = testResultLayout(candidate.amount, { centerX: 200, centerY: 130 });
  const overlappingRect = resultGroupRect(overlappingLayout);
  await withMountedView(candidate, {
    activityChip: { left: 130, top: 128, right: 270, bottom: 150 },
  }, async ({ PublicDrawJourneyView, dom, frame, frames }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => stationaryOverlap.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: () => dom.fromLocal(overlappingRect),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame(); await frame();
    const journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "reveal");
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, candidate.amount,
      "a passive result-sized reveal remains visible when it intersects the H4, PAC and recipient seat");
    assert.equal(journey.props.style.pointerEvents, "none");
    assert.equal(dom.h4.style.zIndex, "40");
    assert.equal(dom.activityChip.style.zIndex, "35");
    assert.equal(stationaryOverlap.length, 0);
    assert.ok(frames.size > 0);
    await act(async () => { rootNode.unmount(); });
    assert.equal(stationaryOverlap.length, 1, "only unmount retires this mounted cosmetic view");
  });

  const arrived = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frame, timer, timers }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => arrived.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    await timer(800);
    const target = dom.seat.getBoundingClientRect();
    const centerX = (target.left + target.right) / 2;
    const centerY = (target.top + target.bottom) / 2;
    const resultLayout = testResultLayout(candidate.amount);
    const groupRect = resultGroupRect(resultLayout);
    const localWidth = groupRect.right - groupRect.left;
    const localHeight = groupRect.bottom - groupRect.top;
    const targetLocal = publicStageRectToTableLocal({
      left: target.left, top: target.top, right: target.right, bottom: target.bottom,
    }, dom.coordinates);
    const targetScale = Math.min(1, (targetLocal.right - targetLocal.left) / localWidth,
      (targetLocal.bottom - targetLocal.top) / localHeight);
    const paintedWidth = localWidth * targetScale * dom.coordinates.scaleX;
    const paintedHeight = localHeight * targetScale * dom.coordinates.scaleY;
    dom.setRootRect({ left: centerX - paintedWidth / 2, top: centerY - paintedHeight / 2,
      right: centerX + paintedWidth / 2, bottom: centerY + paintedHeight / 2,
      width: paintedWidth, height: paintedHeight });
    await frame();
    const journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "move");
    assert.equal(arrived.length, 0, "the actual move may safely enter the recipient seat");
    await timer(380);
    assert.equal(arrived.length, 1);
    assert.equal(timers.size, 0);
    await act(async () => { rootNode.unmount(); });
  });

  const foregroundOverlap = [];
  await withMountedView(candidate, {
    activityChip: { left: 130, top: 130, right: 180, bottom: 155 },
  }, async ({ PublicDrawJourneyView, dom, frame, timer }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => foregroundOverlap.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    await timer(800);
    dom.setRootRect({ left: 300, top: 290, right: 350, bottom: 325, width: 50, height: 35 });
    await frame();
    const journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props.style.zIndex, 12);
    assert.equal(dom.h4.style.zIndex, "40");
    assert.equal(dom.activityChip.style.zIndex, "35");
    assert.equal(foregroundOverlap.length, 0,
      "existing H4/PAC foreground layers remain visible above the passive moving backs");
    await act(async () => { rootNode.unmount(); });
  });
});

test("consumes pre-paint interruptions and keeps later same-scope candidates from stale cleanup", async () => {
  const candidate = projection(drawFixture({ eventId: "prepaint-draw" }));
  const nextCandidate = projection(drawFixture({ eventId: "later-draw", order: 52 }));
  let current = candidate;
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frames, timers }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (expected) => {
          if (samePublicDrawJourneyIdentity(current, expected)) current = null;
        }, coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    assert.equal(frames.size, 1);
    await act(async () => { rootNode.unmount(); });
    assert.equal(current, null, "pre-paint unmount consumes the candidate identity");
    assert.equal(frames.size, 0);
    assert.equal(timers.size, 0);
    assert.equal(dom.eventListeners.size, 0);
  });

  current = nextCandidate;
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (expected) => {
          if (samePublicDrawJourneyIdentity(current, expected)) current = null;
        }, coordinateSpace: dom.coordinates,
        stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
      }), { createNodeMock: () => dom.rootElement });
    });
    await act(async () => { rootNode.unmount(); });
    assert.equal(samePublicDrawJourneyIdentity(current, nextCandidate), true,
      "cleanup for the old draw cannot clear a later candidate in the same scope");
  });
});

test("equivalent coordinate updates do not restart or cancel an in-flight reveal", async () => {
  const candidate = projection(drawFixture({ eventId: "stable-coordinate-draw" }));
  const cleared = [];
  await withMountedView(candidate, { scaleX: 1, scaleY: 1 }, async ({ PublicDrawJourneyView, dom, frames, frame }) => {
    let rootNode;
    let props = { candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates };
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, props), {
        createNodeMock: () => dom.rootElement,
      });
    });
    await frame();
    props = { ...props, coordinateSpace: { ...dom.coordinates } };
    await act(async () => { rootNode.update(React.createElement(PublicDrawJourneyView, props)); });
    assert.equal(cleared.length, 0);
    assert.equal(frames.size, 1, "the existing bounded paint check remains singular");
    await frame();
    assert.equal(rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId })
      .props["data-public-draw-journey-phase"], "reveal");
    assert.equal(cleared.length, 0);
    assert.equal(dom.eventListeners.size, 2);
    await act(async () => { rootNode.unmount(); });
    assert.equal(cleared.length, 1);
    assert.equal(dom.eventListeners.size, 0);
  });
});

test("DOM-only H4, recipient-seat, foreground, and Details interruptions cancel during reveal and move", async () => {
  const candidate = projection(drawFixture({ eventId: "dom-interruption-draw" }));
  for (const interruptedNode of ["h4", "seat", "foreground", "details"]) {
    for (const phase of ["reveal", "move"]) {
      const options = { scaleX: 1, scaleY: 1 };
      const cleared = [];
      await withMountedView(candidate, options, async ({ PublicDrawJourneyView, dom, frame, timer, frames, timers }) => {
        let rootNode;
        await act(async () => {
          rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
            candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
            stationaryRectForTest: ({ candidate: active }) => dom.stationaryRect(active),
          }), { createNodeMock: () => dom.rootElement });
        });
        await frame(); await frame();
        if (phase === "move") {
          await timer(800);
          assert.equal(rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId })
            .props["data-public-draw-journey-phase"], "move");
        }
        if (interruptedNode === "h4") dom.h4.isConnected = false;
        if (interruptedNode === "seat") dom.seat.isConnected = false;
        if (interruptedNode === "foreground") dom.activePhysical.push({ isConnected: true,
          getBoundingClientRect: () => ({ left: 400, top: 400, right: 500, bottom: 500, width: 100, height: 100 }) });
        if (interruptedNode === "details") options.details = true;
        await frame();
        assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 0,
          `${interruptedNode} interruption during ${phase} removes the draw backs`);
        assert.equal(cleared.length, 1);
        assert.equal(frames.size, 0);
        assert.equal(timers.size, 0);
        assert.equal(dom.eventListeners.size, 0);
        await act(async () => { rootNode.unmount(); });
        assert.equal(cleared.length, 1);
      });
    }
  }
});
