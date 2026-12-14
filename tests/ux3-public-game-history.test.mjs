import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { appendSequencedLogRecord } from "../game/public-log-sequence.ts";
import { roomLogTimeline } from "../game/room-log-decode.ts";
import { normalizeRoomData } from "../game/room-safety.js";
import { GameSystemMenu } from "../app/components/game/game-system-controls.tsx";
import { EMPTY_HISTORY, reducePublicGameHistory } from "../app/room-session/public-game-history.ts";
import { RoomSessionStore } from "../app/room-session/room-session-store.ts";

const uuid = (value) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const players = [
  { id: "p1", name: "ALICE", alive: true, role: null },
  { id: "p2", name: "BOB", alive: true, role: null },
];

function roomFromTimeline(timeline, overrides = {}) {
  const value = normalizeRoomData({
    code: "ABCDE",
    status: "playing",
    meId: "p1",
    players,
    myHand: [],
    myHeroOptions: [],
    timeline,
    publicPresentationTimeline: timeline,
    log: [],
    ...overrides,
  });
  assert.ok(value, "the real room normalizer accepts the fixture envelope");
  return value;
}

function fromLog(log, overrides = {}) {
  const timeline = roomLogTimeline(log, "p1");
  return roomFromTimeline(timeline, { timeline, publicPresentationTimeline: timeline, ...overrides });
}

function cardEvent(id, publicSequence, overrides = {}) {
  return {
    type: "card",
    id,
    publicSequence,
    player: "ALICE",
    target: "BOB",
    action: "play",
    presentation: true,
    card: { id: `physical-${id}`, kind: "Attack", rank: "7", suit: "♥" },
    ...overrides,
  };
}

function serpentGroup(id, publicSequence, overrides = {}) {
  const cards = [
    { id: `material-a-${id}`, kind: "Attack", rank: "7", suit: "♥" },
    { id: `material-b-${id}`, kind: "Dodge", rank: "9", suit: "♠" },
  ];
  return {
    type: "cards",
    id,
    publicSequence,
    player: "ALICE",
    target: "BOB",
    action: "play",
    playedAs: "attack",
    presentation: true,
    cards,
    message: `UNTRUSTED ${cards[0].id}`,
    publicCardEffects: [{
      semantics: "PROVEN",
      effectId: "serpent_spear_attack",
      effectClass: "CONVERSION",
      eventId: id,
      activationOwnerId: "p1",
      targetId: "p2",
      resultingCardKind: "Attack",
      outcome: "AS_ATTACK",
      materials: cards.map((card) => ({ cardId: card.id, ownerId: "p1", fromZone: "HAND", toZone: "DISCARD" })),
      // The route producer uses the acting player's id for both providerId and semanticActorId.
      attackContext: { kind: "DIRECT_ATTACK", providerId: "p1", semanticActorId: "p1", targetId: "p2" },
    }],
    ...overrides,
  };
}

function historyMessages(state) {
  return state.rows.map((row) => row.message);
}

test("uses normalized public producer rows and an exact text allowlist", () => {
  let log = [];
  log = appendSequencedLogRecord(log, "@history:", { id: uuid(1), message: "Bumper Harvest finishes resolving." });
  log = appendSequencedLogRecord(log, "@event:", { id: uuid(2), message: "The discard pile is shuffled into a new draw deck." });
  log = appendSequencedLogRecord(log, "@event:", { id: uuid(3), message: "BOB receives no Peach and is defeated." });
  log = appendSequencedLogRecord(log, "@event:", { id: uuid(4), message: "BOB's role is revealed: Rebel." });
  log = appendSequencedLogRecord(log, "@event:", { id: uuid(5), message: "Traitor victory! The match is over." });
  log = appendSequencedLogRecord(log, "@history:", { id: uuid(6), message: "BOB takes 2 damage from an unknown source." });
  const room = fromLog(log, {
    status: "finished",
    players: [players[0], { ...players[1], alive: false, role: "Rebel" }],
  });

  const state = reducePublicGameHistory(EMPTY_HISTORY, room);
  assert.deepEqual(historyMessages(state), [
    "Bumper Harvest finishes resolving.",
    "The discard pile is shuffled into a new draw deck.",
    "BOB receives no Peach and is defeated.",
    "BOB's role is revealed: Rebel.",
    "Traitor victory! The match is over.",
  ]);
  assert.equal(state.mode, "observed");
  assert.ok(state.rows.every((row) => Object.keys(row).sort().join(",") === "id,message"));
  assert.ok(state.rows.every((row) => !JSON.stringify(row).includes("private-")));
});

