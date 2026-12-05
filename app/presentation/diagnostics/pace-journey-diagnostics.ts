import { nextOperationJourneyClaimMatches, type NextOperationJourneyClaim, type NextOperationPresentationObligation } from "../../interaction/next-operation-commit-gate";

type PublicJourneyParkDiagnostic = Readonly<{
  scopeKey: string;
  result: "accepted" | "rejected";
  reason: string;
  ownerKind: string;
  exactRetirementScheduled: boolean;
  journeyReportAccepted: boolean;
}>;

type PaceDiagnosticAction = Readonly<{
  rootEventId: string;
  motion?: Readonly<{ type: string }> | null;
  zoneTransition?: Readonly<{ eventId: string; claimId: string }> | null;
}> | null;

function paceBooleanAttribute(value: boolean): "true" | "false" {
  return value ? "true" : "false";
}

export function derivePaceJourneyDiagnostics(input: Readonly<{
  scope: { roomCode: string; viewerId: string; sessionEpoch: number };
  action: PaceDiagnosticAction;
  pendingClaims: readonly NextOperationJourneyClaim[];
  actionClaims: readonly NextOperationJourneyClaim[];
  currentAction?: Readonly<{ kind: string }> | null;
  selectedCardPresent: boolean;
  activeEvent?: Readonly<{ id: string }> | null;
  queuedEventIds: readonly { id: string }[];
  cursor?: Readonly<{ id: string }> | null;
  obligations: readonly NextOperationPresentationObligation[];
  seenEventIds: ReadonlySet<string>;
  presentedEventIds: ReadonlySet<string>;
  route: Readonly<{ kind: string; reason?: string }> | null;
  targetPreviewRequested: boolean;
  opponentInspectionRequested: boolean;
  expandedOpponentRequested: boolean;
  inspectorDeferred: boolean;
  groupPreviewRequested: boolean;
  targetCardPickerModal: boolean;
  currentJourneyHasPriority: boolean;
  rootActionTemporarilyBlocked: boolean;
  blockerReason: string;
  publicDisplayEnabled: boolean;
  parkScopeKey: string;
  park: PublicJourneyParkDiagnostic;
}>): Readonly<{
  dom: Readonly<Record<string, string>>;
  trace: Readonly<Record<string, unknown>>;
}> {
  const claim = input.pendingClaims[0] ?? null;
  const ownerEventId = claim?.eventId ?? input.action?.zoneTransition?.eventId ?? null;
  const ownerObligations = ownerEventId
    ? input.obligations.filter((obligation) => obligation.eventId === ownerEventId)
    : [];
  const ownerObligationKinds = [...new Set(ownerObligations.map((obligation) => obligation.kind))];
  const currentScopeMatches = Boolean(claim && claim.roomCode === input.scope.roomCode
    && claim.viewerId === input.scope.viewerId && claim.sessionEpoch === input.scope.sessionEpoch);
  const ownerRootMatchesAction = Boolean(claim && input.action?.rootEventId === claim.rootEventId);
  const ownerEventMatchesAction = Boolean(claim && input.actionClaims.some((candidate) => candidate.eventId === claim.eventId));
  const ownerClaimMatchesAction = Boolean(claim
    && input.actionClaims.some((candidate) => nextOperationJourneyClaimMatches(candidate, claim)));
  const ownerGenerationMatchesAction = Boolean(claim
    && input.actionClaims.some((candidate) => candidate.generation === claim.generation));
  const activeEventMatches = Boolean(claim && input.activeEvent?.id === claim.eventId);
  const queuedEventMatches = Boolean(claim && input.queuedEventIds.some((event) => event.id === claim.eventId));
  const cursorEventMatches = Boolean(claim && input.cursor?.id === claim.eventId);
  const fresh = Boolean(claim);
  const seen = Boolean(ownerEventId && input.seenEventIds.has(ownerEventId));
  const retired = Boolean(ownerEventId && input.presentedEventIds.has(ownerEventId));
  const routeStatus = input.route?.kind === "blocked-invalid-proof"
    ? input.route.reason ?? input.route.kind : input.route?.kind ?? "none";
  const inspectorRequested = input.opponentInspectionRequested || input.expandedOpponentRequested;
  const inspectorMounted = inspectorRequested && !input.inspectorDeferred;
  const parkIsCurrent = input.park.scopeKey === input.parkScopeKey;
  const parkResult = parkIsCurrent ? input.park.result : "none";
  const parkReason = parkIsCurrent ? input.park.reason : "none";
  const parkOwnerKind = parkIsCurrent ? input.park.ownerKind : "none";
  const exactRetirementScheduled = Boolean(parkIsCurrent && input.park.exactRetirementScheduled);
  const journeyReportAccepted = Boolean(parkIsCurrent && input.park.journeyReportAccepted);

  return {
    dom: {
      currentActionKind: input.currentAction?.kind ?? "none",
      ownerMotion: input.action?.motion?.type ?? "none",
      ownerClaimPresent: paceBooleanAttribute(Boolean(input.action?.zoneTransition)),
      pendingJourneyCount: String(input.pendingClaims.length),
      pendingObligationCount: String(input.obligations.length),
      ownerObligationKinds: ownerObligationKinds.join("|") || "none",
      ownerCurrentScope: paceBooleanAttribute(currentScopeMatches),
      ownerRootMatch: paceBooleanAttribute(ownerRootMatchesAction),
      ownerEventMatch: paceBooleanAttribute(ownerEventMatchesAction),
      ownerClaimMatch: paceBooleanAttribute(ownerClaimMatchesAction),
      ownerGenerationMatch: paceBooleanAttribute(ownerGenerationMatchesAction),
      ownerActiveEventMatch: paceBooleanAttribute(activeEventMatches),
      ownerQueueEventMatch: paceBooleanAttribute(queuedEventMatches),
      ownerCursorEventMatch: paceBooleanAttribute(cursorEventMatches),
      ownerFresh: paceBooleanAttribute(fresh),
      ownerSeen: paceBooleanAttribute(seen),
      ownerRetired: paceBooleanAttribute(retired || exactRetirementScheduled),
      ownerRouteResult: routeStatus,
      targetPreviewRequested: paceBooleanAttribute(input.targetPreviewRequested),
      inspectorRequested: paceBooleanAttribute(inspectorRequested),
      inspectorDeferred: paceBooleanAttribute(input.inspectorDeferred),
      inspectorMounted: paceBooleanAttribute(inspectorMounted),
      expandedOpponentRequested: paceBooleanAttribute(input.expandedOpponentRequested),
      groupPreviewRequested: paceBooleanAttribute(input.groupPreviewRequested),
      targetCardPickerModal: paceBooleanAttribute(input.targetCardPickerModal),
      foregroundPriority: paceBooleanAttribute(input.currentJourneyHasPriority),
      rootBlocked: paceBooleanAttribute(input.rootActionTemporarilyBlocked),
      rootBlockReason: input.blockerReason,
      publicDisplayEnabled: paceBooleanAttribute(input.publicDisplayEnabled),
      eventReadPending: paceBooleanAttribute(ownerObligations.some((obligation) => obligation.kind === "event-read")),
      journeyArrivalPending: paceBooleanAttribute(ownerObligations.some((obligation) => obligation.kind === "journey-arrival")),
      lastParkResult: parkResult,
      lastParkReason: parkReason,
      lastParkOwner: parkOwnerKind,
      lastParkRetired: paceBooleanAttribute(exactRetirementScheduled),
      lastJourneyReportAccepted: paceBooleanAttribute(journeyReportAccepted),
    },
    trace: {
      pendingJourneyClaimCount: input.pendingClaims.length,
      pendingObligationCount: input.obligations.length,
      pendingOwnerObligationKinds: ownerObligationKinds,
      selectedActionKind: input.currentAction?.kind ?? "none",
      selectedCardPresent: input.selectedCardPresent,
      motion: input.action?.motion?.type ?? "none",
      claimPresent: Boolean(input.action?.zoneTransition),
      currentScopeMatches,
      ownerRootMatchesAction,
      ownerEventMatchesAction,
      ownerClaimMatchesAction,
      ownerGenerationMatchesAction,
      activeEventMatches,
      queuedEventMatches,
      cursorEventMatches,
      fresh,
      seen,
      retired,
      routeStatus,
      targetPreviewRequested: input.targetPreviewRequested,
      inspectorRequested,
      inspectorDeferred: input.inspectorDeferred,
      inspectorMounted,
      expandedOpponentRequested: input.expandedOpponentRequested,
      groupPreviewRequested: input.groupPreviewRequested,
      targetCardPickerModal: input.targetCardPickerModal,
      currentJourneyHasPriority: input.currentJourneyHasPriority,
      rootActionTemporarilyBlocked: input.rootActionTemporarilyBlocked,
      blockerReason: input.blockerReason,
      publicDisplayEnabled: input.publicDisplayEnabled,
      lastParkResult: parkResult,
      lastParkReason: parkReason,
      lastParkOwner: parkOwnerKind,
      exactRetirementScheduled,
      journeyReportAccepted,
    },
  };
}
