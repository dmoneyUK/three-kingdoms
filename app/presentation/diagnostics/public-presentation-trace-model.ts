export type PublicPlayerSeatLookup = ReadonlyMap<string, number>;

export type RoomTraceProjection = Readonly<{
  status: string;
  phase: string;
  turnSeat: number;
  viewerId: string;
}>;

export function buildRoomTraceSection(input: RoomTraceProjection, publicPlayerSeats: PublicPlayerSeatLookup) {
  return {
    status: input.status,
    phase: input.phase,
    turnSeat: input.turnSeat,
    viewerSeat: attackDodgeTraceSeat(input.viewerId, publicPlayerSeats),
  };
}

export type CurrentActionTraceProjection = Readonly<{
  kind?: string | null;
  requirement?: string | null;
  actorId?: string | null;
  deadline?: number | null;
}> | null;

export function buildCurrentActionTraceSection(
  input: CurrentActionTraceProjection,
  viewerId: string,
  publicPlayerSeats: PublicPlayerSeatLookup,
) {
  return {
    kind: input?.kind ?? null,
    requirement: input?.requirement ?? null,
    actorSeat: attackDodgeTraceSeat(input?.actorId, publicPlayerSeats),
    actorIsViewer: input?.actorId === viewerId,
    deadlineAt: input?.deadline ?? null,
  };
}

export type PendingAttackTraceProjection = Readonly<{
  sourceId: string;
  targetId: string;
  deadline?: number | null;
}> | null;

export function buildPendingAttackTraceSection(
  input: PendingAttackTraceProjection,
  publicPlayerSeats: PublicPlayerSeatLookup,
) {
  return input ? {
    sourceSeat: attackDodgeTraceSeat(input.sourceId, publicPlayerSeats),
    targetSeat: attackDodgeTraceSeat(input.targetId, publicPlayerSeats),
    deadlineAt: input.deadline ?? null,
  } : null;
}

export type AttackRootTraceProjection = Readonly<{
  action?: string;
  semantics: string;
  rootEventId: string;
  interactionId: string;
  rootFrameId: string;
  checkpointId: string;
  presentationRevision: number;
  sourceId: string;
  targetId: string;
  cardKind: string;
  physicalCardKind?: string;
  playedAs?: string;
}>;

export function attackDodgeTraceSeat(
  playerId: string | null | undefined,
  publicPlayerSeats: PublicPlayerSeatLookup,
): number | null {
  return playerId ? publicPlayerSeats.get(playerId) ?? null : null;
}

export function summarizeAttackRoot(
  action: AttackRootTraceProjection | null | undefined,
  publicPlayerSeats: PublicPlayerSeatLookup,
) {
  return action?.action === "ATTACK" ? {
    semantics: action.semantics,
    rootEventId: action.rootEventId,
    interactionId: action.interactionId,
    rootFrameId: action.rootFrameId,
    checkpointId: action.checkpointId,
    presentationRevision: action.presentationRevision,
    sourceSeat: attackDodgeTraceSeat(action.sourceId, publicPlayerSeats),
    targetSeat: attackDodgeTraceSeat(action.targetId, publicPlayerSeats),
    cardKind: action.cardKind,
    physicalCardKind: action.physicalCardKind,
    playedAs: action.playedAs ?? null,
  } : null;
}

export type AttackDodgeTimelineTraceProjection = Readonly<{
  eventId: string;
  action: string;
  cardKind: string;
  playedAs: string | null;
  resolutionId: string | null;
  presentation: boolean;
  presented: boolean;
}>;

export type AttackDodgeProofTraceProjection = Readonly<{
  semantics: string;
  rootEventId: string;
  responseEventId: string;
  rootResolutionId: string;
  responseResolutionId: string;
  interactionId: string;
  rootFrameId: string;
  rootSourceId: string;
  targetId: string;
  responseActorId: string;
  counterRelation: string;
}>;

export type GroupRootCardProofTraceProjection = Readonly<{
  semantics: string;
  interactionId: string;
  groupFrameId: string;
  rootEventId: string;
  rootCardId: string;
  sourceId: string;
  cardKind: string;
}>;

