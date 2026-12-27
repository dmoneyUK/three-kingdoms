import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { CardFace } from "../app/card-face.tsx";
import { PrivateDrawView } from "../app/components/game/private-draw-view.tsx";
import { deriveNextOperationCommitGate } from "../app/interaction/next-operation-commit-gate.ts";
import {
  privateHandEventsAtClock,
  privateHandTimelineEvents,
  readSeenPrivateHandTransfers,
  rememberPrivateHandTransfers,
  useKnownPrivateHandCards,
  usePrivateDrawPresentationState,
  usePrivateHandArrivalAdapter,
  visiblePrivateDrawArrivalReceipts,
  withNormalDrawPresentation,
} from "../app/presentation/lifecycle/use-private-draw-presentation.ts";
import { pendingPrivateHandCardIds, updatePrivateHand } from "../game/private-hand.js";
import { selectPrivateHandDockCards } from "../app/presentation/lifecycle/private-hand-arrival-model.ts";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const card = (id, kind = "Attack") => ({ id, kind, suit: "♠", rank: "7" });

function privateDrawFaceElements(props) {
  const stage = PrivateDrawView(props);
  return stage.props.children.props.children.props.children;
}

function withSessionStorage(run, { readThrows = false, writeThrows = false } = {}) {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const values = new Map();
  const sessionStorage = {
    getItem(key) {
      if (readThrows) throw new Error("blocked read");
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (writeThrows) throw new Error("blocked write");
      values.set(key, value);
    },
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: {
      sessionStorage,
      addEventListener() {},
      removeEventListener() {},
    },
  });
  try { return run({ values, sessionStorage }); }
  finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
    else delete globalThis.window;
  }
}

function privateTransferEvent(transferId, cardId, recipientId, {
  initialDeal = false,
  sourceZone = "deck",
  committedAt = 1_000,
  revealUntil = 10_000,
} = {}) {
  return {
    id: transferId,
    type: "card",
    action: sourceZone === "deck" ? "draw" : "gain",
    presentation: false,
    privateToPlayerId: recipientId,
    ...(initialDeal ? { initialDeal: true } : {}),
    card: card(cardId),
    privateHandTransfer: {
      semantics: "PRIVATE_PROVEN",
      transferId,
      cardId,
      recipientId,
      destinationZone: "hand",
      sourceZone,
      committedAt,
      revealUntil,
    },
  };
}

test("protected physical gain uses the current proof clock without extending a queued arrival", () => {
  withSessionStorage(() => {
    const roomCode = "ABCDE";
    const viewerId = "viewer-a";
    const instance = "a".repeat(64);
    const hand = [card("ordinary"), card("gained")];
    const events = [privateTransferEvent("gain-event", "gained", viewerId, {
      sourceZone: "hand", committedAt: 1_000, revealUntil: 4_000,
    })];
    let bounds = { lower: 1_000, upper: 1_100 };
    let revision = 1;
    const readProofClock = () => bounds;
    let arrivals;
    function Probe() {
      arrivals = usePrivateHandArrivalAdapter({
        roomCode, viewerId, instance, hand, privateHandEvents: events, serverNow: 1_100,
        holdMs: 3_000, readProofClock, proofClockRevision: revision,
      });
      return null;
    }
    let root;
    act(() => { root = TestRenderer.create(React.createElement(Probe)); });
    try {
      const gain = updatePrivateHand({ playerId: viewerId, cardIds: new Set(["ordinary"]), eventIds: new Set() },
        viewerId, hand, privateHandEventsAtClock(events, readProofClock), { now: bounds.upper });
      assert.deepEqual(gain.presentedTransfers.map(({ transferId, cardId }) => [transferId, cardId]), [["gain-event", "gained"]]);
      act(() => arrivals.admit(gain.presentedTransfers, gain.drawn, bounds.upper));
      const firstCap = arrivals.arrivals[0].proofExpiresAtWallMs;
      const dockIds = () => selectPrivateHandDockCards({
        hand, genericReceipts: arrivals.arrivals,
        pendingCardIds: pendingPrivateHandCardIds(viewerId, hand, privateHandEventsAtClock(events, readProofClock), {
          now: bounds?.upper ?? Number.POSITIVE_INFINITY,
        }),
      }).map(({ id }) => id);
      assert.deepEqual(dockIds(), ["ordinary"]);

      bounds = { lower: 1_500, upper: 2_200 };
      revision += 1;
      act(() => root.update(React.createElement(Probe)));
      const tightenedCap = arrivals.arrivals[0].proofExpiresAtWallMs;
      assert.ok(tightenedCap < firstCap - 500, "a newer conservative clock shortens the pending receipt");
      revision += 1;
      act(() => root.update(React.createElement(Probe)));
      assert.equal(arrivals.arrivals[0].proofExpiresAtWallMs, tightenedCap, "a repeated clock cannot extend the receipt");

      bounds = null;
      revision += 1;
      act(() => root.update(React.createElement(Probe)));
      assert.deepEqual(arrivals.arrivals, [], "missing clock hides timed presentation");
      assert.deepEqual(privateHandEventsAtClock(events, readProofClock), []);
      assert.deepEqual(dockIds(), ["ordinary", "gained"], "the authoritative hand remains available");

      bounds = { lower: 3_900, upper: 4_000 };
      revision += 1;
      act(() => root.update(React.createElement(Probe)));
      assert.deepEqual(arrivals.arrivals, []);
      assert.deepEqual(dockIds(), ["ordinary", "gained"]);
      assert.equal(readSeenPrivateHandTransfers(roomCode, viewerId, instance).has("gain-event"), true);
    } finally {
      act(() => root.unmount());
    }
  });
});

