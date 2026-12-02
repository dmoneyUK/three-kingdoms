import { publicH4CardFaceReference, publicH4Copy } from "../../../game/public-h4-copy.ts";
import type { PresentationCardAcquisitionSettlement } from "../../../game/presentation-v2.ts";
import type { PublicInteractionNarration } from "../../../game/presentation-client.ts";
import type { PrivateStealParticipantResult, GameEvent } from "../../room-session/room-contracts.ts";
import { publicSequenceForEvent } from "./event-helpers.ts";
import type { CardAcquisitionSettlementCandidate } from "./acquisition-types.ts";

export type PrivateAcquisitionParticipantPreExpiry = Readonly<{
  result: PrivateStealParticipantResult;
  action: PresentationCardAcquisitionSettlement;
}>;

export type ViewerScopedPrivateAcquisitionNarration = Readonly<{
  scope: Readonly<{ roomCode: string; viewerId: string; sessionEpoch: number }>;
  narration: PublicInteractionNarration;
}>;

export function privateAcquisitionParticipantBeforeExpiry(input: Readonly<{
  result: PrivateStealParticipantResult | null | undefined;
  candidate: Pick<CardAcquisitionSettlementCandidate, "action" | "journeySettled"> | null;
  viewerSwitchPending: boolean;
  roomCode: string;
  viewerId: string;
}>): PrivateAcquisitionParticipantPreExpiry | null {
  const result = input.result;
  const action = input.candidate?.action;
  if (!result || !action || input.viewerSwitchPending
    || action.acquisitionKind === "STEAL" && !input.candidate?.journeySettled
    || result.roomCode !== input.roomCode || result.viewerId !== input.viewerId
    || result.settlementEventId !== action.eventId || result.rootEventId !== action.rootEventId
    || result.rootResolutionId !== action.rootResolutionId || result.sourceId !== action.sourceId
    || result.targetId !== action.targetId || action.sourceZone !== "hand"
    || (result.acquisitionKind ?? "STEAL") !== action.acquisitionKind
    || result.sourceZone !== "hand" || result.physicalCardId !== result.card.id) return null;
  return { result, action };
}

export function currentPrivateAcquisitionParticipantResult(
  candidate: PrivateAcquisitionParticipantPreExpiry | null,
  now: number | null,
): PrivateStealParticipantResult | null {
  if (!candidate || now === null || now > candidate.result.eligibleUntil
    || candidate.result.role === "TAKER" && (candidate.result.viewerId !== candidate.action.sourceId || !candidate.result.transferId)
    || candidate.result.role === "FORMER_OWNER" && candidate.result.viewerId !== candidate.action.targetId) return null;
  return candidate.result;
}

export function cardAcquisitionNarration(input: Readonly<{
  candidate: CardAcquisitionSettlementCandidate | null;
  privateParticipant: PrivateStealParticipantResult | null;
  scope: Readonly<{ roomCode: string; viewerId: string; sessionEpoch: number }>;
  viewerSwitchPending: boolean;
  currentInteractionEventId: string | null | undefined;
  timeline: readonly GameEvent[];
}>): ViewerScopedPrivateAcquisitionNarration | null {
  const candidate = input.candidate;
  if (!candidate || candidate.action.acquisitionKind !== "RETALIATION"
    || input.currentInteractionEventId !== candidate.action.eventId) return null;
  const { action, source, target } = candidate;
  const participant = input.privateParticipant;
  const participantMatchesCurrentScope = Boolean(participant && !input.viewerSwitchPending
    && participant.roomCode === input.scope.roomCode && participant.viewerId === input.scope.viewerId
    && participant.acquisitionKind === "RETALIATION" && participant.settlementEventId === action.eventId
    && participant.rootEventId === action.rootEventId && participant.rootResolutionId === action.rootResolutionId
    && participant.sourceId === action.sourceId && participant.targetId === action.targetId
    && participant.sourceZone === "hand" && participant.physicalCardId === participant.card.id
    && (participant.role !== "TAKER" || participant.viewerId === action.sourceId && Boolean(participant.transferId))
    && (participant.role !== "FORMER_OWNER" || participant.viewerId === action.targetId));
  const card = action.affectedCardFace
    ?? (participantMatchesCurrentScope ? participant?.card : undefined);
  const copy = publicH4Copy([
    { id: source.id, name: source.name }, " used Retaliation to obtain ",
    publicH4CardFaceReference(card, "a Hand card"),
    " from ", { id: target.id, name: target.name }, ".",
  ]);
  const narration: PublicInteractionNarration = {
    eventId: action.eventId,
    publicSequence: publicSequenceForEvent(input.timeline, action.eventId),
    rootEventId: action.rootEventId,
    interactionId: action.interactionId ?? "",
    rootFrameId: action.rootFrameId ?? "",
    actorId: action.sourceId,
    headline: copy.message,
    headlineSegments: copy.segments,
    compactHeadline: copy.message,
    accessibleLabel: copy.message,
    latestCommittedEventId: action.eventId,
    phase: "FINAL",
  };
  return { scope: input.scope, narration };
}
