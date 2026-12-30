import type { Card } from "../../../../../game/model";
import type { ResponsePending, TriggerPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalSnapshot } from "../contracts";

export const DEFLECTION_PROVIDER = "daqiao_deflection";
const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
function parse(value: string | null, fallback: unknown): unknown {
  try { return value === null ? fallback : JSON.parse(value); } catch { return undefined; }
}
function cards(value: string | null): Card[] | null {
  const parsed = parse(value, []);
  return Array.isArray(parsed) && parsed.every(c => object(c) && typeof c.id === "string"
    && typeof c.kind === "string" && typeof c.suit === "string" && typeof c.rank === "string") ? parsed as Card[] : null;
}
function sameCard(a: unknown, b: unknown): boolean {
  const x = object(a), y = object(b);
  return Boolean(x && y && x.id === y.id && x.kind === y.kind && x.suit === y.suit && x.rank === y.rank);
}
function records(log: unknown) {
  if (!Array.isArray(log) || !log.every(entry => typeof entry === "string")) return null;
  return log.flatMap(entry => {
    const prefix = ["@card:", "@cards:", "@event:"].find(p => entry.startsWith(p));
    if (!prefix) return [];
    const value = object(parse(entry.slice(prefix.length), null));
    return value ? [{ prefix, value }] : [];
  });
}
function common(snapshot: CanonicalSnapshot) {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing" || room.phase !== "response"
    || room.turn_seat === null || room.shared_response_commit_id || snapshot.work.length
    || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount) return null;
  const host = players.find(p => p.id === room.host_player_id);
  if (!host || players.some(p => p.seat < 0 || !["human", "test"].includes(p.controller_type)
    || p.is_test_player !== (p.controller_type === "test" ? 1 : 0)
    || p.controller_type === "test" && (room.test_room !== 1 || p.token_hash !== host.token_hash))) return null;
  const pending = parse(room.pending_json, null);
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(f => f.frameId === envelope.activeFrameId);
  const log = records(parse(room.log_json, []));
  const discard = cards(room.discard_json), deck = cards(room.deck_json);
  if (!pending || !envelope || !frame || !log || !discard || !deck || envelope.frames.length !== 1
    || frame.parentFrameId || frame.stage !== "ATTACK_RESPONSE" || envelope.checkpoint.frameId !== frame.frameId
    || envelope.checkpoint.stage !== frame.stage || frame.origin.originEffect !== "card"
    || frame.origin.originalTargetIds.length !== 1 || frame.current.currentTargetIds.length !== 1) return null;
  const zones: Card[][] = [deck, discard];
  for (const p of players) {
    const hand = cards(p.hand_json), judgement = cards(p.judgement_json), equipment = object(parse(p.equipment_json, {}));
    if (!hand || !judgement || !equipment || Object.values(equipment).some(c => c !== null && (!object(c) || typeof object(c)?.id !== "string"))) return null;
    zones.push(hand, judgement, Object.values(equipment).filter(Boolean) as Card[]);
  }
  const all = zones.flat();
  if (new Set(all.map(c => c.id)).size !== all.length) return null;
  return { pending, envelope, frame, log, discard, deck };
}

/** The original targeted decision, before any cost or redirect is committed. */
export function readCanonicalDeflectionChoice(snapshot: CanonicalSnapshot) {
  const base = common(snapshot);
  if (!base) return null;
  const { room, players } = snapshot;
  const pending = base.pending as TriggerPending;
  if (pending.kind !== "trigger" || pending.event !== "attack_targeted"
    || pending.continuation.kind !== "attack_targeted_event" || pending.continuation.group
    || pending.continuation.resolvedEffectIds?.length || pending.resolvedEffectIds?.length) return null;
  const attack = pending.continuation.declaration;
  if (!attack || attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.dodgeSuppressed || attack.ignoresArmor
    || attack.physicalCards?.length !== 1 || attack.physicalCards[0].kind !== "Attack"
    || attack.sequenceStartCardId !== attack.physicalCards[0].id || !attack.rootEventId || !attack.causal
    || attack.resumePlayerId !== attack.sourceId || !["play", "play-struck"].includes(attack.resumePhase)
    || pending.actorId !== attack.targetId || !pending.causal
    || pending.causal.interactionId !== attack.causal.interactionId || pending.causal.frameId !== attack.causal.frameId) return null;
  const source = players.find(p => p.id === attack.sourceId && p.alive === 1 && p.seat === room.turn_seat);
  const target = players.find(p => p.id === attack.targetId && p.alive === 1 && p.hero === "daqiao");
  const { frame, envelope, log, discard } = base;
  if (!source || !target || source.id === target.id || attack.causal.parentFrameId
    || attack.causal.interactionId !== envelope.interactionId || attack.causal.frameId !== frame.frameId
    || frame.origin.originSourceId !== source.id || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentTargetIds[0] !== target.id
    || frame.current.resolvingPlayerId !== target.id) return null;
  const roots = log.filter(e => e.prefix === "@card:" && e.value.id === attack.rootEventId);
  const root = roots[0]?.value;
  const card = attack.physicalCards[0];
  if (roots.length !== 1 || !root || root.action !== "play" || root.presentation === false
    || root.player !== source.name || root.target !== target.name || !root.resolutionId
    || !sameCard(root.card, card)
    || discard.filter(c => c.id === card.id && sameCard(c, card)).length !== 1) return null;
  return { ...base, pending, attack, source, target, root };
}

