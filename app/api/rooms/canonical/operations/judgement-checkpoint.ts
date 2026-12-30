import { isCanonicalControl, type CanonicalPlayerRow, type CanonicalSnapshot, type CanonicalJudgementRecordInput, type CanonicalJudgementDestinationInput, type CanonicalJudgementResumeInput } from "../contracts";
import { CARD_KINDS, type Card } from "../../../../../game/model";
import type { JudgementContinuation, JudgementEffectiveTriggerContinuation, NegationContinuation } from "../../../../../game/pending";
import { parseCausalEnvelope } from "../../../../../game/presentation-causality";
import { cardDefinition } from "../../../../../game/cards";
import { judgementResolutionFor, resolveJudgement, type JudgementPurpose } from "../../../../../game/decisions/judgement";
import { getTriggeredEffects } from "../../../../../game/capabilities/triggers";
import { playersInTurnOrder } from "../../../../../game/rules";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function parse<T>(value: string | null, fallback: T): T {
  try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}

/** Private, typed recovery for Guo Jia's post-effective Judgement decision.
 * It stays outside Pending so neither the choice nor the held card can be
 * exposed as a client action while a canonical continuation is in flight. */
export type JudgementEffectiveCheckpoint = {
  kind: "judgement_effective_checkpoint";
  version: 1;
  id: string;
  roomId: string;
  actorId: string;
  targetId: string;
  turnEpoch: number;
  turnSeat: number;
  stage: "choice_recorded" | "destination_committed" | "resume_draw";
  choice: "obtain" | "decline";
  effectId: "guo_jia_jealousy_of_god";
  continuation: JudgementEffectiveTriggerContinuation;
  finalEventId: string;
  readyAfterEventId: string;
  destination?: {
    zone: "HAND" | "DISCARD";
    cardId: string;
    committedAt: number;
    eventIds: string[];
  };
  delayedOutcome?: {
    delayedCardId: string;
    destination: { zone: "JUDGEMENT"; ownerId: string } | { zone: "DISCARD"; ownerId: null };
    resumePhase: string;
    eventId: string;
    committedAt: number;
  };
};
const CHECKPOINT_CARD_SUITS = ["♥", "♦", "♣", "♠"] as const;
const CHECKPOINT_CARD_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"] as const;
function checkpointCard(value: unknown): value is Card {
  const card = record(value);
  return Boolean(card && Object.keys(card).length === 4
    && typeof card.id === "string" && card.id.length > 0
    && typeof card.kind === "string" && CARD_KINDS.includes(card.kind as Card["kind"])
    && typeof card.suit === "string" && CHECKPOINT_CARD_SUITS.includes(card.suit as typeof CHECKPOINT_CARD_SUITS[number])
    && typeof card.rank === "string" && CHECKPOINT_CARD_RANKS.includes(card.rank as typeof CHECKPOINT_CARD_RANKS[number]));
}
function checkpointOnlyKeys(value: unknown, allowed: readonly string[]) {
  const candidate = record(value);
  return Boolean(candidate && Object.keys(candidate).every((key) => allowed.includes(key)));
}
function checkpointCausal(value: unknown) {
  const causal = record(value);
  return Boolean(causal && checkpointOnlyKeys(causal, ["interactionId", "frameId", "parentFrameId", "causeNodeId"])
    && typeof causal.interactionId === "string" && causal.interactionId
    && typeof causal.frameId === "string" && causal.frameId
    && (causal.parentFrameId === undefined || causal.parentFrameId === null || typeof causal.parentFrameId === "string" && causal.parentFrameId)
    && (causal.causeNodeId === undefined || typeof causal.causeNodeId === "string" && causal.causeNodeId));
}
export function checkpointJudgementHeader(value: unknown, actorId: string): value is JudgementContinuation {
  const judgement = record(value);
  return Boolean(judgement && judgement.targetId === actorId
    && checkpointOnlyKeys(judgement, ["targetId", "purpose", "revealedCard", "revealedEventId", "activationEventId", "actionRootEventId", "causal", "resume", "resolutionId"])
    && ["luoshen", "overindulgence", "rations_depleted", "lightning", "eight_trigrams", "ganglie", "cavalry"].includes(String(judgement.purpose))
    && typeof judgement.resolutionId === "string" && judgement.resolutionId
    && typeof judgement.revealedEventId === "string" && judgement.revealedEventId
    && checkpointCard(judgement.revealedCard) && (judgement.causal === undefined || checkpointCausal(judgement.causal))
    && record(judgement.resume));
}

function checkpointDelayedJudgement(judgement: JudgementContinuation, actorId: string, finalCard: Card): boolean {
  const resume = record(judgement.resume);
  const delayedKind = judgement.purpose === "lightning" ? "Lightning"
    : judgement.purpose === "overindulgence" ? "Overindulgence"
      : judgement.purpose === "rations_depleted" ? "RationsDepleted" : null;
  const remaining = resume?.remainingDelayedCards;
  return Boolean(resume && resume.kind === "delayed"
    && checkpointOnlyKeys(resume, ["kind", "targetId", "delayedCard", "remainingDelayedCards", "resumePhase"])
    && delayedKind && resume.targetId === actorId && checkpointCard(resume.delayedCard)
    && (resume.delayedCard as Card).kind === delayedKind
    && typeof resume.resumePhase === "string" && resume.resumePhase.startsWith("draw")
    && Array.isArray(remaining) && remaining.every(checkpointCard)
    && new Set([...(remaining as Card[]).map(card => card.id), (resume.delayedCard as Card).id, finalCard.id]).size === remaining.length + 2);
}

