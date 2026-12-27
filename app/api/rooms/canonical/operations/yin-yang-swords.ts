import type { Card } from "../../../../../game/model";
import type { TriggerPending } from "../../../../../game/pending";
import { heroGender } from "../../../../../game/heroes";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalSnapshot } from "../contracts";

export const YIN_YANG_PROVIDER = "yin_yang_swords_attack_targeted";
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return null; }
}
function cards(value: string | null): Card[] | null {
  const result = parse(value ?? "[]");
  return Array.isArray(result) && result.every(c => object(c) && typeof c.id === "string"
    && typeof c.kind === "string" && typeof c.suit === "string" && typeof c.rank === "string") ? result as Card[] : null;
}

/** Bind the target's choice to the single physical Attack and its current causal frame. */
export function readCanonicalYinYang(snapshot: CanonicalSnapshot) {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing" || room.phase !== "response"
    || room.turn_seat === null || snapshot.work.length || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount) return null;
  const host = players.find(p => p.id === room.host_player_id);
  if (!host || players.some(p => p.seat < 0 || !["human","test"].includes(p.controller_type)
    || p.is_test_player !== (p.controller_type === "test" ? 1 : 0)
    || p.controller_type === "test" && (room.test_room !== 1 || p.token_hash !== host.token_hash))) return null;
  const pending = parse(room.pending_json) as TriggerPending | null;
  if (pending?.kind !== "trigger" || pending.event !== "attack_targeted" || pending.continuation?.kind !== "attack_targeted_event"
    || pending.continuation.group || pending.continuation.resolvedEffectIds?.length || pending.resolvedEffectIds?.length) return null;
  const attack = pending.continuation.declaration;
  if (!attack || attack.origin !== "card" || attack.requiredDodgeCount !== 1 || attack.dodgeSuppressed || attack.ignoresArmor
    || attack.physicalCards?.length !== 1 || attack.physicalCards[0].kind !== "Attack"
    || attack.sequenceStartCardId !== attack.physicalCards[0].id || !attack.rootEventId || !attack.causal
    || attack.resumePlayerId !== attack.sourceId || !["play","play-struck"].includes(attack.resumePhase)
    || pending.actorId !== attack.targetId || !pending.causal || pending.causal.interactionId !== attack.causal.interactionId
    || pending.causal.frameId !== attack.causal.frameId) return null;
  const source = players.find(p => p.id === attack.sourceId), target = players.find(p => p.id === attack.targetId);
  const sourceGender = heroGender(source?.hero), targetGender = heroGender(target?.hero);
  const sourceHand = source && cards(source.hand_json), targetHand = target && cards(target.hand_json);
  const discard = cards(room.discard_json), deck = cards(room.deck_json);
  const equipment = object(parse(source?.equipment_json ?? null));
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(f => f.frameId === envelope.activeFrameId);
  const log = parse(room.log_json ?? "[]");
  if (!source || !target || !sourceHand || !targetHand || !discard || !deck || !equipment || !envelope || !frame
    || source.id === target.id || source.alive !== 1 || target.alive !== 1 || source.seat !== room.turn_seat
    || !sourceGender || !targetGender || sourceGender === targetGender
    || !Object.values(equipment).some(c => object(c)?.kind === "YinYangSwords")
    || attack.causal.parentFrameId || attack.causal.interactionId !== envelope.interactionId
    || attack.causal.frameId !== frame.frameId || envelope.frames.length !== 1 || envelope.checkpoint.frameId !== frame.frameId
    || frame.stage !== "ATTACK_RESPONSE" || envelope.checkpoint.stage !== frame.stage
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentTargetIds.length !== 1
    || frame.current.currentTargetIds[0] !== target.id || frame.current.resolvingPlayerId !== target.id || !Array.isArray(log)) return null;
  const roots = log.flatMap(entry => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    const value = object(parse(entry.slice(6)));
    return value?.id === attack.rootEventId ? [value] : [];
  });
  const root = roots[0];
  if (roots.length !== 1 || !root || root.action !== "play" || root.presentation === false || root.player !== source.name
    || root.target !== target.name || !root.resolutionId || JSON.stringify(root.card) !== JSON.stringify(attack.physicalCards[0])
    || discard.filter(c => JSON.stringify(c) === JSON.stringify(attack.physicalCards[0])).length !== 1) return null;
  const all = [...sourceHand, ...targetHand, ...deck, ...discard];
  if (new Set(all.map(c => c.id)).size !== all.length) return null;
  return { source, target, sourceHand, targetHand, deck, discard, pending, attack, envelope };
}