test("private transfer seen storage keeps the v1 scope, deduplicates, caps at 500, and fails closed", () => {
  withSessionStorage(({ values }) => {
    const key = "wtk:private-hand-arrivals:v1:ROOM-A:viewer-a";
    values.set(key, JSON.stringify(["seen-a", "seen-a", 7, null]));
    assert.deepEqual([...readSeenPrivateHandTransfers("ROOM-A", "viewer-a")], ["seen-a"]);
    rememberPrivateHandTransfers("ROOM-A", "viewer-a", ["seen-b", "seen-b"]);
    assert.deepEqual(JSON.parse(values.get(key)), ["seen-a", "seen-b"]);

    rememberPrivateHandTransfers("ROOM-A", "viewer-b", Array.from({ length: 502 }, (_, index) => `receipt-${index}`));
    const capped = JSON.parse(values.get("wtk:private-hand-arrivals:v1:ROOM-A:viewer-b"));
    assert.equal(capped.length, 500);
    assert.equal(capped[0], "receipt-2");
    assert.equal(capped.at(-1), "receipt-501");
  });

  withSessionStorage(() => {
    assert.deepEqual([...readSeenPrivateHandTransfers("ROOM-A", "viewer-a", { readThrows: true })], []);
    assert.doesNotThrow(() => rememberPrivateHandTransfers("ROOM-A", "viewer-a", ["receipt"]));
  }, { readThrows: true, writeThrows: true });

  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  delete globalThis.window;
  try {
    assert.deepEqual([...readSeenPrivateHandTransfers("ROOM-A", "viewer-a")], []);
    assert.doesNotThrow(() => rememberPrivateHandTransfers("ROOM-A", "viewer-a", ["receipt"]));
  } finally {
    if (previousWindow) Object.defineProperty(globalThis, "window", previousWindow);
  }
});