type GroupRootCardProofTraceInputs = Readonly<{
  server: GroupRootCardProofTraceProjection | null;
  client: GroupRootCardProofTraceProjection | null;
  settlement: GroupRootCardProofTraceProjection | null;
}>;

function summarizeGroupRootCardProof(proof: GroupRootCardProofTraceProjection | null) {
  return proof ? {
    semantics: proof.semantics,
    interactionId: proof.interactionId,
    groupFrameId: proof.groupFrameId,
    rootFrameId: proof.groupFrameId,
    rootEventId: proof.rootEventId,
    rootCardId: proof.rootCardId,
    sourceId: proof.sourceId,
    cardKind: proof.cardKind,
  } : null;
}

export type PresentationInteractionTraceProjection = Readonly<{
  semantics: string;
  stage: string;
  interactionId: string;
  rootFrameId: string;
  activeFrameId: string;
  checkpointId: string;
  presentationRevision: number;
  sourceId: string | null;
  currentParticipantId: string | null;
  decisionActorId: string | null;
  targetIds: readonly string[];
}>;

export type AttackDodgePresentationTraceInput = Readonly<{
  interaction: PresentationInteractionTraceProjection | null;
  groupRootCardProof: GroupRootCardProofTraceInputs;
  serverRootAction: AttackRootTraceProjection | null;
  clientRootAction: AttackRootTraceProjection | null;
  serverDodgeProofCount: number;
  clientDodgeProofs: readonly AttackDodgeProofTraceProjection[];
  validatedTimelineEvents: readonly AttackDodgeTimelineTraceProjection[];
}>;

export function buildAttackDodgePresentationTraceSection(
  input: AttackDodgePresentationTraceInput,
  publicPlayerSeats: PublicPlayerSeatLookup,
) {
  return {
    interaction: input.interaction ? {
      semantics: input.interaction.semantics,
      stage: input.interaction.stage,
      interactionId: input.interaction.interactionId,
      rootFrameId: input.interaction.rootFrameId,
      activeFrameId: input.interaction.activeFrameId,
      checkpointId: input.interaction.checkpointId,
      presentationRevision: input.interaction.presentationRevision,
      sourceSeat: attackDodgeTraceSeat(input.interaction.sourceId, publicPlayerSeats),
      currentParticipantSeat: attackDodgeTraceSeat(input.interaction.currentParticipantId, publicPlayerSeats),
      decisionActorSeat: attackDodgeTraceSeat(input.interaction.decisionActorId, publicPlayerSeats),
      targetSeats: input.interaction.targetIds.map((playerId) => attackDodgeTraceSeat(playerId, publicPlayerSeats)),
    } : null,
    groupRootCardProof: {
      server: summarizeGroupRootCardProof(input.groupRootCardProof.server),
      client: summarizeGroupRootCardProof(input.groupRootCardProof.client),
      settlement: summarizeGroupRootCardProof(input.groupRootCardProof.settlement),
    },
    serverRootAction: summarizeAttackRoot(input.serverRootAction, publicPlayerSeats),
    clientRootAction: summarizeAttackRoot(input.clientRootAction, publicPlayerSeats),
    serverDodgeProofCount: input.serverDodgeProofCount,
    clientDodgeProofs: input.clientDodgeProofs.map((proof) => ({
      semantics: proof.semantics,
      rootEventId: proof.rootEventId,
      responseEventId: proof.responseEventId,
      rootResolutionId: proof.rootResolutionId,
      responseResolutionId: proof.responseResolutionId,
      interactionId: proof.interactionId,
      rootFrameId: proof.rootFrameId,
      sourceSeat: attackDodgeTraceSeat(proof.rootSourceId, publicPlayerSeats),
      targetSeat: attackDodgeTraceSeat(proof.targetId, publicPlayerSeats),
      responseActorSeat: attackDodgeTraceSeat(proof.responseActorId, publicPlayerSeats),
      relation: proof.counterRelation,
    })),
    validatedTimelineEvents: input.validatedTimelineEvents,
  };
}