function checkpointJudgementContinuation(value: unknown, actorId: string): value is JudgementEffectiveTriggerContinuation {
  const continuation = record(value);
  if (!continuation || continuation.kind !== "judgement_effective_event"
    || !checkpointOnlyKeys(continuation, ["kind", "judgement", "finalCard", "result"])
    || !checkpointJudgementHeader(continuation.judgement, actorId) || !checkpointCard(continuation.finalCard)) return false;
  const judgement = continuation.judgement;
  const resume = record(judgement.resume)!;
  if (continuation.result !== resolveJudgement(judgement.revealedCard as Card,
    judgementResolutionFor(judgement.purpose as JudgementPurpose), continuation.finalCard as Card).status) return false;
  if (resume.kind === "delayed") {
    return checkpointDelayedJudgement(judgement, actorId, continuation.finalCard);
  }
  if (resume.kind === "response") {
    const requirement = record(resume.requirement);
    const response = record(resume.continuation);
    if (!checkpointOnlyKeys(resume, ["kind", "actorId", "requirement", "reason", "providerId", "resolutionId", "disabledProviderIds", "delegation", "continuation"])
      || resume.providerId !== "eight_trigrams_dodge" || resume.actorId !== actorId || requirement?.kind !== "dodge"
      || !checkpointOnlyKeys(requirement, ["kind", "actorId", "sourceId", "targetId", "count", "attack"])
      || requirement.actorId !== undefined && requirement.actorId !== actorId
      || requirement.targetId !== undefined && requirement.targetId !== actorId
      || typeof resume.reason !== "string" || !resume.reason
      || resume.resolutionId !== undefined && typeof resume.resolutionId !== "string"
      || resume.disabledProviderIds !== undefined && (!Array.isArray(resume.disabledProviderIds) || !resume.disabledProviderIds.every((id) => typeof id === "string" && id))
      || !response || (response.kind !== "attack" && response.kind !== "group")) return false;
    if (resume.delegation !== undefined) {
      const delegation = record(resume.delegation);
      if (!delegation || !checkpointOnlyKeys(delegation, ["kind", "requesterId", "providerId", "remainingActorIds"])
        || delegation.kind !== "dodge" || typeof delegation.requesterId !== "string" || !delegation.requesterId
        || typeof delegation.providerId !== "string" || !delegation.providerId
        || !Array.isArray(delegation.remainingActorIds) || !delegation.remainingActorIds.every((id) => typeof id === "string" && id)) return false;
    }
    if (response.kind === "attack") return Boolean(judgement.purpose === "eight_trigrams"
      && checkpointOnlyKeys(response, ["kind", "sourceId", "targetId", "resumePhase", "resumePlayerId", "sequenceStartCardId", "rootEventId", "origin", "physicalCardId", "physicalSuit", "damageCards", "ignoresArmor", "requiredDodgeCount", "resolutionId", "causal"])
      && (response.causal === undefined || checkpointCausal(response.causal))
      && typeof response.sourceId === "string" && Boolean(response.sourceId) && response.sourceId !== actorId
      && typeof response.targetId === "string" && response.targetId === actorId
      && typeof response.resumePhase === "string" && response.resumePhase
      && typeof response.sequenceStartCardId === "string" && Boolean(response.sequenceStartCardId));
    const progress = record(response.participantProgress);
    const current = Array.isArray(progress?.participants)
      ? progress.participants.filter((participant) => record(participant)?.status === "CURRENT") : [];
    return judgement.purpose === "eight_trigrams"
      && checkpointOnlyKeys(response, ["kind", "cardKind", "sourceId", "remainingIds", "requiredKind", "resumePhase", "heldCards", "damageCards", "physicalSuit", "sequenceStartCardId", "rootEventId", "resolutionId", "participantProgress", "pendingDamageParticipantId", "causal"])
      && (response.causal === undefined || checkpointCausal(response.causal))
      && ["RainingArrows", "SkyPiercingHalberdAttack"].includes(String(response.cardKind))
      && response.requiredKind === "Dodge" && typeof response.sourceId === "string"
      && response.sourceId !== actorId && typeof response.resumePhase === "string" && Boolean(response.resumePhase)
      && typeof response.sequenceStartCardId === "string" && Boolean(response.sequenceStartCardId)
      && Array.isArray(response.remainingIds) && (response.remainingIds as unknown[]).every((id) => typeof id === "string" && id)
      && new Set(response.remainingIds as string[]).size === (response.remainingIds as string[]).length
      // The private judgement continuation is captured before the canonical
      // group-response writer advances its display cursor. At this boundary
      // the existing participant statuses are authoritative: exactly the
      // judgement actor must still be CURRENT. Do not require the optional
      // presentation cursor, which is not persisted on every valid path.
      && (!progress || progress.version === 1 && current.length === 1
        && record(current[0])?.playerId === actorId
        && Array.isArray(progress.participants)
        && new Set((progress.participants as unknown[]).map((participant) => record(participant)?.playerId))
          .size === progress.participants.length);
  }
  return false;
}
export function parseJudgementEffectiveCheckpoint(value: string | null): JudgementEffectiveCheckpoint | null {
  const checkpoint = parse<Record<string, unknown> | null>(value, null);
  if (!checkpoint || checkpoint.kind !== "judgement_effective_checkpoint" || checkpoint.version !== 1
    || !checkpointOnlyKeys(checkpoint, ["kind", "version", "id", "roomId", "actorId", "targetId", "turnEpoch", "turnSeat", "stage", "choice", "effectId", "continuation", "finalEventId", "readyAfterEventId", "destination", "delayedOutcome"])
    || typeof checkpoint.id !== "string" || !checkpoint.id
    || typeof checkpoint.roomId !== "string" || !checkpoint.roomId
    || typeof checkpoint.actorId !== "string" || !checkpoint.actorId
    || checkpoint.targetId !== checkpoint.actorId
    || !Number.isSafeInteger(checkpoint.turnEpoch) || (checkpoint.turnEpoch as number) < 0
    || !Number.isSafeInteger(checkpoint.turnSeat) || (checkpoint.turnSeat as number) < 0
    || (checkpoint.stage !== "choice_recorded" && checkpoint.stage !== "destination_committed" && checkpoint.stage !== "resume_draw")
    || (checkpoint.choice !== "obtain" && checkpoint.choice !== "decline")
    || checkpoint.effectId !== "guo_jia_jealousy_of_god"
    || typeof checkpoint.finalEventId !== "string" || !checkpoint.finalEventId
    || typeof checkpoint.readyAfterEventId !== "string" || !checkpoint.readyAfterEventId
    || !checkpointJudgementContinuation(checkpoint.continuation, checkpoint.actorId)) return null;
  const finalCard = checkpoint.continuation.finalCard as Card;
  const destination = record(checkpoint.destination);
  if (checkpoint.stage === "choice_recorded") {
    if (checkpoint.destination !== undefined || checkpoint.delayedOutcome !== undefined) return null;
  } else {
    if (!destination || Object.keys(destination).length !== 4
      || destination.cardId !== finalCard.id
      || destination.zone !== (checkpoint.choice === "obtain" ? "HAND" : "DISCARD")
      || !Number.isSafeInteger(destination.committedAt)
      || !Array.isArray(destination.eventIds) || !destination.eventIds.length
      || destination.eventIds.some((eventId) => typeof eventId !== "string" || !eventId)
      || new Set(destination.eventIds).size !== destination.eventIds.length) return null;
  }
  if (checkpoint.stage === "resume_draw") {
    const delayedOutcome = record(checkpoint.delayedOutcome);
    const resume = record(record(checkpoint.continuation)?.judgement
      ? record(record(checkpoint.continuation)?.judgement)?.resume : null);
    const delayedDestination = record(delayedOutcome?.destination);
    return delayedOutcome && Object.keys(delayedOutcome).length === 5
      && checkpointOnlyKeys(delayedOutcome, ["delayedCardId", "destination", "resumePhase", "eventId", "committedAt"])
      && resume?.kind === "delayed" && (resume.remainingDelayedCards as unknown[]).length === 0
      && typeof delayedOutcome.delayedCardId === "string"
      && delayedOutcome.delayedCardId === (resume.delayedCard as Card).id
      && typeof delayedOutcome.resumePhase === "string" && delayedOutcome.resumePhase.startsWith("draw")
      && typeof delayedOutcome.eventId === "string" && Boolean(delayedOutcome.eventId)
      && Number.isSafeInteger(delayedOutcome.committedAt)
      && delayedDestination && Object.keys(delayedDestination).length === 2
      && (delayedDestination.zone === "DISCARD" && delayedDestination.ownerId === null
        || delayedDestination.zone === "JUDGEMENT" && delayedDestination.ownerId !== checkpoint.targetId
          && typeof delayedDestination.ownerId === "string")
      ? checkpoint as unknown as JudgementEffectiveCheckpoint : null;
  }
  if (checkpoint.delayedOutcome !== undefined) return null;
  return checkpoint as unknown as JudgementEffectiveCheckpoint;
}

