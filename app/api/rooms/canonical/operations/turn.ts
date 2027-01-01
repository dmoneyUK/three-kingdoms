import type { Card } from "../../../../../game/model";
import { isCanonicalControl, type CanonicalControlRow, type CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { isCanonicalTurnEndDying } from "./dying";
import { deriveCanonicalDefeatId } from "./defeat";
import type { DyingPending } from "../../../../../game/pending";

type Handoff = { eventId: string; actorId: string; cardCount: number; deadline: number; nextTurnSeat: number };
export type TurnHandoffObligation = {
  kind: "server_immediate"; operation: "turn_handoff"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointRef: string; eventId: string; stage: "checkpoint" | "waiting" | "advancing"; deadline: number;
};
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;

/** Evidence from one coherent room read. The flags must describe the same
 * batch as the room, roster and control, never an independently loaded state. */
export type CanonicalTurnHandoffReadEvidence = Pick<CanonicalSnapshot, "room" | "players"> & {
  control: CanonicalControlRow;
  hasWork: boolean;
  hasScheduler: boolean;
  hasScratch: boolean;
  hasSubmissions: boolean;
};

function turnHandoffReadEvidence(snapshot: CanonicalSnapshot): CanonicalTurnHandoffReadEvidence | null {
  if (snapshot.protocol.kind !== "protected") return null;
  return { room: snapshot.room, players: snapshot.players, control: snapshot.protocol.control,
    hasWork: snapshot.work.length !== 0, hasScheduler: snapshot.scheduler !== null,
    hasScratch: snapshot.scratchCount !== 0, hasSubmissions: snapshot.submissions.length !== 0 };
}

function validTurnHandoffReadEvidence(evidence: CanonicalTurnHandoffReadEvidence) {
  const { room, players, control } = evidence;
  return isCanonicalControl(control) && control.room_uuid === room.id && control.lifecycle === "active"
    && control.scheduler_initialized === 1 && room.write_protocol === 1 && room.status === "playing"
    && room.phase === "resolving" && room.turn_seat !== null && room.turn_epoch >= 1
    && room.shared_response_commit_id === null && evidence.hasWork === false && evidence.hasScheduler === false
    && evidence.hasScratch === false && evidence.hasSubmissions === false
    && judgementRosterIsHumanOrControlledTest({ room, players });
}

/** Private proof emitted only by the committed W12 defeat of the original
 * turn owner. The paid discard and Dauntless damage remain physical evidence.
 * Revalidate both against the current snapshot before any W13 transition. */
export type DeadDiscardTurnHandoff = {
  kind: "dead_discard_turn_handoff"; version: 1; state: "waiting" | "advancing";
  eventId: string; actorId: string; cardCount: number; nextTurnSeat: number; deadline: number;
  proof: { seed: string; turnEpoch: number; turnSeat: number; dying: DyingPending; causalEnvelopeJson: string };
};

export function readCanonicalDeadTurnHandoff(snapshot: CanonicalSnapshot):
  (Handoff & { stage: "waiting" | "advancing"; checkpointId: null }) | null {
  const evidence = turnHandoffReadEvidence(snapshot);
  return evidence ? readCanonicalDeadTurnHandoffEvidence(evidence) : null;
}

/** Read-side adapter for the same strict W12 to W13 proof used by the writer. */
export function readCanonicalDeadTurnHandoffEvidence(evidence: CanonicalTurnHandoffReadEvidence):
  (Handoff & { stage: "waiting" | "advancing"; checkpointId: null }) | null {
  const { room, players } = evidence;
  if (!validTurnHandoffReadEvidence(evidence) || room.causal_envelope_json !== null) return null;
  try {
    const raw = obj(JSON.parse(room.pending_json ?? "null"));
    const proof = obj(raw?.proof);
    if (!raw || raw.kind !== "dead_discard_turn_handoff" || raw.version !== 1
      || Object.keys(raw).some(key => !["kind", "version", "state", "eventId", "actorId", "cardCount", "nextTurnSeat", "deadline", "proof"].includes(key))
      || raw.state !== "waiting" && raw.state !== "advancing" || !proof
      || typeof proof.seed !== "string" || !deriveCanonicalDefeatId(proof.seed, 4)
      || proof.turnEpoch !== room.turn_epoch || proof.turnSeat !== room.turn_seat
      || typeof proof.causalEnvelopeJson !== "string") return null;
    const dying = proof.dying as DyingPending | undefined;
    const turn = dying?.resumeTrigger?.resumeTurnEnd;
    const owner = players.find(p => p.seat === room.turn_seat && p.id === raw.actorId);
    const source = players.find(p => p.id === dying?.sourceId && p.alive === 1);
    if (!dying || dying.kind !== "dying" || !turn?.discardHandoff || !owner || owner.alive !== 0 || owner.hp !== 0
      || !source || owner.role === "Rebel" || owner.role === "Loyalist" && source.role === "Lord"
      || dying.targetId !== owner.id || turn.endingPlayerId !== owner.id) return null;
    const deathId = deriveCanonicalDefeatId(proof.seed, 4);
    const roleId = deriveCanonicalDefeatId(proof.seed, 5);
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    if (!Array.isArray(log)) return null;
    const events = log.flatMap((line: unknown) => {
      if (typeof line !== "string" || !line.startsWith("@event:")) return [];
      try { const event = obj(JSON.parse(line.slice(7))); return event ? [event] : []; } catch { return []; }
    });
    const deaths = events.filter(e => e.id === deathId);
    if (deaths.length !== 1 || deaths[0]?.message !== `${owner.name} receives no Peach and is defeated.`
      || events.filter(e => e.id === roleId).length !== 1) return null;
    // Validate the original paid damage against the still-present physical
    // evidence. Only the virtual copy restores the owner to its pre-W12 state.
    const priorPlayers = players.map(p => p.id === owner.id ? { ...p, alive: 1, hp: 1 } : p);
    const priorRoom = { ...room, phase: "dying", pending_json: JSON.stringify(dying), causal_envelope_json: proof.causalEnvelopeJson };
    if (!isCanonicalTurnEndDying({ room: priorRoom, players: priorPlayers }, dying)) return null;
    const checkpointRoom = { ...room, pending_json: JSON.stringify({
      kind: "turn_end_checkpoint", version: 1, id: proof.seed, continuation: turn,
    }) };
    const original = readCanonicalTurnHandoffEvidence({ ...evidence, room: checkpointRoom, players: priorPlayers });
    if (!original || original.eventId !== raw.eventId || original.actorId !== raw.actorId
      || original.cardCount !== raw.cardCount || original.deadline !== raw.deadline || original.nextTurnSeat !== raw.nextTurnSeat) return null;
    return { ...original, stage: raw.state, checkpointId: null };
  } catch { return null; }
}

/** Read only the exact persisted discard checkpoint and its physical public evidence. */
export function readCanonicalTurnHandoff(snapshot: CanonicalSnapshot):
  (Handoff & { stage: TurnHandoffObligation["stage"]; checkpointId: string | null }) | null {
  const evidence = turnHandoffReadEvidence(snapshot);
  return evidence ? readCanonicalTurnHandoffEvidence(evidence) : null;
}

function readCanonicalTurnHandoffEvidence(snapshot: CanonicalTurnHandoffReadEvidence):
  (Handoff & { stage: TurnHandoffObligation["stage"]; checkpointId: string | null }) | null {
  const { room, players } = snapshot;
  if (!validTurnHandoffReadEvidence(snapshot) || room.turn_seat === null) return null;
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
  const handoff = readCanonicalTurnHandoff(snapshot) ?? readCanonicalDeadTurnHandoff(snapshot);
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
