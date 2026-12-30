import type { CausalContext } from "../../../../../game/causal-context";
import type { DyingPending, DyingResumeEffect } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalSnapshot } from "../contracts";
import { readPaidCheckpoint } from "../paid-checkpoint";
import { judgementLogRecords } from "./judgement-checkpoint";

type SelfSacrificeSnapshot = Pick<CanonicalSnapshot, "room" | "players">;
function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** A draw is authorized only by the committed, unique HP-cost root of this player.
 * The original cost remains the authority after a Peach; a rescue is never a new skill use. */
function selfSacrificeCost(snapshot: SelfSacrificeSnapshot, actorId: string, rootEventId: string | undefined,
  causal: CausalContext | undefined, effect: DyingResumeEffect | undefined, dying: boolean) {
  const { room, players } = snapshot;
  const actor = players.find(p => p.id === actorId && p.alive === 1 && p.hero === "huang-gai" && p.seat === room.turn_seat);
  const proof = effect?.publicOutcome;
  if (!actor || !rootEventId || !causal || !effect || effect.kind !== "draw_cards" || effect.playerId !== actor.id
    || effect.amount !== 2 || effect.label !== "uses Self Sacrifice" || !proof || proof.rootEventId !== rootEventId
    || proof.skillLabel !== "Self Sacrifice" || proof.hpCostLost !== 1
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(proof.eventId)
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(rootEventId)
    || proof.eventId === rootEventId) return null;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames[0];
  if (!envelope || !frame || envelope.frames.length !== 1 || frame.parentFrameId !== null
    || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || envelope.checkpoint.frameId !== frame.frameId || frame.frameId !== causal.frameId
    || envelope.checkpoint.stage !== (dying ? "DYING" : "SETTLEMENT")
    || frame.origin.originSourceId !== actor.id || frame.origin.originEffect !== "Self Sacrifice"
    || JSON.stringify(frame.origin.originalTargetIds) !== JSON.stringify([actor.id])
    || frame.current.currentSourceId !== (dying ? null : actor.id) || frame.current.currentEffect !== "Self Sacrifice"
    || JSON.stringify(frame.current.currentTargetIds) !== JSON.stringify([actor.id])
    || frame.current.resolvingPlayerId !== (dying ? null : actor.id)) return null;
  const events = judgementLogRecords(room.log_json);
  const root = events?.find(event => event.id === rootEventId);
  if (!root || events?.some(event => event.id === proof.eventId)) return null;
  const fact = object(root.publicFact), identity = object(fact?.committedIdentity), outcome = object(fact?.committedOutcome);
  const source = object(outcome?.source), changes = outcome?.changes;
  if (root.actorId !== actor.id || fact?.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "SKILL_USED"
    || fact.rootEventId !== rootEventId || fact.actorId !== actor.id || fact.label !== "Self Sacrifice"
    || fact.interactionId !== causal.interactionId || fact.frameId !== causal.frameId
    || identity?.rootFrameId !== frame.frameId || identity.interactionId !== causal.interactionId
    || JSON.stringify(fact.affectedPlayerIds) !== JSON.stringify([actor.id]) || source?.kind !== "skill"
    || source.label !== "Self Sacrifice" || !Array.isArray(changes) || changes.length !== 1
    || object(changes[0])?.kind !== "HP_COST_LOST" || object(changes[0])?.playerId !== actor.id
    || object(changes[0])?.amount !== 1) return null;
  return actor;
}

export function isCanonicalSelfSacrificeDying(snapshot: SelfSacrificeSnapshot, pending: DyingPending) {
  if (pending.kind !== "dying" || pending.sourceId !== null || pending.actorId !== pending.targetId
    || pending.resumePlayerId !== pending.targetId || !Array.isArray(pending.remainingIds) || pending.remainingIds.length !== 0
    || !["play", "play-struck"].includes(pending.resumePhase ?? "") || pending.origin || pending.borrowedSwordOrigin
    || pending.resumePending || pending.resumeTrigger || !pending.resumeEffect) return false;
  return Boolean(selfSacrificeCost(snapshot, pending.targetId, pending.rootEventId, pending.causal, pending.resumeEffect, true));
}

export function readCanonicalSelfSacrificeDraw(snapshot: SelfSacrificeSnapshot) {
  const checkpoint = readPaidCheckpoint(snapshot.room)?.checkpoint;
  if (!checkpoint || checkpoint.stage !== "dying_draw" || !checkpoint.rootEventId || !checkpoint.paidEventId
    || checkpoint.paidEventId !== checkpoint.rootEventId || !checkpoint.task.causal
    || !["play", "play-struck"].includes(checkpoint.task.resumePhase ?? "")) return null;
  const { effect, causal, resumePhase } = checkpoint.task;
  const actor = selfSacrificeCost(snapshot, effect.playerId, checkpoint.rootEventId, causal, effect, false);
  if (!actor || actor.hp === null || !Number.isSafeInteger(actor.hp) || actor.hp <= 0) return null;
  return { checkpoint, actor, effect, causal, resumePhase: resumePhase! };
}