/** The released D101 path has one delayed card and no damage or response continuation. */
function supportsCanonicalJudgementContinuation({ judgement, result }: JudgementEffectiveTriggerContinuation): boolean {
  return judgement.resume.kind === "delayed" && judgement.resume.remainingDelayedCards.length === 0
    && (judgement.purpose === "overindulgence" || judgement.purpose === "rations_depleted"
      || judgement.purpose === "lightning" && result === "unsatisfied");
}

export function supportsCanonicalJudgementCheckpoint(checkpoint: JudgementEffectiveCheckpoint): boolean {
  return supportsCanonicalJudgementContinuation(checkpoint.continuation);
}


type JudgementCardLocation = { zone: "DECK" | "DISCARD" | "HAND" | "JUDGEMENT" | "EQUIPMENT"; ownerId: string | null; card: Card };

function cardsInArray(value: string | null): Card[] | null {
  try {
    const cards: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(cards) && cards.every(checkpointCard) ? cards : null;
  } catch { return null; }
}

export function judgementCardLocations(snapshot: Pick<CanonicalSnapshot, "room" | "players">): JudgementCardLocation[] | null {
  const deck = cardsInArray(snapshot.room.deck_json);
  const discard = cardsInArray(snapshot.room.discard_json);
  if (!deck || !discard) return null;
  const locations: JudgementCardLocation[] = [
    ...deck.map(card => ({ zone: "DECK" as const, ownerId: null, card })),
    ...discard.map(card => ({ zone: "DISCARD" as const, ownerId: null, card })),
  ];
  for (const player of snapshot.players) {
    const hand = cardsInArray(player.hand_json);
    const judgement = cardsInArray(player.judgement_json);
    let equipment: unknown;
    try { equipment = JSON.parse(player.equipment_json ?? "{}"); } catch { return null; }
    if (!hand || !judgement || !record(equipment)) return null;
    const equipped = Object.values(equipment as Record<string, unknown>).filter(card => card !== null && card !== undefined);
    if (!equipped.every(checkpointCard)) return null;
    locations.push(...hand.map(card => ({ zone: "HAND" as const, ownerId: player.id, card })),
      ...judgement.map(card => ({ zone: "JUDGEMENT" as const, ownerId: player.id, card })),
      ...equipped.map(card => ({ zone: "EQUIPMENT" as const, ownerId: player.id, card })));
  }
  return new Set(locations.map(location => location.card.id)).size === locations.length ? locations : null;
}

export function sameJudgementCard(left: Card, right: Card): boolean {
  return left.id === right.id && left.kind === right.kind && left.suit === right.suit && left.rank === right.rank;
}

export function judgementLogRecords(value: string | null): Record<string, unknown>[] | null {
  let log: unknown;
  try { log = JSON.parse(value ?? "[]"); } catch { return null; }
  if (!Array.isArray(log) || !log.every(entry => typeof entry === "string")) return null;
  const records: Record<string, unknown>[] = [];
  for (const entry of log as string[]) {
    if (!entry.startsWith("@card:") && !entry.startsWith("@event:")) continue;
    try {
      const event = record(JSON.parse(entry.slice(entry.startsWith("@card:") ? 6 : 7)));
      if (!event || typeof event.id !== "string") return null;
      records.push(event);
    } catch { return null; }
  }
  return new Set(records.map(event => event.id)).size === records.length ? records : null;
}

export function judgementRosterIsHumanOrControlledTest(snapshot: Pick<CanonicalSnapshot, "room" | "players">): boolean {
  const { room, players } = snapshot;
  const host = players.find(player => player.id === room.host_player_id);
  const seats = new Set(players.map(player => player.seat));
  if (!host || host.controller_type !== "human" || host.is_test_player !== 0 || host.seat < 0
    || seats.size !== players.length || new Set(players.map(player => player.id)).size !== players.length
    || players.some(player => player.room_id !== room.id || player.seat < 0 || player.seat >= room.max_players)) return false;
  const permitted = (player: CanonicalPlayerRow) => player.controller_type === "human" && player.is_test_player === 0;
  if (room.test_room === 0) return players.every(permitted);
  return room.test_room === 1 && players.length >= 4 && players.every(player => player.id === host.id
    ? permitted(player)
    : player.controller_type === "test" && player.is_test_player === 1 && player.token_hash === host.token_hash);
}

/** A played delayed card stays in Discard until its Negation window settles. */
export function readCanonicalDelayedPlacementWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  const { room, protocol, players } = snapshot;
  const effect = continuation?.effect;
  if (!continuation || protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1 || room.status !== "playing"
    || snapshot.scratchCount || snapshot.work.length || snapshot.scheduler !== null
    || !judgementRosterIsHumanOrControlledTest(snapshot) || continuation.kind !== "negation"
    || !effect || effect.kind !== "overindulgence" && effect.kind !== "rations_depleted"
    || !continuation.resumePhase.startsWith("play") || typeof continuation.negated !== "boolean"
    || !continuation.causal || !continuation.rootEventId || !continuation.rootResolutionId) return null;
  const source = players.find(player => player.id === continuation.sourceId && player.alive === 1 && player.seat === room.turn_seat);
  const target = players.find(player => player.id === effect.targetId && player.alive === 1 && player.id !== source?.id);
  const kind = effect.kind === "overindulgence" ? "Overindulgence" : "RationsDepleted";
  const discard = parse<Card[]>(room.discard_json, []);
  const matches = Array.isArray(discard) ? discard.filter(card => card.id === effect.cardId) : [];
  const card = matches[0];
  const judgement = target ? parse<Card[]>(target.judgement_json, []) : null;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const causal = continuation.causal;
  const frame = envelope?.frames.find(candidate => candidate.frameId === causal.frameId);
  const root = judgementLogRecords(room.log_json)?.find(event => event.id === continuation.rootEventId);
  const rootCard = root?.card;
  if (!source || !target || continuation.effectTargetId !== target.id || matches.length !== 1 || !card || card.kind !== kind
    || continuation.cardName !== cardDefinition(kind).name || continuation.rootCardId !== card.id
    || !Array.isArray(judgement) || judgement.some(candidate => candidate.kind === kind)
    || !envelope || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || frame?.stage !== "NEGATION" || frame.current.currentSourceId !== source.id
    || frame.current.currentEffect !== continuation.cardName
    || JSON.stringify(frame.current.currentTargetIds) !== JSON.stringify([target.id])
    || !root || root.action !== "play" || root.presentation === false || root.resolutionId !== continuation.rootResolutionId
    || !checkpointCard(rootCard) || !sameJudgementCard(rootCard, card)) return null;
  return { source, target, card };
}