test("mounted draw hooks preserve initial-deal baselines, TEST viewer switching, and private receipt scope", () => {
  withSessionStorage(({ values }) => {
    let latest;
    let input = {
      roomCode: "ROOM-A",
      viewerId: "viewer-a",
      hand: [card("a-old"), card("a-deal")],
      privateHandEvents: privateHandTimelineEvents([
        privateTransferEvent("a-initial-deal", "a-deal", "viewer-a", { initialDeal: true }),
        { id: "public-message", type: "message" },
      ]),
      serverNow: 1_000,
      holdMs: 3_000,
    };

    function Probe() {
      const [presentation, setPresentation] = usePrivateDrawPresentationState(input.viewerId);
      const knownHandCards = useKnownPrivateHandCards(input);
      const arrivals = usePrivateHandArrivalAdapter(input);
      latest = { presentation, setPresentation, knownHandCards, arrivals };
      return null;
    }

    let root;
    act(() => { root = TestRenderer.create(React.createElement(Probe)); });
    try {
      assert.deepEqual([...latest.knownHandCards.current.baseline.cardIds], ["a-old"],
        "the current live initial deal stays outside the known baseline so the existing root effect can present it");
      assert.deepEqual(latest.knownHandCards.current.baseline.eventIds, new Set([]));
      assert.deepEqual(privateHandTimelineEvents([
        { id: "public-message", type: "message" },
        privateTransferEvent("a-initial-deal", "a-deal", "viewer-a", { initialDeal: true }),
      ]).map((event) => event.id), ["a-initial-deal"]);

      const normalDraw = {
        roomCode: "ROOM-A", viewerId: "viewer-a", eventId: "draw-phase", cards: [card("a-draw")],
        transferIds: ["a-normal-draw"], expiresAtWallMs: 9_000, visibleSinceMs: null,
      };
      act(() => latest.setPresentation((current) => withNormalDrawPresentation(current, normalDraw)));
      assert.equal(latest.presentation.normalDraw, normalDraw);
      assert.equal(withNormalDrawPresentation(latest.presentation, latest.presentation.normalDraw), latest.presentation,
        "an unchanged draw state preserves object identity");

      act(() => latest.arrivals.admit([{ transferId: "a-generic", cardId: "a-old", revealUntil: 8_000 }], [card("a-old")], 1_000));
      assert.deepEqual(latest.arrivals.arrivals.map(({ transferId, cardId }) => ({ transferId, cardId })), [
        { transferId: "a-generic", cardId: "a-old" },
      ]);

      const roomABaseline = latest.knownHandCards.current.baseline;
      const viewerBEvents = privateHandTimelineEvents([
        privateTransferEvent("b-gain", "b-gained", "viewer-b", { sourceZone: "hand" }),
        privateTransferEvent("b-initial-deal", "b-deal", "viewer-b", { initialDeal: true }),
      ]);
      input = {
        ...input,
        viewerId: "viewer-b",
        hand: [card("b-old"), card("b-gained"), card("b-deal")],
        privateHandEvents: viewerBEvents,
      };
      act(() => root.update(React.createElement(Probe)));
      assert.equal(latest.knownHandCards.current.baseline, roomABaseline,
        "changing the controlled TEST viewer in one room leaves the original baseline for canonical updatePrivateHand to detect the switch");
      assert.deepEqual(latest.arrivals.arrivals, [], "the new viewer cannot render the prior viewer's receipt");
      assert.deepEqual(JSON.parse(values.get("wtk:private-hand-arrivals:v1:ROOM-A:viewer-a")), ["a-generic"],
        "the old scope retires its receipt into the original scoped seen key");

      const switched = updatePrivateHand(roomABaseline, "viewer-b", input.hand, viewerBEvents, { now: input.serverNow });
      assert.equal(switched.switched, true);
      assert.deepEqual(switched.drawn.map((item) => item.id), ["b-deal"],
        "TEST viewer switching preserves its initial deal and excludes a pre-switch generic gain");
      assert.deepEqual(switched.ignoredTransferIds, ["b-gain"]);

      input = {
        ...input,
        roomCode: "ROOM-B",
        hand: [card("b-deal")],
        privateHandEvents: privateHandTimelineEvents([
          privateTransferEvent("b-room-initial", "b-deal", "viewer-b", { initialDeal: true }),
        ]),
      };
      act(() => root.update(React.createElement(Probe)));
      assert.equal(latest.knownHandCards.current.roomCode, "ROOM-B");
      assert.deepEqual([...latest.knownHandCards.current.baseline.cardIds], [],
        "room changes initialize a new baseline from only that room and viewer's current Hand");
    } finally {
      act(() => root.unmount());
    }
  });
});

