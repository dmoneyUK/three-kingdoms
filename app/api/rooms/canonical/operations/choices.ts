import { CARD_KINDS, type Card, type EquipmentZone } from "../../../../../game/model";
import type { HarvestPending, NegationContinuation } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { playersInTurnOrder } from "../../../../../game/rules";
import { isCanonicalControl, type CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

const SUITS = ["♥", "♦", "♣", "♠"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function parse(value: string | null): unknown {
  try { return value === null ? null : JSON.parse(value); } catch { return undefined; }
}
function card(value: unknown): value is Card {
  const c = record(value);
  return Boolean(c && Object.keys(c).length === 4 && typeof c.id === "string" && c.id.length
    && CARD_KINDS.includes(c.kind as Card["kind"]) && SUITS.includes(String(c.suit)) && RANKS.includes(String(c.rank)));
}
function sameCard(a: Card, b: Card) {
  return a.id === b.id && a.kind === b.kind && a.suit === b.suit && a.rank === b.rank;
}
function cards(value: unknown): Card[] | null {
  return Array.isArray(value) && value.every(card) ? value : null;
}
function events(value: string | null): Record<string, unknown>[] | null {
  const log = parse(value) ?? [];
  if (!Array.isArray(log) || !log.every(entry => typeof entry === "string")) return null;
  const result: Record<string, unknown>[] = [];
  for (const entry of log as string[]) {
    if (!/^@(card|cards|event):/.test(entry)) continue;
    try {
      const event = record(JSON.parse(entry.slice(entry.indexOf(":") + 1)));
      if (!event || typeof event.id !== "string") return null;
      result.push(event);
    } catch { return null; }
  }
  return new Set(result.map(event => event.id)).size === result.length ? result : null;
}

/** Reads the actual Harvest pool and its persisted root. No card is selected here. */
function readPool(snapshot: CanonicalSnapshot, pending: HarvestPending, window: NegationContinuation | null) {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || protocol.control.room_uuid !== room.id || room.write_protocol !== 1 || room.status !== "playing"
    || snapshot.scratchCount !== 0 || snapshot.work.length !== 0 || snapshot.scheduler !== null
    || !judgementRosterIsHumanOrControlledTest(snapshot) || !Number.isSafeInteger(room.turn_epoch)
    || room.turn_seat === null || !pending || pending.kind !== "harvest" || !pending.resumePhase?.startsWith("play")) return null;
  const progress = pending.participantProgress;
  const causal = pending.causal;
  const root = players.find(player => player.id === pending.sourceId && player.alive === 1 && player.seat === room.turn_seat);
  const held = cards(pending.heldCards);
  const pool = cards(pending.revealed);
  const choices = pending.choices;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const rootFrame = envelope?.frames.find(frame => frame.frameId === progress?.rootFrameId);
  const log = events(room.log_json);
  if (!progress || progress.version !== 2 || !causal || !root || !held || held.length !== 1
    || held[0]!.kind !== "BumperHarvest" || !pool || !pool.length || !Array.isArray(choices)
    || !Array.isArray(pending.availableIds) || !Array.isArray(pending.remainingIds)
    || !envelope || !rootFrame || !log || causal.interactionId !== progress.interactionId
    || causal.frameId !== progress.rootFrameId || envelope.interactionId !== progress.interactionId
    || rootFrame.parentFrameId !== null || rootFrame.stage !== "SEQUENTIAL_CHOICE"
    || rootFrame.origin.originEffect !== "BumperHarvest" || rootFrame.origin.originSourceId !== root.id
    || rootFrame.current.currentSourceId !== root.id || rootFrame.current.currentEffect !== "BumperHarvest"
    || held[0]!.id !== progress.rootCardId || !progress.rootEventId || !progress.rootResolutionId
    || !pending.revealEventId || new Set(pool.map(c => c.id)).size !== pool.length) return null;
  const rootEvent = log.find(event => event.id === progress.rootEventId);
  const rootCard = rootEvent?.card;
  const proof = record(rootEvent?.bumperHarvestRoot);
  const reveal = log.find(event => event.id === pending.revealEventId);
  const revealed = cards(reveal?.cards);
  if (!rootEvent || rootEvent.action !== "play" || rootEvent.presentation !== true || rootEvent.player !== root.name
    || rootEvent.resolutionId !== progress.rootResolutionId || !card(rootCard) || !sameCard(rootCard, held[0]!)
    || proof?.semantics !== "PROVEN" || proof.sourceId !== root.id || proof.cardId !== held[0]!.id
    || proof.interactionId !== progress.interactionId || proof.rootFrameId !== progress.rootFrameId
    || !reveal || reveal.action !== "reveal" || reveal.resolutionId !== progress.rootResolutionId
    || !revealed || revealed.length !== pool.length || !revealed.every((c, i) => sameCard(c, pool[i]!))) return null;
  const living = players.filter(player => player.seat >= 0 && player.alive === 1);
  const order = playersInTurnOrder(living, root.seat).map(player => player.id).slice(0, pool.length);
  if (!Array.isArray(progress.participants) || progress.participants.length !== order.length
    || progress.participants.some((p, i) => p.playerId !== order[i]
      || !["PENDING", "CURRENT", "RESOLVED", "NO_LONGER_APPLICABLE"].includes(p.status)
      || p.status === "RESOLVED" && p.outcome !== "CHOSE_CARD" && p.outcome !== "NEGATED"
      || p.status !== "RESOLVED" && p.outcome !== undefined)
    || new Set(order).size !== order.length) return null;
  const choiceIds = choices.map(choice => choice.cardId);
  const choicePlayers = choices.map(choice => choice.playerId);
  if (new Set(choiceIds).size !== choices.length || new Set(choicePlayers).size !== choices.length
    || choices.some(choice => !pool.some(c => c.id === choice.cardId)
      || !progress.participants.some(p => p.playerId === choice.playerId && p.status === "RESOLVED" && p.outcome === "CHOSE_CARD"))
    || progress.participants.filter(p => p.outcome === "CHOSE_CARD").length !== choices.length
    || JSON.stringify(pending.availableIds) !== JSON.stringify(pool.filter(c => !choiceIds.includes(c.id)).map(c => c.id))) return null;
  const zones: Card[] = [];
  const deck = cards(parse(room.deck_json) ?? []);
  const discard = cards(parse(room.discard_json) ?? []);
  if (!deck || !discard) return null;
  zones.push(...deck, ...discard);
  for (const player of players) {
    const hand = cards(parse(player.hand_json) ?? []);
    const judgement = cards(parse(player.judgement_json) ?? []);
    const equipment = record(parse(player.equipment_json) ?? {}) as EquipmentZone | null;
    if (!hand || !judgement || !equipment) return null;
    const equipped = Object.values(equipment).filter(c => c != null);
    if (!equipped.every(card)) return null;
    zones.push(...hand, ...judgement, ...equipped);
  }
  if (new Set(zones.map(c => c.id)).size !== zones.length
    || zones.some(c => c.id === held[0]!.id || pending.availableIds!.includes(c.id))
    || pool.some(c => choiceIds.includes(c.id) && zones.filter(z => sameCard(z, c)).length !== 1)) return null;
  const current = progress.participants.filter(p => p.status === "CURRENT");
  const terminal = Number.isSafeInteger(pending.completeAt) && (pending.completeAt ?? 0) > 0;
  if (terminal) {
    if (window || current.length || progress.currentParticipantId !== null || pending.remainingIds.length
      || pending.choiceDeadlineAt !== undefined || progress.participants.some(p => p.status === "PENDING")) return null;
  } else {
    if (current.length !== 1 || current[0]!.playerId !== pending.actorId
      || progress.currentParticipantId !== pending.actorId || !living.some(p => p.id === pending.actorId)
      || JSON.stringify(pending.remainingIds) !== JSON.stringify(progress.participants.filter(p => p.status === "PENDING").map(p => p.playerId))
      || !pending.availableIds.length) return null;
  }
  const active = envelope.frames.find(frame => frame.frameId === envelope.activeFrameId);
  if (window) {
    if (window.kind !== "negation" || window.sourceId !== root.id || window.effectTargetId !== pending.actorId
      || window.rootEventId !== progress.rootEventId || window.rootResolutionId !== progress.rootResolutionId
      || window.rootCardId !== held[0]!.id || window.rootCardKind !== "BumperHarvest"
      || window.heldCards?.length !== 1 || !sameCard(window.heldCards[0]!, held[0]!)
      || !window.causal || window.causal.interactionId !== progress.interactionId
      || window.causal.parentFrameId !== progress.rootFrameId || active?.frameId !== window.causal.frameId
      || active.stage !== "NEGATION" || active.current.currentSourceId !== root.id
      || JSON.stringify(active.current.currentTargetIds) !== JSON.stringify([pending.actorId])) return null;
  } else if (active?.frameId !== progress.rootFrameId || envelope.checkpoint.stage !== "SEQUENTIAL_CHOICE"
    || JSON.stringify(rootFrame.current.currentTargetIds) !== JSON.stringify(terminal ? [] : [pending.actorId])
    || rootFrame.current.resolvingPlayerId !== (terminal ? null : pending.actorId)) return null;
  return { pending, progress, root, held: held[0]!, pool, envelope, terminal };
}

export function readCanonicalHarvestWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  if (continuation?.effect?.kind !== "harvest_target") return null;
  return readPool(snapshot, continuation.effect.pending, continuation);
}