/** A delayed Negation window must still refer to the one physical card in the current seat. */
export function readCanonicalDelayedJudgementWindow(snapshot: CanonicalSnapshot, continuation: NegationContinuation) {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || room.write_protocol !== 1 || room.status !== "playing"
    || snapshot.scratchCount !== 0 || snapshot.work.length || snapshot.scheduler !== null
    || !judgementRosterIsHumanOrControlledTest(snapshot) || continuation.kind !== "negation"
    || continuation.effect?.kind !== "judgement" || continuation.sourceId !== continuation.effect.targetId
    || continuation.effectTargetId !== continuation.sourceId || !continuation.resumePhase.startsWith("draw")
    || typeof continuation.negated !== "boolean" || !continuation.causal || !continuation.rootEventId) return null;
  const target = players.find(player => player.id === continuation.sourceId && player.alive === 1
    && player.seat === room.turn_seat);
  const delayed = target ? cardsInArray(target.judgement_json) : null;
  const card = delayed?.[0];
  if (!target || !delayed || delayed.length !== 1 || !card || card.id !== continuation.effect.cardId
    || target.hero !== "guo-jia" && (card.kind !== "Lightning" || continuation.resumePhase !== "draw")
    || !["Overindulgence", "RationsDepleted", "Lightning"].includes(card.kind)
    || continuation.cardName !== cardDefinition(card.kind).name) return null;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const causal = continuation.causal;
  const frame = envelope?.frames.find(candidate => candidate.frameId === causal.frameId);
  const root = judgementLogRecords(room.log_json)?.find(event => event.id === continuation.rootEventId);
  if (!envelope || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || frame?.stage !== "NEGATION" || frame.current.currentSourceId !== target.id
    || frame.current.currentEffect !== continuation.cardName || !root || root.action !== "activate"
    || root.presentation === false || !checkpointCard(root.card) || !sameJudgementCard(root.card, card)) return null;
  return { target, card };
}

function readJudgementEffectiveWitness(snapshot: CanonicalSnapshot,
  continuation: JudgementEffectiveTriggerContinuation, finalEventId: string) {
  const locations = judgementCardLocations(snapshot);
  const events = judgementLogRecords(snapshot.room.log_json);
  const root = events?.find(event => event.id === finalEventId);
  const final = continuation.finalCard;
  if (!locations || !events || !root || root.action !== "reveal" || root.judgement !== true || root.presentation === false
    || !checkpointCard(root.card) || !sameJudgementCard(root.card, final)) return null;
  return { locations, events };
}

/** Read the existing Sima Yi replacement choice after a delayed Judgement is revealed. */
export function readCanonicalJudgementRevealedWait(snapshot: CanonicalSnapshot): CanonicalPlayerRow | null {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || protocol.control.room_uuid !== room.id || room.write_protocol !== 1 || room.status !== "playing"
    || room.phase !== "response" || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount !== 0 || snapshot.work.length !== 0 || snapshot.scheduler !== null
    || snapshot.submissions.length !== 0 || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const pending = record(parse<unknown>(room.pending_json, null));
  const continuation = record(pending?.continuation);
  const target = players.find(player => player.seat === room.turn_seat && player.alive === 1);
  if (!pending || pending.kind !== "trigger" || pending.event !== "judgement_revealed" || !target
    || !continuation || continuation.kind !== "judgement_revealed_event"
    || !checkpointOnlyKeys(continuation, ["kind", "judgement"])
    || pending.resolvedEffectIds !== undefined && (!Array.isArray(pending.resolvedEffectIds) || pending.resolvedEffectIds.length !== 0)
    || !checkpointJudgementHeader(continuation.judgement, target.id)) return null;
  const judgement = continuation.judgement;
  if (target.hero !== "guo-jia" && judgement.purpose !== "lightning"
    || !checkpointDelayedJudgement(judgement, target.id, judgement.revealedCard)
    || judgement.resume.kind !== "delayed" || judgement.resume.remainingDelayedCards.length !== 0
    || pending.readyAfterEventId !== judgement.revealedEventId || pending.resolutionId !== judgement.resolutionId
    || !checkpointCausal(judgement.causal) || !sameJson(pending.causal, judgement.causal)) return null;
  const actor = playersInTurnOrder([...players], target.seat).find(player => {
    const hand = cardsInArray(player.hand_json);
    return hand && getTriggeredEffects({ event: "judgement_revealed", sourceEquipment: [], sourceHand: hand,
      playerId: player.id, hero: player.hero, targetId: target.id, judgementCard: judgement.revealedCard,
      judgementPurpose: judgement.purpose }).some(option => option.effectId === "sima_yi_guicai");
  });
  if (!actor || actor.id !== pending.actorId) return null;
  const causal = judgement.causal!;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(candidate => candidate.frameId === causal.frameId);
  if (!envelope || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || frame?.stage !== "JUDGEMENT" || frame.current.currentSourceId !== target.id
    || frame.current.currentEffect !== judgement.purpose || frame.current.resolvingPlayerId !== actor.id
    || !sameJson(frame.current.currentTargetIds, [target.id])) return null;
  const locations = judgementCardLocations(snapshot);
  const events = judgementLogRecords(room.log_json);
  const reveal = events?.find(event => event.id === judgement.revealedEventId);
  const root = events?.find(event => event.id === judgement.actionRootEventId);
  const delayed = judgement.resume.delayedCard;
  if (!locations || !reveal || reveal.action !== "reveal" || reveal.judgement !== true || reveal.presentation === false
    || reveal.resolutionId !== judgement.resolutionId || !checkpointCard(reveal.card) || !sameJudgementCard(reveal.card, judgement.revealedCard)
    || !root || (root.action !== "play" && root.action !== "activate") || root.presentation === false
    || root.resolutionId !== judgement.resolutionId || !checkpointCard(root.card) || !sameJudgementCard(root.card, delayed)
    || locations.some(location => location.card.id === judgement.revealedCard.id || location.card.id === delayed.id)) return null;
  return actor;
}