export type ProofIdentityTraceProjection = Readonly<{
  rootEventId: string;
  responseEventId: string;
  rootResolutionId: string;
  responseResolutionId: string;
  interactionId: string;
  rootFrameId: string;
}>;

export type ProofEvaluationTraceProjection = ProofIdentityTraceProjection & Readonly<{ semantics: string }>;

export type ProofEvaluationTraceInput = Readonly<{
  count: number;
  validCount: number;
  evaluations: readonly Readonly<{
    proof: ProofEvaluationTraceProjection;
    reasons: readonly string[];
  }>[];
  liveRootMatchCount: number;
  heldSettlementMatchCount: number;
  selectedCandidateReason: string | null;
  newlyObservedResponseEventIds: readonly string[];
  capturedSettlementProof: ProofIdentityTraceProjection | null;
  selectedCandidateIdentity: ProofIdentityTraceProjection | null;
  proofCandidateSelected: boolean;
}>;

function summarizeProofEvaluationIdentity(proof: ProofIdentityTraceProjection | null) {
  return proof ? {
    responseEventId: proof.responseEventId,
    rootEventId: proof.rootEventId,
    rootResolutionId: proof.rootResolutionId,
    responseResolutionId: proof.responseResolutionId,
    interactionId: proof.interactionId,
    rootFrameId: proof.rootFrameId,
  } : null;
}

export function buildProofEvaluationTraceSection(input: ProofEvaluationTraceInput) {
  return {
    count: input.count,
    validCount: input.validCount,
    evaluations: input.evaluations.map(({ proof, reasons }) => ({
      semantics: proof.semantics,
      rootEventId: proof.rootEventId,
      responseEventId: proof.responseEventId,
      rootResolutionId: proof.rootResolutionId,
      responseResolutionId: proof.responseResolutionId,
      interactionId: proof.interactionId,
      rootFrameId: proof.rootFrameId,
      reasons,
    })),
    liveRootMatchCount: input.liveRootMatchCount,
    heldSettlementMatchCount: input.heldSettlementMatchCount,
    selectedCandidateReason: input.selectedCandidateReason,
    newlyObservedResponseEventIds: input.newlyObservedResponseEventIds,
    capturedSettlementProof: summarizeProofEvaluationIdentity(input.capturedSettlementProof),
    selectedCandidateIdentity: summarizeProofEvaluationIdentity(input.selectedCandidateIdentity),
    proofCandidateSelected: input.proofCandidateSelected,
  };
}

export type PublicDisplayResponseTraceProjection = Readonly<{
  eventId: string;
  actorId: string;
  cardFace: Readonly<{ id: string; kind: string }> | null;
}>;

export type PublicCardDisplayActionTraceProjection = Readonly<{
  rootEventId: string;
  cardFace: Readonly<{ id: string; kind: string }> | null;
  sourceId: string;
  targetId: string | null;
  interactionId: string | null;
  rootFrameId: string | null;
  checkpointId: string | null;
  presentationRevision: number | null;
  cardKind: string | null;
  hasMotion: boolean;
  motionType: string | null;
  phaseNotice: string | null;
  response: PublicDisplayResponseTraceProjection | null;
  responses: readonly PublicDisplayResponseTraceProjection[];
  settlement: Readonly<{ eventId: string; outcome: string }> | null;
  responseHistoryEventIds: readonly string[];
}>;

export type PublicPresentationPaceTrace = Readonly<Record<string, unknown>>;