test("PrivateDrawView renders the exact private stage for normal Draw and generic receipt branches", () => {
  const normalCards = [card("normal-a", "Attack"), card("normal-b", "Dodge"), card("normal-c", "Peach"), card("normal-d", "Dismantle")];
  const normalView = React.createElement(PrivateDrawView, {
    visible: true,
    normalDrawVisible: true,
    normalDrawEventId: "draw-phase-event",
    roomCode: "ROOM-A",
    viewerId: "viewer-a",
    normalDrawCards: normalCards,
    genericArrivals: [{ transferId: "not-rendered-receipt", card: card("not-rendered-card") }],
  });
  let renderer;
  act(() => { renderer = TestRenderer.create(normalView); });
  try {
    const stage = renderer.root.find((node) => node.props.className === "played-card-stage private-draw-stage");
    assert.equal(stage.props.role, "status");
    assert.equal(stage.props["data-normal-draw-event-id"], "draw-phase-event");
    assert.equal(stage.props["data-private-hand-arrival-stage"], undefined);
    const row = renderer.root.find((node) => node.props.className === "private-draw-row");
    assert.equal(row.props.role, "region");
    assert.equal(row.props["aria-label"], "Private drawn cards; scroll horizontally to view all");
    assert.equal(row.props.tabIndex, 0);
    const normalFaces = renderer.root.findAllByType(CardFace);
    assert.deepEqual(normalFaces.map((face) => face.props.card.id), normalCards.map(({ id }) => id));
    assert.deepEqual(privateDrawFaceElements(normalView.props).map((face) => face.key), normalCards.map(({ id }) => id));
    assert.equal((renderToStaticMarkup(normalView).match(/<(?:div|i|small|b|strong)(?:\s|>)/g) ?? []).length, 23,
      "the stage/content/row and four five-node card faces keep the prior DOM count");
    assert.doesNotMatch(renderToStaticMarkup(normalView), /not-rendered-(?:receipt|card)/,
      "the normal Draw branch does not render generic receipts or unrelated private faces");
  } finally {
    act(() => renderer.unmount());
  }

  const genericCards = [card("generic-a", "Dismantle"), card("generic-b", "Dodge")];
  const genericView = React.createElement(PrivateDrawView, {
    visible: true,
    normalDrawVisible: false,
    normalDrawEventId: undefined,
    roomCode: "ROOM-A",
    viewerId: "viewer-a",
    normalDrawCards: genericCards,
    genericArrivals: [
      { transferId: "private-transfer-a", card: genericCards[0] },
      { transferId: "private-transfer-b", card: genericCards[1] },
    ],
  });
  act(() => { renderer = TestRenderer.create(genericView); });
  try {
    const stage = renderer.root.find((node) => node.props.className === "played-card-stage private-draw-stage");
    assert.equal(stage.props["data-normal-draw-event-id"], undefined);
    assert.equal(stage.props["data-private-hand-arrival-stage"], "true");
    assert.equal(stage.props["data-private-hand-arrival-room-code"], "ROOM-A");
    assert.equal(stage.props["data-private-hand-arrival-viewer-id"], "viewer-a");
    assert.equal(stage.props["data-private-hand-arrival-card-count"], 2);
    const faces = renderer.root.findAllByType(CardFace);
    assert.deepEqual(faces.map((face) => face.props.card.id), ["generic-a", "generic-b"]);
    assert.deepEqual(privateDrawFaceElements(genericView.props).map((face) => face.key), ["private-transfer-a", "private-transfer-b"]);
    const view = renderer.root.findByType(PrivateDrawView);
    assert.deepEqual(Object.keys(view.props).sort(), [
      "genericArrivals", "normalDrawCards", "normalDrawEventId", "normalDrawVisible", "roomCode", "viewerId", "visible",
    ]);
    assert.deepEqual(Object.keys(view.props.genericArrivals[0]).sort(), ["card", "transferId"],
      "the view receives only the private CardFace and transfer identity already used by its keyed DOM");
  } finally {
    act(() => renderer.unmount());
  }

  let hidden;
  act(() => { hidden = TestRenderer.create(React.createElement(PrivateDrawView, {
    visible: false,
    normalDrawVisible: false,
    roomCode: "ROOM-A",
    viewerId: "viewer-a",
    normalDrawCards: [],
    genericArrivals: [],
  })); });
  assert.equal(hidden.toJSON(), null, "a hidden private stage adds no DOM node");
  act(() => hidden.unmount());
});

