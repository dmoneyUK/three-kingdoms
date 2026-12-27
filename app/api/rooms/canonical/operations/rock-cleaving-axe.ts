import type { Card, EquipmentZone } from "../../../../../game/model";
import type { AttackDodgedTriggerContinuation, ResponsePending, TriggerPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { resolveTriggeredEffect } from "../../../../../game/capabilities/triggers";
import type { CanonicalSnapshot } from "../contracts";
import { readPaidCheckpoint } from "../paid-checkpoint";

export const AXE_PROVIDER = "rock_cleaving_axe_attack_dodged";
function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return null; }
}
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function cards(value: string | null): Card[] | null {
  const parsed = parse(value ?? "[]");
  return Array.isArray(parsed) && parsed.every(card => object(card) && typeof card.id === "string"
    && typeof card.kind === "string" && typeof card.rank === "string" && typeof card.suit === "string") ? parsed as Card[] : null;
}
function equipment(value: string | null): EquipmentZone | null {
  const parsed = object(parse(value ?? "{}"));
  return parsed && Object.values(parsed).every(card => card === null || object(card) && typeof card.id === "string")
    ? parsed as EquipmentZone : null;
}
function records(log: string | null) {
  const entries = parse(log ?? "[]");
  if (!Array.isArray(entries) || !entries.every(entry => typeof entry === "string")) return null;
  return entries.flatMap(entry => {
    const prefix = ["@card:", "@cards:", "@event:"].find(candidate => entry.startsWith(candidate));
    if (!prefix) return [];
    const value = object(parse(entry.slice(prefix.length)));
    return value ? [{ prefix, value }] : [];
  });
}

/** The exact physical Attack, its physical Dodge, and the current optional Axe decision. */
export function readCanonicalAxe(snapshot: CanonicalSnapshot, stage: "open" | "choice" | "resume") {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing" || room.turn_seat === null
    || snapshot.work.length || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount) return null;
  const host = players.find(player => player.id === room.host_player_id);
  if (!host || players.some(player => player.seat < 0 || !["human", "test"].includes(player.controller_type)
    || player.is_test_player !== (player.controller_type === "test" ? 1 : 0)
    || player.controller_type === "test" && (room.test_room !== 1 || player.token_hash !== host.token_hash))) return null;
  const pending = parse(room.pending_json) as ResponsePending | TriggerPending | null;
  const checkpoint = stage === "resume" ? readPaidCheckpoint(room)?.checkpoint : null;
  let continuation: AttackDodgedTriggerContinuation;
  if (stage === "open") {
    if (room.phase !== "response" || pending?.kind !== "response" || pending.requirement.kind !== "dodge"
      || pending.delegation || pending.disabledProviderIds?.length || pending.continuation.kind !== "attack") return null;
    const attack = pending.continuation;
    if (attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.damageCards?.length !== 1
      || attack.damageCards[0]?.kind !== "Attack" || attack.physicalCardId !== attack.sequenceStartCardId
      || attack.damageCards[0].id !== attack.sequenceStartCardId || pending.actorId !== attack.targetId
      || pending.requirement.sourceId !== attack.sourceId || pending.requirement.targetId !== attack.targetId
      || (pending.requirement.count ?? 1) !== 1 || attack.resumePlayerId !== attack.sourceId
      || !pending.causal || !attack.causal || pending.causal.interactionId !== attack.causal.interactionId
      || pending.causal.frameId !== attack.causal.frameId || !attack.rootEventId || !attack.resumePhase || !attack.sequenceStartCardId) return null;
    continuation = { kind: "attack_dodged_event", sourceId: attack.sourceId, targetId: attack.targetId,
      resumePhase: attack.resumePhase, resumePlayerId: attack.sourceId, sequenceStartCardId: attack.sequenceStartCardId,
      rootEventId: attack.rootEventId, originalAttackCards: attack.damageCards, origin: "card", causal: attack.causal };
  } else if (stage === "choice") {
    if (room.phase !== "response" || pending?.kind !== "trigger" || pending.event !== "attack_dodged"
      || pending.continuation.kind !== "attack_dodged_event" || pending.resolvedEffectIds?.length
      || pending.actorId !== pending.continuation.sourceId) return null;
    continuation = pending.continuation;
  } else {
    if (!checkpoint || checkpoint.stage !== "attack_dodged" || !checkpoint.rootEventId || !checkpoint.paidEventId) return null;
    continuation = checkpoint.task.continuation;
    if (checkpoint.rootEventId !== continuation.rootEventId) return null;
  }
  const source = players.find(player => player.id === continuation.sourceId);
  const target = players.find(player => player.id === continuation.targetId);
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(candidate => candidate.frameId === envelope.activeFrameId);
  const log = records(room.log_json), discard = cards(room.discard_json);
  const sourceHand = source && cards(source.hand_json), targetHand = target && cards(target.hand_json);
  const sourceEquipment = source && equipment(source.equipment_json), targetEquipment = target && equipment(target.equipment_json);
  if (!source || !target || !sourceHand || !targetHand || !sourceEquipment || !targetEquipment || !log || !discard || !envelope || !frame
    || source.id === target.id || source.seat !== room.turn_seat || source.alive !== 1 || target.alive !== 1
    || target.hp === null || target.hp <= 1 || continuation.origin !== "card" || continuation.resumePlayerId !== source.id
    || !["play", "play-struck"].includes(continuation.resumePhase) || !continuation.rootEventId
    || !continuation.causal || continuation.causal.parentFrameId
    || continuation.causal.interactionId !== envelope.interactionId || continuation.causal.frameId !== frame.frameId
    || envelope.frames.length !== 1 || envelope.checkpoint.frameId !== frame.frameId
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== target.id
    || frame.stage !== (stage === "open" ? "ATTACK_RESPONSE" : "DAMAGE") || envelope.checkpoint.stage !== frame.stage
    || stage !== "resume" && !Object.values(sourceEquipment).some(card => card?.kind === "RockCleavingAxe")) return null;
  const roots = log.filter(entry => entry.prefix === "@card:" && entry.value.id === continuation.rootEventId);
  const root = roots[0]?.value, rootCard = object(root?.card);
  const physical = discard.filter(card => card.id === continuation.sequenceStartCardId);
  if (roots.length !== 1 || !root || root.action !== "play" || root.presentation === false || root.player !== source.name
    || root.target !== target.name || rootCard?.kind !== "Attack" || rootCard.id !== continuation.sequenceStartCardId
    || physical.length !== 1 || JSON.stringify(rootCard) !== JSON.stringify(physical[0])
    || continuation.originalAttackCards?.length !== 1 || JSON.stringify(continuation.originalAttackCards[0]) !== JSON.stringify(physical[0])) return null;
  if (stage !== "open") {
    const dodges = log.filter(entry => entry.prefix === "@card:" && object(entry.value.attackDodgeResponse)?.rootEventId === continuation.rootEventId);
    const dodge = dodges[0]?.value, proof = object(dodge?.attackDodgeResponse), dodgeCard = object(dodge?.card);
    if (dodges.length !== 1 || !dodge || !proof || !dodgeCard || dodge.action !== "play" || dodge.presentation === false
      || dodge.actorId !== target.id || dodge.player !== target.name || dodge.target !== source.name || dodgeCard.kind !== "Dodge"
      || proof.semantics !== "PROVEN" || proof.rootSourceId !== source.id || proof.targetId !== target.id
      || proof.responseActorId !== target.id || proof.rootResolutionId !== root.resolutionId
      || proof.interactionId !== envelope.interactionId || proof.rootFrameId !== frame.frameId
      || discard.filter(card => JSON.stringify(card) === JSON.stringify(dodgeCard)).length !== 1) return null;
  }
  if (stage === "resume" && checkpoint && log.filter(entry => entry.value.id === checkpoint.paidEventId).length !== 1) return null;
  return { source, target, continuation, envelope, rootCard: physical[0]!, sourceHand, targetHand,
    sourceEquipment, targetEquipment, checkpoint, log, discard };
}