export type PublicCardDisplayTraceInput = Readonly<{
  action: PublicCardDisplayActionTraceProjection | null;
  responseForTrace: PublicDisplayResponseTraceProjection | null;
  publicViewerId: string;
  publicPlayerSeats: PublicPlayerSeatLookup;
  currentParticipantId: string | null;
  semanticStage: string | null;
  groupSettlement: Readonly<{
    activeEventId: string | null;
    pendingEventIds: readonly string[];
    projectedEventIds: readonly string[];
    candidateEventId: string | null;
    timelineFinalEventIds: readonly string[];
  }>;
  enabled: boolean;
  ready: boolean;
  ownsPresentation: boolean;
  journeyOwnership: Readonly<{
    ready: boolean;
    actionKey: string;
    viewerId: string;
    eventIds: readonly string[];
    cardIds: readonly string[];
  }>;
  ownedEventCount: number;
  temporarilyBlockedBy: Readonly<{
    targetPreview: boolean;
    opponentInspection: boolean;
    targetCardPickerModal: boolean;
    expandedOpponent: boolean;
    groupScopePreview: boolean;
  }>;
  foregroundArbitration: PublicPresentationPaceTrace;
}>;

function rendererKindForPublicMotion(motionType: string | null): string {
  if (motionType === "zone-transition") return "public-card-display-zone-transition";
  if (motionType === "attack-dodge") return "attack-dodge-journey";
  if (motionType === "single-target" || motionType === "negation" || motionType === "group-root" || motionType === "lust-cost") {
    return "single-target-journey";
  }
  if (motionType === "duel" || motionType === "lust-duel") return "duel-journey";
  return "no-public-card-renderer";
}

export function buildPublicCardDisplayTraceSection(input: PublicCardDisplayTraceInput) {
  const action = input.action;
  const response = input.responseForTrace;
  return {
    eventId: response?.eventId ?? action?.rootEventId ?? null,
    publicCardId: response?.cardFace?.id ?? action?.cardFace?.id ?? null,
    publicActorId: response?.actorId ?? action?.sourceId ?? null,
    rootEventId: action?.rootEventId ?? null,
    rootCardId: action?.cardFace?.id ?? null,
    actualAuthorId: action?.sourceId ?? null,
    interactionId: action?.interactionId ?? null,
    rootFrameId: action?.rootFrameId ?? null,
    checkpointId: action?.checkpointId ?? null,
    presentationRevision: action?.presentationRevision ?? null,
    candidateRendererKind: rendererKindForPublicMotion(action?.motionType ?? null),
    candidateMotionType: action?.motionType ?? null,
    revealDurationMs: action?.hasMotion ? 4_000 : null,
    moveDurationMs: action?.hasMotion ? 380 : null,
    publicViewerId: input.publicViewerId,
    currentParticipantId: input.currentParticipantId,
    semanticStage: input.semanticStage,
    phaseNotice: action?.phaseNotice ?? null,
    sourceSeat: attackDodgeTraceSeat(action?.sourceId, input.publicPlayerSeats),
    targetSeat: attackDodgeTraceSeat(action?.targetId, input.publicPlayerSeats),
    rootCardKind: action?.cardKind ?? null,
    cardKindForDisplayedEvent: response?.cardFace?.kind ?? action?.cardFace?.kind ?? null,
    responseEvents: action?.responses.map((item) => ({
      eventId: item.eventId,
      publicActorId: item.actorId,
      publicCardId: item.cardFace?.id ?? null,
      cardKind: item.cardFace?.kind ?? null,
    })) ?? [],
    responseEventId: action?.response?.eventId ?? null,
    responseActorSeat: attackDodgeTraceSeat(action?.response?.actorId, input.publicPlayerSeats),
    responseCardFaceKind: action?.response?.cardFace?.kind ?? null,
    settlementOutcome: action?.settlement?.outcome ?? null,
    groupSettlementHandoff: {
      activeEventId: input.groupSettlement.activeEventId,
      pendingEventIds: [...input.groupSettlement.pendingEventIds],
      projectedEventIds: [...input.groupSettlement.projectedEventIds],
      candidateEventId: input.groupSettlement.candidateEventId,
      timelineFinalEventIds: [...input.groupSettlement.timelineFinalEventIds],
    },
    enabled: input.enabled,
    ready: input.ready,
    ownsPresentation: input.ownsPresentation,
    journeyOwnership: {
      ready: input.journeyOwnership.ready,
      actionKey: input.journeyOwnership.actionKey || null,
      viewerMatches: input.journeyOwnership.viewerId === input.publicViewerId,
      eventIds: [...input.journeyOwnership.eventIds],
      cardIds: [...input.journeyOwnership.cardIds],
    },
    responseHistoryEventIds: action?.responseHistoryEventIds ?? [],
    ownedEventCount: input.ownedEventCount,
    temporarilyBlockedBy: input.temporarilyBlockedBy,
    foregroundArbitration: input.foregroundArbitration,
  };
}

