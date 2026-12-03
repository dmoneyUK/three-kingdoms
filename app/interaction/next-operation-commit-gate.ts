export type NextOperationCommitAction = "play_card" | "serpent_spear_attack" | "trigger" | "end_turn";

export type NextOperationCommitScope = Readonly<{
  roomCode: string;
  viewerId: string;
  sessionEpoch: number;
}>;

export type NextOperationCommitExpectation = Readonly<{
  scope: NextOperationCommitScope;
  actionRevision: string;
  currentActionKey: string;
}>;

export type NextOperationPresentationObligation = Readonly<{
  roomCode: string;
  viewerId: string;
  sessionEpoch: number;
  rootEventId: string;
  eventId: string;
  generation: string;
  claimId: string;
  kind: "event-read" | "journey-arrival" | "settlement-read" | "private-draw-arrival";
}>;

export type NextOperationCommitGate = Readonly<{
  allowed: boolean;
  reason: "ready" | "not-authorized" | "gameplay-request-busy" | "session-scope-stale" | "current-operation-presentation-pending";
  pendingObligationCount: number;
}>;

export type NextOperationJourneyClaim = Readonly<{
  roomCode: string;
  viewerId: string;
  sessionEpoch: number;
  rootEventId: string;
  eventId: string;
  generation: string;
  claimId: string;
}>;

export type NextOperationJourneyArrivalReport = NextOperationJourneyClaim;

export type NextOperationJourneyReportRecord = Readonly<{
  claim: NextOperationJourneyClaim;
  arrived: boolean;
}>;

export type NextOperationJourneyActivationState = Readonly<{ identity: string; generation: number }>;
export type NextOperationJourneyParkLedger = Readonly<{ scopeKey: string; claimKeys: ReadonlySet<string> }>;

export function nextOperationJourneyActivationForIdentity(
  current: NextOperationJourneyActivationState,
  identity: string,
): NextOperationJourneyActivationState {
  return current.identity === identity
    ? current
    : { identity, generation: current.generation + 1 };
}

export function nextOperationJourneyParkLedgerForScope(
  current: NextOperationJourneyParkLedger,
  scopeKey: string,
): NextOperationJourneyParkLedger {
  return current.scopeKey === scopeKey
    ? current
    : { scopeKey, claimKeys: new Set<string>() };
}

type JourneyAction = Readonly<{
  key: string;
  rootEventId: string;
  motion?: Readonly<{
    type: string;
    scopeKey: string;
    freshEventIds?: readonly string[];
    rootFresh?: boolean;
    responseFresh?: boolean;
    deflectionFresh?: boolean;
  }> | null;
  response?: Readonly<{ eventId: string }> | null;
  deflection?: Readonly<{ eventId: string }> | null;
  zoneTransition?: Readonly<{ claimId: string; eventId: string }> | null;
}>;

export type PublicForegroundArbitration = Readonly<{
  pendingJourneyClaims: readonly NextOperationJourneyClaim[];
  currentJourneyHasPriority: boolean;
  deferCentralInspector: boolean;
  rootActionTemporarilyBlocked: boolean;
  blockerReason: "none" | "current-required-journey" | "next-target-preview" | "opponent-inspection"
    | "expanded-opponent" | "group-scope-preview" | "mandatory-target-card-picker";
}>;

/**
 * One typed decision owns both the current public Journey and a competing
 * central Inspector. Only an exact live journey claim plus an authorized
 * ordinary turn grants the narrow preparation-priority exception.
 */
