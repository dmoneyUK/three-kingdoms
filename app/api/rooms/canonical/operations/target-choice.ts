import { cardDefinition } from "../../../../../game/cards";
import { getTriggeredEffects } from "../../../../../game/capabilities/triggers";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { NegationContinuation, TargetCardPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { publicCardPlayProvesEffectiveKind, type PresentationV2Event } from "../../../../../game/presentation-v2";
import { isCanonicalControl, type CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return undefined; }
}

function isCard(value: unknown): value is Card {
  const c = object(value);
  return Boolean(c && Object.keys(c).length === 4 && typeof c.id === "string" && c.id
    && CARD_KINDS.includes(c.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(c.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(c.rank)));
}

function cards(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(isCard) ? value : null;
}

function rootEvent(log: unknown, id: string): PresentationV2Event | null {
  if (!Array.isArray(log) || !log.every(entry => typeof entry === "string")) return null;
  const matches: PresentationV2Event[] = [];
  for (const entry of log as string[]) {
    if (!entry.startsWith("@card:")) continue;
    try {
      const event = object(JSON.parse(entry.slice(6)));
      if (!event) return null;
      if (event.id === id) matches.push({ ...event, id, type: "card" } as PresentationV2Event);
    } catch { return null; }
  }
  return matches.length === 1 ? matches[0]! : null;
}

/** Checks the paid root and physical zones for the existing Negation or choice. */
function readTargetRoot(snapshot: CanonicalSnapshot, pending: TargetCardPending | NegationContinuation,
  stage: "NEGATION" | "SETTLEMENT") {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.room_uuid !== room.id || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1 || room.status !== "playing"
    || !(stage === "NEGATION" ? ["response", "resolving"] : ["response"]).includes(room.phase ?? "")
    || room.shared_response_commit_id !== null || snapshot.work.length
    || snapshot.scheduler !== null || snapshot.scratchCount || !judgementRosterIsHumanOrControlledTest(snapshot)
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch)) return null;
  const kind = pending.kind === "target_card" ? pending.cardKind
    : pending.effect.kind === "dismantle" ? "Dismantle" : pending.effect.kind === "steal" ? "Steal" : pending.effect.kind === "borrowed_sword" ? "BorrowedSword" : null;
  const targetId = pending.kind === "target_card" ? pending.targetId
    : pending.effect.kind === "dismantle" || pending.effect.kind === "steal" || pending.effect.kind === "borrowed_sword" ? pending.effect.targetId : null;
  const causal = pending.causal;
  const held = cards(pending.heldCards);
  const root = held?.length === 1 ? held[0]! : null;
  const source = players.find(player => player.id === pending.sourceId && player.alive === 1 && player.seat === room.turn_seat);
  const target = players.find(player => player.id === targetId && player.alive === 1 && player.id !== source?.id);
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(candidate => candidate.frameId === causal?.frameId);
  const event = pending.rootEventId ? rootEvent(parse(room.log_json), pending.rootEventId) : null;
  if (!kind || !source || !target || !root || !causal || !envelope || !frame || !event
    || pending.rootCardId !== root.id || pending.rootCardKind !== root.kind || !pending.rootResolutionId
    || event.resolutionId !== pending.rootResolutionId || event.player !== source.name
    || !publicCardPlayProvesEffectiveKind(event, root, kind, source.id, target.id)
    || !["play", "play-struck"].includes(pending.resumePhase) || envelope.interactionId !== causal.interactionId
    || envelope.activeFrameId !== causal.frameId || envelope.checkpoint.frameId !== causal.frameId
    || envelope.checkpoint.stage !== stage || frame.stage !== stage || frame.parentFrameId != null
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== cardDefinition(kind).name
    || JSON.stringify(frame.origin.originalTargetIds) !== JSON.stringify([target.id])
    || frame.current.currentSourceId !== source.id || frame.current.currentEffect !== cardDefinition(kind).name
    || JSON.stringify(frame.current.currentTargetIds) !== JSON.stringify([target.id])) return null;
  if (pending.kind === "target_card" ? pending.actorId !== source.id || frame.current.resolvingPlayerId !== source.id
    : pending.kind !== "negation" || pending.effectTargetId !== target.id || pending.cardName !== cardDefinition(kind).name
      || typeof pending.negated !== "boolean") return null;

  // A paid root is held by the continuation, never also in a physical zone.
  const deck = cards(parse(room.deck_json) ?? []);
  const discard = cards(parse(room.discard_json) ?? []);
  if (!deck || !discard) return null;
  const zones = [...deck, ...discard];
  for (const player of players) {
    const hand = cards(parse(player.hand_json) ?? []);
    const judgement = cards(parse(player.judgement_json) ?? []);
    const equipment = object(parse(player.equipment_json) ?? {});
    const equipped = equipment ? Object.values(equipment).filter(value => value != null) : null;
    if (!hand || !judgement || !equipped || !equipped.every(isCard)) return null;
    zones.push(...hand, ...judgement, ...equipped as Card[]);
  }
  if (zones.some(card => card.id === root.id) || new Set(zones.map(card => card.id)).size !== zones.length) return null;
  return { source, target, root, kind, envelope };
}