test("requires live public role evidence and rejects ambiguous or non-allowlisted messages", () => {
  const timeline = [
    { type: "message", id: uuid(10), message: "BOB's role is revealed: Rebel." },
    { type: "message", id: uuid(11), message: "ALICE's role is revealed: Renegade." },
    { type: "message", id: uuid(12), message: "BOB says public damage occurred." },
  ];
  const room = roomFromTimeline(timeline, {
    players: [players[0], { ...players[1], alive: true, role: "Rebel" }],
  });
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, room)), []);

  const finished = roomFromTimeline(timeline, {
    status: "finished",
    players: [players[0], { ...players[1], alive: true, role: "Rebel" }],
  });
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, finished)), ["BOB's role is revealed: Rebel."]);

  const duplicateNames = roomFromTimeline([{ type: "message", id: uuid(13), message: "BOB receives no Peach and is defeated." }], {
    players: [players[0], { ...players[1], alive: false, role: "Rebel" }, { id: "p3", name: "BOB", alive: false, role: "Lord" }],
  });
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, duplicateNames)), []);
});

test("formats only validated public card and proven Serpent Spear group events", () => {
  const groupId = uuid(20);
  const log = appendSequencedLogRecord([], "@card:", cardEvent(uuid(19), 1, { card: { id: "secret-physical-id", kind: "Attack", rank: "7", suit: "♥" } }));
  const grouped = appendSequencedLogRecord(log, "@cards:", serpentGroup(groupId, 2));
  const state = reducePublicGameHistory(EMPTY_HISTORY, fromLog(grouped));
  assert.deepEqual(historyMessages(state), [
    "ALICE plays 7♥ Attack on BOB.",
    "ALICE discards 7♥ Attack, 9♠ Dodge with Serpent Spear to form an Attack on BOB.",
  ]);
  assert.ok(state.rows.every((row) => !JSON.stringify(row).includes("physical-") && !JSON.stringify(row).includes("material-")));
  assert.ok(state.rows.every((row) => !JSON.stringify(row).includes("UNTRUSTED")));

  const mismatchedProvider = serpentGroup(uuid(24), 1, {
    publicCardEffects: [{ ...serpentGroup(uuid(24), 1).publicCardEffects[0], attackContext: { kind: "DIRECT_ATTACK", providerId: "serpent_spear_attack", semanticActorId: "p1", targetId: "p2" } }],
  });
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline([mismatchedProvider]))), [],
    "a provider marker is an actor id from the real producer, not the effect id");

  const unproven = roomFromTimeline([
    serpentGroup(uuid(21), 1, { publicCardEffects: [] }),
    { ...serpentGroup(uuid(22), 2), presentation: false },
    { ...serpentGroup(uuid(23), 3), publicCardEffects: [{ effectId: "other", semantics: "PROVEN" }] },
  ]);
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, unproven)), []);
});

test("excludes all private fields, draws, gains, private proof keys, initial deals and unknown records", () => {
  const timeline = [
    cardEvent(uuid(30), 1, { action: "draw", drawPlayerId: "p1", privateToPlayerId: "p1", privateHandTransfer: { cardId: "own-secret" } }),
    cardEvent(uuid(31), 2, { action: "draw", drawPlayerId: "p2", privateToPlayerId: "p2", privateHandTransfer: { cardId: "other-secret" } }),
    cardEvent(uuid(32), 3, { action: "gain", privateStealResult: { card: { id: "steal-secret" } } }),
    { type: "message", id: uuid(33), message: "The discard pile is shuffled into a new draw deck.", drawPlayerId: "p1" },
    { type: "message", id: uuid(34), message: "The discard pile is shuffled into a new draw deck.", initialDeal: true },
    { type: "message", id: uuid(35), message: "The discard pile is shuffled into a new draw deck.", privateProofInternal: "secret" },
    { type: "future-event", id: uuid(36), message: "The discard pile is shuffled into a new draw deck." },
  ];
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline(timeline))), []);
});