export function derivePublicForegroundArbitration(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
  reports: readonly NextOperationJourneyReportRecord[];
  activationGeneration?: string;
  currentAction: Readonly<{ kind: string }> | null | undefined;
  turnActionAuthorized: boolean;
  triggerActionAuthorized: boolean;
  targetPreviewActive: boolean;
  opponentInspectionRequested: boolean;
  targetCardPickerInModal: boolean;
  skillEffectActionCandidate: boolean;
  expandedOpponent: boolean;
  groupScopePreviewActive: boolean;
}>): PublicForegroundArbitration {
  const pendingJourneyClaims = pendingNextOperationJourneyClaimsForAction({
    scope: input.scope,
    action: input.action,
    reports: input.reports,
    activationGeneration: input.activationGeneration,
  });
  const authorizedTurnPreparation = input.currentAction?.kind === "turn"
    && (input.turnActionAuthorized || input.triggerActionAuthorized);
  const currentJourneyHasPriority = pendingJourneyClaims.length > 0 && authorizedTurnPreparation;
  const mandatoryTargetCardPicker = input.targetCardPickerInModal && !input.skillEffectActionCandidate;
  const inspectorRequested = input.opponentInspectionRequested || input.expandedOpponent;
  const deferCentralInspector = inspectorRequested
    && (currentJourneyHasPriority || mandatoryTargetCardPicker);
  const rootActionTemporarilyBlocked = mandatoryTargetCardPicker || (!currentJourneyHasPriority && (
    input.targetPreviewActive
    || input.opponentInspectionRequested
    || input.expandedOpponent
    || input.groupScopePreviewActive
  ));

  const blockerReason = mandatoryTargetCardPicker ? "mandatory-target-card-picker"
    : currentJourneyHasPriority ? "current-required-journey"
      : input.targetPreviewActive ? "next-target-preview"
        : input.opponentInspectionRequested ? "opponent-inspection"
          : input.expandedOpponent ? "expanded-opponent"
            : input.groupScopePreviewActive ? "group-scope-preview" : "none";
  return {
    pendingJourneyClaims,
    currentJourneyHasPriority,
    deferCentralInspector,
    rootActionTemporarilyBlocked,
    blockerReason,
  };
}

export function nextOperationCommitExpectationMatches(
  expected: NextOperationCommitExpectation,
  current: NextOperationCommitExpectation,
): boolean {
  return expected.scope.roomCode === current.scope.roomCode
    && expected.scope.viewerId === current.scope.viewerId
    && expected.scope.sessionEpoch === current.scope.sessionEpoch
    && expected.actionRevision === current.actionRevision
    && expected.currentActionKey === current.currentActionKey;
}

export function nextOperationJourneyClaimMatches(left: NextOperationJourneyClaim, right: NextOperationJourneyClaim): boolean {
  return left.roomCode === right.roomCode
    && left.viewerId === right.viewerId
    && left.sessionEpoch === right.sessionEpoch
    && left.rootEventId === right.rootEventId
    && left.eventId === right.eventId
    && left.generation === right.generation
    && left.claimId === right.claimId;
}

function validClaim(claim: NextOperationJourneyClaim): boolean {
  return Boolean(claim.roomCode && claim.viewerId && Number.isSafeInteger(claim.sessionEpoch)
    && claim.rootEventId && claim.eventId && claim.generation && claim.claimId);
}

export function deriveNextOperationCommitGate(input: Readonly<{
  scope: NextOperationCommitScope;
  currentActionKind: string | null;
  authorized: boolean;
  networkBusy: boolean;
  sessionScopeMatches: boolean;
  obligations: readonly NextOperationPresentationObligation[];
}>): NextOperationCommitGate {
  if (!input.sessionScopeMatches || !input.scope.roomCode || !input.scope.viewerId) {
    return { allowed: false, reason: "session-scope-stale", pendingObligationCount: 0 };
  }
  if (!input.authorized) return { allowed: false, reason: "not-authorized", pendingObligationCount: 0 };
  if (input.networkBusy) return { allowed: false, reason: "gameplay-request-busy", pendingObligationCount: 0 };

  // Server-authorized continuations/triggers remain on their original path.
  // PACE applies only to independent voluntary turn commits.
  if (input.currentActionKind !== "turn") {
    return { allowed: true, reason: "ready", pendingObligationCount: 0 };
  }

  const pending = new Set(input.obligations.flatMap((obligation) =>
    obligation.roomCode === input.scope.roomCode
      && obligation.viewerId === input.scope.viewerId
      && obligation.sessionEpoch === input.scope.sessionEpoch
      && obligation.rootEventId && obligation.eventId && obligation.generation && obligation.claimId
      ? [`${obligation.kind}\u001f${obligation.rootEventId}\u001f${obligation.eventId}\u001f${obligation.generation}\u001f${obligation.claimId}`]
      : []));
  return pending.size
    ? { allowed: false, reason: "current-operation-presentation-pending", pendingObligationCount: pending.size }
    : { allowed: true, reason: "ready", pendingObligationCount: 0 };
}