/** Verify the committed redirect against the original physical root, cost and active frame. */
export function readCanonicalDeflectedAttack(snapshot: CanonicalSnapshot) {
  const base = common(snapshot);
  if (!base) return null;
  const { room, players } = snapshot;
  const pending = base.pending as ResponsePending;
  if (pending.kind !== "response" || pending.delegation || pending.disabledProviderIds?.length
    || pending.requirement.kind !== "dodge" || pending.continuation.kind !== "attack") return null;
  const attack = pending.continuation;
  if (attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.damageCards?.length !== 1
    || attack.damageCards[0].kind !== "Attack" || attack.physicalCardId !== attack.sequenceStartCardId
    || attack.damageCards[0].id !== attack.sequenceStartCardId || !attack.rootEventId || !attack.causal
    || !pending.causal || pending.causal.interactionId !== attack.causal.interactionId
    || pending.causal.frameId !== attack.causal.frameId || attack.causal.parentFrameId
    || pending.actorId !== attack.targetId || pending.requirement.sourceId !== attack.sourceId
    || pending.requirement.targetId !== attack.targetId || (pending.requirement.count ?? 1) !== 1
    || attack.resumePlayerId !== attack.sourceId || !["play", "play-struck"].includes(attack.resumePhase ?? "")) return null;
  const source = players.find(p => p.id === attack.sourceId && p.alive === 1 && p.seat === room.turn_seat);
  const target = players.find(p => p.id === attack.targetId && p.alive === 1);
  const { frame, envelope, log, discard } = base;
  const original = players.find(p => p.id === frame.origin.originalTargetIds[0] && p.alive === 1 && p.hero === "daqiao");
  if (!source || !target || !original || new Set([source.id, target.id, original.id]).size !== 3
    || attack.causal.interactionId !== envelope.interactionId || attack.causal.frameId !== frame.frameId
    || frame.origin.originSourceId !== source.id || frame.current.currentSourceId !== source.id
    || frame.current.currentTargetIds[0] !== target.id || frame.current.resolvingPlayerId !== target.id) return null;
  const roots = log.filter(e => e.prefix === "@card:" && e.value.id === attack.rootEventId);
  const root = roots[0]?.value, card = attack.damageCards[0];
  if (roots.length !== 1 || !root || root.action !== "play" || root.presentation === false || !root.resolutionId
    || root.player !== source.name || root.target !== original.name || !sameCard(root.card, card)
    || discard.filter(c => c.id === card.id && sameCard(c, card)).length !== 1) return null;
  const redirects = log.filter(e => {
    const proof = object(e.value.publicDeflectionAction);
    return e.prefix === "@cards:" && proof?.effectId === DEFLECTION_PROVIDER && proof.rootEventId === attack.rootEventId;
  });
  const event = redirects[0]?.value, proof = object(event?.publicDeflectionAction);
  const cost = object(proof?.costCard);
  if (redirects.length !== 1 || !event || !proof || !cost || proof.semantics !== "PROVEN"
    || proof.eventId !== event.id || proof.actorId !== original.id || proof.originalTargetId !== original.id
    || proof.replacementTargetId !== target.id || proof.sourceId !== source.id || proof.rootCardId !== card.id
    || proof.rootResolutionId !== root.resolutionId || proof.interactionId !== envelope.interactionId
    || proof.rootFrameId !== frame.frameId || proof.costCardId !== cost.id || event.action !== "discard"
    || event.player !== original.name || !Array.isArray(event.cards) || event.cards.length !== 1
    || !sameCard(event.cards[0], cost)
    || discard.filter(c => c.id === cost.id && sameCard(c, cost)).length !== 1) return null;
  return { ...base, pending, attack, source, target, original, root, proof };
}