export function selectCanonicalAxeCards(sourceHand: Card[], sourceEquipment: EquipmentZone, cardIds: unknown): Card[] | null {
  if (!Array.isArray(cardIds) || cardIds.length !== 2 || !cardIds.every(id => typeof id === "string")
    || new Set(cardIds).size !== 2) return null;
  const equipmentCards = Object.values(sourceEquipment).filter((card): card is Card => Boolean(card));
  const available = [...sourceHand, ...equipmentCards];
  if (new Set(available.map(card => card.id)).size !== available.length) return null;
  const resolved = resolveTriggeredEffect(AXE_PROVIDER, { event: "attack_dodged", sourceEquipment: equipmentCards, sourceHand }, { cardIds });
  if (resolved?.outcome.kind !== "force_damage" || resolved.outcome.consumeCardIds.length !== 2) return null;
  const selected = resolved.outcome.consumeCardIds.map(id => available.find(card => card.id === id));
  return selected.every((card): card is Card => Boolean(card)) ? selected : null;
}

export type AxeResumeObligation = {
  kind: "server_immediate"; operation: "axe_resume"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointId: string; checkpointRef: string;
};
export async function classifyCanonicalAxeResume(snapshot: CanonicalSnapshot): Promise<AxeResumeObligation | null> {
  const bound = readCanonicalAxe(snapshot, "resume");
  const { room, protocol } = snapshot;
  if (!bound?.checkpoint || protocol.kind !== "protected" || room.turn_seat === null) return null;
  const sha = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join("");
  const actionRevision = await sha(JSON.stringify([room.pending_json, room.deck_json, room.discard_json,
    room.log_json, room.causal_envelope_json, snapshot.players.map(p => [p.id, p.hand_json, p.equipment_json, p.hp])]));
  const checkpointRef = await sha(JSON.stringify(["axe_resume", room.id, bound.checkpoint.id, room.turn_epoch,
    room.turn_seat, protocol.control.scheduling_revision, protocol.control.projection_revision, actionRevision]));
  return { kind: "server_immediate", operation: "axe_resume", roomUuid: room.id, turnEpoch: room.turn_epoch,
    turnSeat: room.turn_seat, actorId: bound.source.id, actionRevision, phase: "resolving",
    observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
    checkpointId: bound.checkpoint.id, checkpointRef };
}
