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

export function shouldContinuePendingTurnJourneyDuringTargetPreview(input: Readonly<{
  targetPreviewActive: boolean;
  currentAction?: Readonly<{ kind: string }> | null;
  turnActionAuthorized: boolean;
  triggerActionAuthorized: boolean;
  hasPendingJourneyClaim: boolean;
}>): boolean {
  return input.targetPreviewActive
    && input.currentAction?.kind === "turn"
    && (input.turnActionAuthorized || input.triggerActionAuthorized)
    && input.hasPendingJourneyClaim;
}

export function shouldTemporarilyBlockRootAction(input: Readonly<{
  targetPreviewActive: boolean;
  keepPendingTurnJourneyRunning: boolean;
  opponentInspectionActive: boolean;
  targetCardPickerInModal: boolean;
  skillEffectActionCandidate: boolean;
  expandedOpponent: boolean;
  groupScopePreviewActive: boolean;
}>): boolean {
  return input.targetPreviewActive && !input.keepPendingTurnJourneyRunning
    || input.opponentInspectionActive
    || input.targetCardPickerInModal && !input.skillEffectActionCandidate
    || input.expandedOpponent
    || input.groupScopePreviewActive;
}

export function shouldBlockPublicCardRootAction(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
  reports: readonly NextOperationJourneyReportRecord[];
  targetPreviewActive: boolean;
  currentAction?: Readonly<{ kind: string }> | null;
  turnActionAuthorized: boolean;
  triggerActionAuthorized: boolean;
  opponentInspectionActive: boolean;
  targetCardPickerInModal: boolean;
  skillEffectActionCandidate: boolean;
  expandedOpponent: boolean;
  groupScopePreviewActive: boolean;
}>): boolean {
  const hasPendingJourney = pendingNextOperationJourneyClaimsForAction(input).length > 0;
  const keepPendingTurnJourneyRunning = shouldContinuePendingTurnJourneyDuringTargetPreview({
    targetPreviewActive: input.targetPreviewActive,
    currentAction: input.currentAction,
    turnActionAuthorized: input.turnActionAuthorized,
    triggerActionAuthorized: input.triggerActionAuthorized,
    hasPendingJourneyClaim: hasPendingJourney,
  });
  return shouldTemporarilyBlockRootAction({
    targetPreviewActive: input.targetPreviewActive,
    keepPendingTurnJourneyRunning,
    opponentInspectionActive: input.opponentInspectionActive,
    targetCardPickerInModal: input.targetCardPickerInModal,
    skillEffectActionCandidate: input.skillEffectActionCandidate,
    expandedOpponent: input.expandedOpponent,
    groupScopePreviewActive: input.groupScopePreviewActive,
  });
}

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

function sameJourneyClaim(left: NextOperationJourneyClaim, right: NextOperationJourneyClaim): boolean {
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
}>): NextOperationJourneyClaim {
  const generation = JSON.stringify([
    input.sessionEpoch,
    input.roomCode,
    input.viewerId,
    input.action.rootEventId,
    input.action.key,
    input.action.motion?.scopeKey ?? input.action.rootEventId,
  ]);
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
    && (input.liveClaims.some((claim) => sameJourneyClaim(claim, record.claim))
      || input.retainedEventIds.has(record.claim.eventId)));
  const next = [...keep];
  for (const claim of input.freshClaims) {
    if (!validClaim(claim) || next.some((record) => sameJourneyClaim(record.claim, claim))) continue;
    next.push({ claim, arrived: false });
  }
  return next;
}

/** Only the exact current owner claim can complete its own arrival report. */
export function completeNextOperationJourneyReport(input: Readonly<{
  existing: readonly NextOperationJourneyReportRecord[];
  currentClaims: readonly NextOperationJourneyClaim[];
  report: NextOperationJourneyArrivalReport;
}>): NextOperationJourneyReportRecord[] {
  if (!validClaim(input.report)
    || !input.currentClaims.some((claim) => sameJourneyClaim(claim, input.report))) return [...input.existing];
  let matched = false;
  const next = input.existing.map((record) => {
    if (!sameJourneyClaim(record.claim, input.report)) return record;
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
    const report = input.reports.find((candidate) => sameJourneyClaim(candidate.claim, claim));
    const fresh = input.freshClaims.some((candidate) => sameJourneyClaim(candidate, claim));
    return !report?.arrived && (fresh || report?.arrived === false);
  });
}

export function createNextOperationJourneyClaimsForAction(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
}>): NextOperationJourneyClaim[] {
  const action = input.action;
  if (!action) return [];
  return freshPublicCardJourneyEventIds(action).map((eventId) => createNextOperationJourneyClaim({
    ...input.scope,
    action,
    eventId,
  }));
}

/** Pending fresh claims for the given action without making the caller install a React hook. */
export function pendingNextOperationJourneyClaimsForAction(input: Readonly<{
  scope: NextOperationCommitScope;
  action: JourneyAction | null | undefined;
  reports: readonly NextOperationJourneyReportRecord[];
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
