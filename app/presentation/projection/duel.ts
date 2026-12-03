import { diaoChanNoticeMatchesEvent } from "../proofs/hero-skill-proofs";
import { eventCards } from "./event-helpers";
import type { Card } from "../../../game/model";
import type {
  PresentationSnapshotDiaoChanSkillNotice,
  PresentationSnapshotDuelExchange,
  PresentationSnapshotLustDuelExchange,
  PresentationSnapshotPublicCardEffect,
} from "../../../game/presentation-snapshot";
import type {
  PresentationDuelAttackResponse,
  PresentationDuelNegationResponse,
  PresentationLustDuelAttackResponse,
} from "../../../game/presentation-v2";
import type { CardEvent, CardGroupEvent, GameEvent } from "../../room-session/room-contracts";

export type PublicPlayerIdentity = { id: string; name: string };

export type DuelSerpentFrameEvidence = {
  eventId: string;
  attackContext: NonNullable<PresentationSnapshotPublicCardEffect["attackContext"]>;
  frame: NonNullable<ReturnType<typeof import("../proofs/equipment-proofs").publicSerpentSpearAttackFrame>>["frame"];
};

export type LustCostFrameProjection = {
  activation: { eventId: string; costEventId: string };
  activationEvent: { resolutionId?: string };
  costEvent: { id: string; resolutionId?: string };
  costCard: Card;
  owner: PublicPlayerIdentity;
  firstParticipant: PublicPlayerIdentity;
  secondParticipant: PublicPlayerIdentity;
  firstActor: PublicPlayerIdentity;
};

export type DuelExchangeResponseCandidate = {
  response: PresentationDuelAttackResponse;
  responseEvent: CardEvent | CardGroupEvent;
  responseActor: PublicPlayerIdentity;
  decisionActor: PublicPlayerIdentity;
  responseTarget: PublicPlayerIdentity;
  cardFaces: Card[];
  serpentFrame?: DuelSerpentFrameEvidence["frame"];
};

export type DuelNegationResponseCandidate = {
  response: PresentationDuelNegationResponse;
  responseEvent: CardEvent;
  responseActor: PublicPlayerIdentity;
};

export type DuelExchangeDisplayCandidate = {
  exchange: PresentationSnapshotDuelExchange;
  rootEvent: CardEvent;
  source: PublicPlayerIdentity;
  target: PublicPlayerIdentity;
  negationResponses: DuelNegationResponseCandidate[];
  responses: DuelExchangeResponseCandidate[];
  response: PresentationDuelAttackResponse | null;
  responseEvent: CardEvent | CardGroupEvent | null;
  responseActor: PublicPlayerIdentity | null;
  decisionActor: PublicPlayerIdentity | null;
  responseTarget: PublicPlayerIdentity | null;
};

export type LustDuelExchangeResponseCandidate = {
  response: PresentationLustDuelAttackResponse;
  responseEvent: GameEvent;
  responseActor: PublicPlayerIdentity;
  responseTarget: PublicPlayerIdentity;
  cardFaces: Card[];
  serpentFrame?: DuelSerpentFrameEvidence["frame"];
};

export type LustDuelExchangeDisplayCandidate = {
  exchange: PresentationSnapshotLustDuelExchange;
  costFrame: LustCostFrameProjection;
  responses: LustDuelExchangeResponseCandidate[];
  settlementNotice: Extract<PresentationSnapshotDiaoChanSkillNotice, {
    effectId: "diao_chan_lust";
    notice: "DUEL_RESULT";
  }> | null;
};