/** Rechecks a synchronous gate immediately before the caller's first mutation. */
export async function commitNextOperationIfReady<T>(
  readGate: () => NextOperationCommitGate,
  commit: () => T | Promise<T>,
): Promise<Readonly<{ committed: false; gate: NextOperationCommitGate } | { committed: true; gate: NextOperationCommitGate; value: T }>> {
  const gate = readGate();
  if (!gate.allowed) return { committed: false, gate };
  return { committed: true, gate, value: await commit() };
}

export function freshPublicCardJourneyEventIds(action: JourneyAction | null | undefined): string[] {
  if (!action?.motion) return [];
  if (action.motion.type === "zone-transition") {
    return action.zoneTransition && action.motion.freshEventIds?.includes(action.zoneTransition.eventId)
      ? [action.zoneTransition.eventId]
      : [];
  }
  if (action.motion.type === "attack-dodge") {
    return [
      action.motion.rootFresh ? action.rootEventId : "",
      action.motion.responseFresh ? action.response?.eventId ?? "" : "",
      action.motion.deflectionFresh ? action.deflection?.eventId ?? "" : "",
    ].filter(Boolean);
  }
  return [...new Set(action.motion.freshEventIds ?? [])].filter(Boolean);
}

export function createNextOperationJourneyClaim(input: Readonly<{
  sessionEpoch: number;
  roomCode: string;
  viewerId: string;
  action: JourneyAction;
  eventId: string;
  activationGeneration?: string;
}>): NextOperationJourneyClaim {
  const generationParts: (string | number)[] = [
    input.sessionEpoch,
    input.roomCode,
    input.viewerId,
    input.action.rootEventId,
    input.action.key,
    input.action.motion?.scopeKey ?? input.action.rootEventId,
  ];
  if (input.activationGeneration) generationParts.push(input.activationGeneration);
  const generation = JSON.stringify(generationParts);
  const claimId = input.action.zoneTransition?.eventId === input.eventId
    ? input.action.zoneTransition.claimId
    : JSON.stringify([input.action.motion?.scopeKey ?? input.action.rootEventId, input.eventId]);
  return {
    roomCode: input.roomCode,
    viewerId: input.viewerId,
    sessionEpoch: input.sessionEpoch,
    rootEventId: input.action.rootEventId,
    eventId: input.eventId,
    generation,
    claimId,
  };
}

export function nextOperationForegroundEventObligations(input: Readonly<{
  scope: NextOperationCommitScope;
  events: readonly Readonly<{
    id: string;
    type: string;
    resolutionId?: string;
    publicSequence?: number;
    presentation?: boolean;
    privateToPlayerId?: string;
  }>[];
  committedH4EventIds: ReadonlySet<string>;
  judgementTransitionEventIds?: ReadonlySet<string>;
  presentedEventIds?: ReadonlySet<string>;
}>): NextOperationPresentationObligation[] {
  const required = new Set(requiredForegroundEventIds({
    events: input.events,
    committedH4EventIds: input.committedH4EventIds,
    judgementTransitionEventIds: input.judgementTransitionEventIds,
  }));
  return input.events.flatMap((event) => {
    if (!required.has(event.id) || input.presentedEventIds?.has(event.id)) return [];
    const rootEventId = event.resolutionId || event.id;
    const generation = JSON.stringify([
      input.scope.sessionEpoch,
      input.scope.roomCode,
      input.scope.viewerId,
      rootEventId,
      event.id,
      event.publicSequence ?? null,
    ]);
    return [{
      ...input.scope,
      rootEventId,
      eventId: event.id,
      generation,
      claimId: `foreground:${event.id}`,
      kind: "event-read" as const,
    }];
  });
}

/**
 * Keep only reports still owned by this viewer's live action/event set and
 * register fresh candidates before passive effects can mark them seen.
 */
