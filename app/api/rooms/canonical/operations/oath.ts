import { cardDefinition } from "../../../../../game/cards";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { NegationContinuation, NegationWindowPending, TriggerOrigin, TriggerPending } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import type { CanonicalControlRow, CanonicalSnapshot } from "../contracts";
import { judgementRosterIsHumanOrControlledTest } from "./judgement-checkpoint";
import { nextAliveSeat, playersInTurnOrder } from "../../../../../game/rules";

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
function sameCard(value: unknown, card: Card) {
  return validCard(value) && value.id === card.id && value.kind === card.kind
    && value.suit === card.suit && value.rank === card.rank;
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

/** A suspended Oath window is private server state. The paid card, notice and
 * original Oath frame must all agree before it can be resumed. */
export function readCanonicalOathHandLoss(snapshot: CanonicalSnapshot) {
  const { room, players, protocol } = snapshot;
  if (protocol.kind !== "protected" || room.phase !== "response" || room.turn_seat === null
    || snapshot.submissions.length || snapshot.scratchCount || snapshot.work.length || snapshot.scheduler
    || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const raw = record(parse(room.pending_json)), c = record(raw?.continuation);
  const window = record(c?.resumePending), continuation = record(window?.continuation);
  if (raw?.kind !== "trigger" || raw.event !== "hand_lost" || typeof raw.actorId !== "string"
    || raw.deadline !== 0
    || typeof raw.readyAfterEventId !== "string" || c?.kind !== "hand_loss_event"
    || c.playerId !== raw.actorId || c.resumePhase !== "response" || c.resumeTurnSeat !== room.turn_seat
    || Object.hasOwn(c, "canonicalResume") || Object.hasOwn(c, "resumeRecovery")
    || !Array.isArray(c.lostCards) || c.lostCards.length !== 1 || !validCard(c.lostCards[0])
    || window?.kind !== "negation_window" || typeof window.windowId !== "string"
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(window.windowId)
    || !Number.isSafeInteger(window.openedAt) || !Number.isSafeInteger(window.deadline)
    || (window.deadline as number) !== (window.openedAt as number) + 8000
    || window.settlement !== undefined || !continuation || continuation.kind !== "negation") return null;
  const actor = players.find(p => p.id === raw.actorId && p.alive === 1 && p.hero === "lu-xun");
  if (!actor || (actor.controller_type !== "human" || actor.is_test_player !== 0)
    && !(room.test_room === 1 && actor.controller_type === "test" && actor.is_test_player === 1)) return null;
  const hand = actor.hand_json === null ? [] : parse(actor.hand_json);
  if (!Array.isArray(hand) || hand.length) return null;
  const typedWindow = window as unknown as NegationWindowPending;
  const negation = typedWindow.continuation;
  const proof = readCanonicalOathWindow({ ...snapshot, room: { ...room, pending_json: JSON.stringify(typedWindow) } }, negation);
  if (!proof || window.causal !== undefined && JSON.stringify(window.causal) !== JSON.stringify(negation.causal)
    || !Array.isArray(window.seatOrderPlayerIds) || !window.seatOrderPlayerIds.length
    || new Set(window.seatOrderPlayerIds).size !== window.seatOrderPlayerIds.length
    || !window.seatOrderPlayerIds.every(id => players.some(p => p.id === id && p.alive === 1))
    || window.seatOrderPlayerIds.length !== players.filter(p => p.alive === 1).length) return null;
  if (!negation.causal || JSON.stringify(raw.causal) !== JSON.stringify(negation.causal)) return null;
  const lost = c.lostCards[0] as Card;
  if (raw.reason !== `${actor.name} may use Second Wind to draw 1 card, or decline`) return null;
  if (lost.kind !== "Oath" && lost.kind !== "Negation") return null;
  if (lost.kind === "Oath" && (proof.source.id !== actor.id || proof.root.id !== lost.id)) return null;
  if (lost.kind === "Negation" && (negation.latestNegationPlayerId !== actor.id || negation.latestNegationCardId !== lost.id)) return null;
  const roster = players.map(p => ({ ...p, alive: p.alive === 1 }));
  const startSeat = lost.kind === "Oath" ? actor.seat : nextAliveSeat(roster, actor.seat);
  if (window.startSeat !== startSeat || JSON.stringify(window.seatOrderPlayerIds)
    !== JSON.stringify(playersInTurnOrder(roster, startSeat).map(p => p.id))) return null;
  const log = parse(room.log_json);
  if (!Array.isArray(log)) return null;
  const events = log.flatMap(line => {
    if (typeof line !== "string" || !/^@(event|card):/.test(line)) return [];
    const event = record(parse(line.slice(line.indexOf(":") + 1)));
    return event ? [event] : [];
  });
  const notice = events.filter(e => e.id === raw.readyAfterEventId);
  const paid = events.filter(e => record(e.card)?.id === lost.id && e.action === "play");
  if (notice.length !== 1 || notice[0]!.message !== `${actor.name} may use Second Wind to draw 1 card, or decline.`
    || paid.length !== 1 || typeof paid[0]!.id !== "string" || !paid[0]!.id
    || events.filter(event => event.id === paid[0]!.id).length !== 1
    || paid[0]!.player !== actor.name || paid[0]!.presentation !== true || typeof paid[0]!.privateToPlayerId === "string"
    || !sameCard(paid[0]!.card, lost)
    || paid[0]!.resolutionId !== negation.rootResolutionId) return null;
  if (lost.kind === "Oath" ? paid[0]!.id !== negation.rootEventId
    : record(paid[0]!.publicFact)?.category !== "CARD_PLAYED"
      || record(paid[0]!.publicFact)?.rootEventId !== negation.rootEventId
      || record(paid[0]!.publicFact)?.frameId !== negation.causal?.frameId) return null;
  const discard = parse(room.discard_json);
  if (!Array.isArray(discard) || discard.filter(card => sameCard(card, lost)).length !== 1) return null;
  return { actor, window: typedWindow, trigger: raw as unknown as TriggerPending, lost, paidEventId: paid[0]!.id as string };
}

/** Viewer-safe identity of the actual payment, revalidated against the suspended window.
 * The public event is the played card event. No hand identity is projected. */
export function readCanonicalOathPaymentOrigin(snapshot: Pick<CanonicalSnapshot, "room" | "players"> & {
  control: CanonicalControlRow; hasWork: boolean; hasScheduler: boolean; hasScratch: boolean; hasSubmissions: boolean;
}): { origin: TriggerOrigin; operationKind: "f1.w05.play" | "f1.w09.window_settle" } | null {
  if (snapshot.hasWork || snapshot.hasScheduler || snapshot.hasScratch || snapshot.hasSubmissions) return null;
  const proof = readCanonicalOathHandLoss({
    room: snapshot.room, players: snapshot.players, protocol: { kind: "protected", control: snapshot.control },
    submissions: [], work: [], scheduler: null, scratchCount: 0,
  });
  if (!proof?.trigger.readyAfterEventId) return null;
  return { origin: { semantics: "PROVEN", originKind: "oath_payment", originEventId: proof.paidEventId,
    triggerNoticeEventId: proof.trigger.readyAfterEventId, event: "hand_lost", affectedPlayerId: proof.actor.id,
    lossZone: "hand", count: 1 }, operationKind: proof.lost.kind === "Oath" ? "f1.w05.play" : "f1.w09.window_settle" };
}
