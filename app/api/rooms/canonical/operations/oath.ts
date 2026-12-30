import { cardDefinition } from "../../../../../game/cards";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { NegationContinuation } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";

function parse(value: string | null): unknown {
  try { return JSON.parse(value ?? "null"); } catch { return undefined; }
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
function validCard(value: unknown): value is Card {
  const c = record(value);
  return Boolean(c && Object.keys(c).length === 4 && typeof c.id === "string" && c.id
    && CARD_KINDS.includes(c.kind as Card["kind"]) && ["♥", "♦", "♣", "♠"].includes(String(c.suit))
    && ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"].includes(String(c.rank)));
}

/** Bind the actual paid Oath to its open Negation frame and physical discard.
 * This is a read-only proof shared by submission, claim and settlement. */
export function readCanonicalOathWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || protocol.control.room_uuid !== room.id
    || room.write_protocol !== 1 || room.status !== "playing" || !["response", "resolving"].includes(room.phase ?? "")
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || room.shared_response_commit_id !== null || snapshot.scratchCount || snapshot.work.length || snapshot.scheduler
    || !judgementRosterIsHumanOrControlledTest(snapshot) || !continuation || continuation.kind !== "negation"
    || continuation.effect?.kind !== "oath" || continuation.rootCardKind !== "Oath"
    || continuation.cardName !== cardDefinition("Oath").name || !["play", "play-struck"].includes(continuation.resumePhase)
    || typeof continuation.negated !== "boolean" || !continuation.rootCardId || !continuation.rootEventId
    || !continuation.rootResolutionId || continuation.rootResolutionId !== continuation.resolutionId
    || continuation.effectTargetId !== continuation.sourceId || continuation.heldCards !== undefined) return null;
  const source = players.find(p => p.id === continuation.sourceId && p.alive === 1 && p.seat === room.turn_seat);
  if (!source || players.some(p => !Number.isSafeInteger(p.hp) || !Number.isSafeInteger(p.max_hp)
    || (p.max_hp ?? 0) < 1 || (p.hp ?? 0) > (p.max_hp ?? 0)
    || (p.alive === 1 ? (p.hp ?? 0) <= 0 : (p.hp ?? 0) !== 0))) return null;
  const envelope = parseCausalEnvelope(room.causal_envelope_json), causal = continuation.causal;
  const frame = envelope?.frames.find(f => f.frameId === causal?.frameId);
  if (!envelope || !causal || causal.parentFrameId || envelope.frames.length !== 1
    || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || envelope.checkpoint.frameId !== causal.frameId || envelope.checkpoint.stage !== "NEGATION"
    || !frame || frame.parentFrameId || frame.stage !== "NEGATION"
    || frame.origin.originSourceId !== source.id || frame.origin.originEffect !== continuation.cardName
    || JSON.stringify(frame.origin.originalTargetIds) !== JSON.stringify([source.id])
    || frame.current.currentSourceId !== source.id || frame.current.currentEffect !== continuation.cardName
    || frame.current.resolvingPlayerId !== null
    || JSON.stringify(frame.current.currentTargetIds) !== JSON.stringify([source.id])) return null;
  const log = parse(room.log_json);
  if (!Array.isArray(log) || !log.every(line => typeof line === "string")) return null;
  const matching: Record<string, unknown>[] = [];
  for (const line of log as string[]) {
    if (!/^@(card|cards|event|history):/.test(line)) continue;
    const event = record(parse(line.slice(line.indexOf(":") + 1)));
    if (!event) return null;
    if (event.id === continuation.rootEventId) matching.push(event);
  }
  const rootEvent = matching[0], root = rootEvent?.card;
  if (matching.length !== 1 || !rootEvent || rootEvent.action !== "play" || rootEvent.presentation !== true
    || typeof rootEvent.privateToPlayerId === "string" || rootEvent.player !== source.name
    || rootEvent.target !== "All living players" || rootEvent.resolutionId !== continuation.rootResolutionId
    || !validCard(root) || root.kind !== "Oath" || root.id !== continuation.rootCardId) return null;
  const zones: Card[] = [];
  const collect = (value: unknown) => {
    if (!Array.isArray(value) || !value.every(validCard)) return false;
    zones.push(...value); return true;
  };
  const discard = parse(room.discard_json);
  if (!collect(parse(room.deck_json)) || !collect(discard)) return null;
  for (const player of players) {
    const equipment = record(player.equipment_json === null ? {} : parse(player.equipment_json));
    const hand = player.hand_json === null ? [] : parse(player.hand_json);
    const judgement = player.judgement_json === null ? [] : parse(player.judgement_json);
    if (!equipment || !collect(hand) || !collect(judgement)
      || !collect(Object.values(equipment).filter(c => c != null))) return null;
  }
  if (new Set(zones.map(c => c.id)).size !== zones.length
    || !Array.isArray(discard) || discard.filter(c => validCard(c) && c.id === root.id && c.kind === root.kind
      && c.suit === root.suit && c.rank === root.rank).length !== 1) return null;
  return { source, root, envelope, causal };
}