/** Verify the single Lightning result before acknowledging its protected write. */
export function readCanonicalLightningResolution(snapshot: CanonicalSnapshot): boolean {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control) || protocol.control.lifecycle !== "active"
    || protocol.control.scheduler_initialized !== 1 || protocol.control.room_uuid !== room.id
    || room.write_protocol !== 1 || room.status !== "playing" || room.phase !== "draw" || room.pending_json !== null
    || room.causal_envelope_json !== null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount || snapshot.work.length || snapshot.scheduler !== null || snapshot.submissions.length
    || !judgementRosterIsHumanOrControlledTest(snapshot)) return false;
  const target = players.find(player => player.seat === room.turn_seat && player.alive === 1 && player.hero !== "guo-jia");
  const events = judgementLogRecords(room.log_json);
  const locations = judgementCardLocations(snapshot);
  const transitionEvent = events?.at(-1);
  const transition = record(transitionEvent?.publicZoneTransition);
  const from = record(transition?.from);
  const to = record(transition?.to);
  const source = events?.find(event => event.id === transition?.sourceEventId);
  const root = events?.find(event => event.id === transition?.rootEventId);
  if (!target || !events || !locations || !transitionEvent || !transition || !from || !to || !source || !root
    || transition.semantics !== "PROVEN" || transition.visibility !== "PUBLIC" || transition.eventId !== transitionEvent.id
    || from.zone !== "JUDGEMENT" || from.ownerId !== target.id || !checkpointCard(source.card)
    || source.card.kind !== "Lightning" || source.card.id !== transition.physicalCardId
    || !checkpointCard(root.card) || !sameJudgementCard(root.card, source.card)) return false;
  const location = locations.find(item => sameJudgementCard(item.card, source.card as Card));
  const reveal = events.findLast(event => event.judgement === true && event.action === "reveal"
    && event.resolutionId === transitionEvent.resolutionId && checkpointCard(event.card));
  if (!location || !reveal || !checkpointCard(reveal.card)) return false;
  const hit = resolveJudgement(reveal.card, judgementResolutionFor("lightning"), reveal.card).status === "satisfied";
  if (!hit) return to.zone === "DISCARD" && to.ownerId === null && location.zone === "DISCARD"
    || to.zone === "JUDGEMENT" && typeof to.ownerId === "string" && to.ownerId !== target.id
      && location.zone === "JUDGEMENT" && location.ownerId === to.ownerId;
  const damage = record(events.at(-2)?.publicFact);
  const outcome = record(damage?.committedOutcome);
  const changes = outcome?.changes;
  return to.zone === "DISCARD" && to.ownerId === null && location.zone === "DISCARD"
    && damage?.category === "DAMAGE_APPLIED" && damage.label === "Lightning" && damage.amount === 3
    && sameJson(damage.affectedPlayerIds, [target.id]) && damage.rootEventId === reveal.id
    && Array.isArray(changes) && changes.length === 1 && record(changes[0])?.kind === "DAMAGE_APPLIED"
    && record(changes[0])?.playerId === target.id && record(changes[0])?.amount === 3;
}

/** Verify the committed ordinary Eight Trigrams result before covering its permit. */
export function readCanonicalEightTrigramsResolution(snapshot: CanonicalSnapshot): boolean {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || protocol.control.room_uuid !== room.id || room.write_protocol !== 1 || room.status !== "playing"
    || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount || snapshot.work.length || snapshot.scheduler !== null || snapshot.submissions.length
    || !judgementRosterIsHumanOrControlledTest(snapshot)) return false;
  const events = judgementLogRecords(room.log_json);
  const locations = judgementCardLocations(snapshot);
  if (!events || !locations) return false;
  const reveal = events.findLast(event => event.judgement === true && event.action === "reveal");
  if (!reveal || !checkpointCard(reveal.card) || reveal.presentation === false || reveal.privateToPlayerId) return false;
  const presentation = record(reveal.publicJudgementPresentation);
  const effects = Array.isArray(reveal.publicCardEffects) ? reveal.publicCardEffects : [];
  const proof = effects.map(record).find(effect => effect?.effectId === "eight_trigrams_dodge");
  const target = players.find(player => player.id === proof?.targetId && player.alive === 1);
  const root = events.find(event => event.id === proof?.rootEventId);
  const material = Array.isArray(proof?.materials) && proof.materials.length === 1 ? record(proof.materials[0]) : null;
  if (!presentation || presentation.stage !== "FINAL" || presentation.purpose !== "eight_trigrams"
    || presentation.judgementId !== reveal.id || presentation.targetId !== target?.id
    || !proof || proof.semantics !== "PROVEN" || proof.eventId !== reveal.id || proof.activationOwnerId !== target?.id
    || !target || !root || root.action !== "play" || !checkpointCard(root.card) || root.card.kind !== "Attack"
    || root.resolutionId !== proof.rootResolutionId || !material || material.cardId !== reveal.card.id
    || material.fromZone !== "DECK" || material.toZone !== "JUDGEMENT"
    || !locations.some(location => location.zone === "DISCARD" && sameJudgementCard(location.card, reveal.card as Card))) return false;
  const success = resolveJudgement(reveal.card, judgementResolutionFor("eight_trigrams")).status === "satisfied";
  const last = events.at(-1);
  if (!last || !players.some(player => player.seat === room.turn_seat && player.alive === 1)) return false;
  if (success) return proof.outcome === "JUDGEMENT_SUCCEEDED_AS_DODGE" && proof.resultingCardKind === "Dodge"
    && presentation.finalStatus === "satisfied" && ["play", "play-struck"].includes(room.phase ?? "")
    && room.pending_json === null && room.causal_envelope_json === null && last.finalResult === true;
  const pending = record(parse<unknown>(room.pending_json, null));
  const attack = record(pending?.continuation);
  const causal = record(pending?.causal);
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(item => item.frameId === causal?.frameId);
  return proof.outcome === "JUDGEMENT_FAILED" && presentation.finalStatus === "unsatisfied"
    && room.phase === "response" && pending?.kind === "response" && pending.actorId === target.id
    && record(pending.requirement)?.kind === "dodge" && Array.isArray(pending.disabledProviderIds)
    && pending.disabledProviderIds.includes("eight_trigrams_dodge") && pending.readyAfterEventId === last.id
    && attack?.kind === "attack" && attack.targetId === target.id && attack.rootEventId === root.id
    && players.some(player => player.id === attack.sourceId && player.seat === room.turn_seat && player.alive === 1)
    && Boolean(envelope && causal && envelope.interactionId === causal.interactionId
      && envelope.activeFrameId === causal.frameId && frame?.stage === "ATTACK_RESPONSE"
      && frame.current.resolvingPlayerId === target.id);
}

