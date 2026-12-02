import {
  attackDodgeResponseMatchesRoot,
  attackDodgeResponseProofKey,
  selectAttackDodgeResponseCandidate,
  type AttackDodgeResponseRootIdentity,
} from "../../../game/attack-dodge-response-selection";
import {
  attackDodgeSettlementSupersessionReason,
  type AttackDodgePublicActionEvent,
  type AttackDodgeSettlementHoldIdentity,
  type AttackDodgeSettlementRoomProgress,
} from "../../../game/attack-dodge-settlement-lifecycle";
import { isEntourageDodgeFor } from "../../../game/entourage-presentation";
import { attackDodgeResponseEventMatchesProof } from "../../../game/presentation-v2";
import type { PresentationSnapshotAttackDodgeResponse } from "../../../game/presentation-snapshot";
import type { PendingAttackDodgeTransition } from "../presentation-transition-store";
import type { GameEvent } from "../../room-session/room-contracts";

export type AttackDodgeResponseEvaluation = {
  proof: PresentationSnapshotAttackDodgeResponse;
  rootEvent: GameEvent | null;
  responseEvent: GameEvent | null;
  reasons: string[];
  lifecycleRetirementReason: ReturnType<typeof attackDodgeSettlementSupersessionReason>;
};

export type AttackDodgeResponseCandidate = {
  proof: PresentationSnapshotAttackDodgeResponse;
  rootEvent: Extract<GameEvent, { type: "card" | "cards" }>;
  responseEvent: Extract<GameEvent, { type: "card" }>;
};

export type AttackDodgeRootSerpentProofFact = {
  eventId: string;
  ownerId: string;
  targetId: string | null;
};

type ActiveAttackDodgeSettlementSnapshot = {
  eventId: string;
  proof: PresentationSnapshotAttackDodgeResponse;
  lifecycle: AttackDodgeSettlementHoldIdentity;
  phase: "reading" | "exiting" | "complete";
};

export function projectAttackDodgeResponseCandidates(input: {
  proofs: readonly PresentationSnapshotAttackDodgeResponse[];
  rootSerpentProofFacts: readonly (AttackDodgeRootSerpentProofFact | null)[];
  timeline: readonly GameEvent[];
  publicActionEvents: readonly AttackDodgePublicActionEvent[];
  roomCode: string;
  lifecycleProgress: AttackDodgeSettlementRoomProgress;
}): {
  evaluations: AttackDodgeResponseEvaluation[];
  candidates: AttackDodgeResponseCandidate[];
} {
  const evaluations = input.proofs.map((proof, proofIndex) => {
    const rootEvents = input.timeline.filter((event) => event.id === proof.rootEventId);
    const responseEvents = input.timeline.filter((event) => event.id === proof.responseEventId);
    const rootEvent = rootEvents.length === 1 ? rootEvents[0] : null;
    const responseEvent = responseEvents.length === 1 ? responseEvents[0] : null;
    const reasons: string[] = [];
    if (rootEvents.length !== 1) reasons.push(rootEvents.length === 0 ? "root-event-missing" : "root-event-duplicate");
    if (responseEvents.length !== 1) reasons.push(responseEvents.length === 0 ? "response-event-missing" : "response-event-duplicate");
    const serpentRootProofFact = input.rootSerpentProofFacts[proofIndex];
    if (!rootEvent || (rootEvent.type !== "card" && rootEvent.type !== "cards") || rootEvent.action !== "play") reasons.push("root-event-not-public-card-play");
    else {
      if (rootEvent.presentation === false || rootEvent.privateToPlayerId) reasons.push("root-event-presentation-suppressed");
      const isPhysicalAttack = rootEvent.type === "card"
        && (rootEvent.playedAs === undefined ? rootEvent.card.kind === "Attack" : rootEvent.playedAs === "attack" && rootEvent.card.kind !== "Attack");
      const isProvenSerpentSpearAttack = Boolean(serpentRootProofFact
        && serpentRootProofFact.eventId === rootEvent.id
        && serpentRootProofFact.ownerId === proof.rootSourceId
        && serpentRootProofFact.targetId === proof.targetId);
      if (!isPhysicalAttack && !isProvenSerpentSpearAttack) reasons.push("root-event-not-attack");
      if (rootEvent.resolutionId !== proof.rootResolutionId) reasons.push("root-resolution-mismatch");
    }
    if (!responseEvent || responseEvent.type !== "card" || responseEvent.action !== "play") reasons.push("response-event-not-public-card-play");
    else {
      if (responseEvent.presentation === false) reasons.push("response-event-presentation-suppressed");
      if (!attackDodgeResponseEventMatchesProof(proof, responseEvent)) reasons.push("response-event-physical-semantic-proof-mismatch");
      if (responseEvent.resolutionId !== proof.responseResolutionId) reasons.push("response-resolution-mismatch");
    }
    if (proof.counterRelation !== "BLOCKS_TARGET_EFFECT") reasons.push("counter-relation-mismatch");
    if (proof.responseActorId !== proof.targetId && !isEntourageDodgeFor(proof)) reasons.push("responder-target-mismatch");
    let lifecycleRetirementReason: ReturnType<typeof attackDodgeSettlementSupersessionReason> = null;
    if (reasons.length === 0) {
      const responsePublicAction = input.publicActionEvents.find((event) => event.eventId === proof.responseEventId);
      if (!responsePublicAction) {
        reasons.push("response-event-not-in-public-action-stream");
      } else {
        const hold: AttackDodgeSettlementHoldIdentity = {
          roomCode: input.roomCode,
          phase: "response",
          turnSeat: proof.turnSeatAtCommit ?? null,
          rootEventId: proof.rootEventId,
          responseEventId: proof.responseEventId,
          interactionId: proof.interactionId,
          rootFrameId: proof.rootFrameId,
          sourceId: proof.rootSourceId,
          targetId: proof.targetId,
          publicActionEventIds: input.publicActionEvents
            .filter((event) => event.timelineIndex <= responsePublicAction.timelineIndex)
            .map((event) => event.eventId),
        };
        lifecycleRetirementReason = attackDodgeSettlementSupersessionReason(hold, input.lifecycleProgress);
        if (lifecycleRetirementReason) reasons.push("completed-display-retired:" + lifecycleRetirementReason);
      }
    }
    return { proof, rootEvent, responseEvent, reasons, lifecycleRetirementReason };
  });
  const candidates = evaluations.flatMap(({ proof, rootEvent, responseEvent, reasons }) =>
    reasons.length === 0 && (rootEvent?.type === "card" || rootEvent?.type === "cards") && responseEvent?.type === "card"
      ? [{ proof, rootEvent, responseEvent }]
      : []);
  return { evaluations, candidates };
}

