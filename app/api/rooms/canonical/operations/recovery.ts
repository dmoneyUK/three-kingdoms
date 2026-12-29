import { getTriggeredEffects } from "../../../../../game/capabilities/triggers";
import type { Card } from "../../../../../game/model";
import type { RecoveryRecord, RecoveryResume, TriggerPending } from "../../../../../game/pending";
import { paidCheckpointHeldCardIds, readPaidCheckpoint, type PaidCheckpoint } from "../paid-checkpoint";
import type { CanonicalPlayerRow, CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

export type RecoveryCheckpoint = Extract<PaidCheckpoint, { stage: "recovery" }>;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function parse(value: string | null): unknown {
  try { return JSON.parse(value ?? "null"); } catch { return null; }
}

function equipment(player: CanonicalPlayerRow): Card[] | null {
  const zone = parse(player.equipment_json);
  const value = zone === null ? {} : record(zone);
  if (!value) return null;
  return Object.values(value).filter((card): card is Card => card !== null && typeof card === "object"
    && typeof (card as Card).id === "string");
}

function hand(player: CanonicalPlayerRow): Card[] | null {
  const value = parse(player.hand_json ?? "[]");
  return Array.isArray(value) && value.every((card) => typeof record(card)?.id === "string") ? value as Card[] : null;
}

/** The HP result is already public and committed. Traversal never applies HP again. */
function publishedRecovery(log: unknown[], recovery: RecoveryRecord): boolean {
  if (!recovery.publicOutcomeEventId || !recovery.causal || !Number.isSafeInteger(recovery.amountRecovered)
    || recovery.amountRecovered <= 0) return false;
  const events = log.flatMap((line) => {
    if (typeof line !== "string" || !/^@(event|card|cards):/.test(line)) return [];
    try {
      const event = record(JSON.parse(line.slice(line.indexOf(":") + 1)));
      return event?.id === recovery.publicOutcomeEventId ? [event] : [];
    } catch { return []; }
  });
  if (events.length !== 1) return false;
  const event = events[0]!;
  const fact = record(event.publicFact);
  const identity = record(fact?.committedIdentity);
  const outcome = record(fact?.committedOutcome);
  const changes = outcome?.changes;
  return event.presentation !== false && typeof event.privateToPlayerId !== "string"
    && fact?.semantics === "PROVEN" && fact.visibility === "PUBLIC"
    && fact.interactionId === recovery.causal.interactionId && fact.frameId === recovery.causal.frameId
    && identity?.interactionId === recovery.causal.interactionId
    && Array.isArray(changes) && changes.filter((change) => {
      const item = record(change);
      return item?.kind === "HP_RECOVERED" && item.playerId === recovery.playerId
        && item.amount === recovery.amountRecovered;
    }).length === 1;
}

/** Decode only a persisted protected checkpoint, with its actual published HP facts. */
export function readCanonicalRecovery(snapshot: CanonicalSnapshot): RecoveryCheckpoint | null {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.status !== "playing"
    || room.shared_response_commit_id || snapshot.work.length || snapshot.scheduler || snapshot.scratchCount
    || snapshot.submissions.length || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const checkpoint = readPaidCheckpoint(room)?.checkpoint;
  if (checkpoint?.stage !== "recovery" || !checkpoint.rootEventId || !checkpoint.paidEventId) return null;
  const log = parse(room.log_json);
  if (!Array.isArray(log)) return null;
  const eventIds = log.flatMap((line) => {
    if (typeof line !== "string" || !/^@(event|card|cards):/.test(line)) return [];
    try { const event = record(JSON.parse(line.slice(line.indexOf(":") + 1))); return event ? [event.id] : []; }
    catch { return []; }
  });
  if (eventIds.filter((id) => id === checkpoint.rootEventId).length !== 1
    || eventIds.filter((id) => id === checkpoint.paidEventId).length !== 1) return null;
  if (checkpoint.task.records.some((item) =>
    !players.some((player) => player.id === item.playerId) || !publishedRecovery(log, item))) return null;
  if (new Set(checkpoint.task.records.map((item) => item.playerId)).size !== checkpoint.task.records.length
    || new Set(checkpoint.task.resolvedEffectIds).size !== checkpoint.task.resolvedEffectIds.length) return null;
  const held = paidCheckpointHeldCardIds(checkpoint);
  if (!held) return null;
  const owned = new Set(held);
  const collect = (cards: Card[] | null) => cards !== null && cards.every((card) => {
    if (owned.has(card.id)) return false;
    owned.add(card.id);
    return true;
  });
  const deck = parse(room.deck_json), discard = parse(room.discard_json);
  if (!collect(Array.isArray(deck) ? deck as Card[] : null) || !collect(Array.isArray(discard) ? discard as Card[] : null)
    || players.some((player) => !collect(hand(player)) || !collect(equipment(player))
      || !collect(Array.isArray(parse(player.judgement_json ?? "[]")) ? parse(player.judgement_json ?? "[]") as Card[] : null))) return null;
  return checkpoint;
}

export type RecoveryTraversal =
  | { kind: "choice"; player: CanonicalPlayerRow; recovery: RecoveryRecord; remaining: RecoveryRecord[];
      resolvedEffectIds: string[]; resume: RecoveryResume; labels: string[] }
  | { kind: "resume"; resume: RecoveryResume };

/** Match the existing recovery order, retaining exclusions for the current record only. */
export function planCanonicalRecoveryTraversal(snapshot: CanonicalSnapshot,
  checkpoint: RecoveryCheckpoint): RecoveryTraversal | null {
  const current = readCanonicalRecovery(snapshot);
  if (!current || current.id !== checkpoint.id) return null;
  let excluded = [...checkpoint.task.resolvedEffectIds];
  const records = checkpoint.task.records;
  for (let index = 0; index < records.length; index++) {
    const recovery = records[index]!;
    const player = snapshot.players.find((candidate) => candidate.id === recovery.playerId);
    if (!player || player.alive !== 1) { excluded = []; continue; }
    const currentHand = hand(player), currentEquipment = equipment(player);
    if (!currentHand || !currentEquipment) return null;
    const options = getTriggeredEffects({ event: "hp_recovered", sourceId: recovery.sourceId,
      sourceEquipment: currentEquipment, sourceHand: currentHand,
      targetIds: snapshot.players.filter((candidate) => candidate.alive === 1 && candidate.id !== player.id).map((candidate) => candidate.id),
      playerId: player.id, hero: player.hero, amountRecovered: recovery.amountRecovered,
      recoveryReason: recovery.reason }, excluded);
    if (!options.length) { excluded = []; continue; }
    return { kind: "choice", player, recovery, remaining: records.slice(index + 1), resolvedEffectIds: excluded,
      resume: checkpoint.task.resume, labels: options.map((option) => option.label) };
  }
  return { kind: "resume", resume: checkpoint.task.resume };
}

/** Select a real living owner for the server-owned continuation fence. */
export function canonicalRecoveryAuthority(snapshot: CanonicalSnapshot, checkpoint: RecoveryCheckpoint): CanonicalPlayerRow | null {
  const { records, resume } = checkpoint.task;
  const requested = records[0]?.playerId ?? (resume.kind === "phase" ? resume.playerId
    : resume.kind === "turn_start" ? resume.continuation.playerId
      : resume.kind === "dying" ? resume.pending.targetId : resume.continuation.targetId);
  return snapshot.players.find((player) => player.id === requested && player.alive === 1)
    ?? snapshot.players.find((player) => player.seat === snapshot.room.turn_seat && player.alive === 1)
    ?? null;
}

/** The existing visible trigger owns its semantic continuation. Private
 * checkpoints never enter a public trigger or a new client-facing shape. */
export function suspendCanonicalRecovery(trigger: TriggerPending, checkpoint: RecoveryCheckpoint): string | null {
  const c = trigger.continuation;
  if (trigger.event !== "hp_recovered" || c.kind !== "hp_recovered_event" || !checkpoint.task.records.length
    || trigger.actorId !== checkpoint.task.records[0]!.playerId
    || JSON.stringify(c.recovery) !== JSON.stringify(checkpoint.task.records[0])
    || JSON.stringify(c.remaining) !== JSON.stringify(checkpoint.task.records.slice(1))
    || JSON.stringify(c.resume) !== JSON.stringify(checkpoint.task.resume)
    || JSON.stringify(trigger.resolvedEffectIds ?? []) !== JSON.stringify(checkpoint.task.resolvedEffectIds)) return null;
  return JSON.stringify(trigger);
}

/** Rebind the existing trigger to its published recovery fact, never to
 * client-supplied checkpoint data. The synthetic object is validation-only. */
export function readCanonicalRecoveryChoice(snapshot: CanonicalSnapshot):
  { checkpoint: RecoveryCheckpoint; trigger: TriggerPending } | null {
  const { room: current } = snapshot;
  if (current.phase !== "response" || current.turn_seat === null) return null;
  const raw = record(parse(current.pending_json));
  const continuation = record(raw?.continuation);
  const recovery = record(continuation?.recovery);
  if (raw?.kind !== "trigger" || raw.event !== "hp_recovered" || continuation?.kind !== "hp_recovered_event"
    || typeof raw.actorId !== "string" || typeof raw.readyAfterEventId !== "string"
    || typeof recovery?.publicOutcomeEventId !== "string" || !Array.isArray(continuation.remaining)
    || Object.hasOwn(continuation, "canonicalResume")) return null;
  const log = parse(current.log_json);
  if (!Array.isArray(log)) return null;
  const events = log.flatMap(line => {
    if (typeof line !== "string" || !/^@(event|card|cards):/.test(line)) return [];
    try { const event = record(JSON.parse(line.slice(line.indexOf(":") + 1))); return event ? [event] : []; }
    catch { return []; }
  });
  const paid = events.filter(event => event.id === recovery.publicOutcomeEventId);
  const notice = events.filter(event => event.id === raw.readyAfterEventId);
  const fact = record(paid[0]?.publicFact);
  if (paid.length !== 1 || notice.length !== 1 || typeof fact?.rootEventId !== "string") return null;
  const validation = { kind: "canonical_paid_checkpoint", version: 1, id: raw.readyAfterEventId,
    roomUuid: current.id, turnEpoch: current.turn_epoch, turnSeat: current.turn_seat,
    rootEventId: fact.rootEventId, paidEventId: recovery.publicOutcomeEventId, stage: "recovery",
    task: { records: [recovery, ...continuation.remaining], resolvedEffectIds: raw.resolvedEffectIds ?? [],
      resume: continuation.resume } };
  const room = { ...current, phase: "resolving", pending_json: JSON.stringify(validation) };
  const decoded = readCanonicalRecovery({ ...snapshot, room });
  if (!decoded) return null;
  const trigger = raw as unknown as TriggerPending;
  if (!suspendCanonicalRecovery(trigger, decoded)) return null;
  return { checkpoint: decoded, trigger };
}

export type RecoveryObligation = {
  kind: "server_immediate"; operation: "recovery_continue"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointId: string; paidEventId: string; checkpointRef: string;
};

/** Only a persisted, executable recovery task creates a durable server wake. */
export async function classifyCanonicalRecovery(snapshot: CanonicalSnapshot): Promise<RecoveryObligation | null> {
  const checkpoint = readCanonicalRecovery(snapshot);
  const { room, players, protocol } = snapshot;
  if (!checkpoint?.paidEventId || protocol.kind !== "protected" || room.turn_seat === null
    || !planCanonicalRecoveryTraversal(snapshot, checkpoint)) return null;
  const actor = canonicalRecoveryAuthority(snapshot, checkpoint);
  if (!actor) return null;
  const sha = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join("");
  const [pending, skills, hands] = await Promise.all([sha(room.pending_json ?? ""), sha(room.skill_state_json ?? ""),
    sha(players.map(player => `${player.id}:${player.hand_json ?? "[]"}`).join("|"))]);
  const actionRevision = [room.status, room.phase, room.turn_epoch, actor.id, pending, skills, hands].join("|");
  const { scheduling_revision: observedS, projection_revision: observedP } = protocol.control;
  const checkpointRef = await sha(JSON.stringify(["recovery_continue", room.id, checkpoint.id, checkpoint.paidEventId,
    room.turn_epoch, room.turn_seat, actor.id, actionRevision, observedS, observedP]));
  return { kind: "server_immediate", operation: "recovery_continue", roomUuid: room.id,
    turnEpoch: room.turn_epoch, turnSeat: room.turn_seat, actorId: actor.id, actionRevision, phase: "resolving",
    observedS, observedP, checkpointId: checkpoint.id, paidEventId: checkpoint.paidEventId, checkpointRef };
}