export type PublicPresentationTraceHoldInput = Readonly<{
  eventId: string | null;
  phase: string | null;
  remainingMs: number | null;
  superseded: boolean;
  retirementReason: string | null;
  capturedEventCount: number;
  settlementCaptureGate: Readonly<{
    candidateEventId: string | null;
    publicResponseEventId: string | null;
    publicCardDisplayReady: boolean;
    alreadyActive: boolean;
    alreadyCaptured: boolean;
    eligible: boolean;
    rejectionReasons: readonly string[];
  }>;
  resultReadRemainingMs: number | null;
  publicAction: Readonly<{ cardKind: string | null; hasResponse: boolean }> | null;
}>;

export function buildPublicPresentationTraceHoldSection(input: PublicPresentationTraceHoldInput) {
  return {
    eventId: input.eventId ?? null,
    phase: input.phase ?? null,
    remainingMs: input.remainingMs ?? null,
    superseded: input.superseded,
    retirementReason: input.retirementReason,
    capturedEventCount: input.capturedEventCount,
    settlementCaptureGate: {
      candidateEventId: input.settlementCaptureGate.candidateEventId,
      publicResponseEventId: input.settlementCaptureGate.publicResponseEventId,
      publicCardDisplayReady: input.settlementCaptureGate.publicCardDisplayReady,
      alreadyActive: input.settlementCaptureGate.alreadyActive,
      alreadyCaptured: input.settlementCaptureGate.alreadyCaptured,
      eligible: input.settlementCaptureGate.eligible,
      rejectionReasons: input.settlementCaptureGate.rejectionReasons,
    },
    resultReadRemainingMs: input.resultReadRemainingMs,
    activeRootLifecycle: input.publicAction?.cardKind === "Attack" && !input.publicAction.hasResponse
      ? "server-public-attack-root"
      : null,
  };
}

export type PublicPresentationTraceSnapshotSections = Readonly<{
  room: ReturnType<typeof buildRoomTraceSection>;
  currentAction: ReturnType<typeof buildCurrentActionTraceSection>;
  pendingAttack: ReturnType<typeof buildPendingAttackTraceSection>;
  presentation: Readonly<{
    interaction: ReturnType<typeof buildAttackDodgePresentationTraceSection>["interaction"];
    groupRootCardProof: ReturnType<typeof buildAttackDodgePresentationTraceSection>["groupRootCardProof"];
    serverRootAction: ReturnType<typeof summarizeAttackRoot>;
    clientRootAction: ReturnType<typeof summarizeAttackRoot>;
    serverDodgeProofCount: number;
    clientDodgeProofs: ReturnType<typeof buildAttackDodgePresentationTraceSection>["clientDodgeProofs"];
    validatedTimelineEvents: readonly AttackDodgeTimelineTraceProjection[];
  }>;
  proofEvaluation: ReturnType<typeof buildProofEvaluationTraceSection>;
  publicCardDisplay: ReturnType<typeof buildPublicCardDisplayTraceSection>;
  hold: ReturnType<typeof buildPublicPresentationTraceHoldSection>;
}>;

export function assemblePublicPresentationTraceSnapshot(sections: PublicPresentationTraceSnapshotSections) {
  return {
    room: sections.room,
    currentAction: sections.currentAction,
    pendingAttack: sections.pendingAttack,
    presentation: sections.presentation,
    proofEvaluation: sections.proofEvaluation,
    publicCardDisplay: sections.publicCardDisplay,
    hold: sections.hold,
  };
}