export function projectAttackDodgeResponseDisplaySelection(input: {
  candidates: readonly AttackDodgeResponseCandidate[];
  currentRoot: AttackDodgeResponseRootIdentity | null;
  activeSettlement: ActiveAttackDodgeSettlementSnapshot | null;
  lifecycleProgress: AttackDodgeSettlementRoomProgress;
  pendingTransitions: readonly PendingAttackDodgeTransition[];
  capturedEventIds: ReadonlySet<string>;
  persistedRetiredEventIds: ReadonlySet<string>;
}) {
  const holdSupersessionReason = input.activeSettlement
    ? attackDodgeSettlementSupersessionReason(input.activeSettlement.lifecycle, input.lifecycleProgress)
    : null;
  const holdSuperseded = Boolean(holdSupersessionReason);
  const visibleActiveSettlement = holdSuperseded ? null : input.activeSettlement;
  const responsesForCurrentRoot = input.currentRoot
    ? input.candidates.filter(({ proof }) => attackDodgeResponseMatchesRoot(proof, input.currentRoot!))
    : [];
  const activeSettlementProofKey = visibleActiveSettlement
    ? attackDodgeResponseProofKey(visibleActiveSettlement.proof)
    : null;
  const responsesForActiveSettlement = visibleActiveSettlement
    ? input.candidates.filter(({ proof }) => attackDodgeResponseProofKey(proof) === activeSettlementProofKey)
    : [];
  const newlyObservedProofKeys = input.pendingTransitions.flatMap((transition) => {
    if (transition.kind !== "DODGE_COMMITTED"
      || input.capturedEventIds.has(transition.eventId)
      || input.currentRoot && !attackDodgeResponseMatchesRoot(transition.proof, input.currentRoot)) return [];
    return [transition.proofKey];
  });
  const responseSelection = selectAttackDodgeResponseCandidate(input.candidates, {
    currentRoot: input.currentRoot,
    heldProofKey: visibleActiveSettlement?.phase === "complete" ? null : activeSettlementProofKey,
    newlyObservedProofKeys,
  });
  const candidate = responseSelection.candidate;
  const candidateWasRetired = Boolean(candidate
    && (input.persistedRetiredEventIds.has(candidate.proof.rootEventId)
      || input.persistedRetiredEventIds.has(candidate.proof.responseEventId)));
  const candidateIsSupersededHold = Boolean(holdSuperseded && candidate
    && input.activeSettlement?.eventId === candidate.proof.responseEventId);
  const displayCandidate = candidateIsSupersededHold
    || candidateWasRetired
    || visibleActiveSettlement?.phase === "complete"
      && candidate?.proof.responseEventId === visibleActiveSettlement.eventId
    ? null
    : candidate;
  return {
    holdSupersessionReason,
    holdSuperseded,
    visibleActiveSettlement,
    responsesForCurrentRoot,
    activeSettlementProofKey,
    responsesForActiveSettlement,
    newlyObservedProofKeys,
    responseSelection,
    candidate,
    candidateWasRetired,
    candidateIsSupersededHold,
    displayCandidate,
  };
}

type AttackDodgeResponseDisplayInput = Parameters<typeof projectAttackDodgeResponseCandidates>[0]
  & Omit<Parameters<typeof projectAttackDodgeResponseDisplaySelection>[0], "candidates">;

export function projectAttackDodgeResponseDisplay(input: AttackDodgeResponseDisplayInput) {
  const candidateProjection = projectAttackDodgeResponseCandidates(input);
  const selectionProjection = projectAttackDodgeResponseDisplaySelection({
    candidates: candidateProjection.candidates,
    currentRoot: input.currentRoot,
    activeSettlement: input.activeSettlement,
    lifecycleProgress: input.lifecycleProgress,
    pendingTransitions: input.pendingTransitions,
    capturedEventIds: input.capturedEventIds,
    persistedRetiredEventIds: input.persistedRetiredEventIds,
  });
  return { ...candidateProjection, ...selectionProjection };
}
