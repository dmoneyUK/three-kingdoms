import type { Card } from "../../../../../game/model";
import { getTriggeredEffects, privateOpportunityWindowEffectIds } from "../../../../../game/capabilities/triggers";
import { determineMatchOutcome } from "../../../../../game/match/outcome";
import { nextAliveSeat, playersInTurnOrder } from "../../../../../game/rules";
import { attackWasUsed, turnHistoryFor } from "../../../../../game/turn-history";
import type { TurnEndTriggerContinuation, TriggerPending } from "../../../../../game/pending";
import type { CanonicalPlayerRow, CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { readCanonicalTurnHandoff } from "./turn";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
function decode(value: string | null): unknown {
  try { return JSON.parse(value ?? "null"); } catch { return null; }
}
function hand(player: CanonicalPlayerRow): Card[] | null {
  const cards = decode(player.hand_json ?? "[]");
  return Array.isArray(cards) && cards.every(card => typeof object(card)?.id === "string") ? cards as Card[] : null;
}
function equipment(player: CanonicalPlayerRow): Card[] | null {
  const value = decode(player.equipment_json ?? "{}");
  const zone = object(value);
  if (!zone) return null;
  const cards = Object.values(zone);
  return cards.every(card => card === null || typeof object(card)?.id === "string")
    ? cards.filter(Boolean) as Card[] : null;
}
const endEffects = new Set(["yue_jin_dauntless", "diao_chan_beauty_outshining_moon"]);
const startEffects = new Set(["lady_gan_divine_wisdom", "zhuge_liang_stargazing", "zhen_ji_luoshen"]);
function effectIds(value: unknown, permitted: Set<string>): string[] | null {
  if (value === undefined) return [];
  return Array.isArray(value) && value.every(id => typeof id === "string" && permitted.has(id))
    && new Set(value).size === value.length ? value as string[] : null;
}

/** Reads the actual protected ordinary turn boundary and its existing persisted continuation. */
export function readCanonicalTurnReactionContext(snapshot: CanonicalSnapshot) {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1 || room.status !== "playing"
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || room.shared_response_commit_id || snapshot.work.length || snapshot.scheduler || snapshot.scratchCount
    || snapshot.submissions.length || !judgementRosterIsHumanOrControlledTest(snapshot)
    || players.some(p => p.alive === 1 ? (p.hp ?? 0) <= 0 : p.alive !== 0 || p.hp !== 0)
    || determineMatchOutcome([...players]) || players.some(p => !hand(p) || !equipment(p))) return null;
  const ending = players.find(p => p.seat === room.turn_seat && p.alive === 1);
  if (!ending) return null;
  const next = players.find(p => p.seat === nextAliveSeat([...players], ending.seat));
  return next && next.id !== ending.id ? { ending, next, players } : null;
}

export function canonicalTurnEndContext(actor: CanonicalPlayerRow, ending: CanonicalPlayerRow,
  stage: TurnEndTriggerContinuation["stage"], source: CanonicalPlayerRow = actor) {
  return { event: "turn_end" as const, sourceId: source.id, sourceEquipment: equipment(source) ?? [],
    sourceHand: hand(source) ?? [], targetId: ending.id, targetHand: hand(ending) ?? [],
    targetEquipment: equipment(ending) ?? [], playerId: actor.id, hero: actor.hero, targetHero: ending.hero,
    turnEndStage: stage };
}