/** Read the existing Guo Jia choice without creating a private checkpoint. */
export function readCanonicalJudgementEffectiveWait(snapshot: CanonicalSnapshot): CanonicalPlayerRow | null {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || protocol.control.room_uuid !== room.id || room.write_protocol !== 1 || room.status !== "playing"
    || room.phase !== "response" || room.turn_seat === null || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount !== 0 || snapshot.work.length !== 0 || snapshot.scheduler !== null
    || snapshot.submissions.length !== 0 || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const pending = record(parse<unknown>(room.pending_json, null));
  if (!pending || pending.kind !== "trigger" || pending.event !== "judgement_effective" || typeof pending.actorId !== "string"
    || pending.resolvedEffectIds !== undefined && (!Array.isArray(pending.resolvedEffectIds) || pending.resolvedEffectIds.length !== 0)) return null;
  const actor = players.find(player => player.id === pending.actorId && player.alive === 1
    && player.seat === room.turn_seat && player.hero === "guo-jia");
  if (!actor || !checkpointJudgementContinuation(pending.continuation, actor.id)) return null;
  const continuation = pending.continuation;
  const { judgement, finalCard } = continuation;
  const finalEventId = pending.readyAfterEventId ?? judgement.revealedEventId;
  if (!supportsCanonicalJudgementContinuation(continuation) || judgement.targetId !== actor.id
    || typeof finalEventId !== "string" || !finalEventId || pending.resolutionId !== judgement.resolutionId
    || !checkpointCausal(judgement.causal) || !sameJson(pending.causal, judgement.causal)) return null;
  const causal = judgement.causal!;
  const envelope = parseCausalEnvelope(room.causal_envelope_json);
  const frame = envelope?.frames.find(candidate => candidate.frameId === causal.frameId);
  if (!envelope || envelope.interactionId !== causal.interactionId || envelope.activeFrameId !== causal.frameId
    || frame?.stage !== "JUDGEMENT" || frame.current.currentSourceId !== actor.id
    || frame.current.currentEffect !== judgement.purpose || frame.current.resolvingPlayerId !== actor.id
    || !sameJson(frame.current.currentTargetIds, [actor.id])) return null;
  const witness = readJudgementEffectiveWitness(snapshot, continuation, finalEventId);
  if (!witness || witness.events.find(event => event.id === finalEventId)?.resolutionId !== judgement.resolutionId
    || judgement.resume.kind !== "delayed") return null;
  const delayedCardId = judgement.resume.delayedCard.id;
  if (witness.locations.some(location => location.card.id === finalCard.id || location.card.id === delayedCardId)) return null;
  return actor;
}

