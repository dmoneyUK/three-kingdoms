import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  appendUniqueEvents,
  describeEvent,
  eventCards,
  eventImportance,
  isJudgementReveal,
  movesDirectlyToDiscard,
  publicSequenceForEvent,
  retainsAtPlayer,
  settlesInJudgement,
} from "../app/presentation/projection/event-helpers.ts";
import "./room-projection-cache.test.mjs";
import "./ux3-public-game-history.test.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("FE-18A GameRoom imports the extracted contracts and event helpers", () => {
  const gameRoom = read("../app/components/game/game-room.tsx");
  const contracts = read("../app/room-session/room-contracts.ts");
  const helpers = read("../app/presentation/projection/event-helpers.ts");

  for (const name of [
    "PresentationImportance",
    "PresentationEventMeta",
    "PrivateHandTransfer",
    "CardEvent",
    "CardGroupEvent",
    "GameEvent",
    "PrivateStealParticipantResult",
    "PrivateStealResult",
    "Room",
  ]) assert.match(contracts, new RegExp(`export type ${name}\\b`));
  assert.match(gameRoom, /import type \{[^}]*\bGameEvent\b[^}]*\bRoom\b[^}]*\} from "\.\.\/\.\.\/room-session\/room-contracts"/);
  assert.match(read("../app/room-session/public-game-history.ts"), /import \{ describeEvent \} from "\.\.\/presentation\/projection\/event-helpers";[\s\S]*describeEvent\(safeEvent\)/);
  for (const name of [
    "publicSequenceForEvent", "eventCards", "movesDirectlyToDiscard", "settlesInJudgement",
    "retainsAtPlayer", "isJudgementReveal", "appendUniqueEvents", "eventImportance", "describeEvent",
  ]) assert.match(helpers, new RegExp(`export function ${name}\\b`));
});

