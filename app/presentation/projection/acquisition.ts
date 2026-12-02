import { publicH4CardFaceReference } from "../../../game/public-h4-copy.ts";
import type { PresentationCardAcquisitionSettlement } from "../../../game/presentation-v2.ts";
import type { GameEvent } from "../../room-session/room-contracts.ts";
import type { PublicCardDisplayAction } from "../journeys/contracts";
import type {
  CardAcquisitionPublicPlayer,
  CardAcquisitionSettlementActiveSnapshot,
  CardAcquisitionSettlementCandidate,
} from "./acquisition-types.ts";

export function cardAcquisitionSettlementEventMatches(
  event: GameEvent,
  proof: PresentationCardAcquisitionSettlement,
): boolean {
  if (event.type !== "message") return false;
  if (proof.acquisitionKind === "STEAL") {
    const eventProof = event.publicStealSettlement;
    return eventProof?.semantics === proof.semantics && eventProof.rootEventId === proof.rootEventId
      && eventProof.rootResolutionId === proof.rootResolutionId && eventProof.sourceId === proof.sourceId
      && eventProof.targetId === proof.targetId && eventProof.outcome === proof.outcome;
  }
  const eventProof = event.publicCardAcquisitionSettlement;
  return eventProof?.semantics === proof.semantics && eventProof.acquisitionKind === proof.acquisitionKind
    && eventProof.providerId === proof.providerId && eventProof.rootEventId === proof.rootEventId
    && eventProof.rootResolutionId === proof.rootResolutionId && eventProof.interactionId === proof.interactionId
    && eventProof.rootFrameId === proof.rootFrameId && eventProof.sourceId === proof.sourceId
    && eventProof.targetId === proof.targetId && eventProof.outcome === proof.outcome
    && eventProof.sourceZone === proof.sourceZone && eventProof.affectedCardOwnerId === proof.affectedCardOwnerId
    && eventProof.destinationZone === proof.destinationZone && eventProof.destinationOwnerId === proof.destinationOwnerId
    && eventProof.affectedCardFace?.id === proof.affectedCardFace?.id
    && eventProof.affectedCardFace?.kind === proof.affectedCardFace?.kind
    && eventProof.affectedCardFace?.suit === proof.affectedCardFace?.suit
    && eventProof.affectedCardFace?.rank === proof.affectedCardFace?.rank;
}

export function freshCardAcquisitionSettlements(
  events: readonly GameEvent[],
  settlements: readonly PresentationCardAcquisitionSettlement[],
): PresentationCardAcquisitionSettlement[] {
  return events.flatMap((event) => {
    const matches = settlements.filter((proof) => proof.eventId === event.id);
    return matches.length === 1 && cardAcquisitionSettlementEventMatches(event, matches[0]) ? matches : [];
  });
}