export function readCanonicalHarvestChoice(snapshot: CanonicalSnapshot) {
  const raw = record(parse(snapshot.room.pending_json));
  if (snapshot.room.phase !== "response" || raw?.kind !== "harvest" || snapshot.submissions.length
    || snapshot.room.shared_response_commit_id !== null) return null;
  const result = readPool(snapshot, raw as unknown as HarvestPending, null);
  if (!result) return null;
  if (!result.terminal && (!Number.isSafeInteger(result.pending.choiceDeadlineAt)
    || (result.pending.choiceDeadlineAt ?? 0) <= 0 || result.pending.completeAt !== undefined)) return null;
  return result;
}

export type HarvestCompletionObligation = {
  kind: "server_immediate"; operation: "harvest_complete"; roomUuid: string;
  turnEpoch: number; turnSeat: number; actorId: string; actionRevision: string;
  phase: "response"; observedS: number; observedP: number; checkpointId: string;
  completeAt: number; checkpointRef: string;
};

export async function classifyCanonicalHarvestCompletion(snapshot: CanonicalSnapshot): Promise<HarvestCompletionObligation | null> {
  const read = readCanonicalHarvestChoice(snapshot);
  const { room, protocol } = snapshot;
  if (!read?.terminal || !read.pending.completeAt || !read.pending.revealEventId
    || protocol.kind !== "protected" || room.turn_seat === null) return null;
  try {
    const sha = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
      "SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join("");
    const actionRevision = await sha(JSON.stringify([room.pending_json, room.deck_json, room.discard_json,
      room.log_json, room.causal_envelope_json, snapshot.players.map(p => [p.id, p.hand_json, p.judgement_json, p.equipment_json])]));
    const checkpointRef = await sha(JSON.stringify(["harvest_complete", room.id, room.turn_epoch, room.turn_seat,
      read.pending.revealEventId, read.pending.completeAt, protocol.control.scheduling_revision,
      protocol.control.projection_revision, actionRevision]));
    return { kind: "server_immediate", operation: "harvest_complete", roomUuid: room.id, turnEpoch: room.turn_epoch,
      turnSeat: room.turn_seat, actorId: read.root.id, actionRevision, phase: "response",
      observedS: protocol.control.scheduling_revision, observedP: protocol.control.projection_revision,
      checkpointId: read.pending.revealEventId, completeAt: read.pending.completeAt, checkpointRef };
  } catch { return null; }
}
