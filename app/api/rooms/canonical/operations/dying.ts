import { readPaidCheckpoint } from "../paid-checkpoint";
import type { CanonicalSnapshot } from "../contracts";
import type { DyingPending, SharedResponseWindowPending } from "../../../../../game/pending";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { sharedResponsePriority } from "../../../../../game/shared-response-strategies";
import { SHARED_RESPONSE_WINDOW_MS } from "../../../../../game/shared-response-window";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";

function ordinary(snapshot: CanonicalSnapshot) {
  const { room, protocol } = snapshot;
  return protocol.kind === "protected" && protocol.control.lifecycle === "active"
    && protocol.control.scheduler_initialized === 1 && room.write_protocol === 1
    && room.status === "playing" && room.turn_seat !== null && !room.shared_response_commit_id
    && !snapshot.work.length && !snapshot.scheduler && !snapshot.scratchCount && !snapshot.submissions.length
    && judgementRosterIsHumanOrControlledTest(snapshot);
}

function directPending(snapshot: Pick<CanonicalSnapshot, "room" | "players">, pending: DyingPending, shared = false) {
  if (pending.kind !== "dying" || !shared && pending.sharedRescue || pending.resumePending || pending.resumeTrigger || pending.resumeEffect
    || pending.origin !== "card" || !pending.rootEventId || !pending.sourceId
    || !["play", "play-struck"].includes(pending.resumePhase ?? "")) return false;
  const { room, players } = snapshot;
  const target = players.find(p => p.id === pending.targetId);
  const source = players.find(p => p.id === pending.sourceId);
  const actor = players.find(p => p.id === pending.actorId);
  if (!target || !source || !actor || !pending.causal) return false;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames[0];
  if (!envelope || envelope.frames.length !== 1 || !frame || envelope.interactionId !== pending.causal.interactionId
    || envelope.activeFrameId !== pending.causal.frameId || envelope.checkpoint.frameId !== frame.frameId
    || envelope.checkpoint.stage !== "DYING" || frame.frameId !== pending.causal.frameId || frame.parentFrameId != null
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== "card"
    || frame.origin.originalTargetIds.length !== 1 || frame.origin.originalTargetIds[0] !== target.id
    || frame.current.currentSourceId !== source.id || frame.current.currentEffect !== "card"
    || frame.current.currentTargetIds.length !== 1 || frame.current.currentTargetIds[0] !== target.id
    || frame.current.resolvingPlayerId !== (shared ? null : pending.actorId)) return false;
  try {
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    const discard: unknown = JSON.parse(room.discard_json ?? "[]");
    if (!Array.isArray(log) || !Array.isArray(discard)) return false;
    const roots = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
      try {
        const event = JSON.parse(entry.slice(6));
        return event?.id === pending.rootEventId ? [event] : [];
      } catch { return []; }
    });
    const root = roots[0];
    if (roots.length !== 1 || root.action !== "play" || root.presentation === false || root.player !== source.name
      || root.target !== target.name || root.card?.kind !== "Attack" || typeof root.card?.id !== "string"
      || discard.filter(card => card?.id === root.card.id && card.kind === "Attack"
        && card.suit === root.card.suit && card.rank === root.card.rank).length !== 1) return false;
  } catch { return false; }
  return Boolean(target.alive === 1 && source.alive === 1 && source.seat === room.turn_seat
    && source.id === pending.resumePlayerId && actor?.alive === 1
    && pending.remainingIds.every(id => players.some(p => p.id === id && p.alive === 1))
    && new Set([pending.actorId, ...pending.remainingIds]).size === 1 + pending.remainingIds.length);
}