/** Read only the exact D101 checkpoint and its physical-card and event witnesses. */
export function readCanonicalJudgementCheckpoint(snapshot: CanonicalSnapshot): JudgementEffectiveCheckpoint | null {
  const { room, protocol, players } = snapshot;
  if (protocol.kind !== "protected" || !isCanonicalControl(protocol.control)
    || protocol.control.lifecycle !== "active" || protocol.control.scheduler_initialized !== 1
    || protocol.control.room_uuid !== room.id || room.write_protocol !== 1 || room.status !== "playing"
    || room.phase !== "resolving" || snapshot.scratchCount !== 0 || snapshot.work.length !== 0
    || snapshot.scheduler !== null || snapshot.submissions.length !== 0 || !judgementRosterIsHumanOrControlledTest(snapshot)) return null;
  const checkpoint = parseJudgementEffectiveCheckpoint(room.pending_json);
  if (!checkpoint || !supportsCanonicalJudgementCheckpoint(checkpoint)
    || checkpoint.roomId !== room.id || checkpoint.turnEpoch !== room.turn_epoch
    || checkpoint.turnSeat !== room.turn_seat || checkpoint.finalEventId !== checkpoint.readyAfterEventId) return null;
  const actor = players.find(player => player.id === checkpoint.actorId && player.alive === 1 && player.hero === "guo-jia");
  if (!actor) return null;
  const witness = readJudgementEffectiveWitness(snapshot, checkpoint.continuation, checkpoint.finalEventId);
  if (!witness) return null;
  const { locations, events } = witness;
  const final = checkpoint.continuation.finalCard;
  const finalLocations = locations.filter(location => location.card.id === final.id);
  const resume = checkpoint.continuation.judgement.resume;
  const delayed = resume.kind === "delayed" ? resume.delayedCard : null;
  const delayedLocations = delayed ? locations.filter(location => location.card.id === delayed.id) : [];
  if (checkpoint.stage === "choice_recorded") {
    if (finalLocations.length || delayedLocations.length) return null;
  } else {
    const destination = checkpoint.destination;
    if (!destination || finalLocations.length !== 1 || !sameJudgementCard(finalLocations[0]!.card, final)
      || finalLocations[0]!.zone !== destination.zone
      || finalLocations[0]!.ownerId !== (destination.zone === "HAND" ? actor.id : null)
      || destination.eventIds.some(id => !events.some(event => event.id === id))) return null;
    if (checkpoint.choice === "obtain") {
      const arrival = events.find(event => event.id === destination.eventIds.at(-1));
      const transfer = record(arrival?.privateHandTransfer);
      if (!transfer || transfer.semantics !== "PRIVATE_PROVEN" || transfer.cardId !== final.id
        || transfer.recipientId !== actor.id || transfer.sourceZone !== "judgement") return null;
    }
    if (checkpoint.stage === "destination_committed" && delayedLocations.length) return null;
    if (checkpoint.stage === "resume_draw") {
      const outcome = checkpoint.delayedOutcome;
      if (!outcome || !delayed || delayedLocations.length !== 1 || !sameJudgementCard(delayedLocations[0]!.card, delayed)
        || delayedLocations[0]!.zone !== outcome.destination.zone || delayedLocations[0]!.ownerId !== outcome.destination.ownerId
        || !events.some(event => event.id === outcome.eventId)) return null;
    }
  }
  return checkpoint;
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function sameCards(left: Card[] | null, right: Card[] | null): boolean {
  return Boolean(left && right && left.length === right.length
    && left.every((card, index) => sameJudgementCard(card, right[index]!)));
}

function logExtends(previous: string | null, next: string): boolean {
  try {
    const before: unknown = JSON.parse(previous ?? "[]");
    const after: unknown = JSON.parse(next);
    if (!Array.isArray(before) || !Array.isArray(after) || after.length > 200
      || !after.every(entry => typeof entry === "string")) return false;
    // appendSequencedLogRecord retains the last 200 entries.
    for (let appended = 1; appended <= Math.min(8, after.length); appended += 1) {
      const retained = after.length - appended;
      if (retained > before.length || after.length < 200 && retained !== before.length) continue;
      if (before.slice(before.length - retained).every((entry, index) => entry === after[index])) return true;
    }
    return false;
  } catch { return false; }
}

/** Bind the recorded choice to the authenticated, existing post-Judgement response. */
export function canonicalJudgementRecordAllowed(snapshot: CanonicalSnapshot, input: CanonicalJudgementRecordInput): boolean {
  const { room, protocol } = snapshot;
  if (protocol.kind !== "protected" || room.phase !== "response" || room.pending_json !== input.expectedPendingJson
    || !room.pending_json) return false;
  const actor = snapshot.players.find(player => player.id === input.actorId && player.token_hash === input.tokenHash);
  const pending = record(parse<unknown>(room.pending_json, null));
  if (!actor || !pending || pending.kind !== "trigger" || pending.event !== "judgement_effective"
    || pending.actorId !== actor.id) return false;
  const checkpoint = readCanonicalJudgementCheckpoint({ ...snapshot,
    room: { ...room, phase: "resolving", pending_json: input.checkpointJson } });
  if (!checkpoint || checkpoint.stage !== "choice_recorded" || checkpoint.actorId !== actor.id) return false;
  const continuation = record(pending.continuation);
  const judgement = record(continuation?.judgement);
  if (!continuation || !judgement || pending.readyAfterEventId !== checkpoint.readyAfterEventId
    && !(pending.readyAfterEventId === undefined && judgement.revealedEventId === checkpoint.readyAfterEventId)) return false;
  const resolutionId = checkpoint.continuation.judgement.resolutionId;
  const originalResolution = judgement.resolutionId;
  if (originalResolution !== undefined && originalResolution !== resolutionId) return false;
  if (originalResolution === undefined) {
    const root = judgementLogRecords(room.log_json)?.find(event => event.id === checkpoint.finalEventId);
    if (root?.resolutionId !== resolutionId) return false;
  }
  return sameJson({ ...continuation, judgement: { ...judgement, resolutionId } }, checkpoint.continuation);
}

/** Verify the exact D101 destination, including the one physical card and appended witnesses. */
export function canonicalJudgementDestinationAllowed(snapshot: CanonicalSnapshot,
  input: CanonicalJudgementDestinationInput): boolean {
  const { room, protocol } = snapshot;
  const checkpoint = readCanonicalJudgementCheckpoint(snapshot);
  if (!checkpoint || checkpoint.stage !== "choice_recorded" || protocol.kind !== "protected"
    || input.actorId !== checkpoint.actorId || input.expectedPendingJson !== room.pending_json
    || input.expectedS !== protocol.control.scheduling_revision || input.expectedP !== protocol.control.projection_revision
    || input.turnEpoch !== room.turn_epoch || input.turnSeat !== room.turn_seat
    || !logExtends(room.log_json, input.logJson)) return false;
  const next = parseJudgementEffectiveCheckpoint(input.checkpointJson);
  if (!next || next.stage !== "destination_committed" || !next.destination
    || !sameJson({ ...checkpoint, stage: "destination_committed", destination: next.destination }, next)) return false;
  const final = checkpoint.continuation.finalCard;
  const actor = snapshot.players.find(player => player.id === input.actorId);
  const hand = cardsInArray(actor?.hand_json ?? null);
  const discard = cardsInArray(room.discard_json);
  const nextDiscard = cardsInArray(input.discardJson);
  const events = judgementLogRecords(input.logJson);
  const oldEvents = judgementLogRecords(room.log_json);
  if (!actor || !hand || !discard || !nextDiscard || !events || !oldEvents) return false;
  const priorIds = new Set(oldEvents.map(event => event.id));
  const added = events.filter(event => !priorIds.has(event.id));
  if (!sameJson(added.map(event => event.id), next.destination.eventIds)) return false;
  if (checkpoint.choice === "obtain") {
    const transfer = record(added.at(-1)?.privateHandTransfer);
    const fact = record(added[0]?.publicFact);
    const outcome = record(fact?.committedOutcome);
    const changes = outcome?.changes;
    return next.destination.zone === "HAND" && added.length === 3 && input.handJson !== null
      && sameCards(cardsInArray(input.handJson), [...hand, final]) && sameCards(nextDiscard, discard)
      && transfer?.semantics === "PRIVATE_PROVEN" && transfer.cardId === final.id
      && transfer.recipientId === actor.id && transfer.sourceZone === "judgement"
      && Array.isArray(changes) && changes.some(change => {
        const item = record(change);
        return item?.kind === "CARD_GAINED" && item.playerId === actor.id && item.amount === 1
          && item.fromZone === "JUDGEMENT" && item.toZone === "HAND";
      });
  }
  return next.destination.zone === "DISCARD" && input.handJson === null
    && added.length === (checkpoint.continuation.judgement.resume.kind === "delayed" ? 2 : 1)
    && sameCards(nextDiscard, [...discard, final]);
}

function sameCardSet(left: Card[], right: Card[]): boolean {
  const byId = new Map(left.map(card => [card.id, card]));
  return byId.size === left.length && left.length === right.length
    && new Set(right.map(card => card.id)).size === right.length
    && right.every(card => { const original = byId.get(card.id); return original && sameJudgementCard(original, card); });
}

/** Check the D101 delayed-card and draw transitions against the persisted card locations. */
export function canonicalJudgementResumeAllowed(snapshot: CanonicalSnapshot, input: CanonicalJudgementResumeInput): boolean {
  const { room, protocol } = snapshot;
  const checkpoint = readCanonicalJudgementCheckpoint(snapshot);
  if (!checkpoint || protocol.kind !== "protected" || input.actorId !== checkpoint.actorId
    || input.expectedPendingJson !== room.pending_json || input.expectedS !== protocol.control.scheduling_revision
    || input.expectedP !== protocol.control.projection_revision || input.turnEpoch !== room.turn_epoch
    || input.turnSeat !== room.turn_seat || !logExtends(room.log_json, input.logJson)
    || input.playerChanges.length > 1) return false;
  const actor = snapshot.players.find(player => player.id === input.actorId);
  const oldDeck = cardsInArray(room.deck_json), oldDiscard = cardsInArray(room.discard_json);
  const deck = cardsInArray(input.deckJson), discard = cardsInArray(input.discardJson);
  if (!actor || !oldDeck || !oldDiscard || !deck || !discard) return false;
  const resume = checkpoint.continuation.judgement.resume;
  if (input.step === "delayed") {
    if (checkpoint.stage !== "destination_committed" || resume.kind !== "delayed"
      || checkpoint.continuation.judgement.purpose === "lightning" && checkpoint.continuation.result === "satisfied"
      || !sameCards(deck, oldDeck)) return false;
    const purpose = checkpoint.continuation.judgement.purpose;
    const delayed = resume.delayedCard;
    let recipient: CanonicalPlayerRow | undefined;
    if (purpose === "lightning") {
      const ordered = snapshot.players.filter(player => player.alive === 1).sort((a, b) => a.seat - b.seat);
      const start = ordered.findIndex(player => player.id === actor.id);
      if (start < 0) return false;
      recipient = [...ordered.slice(start + 1), ...ordered.slice(0, start)].find(player => {
        const cards = cardsInArray(player.judgement_json);
        return cards && !cards.some(card => card.kind === "Lightning");
      });
    } else if (purpose !== "overindulgence" && purpose !== "rations_depleted") return false;
    if (recipient) {
      const change = input.playerChanges[0];
      const previous = cardsInArray(recipient.judgement_json);
      if (!previous || input.playerChanges.length !== 1 || !change || change.playerId !== recipient.id
        || change.handJson !== undefined || !sameCards(cardsInArray(change.judgementJson ?? null), [...previous, delayed])
        || !sameCards(discard, oldDiscard)) return false;
    } else if (input.playerChanges.length || !sameCards(discard, [...oldDiscard, delayed])) return false;
    const skipPlay = resume.resumePhase.includes("skip-play") || purpose === "overindulgence" && checkpoint.continuation.result !== "satisfied";
    const skipDraw = resume.resumePhase.includes("skip-draw") || purpose === "rations_depleted" && checkpoint.continuation.result !== "satisfied";
    const phase = skipPlay && skipDraw ? "draw-skip-play-skip-draw" : skipPlay ? "draw-skip-play" : skipDraw ? "draw-skip-draw" : "draw";
    if (resume.remainingDelayedCards.length) return input.phase === phase && input.pendingJson === null && input.causalEnvelopeJson === null;
    const next = parseJudgementEffectiveCheckpoint(input.pendingJson);
    const outcome = next?.delayedOutcome;
    if (input.phase !== "resolving" || !next || next.stage !== "resume_draw" || !outcome
      || outcome.delayedCardId !== delayed.id || outcome.resumePhase !== phase
      || outcome.destination.zone !== (recipient ? "JUDGEMENT" : "DISCARD")
      || outcome.destination.ownerId !== (recipient?.id ?? null)
      || input.causalEnvelopeJson !== room.causal_envelope_json
      || !judgementLogRecords(input.logJson)?.some(event => event.id === outcome.eventId)) return false;
    return sameJson({ ...checkpoint, stage: "resume_draw", delayedOutcome: outcome }, next);
  }
  if (input.step !== "resume_draw" || checkpoint.stage !== "resume_draw" || !checkpoint.delayedOutcome
    || resume.kind !== "delayed" || resume.remainingDelayedCards.length || input.causalEnvelopeJson !== null) return false;
  const phase = checkpoint.delayedOutcome.resumePhase;
  if (input.phase === "response") {
    const pending = record(parse<unknown>(input.pendingJson, null));
    const continuation = record(pending?.continuation);
    return pending?.kind === "trigger" && pending.event === "draw_phase" && pending.actorId === actor.id
      && continuation?.kind === "draw_phase_event" && continuation.playerId === actor.id && continuation.resumePhase === phase
      && !input.playerChanges.length && sameCards(deck, oldDeck) && sameCards(discard, oldDiscard);
  }
  const expectedPhase = phase.includes("skip-play") ? "discard" : "play";
  if (input.phase !== expectedPhase || input.pendingJson !== null) return false;
  const previousHand = cardsInArray(actor.hand_json);
  if (!previousHand) return false;
  const change = input.playerChanges[0];
  if (change && (change.playerId !== actor.id || change.judgementJson !== undefined || !change.handJson)) return false;
  const nextHand = change ? cardsInArray(change.handJson ?? null) : previousHand;
  if (!nextHand || !sameCards(nextHand.slice(0, previousHand.length), previousHand)) return false;
  const drawn = nextHand.slice(previousHand.length);
  if (drawn.length > 2 || phase.includes("skip-draw") && drawn.length) return false;
  if (phase.includes("skip-draw")) return sameCards(deck, oldDeck) && sameCards(discard, oldDiscard);
  const first = oldDeck.slice(0, Math.min(2, oldDeck.length));
  if (!sameCards(drawn.slice(0, first.length), first)) return false;
  if (oldDeck.length >= 2) return sameCards(deck, oldDeck.slice(2)) && sameCards(discard, oldDiscard) && drawn.length === 2;
  return discard.length === 0 && drawn.length === Math.min(2, oldDeck.length + oldDiscard.length)
    && sameCardSet([...drawn.slice(first.length), ...deck], oldDiscard);
}

export type JudgementCheckpointObligation = {
  kind: "server_immediate";
  operation: "judgement_checkpoint";
  roomUuid: string;
  turnEpoch: number;
  turnSeat: number;
  actorId: string;
  actionRevision: string;
  phase: "resolving";
  observedS: number;
  observedP: number;
  checkpointId: string;
  stage: JudgementEffectiveCheckpoint["stage"] | "cavalry_final" | "purpose" | "ganglie_final";
  checkpointRef: string;
};

export async function classifyCanonicalJudgementCheckpoint(snapshot: CanonicalSnapshot): Promise<JudgementCheckpointObligation | null> {
  const checkpoint = readCanonicalJudgementCheckpoint(snapshot);
  const cavalry = checkpoint ? null : (await import("./judgement-extra")).readCanonicalCavalryFinal(snapshot);
  const { room, protocol } = snapshot;
  const extra = checkpoint || cavalry ? null : (await import("./judgement-extra")).readCanonicalLuoshenPurpose(snapshot);
  const ganglie = checkpoint || cavalry || extra ? null : (await import("./judgement-extra")).readCanonicalGanglieFinal(snapshot);
  if ((!checkpoint && !cavalry && !extra && !ganglie) || protocol.kind !== "protected" || room.turn_seat === null) return null;
  const identity = checkpoint ? { id: checkpoint.id, actorId: checkpoint.actorId, stage: checkpoint.stage }
    : cavalry ? { id: cavalry.checkpoint.id, actorId: cavalry.source.id, stage: "cavalry_final" as const }
    : extra ? { id: extra.checkpoint.id, actorId: extra.actor.id, stage: "purpose" as const }
    : { id: ganglie!.checkpoint.id, actorId: ganglie!.target.id, stage: "ganglie_final" as const };
  const sha = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(text))), byte => byte.toString(16).padStart(2, "0")).join("");
  try {
    const actionRevision = await sha(JSON.stringify([room.pending_json, room.deck_json, room.discard_json,
      room.log_json, room.causal_envelope_json, snapshot.players.map(player => [
        player.id, player.hand_json, player.judgement_json, player.equipment_json, player.hp,
      ])]));
    const checkpointRef = await sha(JSON.stringify(["judgement_checkpoint", room.id, identity.id,
      identity.stage, room.turn_epoch, room.turn_seat, protocol.control.scheduling_revision,
      protocol.control.projection_revision, actionRevision]));
    return { kind: "server_immediate", operation: "judgement_checkpoint", roomUuid: room.id,
      turnEpoch: room.turn_epoch, turnSeat: room.turn_seat, actorId: identity.actorId, actionRevision,
      phase: "resolving", observedS: protocol.control.scheduling_revision,
      observedP: protocol.control.projection_revision, checkpointId: identity.id, stage: identity.stage, checkpointRef };
  } catch { return null; }
}
