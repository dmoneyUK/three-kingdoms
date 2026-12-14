import { cardDefinition } from "../../game/cards";
import { CARD_KINDS, type CardKind, type CardRank, type CardSuit } from "../../game/model";
import { describeEvent } from "../presentation/projection/event-helpers";
import type { GameEvent, Room } from "./room-contracts";

export type HistoryRow = Readonly<{ id: string; message: string }>;
export type HistoryState = Readonly<{
  rows: readonly HistoryRow[];
  window: readonly string[];
  mode: "observed" | "snapshot";
  gap: boolean;
  evicted: boolean;
}>;

const EMPTY_ROWS: readonly HistoryRow[] = Object.freeze([]);
const EMPTY_WINDOW: readonly string[] = Object.freeze([]);
export const EMPTY_HISTORY: HistoryState = Object.freeze({
  rows: EMPTY_ROWS,
  window: EMPTY_WINDOW,
  mode: "observed",
  gap: false,
  evicted: false,
});

const MAX_INPUT_ROWS = 200;
const MAX_RETAINED_ROWS = 1000;
const MAX_MESSAGE_UNITS = 512;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_ROLES = new Set(["Lord", "Loyalist", "Rebel", "Spy"]);
const CARD_RANKS = new Set<CardRank>(["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]);
const CARD_SUITS = new Set<CardSuit>(["♥", "♦", "♣", "♠"]);
const SINGLE_ACTIONS = new Set(["play", "equip", "activate", "discard", "reveal"]);
const SERPENT_CONTEXTS = new Set(["DIRECT_ATTACK", "DUEL_RESPONSE", "LUST_DUEL_RESPONSE", "GROUP_RESPONSE", "BORROWED_SWORD"]);

type Candidate = Readonly<{ id: string | null; message: string; index: number }>;
type PlayerIdentity = Readonly<{ id: string; name: string }>;
type PublicRoom = Pick<Room, "code" | "status" | "players">;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function identityKey(id: string): string {
  return id.toLowerCase();
}

function publicPlayerIdentities(room: PublicRoom): { uniqueByName: ReadonlyMap<string, PlayerIdentity>; uniqueById: ReadonlyMap<string, PlayerIdentity> } {
  const names = new Map<string, PlayerIdentity[]>();
  const ids = new Map<string, PlayerIdentity[]>();
  for (const player of room.players ?? []) {
    if (typeof player?.id !== "string" || !player.id.trim() || typeof player?.name !== "string" || !player.name.trim()) continue;
    const identity = { id: player.id, name: player.name };
    names.set(player.name, [...(names.get(player.name) ?? []), identity]);
    ids.set(player.id, [...(ids.get(player.id) ?? []), identity]);
  }
  return {
    uniqueByName: new Map([...names].flatMap(([name, matches]) => matches.length === 1 ? [[name, matches[0]] as const] : [])),
    uniqueById: new Map([...ids].flatMap(([id, matches]) => matches.length === 1 ? [[id, matches[0]] as const] : [])),
  };
}

function allowedMessageText(event: Record<string, unknown>, room: PublicRoom): string | null {
  if (event.type !== "message" || typeof event.message !== "string") return null;
  const { uniqueByName } = publicPlayerIdentities(room);
  const allowed = new Set([
    "The discard pile is shuffled into a new draw deck.",
    "The defeated turn owner cannot continue; the next living player begins their turn.",
    "Bumper Harvest finishes resolving.",
  ]);
  if (room.status === "finished") {
    for (const message of [
      "This room closes after five minutes with no activity.",
      "This game closes after five minutes with no game events.",
      "Traitor victory! The match is over.",
      "Rebel victory! The match is over.",
      "Lord and Loyalist victory! The match is over.",
    ]) allowed.add(message);
  }

  for (const player of room.players ?? []) {
    if (typeof player?.name !== "string" || !player.name.trim() || !uniqueByName.has(player.name)) continue;
    const name = player.name;
    if (player.alive === false) {
      allowed.add(name + " receives no Peach and is defeated.");
      allowed.add(name + " discards all remaining cards after being defeated.");
    }
    if ((player.alive === false || room.status === "finished")
      && typeof player.role === "string" && PUBLIC_ROLES.has(player.role)) {
      allowed.add(name + "'s role is revealed: " + player.role + ".");
    }
    for (const text of [
      "completes Stargazing; normal turn processing resumes.",
      "distributes 2 cards with Legacy.",
      "declines Second Wind.",
      "completes Discard; the turn-end event begins.",
    ]) allowed.add(name + " " + text);
  }

  return allowed.has(event.message) ? event.message : null;
}

function hasPrivateMarker(event: Record<string, unknown>): boolean {
  const privateFields = ["privateToPlayerId", "privateHandTransfer", "privateStealResult", "privateStealParticipantResult", "drawPlayerId"];
  if (privateFields.some((key) => Object.prototype.hasOwnProperty.call(event, key))) return true;
  if (Object.keys(event).some((key) => key.toLowerCase().startsWith("private"))) return true;
  if (event.initialDeal === true) return true;
  return typeof event.action === "string" && (event.action === "draw" || event.action.startsWith("private_"));
}

function validCard(value: unknown): value is { id: string; kind: CardKind; rank: CardRank; suit: CardSuit } {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()
    || typeof value.kind !== "string" || !CARD_KINDS.includes(value.kind as CardKind)
    || typeof value.rank !== "string" || !CARD_RANKS.has(value.rank as CardRank)
    || typeof value.suit !== "string" || !CARD_SUITS.has(value.suit as CardSuit)) return false;
  try {
    return Boolean(cardDefinition(value.kind as CardKind));
  } catch {
    return false;
  }
}

function hasSerpentSpearProof(event: Record<string, unknown>, cardValues: readonly unknown[], player: PlayerIdentity, target: PlayerIdentity): boolean {
  if (!Array.isArray(event.publicCardEffects) || cardValues.length !== 2 || event.playedAs !== "attack") return false;
  const cards = cardValues.filter(validCard);
  if (cards.length !== 2 || new Set(cards.map(({ id }) => id)).size !== 2) return false;
  const proofs = event.publicCardEffects.filter((candidate) => isRecord(candidate)
    && candidate.semantics === "PROVEN"
    && candidate.effectId === "serpent_spear_attack"
    && candidate.effectClass === "CONVERSION"
    && candidate.eventId === event.id
    && candidate.activationOwnerId === player.id
    && candidate.targetId === target.id
    && candidate.resultingCardKind === "Attack"
    && candidate.outcome === "AS_ATTACK");
  if (proofs.length !== 1) return false;
  const proof = proofs[0] as Record<string, unknown>;
  if (!Array.isArray(proof.materials) || proof.materials.length !== 2) return false;
  const materialsMatch = cards.every((card, index) => {
    const material = proof.materials?.[index];
    return isRecord(material) && material.cardId === card.id && material.ownerId === player.id
      && material.fromZone === "HAND" && material.toZone === "DISCARD";
  });
  if (!materialsMatch || !isRecord(proof.attackContext)) return false;
  const context = proof.attackContext;
  return SERPENT_CONTEXTS.has(String(context.kind))
    && context.providerId === "serpent_spear_attack"
    && context.semanticActorId === player.id;
}

function sanitizedCardDescription(event: Record<string, unknown>, uniqueByName: ReadonlyMap<string, PlayerIdentity>): string | null {
  if (event.presentation === false || hasPrivateMarker(event)) return null;
  if (typeof event.id !== "string" || !UUID_PATTERN.test(event.id)
    || !Number.isSafeInteger(event.publicSequence) || (event.publicSequence as number) < 1
    || typeof event.player !== "string" || typeof event.target !== "string") return null;
  const player = uniqueByName.get(event.player);
  const target = uniqueByName.get(event.target);
  if (!player || !target) return null;

  if (event.type === "card") {
    if (typeof event.action !== "string" || !SINGLE_ACTIONS.has(event.action) || !validCard(event.card)) return null;
    if (Object.prototype.hasOwnProperty.call(event, "playedAs")
      && event.playedAs !== "attack" && event.playedAs !== "dodge") return null;
    const safeEvent = {
      type: "card" as const,
      id: event.id,
      player: player.name,
      target: target.name,
      action: event.action as "play" | "equip" | "activate" | "discard" | "reveal",
      card: { id: "public-history-card", kind: event.card.kind, rank: event.card.rank, suit: event.card.suit },
      ...(event.playedAs === "attack" || event.playedAs === "dodge" ? { playedAs: event.playedAs } : {}),
    } satisfies GameEvent;
    return describeEvent(safeEvent);
  }

  if (event.type !== "cards" || !Array.isArray(event.cards)
    || !event.cards.length || event.cards.some((card) => !validCard(card))) return null;
  const cards = event.cards as Array<{ id: string; kind: CardKind; rank: CardRank; suit: CardSuit }>;
  if (new Set(cards.map(({ id }) => id)).size !== cards.length) return null;
  let action: "discard" | "play";
  if (event.action === "discard") {
    action = "discard";
  } else if (event.action === "play" && hasSerpentSpearProof(event, cards, player, target)) {
    action = "play";
  } else {
    // Current Bumper Harvest grouped reveal records are non-presentational;
    // an unproven reveal or grouped play is intentionally omitted.
    return null;
  }
  const safeEvent = {
    type: "cards" as const,
    id: event.id,
    player: player.name,
    target: target.name,
    action,
    cards: cards.map((card) => ({ id: "public-history-card", kind: card.kind, rank: card.rank, suit: card.suit })),
  } satisfies GameEvent;
  return describeEvent(safeEvent);
}

function safeMessage(event: unknown, room: PublicRoom, uniqueByName: ReadonlyMap<string, PlayerIdentity>): string | null {
  if (!isRecord(event) || hasPrivateMarker(event)) return null;
  if (event.type === "message") return allowedMessageText(event, room);
  return sanitizedCardDescription(event, uniqueByName);
}

function freezeRows(rows: readonly HistoryRow[]): readonly HistoryRow[] {
  return Object.freeze(rows.map((row) => Object.isFrozen(row) ? row : Object.freeze({ id: row.id, message: row.message })));
}

function makeState(
  rows: readonly HistoryRow[],
  window: readonly string[],
  mode: HistoryState["mode"],
  gap: boolean,
  evicted: boolean,
): HistoryState {
  return Object.freeze({ rows: freezeRows(rows), window: Object.freeze([...window]), mode, gap, evicted });
}

function sameState(left: HistoryState, right: HistoryState): boolean {
  return left.mode === right.mode && left.gap === right.gap && left.evicted === right.evicted
    && left.window.length === right.window.length
    && left.window.every((id, index) => id === right.window[index])
    && left.rows.length === right.rows.length
    && left.rows.every((row, index) => row.id === right.rows[index]?.id && row.message === right.rows[index]?.message);
}

function stable(previous: HistoryState, next: HistoryState): HistoryState {
  return sameState(previous, next) ? previous : next;
}

function currentCandidates(room: Room): { rows: Candidate[]; snapshot: boolean; duplicateKeys: ReadonlySet<string> } {
  const timeline = room.timelineHistory ?? room.timeline;
  if (!Array.isArray(timeline)) return { rows: [], snapshot: true, duplicateKeys: new Set() };
  const { uniqueByName } = publicPlayerIdentities(room);
  const rawIdCounts = new Map<string, number>();
  for (const event of timeline) {
    if (!isRecord(event) || typeof event.id !== "string" || !event.id) continue;
    const key = identityKey(event.id);
    rawIdCounts.set(key, (rawIdCounts.get(key) ?? 0) + 1);
  }
  const duplicateKeys = new Set([...rawIdCounts].filter(([, count]) => count > 1).map(([key]) => key));
  const rows: Candidate[] = [];
  let snapshot = timeline.length > MAX_INPUT_ROWS || duplicateKeys.size > 0;
  let lastSequence: number | null = null;
  timeline.forEach((event, index) => {
    if (!isRecord(event)) {
      snapshot = true;
      return;
    }
    const message = safeMessage(event, room, uniqueByName);
    if (!message || message.length > MAX_MESSAGE_UNITS) return;
    const id = typeof event.id === "string" ? event.id : null;
    const key = id ? identityKey(id) : null;
    if (key && duplicateKeys.has(key)) return;
    if (!id || !UUID_PATTERN.test(id)) snapshot = true;
    const hasSequence = Object.prototype.hasOwnProperty.call(event, "publicSequence");
    if (event.type === "card" || event.type === "cards" || hasSequence) {
      if (!Number.isSafeInteger(event.publicSequence) || (event.publicSequence as number) < 1) {
        snapshot = true;
      } else {
        const sequence = event.publicSequence as number;
        if (lastSequence !== null && sequence <= lastSequence) snapshot = true;
        lastSequence = sequence;
      }
    }
    rows.push({ id, message, index });
  });
  return { rows, snapshot, duplicateKeys };
}

function snapshotRows(candidates: readonly Candidate[], duplicateKeys: ReadonlySet<string>): { rows: readonly HistoryRow[]; window: readonly string[] } {
  const rows = candidates.filter((candidate) => !candidate.id || !duplicateKeys.has(identityKey(candidate.id)))
    .slice(-MAX_INPUT_ROWS)
    .map((candidate) => ({
      id: candidate.id && UUID_PATTERN.test(candidate.id) ? candidate.id : "snapshot:" + candidate.index,
      message: candidate.message,
    }));
  return { rows: freezeRows(rows), window: rows.map(({ id }) => id) };
}

function longestSuffixPrefixOverlap(previous: readonly string[], incoming: readonly string[]): number {
  const max = Math.min(previous.length, incoming.length);
  for (let length = max; length > 0; length--) {
    let matches = true;
    const previousStart = previous.length - length;
    for (let offset = 0; offset < length; offset++) {
      if (identityKey(previous[previousStart + offset]) !== identityKey(incoming[offset])) {
        matches = false;
        break;
      }
    }
    if (matches) return length;
  }
  return 0;
}

/** Reduce one already accepted normalized Room into a bounded public-only observed history segment. */
export function reducePublicGameHistory(previous: HistoryState, room: Room): HistoryState {
  const { rows: candidates, snapshot, duplicateKeys } = currentCandidates(room);
  if (snapshot) {
    const next = snapshotRows(candidates, duplicateKeys);
    return stable(previous, makeState(next.rows, next.window, "snapshot", true, previous.evicted));
  }

  const incoming = candidates as Array<Candidate & { id: string }>;
  const incomingKeys = new Set(incoming.map(({ id }) => identityKey(id)));
  const previousKeys = new Set(previous.rows.map(({ id }) => identityKey(id)));
  const ineligibleReappearance = (room.timelineHistory ?? room.timeline).some((event) => {
    if (!isRecord(event) || typeof event.id !== "string") return false;
    const key = identityKey(event.id);
    return previousKeys.has(key) && !incomingKeys.has(key);
  });
  const priorHasRows = previous.rows.length > 0 || previous.window.length > 0;
  if (ineligibleReappearance) {
    const seeded = incoming.map(({ id, message }) => ({ id, message }));
    return stable(previous, makeState(seeded, incoming.map(({ id }) => id), "observed", true, previous.evicted));
  }
  if (!incoming.length) {
    if (!priorHasRows) return stable(previous, makeState([], [], "observed", previous.gap, previous.evicted));
    return stable(previous, makeState([], [], "observed", true, previous.evicted));
  }
  if (!priorHasRows) {
    const seeded = incoming.map(({ id, message }) => ({ id, message }));
    return stable(previous, makeState(seeded, incoming.map(({ id }) => id), "observed", previous.gap, previous.evicted));
  }
  if (previous.mode === "snapshot") {
    const seeded = incoming.map(({ id, message }) => ({ id, message }));
    return stable(previous, makeState(seeded, incoming.map(({ id }) => id), "observed", true, previous.evicted));
  }

  const overlap = longestSuffixPrefixOverlap(previous.window, incoming.map(({ id }) => id));
  const newRows = incoming.slice(overlap);
  if (!overlap || newRows.some(({ id }) => previousKeys.has(identityKey(id)))) {
    const seeded = incoming.map(({ id, message }) => ({ id, message }));
    return stable(previous, makeState(seeded, incoming.map(({ id }) => id), "observed", true, previous.evicted));
  }

  const retained = previous.rows.map((row) => {
    const key = identityKey(row.id);
    const correction = incoming.slice(0, overlap).find((candidate) => identityKey(candidate.id) === key);
    return correction && correction.message !== row.message ? { id: row.id, message: correction.message } : row;
  });
  const combined = [...retained, ...newRows.map(({ id, message }) => ({ id, message }))];
  const didEvict = combined.length > MAX_RETAINED_ROWS;
  const boundedRows = combined.slice(-MAX_RETAINED_ROWS);
  const next = makeState(
    boundedRows,
    incoming.map(({ id }) => id),
    "observed",
    previous.gap,
    previous.evicted || didEvict,
  );
  return stable(previous, next);
}
