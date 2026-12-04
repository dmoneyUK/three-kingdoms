import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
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
      committedOutcome: { source, changes: [change] },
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
  const stage = await readFile(new URL("../app/components/game/public-stage-view.tsx", import.meta.url), "utf8");
  const fastRunner = await readFile(new URL("../tests/run-fast-tests.mjs", import.meta.url), "utf8");
  assert.equal((source.match(/projectPublicDrawJourney\(/g) ?? []).length, 1);
  assert.match(source, /freshEventIds/);
  assert.doesNotMatch(projectionSource, /PrivateHandTransfer|privateHandEvents|myHand|GameplayAction|onAction|completePublic|PACE/i);
  assert.doesNotMatch(projectionSource, /card\.id|cardId|suit|rank|CardFace/i);
  assert.doesNotMatch(view, /\bmyHand\b|\bcardId\b|\bCardFace\b|\bonAction\b|\bPACE\b|\bsuit\b|\brank\b/i);
  assert.match(view, /data-public-draw-back/);
  assert.match(view, /publicStageCoordinateSpaceForTable/);
  assert.match(view, /publicStageRectToTableLocal/);
  assert.match(view, /publicStationaryCardPlacement/);
  assert.match(stage, /drawJourney\?: ComponentProps/);
  assert.match(stage, /<PublicDrawJourneyView/);
  assert.equal((fastRunner.match(/tests\/ux3-public-draw-journey\.test\.mjs/g) ?? []).length, 1);
});

function mountedDrawDom(candidate, options = {}) {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const coordinates = { originLeft: 10, originTop: 20, borderLeft: 2, borderTop: 3, scaleX: 2, scaleY: 2 };
  const element = (className, dataset, bounds, children = []) => ({
    isConnected: true,
    classList: { contains: (value) => className.split(" ").includes(value) },
    dataset,
    querySelectorAll: (selector) => selector === ".opponent-hero-portrait" ? children : [],
    getBoundingClientRect: () => rect(...bounds),
  });
  const portrait = element("opponent-hero-portrait", {}, [574, 926, 630, 986]);
  const anchor = element("opponent-player-card", { playerAnchor: candidate.recipientId }, [510, 820, 700, 1040], [portrait]);
  const h4 = element("public-interaction-event-announcement", { publicH4EventId: candidate.eventId }, [20, 80, 300, 120]);
  const activePhysical = [];
  const table = {
    isConnected: true, clientWidth: 400, clientHeight: 700, clientLeft: 2, clientTop: 3,
    offsetWidth: 400, offsetHeight: 700,
    getBoundingClientRect: () => rect(10, 20, 810, 1420),
    querySelectorAll(selector) {
      if (selector === "[data-public-h4-event-id]") return [h4];
      if (selector.startsWith(".public-card-journey-card")) return activePhysical;
      if (selector === "[data-player-anchor]") return options.missingAnchor ? [] : [anchor];
      if (selector === "[data-public-activity-chip='true']") return [];
      if (selector.includes(".opponent-player-card")) return [anchor];
      return [];
    },
  };
  const rootElement = { isConnected: true, closest: (selector) => selector === ".play-table" ? table : null };
  const stationaryRect = { left: 328, top: 466, right: 500, bottom: 544 };
  const eventListeners = new Map();
  const mockWindow = {
    matchMedia: () => ({ matches: options.reducedMotion === true,
      addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    addEventListener(type, callback) { eventListeners.set(type, callback); },
    removeEventListener(type) { eventListeners.delete(type); },
    visualViewport: null,
  };
  const mockDocument = {
    visibilityState: options.hidden ? "hidden" : "visible",
    querySelector: () => null,
    addEventListener() {}, removeEventListener() {},
  };
  return { table, rootElement, activePhysical, stationaryRect, coordinates, mockWindow, mockDocument, eventListeners };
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

test("mounted view renders anonymous backs, converts scaled geometry and removes after reveal/move", async () => {
  const candidate = projection(drawFixture({ amount: 2 }));
  const cleared = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frames, timers, frame, timer }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: () => dom.stationaryRect,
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
    assert.equal(journey.props.style.left, 157);
    assert.equal(journey.props.style.top, 220);
    assert.ok(!("data-public-card-journey-phase" in journey.props));
    assert.ok(timers.size > 0);
    await timer(800);
    journey = rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId });
    assert.equal(journey.props["data-public-draw-journey-phase"], "move");
    assert.match(journey.props.style.transform, /scale\(0\.5\)/);
    assert.match(journey.props.style.transform, /translate3d\(94px, 225\.5px, 0\)/);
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
          coordinateSpace: dom.coordinates, stationaryRectForTest: () => dom.stationaryRect,
        }), { createNodeMock: () => dom.rootElement });
      });
      await frame();
      assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, amount);
      await frame();
      await act(async () => { rootNode.unmount(); });
      assert.equal(scopedClears.length, 1);
      assert.equal(samePublicDrawJourneyIdentity(scopedClears[0], scaledCandidate), true);
    });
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
          return dom.stationaryRect;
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
          stationaryRectForTest: () => dom.stationaryRect,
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
    });
  }

  const cleared = [];
  await withMountedView(candidate, {}, async ({ PublicDrawJourneyView, dom, frame, timer }) => {
    let rootNode;
    await act(async () => {
      rootNode = TestRenderer.create(React.createElement(PublicDrawJourneyView, {
        candidate, onCancel: (value) => cleared.push(value), coordinateSpace: dom.coordinates,
        stationaryRectForTest: () => dom.stationaryRect,
      }), { createNodeMock: () => dom.rootElement });
    });
    await frame(); await frame();
    assert.equal(rootNode.root.findByProps({ "data-public-draw-journey-event-id": candidate.eventId }).props["data-public-draw-journey-phase"], "reveal");
    dom.activePhysical.push({ isConnected: true, getBoundingClientRect: () => ({ left: 400, top: 400, right: 500, bottom: 500, width: 100, height: 100 }) });
    await timer(800);
    assert.equal(rootNode.root.findAll((node) => node.props["data-public-draw-back"] === "true").length, 0);
    assert.equal(cleared.length, 1);
    await act(async () => { rootNode.unmount(); });
    assert.equal(cleared.length, 1);
  });
});