test("requires source-valid card fields, structured sequence and public identities", () => {
  const timeline = [
    cardEvent(uuid(40), 1, { card: { id: "id", kind: "Unknown", rank: "7", suit: "♥" } }),
    cardEvent(uuid(41), 2, { card: { id: "id", kind: "Attack", rank: "1", suit: "♥" } }),
    cardEvent(uuid(42), undefined),
    cardEvent(uuid(43), 4, { player: "UNKNOWN" }),
    cardEvent(uuid(44), 5, { target: "UNKNOWN" }),
    cardEvent(uuid(45), 6, { action: "gain" }),
  ];
  const state = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline(timeline));
  assert.deepEqual(historyMessages(state), []);
  assert.equal(state.mode, "observed", "a structured event without a public sequence is filtered before it enters the candidate window");
});

test("updates an overlapping same-ID correction in place and preserves distinct equal-text rows", () => {
  const first = cardEvent(uuid(50), 1);
  const second = cardEvent(uuid(51), 2, { target: "ALICE", card: { id: "physical-2", kind: "Dodge", rank: "8", suit: "♣" } });
  const initial = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline([first, second]));
  const corrected = { ...second, card: { ...second.card, rank: "9" } };
  const third = cardEvent(uuid(52), 3);
  const next = reducePublicGameHistory(initial, roomFromTimeline([corrected, third]));
  assert.deepEqual(next.rows.map((row) => row.id), [uuid(50), uuid(51), uuid(52)]);
  assert.equal(next.rows[1].message, "ALICE responds with 9♣ Dodge.");
  assert.equal(next.rows[0].message, next.rows[2].message, "identical wording remains separate when IDs differ");
  assert.deepEqual(next.window, [uuid(51), uuid(52)]);
});

test("uses longest suffix-prefix overlap and marks no-overlap, stale-prefix and empty resets", () => {
  const initial = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline([
    cardEvent(uuid(60), 1), cardEvent(uuid(61), 2), cardEvent(uuid(62), 3),
  ]));
  const overlap = reducePublicGameHistory(initial, roomFromTimeline([
    cardEvent(uuid(61), 2), cardEvent(uuid(62), 3), cardEvent(uuid(63), 4),
  ]));
  assert.equal(overlap.gap, false);
  assert.deepEqual(overlap.rows.map(({ id }) => id), [uuid(60), uuid(61), uuid(62), uuid(63)]);

  const gap = reducePublicGameHistory(overlap, roomFromTimeline([cardEvent(uuid(70), 5)]));
  assert.equal(gap.gap, true);
  assert.deepEqual(gap.rows.map(({ id }) => id), [uuid(70)]);
  const stale = reducePublicGameHistory(overlap, roomFromTimeline([cardEvent(uuid(60), 1), cardEvent(uuid(61), 2)]));
  assert.equal(stale.gap, true);
  assert.deepEqual(stale.rows.map(({ id }) => id), [uuid(60), uuid(61)]);
  const empty = reducePublicGameHistory(overlap, roomFromTimeline([]));
  assert.equal(empty.gap, true);
  assert.deepEqual(empty.rows, []);
});

test("switches malformed and duplicate candidate windows to a safe snapshot without carrying ambiguous IDs", () => {
  const duplicateId = uuid(80);
  const duplicate = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline([
    cardEvent(duplicateId, 1),
    { type: "message", id: duplicateId, message: "The discard pile is shuffled into a new draw deck." },
    cardEvent(uuid(81), 2),
  ]));
  assert.equal(duplicate.mode, "snapshot");
  assert.deepEqual(duplicate.rows.map(({ id }) => id), [uuid(81)]);

  const malformedRoom = roomFromTimeline([
    { type: "message", id: "legacy-4-old-window", message: "The discard pile is shuffled into a new draw deck." },
  ]);
  const malformed = reducePublicGameHistory(EMPTY_HISTORY, malformedRoom);
  assert.equal(malformed.mode, "snapshot");
  assert.match(malformed.rows[0].id, /^snapshot:/);
  assert.strictEqual(reducePublicGameHistory(malformed, malformedRoom), malformed,
    "re-reducing the same accepted snapshot preserves the state reference");
  const next = reducePublicGameHistory(malformed, roomFromTimeline([cardEvent(uuid(82), 1)]));
  assert.equal(next.mode, "observed");
  assert.equal(next.gap, true);
  assert.deepEqual(next.rows.map(({ id }) => id), [uuid(82)]);
});