export function projectDuelExchangeDisplayCandidate(input: {
  exchange: PresentationSnapshotDuelExchange | null;
  timeline: readonly GameEvent[];
  players: readonly PublicPlayerIdentity[];
  publicCardEffects: readonly PresentationSnapshotPublicCardEffect[];
  serpentFrames: readonly DuelSerpentFrameEvidence[];
}): DuelExchangeDisplayCandidate | null {
  const exchange = input.exchange;
  if (!exchange || exchange.semantics !== "PROVEN" || exchange.responseCount !== exchange.responses.length
    || exchange.root.cardKind !== "Duel" || exchange.root.sourceId === exchange.root.targetId) return null;
  const rootMatches = input.timeline.filter((event) => event.id === exchange.root.eventId);
  if (rootMatches.length !== 1) return null;
  const rootEvent = rootMatches[0];
  if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.presentation === false
    || rootEvent.playedAs !== undefined || rootEvent.card.kind !== "Duel"
    || rootEvent.resolutionId !== exchange.root.resolutionId) return null;
  const source = input.players.find((player) => player.id === exchange.root.sourceId);
  const target = input.players.find((player) => player.id === exchange.root.targetId);
  if (!source?.name || !target?.name) return null;
  const negationResponses = (exchange.negationResponses ?? []).flatMap((response, index) => {
    if (response.ordinal !== index + 1 || response.relation !== "DUEL_NEGATION"
      || response.interactionId !== exchange.interactionId || response.rootFrameId !== exchange.rootFrameId
      || response.rootEventId !== exchange.root.eventId || response.rootResolutionId !== exchange.root.resolutionId) return [];
    const responseMatches = input.timeline.filter((event) => event.id === response.responseEventId);
    if (responseMatches.length !== 1) return [];
    const responseEvent = responseMatches[0];
    const responseActor = input.players.find((player) => player.id === response.responseActorId);
    if (responseEvent.type !== "card" || responseEvent.action !== "play" || responseEvent.presentation === false
      || typeof responseEvent.privateToPlayerId === "string" || responseEvent.playedAs !== undefined
      || responseEvent.card.kind !== "Negation" || responseEvent.card.id !== response.responseCardId
      || responseEvent.resolutionId !== response.responseResolutionId
      || !responseActor?.name || responseEvent.player !== responseActor.name) return [];
    return [{ response, responseEvent, responseActor }];
  });
  if (negationResponses.length !== (exchange.negationResponses?.length ?? 0)) return null;
  const responses = exchange.responses.flatMap((response, index) => {
    if (response.ordinal !== index + 1 || response.relation !== "DUEL_EXCHANGE"
      || response.rootEventId !== exchange.root.eventId || response.rootResolutionId !== exchange.root.resolutionId
      || response.rootSourceId !== exchange.root.sourceId || response.rootTargetId !== exchange.root.targetId
      || response.responseResolutionId !== exchange.root.resolutionId
      || response.responseCardKind !== "Attack" || response.sourceId !== response.decisionActorId
      || response.sourceId === response.targetId
      || ![exchange.root.sourceId, exchange.root.targetId].includes(response.sourceId)
      || ![exchange.root.sourceId, exchange.root.targetId].includes(response.targetId)) return [];
    const responseMatches = input.timeline.filter((event) => event.id === response.responseEventId);
    if (responseMatches.length !== 1) return [];
    const responseEvent = responseMatches[0];
    const responseCards = eventCards(responseEvent);
    // Duel response proof binds the public event; physical card identity is carried by that matched timeline event.
    const eventProof = responseEvent.type === "card" || responseEvent.type === "cards" ? responseEvent.duelAttackResponse : undefined;
    if ((responseEvent.type !== "card" && responseEvent.type !== "cards") || responseEvent.action !== "play" || responseEvent.presentation === false
      || responseEvent.privateToPlayerId || responseEvent.resolutionId !== response.responseResolutionId
      || responseEvent.actorId !== response.responseActorId || !responseCards.length
      || !eventProof || eventProof.semantics !== "PROVEN" || eventProof.relation !== "DUEL_EXCHANGE"
      || eventProof.interactionId !== exchange.interactionId
      || eventProof.rootFrameId !== exchange.rootFrameId || eventProof.rootEventId !== exchange.root.eventId
      || eventProof.rootResolutionId !== exchange.root.resolutionId
      || eventProof.rootSourceId !== exchange.root.sourceId || eventProof.rootTargetId !== exchange.root.targetId
      || eventProof.ordinal !== response.ordinal || eventProof.sourceId !== response.sourceId
      || eventProof.targetId !== response.targetId || eventProof.decisionActorId !== response.decisionActorId
      || eventProof.responseActorId !== response.responseActorId || eventProof.responseCardKind !== "Attack") return [];
    const responseActor = input.players.find((player) => player.id === response.responseActorId);
    const decisionActor = input.players.find((player) => player.id === response.decisionActorId);
    const responseTarget = input.players.find((player) => player.id === response.targetId);
    if (!responseActor?.name || !decisionActor?.name || !responseTarget?.name || responseEvent.player !== responseActor.name) return [];
    const serpentEvidence = responseEvent.type === "cards"
      ? input.serpentFrames.find((candidate) => candidate.eventId === responseEvent.id) ?? null
      : null;
    const serpentContext = serpentEvidence?.attackContext;
    const serpentFrame = serpentContext?.kind === "DUEL_RESPONSE"
      && serpentContext.interactionId === exchange.interactionId
      && serpentContext.rootFrameId === exchange.rootFrameId
      && serpentContext.rootEventId === exchange.root.eventId
      && serpentContext.rootResolutionId === exchange.root.resolutionId
      && serpentContext.ordinal === response.ordinal
      && serpentContext.semanticActorId === response.decisionActorId
      && serpentContext.targetId === response.targetId
      ? serpentEvidence.frame
      : null;
    const naturalAttack = responseEvent.type === "card" && responseEvent.card.kind === "Attack" && responseEvent.playedAs === undefined;
    const otherConvertedAttack = responseEvent.playedAs?.toLowerCase() === "attack"
      && responseEvent.type === "card"
      && input.publicCardEffects.some((effect) => effect.eventId === responseEvent.id
        && effect.effectClass === "CONVERSION" && effect.effectId !== "serpent_spear_attack"
        && effect.resultingCardKind === "Attack" && effect.activationOwnerId === response.responseActorId
        && effect.targetId === response.targetId && effect.materials.length === responseCards.length
        && effect.materials.every((material, cardIndex) => material.cardId === responseCards[cardIndex]?.id
          && material.ownerId === response.responseActorId && material.toZone === "DISCARD")) === true;
    if (!naturalAttack && !otherConvertedAttack && !serpentFrame) return [];
    return [{ response, responseEvent, responseActor, decisionActor, responseTarget,
      cardFaces: responseCards, ...(serpentFrame ? { serpentFrame } : {}) }];
  });
  if (responses.length !== exchange.responseCount) return null;
  const latest = responses.at(-1) ?? null;
  return {
    exchange, rootEvent, source, target, negationResponses, responses,
    response: latest?.response ?? null,
    responseEvent: latest?.responseEvent ?? null,
    responseActor: latest?.responseActor ?? null,
    decisionActor: latest?.decisionActor ?? null,
    responseTarget: latest?.responseTarget ?? null,
  };
}