/** Reproduce the legacy provider ordering, including private opportunity windows. */
export function nextCanonicalTurnEndChoice(snapshot: CanonicalSnapshot, continuation: TurnEndTriggerContinuation) {
  const context = readCanonicalTurnReactionContext(snapshot);
  const resolved = effectIds(continuation.resolvedEffectIds, endEffects);
  if (!context || !resolved || continuation.kind !== "turn_end_event" || continuation.stage !== "activation"
    || continuation.endingPlayerId !== context.ending.id || continuation.endingSeat !== context.ending.seat
    || continuation.sourceId !== undefined || continuation.targetId !== undefined) return null;
  if (continuation.discardHandoff && !readCanonicalTurnHandoff(snapshot)) return null;
  for (const actor of playersInTurnOrder([...context.players], context.ending.seat)) {
    const trigger = canonicalTurnEndContext(actor, context.ending, "activation");
    const options = getTriggeredEffects(trigger, resolved);
    const privateWindows = privateOpportunityWindowEffectIds(trigger, resolved);
    if (!options.length && !privateWindows.length) continue;
    if (options.some(o => !endEffects.has(o.effectId)) || privateWindows.some(id => !endEffects.has(id))) return null;
    return { kind: "choice" as const, actor, options, privateWindows };
  }
  return { kind: "complete" as const };
}

/** Decode the exact persisted trigger and bind its actor, turn and currently eligible provider. */
export function readCanonicalTurnChoice(snapshot: CanonicalSnapshot) {
  const context = readCanonicalTurnReactionContext(snapshot);
  const raw = object(decode(snapshot.room.pending_json));
  if (!context || snapshot.room.phase !== "response" || raw?.kind !== "trigger") return null;
  const continuation = object(raw.continuation);
  const actor = context.players.find(p => p.id === raw.actorId && p.alive === 1);
  if (!continuation || !actor || !Number.isSafeInteger(raw.deadline)) return null;
  if (raw.event === "turn_end" && continuation.kind === "turn_end_event") {
    if (continuation.endingPlayerId !== context.ending.id || continuation.endingSeat !== context.ending.seat) return null;
    const resolved = effectIds(continuation.resolvedEffectIds, endEffects);
    if (!resolved) return null;
    if (continuation.stage === "equipment") {
      const source = context.players.find(p => p.id === continuation.sourceId && p.alive === 1 && p.hero === "yue-jin");
      if (!source || source.id === context.ending.id || actor.id !== context.ending.id || continuation.targetId !== actor.id
        || !(equipment(actor)?.length)) return null;
      const options = getTriggeredEffects(canonicalTurnEndContext(actor, context.ending, "equipment", source), resolved);
      if (options.length !== 1 || options[0]?.effectId !== "yue_jin_dauntless") return null;
      return { kind: "turn_end" as const, actor, continuation: continuation as unknown as TurnEndTriggerContinuation,
        options, privateWindows: [] as string[], pending: raw as unknown as TriggerPending };
    }
    if (continuation.stage !== "activation" || continuation.sourceId !== undefined || continuation.targetId !== undefined) return null;
    const options = getTriggeredEffects(canonicalTurnEndContext(actor, context.ending, "activation"), resolved);
    const privateWindows = privateOpportunityWindowEffectIds(canonicalTurnEndContext(actor, context.ending, "activation"), resolved);
    if (options.some(o => !endEffects.has(o.effectId)) || privateWindows.some(id => !endEffects.has(id))
      || !options.length && !privateWindows.length) return null;
    return { kind: "turn_end" as const, actor, continuation: continuation as unknown as TurnEndTriggerContinuation,
      options, privateWindows, pending: raw as unknown as TriggerPending };
  }
  if (raw.event === "discard_phase" && continuation.kind === "discard_phase_event"
    && actor.id === context.ending.id && continuation.playerId === actor.id
    && typeof continuation.attackUsed === "boolean") {
    const history = decode(snapshot.room.skill_state_json) ?? turnHistoryFor(actor.id);
    const used = attackWasUsed(history as Parameters<typeof attackWasUsed>[0], actor.id);
    if (used !== continuation.attackUsed) return null;
    const trigger = { event: "discard_phase" as const, sourceEquipment: equipment(actor) ?? [],
      sourceHand: hand(actor) ?? [], playerId: actor.id, hero: actor.hero, attackUsed: used };
    const options = getTriggeredEffects(trigger);
    if (options.length !== 1 || options[0]?.effectId !== "lu_meng_keji") return null;
    return { kind: "discard_phase" as const, actor, options, pending: raw as unknown as TriggerPending };
  }
  if (raw.event === "turn_start" && continuation.kind === "turn_start_event"
    && actor.id === context.ending.id && continuation.playerId === actor.id) {
    const resolved = effectIds(continuation.resolvedEffectIds, startEffects);
    if (!resolved) return null;
    const options = getTriggeredEffects({ event: "turn_start", sourceEquipment: equipment(actor) ?? [],
      sourceHand: hand(actor) ?? [], playerId: actor.id, hero: actor.hero }, resolved);
    if (options.length !== 1 || !startEffects.has(options[0]!.effectId)) return null;
    return { kind: "turn_start" as const, actor, options, pending: raw as unknown as TriggerPending };
  }
  return null;
}