test("private receipt visibility requires the scoped rendered face, matching receipt identity, and positive clipped area", () => {
  const rect = (left, top, right, bottom) => ({ left, top, right, bottom });
  const visibleStyle = { display: "block", visibility: "visible", opacity: "1" };
  const stage = { isConnected: true, getClientRects: () => [{}] };
  const row = { getBoundingClientRect: () => rect(80, 0, 110, 80) };
  const face = {
    parentElement: row,
    getClientRects: () => [{}],
    getBoundingClientRect: () => rect(92, 10, 120, 70),
  };
  let faces = [face];
  stage.querySelectorAll = (selector) => {
    assert.equal(selector, ".private-draw-row > .played-card");
    return faces;
  };
  const styleByNode = new Map([[stage, visibleStyle], [face, visibleStyle]]);
  const measure = (arrivals, unobservedArrivals) => visiblePrivateDrawArrivalReceipts({
    stage,
    arrivals,
    unobservedArrivals,
    viewportWidth: 100,
    viewportHeight: 100,
    getComputedStyle: (element) => styleByNode.get(element),
  });
  const receipt = { transferId: "transfer-a", cardId: "physical-card-a" };
  assert.deepEqual(measure([receipt], [receipt]), [receipt],
    "a face partly clipped by the viewport and scroll row still has a positive visible intersection");

  face.getBoundingClientRect = () => rect(111, 10, 130, 70);
  assert.deepEqual(measure([receipt], [receipt]), [], "a face wholly outside the viewport is not marked seen");
  face.getBoundingClientRect = () => rect(92, 10, 120, 70);
  row.getBoundingClientRect = () => rect(80, 0, 92, 80);
  assert.deepEqual(measure([receipt], [receipt]), [], "a face fully clipped by its row is not marked seen");
  row.getBoundingClientRect = () => rect(80, 0, 110, 80);
  assert.deepEqual(measure([receipt], [{ transferId: "transfer-b", cardId: "wrong-card" }]), [],
    "a face cannot acknowledge a receipt with a different transfer/card pair");
  faces = [face, face];
  assert.equal(measure([receipt], [receipt]), null, "a mismatched face count fails closed until the bounded observer retries");
  faces = [face];
  stage.isConnected = false;
  assert.equal(measure([receipt], [receipt]), null, "a disconnected or hidden scoped stage cannot mark a receipt visible");
});

test("an observed private arrival remains a PACE obligation until its hold retires and persists as seen", () => {
  withSessionStorage(() => {
    const hand = [card("pace-arrival")];
    const transferId = "pace-private-transfer";
    const input = {
      roomCode: "ROOM-PACE",
      viewerId: "viewer-a",
      hand,
      privateHandEvents: [],
      serverNow: 10_000,
      holdMs: 3_000,
    };
    let arrivals;
    function Probe() {
      arrivals = usePrivateHandArrivalAdapter(input);
      return null;
    }
    let root;
    act(() => { root = TestRenderer.create(React.createElement(Probe)); });
    const readPaceGate = () => {
      const obligations = arrivals.arrivals.filter((receipt) => receipt.releaseAtWallMs > Date.now()).map((receipt) => ({
        roomCode: input.roomCode,
        viewerId: input.viewerId,
        sessionEpoch: 1,
        rootEventId: receipt.transferId,
        eventId: receipt.transferId,
        generation: "arrival-generation",
        claimId: `private-arrival:${receipt.transferId}`,
        kind: "private-draw-arrival",
      }));
      return deriveNextOperationCommitGate({
        scope: { roomCode: input.roomCode, viewerId: input.viewerId, sessionEpoch: 1 },
        currentActionKind: "turn",
        authorized: true,
        networkBusy: false,
        sessionScopeMatches: true,
        obligations,
      });
    };
    try {
      act(() => arrivals.admit([{ transferId, cardId: hand[0].id, revealUntil: input.serverNow + 10_000 }], hand, input.serverNow));
      assert.equal(readPaceGate().reason, "current-operation-presentation-pending");
      act(() => arrivals.markVisible(transferId, hand[0].id));
      assert.equal(arrivals.arrivals[0].visibleSinceWallMs !== null, true);
      assert.equal(readPaceGate().reason, "current-operation-presentation-pending",
        "readiness/first paint starts the hold but does not discharge the matching PACE obligation");
      assert.equal(readSeenPrivateHandTransfers(input.roomCode, input.viewerId).has(transferId), false,
        "the viewer's transfer is not persisted as seen at admission or first paint");

      act(() => arrivals.retireTransfers([transferId]));
      assert.equal(arrivals.arrivals.length, 0);
      assert.equal(readPaceGate().reason, "ready");
      assert.equal(readSeenPrivateHandTransfers(input.roomCode, input.viewerId).has(transferId), true,
        "only retirement records the transfer in the scoped seen store");
    } finally {
      act(() => root.unmount());
    }
  });
});