export function readCanonicalTargetWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  if (!continuation || continuation.kind !== "negation"
    || continuation.effect?.kind !== "dismantle" && continuation.effect?.kind !== "steal") return null;
  return readTargetRoot(snapshot, continuation, "NEGATION");
}

export function readCanonicalTargetChoice(snapshot: CanonicalSnapshot) {
  const raw = object(parse(snapshot.room.pending_json));
  if (raw?.kind !== "target_card" || snapshot.submissions.length) return null;
  const pending = raw as unknown as TargetCardPending;
  const root = readTargetRoot(snapshot, pending, "SETTLEMENT");
  if (!root) return null;
  return { ...root, pending };
}

/** Resolves one opaque hand position against the current authenticated snapshot. */
export function selectCanonicalTargetHand(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string,
  handIndex: number) {
  const read = readCanonicalTargetChoice(snapshot);
  if (!read || read.source.id !== actorId || !/^[0-9a-f]{64}$/i.test(tokenHash)
    || read.source.token_hash !== tokenHash || !Number.isSafeInteger(handIndex) || handIndex < 0) return null;
  const sourceHand = cards(parse(read.source.hand_json) ?? []);
  const targetHand = cards(parse(read.target.hand_json) ?? []);
  const discard = cards(parse(snapshot.room.discard_json) ?? []);
  const equipment = object(parse(read.target.equipment_json) ?? {});
  const chosen = targetHand?.[handIndex];
  if (!sourceHand || !targetHand || !discard || !equipment || !chosen) return null;
  const remaining = targetHand.filter(card => card.id !== chosen.id);
  // A last-card loss can open another skill choice. That continuation is outside this task.
  if (!remaining.length && getTriggeredEffects({ event: "hand_lost", sourceId: read.target.id,
    sourceEquipment: Object.values(equipment).filter(isCard), sourceHand: remaining, lostCards: targetHand,
    playerId: read.target.id, hero: read.target.hero }).length) return null;
  return { ...read, chosen, targetHand: remaining,
    sourceHand: read.kind === "Steal" ? [...sourceHand, chosen] : sourceHand,
    discard: [...discard, read.root, ...(read.kind === "Dismantle" ? [chosen] : [])] };
}

/** Resolves a public card against the same authenticated, complete physical snapshot. */
export function selectCanonicalTargetCard(snapshot: CanonicalSnapshot, actorId: string, tokenHash: string,
  zone: "equipment" | "judgement", cardId: string) {
  const read = readCanonicalTargetChoice(snapshot);
  if (!read || read.source.id !== actorId || !/^[0-9a-f]{64}$/i.test(tokenHash)
    || read.source.token_hash !== tokenHash || !["equipment", "judgement"].includes(zone)
    || typeof cardId !== "string" || !cardId) return null;
  const sourceHand = cards(parse(read.source.hand_json) ?? []);
  const targetHand = cards(parse(read.target.hand_json) ?? []);
  const discard = cards(parse(snapshot.room.discard_json) ?? []);
  const judgement = cards(parse(read.target.judgement_json) ?? []);
  const equipment = object(parse(read.target.equipment_json) ?? {});
  const slots = ["weapon", "armor", "offensiveHorse", "defensiveHorse"];
  if (!sourceHand || !targetHand || !discard || !judgement || !equipment
    || Object.entries(equipment).some(([slot, card]) => !slots.includes(slot)
      || card != null && (!isCard(card) || cardDefinition(card.kind).equipmentSlot !== slot))) return null;
  const matches = zone === "equipment"
    ? Object.entries(equipment).filter(([, card]) => isCard(card) && card.id === cardId)
    : judgement.filter(card => card.id === cardId).map(card => ["judgement", card] as const);
  if (matches.length !== 1 || !isCard(matches[0]![1])) return null;
  const chosen = matches[0]![1] as Card;
  const nextEquipment = { ...equipment };
  if (zone === "equipment") {
    delete nextEquipment[matches[0]![0]];
    const effects = getTriggeredEffects({ event: "equipment_lost", sourceId: read.target.id, playerId: read.target.id,
      hero: read.target.hero, sourceEquipment: Object.values(nextEquipment).filter(isCard),
      sourceHand: targetHand, sourceJudgement: judgement, lostCards: [chosen] });
    if (effects.some(effect => effect.effectId !== "sun_shangxiang_daredevil")) return null;
  }
  return { ...read, chosen, sourceHand: read.kind === "Steal" ? [...sourceHand, chosen] : sourceHand,
    targetHand, targetEquipment: nextEquipment,
    targetJudgement: zone === "judgement" ? judgement.filter(card => card.id !== cardId) : judgement,
    discard: [...discard, read.root, ...(read.kind === "Dismantle" ? [chosen] : [])] };
}

/** The same paid physical-root proof, restricted to the Borrowed Sword window. */
export function readCanonicalBorrowedSwordWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  if (continuation?.kind !== "negation" || continuation.effect?.kind !== "borrowed_sword") return null;
  return readTargetRoot(snapshot, continuation, "NEGATION");
}
