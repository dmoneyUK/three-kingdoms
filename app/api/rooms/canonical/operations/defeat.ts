import { cardDefinition, shuffle } from "../../../../../game/cards";
import { CARD_KINDS, type Card, type EquipmentZone } from "../../../../../game/model";
import { determineDefeatContinuation, type DefeatContinuation } from "../../../../../game/match/continuation";
import { determineMatchOutcome, type MatchOutcome } from "../../../../../game/match/outcome";
import type { DyingPending, SharedResponseWindowPending } from "../../../../../game/pending";
import { STANDARD_ROLE_SETS } from "../../../../../game/role-sets";
import { isCanonicalControl, type CanonicalPlayerRow, type CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

export type CanonicalDefeatPlayerChange = {
  playerId: string;
  hp: number | null;
  alive: number;
  handJson: string | null;
  judgementJson: string | null;
  equipmentJson: string | null;
};

/** Private plan. Card identities must stay on the server. */
export type CanonicalDefeatPlan = {
  targetId: string;
  sourceId: string | null;
  defeated: { hand: Card[]; judgement: Card[]; equipment: Card[] };
  reward: { playerId: string; drawn: Card[]; shuffled: boolean } | null;
  penalty: { playerId: string; hand: Card[]; equipment: Card[] } | null;
  playerChanges: CanonicalDefeatPlayerChange[];
  deckJson: string;
  discardJson: string;
  outcome: MatchOutcome | null;
  continuation: DefeatContinuation;
};

/** Supplied only after the shared-window planner has revalidated that no intent wins. */
export type CanonicalDefeatClaim = {
  windowId: string;
  claimId: string;
  now: number;
  expectedPendingJson: string;
};

type PlayerZones = { hand: Card[]; judgement: Card[]; equipment: EquipmentZone };

/** Stable IDs for distinct events/checkpoints derived from one server-generated UUID. */
export function deriveCanonicalDefeatId(seed: string, index: number): string | null {
  if (typeof seed !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(seed)
    || !Number.isInteger(index) || index < 0 || index > 15) return null;
  return `${seed.slice(0, -1)}${(Number.parseInt(seed.at(-1)!, 16) ^ index).toString(16)}`;
}

function playerChange(player: CanonicalPlayerRow, changes: Partial<CanonicalDefeatPlayerChange>): CanonicalDefeatPlayerChange {
  return { playerId: player.id, hp: player.hp, alive: player.alive, handJson: player.hand_json,
    judgementJson: player.judgement_json, equipmentJson: player.equipment_json, ...changes };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function parse(value: string | null, fallback: unknown): unknown {
  try { return value === null ? fallback : JSON.parse(value); } catch { return undefined; }
}

function isCard(value: unknown): value is Card {
  const card = record(value);
  return Boolean(card && Object.keys(card).length === 4 && typeof card.id === "string" && card.id.length
    && CARD_KINDS.includes(card.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(card.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(card.rank)));
}

function cardList(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(isCard) ? value : null;
}

function equipment(value: unknown): EquipmentZone | null {
  const zone = record(value);
  if (!zone) return null;
  const result: EquipmentZone = {};
  for (const [slot, card] of Object.entries(zone)) {
    if (!["weapon", "armor", "offensiveHorse", "defensiveHorse"].includes(slot)) return null;
    if (card === null) continue;
    if (!isCard(card) || cardDefinition(card.kind).equipmentSlot !== slot) return null;
    result[slot as keyof EquipmentZone] = card;
  }
  return result;
}

function sameCard(left: Card, right: Card): boolean {
  return left.id === right.id && left.kind === right.kind && left.suit === right.suit && left.rank === right.rank;
}

function equippedCards(zone: EquipmentZone): Card[] {
  return Object.values(zone).filter((card): card is Card => Boolean(card));
}

/** A suspended group may also reference a card already in Discard. */
function physicalCards(deck: Card[], discard: Card[], players: Map<string, PlayerZones>, held: Card[]): Map<string, Card> | null {
  const result = new Map<string, Card>();
  const add = (card: Card) => {
    if (result.has(card.id)) return false;
    result.set(card.id, card);
    return true;
  };
  for (const card of [...deck, ...discard]) if (!add(card)) return null;
  for (const zone of players.values()) {
    for (const card of [...zone.hand, ...zone.judgement, ...equippedCards(zone.equipment)]) if (!add(card)) return null;
  }
  const heldIds = new Set<string>();
  for (const card of held) {
    if (!isCard(card) || heldIds.has(card.id)) return null;
    heldIds.add(card.id);
    const existing = result.get(card.id);
    if (existing) {
      if (!discard.some(candidate => sameCard(candidate, card))) return null;
    } else if (!add(card)) return null;
  }
  return result;
}

/** Uses the existing shuffle with a deterministic source, including after deck exhaustion. */
function drawReward(deck: Card[], discard: Card[], seedText: string) {
  let seed = 0x811c9dc5;
  for (const character of seedText) seed = Math.imul(seed ^ character.charCodeAt(0), 0x01000193) >>> 0;
  if (seed === 0) seed = 0x9e3779b9;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 0x100000000;
  };
  let nextDeck = [...deck], nextDiscard = [...discard], shuffled = false;
  const drawn: Card[] = [];
  while (drawn.length < 3) {
    if (!nextDeck.length) {
      if (!nextDiscard.length) break;
      nextDeck = shuffle(nextDiscard, random);
      nextDiscard = [];
      shuffled = true;
    }
    const card = nextDeck.shift();
    if (card) drawn.push(card);
  }
  return { deck: nextDeck, discard: nextDiscard, drawn, shuffled };
}

/**
 * Plans the physical W12 settlement from the exact persisted Dying state.
 * The caller owns rescue exhaustion, authorization, log/causal records and atomic writes.
 */
export function buildCanonicalDefeatPlan(snapshot: CanonicalSnapshot, pending: DyingPending,
  seed: string, claim?: CanonicalDefeatClaim): CanonicalDefeatPlan | null {
  const { room, protocol, players } = snapshot;
  if (!deriveCanonicalDefeatId(seed, 0) || !pending || pending.kind !== "dying"
    || protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || protocol.control.room_uuid !== room.id || room.write_protocol !== 1
    || room.status !== "playing" || !["dying", "resolving"].includes(room.phase ?? "")
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 0
    || snapshot.work.length || snapshot.scheduler !== null || snapshot.scratchCount
    || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;

  // The shared planner proves no winner from the private submissions. W08
  // stores only the lease, and its original Dying record need not name an actor.
  const stored = record(parse(room.pending_json, null));
  let windowId: string | null = null;
  let storedDying: unknown = stored;
  if (stored?.kind === "shared_response_window") {
    const window = stored as unknown as SharedResponseWindowPending;
    const settlement = record(stored.settlement);
    if (room.phase !== "resolving" || window.version !== 1 || window.continuation?.mode !== "DYING_PEACH"
      || !claim || claim.expectedPendingJson !== room.pending_json || claim.windowId !== window.windowId
      || !settlement || Object.keys(settlement).sort().join(",") !== "claimId,leaseUntil,state"
      || settlement.state !== "CLAIMED" || settlement.claimId !== claim.claimId
      || !Number.isSafeInteger(claim.now) || claim.now < 0 || !Number.isSafeInteger(settlement.leaseUntil)
      || (settlement.leaseUntil as number) <= claim.now || !window.windowId || window.targetId !== pending.targetId
      || window.requesterId !== pending.targetId) return null;
    windowId = window.windowId;
    storedDying = window.continuation.dying;
  } else if (claim) return null;
  try {
    if (JSON.stringify(storedDying) !== JSON.stringify(pending)) return null;
  } catch { return null; }
  if (snapshot.submissions.some(row => !windowId || row.table_kind !== "shared"
    || row.room_id !== room.id || row.window_id !== windowId)) return null;

  const roles = STANDARD_ROLE_SETS[players.length];
  if (!roles || JSON.stringify([...roles].sort()) !== JSON.stringify(players.map(player => player.role).sort())
    || players.some(player => ![0, 1].includes(player.alive) || !Number.isSafeInteger(player.seat)
      || player.alive === 1 && (player.hp === null || !Number.isSafeInteger(player.hp)))
    || !players.some(player => player.seat === room.turn_seat)) return null;
  const target = players.find(player => player.id === pending.targetId);
  const source = pending.sourceId === null ? null : players.find(player => player.id === pending.sourceId);
  if (!target || target.alive !== 1 || target.hp === null || target.hp > 0
    || pending.sourceId !== null && !source || !players.some(player => player.id === pending.resumePlayerId)
    || !windowId && !players.some(player => player.id === pending.actorId)
    || players.some(player => player.id !== target.id && player.alive === 1 && (player.hp ?? 0) <= 0)
    || pending.resumePending && (pending.resumePending.kind !== "response" || pending.resumePending.continuation?.kind !== "group")
    || determineMatchOutcome([...players])) return null;

  const deck = cardList(parse(room.deck_json, [])), discard = cardList(parse(room.discard_json, []));
  if (!deck || !discard) return null;
  const zones = new Map<string, PlayerZones>();
  for (const player of players) {
    const hand = cardList(parse(player.hand_json, [])), judgement = cardList(parse(player.judgement_json, []));
    const equipped = equipment(parse(player.equipment_json, {}));
    if (!hand || !judgement || !equipped) return null;
    zones.set(player.id, { hand, judgement, equipment: equipped });
  }
  const held = pending.resumePending?.continuation.heldCards ?? [];
  if (!Array.isArray(held)) return null;
  const before = physicalCards(deck, discard, zones, held);
  const targetZone = zones.get(target.id)!;
  if (!before || !targetZone) return null;

  const defeated = { hand: [...targetZone.hand], judgement: [...targetZone.judgement],
    equipment: equippedCards(targetZone.equipment) };
  const changes: CanonicalDefeatPlayerChange[] = [playerChange(target, { hp: 0, alive: 0,
    handJson: "[]", judgementJson: "[]", equipmentJson: "{}" })];
  zones.set(target.id, { hand: [], judgement: [], equipment: {} });
  let nextDeck = [...deck], nextDiscard = [...discard, ...defeated.hand, ...defeated.judgement, ...defeated.equipment];
  let reward: CanonicalDefeatPlan["reward"] = null, penalty: CanonicalDefeatPlan["penalty"] = null;
  if (source && source.id !== target.id && source.alive === 1) {
    const sourceZone = zones.get(source.id)!;
    if (target.role === "Rebel") {
      const draw = drawReward(nextDeck, nextDiscard, seed);
      nextDeck = draw.deck;
      nextDiscard = draw.discard;
      reward = { playerId: source.id, drawn: draw.drawn, shuffled: draw.shuffled };
      const hand = [...sourceZone.hand, ...draw.drawn];
      zones.set(source.id, { ...sourceZone, hand });
      changes.push(playerChange(source, { handJson: JSON.stringify(hand) }));
    } else if (target.role === "Loyalist" && source.role === "Lord") {
      const hand = [...sourceZone.hand], equipped = equippedCards(sourceZone.equipment);
      penalty = { playerId: source.id, hand, equipment: equipped };
      nextDiscard.push(...hand, ...equipped);
      zones.set(source.id, { ...sourceZone, hand: [], equipment: {} });
      changes.push(playerChange(source, { handJson: "[]", equipmentJson: "{}" }));
    }
  }

  const afterPlayers = players.map(player => player.id === target.id ? { ...player, alive: 0, hp: 0 } : player);
  const outcome = determineMatchOutcome(afterPlayers);
  const continuation = determineDefeatContinuation({ players: afterPlayers, turnSeat: room.turn_seat,
    resumePlayerId: pending.resumePlayerId, hasGroupContinuation: Boolean(pending.resumePending) });
  // Match finish releases the group's held cards to Discard after any reward draw.
  if (outcome && held.length) {
    const heldIds = new Set(held.map(card => card.id));
    nextDiscard = [...nextDiscard.filter(card => !heldIds.has(card.id)), ...held];
  }
  const after = physicalCards(nextDeck, nextDiscard, zones, outcome ? [] : held);
  if (!after || before.size !== after.size || [...before].some(([id, card]) => {
    const next = after.get(id);
    return !next || !sameCard(card, next);
  })) return null;
  return { targetId: target.id, sourceId: pending.sourceId, defeated, reward, penalty, playerChanges: changes,
    deckJson: JSON.stringify(nextDeck), discardJson: JSON.stringify(nextDiscard), outcome, continuation };
}
