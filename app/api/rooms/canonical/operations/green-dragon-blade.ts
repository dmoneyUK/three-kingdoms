import type { Card, EquipmentZone } from "../../../../../game/model";
import type { AttackDodgedTriggerContinuation, ResponsePending, TriggerPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalSnapshot } from "../contracts";

export const GREEN_DRAGON_PROVIDER = "green_dragon_blade_attack_dodged";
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

/** The exact physical Attack, its physical Dodge, and the current optional Green Dragon decision. */
export function readCanonicalGreenDragon(snapshot: CanonicalSnapshot, stage: "open" | "choice" | "hit") {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing" || room.turn_seat === null
    || snapshot.work.length || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount) return null;
  const host = players.find(player => player.id === room.host_player_id);
  if (!host || players.some(player => player.seat < 0 || !["human", "test"].includes(player.controller_type)
    || player.is_test_player !== (player.controller_type === "test" ? 1 : 0)
    || player.controller_type === "test" && (room.test_room !== 1 || player.token_hash !== host.token_hash))) return null;
  const pending = parse(room.pending_json) as ResponsePending | TriggerPending | null;

  let continuation: AttackDodgedTriggerContinuation;
  if (stage === "open" || stage === "hit") {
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
  } else return null;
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
    || frame.stage !== (stage !== "choice" ? "ATTACK_RESPONSE" : "DAMAGE") || envelope.checkpoint.stage !== frame.stage
    || !Object.values(sourceEquipment).some(card => card?.kind === "GreenDragonBlade")) return null;
  const roots = log.filter(entry => entry.prefix === "@card:" && entry.value.id === continuation.rootEventId);
  const root = roots[0]?.value, rootCard = object(root?.card);
  const physical = discard.filter(card => card.id === continuation.sequenceStartCardId);
  if (roots.length !== 1 || !root || root.action !== "play" || root.presentation === false || root.player !== source.name
    || root.target !== target.name || rootCard?.kind !== "Attack" || rootCard.id !== continuation.sequenceStartCardId
    || physical.length !== 1 || JSON.stringify(rootCard) !== JSON.stringify(physical[0])
    || continuation.originalAttackCards?.length !== 1 || JSON.stringify(continuation.originalAttackCards[0]) !== JSON.stringify(physical[0])) return null;
  if (stage === "choice") {
    const dodges = log.filter(entry => entry.prefix === "@card:" && object(entry.value.attackDodgeResponse)?.rootEventId === continuation.rootEventId);
    const dodge = dodges[0]?.value, proof = object(dodge?.attackDodgeResponse), dodgeCard = object(dodge?.card);
    if (dodges.length !== 1 || !dodge || !proof || !dodgeCard || dodge.action !== "play" || dodge.presentation === false
      || dodge.actorId !== target.id || dodge.player !== target.name || dodge.target !== source.name || dodgeCard.kind !== "Dodge"
      || proof.semantics !== "PROVEN" || proof.rootSourceId !== source.id || proof.targetId !== target.id
      || proof.responseActorId !== target.id || proof.rootResolutionId !== root.resolutionId
      || proof.interactionId !== envelope.interactionId || proof.rootFrameId !== frame.frameId
      || discard.filter(card => JSON.stringify(card) === JSON.stringify(dodgeCard)).length !== 1) return null;
  }
  // A hit is permitted only for the exact physical follow-up authored by this blade.
  if (stage === "hit") {
    const effects = Array.isArray(root.publicCardEffects) ? root.publicCardEffects.map(object).filter(Boolean) as Record<string, unknown>[] : [];
    const matches = effects.filter(effect => effect.effectId === GREEN_DRAGON_PROVIDER && effect.semantics === "PROVEN"
      && effect.eventId === root.id && effect.activationOwnerId === source.id && effect.targetId === target.id
      && effect.outcome === "FOLLOW_UP_ATTACK_PLAYED" && typeof effect.rootEventId === "string"
      && typeof effect.rootResolutionId === "string");
    if (matches.length !== 1) return null;
    const previous = log.filter(entry => entry.prefix === "@card:" && entry.value.id === matches[0].rootEventId);
    const dodges = log.filter(entry => entry.prefix === "@card:"
      && object(entry.value.attackDodgeResponse)?.rootEventId === matches[0].rootEventId);
    if (previous.length !== 1 || previous[0].value.resolutionId !== matches[0].rootResolutionId
      || previous[0].value.player !== source.name || previous[0].value.target !== target.name
      || dodges.length !== 1 || object(dodges[0].value.card)?.kind !== "Dodge"
      || object(dodges[0].value.attackDodgeResponse)?.responseActorId !== target.id) return null;
  }
  return { source, target, continuation, envelope, rootCard: physical[0]!, sourceHand, targetHand,
    sourceEquipment, targetEquipment, log, discard };
}