test("detects ineligible reappearance, raw windows over 200, and UTF-16 row caps", () => {
  const prior = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline([cardEvent(uuid(90), 1), cardEvent(uuid(91), 2)]));
  const becamePrivate = reducePublicGameHistory(prior, roomFromTimeline([
    cardEvent(uuid(90), 1, { privateProofRevision: true }), cardEvent(uuid(92), 3),
  ]));
  assert.equal(becamePrivate.gap, true);
  assert.deepEqual(becamePrivate.rows.map(({ id }) => id), [uuid(92)]);

  const largeRaw = Array.from({ length: 201 }, (_, index) => ({
    type: "message", id: uuid(1000 + index), message: "The discard pile is shuffled into a new draw deck.",
  }));
  const large = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline(largeRaw));
  assert.equal(large.mode, "snapshot");
  assert.equal(large.rows.length, 200);

  const longName = "A".repeat(513);
  const tooLong = roomFromTimeline([{ type: "message", id: uuid(1300), message: `${longName} receives no Peach and is defeated.` }], {
    players: [{ ...players[0], name: longName, alive: false, role: "Rebel" }, players[1]],
  });
  assert.deepEqual(historyMessages(reducePublicGameHistory(EMPTY_HISTORY, tooLong)), []);
});

test("bounds windows, retains 1,000 rows, and marks oldest-row eviction", () => {
  const all = Array.from({ length: 1005 }, (_, index) => cardEvent(uuid(2000 + index), index + 1, {
    card: { id: `physical-${index}`, kind: "Attack", rank: String(index % 9 + 2), suit: "♥" },
  }));
  let state = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline(all.slice(0, 200)));
  for (let start = 199; start < all.length - 200; start += 199) {
    state = reducePublicGameHistory(state, roomFromTimeline(all.slice(start, Math.min(start + 200, all.length))));
  }
  state = reducePublicGameHistory(state, roomFromTimeline(all.slice(-200)));
  assert.equal(state.window.length, 200);
  assert.equal(state.rows.length, 1000);
  assert.equal(state.evicted, true);
  assert.equal(state.rows.at(-1).id, uuid(3004));
});

test("keeps a 200-event sliding window across skipped accepted snapshots", () => {
  const events = Array.from({ length: 350 }, (_, index) => cardEvent(uuid(4000 + index), index + 1));
  const first = reducePublicGameHistory(EMPTY_HISTORY, roomFromTimeline(events.slice(0, 200)));
  const skipped = reducePublicGameHistory(first, roomFromTimeline(events.slice(150, 350)));
  assert.equal(skipped.mode, "observed");
  assert.equal(skipped.gap, false);
  assert.equal(skipped.window.length, 200);
  assert.equal(skipped.rows.length, 350);
});

test("RoomSessionStore publishes accepted history atomically and clears it on view retirement", () => {
  const store = new RoomSessionStore(reducePublicGameHistory);
  store.setSession({ roomCode: "ABCDE", viewerId: "p1", epoch: 1, active: true });
  let notifications = 0;
  store.subscribe(() => { notifications++; });
  const initialRoom = roomFromTimeline([cardEvent(uuid(5000), 1)]);
  assert.equal(store.publish(initialRoom), true);
  assert.strictEqual(store.getSnapshot(), initialRoom);
  assert.deepEqual(store.getHistorySnapshot().rows.map(({ id }) => id), [uuid(5000)]);
  assert.equal(notifications, 1, "Room and history publish in one store notification");

  const rejected = { ...initialRoom, meId: "p2", timelineHistory: [cardEvent(uuid(5001), 2)] };
  assert.equal(store.publish(rejected), false);
  assert.deepEqual(store.getHistorySnapshot().rows.map(({ id }) => id), [uuid(5000)]);
  assert.equal(notifications, 1);

  store.setSession({ roomCode: "ABCDE", viewerId: "p2", epoch: 2, active: true });
  assert.equal(store.getSnapshot(), null);
  assert.strictEqual(store.getHistorySnapshot(), EMPTY_HISTORY);
  assert.equal(notifications, 2, "scope retirement clears Room and history with one notification");
});