export type TurnContinueObligation = {
  kind: "server_immediate"; operation: "turn_end_continue"; roomUuid: string; turnEpoch: number; turnSeat: number;
  actorId: string; actionRevision: string; phase: "resolving"; observedS: number; observedP: number;
  checkpointId: string; checkpointRef: string;
};

/** Only the real persisted end checkpoint may own continuation. A proven discard
 * handoff remains with W13 once all actual end opportunities have finished. */
export function readCanonicalTurnContinue(snapshot: CanonicalSnapshot) {
  const context = readCanonicalTurnReactionContext(snapshot);
  const raw = object(decode(snapshot.room.pending_json));
  const continuation = object(raw?.continuation);
  if (!context || snapshot.room.phase !== "resolving" || raw?.kind !== "turn_end_checkpoint" || raw.version !== 1
    || typeof raw.id !== "string" || !uuid.test(raw.id) || raw.lostHand !== undefined
    || !continuation || continuation.kind !== "turn_end_event" || continuation.stage !== "activation"
    || continuation.endingPlayerId !== context.ending.id || continuation.endingSeat !== context.ending.seat
    || continuation.sourceId !== undefined || continuation.targetId !== undefined) return null;
  const typed = continuation as unknown as TurnEndTriggerContinuation;
  if (raw.canonicalOwner !== "turn_end_v1" && !typed.discardHandoff) return null;
  const choice = nextCanonicalTurnEndChoice(snapshot, typed);
  if (!choice || choice.kind === "complete" && typed.discardHandoff) return null;
  return { checkpointId: raw.id, continuation: typed, ending: context.ending, next: context.next, choice };
}

export async function classifyCanonicalTurnContinue(snapshot: CanonicalSnapshot): Promise<TurnContinueObligation | null> {
  const checkpoint = readCanonicalTurnContinue(snapshot);
  if (!checkpoint || snapshot.protocol.kind !== "protected") return null;
  const { room, protocol, players } = snapshot;
  const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
    b => b.toString(16).padStart(2, "0")).join("");
  const [pendingHash, skillHash, handsHash] = await Promise.all([sha(room.pending_json ?? ""), sha(room.skill_state_json ?? ""),
    sha(players.map(p => p.id + ":" + (p.hand_json ?? "[]") + ":" + (p.equipment_json ?? "{}")).join("|"))]);
  const actionRevision = [room.status, room.phase, room.turn_epoch, checkpoint.ending.id, pendingHash, skillHash, handsHash].join("|");
  const checkpointRef = await sha(JSON.stringify(["turn_end_continue", room.id, room.turn_seat, room.turn_epoch,
    checkpoint.checkpointId, actionRevision, protocol.control.scheduling_revision, protocol.control.projection_revision]));
  return { kind: "server_immediate", operation: "turn_end_continue", roomUuid: room.id, turnEpoch: room.turn_epoch,
    turnSeat: room.turn_seat!, actorId: checkpoint.ending.id, actionRevision, phase: "resolving",
    observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
    checkpointId: checkpoint.checkpointId, checkpointRef };
}