test("FE-18A retires page-owned definitions without creating a page dependency", () => {
  const page = read("../app/page.tsx");
  const contracts = read("../app/room-session/room-contracts.ts");
  const helpers = read("../app/presentation/projection/event-helpers.ts");

  for (const name of [
    "PresentationImportance", "PresentationEventMeta", "PrivateHandTransfer", "CardEvent",
    "CardGroupEvent", "GameEvent", "PrivateStealParticipantResult", "PrivateStealResult", "Room",
  ]) assert.doesNotMatch(page, new RegExp(`^type ${name}\\b`, "m"));
  for (const name of [
    "publicSequenceForEvent", "eventCards", "movesDirectlyToDiscard", "settlesInJudgement",
    "retainsAtPlayer", "isJudgementReveal", "appendUniqueEvents", "eventImportance", "describeEvent",
  ]) assert.doesNotMatch(page, new RegExp(`^function ${name}\\b`, "m"));
  assert.match(contracts, /^import type \{/m);
  assert.doesNotMatch(contracts, /^import \{(?!\s*type\b)/m);
  assert.doesNotMatch(contracts, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(helpers, /from ["'][^"']*page(?:\.tsx)?["']/);
  assert.doesNotMatch(helpers, /PrivateStealParticipantResult|privateStealParticipantResult|PrivateStealResult/,
    "private participant results remain outside public event projection helpers");
});

test("FE-18A event-card, card-group, message and copy behavior remains unchanged", () => {
  const dodge = { id: "dodge-1", kind: "Dodge", rank: "7", suit: "♥" };
  const response = {
    type: "card", id: "response-1", player: "A", target: "B", action: "play",
    playedAs: "dodge", publicSequence: 5, importance: "essential", card: dodge,
  };
  const group = {
    type: "cards", id: "group-1", player: "A", target: "B", action: "play",
    cards: [dodge, { id: "peach-1", kind: "Peach", rank: "2", suit: "♣" }],
  };
  const message = { type: "message", id: "message-1", message: "Server-provided public message." };

  assert.deepEqual(eventCards(response), [dodge]);
  assert.deepEqual(eventCards(group), group.cards);
  assert.deepEqual(eventCards(message), []);
  assert.equal(describeEvent(response), "A uses 7♥ Dodge as Dodge against B.");
  assert.equal(describeEvent(group), "A discards 7♥ Dodge, 2♣ Peach with Serpent Spear to form an Attack on B.");
  assert.equal(describeEvent({ ...group, message: "Existing group copy." }), "Existing group copy.");
  assert.equal(describeEvent(message), "Server-provided public message.");
  assert.equal(eventImportance(response), "essential");
  assert.equal(eventImportance(message), "informational");
});

test("FE-18A discard and Judgement classifications retain their existing fallbacks", () => {
  const discarded = { type: "card", id: "discard-1", player: "A", target: "A", action: "discard", card: { id: "slash-1", kind: "Attack", rank: "9", suit: "♠" } };
  const groupDiscard = { type: "cards", id: "discard-group", player: "A", target: "A", action: "discard", cards: [discarded.card] };
  const judgementReveal = { type: "card", id: "judgement-reveal", player: "A", target: "A", action: "reveal", judgement: true, card: { id: "judgement-1", kind: "Overindulgence", rank: "A", suit: "♦" } };
  const judgementSettlement = { type: "card", id: "judgement-settle", player: "A", target: "A", action: "play", card: { id: "overindulgence-1", kind: "Overindulgence", rank: "A", suit: "♦" } };
  const ordinaryReveal = { ...judgementReveal, id: "ordinary-reveal", judgement: false };

  assert.equal(movesDirectlyToDiscard(discarded), true);
  assert.equal(movesDirectlyToDiscard(groupDiscard), true);
  assert.equal(movesDirectlyToDiscard(judgementReveal), true);
  assert.equal(movesDirectlyToDiscard(ordinaryReveal), false);
  assert.equal(isJudgementReveal(judgementReveal), true);
  assert.equal(isJudgementReveal(ordinaryReveal), false);
  assert.equal(isJudgementReveal(null), false);
  assert.equal(settlesInJudgement(judgementSettlement), true);
  assert.equal(settlesInJudgement({ ...judgementSettlement, playedAs: "attack" }), false);
  assert.equal(settlesInJudgement(undefined), false);
  assert.equal(retainsAtPlayer(discarded), false);
  assert.equal(retainsAtPlayer(judgementReveal), false);
  assert.equal(retainsAtPlayer(judgementSettlement), true);
  assert.equal(describeEvent(discarded), "A reveals and discards 9♠ Attack.");
  assert.equal(describeEvent(judgementReveal), "A reveals for judgement: A♦ Overindulgence.");
});

test("FE-18A duplicate event merging preserves existing-first order and object identity", () => {
  const original = { type: "message", id: "same", message: "first" };
  const ignoredDuplicate = { type: "message", id: "same", message: "later copy" };
  const next = { type: "message", id: "next", message: "next" };
  const ignoredRepeatedIncoming = { type: "message", id: "next", message: "later next copy" };
  const current = [original];

  const merged = appendUniqueEvents(current, [ignoredDuplicate, next, ignoredRepeatedIncoming]);
  assert.deepEqual(merged, [original, next]);
  assert.equal(merged[0], original);
  assert.equal(merged[1], next);
  assert.equal(appendUniqueEvents(current, [ignoredDuplicate]), current);
});

test("FE-18A public sequence lookup retains safe-integer and missing-value behavior", () => {
  const timeline = [
    { type: "message", id: "safe", message: "safe", publicSequence: 12 },
    { type: "message", id: "fraction", message: "fraction", publicSequence: 1.5 },
    { type: "message", id: "unsafe", message: "unsafe", publicSequence: Number.MAX_SAFE_INTEGER + 1 },
  ];

  assert.equal(publicSequenceForEvent(timeline, "safe"), 12);
  assert.equal(publicSequenceForEvent(timeline, "fraction"), undefined);
  assert.equal(publicSequenceForEvent(timeline, "unsafe"), undefined);
  assert.equal(publicSequenceForEvent(timeline, "missing"), undefined);
});