/** The same narrow predicate is used for writer snapshots and an authorized full read. */
export function readCanonicalDyingWindowEvidence(snapshot: Pick<CanonicalSnapshot, "room" | "players"> & {
  control: import("../contracts").CanonicalControlRow;
  hasWork: boolean; hasScheduler: boolean; hasScratch: boolean;
}): SharedResponseWindowPending | null {
  const { room, control, players } = snapshot;
  if (control.lifecycle !== "active" || control.scheduler_initialized !== 1 || control.room_uuid !== room.id
    || room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "dying"
    || room.turn_seat === null || room.shared_response_commit_id || snapshot.hasWork || snapshot.hasScheduler
    || snapshot.hasScratch || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  try {
    const window = JSON.parse(room.pending_json ?? "null") as SharedResponseWindowPending | null;
    if (!window || window.kind !== "shared_response_window" || window.version !== 1
      || window.continuation?.mode !== "DYING_PEACH" || window.settlement
      || !/^[0-9a-f-]{36}$/i.test(window.windowId) || !Number.isSafeInteger(window.openedAt)
      || window.openedAt < 0 || window.deadline !== window.openedAt + SHARED_RESPONSE_WINDOW_MS) return null;
    const dying = window.continuation.dying;
    const target = players.find(player => player.id === dying?.targetId);
    if (!dying || !directPending(snapshot, dying, true) || !target || target.hp === null || target.hp > 0
      || window.requesterId !== target.id || window.targetId !== target.id
      || !Number.isSafeInteger(window.round) || window.round !== (dying.sharedRescue?.round ?? 0) + 1
      || JSON.stringify(window.causal ?? null) !== JSON.stringify(dying.causal ?? null)) return null;
    const priority = sharedResponsePriority([...players], target.id, "DYING_PEACH", room.turn_seat);
    if (!priority.length || JSON.stringify(window.eligiblePlayerIds) !== JSON.stringify(priority)
      || JSON.stringify(window.priorityPlayerIds) !== JSON.stringify(priority)) return null;
    return window;
  } catch { return null; }
}

/** Validate the ordinary protected DYING_PEACH window without consulting private availability. */
export function readCanonicalDyingWindow(snapshot: CanonicalSnapshot): SharedResponseWindowPending | null {
  if (snapshot.protocol.kind !== "protected") return null;
  return readCanonicalDyingWindowEvidence({ room: snapshot.room, players: snapshot.players,
    control: snapshot.protocol.control, hasWork: snapshot.work.length !== 0,
    hasScheduler: snapshot.scheduler !== null, hasScratch: snapshot.scratchCount !== 0 });
}

export function readCanonicalDying(snapshot: CanonicalSnapshot): DyingPending | null {
  if (!ordinary(snapshot) || snapshot.room.phase !== "dying") return null;
  try {
    const pending = JSON.parse(snapshot.room.pending_json ?? "null") as DyingPending;
    const target = snapshot.players.find(p => p.id === pending?.targetId);
    return pending && directPending(snapshot, pending) && target?.hp !== null && target?.hp !== undefined && target.hp <= 0 ? pending : null;
  } catch { return null; }
}

export type DyingResumeObligation = {
  kind: "server_immediate"; operation: "dying_continue"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointId: string; paidEventId: string; checkpointRef: string;
};

export async function classifyCanonicalDying(snapshot: CanonicalSnapshot): Promise<DyingResumeObligation | null> {
  if (!ordinary(snapshot) || snapshot.protocol.kind !== "protected") return null;
  const { room, players, protocol } = snapshot;
  const checkpoint = readPaidCheckpoint(room)?.checkpoint;
  if (!checkpoint?.paidEventId || !checkpoint.rootEventId) return null;
  const pending = checkpoint.stage === "dying_resume" ? checkpoint.task.pending
    : checkpoint.stage === "recovery" && checkpoint.task.resume.kind === "dying" ? checkpoint.task.resume.pending : null;
  if (!pending || !directPending(snapshot, pending, true) || pending.rootEventId !== checkpoint.rootEventId) return null;
  const actorId = checkpoint.stage === "recovery" ? checkpoint.task.records[0]?.playerId : pending.targetId;
  const actor = players.find(p => p.id === actorId);
  if (!actor || actor.alive !== 1) return null;
  try {
    const log: unknown = JSON.parse(room.log_json ?? "[]");
    if (!Array.isArray(log)) return null;
    const events = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !/^@(event|card):/.test(entry)) return [];
      try { return [JSON.parse(entry.slice(entry.indexOf(":") + 1)) as { id?: string }]; } catch { return []; }
    });
    if (events.filter(e => e?.id === checkpoint.paidEventId).length !== 1
      || events.filter(e => e?.id === checkpoint.rootEventId).length !== 1) return null;
    const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
      b => b.toString(16).padStart(2, "0")).join("");
    const [pendingHash, skills, hands] = await Promise.all([sha(room.pending_json ?? ""), sha(room.skill_state_json ?? ""),
      sha(players.map(p => `${p.id}:${p.hand_json ?? "[]"}`).join("|"))]);
    const actionRevision = [room.status, room.phase ?? "", room.turn_epoch, actor.id, pendingHash, skills, hands].join("|");
    const checkpointRef = await sha(JSON.stringify(["dying_continue", room.id, checkpoint.id, checkpoint.paidEventId,
      room.turn_epoch, room.turn_seat, actor.id, actionRevision, protocol.control.scheduling_revision, protocol.control.projection_revision]));
    return { kind: "server_immediate", operation: "dying_continue", roomUuid: room.id, turnEpoch: room.turn_epoch,
      turnSeat: room.turn_seat!, actorId: actor.id, actionRevision, phase: "resolving",
      observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
      checkpointId: checkpoint.id, paidEventId: checkpoint.paidEventId, checkpointRef };
  } catch { return null; }
}
