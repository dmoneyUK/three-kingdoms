import type { Card } from "../../../../../game/model";
import type { CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

type Handoff = { eventId: string; actorId: string; cardCount: number; deadline: number; nextTurnSeat: number };
export type TurnHandoffObligation = {
  kind: "server_immediate"; operation: "turn_handoff"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointRef: string; eventId: string; stage: "checkpoint" | "waiting" | "advancing"; deadline: number;
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;

/** Read only the exact persisted discard checkpoint and its physical public evidence. */
export function readCanonicalTurnHandoff(snapshot: CanonicalSnapshot):
  (Handoff & { stage: TurnHandoffObligation["stage"]; checkpointId: string | null }) | null {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "resolving" || room.turn_seat === null
    || room.turn_epoch < 1 || room.shared_response_commit_id || snapshot.work.length || snapshot.scheduler
    || snapshot.scratchCount || snapshot.submissions.length || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const actor = players.find(p => p.seat === room.turn_seat && p.alive === 1 && (p.hp ?? 0) > 0);
  const alive = players.filter(p => p.alive === 1).sort((a, b) => a.seat - b.seat);
  const next = alive.find(p => p.seat > room.turn_seat!) ?? alive[0];
  if (!actor || !next || next.id === actor.id) return null;
  try {
    const pending = obj(JSON.parse(room.pending_json ?? "null"));
    if (!pending || pending.version !== 1) return null;
    let stage: TurnHandoffObligation["stage"], checkpointId: string | null = null;
    let data: Record<string, unknown> | null;
    if (pending.kind === "turn_end_checkpoint") {
      const continuation = obj(pending.continuation);
      if (typeof pending.id !== "string" || !uuid.test(pending.id) || pending.lostHand !== undefined
        || !continuation || continuation.kind !== "turn_end_event" || continuation.stage !== "activation"
        || continuation.endingPlayerId !== actor.id || continuation.endingSeat !== actor.seat
        || !Array.isArray(continuation.resolvedEffectIds)
        || continuation.resolvedEffectIds.some(id => id !== "yue_jin_dauntless" && id !== "diao_chan_beauty_outshining_moon")
        || new Set(continuation.resolvedEffectIds).size !== continuation.resolvedEffectIds.length
        || continuation.sourceId !== undefined || continuation.targetId !== undefined) return null;
      stage = "checkpoint"; checkpointId = pending.id; data = obj(continuation.discardHandoff);
    } else if (pending.kind === "discard_turn_handoff" && (pending.state === "waiting" || pending.state === "advancing")) {
      stage = pending.state; data = pending;
      if (data.nextTurnSeat !== next.seat) return null;
    } else return null;
    if (!data || typeof data.eventId !== "string" || !uuid.test(data.eventId) || data.actorId !== actor.id
      || !Number.isSafeInteger(data.cardCount) || (data.cardCount as number) < 1
      || !Number.isSafeInteger(data.deadline) || (data.deadline as number) < 1) return null;
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    const discard: Card[] = JSON.parse(room.discard_json ?? "[]");
    if (!Array.isArray(log) || !Array.isArray(discard)) return null;
    const matches = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !entry.startsWith("@cards:")) return [];
      try { const event = obj(JSON.parse(entry.slice(7))); return event?.id === data!.eventId ? [event] : []; }
      catch { return []; }
    });
    const event = matches[0];
    const context = obj(event?.publicDiscardContext);
    const cards = event?.cards;
    const transitions = event?.publicZoneTransitions;
    if (matches.length !== 1 || !event || event.action !== "discard" || event.presentation === false
      || event.actorId !== actor.id || event.player !== actor.name || !context || context.semantics !== "PROVEN"
      || context.eventId !== data.eventId || context.mode !== "self" || context.activationOwnerId !== actor.id
      || obj(context.source)?.kind !== "phase" || obj(context.source)?.label !== "Discard phase"
      || !Array.isArray(cards) || cards.length !== data.cardCount || !Array.isArray(transitions)
      || transitions.length !== cards.length || new Set(cards.map(c => obj(c)?.id)).size !== cards.length) return null;
    for (let i = 0; i < cards.length; i++) {
      const card = obj(cards[i]), tr = obj(transitions[i]), from = obj(tr?.from), to = obj(tr?.to);
      if (!card || typeof card.id !== "string" || !tr || tr.semantics !== "PROVEN" || tr.visibility !== "PUBLIC"
        || tr.eventId !== data.eventId || tr.sourceEventId !== data.eventId || tr.rootEventId !== data.eventId
        || tr.physicalCardId !== card.id || from?.zone !== "HAND" || from.ownerId !== actor.id
        || to?.zone !== "DISCARD" || to.ownerId !== null
        || discard.filter(c => c.id === card.id && c.kind === card.kind && c.suit === card.suit && c.rank === card.rank).length !== 1) return null;
    }
    return { stage, checkpointId, eventId: data.eventId, actorId: actor.id, cardCount: data.cardCount as number,
      deadline: data.deadline as number, nextTurnSeat: next.seat };
  } catch { return null; }
}

export async function classifyCanonicalTurnHandoff(snapshot: CanonicalSnapshot): Promise<TurnHandoffObligation | null> {
  const handoff = readCanonicalTurnHandoff(snapshot);
  if (!handoff || snapshot.protocol.kind !== "protected") return null;
  const { room, protocol } = snapshot;
  const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
    b => b.toString(16).padStart(2, "0")).join("");
  const pendingHash = await sha(room.pending_json ?? "");
  const actionRevision = [room.status, room.phase, room.turn_epoch, handoff.actorId, pendingHash].join("|");
  const checkpointRef = await sha(JSON.stringify(["turn_handoff", room.id, room.turn_seat, room.turn_epoch,
    handoff, actionRevision, protocol.control.scheduling_revision, protocol.control.projection_revision]));
  return { kind: "server_immediate", operation: "turn_handoff", roomUuid: room.id, turnEpoch: room.turn_epoch,
    turnSeat: room.turn_seat!, actorId: handoff.actorId, actionRevision, phase: "resolving",
    observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
    checkpointRef, eventId: handoff.eventId, stage: handoff.stage, deadline: handoff.deadline };
}