export function projectLustDuelExchangeDisplayCandidate(input: {
  exchange: PresentationSnapshotLustDuelExchange | null;
  costFrame: LustCostFrameProjection | null;
  timeline: readonly GameEvent[];
  players: readonly PublicPlayerIdentity[];
  publicCardEffects: readonly PresentationSnapshotPublicCardEffect[];
  diaoChanSkillNotices: readonly PresentationSnapshotDiaoChanSkillNotice[];
  serpentFrames: readonly DuelSerpentFrameEvidence[];
}): LustDuelExchangeDisplayCandidate | null {
  const exchange = input.exchange;
  if (!exchange || exchange.semantics !== "PROVEN" || exchange.responseCount !== exchange.responses.length
    || exchange.root.ownerId === exchange.root.firstParticipantId
    || exchange.root.ownerId === exchange.root.secondParticipantId
    || exchange.root.firstParticipantId === exchange.root.secondParticipantId) return null;
  const costFrame = input.costFrame;
  if (!costFrame || costFrame.activation.eventId !== exchange.root.activationEventId
    || costFrame.activation.costEventId !== exchange.root.costEventId
    || costFrame.costEvent.id !== exchange.root.costEventId || costFrame.costCard.id !== exchange.root.costCardId
    || costFrame.owner.id !== exchange.root.ownerId
    || costFrame.firstParticipant.id !== exchange.root.firstParticipantId
    || costFrame.secondParticipant.id !== exchange.root.secondParticipantId
    || costFrame.firstActor.id !== exchange.root.firstActorId
    || costFrame.activationEvent.resolutionId !== exchange.root.activationResolutionId
    || costFrame.costEvent.resolutionId !== exchange.root.costResolutionId) return null;

  const responses = exchange.responses.flatMap((response, index) => {
    if (response.ordinal !== index + 1 || response.relation !== "LUST_DUEL_EXCHANGE"
      || response.activationEventId !== exchange.root.activationEventId
      || response.activationResolutionId !== exchange.root.activationResolutionId
      || response.costEventId !== exchange.root.costEventId || response.costCardId !== exchange.root.costCardId
      || response.ownerId !== exchange.root.ownerId
      || response.firstParticipantId !== exchange.root.firstParticipantId
      || response.secondParticipantId !== exchange.root.secondParticipantId
      || response.firstActorId !== exchange.root.firstActorId
      || response.responseResolutionId !== exchange.root.activationResolutionId
      || response.responseCardKind !== "Attack" || response.sourceId !== response.decisionActorId
      || response.sourceId === response.targetId
      || ![exchange.root.firstParticipantId, exchange.root.secondParticipantId].includes(response.sourceId)
      || ![exchange.root.firstParticipantId, exchange.root.secondParticipantId].includes(response.targetId)) return [];
    const responseMatches = input.timeline.filter((event) => event.id === response.responseEventId);
    if (responseMatches.length !== 1) return [];
    const responseEvent = responseMatches[0];
    const eventProof = responseEvent.lustDuelAttackResponse;
    const cardFaces = eventCards(responseEvent);
    const eventCardIds = cardFaces.map((card) => card.id);
    const proofMatchesEvent = Boolean(eventProof && eventProof.semantics === "PROVEN"
      && eventProof.relation === "LUST_DUEL_EXCHANGE"
      && eventProof.interactionId === exchange.interactionId && eventProof.rootFrameId === exchange.rootFrameId
      && eventProof.activationEventId === exchange.root.activationEventId
      && eventProof.activationResolutionId === exchange.root.activationResolutionId
      && eventProof.costEventId === exchange.root.costEventId && eventProof.costCardId === exchange.root.costCardId
      && eventProof.ownerId === exchange.root.ownerId
      && eventProof.firstParticipantId === exchange.root.firstParticipantId
      && eventProof.secondParticipantId === exchange.root.secondParticipantId
      && eventProof.firstActorId === exchange.root.firstActorId
      && eventProof.ordinal === response.ordinal && eventProof.sourceId === response.sourceId
      && eventProof.targetId === response.targetId && eventProof.decisionActorId === response.decisionActorId
      && eventProof.responseActorId === response.responseActorId
      && eventProof.responseCardKind === "Attack"
      && eventProof.responseCardIds.length === response.responseCardIds.length
      && eventProof.responseCardIds.every((id, cardIndex) => id === response.responseCardIds[cardIndex]));
    const isPublicPhysicalPlay = (responseEvent.type === "card" || responseEvent.type === "cards")
      && responseEvent.action === "play" && responseEvent.presentation !== false
      && responseEvent.resolutionId === response.responseResolutionId
      && eventCardIds.length === response.responseCardIds.length
      && eventCardIds.every((id, cardIndex) => id === response.responseCardIds[cardIndex]);
    const naturalAttack = isPublicPhysicalPlay && responseEvent.playedAs !== "attack"
      && cardFaces.length > 0 && cardFaces.every((card) => card.kind === "Attack");
    const serpentEvidence = responseEvent.type === "cards"
      ? input.serpentFrames.find((candidate) => candidate.eventId === responseEvent.id) ?? null
      : null;
    const serpentContext = serpentEvidence?.attackContext;
    const serpentFrame = serpentContext?.kind === "LUST_DUEL_RESPONSE"
      && serpentContext.interactionId === exchange.interactionId
      && serpentContext.rootFrameId === exchange.rootFrameId
      && serpentContext.activationEventId === exchange.root.activationEventId
      && serpentContext.activationResolutionId === exchange.root.activationResolutionId
      && serpentContext.costEventId === exchange.root.costEventId
      && serpentContext.costCardId === exchange.root.costCardId
      && serpentContext.ownerId === exchange.root.ownerId
      && serpentContext.firstParticipantId === exchange.root.firstParticipantId
      && serpentContext.secondParticipantId === exchange.root.secondParticipantId
      && serpentContext.firstActorId === exchange.root.firstActorId
      && serpentContext.ordinal === response.ordinal
      && serpentContext.semanticActorId === response.decisionActorId
      && serpentContext.targetId === response.targetId
      ? serpentEvidence.frame
      : null;
    const convertedAttack = isPublicPhysicalPlay && responseEvent.playedAs === "attack"
      && input.publicCardEffects.some((effect) => effect.eventId === responseEvent.id
        && effect.effectClass === "CONVERSION" && effect.resultingCardKind === "Attack"
        && effect.activationOwnerId === response.responseActorId && effect.targetId === response.targetId
        && effect.materials.length === cardFaces.length
        && effect.materials.every((material, cardIndex) => material.cardId === cardFaces[cardIndex]?.id
          && material.ownerId === response.responseActorId && material.toZone === "DISCARD"));
    const noCardAttackNotice = responseEvent.type === "message" && responseEvent.effectNotice === true
      && responseEvent.presentation !== false && response.responseCardIds.length === 0
      && responseEvent.resolutionId === response.responseResolutionId;
    const responseActor = input.players.find((player) => player.id === response.responseActorId);
    const responseTarget = input.players.find((player) => player.id === response.targetId);
    if (!proofMatchesEvent || !responseActor?.name || !responseTarget?.name
      || responseEvent.type !== "message" && (responseEvent.player !== responseActor.name || responseEvent.actorId !== response.responseActorId)
      || !naturalAttack && !convertedAttack && !noCardAttackNotice
      || responseEvent.type === "cards" && !serpentFrame) return [];
    return [{ response, responseEvent, responseActor, responseTarget, cardFaces,
      ...(serpentFrame ? { serpentFrame } : {}) }];
  });
  if (responses.length !== exchange.responseCount) return null;
  let settlementNotice: Extract<PresentationSnapshotDiaoChanSkillNotice, {
    effectId: "diao_chan_lust";
    notice: "DUEL_RESULT";
  }> | null = null;
  if (exchange.settlement) {
    const candidateNotices = input.diaoChanSkillNotices.filter((notice): notice is Extract<PresentationSnapshotDiaoChanSkillNotice, {
      effectId: "diao_chan_lust";
      notice: "DUEL_RESULT";
    }> =>
      notice.effectId === "diao_chan_lust" && notice.notice === "DUEL_RESULT"
      && notice.eventId === exchange.settlement?.eventId);
    const result = candidateNotices.length === 1 ? candidateNotices[0] : null;
    const resultEvents = input.timeline.filter((event) => event.id === exchange.settlement?.eventId);
    const resultEvent = resultEvents.length === 1 ? resultEvents[0] : null;
    if (!result || !resultEvent || resultEvent.type !== "message" || resultEvent.finalResult !== true
      || result.interactionId !== exchange.interactionId || result.rootFrameId !== exchange.rootFrameId
      || result.rootEventId !== exchange.root.activationEventId || result.sourceId !== exchange.root.ownerId
      || result.firstParticipantId !== exchange.root.firstParticipantId
      || result.secondParticipantId !== exchange.root.secondParticipantId
      || result.firstActorId !== exchange.root.firstActorId || result.responseCount !== exchange.responseCount
      || result.settledAt !== exchange.settlement.settledAt
      || result.failedPlayerId !== exchange.settlement.failedPlayerId
      || result.damageSourceId !== exchange.settlement.damageSourceId
      || result.damageAmount !== exchange.settlement.damageAmount || result.outcome !== exchange.settlement.outcome
      || !diaoChanNoticeMatchesEvent(resultEvent.publicDiaoChanNotice, result)) return null;
    settlementNotice = result;
  } else if (exchange.currentParticipantId === null || exchange.decisionActorId === null) return null;
  return { exchange, costFrame, responses, settlementNotice };
}