test("Game Messages stays collapsed, pages 50 rows, announces coverage and recovers a lost anchor", async () => {
  const makeHistory = (count, start = 0, coverage = {}) => ({
    rows: Array.from({ length: count }, (_, offset) => {
      const index = start + offset;
      return Object.freeze({ id: uuid(6000 + index), message: `Message ${index}` });
    }),
    window: [], mode: "observed", gap: false, evicted: false, ...coverage,
  });
  const options = (history, historyScopeKey = "scope-1", messagesCollapsed = true) => ({
    messages: history.rows,
    historyMode: history.mode,
    historyGap: history.gap,
    historyEvicted: history.evicted,
    historyScopeKey,
    messagesCollapsed,
    onToggleMessages: () => {},
    onLeave: () => {},
    onDownloadServerDiagnostics: async () => new Blob(),
  });
  let renderer;
  const previousActEnvironment = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  await act(async () => { renderer = TestRenderer.create(React.createElement(GameSystemMenu, options(makeHistory(120)))); });
  await act(async () => renderer.root.findByProps({ "aria-label": "System menu" }).props.onClick());
  assert.equal(renderer.root.findByProps({ className: "stage-system-game-messages-toggle" }).props["aria-expanded"], false);
  assert.throws(() => renderer.root.findByProps({ id: "stage-system-game-messages-list" }));
  await act(async () => renderer.root.findByProps({ className: "stage-system-game-messages-toggle" }).props.onClick());
  await act(async () => renderer.update(React.createElement(GameSystemMenu, options(makeHistory(120), "scope-1", false))));
  const textRows = () => renderer.root.findByProps({ id: "stage-system-game-messages-list" }).findAllByType("p")
    .map((entry) => entry.findAllByType("span").map((span) => span.children.join("")).join(""))
    .filter((text) => text.startsWith("Message "));
  assert.equal(textRows().length, 50);
  assert.deepEqual(textRows().slice(0, 2), ["Message 70", "Message 71"]);
  await act(async () => renderer.root.findByProps({ "aria-label": "Older messages" }).props.onClick());
  assert.deepEqual(textRows().slice(0, 2), ["Message 20", "Message 21"]);

  await act(async () => renderer.update(React.createElement(GameSystemMenu, options(makeHistory(121), "scope-1", false))));
  assert.deepEqual(textRows().slice(0, 2), ["Message 20", "Message 21"], "new rows do not move the anchored older page");
  assert.equal(textRows().length, 50);
  await act(async () => renderer.root.findByProps({ "aria-label": "Newer messages" }).props.onClick());
  assert.equal(textRows().length, 50);
  assert.equal(renderer.root.findByProps({ className: "stage-system-game-messages-announcement" }).props["aria-live"], "polite");
  assert.ok(renderer.root.findAll((node) => node.type === "p" && node.props["aria-live"] === "off").length <= 50);

  const coveredHistory = makeHistory(121, 0, { mode: "snapshot", gap: true, evicted: true });
  await act(async () => renderer.update(React.createElement(GameSystemMenu, options(coveredHistory, "scope-1", false))));
  const coverageText = renderer.root.findByProps({ className: "stage-system-game-messages-coverage" })
    .findAllByType("p").map((entry) => entry.children.join(""));
  assert.ok(coverageText.includes("Current snapshot only; earlier messages may be missing."));
  assert.ok(coverageText.includes("A gap or reset was detected; only the current observed segment is retained."));
  assert.ok(coverageText.includes("The oldest retained messages were evicted by the history limit."));

  await act(async () => renderer.update(React.createElement(GameSystemMenu, options(makeHistory(60, 120), "scope-1", false))));
  assert.deepEqual(textRows(), Array.from({ length: 50 }, (_, index) => `Message ${130 + index}`),
    "when the anchored row is evicted, the menu returns to the latest retained page");
  assert.equal(renderer.root.findByProps({ className: "stage-system-game-messages-page-notice" }).props.role, "status");
  assert.equal(renderer.root.findByProps({ className: "stage-system-game-messages-page-notice" }).children.join(""),
    "The selected page is no longer available. Showing the latest messages.");

  await act(async () => renderer.update(React.createElement(GameSystemMenu, options(makeHistory(50), "scope-2", false))));
  assert.deepEqual(textRows(), Array.from({ length: 50 }, (_, index) => `Message ${index}`), "scope change resets to the current latest page");
  await act(async () => renderer.unmount());
  globalThis.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
});