export function cardAcquisitionSettlementCandidate(input: Readonly<{
  code: string;
  actionRevision: string | null;
  timeline: readonly GameEvent[];
  players: readonly CardAcquisitionPublicPlayer[];
  settlements: readonly PresentationCardAcquisitionSettlement[];
  active: CardAcquisitionSettlementActiveSnapshot | null;
  liveRootEventId: string | null;
}>): CardAcquisitionSettlementCandidate | null {
  const settlement = input.settlements.find((candidate) => candidate.eventId === input.active?.eventId);
  const expectedOutcome = settlement?.acquisitionKind === "RETALIATION" ? "RETALIATION_RESOLVED" : "STEAL_RESOLVED";
  if (!settlement || settlement.semantics !== "PROVEN" || settlement.outcome !== expectedOutcome
    || input.active?.roomCode !== input.code || input.active.rootEventId !== settlement.rootEventId
    || input.active.actionRevision !== input.actionRevision
    || input.liveRootEventId && input.liveRootEventId !== settlement.rootEventId) return null;
  const rootEvents = input.timeline.filter((event) => event.id === settlement.rootEventId);
  const settlementEvents = input.timeline.filter((event) => event.id === settlement.eventId);
  if (rootEvents.length !== 1 || settlementEvents.length !== 1) return null;
  const rootEvent = rootEvents[0];
  const settlementEvent = settlementEvents[0];
  if (rootEvent.presentation === false || typeof rootEvent.privateToPlayerId === "string"
    || rootEvent.resolutionId !== settlement.rootResolutionId || settlementEvent.type !== "message"
    || settlementEvent.presentation === false || typeof settlementEvent.privateToPlayerId === "string"
    || settlementEvent.importance !== "essential" || settlementEvent.finalResult !== true
    || settlementEvent.resolutionId !== settlement.rootResolutionId) return null;
  if (settlement.acquisitionKind === "STEAL") {
    const eventProof = settlementEvent.publicStealSettlement;
    if (rootEvent.type !== "card" || rootEvent.action !== "play" || rootEvent.card.kind !== "Steal"
      || eventProof?.semantics !== settlement.semantics || eventProof.rootEventId !== settlement.rootEventId
      || eventProof.rootResolutionId !== settlement.rootResolutionId || eventProof.sourceId !== settlement.sourceId
      || eventProof.targetId !== settlement.targetId || eventProof.outcome !== "STEAL_RESOLVED"
      || eventProof.sourceZone !== settlement.sourceZone || eventProof.affectedCardOwnerId !== settlement.affectedCardOwnerId
      || eventProof.destinationZone !== settlement.destinationZone || eventProof.destinationOwnerId !== settlement.destinationOwnerId
      || eventProof.affectedCardFace?.id !== settlement.affectedCardFace?.id
      || eventProof.affectedCardFace?.kind !== settlement.affectedCardFace?.kind
      || eventProof.affectedCardFace?.suit !== settlement.affectedCardFace?.suit
      || eventProof.affectedCardFace?.rank !== settlement.affectedCardFace?.rank) return null;
  } else {
    const eventProof = settlementEvent.publicCardAcquisitionSettlement;
    if (eventProof?.semantics !== settlement.semantics || eventProof.acquisitionKind !== "RETALIATION"
      || eventProof.providerId !== settlement.providerId || eventProof.rootEventId !== settlement.rootEventId
      || eventProof.rootResolutionId !== settlement.rootResolutionId || eventProof.interactionId !== settlement.interactionId
      || eventProof.rootFrameId !== settlement.rootFrameId || eventProof.sourceId !== settlement.sourceId
      || eventProof.targetId !== settlement.targetId || eventProof.outcome !== "RETALIATION_RESOLVED"
      || eventProof.sourceZone !== settlement.sourceZone || eventProof.affectedCardOwnerId !== settlement.affectedCardOwnerId
      || eventProof.destinationZone !== settlement.destinationZone || eventProof.destinationOwnerId !== settlement.destinationOwnerId
      || eventProof.affectedCardFace?.id !== settlement.affectedCardFace?.id
      || eventProof.affectedCardFace?.kind !== settlement.affectedCardFace?.kind
      || eventProof.affectedCardFace?.suit !== settlement.affectedCardFace?.suit
      || eventProof.affectedCardFace?.rank !== settlement.affectedCardFace?.rank
      || !settlement.interactionId || !settlement.rootFrameId) return null;
  }
  const source = input.players.find((player) => player.id === settlement.sourceId);
  const target = input.players.find((player) => player.id === settlement.targetId);
  if (!source?.name || !target?.name || source.id === target.id) return null;
  return {
    action: settlement,
    rootEvent,
    settlementEvent,
    source: { id: source.id, name: source.name },
    target: { id: target.id, name: target.name },
    exiting: input.active.exiting,
    journeySettled: input.active.journeySettled,
    h4VisibleSinceMs: input.active.h4VisibleSinceMs,
  };
}

export function cardAcquisitionDisplayAction(
  candidate: CardAcquisitionSettlementCandidate | null,
  roomCode: string,
  seenEventIds: ReadonlySet<string>,
): PublicCardDisplayAction | null {
  if (!candidate) return null;
  const action = candidate.action;
  if (action.acquisitionKind === "STEAL" && candidate.rootEvent.type !== "card") return null;
  const cardFace = action.acquisitionKind === "STEAL" && candidate.rootEvent.type === "card"
    ? candidate.rootEvent.card : undefined;
  const acquiredFace = action.affectedCardFace;
  const acquiredCardLabel = publicH4CardFaceReference(acquiredFace, "a Hand card");
  const isRetaliation = action.acquisitionKind === "RETALIATION";
  return {
    key: ["card-acquisition-settlement", action.acquisitionKind, action.rootEventId, action.eventId].join(":"),
    rootEventId: action.rootEventId,
    interactionId: action.interactionId,
    rootFrameId: action.rootFrameId,
    sourceId: action.sourceId,
    targetId: action.targetId,
    ...(cardFace ? { cardKind: "Steal" as const, cardFace } : {}),
    cardLabel: isRetaliation ? "RETALIATION" : "STEAL",
    ariaLabel: isRetaliation
      ? `${candidate.source.name} used Retaliation to obtain ${acquiredCardLabel} from ${candidate.target.name}.`
      : `${candidate.source.name} played Steal targeting ${candidate.target.name}`,
    motion: {
      type: "single-target",
      scopeKey: [roomCode, action.rootEventId].join(":"),
      freshEventIds: isRetaliation || seenEventIds.has(action.rootEventId) ? [] : [action.rootEventId],
    },
    settlement: {
      eventId: action.eventId,
      rootResolutionId: action.rootResolutionId,
      outcome: action.outcome,
      exiting: candidate.exiting,
      targetCardMovement: {
        sourceZone: action.sourceZone,
        affectedCardOwnerId: action.affectedCardOwnerId,
        destinationZone: action.destinationZone,
        destinationOwnerId: action.destinationOwnerId,
        ...(action.affectedCardFace ? { affectedCardFace: action.affectedCardFace } : {}),
      },
    },
  };
}