export function reconcileNextOperationJourneyReports(input: Readonly<{
  existing: readonly NextOperationJourneyReportRecord[];
  liveClaims: readonly NextOperationJourneyClaim[];
  retainedEventIds: ReadonlySet<string>;
  freshClaims: readonly NextOperationJourneyClaim[];
}>): NextOperationJourneyReportRecord[] {
  const keep = input.existing.filter((record) => validClaim(record.claim)
    && (input.liveClaims.some((claim) => nextOperationJourneyClaimMatches(claim, record.claim))
      || input.retainedEventIds.has(record.claim.eventId)));
  const next = [...keep];
  for (const claim of input.freshClaims) {
    if (!validClaim(claim) || next.some((record) => nextOperationJourneyClaimMatches(record.claim, claim))) continue;
    next.push({ claim, arrived: false });
  }
  return next;
}

/** Only the exact current owner claim can complete its own arrival report. */
export function completeNextOperationJourneyReport(input: Readonly<{
  existing: readonly NextOperationJourneyReportRecord[];
  currentClaims: readonly NextOperationJourneyClaim[];
  report: NextOperationJourneyArrivalReport;
  ownerAccepted: boolean;
}>): NextOperationJourneyReportRecord[] {
  if (!input.ownerAccepted || !validClaim(input.report)
    || !input.currentClaims.some((claim) => nextOperationJourneyClaimMatches(claim, input.report))) return [...input.existing];
  let matched = false;
  const next = input.existing.map((record) => {
    if (!nextOperationJourneyClaimMatches(record.claim, input.report)) return record;
    matched = true;
    return record.arrived ? record : { ...record, arrived: true };
  });
  return matched ? next : [...next, { claim: input.report, arrived: true }];
}

export function pendingNextOperationJourneyClaims(input: Readonly<{
  currentClaims: readonly NextOperationJourneyClaim[];
  freshClaims: readonly NextOperationJourneyClaim[];
  reports: readonly NextOperationJourneyReportRecord[];
}>): NextOperationJourneyClaim[] {
  return input.currentClaims.filter((claim) => {
    const report = input.reports.find((candidate) => nextOperationJourneyClaimMatches(candidate.claim, claim));
    const fresh = input.freshClaims.some((candidate) => nextOperationJourneyClaimMatches(candidate, claim));
    return !report?.arrived && (fresh || report?.arrived === false);
  });
}

export function createNextOperationJourneyClaimsForAction(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
  activationGeneration?: string;
}>): NextOperationJourneyClaim[] {
  const action = input.action;
  if (!action) return [];
  return freshPublicCardJourneyEventIds(action).map((eventId) => createNextOperationJourneyClaim({
    ...input.scope,
    action,
    eventId,
    activationGeneration: input.activationGeneration,
  }));
}

/** Pending fresh claims for the given action without making the caller install a React hook. */
export function pendingNextOperationJourneyClaimsForAction(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
  reports: readonly NextOperationJourneyReportRecord[];
  activationGeneration?: string;
}>): NextOperationJourneyClaim[] {
  const claims = createNextOperationJourneyClaimsForAction(input);
  return pendingNextOperationJourneyClaims({ currentClaims: claims, freshClaims: claims, reports: input.reports });
}

export function requiredForegroundEventIds(input: Readonly<{
  events: readonly Readonly<{
    id: string;
    type: string;
    presentation?: boolean;
    privateToPlayerId?: string;
  }> [];
  committedH4EventIds: ReadonlySet<string>;
  judgementTransitionEventIds?: ReadonlySet<string>;
  processedEventIds?: ReadonlySet<string>;
  presentedEventIds?: ReadonlySet<string>;
}>): string[] {
  return [...new Set(input.events.flatMap((event) => {
    if (!event.id || event.presentation === false || event.privateToPlayerId
      || input.processedEventIds?.has(event.id) && !input.judgementTransitionEventIds?.has(event.id)
      || input.presentedEventIds?.has(event.id)) return [];
    const physical = event.type === "card" || event.type === "cards";
    const requiredMessage = event.type === "message"
      && (input.committedH4EventIds.has(event.id) || input.judgementTransitionEventIds?.has(event.id));
    return physical || requiredMessage ? [event.id] : [];
  }))];
}