test("GameRoom retains cross-domain private Hand, PACE and Steal ownership around the extracted view", () => {
  const page = readFileSync(new URL("../app/components/game/game-room.tsx", import.meta.url), "utf8");
  assert.match(page, /const privateHandEvents = useMemo\(\(\) => privateHandTimelineEvents\(room\.timeline\)\.filter\(\(event\) => !privateStealTransferId \|\| event\.id !== privateStealTransferId\)/,
    "Steal taker exclusion remains in GameRoom before the private arrival adapter");
  assert.match(page, /const result = updatePrivateHand\(previousHandBaseline, room\.meId, room\.myHand, privateHandEventsAtClock\(privateHandEvents, readPrivateProofClock\)/);
  assert.match(page, /const normalDrawBatch = normalDrawPresentationBatch\(/);
  assert.match(page, /if \(genericDrawn\.length\) admitPrivateHandArrivalReceipts\(genericTransfers, genericDrawn, proofNow\)/,
    "private receipt admission remains in the existing GameRoom effect");
  assert.match(page, /if \(normalDrawView\.visible && currentNormalDraw\)[\s\S]*?addNextOperationHold\("private-draw-arrival"[\s\S]*?\} else if \(normalDrawView\.stageVisible\)[\s\S]*?for \(const receipt of privateDrawArrivals\)[\s\S]*?receipt\.releaseAtWallMs > privatePresentationNow\(readPrivateProofClock\)/,
    "the root keeps both Normal Draw and generic receipt PACE obligations until their existing expiry");
  assert.match(page, /const latestPrivateArrivalObligations:[\s\S]*?kind: "private-draw-arrival"/,
    "the synchronous commit recheck still includes current private arrivals");
});

test("C03 protected arrival remounts and writes only the originating instance receipt key", () => {
  withSessionStorage(({ values, sessionStorage }) => {
    const instanceA = "a".repeat(64);
    const instanceB = "b".repeat(64);
    const roomCode = "ABCDE";
    const viewerId = "viewer-a";
    const keyA = `wtk:private-hand-arrivals:v2:${JSON.stringify([roomCode, viewerId, instanceA])}`;
    const keyB = `wtk:private-hand-arrivals:v2:${JSON.stringify([roomCode, viewerId, instanceB])}`;
    const legacyKey = "wtk:private-hand-arrivals:v1:ABCDE:viewer-a";
    values.set(legacyKey, JSON.stringify(["legacy-only", "reused-transfer"]));
    values.set(keyA, JSON.stringify(["A-only"]));
    values.set(keyB, JSON.stringify(["B-only"]));
    const accessed = [];
    const getItem = sessionStorage.getItem;
    const setItem = sessionStorage.setItem;
    sessionStorage.getItem = (key) => { accessed.push(["read", key]); return getItem(key); };
    sessionStorage.setItem = (key, value) => { accessed.push(["write", key]); setItem(key, value); };

    assert.deepEqual([...readSeenPrivateHandTransfers(roomCode, viewerId, instanceA)], ["A-only"]);
    const hand = [card("physical")];
    const reused = { transferId: "reused-transfer", cardId: "physical", revealUntil: 10_000 };
    let arrivals;
    let baseline;
    let input = { instance: instanceA, hand };
    function Probe() {
      const options = { roomCode, viewerId, ...input, privateHandEvents: [], serverNow: 1_000, holdMs: 3_000 };
      arrivals = usePrivateHandArrivalAdapter(options);
      baseline = useKnownPrivateHandCards(options).current;
      return null;
    }
    let root;
    act(() => { root = TestRenderer.create(React.createElement(Probe)); });
    try {
      act(() => arrivals.admit([reused], hand, 1_000));
      const stale = arrivals;
      assert.equal(arrivals.arrivals[0].transferId, reused.transferId);
      input = { instance: instanceB, hand: [card("other-physical")] };
      act(() => root.update(React.createElement(Probe)));
      assert.deepEqual([...baseline.baseline.cardIds], ["other-physical"]);
      assert.deepEqual(arrivals.arrivals, []);
      assert.deepEqual([...readSeenPrivateHandTransfers(roomCode, viewerId, instanceA)], ["A-only", reused.transferId]);
      assert.deepEqual([...readSeenPrivateHandTransfers(roomCode, viewerId, instanceB)], ["B-only"]);

      input = { instance: instanceB, hand };
      act(() => root.update(React.createElement(Probe)));
      act(() => arrivals.admit([reused], hand, 1_000));
      act(() => stale.retireTransfers([reused.transferId]));
      assert.equal(arrivals.arrivals[0].transferId, reused.transferId, "old retirement cannot affect B's active receipt");
      input = { instance: instanceA, hand };
      act(() => root.update(React.createElement(Probe)));
      act(() => stale.admit([reused], hand, 1_000));
      assert.deepEqual(arrivals.arrivals, [], "returning to A does not revive A's old callbacks");
      assert.deepEqual([...readSeenPrivateHandTransfers(roomCode, viewerId, instanceB)], ["B-only", reused.transferId]);
    } finally {
      act(() => root.unmount());
    }
    assert.equal(accessed.some(([, key]) => key === legacyKey), false);
    assert.deepEqual(accessed.filter(([action]) => action === "write"), [["write", keyA], ["write", keyB]]);
    assert.deepEqual(JSON.parse(values.get(legacyKey)), ["legacy-only", "reused-transfer"]);
  });
});

test("C03 protected seen storage keeps the 500-ID bound and malformed or blocked storage leaves the Hand usable", () => {
  const code = "ABCDE";
  const viewer = "viewer-a";
  const instance = "a".repeat(64);
  const key = `wtk:private-hand-arrivals:v2:${JSON.stringify([code, viewer, instance])}`;
  withSessionStorage(({ values }) => {
    values.set(key, "malformed");
    assert.deepEqual([...readSeenPrivateHandTransfers(code, viewer, instance)], []);
    const ids = Array.from({ length: 502 }, (_, index) => `transfer-${index}`);
    rememberPrivateHandTransfers(code, viewer, [...ids, ids[0]], instance);
    assert.deepEqual(JSON.parse(values.get(key)), ids.slice(-500));
    assert.equal(values.size, 1);
  });
  withSessionStorage(() => {
    const hand = [card("current-authoritative-card")];
    let known;
    function Probe() {
      known = useKnownPrivateHandCards({ roomCode: code, viewerId: viewer, instance, hand, privateHandEvents: [], serverNow: 1_000 });
      return null;
    }
    let root;
    act(() => { root = TestRenderer.create(React.createElement(Probe)); });
    try {
      assert.deepEqual([...known.current.baseline.cardIds], ["current-authoritative-card"]);
      assert.deepEqual([...readSeenPrivateHandTransfers(code, viewer, instance)], []);
      assert.doesNotThrow(() => rememberPrivateHandTransfers(code, viewer, ["retired"], instance));
    } finally {
      act(() => root.unmount());
    }
  }, { readThrows: true, writeThrows: true });
});
