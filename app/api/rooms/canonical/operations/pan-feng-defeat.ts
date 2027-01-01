import type { DyingPending } from "../../../../../game/pending";
import { parsePublicPanFengDefeat, type PublicPanFengDefeat } from "../../../../../game/pan-feng-defeat";
import type { CanonicalSnapshot } from "../contracts";
import { readPaidCheckpoint } from "../paid-checkpoint";
import { panFengLossPending } from "./dying";
import type { CanonicalDefeatPlan } from "./defeat";

function object(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
}

function events(raw: string | null) {
  try {
    const lines: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(lines)) return null;
    const entries: Record<string, unknown>[] = [];
    for (const line of lines) {
      if (typeof line !== "string" || !/^@(card|cards|event):/.test(line)) continue;
      const e = object(JSON.parse(line.slice(line.indexOf(":") + 1)));
      if (!e) return null;
      entries.push(e);
    }
    return entries;
  } catch { return null; }
}

/** Called only while rebuilding the W12 intent. The W09 marker is created by
 * the no-winner writer; the actual defeat plan, not a log or seat change, owns
 * the result. The existing Pan reader verifies the physical Attack and cost. */
export function canonicalPanFengDefeat(snapshot: CanonicalSnapshot, dying: DyingPending,
  plan: CanonicalDefeatPlan, defeatEventId: string): PublicPanFengDefeat | null {
  const { room, players, protocol } = snapshot;
  const checkpoint = readPaidCheckpoint(room)?.checkpoint;
  if (protocol.kind !== "protected" || !checkpoint || checkpoint.stage !== "dying_resume"
    || !checkpoint.task.panFengNoRescue || !checkpoint.paidEventId || !checkpoint.rootEventId
    || checkpoint.rootEventId !== dying.rootEventId || JSON.stringify(checkpoint.task.pending) !== JSON.stringify(dying)
    || dying.hpLossCause !== "pan_feng_axe_of_insanity" || dying.sourceId !== null || !dying.causal
    || dying.sharedRescue || dying.resumePending || dying.resumeTrigger || dying.resumeEffect
    || plan.sourceId !== null || plan.outcome || plan.reward || plan.penalty || plan.continuation.kind !== "advance_turn"
    || !panFengLossPending(snapshot, dying, true)) return null;
  const nextSeat = plan.continuation.nextSeat;
  const next = players.find(p => p.seat === nextSeat && p.alive === 1 && p.id !== dying.targetId);
  const all = events(room.log_json);
  if (!next || !all) return null;
  const unique = (id: string) => { const matches = all.filter(e => e.id === id); return matches.length === 1 ? matches[0] : null; };
  const root = unique(checkpoint.rootEventId), noRescue = unique(checkpoint.paidEventId);
  const costs = all.filter(e => {
    const f = object(e.publicFact);
    return f?.category === "SKILL_USED" && f.label === "Axe of Insanity"
      && f.rootEventId === dying.rootEventId && f.interactionId === dying.causal!.interactionId
      && f.frameId === dying.causal!.frameId && f.actorId === dying.targetId;
  });
  if (!root || typeof root.resolutionId !== "string" || !noRescue
    || noRescue.message !== "The Peach rescue window ended without a rescue."
    || costs.length !== 1 || typeof costs[0].id !== "string" || unique(costs[0].id) !== costs[0]) return null;
  return parsePublicPanFengDefeat({ semantics: "PROVEN", visibility: "PUBLIC",
    rootEventId: checkpoint.rootEventId, rootResolutionId: root.resolutionId,
    interactionId: dying.causal.interactionId, frameId: dying.causal.frameId, costEventId: costs[0].id,
    noRescueEventId: checkpoint.paidEventId, defeatEventId, defeatedPlayerId: dying.targetId, sourceId: null,
    nextPlayerId: next.id, nextSeat: next.seat, turnEpoch: room.turn_epoch, nextTurnEpoch: room.turn_epoch + 1,
    schedulingRevision: protocol.control.scheduling_revision + 1, projectionRevision: protocol.control.projection_revision + 1 });
}

/** A proof is only a candidate until the exact committed W12 is covered and
 * acknowledged. This check uses the same full room snapshot as the projection. */
export function readCanonicalPanFengDefeat(snapshot: Pick<CanonicalSnapshot, "room" | "players"> & {
  control: import("../contracts").CanonicalControlRow;
  hasWork: boolean; hasScheduler: boolean; hasScratch: boolean;
}): PublicPanFengDefeat | null {
  const { room, players, control } = snapshot;
  if (room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "draw" || room.pending_json !== null
    || room.causal_envelope_json !== null || room.shared_response_commit_id !== null || control.room_uuid !== room.id
    || control.lifecycle !== "active" || control.scheduler_initialized !== 1 || snapshot.hasWork || snapshot.hasScheduler
    || snapshot.hasScratch || control.reserved_high !== control.sealed_through || control.sealed_through !== control.acked_through)
    return null;
  const all = events(room.log_json);
  if (!all) return null;
  const candidates = all.filter(e => e.canonicalPanFengDefeat !== undefined);
  const current = candidates.flatMap(e => {
    const p = parsePublicPanFengDefeat(e.canonicalPanFengDefeat);
    return p && p.nextTurnEpoch === room.turn_epoch && p.nextSeat === room.turn_seat
      && p.schedulingRevision === control.scheduling_revision && p.projectionRevision === control.projection_revision ? [p] : [];
  });
  if (current.length !== 1) return null;
  const p = current[0]!;
  const unique = (id: string) => { const matches = all.filter(e => e.id === id); return matches.length === 1 ? matches[0] : null; };
  const root = unique(p.rootEventId), cost = unique(p.costEventId), noRescue = unique(p.noRescueEventId), defeat = unique(p.defeatEventId);
  const owner = players.find(x => x.id === p.defeatedPlayerId), next = players.find(x => x.id === p.nextPlayerId);
  const costFact = object(cost?.publicFact), outcome = object(costFact?.committedOutcome);
  const changes = outcome?.changes;
  if (!owner || owner.hero !== "pan-feng" || owner.alive !== 0 || owner.hp !== 0
    || !next || next.alive !== 1 || next.seat !== p.nextSeat || !root || root.action !== "play"
    || root.resolutionId !== p.rootResolutionId || root.player !== owner.name || object(root.card)?.kind !== "Attack"
    || !cost || costFact?.category !== "SKILL_USED" || costFact.rootEventId !== p.rootEventId
    || costFact.interactionId !== p.interactionId || costFact.frameId !== p.frameId || costFact.actorId !== owner.id
    || !Array.isArray(changes) || changes.length !== 1 || object(changes[0])?.kind !== "HP_LOST_TO_EFFECT"
    || object(changes[0])?.playerId !== owner.id || object(changes[0])?.amount !== 1
    || noRescue?.message !== "The Peach rescue window ended without a rescue."
    || defeat?.message !== `${owner.name} receives no Peach and is defeated.`) return null;
  return p;
}
