import type { BotProgressErrorCode, BotProgressStage, BotSuccessorCompletionReason, BotSuccessorExpectedNextKind } from "./bot-progress";
import type { BotCanonicalActionName } from "./bot-outcome";
import type { BotD1AccessStats } from "./bot-mutation-guard";

export type BotWakeSource = "postwrite" | "cron" | "queue";
export type BotWorkStatus = "pending" | "claimed" | "waiting_for_human" | "consumed" | "unsupported" | "stale" | "failed";
export type BotErrorCode =
  | "unsupported_bot_decision"
  | "revision_changed"
  | "retry_limit"
  | "action_budget_exhausted"
  | "dispatch_error"
  | "dispatch_rejected"
  | "handoff_publish_error";

export type BotSchedulerDiagnosticContext = {
  enabled: boolean;
  /** Sanitized, target-card lifecycle probes; enabled independently from private decision capture. */
  issueDiagnosticsEnabled?: boolean;
  issueDiagnosticEventsLogged?: number;
  privateStagingEnabled?: boolean;
  scriptVersion?: string;
  wakeSource: BotWakeSource;
  maxSuccessfulTransitions?: number;
  successfulTransitionsLogged?: number;
  runtimeTimingEventsLogged?: number;
  runtimeTimingKeys?: Set<string>;
  criticalIssueDiagnosticEventsLogged?: number;
  /** Immutable room UUID used to isolate overlapping Staging smoke rooms. */
  roomId?: string;
  /** Private routing context used only to persist sanitized diagnostics in this room's DO. */
  roomCode?: string;
  persistIssueDiagnostic?: (record: Record<string, unknown>) => Promise<void>;
  /** Bounded D1 access counters for the current Queue ticket. */
  d1Access?: BotD1AccessStats;
  localD1AwaitEvidenceEnabled?: boolean;
  heroSelection?: boolean;
  ticketId?: string;
  generation?: number;
  /** Test-only callers may collect the already-sanitized line instead of writing it. */
  sink?: (line: string, level: "info" | "warn" | "error") => void;
};

export type TargetCardIssueFacts = {
  roomId: string;
  actionRevision: string;
  effect: "burning_bridges" | "steal";
  actorSeat: number;
  targetSeat: number;
};

export type TargetCardIssueEvent = {
  stage: "opened" | "no_target_cards" | "work_created" | "work_scheduled" | "work_claimed" | "dispatch_started"
    | "decision_evaluated" | "dispatch_completed" | "work_consumed" | "settlement_committed"
    | "settlement_rejected" | "successor_scheduled" | "runtime_failure" | "queue_send_started"
    | "queue_published" | "queue_send_failed" | "alarm_fired" | "queue_claimed";
  phase?: "response" | "resolving" | "play";
  result?: "opened" | "selected" | "no_candidates" | "all_candidates_blocked" | "committed" | "stale"
    | "rejected" | "failed" | "scheduled" | "consumed" | "retry" | "no_target_cards";
  nextObligation?: "bot" | "timer" | "human" | "terminal" | "retry" | "failed";
  workStatus?: BotWorkStatus;
  attempt?: number;
  generation?: number;
  availableDelayMs?: number;
  leaseValid?: boolean;
  candidateCounts?: { hand: number; equipment: number; judgement: number };
  eligibleCandidates?: number;
  blockedCandidates?: number;
  selectedZone?: "hand" | "equipment" | "judgement";
  affectedZone?: "hand" | "equipment" | "judgement";
  handCountAfter?: number;
  equipmentCountAfter?: number;
  judgementCountAfter?: number;
  paymentCount?: number;
  discardCount?: number;
  canonicalProofPresent?: boolean;
  errorCode?: BotErrorCode | BotProgressErrorCode;
};

export type BotProgressIssueStage = "harvest_negation_opened" | "harvest_choice_opened" | "harvest_choice_received"
  | "harvest_choice_settled"
  | "work_created" | "work_claimed" | "dispatch_started" | "dispatch_completed" | "cas_committed"
  | "canonical_response" | "cas_rejected" | "work_consumed" | "successor_scheduled" | "terminal_failure" | "idle_mismatch"
  | "completion_probe_failed" | "completion_rejected"
  | "alarm_fired" | "queue_send_started" | "queue_published" | "queue_send_failed" | "queue_send_unknown" | "queue_claimed"
  | "queue_received" | "queue_claim_deferred" | "queue_claim_covered" | "queue_claim_stale"
  | "queue_claim_retry" | "queue_claim_error" | "queue_acknowledged" | "queue_retry_requested"
  | "final_claim_grace" | "transition_work_reconciled"
  | "recovery_started" | "recovery_completed";

export type BotProgressIssueFacts = {
  roomId: string;
  actionRevision?: string;
  interactionId?: string;
  decisionId?: string;
  ticketId?: string;
  effect: "bumper_harvest" | "bot_progress";
  actorSeat?: number;
  sourceSeat?: number;
  participantIndex?: number;
  participantCount?: number;
  availableCount?: number;
};

export type BotProgressIssueEvent = {
  stage: BotProgressIssueStage;
  result?: "opened" | "received" | "committed" | "rejected" | "stale" | "failed" | "scheduled" | "retry" | "consumed" | "idle" | "recovered" | "deferred";
  obligation?: "bot_action" | "human_action" | "timer" | "terminal" | "retry" | "invalid" | "none";
  nextActorSeat?: number;
  deadlineState?: "none" | "negation" | "choice" | "settlement" | "expired";
  choiceDeadlineAt?: number;
  completeAt?: number;
  runtimeState?: "idle" | "scheduled" | "issued" | "running" | "retry_scheduled" | "failed" | "absent";
  workStatus?: BotWorkStatus;
  attempt?: number;
  generation?: number;
  availableDelayMs?: number;
  dueAt?: number;
  alarmAt?: number | null;
  watchdogAt?: number;
  leaseValid?: boolean;
  candidateCount?: number;
  canonicalAction?: BotCanonicalActionName;
  canonicalProofPresent?: boolean;
  blockedReason?: string;
  dispatchHttpStatus?: number;
  dispatchOutcome?: "committed" | "stale" | "waiting_for_human" | "unsupported" | "failed" | "unknown";
  casOutcome?: "committed" | "rejected" | "not_attempted";
  errorCode?: BotErrorCode | BotProgressErrorCode;
  sendOutcome?: "accepted" | "rejected" | "unknown";
  claimDisposition?: "granted" | "deferred" | "covered" | "stale" | "retry" | "error";
  queueDisposition?: "ack" | "retry";
  queueDeliveryAttempt?: number;
  transportAttempts?: number;
  sendAttemptOrdinal?: number;
  sendAttemptPossibleAt?: number;
  sendReceiptCurrentAttempt?: boolean;
  issuedAt?: number;
  lastPublishAcceptedAt?: number | null;
  lastPossiblePublishAt?: number | null;
  finalClaimDeadline?: number | null;
  watchdogReason?: "intent_active" | "intent_expired" | "publish_grace" | "retry_backoff"
    | "final_claim_grace" | "claim_granted" | "send_rejected" | "send_unknown" | "terminal" | "none";
  completionDisposition?: "applied" | "superseded" | "recheck" | "rejected";
  coverage?: "bot_work" | "timer" | "work_missing" | "reconciliation_scheduled" | "human_wait" | "terminal" | "retry" | "genuine_failed" | "unverified";
  roomStampMatched?: boolean;
  expectedNextKind?: BotSuccessorExpectedNextKind;
  expectedObligationKind?: "bot_action" | "human_action" | "timer" | "immediate_checkpoint" | "terminal" | "invalid" | "missing" | null;
  observedPhase?: string | null;
  expectedTimerKind?: string;
  observedTimerKind?: string | null;
  observedTimerPresent?: boolean;
  timerIdentityMatches?: boolean;
  expectedTimerDueAt?: number | null;
  observedTimerDueAt?: number | null;
  snapshotMutationVersion?: number;
  completionMutationVersion?: number;
  finalMutationVersion?: number;
  intentCount?: number;
  reconcileCount?: number;
  completionReason?: BotSuccessorCompletionReason;
  transitionWorkReason?: "human_wait" | "timer_wait" | "room_lease_active" | "work_lease_active"
    | "stale_work_retired" | "canonical_changed" | "unresolved_work";
  transitionPendingCount?: number;
  transitionClaimedCount?: number;
  transitionActiveClaimedCount?: number;
  transitionExpiredClaimedCount?: number;
  transitionRetiredCount?: number;
  priorObligationRef?: string;
  nextObligationRef?: string;
  completionValidationCode?: "result_shape" | "successor_observation" | "legacy_successor_observation"
    | "completed_decision_id" | "next_obligation" | "deferred_result" | "retry_result" | "idle_result"
    | "failed_result" | "unknown_result_kind" | "successor_fence" | "successor_obligation" | "successor_room_stamp"
    | "successor_obligation_keys" | "successor_obligation_identity" | "successor_obligation_revision" | "successor_obligation_pacing";
  /** Important one-off completion evidence uses a separate small cap. */
  critical?: boolean;
};

const BOT_PROGRESS_ISSUE_STAGES = new Set<BotProgressIssueStage>([
  "harvest_negation_opened", "harvest_choice_opened", "harvest_choice_received", "harvest_choice_settled", "work_created", "work_claimed",
  "dispatch_started", "dispatch_completed", "canonical_response", "cas_committed", "cas_rejected", "work_consumed", "successor_scheduled",
  "terminal_failure", "idle_mismatch", "alarm_fired", "queue_send_started", "queue_published", "queue_send_failed",
  "queue_claimed", "queue_send_unknown", "recovery_started", "recovery_completed", "completion_probe_failed", "completion_rejected",
  "queue_received", "queue_claim_deferred", "queue_claim_covered", "queue_claim_stale", "queue_claim_retry",
  "queue_claim_error", "queue_acknowledged", "queue_retry_requested", "final_claim_grace", "transition_work_reconciled",
]);

const TARGET_CARD_ISSUE_STAGES = new Set<TargetCardIssueEvent["stage"]>([
  "opened", "no_target_cards", "work_created", "work_scheduled", "work_claimed", "dispatch_started",
  "decision_evaluated", "dispatch_completed", "work_consumed", "settlement_committed",
  "settlement_rejected", "successor_scheduled", "runtime_failure", "queue_send_started",
  "queue_published", "queue_send_failed", "alarm_fired", "queue_claimed",
]);

export type BotRuntimeTimingStage = "work_schedule" | "alarm_entry" | "alarm_retry_entry"
  | "queue_send_start" | "queue_send_call" | "queue_send_end" | "queue_send_failed" | "queue_send_unknown" | "queue_receive" | "claim"
  | "dispatch_start" | "dispatch_end" | "hero_auth" | "hero_auth_nested" | "hero_auth_cache"
  | "hero_selection_started" | "hero_human_commit" | "hero_route_reads" | "hero_lease_renewal" | "hero_decision"
  | "hero_canonical_write" | "begin_match" | "work_consumed" | "successor_schedule" | "do_completion" | "next_schedule";

type BotRuntimeTimingEvent = {
  event: "bot_runtime_timing";
  roomCode: string;
  decisionId: string;
  stage: BotRuntimeTimingStage;
  elapsedMs: number;
  atMs?: number;
  createdAtMs?: number;
  availableAtMs?: number;
  dueAtMs?: number;
  sendCallStartedAtMs?: number;
  ticketId?: string;
  generation?: number;
  attempt?: number;
  actorSeat?: number;
  readCount?: number;
  cacheHit?: boolean;
  heroSelection?: boolean;
};

type BotWorkTransitionEvent = {
  event: "bot_work_transition";
  roomCode: string;
  decisionId: string;
  previousStatus: BotWorkStatus;
  nextStatus: BotWorkStatus;
  errorCode?: BotErrorCode;
  attempts: number;
  elapsedMs?: number;
};

type BotSchedulerErrorEvent = {
  event: "bot_scheduler_error";
  errorCode: "scheduler_rejected";
};

type BotHandoffFailureEvent = {
  event: "bot_handoff_failure";
  roomCode: string;
  decisionId: string;
  attempts: number;
};

type BotSchedulerSummaryEvent = {
  event: "bot_scheduler_summary";
  roomsConsidered: number;
  roomsLocked: number;
  steps: number;
  consumed: number;
  unsupported: number;
  stale: number;
  failed: number;
  retries: number;
};

type BotProgressFailureEvent = {
  event: "bot_progress_failure";
  roomCode: string;
  stage: BotProgressStage;
  code: BotProgressErrorCode;
  httpStatus?: number;
};

export type BotDiagnosticEvent = BotWorkTransitionEvent | BotSchedulerErrorEvent | BotHandoffFailureEvent | BotSchedulerSummaryEvent | BotProgressFailureEvent | BotRuntimeTimingEvent;

export type BotDecisionDiagnosticContext = {
  enabled: boolean;
  privateStagingEnabled: boolean;
  scriptVersion?: string;
  wakeSource?: BotWakeSource;
  sink?: (line: string, level: "info" | "warn" | "error") => void;
};

export type BotDecisionCard = { cardId: string; canonicalKind: string; canonicalName: string; suit: string; rank: string };
export type BotDecisionOption = {
  providerId: string;
  satisfies: string;
  activation: string;
  selection: { min: number; max: number; eligibleCardIds: string[] } | null;
  playedAs?: string;
};

export type BotDecisionContextEvent = {
  event: "bot_decision_context";
  roomCode: string;
  decisionId: string;
  actionRevision: string;
  botSeat: number;
  hero: string | null;
  role: string | null;
  hp: number | null;
  maxHp: number | null;
  phase: string | null;
  pendingKind: string | null;
  hand: BotDecisionCard[];
  equipment: BotDecisionCard[];
  activeSkills: string[];
  response?: {
    continuationKind: string;
    requirement: string;
    requiredCount: number;
    attackOrigin: string | null;
    sourceSeat: number | null;
    targetSeat: number | null;
    attackCardKind: string | null;
    attackCardSuit: string | null;
    attackCardRank: string | null;
  };
};

export type BotDecisionEvaluationEvent = {
  event: "bot_decision_evaluation";
  roomCode: string;
  decisionId: string;
  actionRevision: string;
  botSeat: number;
  hero: string | null;
  role: string | null;
  phase: string | null;
  pendingKind: string | null;
  decisionPath: string;
  options: BotDecisionOption[];
  selectedAction: string | null;
  cause: string;
};

export type BotDecisionResultEvent = {
  event: "bot_decision_result";
  roomCode: string;
  decisionId: string;
  actionRevision: string;
  botSeat: number;
  hero: string | null;
  role: string | null;
  decisionPath: string;
  selectedAction: string | null;
  cause: string;
  httpStatus: number;
  canonicalOutcome: string;
  mutationCommitted: boolean;
  before: { hp: number | null; hand: BotDecisionCard[]; phase: string | null; pendingKind: string | null };
  after: { hp: number | null; hand: BotDecisionCard[]; phase: string | null; pendingKind: string | null };
  workStatus: string | null;
  workErrorCode: string | null;
  attempts: number | null;
  elapsedMs: number;
};

export type BotDiagnosticIncompleteEvent = {
  event: "diagnostic_incomplete";
  roomCode: string;
  decisionId: string;
  actionRevision: string;
  botSeat: number;
  hero: string | null;
  role: string | null;
  decisionPath: string;
  expectedHandCount: number;
  loggedHandCount: number;
  missingFields: string[];
};

export type BotDispatchFailureEvent = {
  event: "bot_dispatch_failure";
  roomCode: string;
  decisionId: string;
  phase: string | null;
  pendingKind: string | null;
  decisionPath: string;
  selectedAction: string | null;
  cause: string;
  httpStatus: number;
};

export type BotDecisionDiagnosticEvent = BotDecisionContextEvent | BotDecisionEvaluationEvent | BotDecisionResultEvent | BotDiagnosticIncompleteEvent | BotDispatchFailureEvent;

export type BotSchedulerOutcome = {
  roomsConsidered: number;
  roomsLocked: number;
  steps: number;
  consumed: number;
  unsupported: number;
  stale: number;
  failed: number;
  retries: number;
};

const BOT_DIAGNOSTIC_VERSION = 1;
const STATUSES = new Set<BotWorkStatus>([
  "pending", "claimed", "waiting_for_human", "consumed", "unsupported", "stale", "failed",
]);
const ERROR_CODES = new Set<BotErrorCode>([
  "unsupported_bot_decision", "revision_changed", "retry_limit", "action_budget_exhausted", "dispatch_error", "dispatch_rejected", "handoff_publish_error",
]);
const SAFE_PROGRESS_ERRORS = new Set<string>([
  ...ERROR_CODES,
  "mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch", "d1_unavailable",
  "work_missing", "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed",
  "transport_exhausted", "claim_timeout", "lease_fence_rejected", "invalid_completion", "unknown_resolving_checkpoint",
  "malformed_result", "successor_reconcile_exhausted",
  "unowned_active_state", "canonical_checkpoint_no_progress", "canonical_timer_no_progress", "obligation_missing",
]);
const SAFE_CANONICAL_ACTIONS = new Set<BotCanonicalActionName>([
  "choose_hero", "draw", "play_card", "serpent_spear_attack", "discard_cards", "end_turn",
  "decline_response", "decline_trigger", "skip_rescue", "respond", "choose_harvest",
  "choose_target_card", "choose_borrowed_sword_target", "trigger",
]);
const RUNTIME_TIMING_STAGES = new Set<BotRuntimeTimingStage>([
  "work_schedule", "alarm_entry", "alarm_retry_entry", "queue_send_start", "queue_send_call", "queue_send_end", "queue_send_failed", "queue_send_unknown", "queue_receive", "claim",
  "dispatch_start", "dispatch_end", "hero_auth", "hero_auth_nested", "hero_auth_cache", "hero_route_reads",
  "hero_selection_started", "hero_human_commit", "hero_lease_renewal", "hero_decision",
  "hero_canonical_write", "begin_match", "work_consumed", "successor_schedule", "do_completion", "next_schedule",
]);

export function isBotWorkStatus(value: string): value is BotWorkStatus {
  return STATUSES.has(value as BotWorkStatus);
}

function boundedCount(value: number, maximum: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(maximum, Math.floor(value))) : 0;
}

function boundedTimestamp(value: number | undefined) {
  return value === undefined || !Number.isSafeInteger(value) || value < 0 ? undefined : value;
}

function safeTicketId(value: string | undefined) {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null;
}

function safeRoomCode(value: string) {
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9]{1,5}$/.test(code) ? code : null;
}

function safeDecisionId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value.toLowerCase() : null;
}

function writeLine(context: BotSchedulerDiagnosticContext, line: string, level: "info" | "warn" | "error") {
  try {
    if (context.sink) context.sink(line, level);
    else console[level](line);
  } catch {
    // Diagnostics must never affect a committed game action or client response.
  }
}

function writeRuntimeTimingLine(context: BotSchedulerDiagnosticContext, line: string) {
  try {
    if (context.sink) context.sink(line, "info");
    else console.log(line);
  } catch {
    // Timing diagnostics must never affect a committed game action or response.
  }
}

function isSeat(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 3;
}

function safeReferenceInput(value: string, pattern: RegExp) {
  return value.length <= 2048 && pattern.test(value);
}

/** Rebuild the persisted/downloadable record from a strict allowlist. */
export function sanitizePersistedTargetCardIssueDiagnostic(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.component !== "bot_game_issue" || record.schemaVersion !== 1 || record.event !== "target_card_lifecycle"
    || typeof record.eventTimeUtc !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.eventTimeUtc)
    || !Number.isFinite(Date.parse(record.eventTimeUtc))
    || typeof record.scriptVersion !== "string" || record.scriptVersion.length > 100
    || !/^[A-Za-z0-9._:-]+$/.test(record.scriptVersion)
    || typeof record.gameRef !== "string" || !/^[0-9a-f]{32}$/.test(record.gameRef)
    || typeof record.operationRef !== "string" || !/^[0-9a-f]{32}$/.test(record.operationRef)
    || typeof record.stage !== "string" || !TARGET_CARD_ISSUE_STAGES.has(record.stage as TargetCardIssueEvent["stage"])
    || record.effect !== "burning_bridges" && record.effect !== "steal"
    || typeof record.actorSeat !== "number" || !Number.isInteger(record.actorSeat) || record.actorSeat < 0 || record.actorSeat > 3
    || typeof record.targetSeat !== "number" || !Number.isInteger(record.targetSeat) || record.targetSeat < 0 || record.targetSeat > 3) return null;

  const output: Record<string, unknown> = {
    component: "bot_game_issue", schemaVersion: 1, event: "target_card_lifecycle",
    eventTimeUtc: record.eventTimeUtc, scriptVersion: record.scriptVersion,
    gameRef: record.gameRef, operationRef: record.operationRef, stage: record.stage,
    effect: record.effect, actorSeat: record.actorSeat, targetSeat: record.targetSeat,
  };
  if (record.wakeSource === "postwrite" || record.wakeSource === "queue" || record.wakeSource === "cron") output.wakeSource = record.wakeSource;
  if (record.phase === "response" || record.phase === "resolving" || record.phase === "play") output.phase = record.phase;
  if (["opened", "selected", "no_candidates", "all_candidates_blocked", "committed", "stale", "rejected", "failed", "scheduled", "consumed", "retry", "no_target_cards"].includes(String(record.result))) output.result = record.result;
  if (["bot", "timer", "human", "terminal", "retry", "failed"].includes(String(record.nextObligation))) output.nextObligation = record.nextObligation;
  if (typeof record.workStatus === "string" && STATUSES.has(record.workStatus as BotWorkStatus)) output.workStatus = record.workStatus;
  const boundedIntegerFields: Record<string, number> = {
    attempt: 3, generation: 1_000_000, availableDelayMs: 120_000, eligibleCandidates: 132,
    blockedCandidates: 132, handCountAfter: 108, equipmentCountAfter: 8, judgementCountAfter: 16,
    paymentCount: 8, discardCount: 16,
  };
  for (const [key, max] of Object.entries(boundedIntegerFields)) {
    const field = record[key];
    if (typeof field === "number" && Number.isInteger(field) && field >= 0 && field <= max) output[key] = field;
  }
  if (typeof record.leaseValid === "boolean") output.leaseValid = record.leaseValid;
  if (typeof record.canonicalProofPresent === "boolean") output.canonicalProofPresent = record.canonicalProofPresent;
  if (record.candidateCounts && typeof record.candidateCounts === "object" && !Array.isArray(record.candidateCounts)) {
    const counts = record.candidateCounts as Record<string, unknown>;
    const validCount = (value: unknown, max: number) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;
    if (validCount(counts.hand, 108) && validCount(counts.equipment, 8) && validCount(counts.judgement, 16)) {
      output.candidateCounts = { hand: counts.hand, equipment: counts.equipment, judgement: counts.judgement };
      output.candidateCount = (counts.hand as number) + (counts.equipment as number) + (counts.judgement as number);
    }
  }
  if (record.selectedZone === "hand" || record.selectedZone === "equipment" || record.selectedZone === "judgement") output.selectedZone = record.selectedZone;
  if (record.affectedZone === "hand" || record.affectedZone === "equipment" || record.affectedZone === "judgement") output.affectedZone = record.affectedZone;
  if (typeof record.errorCode === "string" && /^[a-z_]{1,64}$/.test(record.errorCode)) output.errorCode = record.errorCode;
  return JSON.stringify(output).length <= 4096 ? output : null;
}

/** New shared-runtime records are versioned separately; legacy target-card records remain byte-compatible. */
export function sanitizePersistedBotProgressIssueDiagnostic(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.component !== "bot_game_issue" || record.schemaVersion !== 2 || record.event !== "bot_progress_lifecycle"
    || typeof record.eventTimeUtc !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.eventTimeUtc)
    || !Number.isFinite(Date.parse(record.eventTimeUtc))
    || typeof record.scriptVersion !== "string" || record.scriptVersion.length > 100
    || !/^[A-Za-z0-9._:-]+$/.test(record.scriptVersion)
    || typeof record.gameRef !== "string" || !/^[0-9a-f]{32}$/.test(record.gameRef)
    || typeof record.operationRef !== "string" || !/^[0-9a-f]{32}$/.test(record.operationRef)
    || typeof record.eventKey !== "string" || !/^[0-9a-f]{32}$/.test(record.eventKey)
    || typeof record.effect !== "string" || !["bumper_harvest", "bot_progress"].includes(record.effect)
    || typeof record.stage !== "string" || !BOT_PROGRESS_ISSUE_STAGES.has(record.stage as BotProgressIssueStage)) return null;

  const output: Record<string, unknown> = {
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: record.eventTimeUtc, scriptVersion: record.scriptVersion,
    gameRef: record.gameRef, operationRef: record.operationRef, eventKey: record.eventKey,
    effect: record.effect, stage: record.stage,
  };
  for (const ref of ["revisionRef", "interactionRef", "decisionRef", "ticketRef"] as const) {
    if (typeof record[ref] === "string" && /^[0-9a-f]{32}$/.test(record[ref] as string)) output[ref] = record[ref];
  }
  for (const [field, maximum] of Object.entries({ actorSeat: 3, sourceSeat: 3, nextActorSeat: 3,
    participantIndex: 4, participantCount: 4, availableCount: 4, attempt: 3, generation: 1_000_000,
    candidateCount: 132, availableDelayMs: 120_000 })) {
    const candidate = record[field];
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= maximum) output[field] = candidate;
  }
  for (const field of ["choiceDeadlineAt", "completeAt", "dueAt", "alarmAt", "watchdogAt"] as const) {
    const candidate = record[field];
    if (candidate === null && field === "alarmAt") output[field] = null;
    else if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0) output[field] = candidate;
  }
  for (const field of ["issuedAt", "lastPublishAcceptedAt", "lastPossiblePublishAt", "finalClaimDeadline"] as const) {
    const candidate = record[field];
    if (candidate === null) output[field] = null;
    else if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0) output[field] = candidate;
  }
  if (["accepted", "rejected", "unknown"].includes(String(record.sendOutcome))) output.sendOutcome = record.sendOutcome;
  if (["granted", "deferred", "covered", "stale", "retry", "error"].includes(String(record.claimDisposition))) output.claimDisposition = record.claimDisposition;
  if (record.queueDisposition === "ack" || record.queueDisposition === "retry") output.queueDisposition = record.queueDisposition;
  for (const [field, maximum] of Object.entries({ queueDeliveryAttempt: 10_000, transportAttempts: 3 })) {
    const candidate = record[field];
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= maximum) output[field] = candidate;
  }
  if (typeof record.sendAttemptOrdinal === "number" && Number.isSafeInteger(record.sendAttemptOrdinal)
    && record.sendAttemptOrdinal >= 1 && record.sendAttemptOrdinal <= 3) output.sendAttemptOrdinal = record.sendAttemptOrdinal;
  if (typeof record.sendAttemptPossibleAt === "number" && Number.isSafeInteger(record.sendAttemptPossibleAt)
    && record.sendAttemptPossibleAt >= 0) output.sendAttemptPossibleAt = record.sendAttemptPossibleAt;
  if (typeof record.sendReceiptCurrentAttempt === "boolean") output.sendReceiptCurrentAttempt = record.sendReceiptCurrentAttempt;
  if (["intent_active", "intent_expired", "publish_grace", "retry_backoff", "final_claim_grace", "claim_granted",
    "send_rejected", "send_unknown", "terminal", "none"].includes(String(record.watchdogReason))) output.watchdogReason = record.watchdogReason;
  if (["none", "negation", "choice", "settlement", "expired"].includes(String(record.deadlineState))) output.deadlineState = record.deadlineState;
  if (["bot_action", "human_action", "timer", "terminal", "retry", "invalid", "none"].includes(String(record.obligation))) output.obligation = record.obligation;
  if (["opened", "received", "committed", "rejected", "stale", "failed", "scheduled", "retry", "consumed", "idle", "recovered", "deferred"].includes(String(record.result))) output.result = record.result;
  if (["idle", "scheduled", "issued", "running", "retry_scheduled", "failed", "absent"].includes(String(record.runtimeState))) output.runtimeState = record.runtimeState;
  if (typeof record.workStatus === "string" && STATUSES.has(record.workStatus as BotWorkStatus)) output.workStatus = record.workStatus;
  if (typeof record.leaseValid === "boolean") output.leaseValid = record.leaseValid;
  if (typeof record.canonicalAction === "string" && SAFE_CANONICAL_ACTIONS.has(record.canonicalAction as BotCanonicalActionName)) {
    output.canonicalAction = record.canonicalAction;
  }
  if (typeof record.canonicalProofPresent === "boolean") output.canonicalProofPresent = record.canonicalProofPresent;
  if (typeof record.dispatchHttpStatus === "number" && Number.isInteger(record.dispatchHttpStatus)
    && record.dispatchHttpStatus >= 100 && record.dispatchHttpStatus <= 599) output.dispatchHttpStatus = record.dispatchHttpStatus;
  if (["committed", "stale", "waiting_for_human", "unsupported", "failed", "unknown"].includes(String(record.dispatchOutcome))) output.dispatchOutcome = record.dispatchOutcome;
  if (["committed", "rejected", "not_attempted"].includes(String(record.casOutcome))) output.casOutcome = record.casOutcome;
  if (typeof record.blockedReason === "string" && SAFE_PROGRESS_ERRORS.has(record.blockedReason)) output.blockedReason = record.blockedReason;
  if (typeof record.errorCode === "string" && SAFE_PROGRESS_ERRORS.has(record.errorCode)) output.errorCode = record.errorCode;
  if (["applied", "superseded", "recheck", "rejected"].includes(String(record.completionDisposition))) {
    output.completionDisposition = record.completionDisposition;
  }
  if (["bot", "timer", "reconcile", "human", "terminal", "failed", "retry", "unknown"].includes(String(record.expectedNextKind))) {
    output.expectedNextKind = record.expectedNextKind;
  }
  if (["bot_work", "timer", "work_missing", "reconciliation_scheduled", "human_wait", "terminal", "retry", "genuine_failed", "unverified"]
    .includes(String(record.coverage))) output.coverage = record.coverage;
  if (typeof record.roomStampMatched === "boolean") output.roomStampMatched = record.roomStampMatched;
  if (record.expectedObligationKind === null || ["bot_action", "human_action", "timer", "immediate_checkpoint", "terminal", "invalid", "missing"]
    .includes(String(record.expectedObligationKind))) output.expectedObligationKind = record.expectedObligationKind;
  const safePhases = new Set(["lobby", "heroes", "turn_start", "judgement", "draw", "play", "discard", "response", "resolving", "finished"]);
  if (record.observedPhase === null) output.observedPhase = null;
  else if (typeof record.observedPhase === "string" && safePhases.has(record.observedPhase)) output.observedPhase = record.observedPhase;
  for (const field of ["expectedTimerDueAt", "observedTimerDueAt"] as const) {
    if (record[field] === null) output[field] = null;
    else if (typeof record[field] === "number" && Number.isSafeInteger(record[field]) && record[field] >= 0) output[field] = record[field];
  }
  const timerKinds = new Set(["negation_window", "shared_response_window", "discard_turn_handoff", "harvest_settlement",
    "dying_deadline", "trigger", "response", "immediate_checkpoint"]);
  for (const field of ["expectedTimerKind", "observedTimerKind"] as const) {
    if (record[field] === null && field === "observedTimerKind") output[field] = null;
    else if (typeof record[field] === "string" && timerKinds.has(record[field] as string)) output[field] = record[field];
  }
  if (typeof record.observedTimerPresent === "boolean") output.observedTimerPresent = record.observedTimerPresent;
  if (typeof record.timerIdentityMatches === "boolean") output.timerIdentityMatches = record.timerIdentityMatches;
  for (const [field, maximum] of Object.entries({ snapshotMutationVersion: Number.MAX_SAFE_INTEGER,
    completionMutationVersion: Number.MAX_SAFE_INTEGER, finalMutationVersion: Number.MAX_SAFE_INTEGER,
    intentCount: 32, reconcileCount: 3 })) {
    const candidate = record[field];
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= maximum) output[field] = candidate;
  }
  if (["version_advanced", "active_intent", "legacy_unfenced", "timer_missing", "timer_changed", "idle_conflict",
    "next_work_missing", "next_work_status", "next_work_due", "proof_invalid", "reconcile_exhausted", "obligation_missing",
    "room_stamp_changed", "prior_work_terminal", "timer_no_progress", "checkpoint_no_progress", "same_key_still_eligible"]
    .includes(String(record.completionReason))) {
    output.completionReason = record.completionReason;
  }
  if (["result_shape", "successor_observation", "legacy_successor_observation", "completed_decision_id", "next_obligation",
    "deferred_result", "retry_result", "idle_result", "failed_result", "unknown_result_kind", "successor_fence",
    "successor_obligation", "successor_room_stamp", "successor_obligation_keys", "successor_obligation_identity",
    "successor_obligation_revision", "successor_obligation_pacing"]
    .includes(String(record.completionValidationCode))) output.completionValidationCode = record.completionValidationCode;
  if (["human_wait", "timer_wait", "room_lease_active", "work_lease_active", "stale_work_retired", "canonical_changed", "unresolved_work"]
    .includes(String(record.transitionWorkReason))) output.transitionWorkReason = record.transitionWorkReason;
  for (const field of ["transitionPendingCount", "transitionClaimedCount", "transitionActiveClaimedCount",
    "transitionExpiredClaimedCount", "transitionRetiredCount"] as const) {
    const candidate = record[field];
    if (typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= 512) output[field] = candidate;
  }
  for (const field of ["priorObligationRef", "nextObligationRef"] as const) {
    const candidate = record[field];
    if (typeof candidate === "string" && /^[0-9a-f]{32}$/.test(candidate)) output[field] = candidate;
  }
  if (record.critical === true) output.critical = true;
  return JSON.stringify(output).length <= 4096 ? output : null;
}

export function sanitizePersistedBotIssueDiagnostic(value: unknown): Record<string, unknown> | null {
  return sanitizePersistedTargetCardIssueDiagnostic(value) ?? sanitizePersistedBotProgressIssueDiagnostic(value);
}

export async function opaqueReference(scope: string, value: string) {
  const bytes = new TextEncoder().encode(`${scope}\u0000${value}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest).slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Emit one allowlisted target-card lifecycle fact. The stable game/action refs
 * are one-way SHA-256 digests, so a finished room can be correlated in Workers
 * Logs without retaining its code, player IDs, action revision, or card data.
 */
export async function emitTargetCardIssueDiagnostic(
  context: BotSchedulerDiagnosticContext | undefined,
  facts: TargetCardIssueFacts,
  event: TargetCardIssueEvent,
) {
  if (!context?.issueDiagnosticsEnabled) return;
  try {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(facts.roomId)
      || !safeReferenceInput(facts.actionRevision, /^[\w|:-]+$/)
      || !["burning_bridges", "steal"].includes(facts.effect)
      || !isSeat(facts.actorSeat) || !isSeat(facts.targetSeat)) return;
    const logged = context.issueDiagnosticEventsLogged ?? 0;
    if (logged >= 24) return;
    context.issueDiagnosticEventsLogged = logged + 1;
    const [gameRef, operationRef] = await Promise.all([
      opaqueReference("wtk-game", facts.roomId.toLowerCase()),
      opaqueReference("wtk-game-action", `${facts.roomId.toLowerCase()}|${facts.actionRevision}`),
    ]);
    if (!TARGET_CARD_ISSUE_STAGES.has(event.stage)) return;
    const phase = event.phase && ["response", "resolving", "play"].includes(event.phase) ? event.phase : undefined;
    const resultValues = new Set<TargetCardIssueEvent["result"]>([
      "opened", "selected", "no_candidates", "all_candidates_blocked", "committed", "stale", "rejected",
      "failed", "scheduled", "consumed", "retry", "no_target_cards",
    ]);
    const errorCodes = new Set<string>([
      ...ERROR_CODES,
      "mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch", "d1_unavailable",
      "work_missing", "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed",
      "transport_exhausted", "claim_timeout", "lease_fence_rejected", "invalid_completion", "unknown_resolving_checkpoint",
      "unowned_active_state", "canonical_checkpoint_no_progress", "canonical_timer_no_progress", "successor_reconcile_exhausted",
    ]);
    const counts = event.candidateCounts ? {
      hand: boundedCount(event.candidateCounts.hand, 108),
      equipment: boundedCount(event.candidateCounts.equipment, 8),
      judgement: boundedCount(event.candidateCounts.judgement, 16),
    } : undefined;
    const record = {
      component: "bot_game_issue",
      schemaVersion: 1,
      event: "target_card_lifecycle",
      eventTimeUtc: new Date().toISOString(),
      scriptVersion: safePrivateId(context.scriptVersion) ?? "unavailable",
      ...(context.wakeSource ? { wakeSource: context.wakeSource } : {}),
      gameRef,
      operationRef,
      stage: event.stage,
      effect: facts.effect,
      actorSeat: facts.actorSeat,
      targetSeat: facts.targetSeat,
      ...(phase ? { phase } : {}),
      ...(event.result && resultValues.has(event.result) ? { result: event.result } : {}),
      ...(event.nextObligation && ["bot", "timer", "human", "terminal", "retry", "failed"].includes(event.nextObligation)
        ? { nextObligation: event.nextObligation } : {}),
      ...(event.workStatus && STATUSES.has(event.workStatus) ? { workStatus: event.workStatus } : {}),
      ...(event.attempt === undefined ? {} : { attempt: boundedCount(event.attempt, 3) }),
      ...(event.generation === undefined ? {} : { generation: boundedCount(event.generation, 1_000_000) }),
      ...(event.availableDelayMs === undefined ? {} : { availableDelayMs: boundedCount(event.availableDelayMs, 120_000) }),
      ...(typeof event.leaseValid === "boolean" ? { leaseValid: event.leaseValid } : {}),
      ...(counts ? { candidateCounts: counts, candidateCount: counts.hand + counts.equipment + counts.judgement } : {}),
      ...(event.eligibleCandidates === undefined ? {} : { eligibleCandidates: boundedCount(event.eligibleCandidates, 132) }),
      ...(event.blockedCandidates === undefined ? {} : { blockedCandidates: boundedCount(event.blockedCandidates, 132) }),
      ...(event.selectedZone && ["hand", "equipment", "judgement"].includes(event.selectedZone) ? { selectedZone: event.selectedZone } : {}),
      ...(event.affectedZone && ["hand", "equipment", "judgement"].includes(event.affectedZone) ? { affectedZone: event.affectedZone } : {}),
      ...(event.handCountAfter === undefined ? {} : { handCountAfter: boundedCount(event.handCountAfter, 108) }),
      ...(event.equipmentCountAfter === undefined ? {} : { equipmentCountAfter: boundedCount(event.equipmentCountAfter, 8) }),
      ...(event.judgementCountAfter === undefined ? {} : { judgementCountAfter: boundedCount(event.judgementCountAfter, 16) }),
      ...(event.paymentCount === undefined ? {} : { paymentCount: boundedCount(event.paymentCount, 8) }),
      ...(event.discardCount === undefined ? {} : { discardCount: boundedCount(event.discardCount, 16) }),
      ...(typeof event.canonicalProofPresent === "boolean" ? { canonicalProofPresent: event.canonicalProofPresent } : {}),
      ...(event.errorCode && errorCodes.has(event.errorCode) ? { errorCode: event.errorCode } : {}),
    };
    const sanitizedRecord = sanitizePersistedTargetCardIssueDiagnostic(record);
    if (!sanitizedRecord) return;
    writeLine(context, JSON.stringify(sanitizedRecord), event.errorCode ? "warn" : "info");
    try { await context.persistIssueDiagnostic?.(sanitizedRecord); }
    catch { /* Persisted issue diagnostics are best-effort and never block canonical actions. */ }
  } catch {
    // Issue diagnostics are best-effort and must never affect canonical gameplay.
  }
}

export async function emitBotProgressIssueDiagnostic(
  context: BotSchedulerDiagnosticContext | undefined,
  facts: BotProgressIssueFacts,
  event: BotProgressIssueEvent,
) {
  if (!context?.issueDiagnosticsEnabled) return;
  try {
    if (!/^[0-9a-f-]{8}-[0-9a-f-]{27}$/i.test(facts.roomId)
      || !BOT_PROGRESS_ISSUE_STAGES.has(event.stage)
      || facts.effect !== "bumper_harvest" && facts.effect !== "bot_progress") return;
    if (event.critical) {
      const criticalLogged = context.criticalIssueDiagnosticEventsLogged ?? 0;
      if (criticalLogged >= 4) return;
      context.criticalIssueDiagnosticEventsLogged = criticalLogged + 1;
    } else {
      const logged = context.issueDiagnosticEventsLogged ?? 0;
      if (logged >= 32) return;
      context.issueDiagnosticEventsLogged = logged + 1;
    }
    const safeRevision = facts.actionRevision && safeReferenceInput(facts.actionRevision, /^[\w|:-]+$/) ? facts.actionRevision : undefined;
    const identityValue = safeRevision ?? facts.interactionId ?? facts.decisionId ?? facts.ticketId ?? event.stage;
    const [gameRef, operationRef, revisionRef, interactionRef, decisionRef, ticketRef] = await Promise.all([
      opaqueReference("wtk-game", facts.roomId.toLowerCase()),
      opaqueReference("wtk-game-operation", `${facts.roomId.toLowerCase()}|${identityValue}`),
      safeRevision ? opaqueReference("wtk-action-revision", `${facts.roomId.toLowerCase()}|${safeRevision}`) : Promise.resolve(undefined),
      facts.interactionId ? opaqueReference("wtk-interaction", `${facts.roomId.toLowerCase()}|${facts.interactionId}`) : Promise.resolve(undefined),
      facts.decisionId ? opaqueReference("wtk-decision", `${facts.roomId.toLowerCase()}|${facts.decisionId}`) : Promise.resolve(undefined),
      facts.ticketId ? opaqueReference("wtk-ticket", `${facts.roomId.toLowerCase()}|${facts.ticketId}`) : Promise.resolve(undefined),
    ]);
    // A Bumper Harvest interaction intentionally reuses one interactionId as
    // it advances through every participant. Include the public actor/order
    // but exclude refreshed deadlines so participant transitions stay distinct
    // while retries of the same transition retain one durable dedupe key.
    const eventKey = await opaqueReference("wtk-bot-event", [gameRef, operationRef, event.stage,
      facts.actorSeat ?? "", facts.sourceSeat ?? "", facts.participantIndex ?? "", event.nextActorSeat ?? "",
      event.generation ?? "", event.attempt ?? "", event.workStatus ?? "", event.result ?? "",
      event.dispatchOutcome ?? "", event.dueAt ?? "", event.sendOutcome ?? "", event.claimDisposition ?? "",
      event.queueDisposition ?? "", event.queueDeliveryAttempt ?? "", event.watchdogReason ?? ""].join("|"));
    const completionKey = [event.completionDisposition ?? "", event.expectedNextKind ?? "", event.expectedObligationKind ?? "",
      event.expectedTimerKind ?? "", event.observedTimerKind ?? "", event.observedTimerPresent ?? "",
      event.timerIdentityMatches ?? "", event.completionReason ?? "",
      event.snapshotMutationVersion ?? "", event.completionMutationVersion ?? "", event.finalMutationVersion ?? "",
      event.expectedTimerDueAt ?? "", event.observedTimerDueAt ?? "", event.coverage ?? "", event.roomStampMatched ?? "",
      event.completionValidationCode ?? "", event.transitionWorkReason ?? "", event.transitionPendingCount ?? "",
      event.transitionClaimedCount ?? "", event.transitionActiveClaimedCount ?? "", event.transitionExpiredClaimedCount ?? "",
      event.transitionRetiredCount ?? "", event.priorObligationRef ?? "", event.nextObligationRef ?? ""].join("|");
    const hasCompletionEvidence = event.completionDisposition !== undefined || event.expectedNextKind !== undefined
      || event.expectedObligationKind !== undefined || event.timerIdentityMatches !== undefined
      || event.observedTimerPresent !== undefined
      || event.completionReason !== undefined || event.snapshotMutationVersion !== undefined
      || event.completionMutationVersion !== undefined || event.finalMutationVersion !== undefined
      || event.coverage !== undefined || event.roomStampMatched !== undefined || event.completionValidationCode !== undefined
      || event.transitionWorkReason !== undefined || event.transitionPendingCount !== undefined
      || event.transitionClaimedCount !== undefined || event.transitionActiveClaimedCount !== undefined
      || event.transitionExpiredClaimedCount !== undefined || event.transitionRetiredCount !== undefined
      || event.priorObligationRef !== undefined || event.nextObligationRef !== undefined;
    const completionEventKey = event.completionDisposition
      ? await opaqueReference("wtk-bot-completion-event", `${gameRef}|${facts.ticketId ?? facts.decisionId ?? event.stage}|${event.completionDisposition}`)
      : !hasCompletionEvidence ? eventKey
      : await opaqueReference("wtk-bot-completion-event", `${eventKey}|${completionKey}`);
    const record = {
      component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
      eventTimeUtc: new Date().toISOString(),
      scriptVersion: safePrivateId(context.scriptVersion) ?? "unavailable",
      gameRef, operationRef, eventKey: completionEventKey, effect: facts.effect, stage: event.stage,
      ...(revisionRef ? { revisionRef } : {}), ...(interactionRef ? { interactionRef } : {}),
      ...(decisionRef ? { decisionRef } : {}), ...(ticketRef ? { ticketRef } : {}),
      ...(isSeat(facts.actorSeat ?? -1) ? { actorSeat: facts.actorSeat } : {}),
      ...(isSeat(facts.sourceSeat ?? -1) ? { sourceSeat: facts.sourceSeat } : {}),
      ...(event.nextActorSeat === undefined ? {} : { nextActorSeat: boundedCount(event.nextActorSeat, 3) }),
      ...(facts.participantIndex === undefined ? {} : { participantIndex: boundedCount(facts.participantIndex, 4) }),
      ...(facts.participantCount === undefined ? {} : { participantCount: boundedCount(facts.participantCount, 4) }),
      ...(facts.availableCount === undefined ? {} : { availableCount: boundedCount(facts.availableCount, 4) }),
      ...(event.deadlineState ? { deadlineState: event.deadlineState } : {}),
      ...(event.choiceDeadlineAt === undefined ? {} : { choiceDeadlineAt: boundedTimestamp(event.choiceDeadlineAt) }),
      ...(event.completeAt === undefined ? {} : { completeAt: boundedTimestamp(event.completeAt) }),
      ...(event.result ? { result: event.result } : {}), ...(event.obligation ? { obligation: event.obligation } : {}),
      ...(event.runtimeState ? { runtimeState: event.runtimeState } : {}), ...(event.workStatus ? { workStatus: event.workStatus } : {}),
      ...(event.attempt === undefined ? {} : { attempt: boundedCount(event.attempt, 3) }),
      ...(event.generation === undefined ? {} : { generation: boundedCount(event.generation, 1_000_000) }),
      ...(event.availableDelayMs === undefined ? {} : { availableDelayMs: boundedCount(event.availableDelayMs, 120_000) }),
      ...(event.dueAt === undefined ? {} : { dueAt: boundedTimestamp(event.dueAt) }),
      ...(event.alarmAt === undefined ? {} : { alarmAt: event.alarmAt === null ? null : boundedTimestamp(event.alarmAt) }),
      ...(event.watchdogAt === undefined ? {} : { watchdogAt: boundedTimestamp(event.watchdogAt) }),
      ...(typeof event.leaseValid === "boolean" ? { leaseValid: event.leaseValid } : {}),
      ...(event.candidateCount === undefined ? {} : { candidateCount: boundedCount(event.candidateCount, 132) }),
      ...(event.canonicalAction && SAFE_CANONICAL_ACTIONS.has(event.canonicalAction) ? { canonicalAction: event.canonicalAction } : {}),
      ...(typeof event.canonicalProofPresent === "boolean" ? { canonicalProofPresent: event.canonicalProofPresent } : {}),
      ...(event.blockedReason && SAFE_PROGRESS_ERRORS.has(event.blockedReason) ? { blockedReason: event.blockedReason } : {}),
      ...(event.dispatchHttpStatus === undefined ? {} : { dispatchHttpStatus: boundedCount(event.dispatchHttpStatus, 599) }),
      ...(event.dispatchOutcome ? { dispatchOutcome: event.dispatchOutcome } : {}),
      ...(event.casOutcome ? { casOutcome: event.casOutcome } : {}),
      ...(event.errorCode && SAFE_PROGRESS_ERRORS.has(event.errorCode) ? { errorCode: event.errorCode } : {}),
      ...(event.sendOutcome ? { sendOutcome: event.sendOutcome } : {}),
      ...(event.claimDisposition ? { claimDisposition: event.claimDisposition } : {}),
      ...(event.queueDisposition ? { queueDisposition: event.queueDisposition } : {}),
      ...(event.queueDeliveryAttempt === undefined ? {} : { queueDeliveryAttempt: boundedCount(event.queueDeliveryAttempt, 10_000) }),
      ...(event.transportAttempts === undefined ? {} : { transportAttempts: boundedCount(event.transportAttempts, 3) }),
      ...(event.sendAttemptOrdinal === undefined ? {} : { sendAttemptOrdinal: boundedCount(event.sendAttemptOrdinal, 3) }),
      ...(event.sendAttemptPossibleAt === undefined ? {} : { sendAttemptPossibleAt: boundedTimestamp(event.sendAttemptPossibleAt) }),
      ...(typeof event.sendReceiptCurrentAttempt === "boolean" ? { sendReceiptCurrentAttempt: event.sendReceiptCurrentAttempt } : {}),
      ...(event.issuedAt === undefined ? {} : { issuedAt: boundedTimestamp(event.issuedAt) }),
      ...(event.lastPublishAcceptedAt === null ? { lastPublishAcceptedAt: null }
        : event.lastPublishAcceptedAt === undefined ? {} : { lastPublishAcceptedAt: boundedTimestamp(event.lastPublishAcceptedAt) }),
      ...(event.lastPossiblePublishAt === null ? { lastPossiblePublishAt: null }
        : event.lastPossiblePublishAt === undefined ? {} : { lastPossiblePublishAt: boundedTimestamp(event.lastPossiblePublishAt) }),
      ...(event.finalClaimDeadline === null ? { finalClaimDeadline: null }
        : event.finalClaimDeadline === undefined ? {} : { finalClaimDeadline: boundedTimestamp(event.finalClaimDeadline) }),
      ...(event.watchdogReason ? { watchdogReason: event.watchdogReason } : {}),
      ...(event.completionDisposition ? { completionDisposition: event.completionDisposition } : {}),
      ...(event.coverage ? { coverage: event.coverage } : {}),
      ...(typeof event.roomStampMatched === "boolean" ? { roomStampMatched: event.roomStampMatched } : {}),
      ...(event.expectedNextKind ? { expectedNextKind: event.expectedNextKind } : {}),
      ...(event.expectedObligationKind === null ? { expectedObligationKind: null }
        : event.expectedObligationKind ? { expectedObligationKind: event.expectedObligationKind } : {}),
      ...(event.observedPhase === null ? { observedPhase: null } : event.observedPhase ? { observedPhase: event.observedPhase } : {}),
      ...(event.expectedTimerKind ? { expectedTimerKind: event.expectedTimerKind } : {}),
      ...(event.observedTimerKind === null ? { observedTimerKind: null }
        : event.observedTimerKind ? { observedTimerKind: event.observedTimerKind } : {}),
      ...(typeof event.observedTimerPresent === "boolean" ? { observedTimerPresent: event.observedTimerPresent } : {}),
      ...(typeof event.timerIdentityMatches === "boolean" ? { timerIdentityMatches: event.timerIdentityMatches } : {}),
      ...(event.expectedTimerDueAt === null ? { expectedTimerDueAt: null } : event.expectedTimerDueAt === undefined ? {} : { expectedTimerDueAt: event.expectedTimerDueAt }),
      ...(event.observedTimerDueAt === null ? { observedTimerDueAt: null } : event.observedTimerDueAt === undefined ? {} : { observedTimerDueAt: event.observedTimerDueAt }),
      ...(event.snapshotMutationVersion === undefined ? {} : { snapshotMutationVersion: event.snapshotMutationVersion }),
      ...(event.completionMutationVersion === undefined ? {} : { completionMutationVersion: event.completionMutationVersion }),
      ...(event.finalMutationVersion === undefined ? {} : { finalMutationVersion: event.finalMutationVersion }),
      ...(event.intentCount === undefined ? {} : { intentCount: event.intentCount }),
      ...(event.reconcileCount === undefined ? {} : { reconcileCount: event.reconcileCount }),
      ...(event.completionReason ? { completionReason: event.completionReason } : {}),
      ...(event.transitionWorkReason ? { transitionWorkReason: event.transitionWorkReason } : {}),
      ...(event.transitionPendingCount === undefined ? {} : { transitionPendingCount: boundedCount(event.transitionPendingCount, 512) }),
      ...(event.transitionClaimedCount === undefined ? {} : { transitionClaimedCount: boundedCount(event.transitionClaimedCount, 512) }),
      ...(event.transitionActiveClaimedCount === undefined ? {} : { transitionActiveClaimedCount: boundedCount(event.transitionActiveClaimedCount, 512) }),
      ...(event.transitionExpiredClaimedCount === undefined ? {} : { transitionExpiredClaimedCount: boundedCount(event.transitionExpiredClaimedCount, 512) }),
      ...(event.transitionRetiredCount === undefined ? {} : { transitionRetiredCount: boundedCount(event.transitionRetiredCount, 512) }),
      ...(event.priorObligationRef ? { priorObligationRef: event.priorObligationRef } : {}),
      ...(event.nextObligationRef ? { nextObligationRef: event.nextObligationRef } : {}),
      ...(event.completionValidationCode ? { completionValidationCode: event.completionValidationCode } : {}),
      ...(event.critical ? { critical: true } : {}),
    };
    const sanitizedRecord = sanitizePersistedBotProgressIssueDiagnostic(record);
    if (!sanitizedRecord) return;
    writeLine(context, JSON.stringify(sanitizedRecord), event.critical || event.errorCode || event.blockedReason ? "warn" : "info");
    try { await context.persistIssueDiagnostic?.(sanitizedRecord); }
    catch { /* Persisted diagnostics never block canonical game actions. */ }
  } catch {
    // This instrumentation is best-effort; canonical mutations remain authoritative.
  }
}

export function emitBotDiagnostic(context: BotSchedulerDiagnosticContext | undefined, event: BotDiagnosticEvent) {
  if (!context?.enabled || !["postwrite", "cron", "queue"].includes(context.wakeSource)) return;

  try {
    const common = {
      component: "bot_scheduler",
      version: BOT_DIAGNOSTIC_VERSION,
      event: event.event,
      wakeSource: context.wakeSource,
    };

    if (event.event === "bot_work_transition") {
      const roomCode = safeRoomCode(event.roomCode);
      const decisionId = safeDecisionId(event.decisionId);
      if (!roomCode || !decisionId || !STATUSES.has(event.previousStatus) || !STATUSES.has(event.nextStatus)) return;
      if (event.nextStatus === "consumed") {
        const logged = context.successfulTransitionsLogged ?? 0;
        const cap = boundedCount(context.maxSuccessfulTransitions ?? 8, 8);
        if (logged >= cap) return;
        context.successfulTransitionsLogged = logged + 1;
      }
      const abnormal = event.nextStatus === "unsupported" || event.nextStatus === "stale" || event.nextStatus === "failed"
        || event.nextStatus === "pending" && event.errorCode === "dispatch_error";
      const record = {
        ...common,
        level: event.nextStatus === "failed" ? "error" : abnormal ? "warn" : "info",
        roomCode,
        decisionId,
        previousStatus: event.previousStatus,
        nextStatus: event.nextStatus,
        ...(event.errorCode && ERROR_CODES.has(event.errorCode) ? { errorCode: event.errorCode } : {}),
        attempts: boundedCount(event.attempts, 3),
        ...(event.elapsedMs === undefined ? {} : { elapsedMs: boundedCount(event.elapsedMs, 120_000) }),
      };
      writeLine(context, JSON.stringify(record), record.level);
      return;
    }

    if (event.event === "bot_scheduler_error") {
      const record = { ...common, level: "error", errorCode: "scheduler_rejected" };
      writeLine(context, JSON.stringify(record), record.level);
      return;
    }

    if (event.event === "bot_progress_failure") {
      const roomCode = safeRoomCode(event.roomCode);
      if (!roomCode) return;
      const stages = new Set<BotProgressStage>(["prepare", "claim", "reconcile", "dispatch", "canonical_commit", "alarm_set", "queue_send", "queue_claim", "complete", "d1_read"]);
      const codes = new Set<BotProgressErrorCode>(["mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch",
        "d1_unavailable", "work_missing", "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed",
        "transport_exhausted", "claim_timeout", "lease_fence_rejected", "invalid_completion"]);
      if (!stages.has(event.stage) || !codes.has(event.code)) return;
      const record = { ...common, level: "error", roomCode, stage: event.stage, errorCode: event.code,
        ...(event.httpStatus !== undefined && Number.isInteger(event.httpStatus) && event.httpStatus >= 400 && event.httpStatus <= 599
          ? { httpStatus: event.httpStatus } : {}) };
      writeLine(context, JSON.stringify(record), "error");
      return;
    }

    if (event.event === "bot_runtime_timing") {
      const roomCode = safeRoomCode(event.roomCode);
      const decisionId = safeDecisionId(event.decisionId);
      const contextTicketId = event.stage === "work_schedule" || event.stage === "next_schedule" ? undefined : context.ticketId;
      const ticketId = safeTicketId(event.ticketId ?? contextTicketId);
      if (!roomCode || !decisionId || !RUNTIME_TIMING_STAGES.has(event.stage)) return;
      const logged = context.runtimeTimingEventsLogged ?? 0;
      if (logged >= 24) return;
      context.runtimeTimingKeys ??= new Set<string>();
      const attempt = boundedCount(event.attempt ?? 1, 3);
      const deduplicationKey = `${ticketId ?? decisionId}:${event.stage}:${attempt}`;
      if (context.runtimeTimingKeys.has(deduplicationKey)) return;
      context.runtimeTimingKeys.add(deduplicationKey);
      context.runtimeTimingEventsLogged = logged + 1;
      const awaitEvidence = context.localD1AwaitEvidenceEnabled && event.stage === "dispatch_end"
        ? context.d1Access?.awaitEvidence : undefined;
      const record = {
        ...common,
        level: "info",
        roomCode,
        decisionId,
        stage: event.stage,
        elapsedMs: boundedCount(event.elapsedMs, 180_000),
        atMs: boundedTimestamp(event.atMs) ?? Date.now(),
        ...(boundedTimestamp(event.createdAtMs) === undefined ? {} : { createdAtMs: boundedTimestamp(event.createdAtMs) }),
        ...(boundedTimestamp(event.availableAtMs) === undefined ? {} : { availableAtMs: boundedTimestamp(event.availableAtMs) }),
        ...(boundedTimestamp(event.dueAtMs) === undefined ? {} : { dueAtMs: boundedTimestamp(event.dueAtMs) }),
        ...(event.stage !== "queue_send_call" || boundedTimestamp(event.sendCallStartedAtMs) === undefined
          ? {} : { sendCallStartedAtMs: boundedTimestamp(event.sendCallStartedAtMs) }),
        ...(ticketId ? { ticketId } : {}),
        ...(Number.isSafeInteger(event.generation ?? context.generation) && (event.generation ?? context.generation)! > 0
          ? { generation: boundedCount((event.generation ?? context.generation)!, 1_000_000) } : {}),
        attempt,
        ...(event.actorSeat === undefined || !Number.isInteger(event.actorSeat) || event.actorSeat < 0 || event.actorSeat > 3
          ? {} : { actorSeat: event.actorSeat }),
        ...(event.readCount === undefined || !Number.isInteger(event.readCount) || event.readCount < 0 || event.readCount > 16
          ? {} : { readCount: event.readCount }),
        ...(typeof event.cacheHit === "boolean" ? { cacheHit: event.cacheHit } : {}),
        ...(typeof event.heroSelection === "boolean" ? { heroSelection: event.heroSelection } : {}),
        ...(awaitEvidence && !awaitEvidence.active ? { localD1Await: {
          startWallMs: boundedTimestamp(awaitEvidence.startWallMs),
          elapsedMs: boundedCount(awaitEvidence.elapsedMs, 180_000),
          clockStable: awaitEvidence.clockStable,
          uncovered: boundedCount(awaitEvidence.uncovered, 4096),
          inFlight: boundedCount(awaitEvidence.inFlight, 4096),
          omitted: boundedCount(awaitEvidence.omitted, 4096),
          spans: awaitEvidence.spans.slice(0, 96).map(({ kind, startMs, endMs }) => ({
            kind, startMs: boundedCount(startMs, 180_000), endMs: boundedCount(endMs, 180_000),
          })),
        } } : {}),
        ...(context.roomId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(context.roomId)
          ? { roomId: context.roomId.toLowerCase() } : {}),
        ...(context.d1Access ? {
          d1RoundTrips: boundedCount(context.d1Access.roundTrips, 2048),
          d1ReadRoundTrips: boundedCount(context.d1Access.readRoundTrips, 2048),
          d1WriteRoundTrips: boundedCount(context.d1Access.writeRoundTrips, 2048),
          d1BatchRoundTrips: boundedCount(context.d1Access.batchRoundTrips, 2048),
          d1Statements: boundedCount(context.d1Access.statements, 4096),
          d1ReadStatements: boundedCount(context.d1Access.readStatements, 4096),
          d1WriteStatements: boundedCount(context.d1Access.writeStatements, 4096),
          d1UnknownStatements: boundedCount(context.d1Access.unknownStatements, 4096),
        } : {}),
      };
      writeRuntimeTimingLine(context, JSON.stringify(record));
      return;
    }

    if (event.event === "bot_handoff_failure") {
      const roomCode = safeRoomCode(event.roomCode);
      const decisionId = safeDecisionId(event.decisionId);
      if (!roomCode || !decisionId) return;
      const record = {
        ...common,
        level: "error",
        roomCode,
        decisionId,
        errorCode: "handoff_publish_error",
        attempts: boundedCount(event.attempts, 3),
      };
      writeLine(context, JSON.stringify(record), record.level);
      return;
    }

    const record = {
      ...common,
      level: "warn",
      roomsConsidered: boundedCount(event.roomsConsidered, 16),
      roomsLocked: boundedCount(event.roomsLocked, 16),
      steps: boundedCount(event.steps, 16),
      consumed: boundedCount(event.consumed, 16),
      unsupported: boundedCount(event.unsupported, 16),
      stale: boundedCount(event.stale, 16),
      failed: boundedCount(event.failed, 16),
      retries: boundedCount(event.retries, 16),
    };
    writeLine(context, JSON.stringify(record), record.level);
  } catch {
    // A malformed diagnostic must not escape into the scheduler or game path.
  }
}

const MAX_DECISION_EVENT_BYTES = 220_000;
const SAFE_PRIVATE_ID = /^[A-Za-z0-9._:-]{1,100}$/;
const DECISION_CAUSES = new Set([
  "no_legal_defense_declined", "single_physical_dodge_available_but_unsupported", "single_physical_dodge_supported",
  "ambiguous_multiple_cards", "converted_skill_only", "requires_multiple_dodges", "unsupported_pending_family",
  "unsupported_response_provider", "canonical_validation_rejected", "canonical_response_succeeded", "dispatch_threw",
  "stale_action_revision", "non_response_decision", "no_supported_action", "bot_action_succeeded", "bot_action_rejected",
  "invalid_authority", "missing_target_eligibility", "candidate_overflow", "no_supported_play", "canonical_combat_response", "canonical_judgement", "policy_decision_rejected",
  "borrowed_sword_mandatory_fallback",
]);
const DECISION_ACTIONS = new Set(["choose_hero", "draw", "play_card", "serpent_spear_attack", "discard_cards", "end_turn", "decline_response", "skip_rescue", "respond", "choose_harvest", "choose_target_card", "choose_borrowed_sword_target", "trigger", "decline_trigger"]);
const WORK_STATUS_VALUES = new Set(["pending", "claimed", "waiting_for_human", "consumed", "unsupported", "stale", "failed"]);

function safePrivateId(value: unknown) {
  return typeof value === "string" && SAFE_PRIVATE_ID.test(value) ? value : null;
}

function safePrivateText(value: unknown, maximum = 80) {
  return typeof value === "string" && value.length <= maximum && /^[\p{L}\p{N} ._|:-]*$/u.test(value) ? value : null;
}

function safeNullableNumber(value: unknown, maximum = 100) {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(maximum, Math.floor(value))) : null;
}

function safeSuit(value: unknown) {
  return ["♥", "♦", "♣", "♠"].includes(value as string) ? value as string : null;
}

function safePrivateCard(card: BotDecisionCard): BotDecisionCard | null {
  const cardId = safePrivateId(card?.cardId);
  const canonicalKind = safePrivateText(card?.canonicalKind, 40);
  const canonicalName = safePrivateText(card?.canonicalName, 64);
  const suit = safeSuit(card?.suit);
  const rank = safePrivateText(card?.rank, 4);
  if (!cardId || !canonicalKind || !canonicalName || !suit || !rank) return null;
  return { cardId, canonicalKind, canonicalName, suit, rank };
}

function safePrivateCards(cards: BotDecisionCard[]) {
  if (!Array.isArray(cards) || cards.length > 108) return null;
  const sanitized = cards.map(safePrivateCard);
  return sanitized.some((card) => !card) ? null : sanitized as BotDecisionCard[];
}

function safePrivateOption(option: BotDecisionOption): BotDecisionOption | null {
  const providerId = safePrivateText(option?.providerId, 64);
  const satisfies = safePrivateText(option?.satisfies, 32);
  const activation = safePrivateText(option?.activation, 32);
  if (!providerId || !satisfies || !activation) return null;
  if (option.selection === null) return { providerId, satisfies, activation, selection: null, ...(safePrivateText(option.playedAs, 32) ? { playedAs: safePrivateText(option.playedAs, 32)! } : {}) };
  if (!option.selection || !Array.isArray(option.selection.eligibleCardIds) || option.selection.eligibleCardIds.length > 108) return null;
  const eligibleCardIds = option.selection.eligibleCardIds.map(safePrivateId);
  if (eligibleCardIds.some((id) => !id)) return null;
  return {
    providerId, satisfies, activation,
    selection: { min: boundedCount(option.selection.min, 108), max: boundedCount(option.selection.max, 108), eligibleCardIds: eligibleCardIds as string[] },
    ...(safePrivateText(option.playedAs, 32) ? { playedAs: safePrivateText(option.playedAs, 32)! } : {}),
  };
}

/** Emits only fixed, allowlisted private Staging decision fields; it cannot throw into gameplay. */
export function emitBotDecisionDiagnostic(context: BotDecisionDiagnosticContext | undefined, event: BotDecisionDiagnosticEvent) {
  if (!context?.enabled) return;
  try {
    const roomCode = safeRoomCode(event.roomCode);
    const decisionId = safeDecisionId(event.decisionId);
    if (event.event === "bot_dispatch_failure") {
      if (!roomCode || !decisionId || !DECISION_CAUSES.has(event.cause)) return;
      const phase = event.phase === null ? null : safePrivateText(event.phase, 24);
      const pendingKind = event.pendingKind === null ? null : safePrivateText(event.pendingKind, 40);
      const decisionPath = safePrivateText(event.decisionPath, 64);
      const selectedAction = event.selectedAction === null ? null : safePrivateText(event.selectedAction, 40);
      if (event.phase !== null && !phase || event.pendingKind !== null && !pendingKind || !decisionPath
        || event.selectedAction !== null && !selectedAction || !Number.isInteger(event.httpStatus) || event.httpStatus < 400 || event.httpStatus > 599) return;
      const record = {
        component: "bot_scheduler",
        schemaVersion: BOT_DIAGNOSTIC_VERSION,
        eventTimeUtc: new Date().toISOString(),
        scriptVersion: safePrivateId(context.scriptVersion) ?? "unavailable",
        ...(context.wakeSource ? { wakeSource: context.wakeSource } : {}),
        level: event.httpStatus >= 500 ? "error" : "warn",
        event: event.event,
        roomCode,
        decisionId,
        phase,
        pendingKind,
        decisionPath,
        selectedAction,
        cause: event.cause,
        httpStatus: event.httpStatus,
      };
      writeLine(context as BotSchedulerDiagnosticContext, JSON.stringify(record), record.level);
      return;
    }
    if (!context.privateStagingEnabled) return;
    const actionRevision = safePrivateText(event.actionRevision, 512);
    const botSeat = safeNullableNumber(event.botSeat, 7);
    const hero = safePrivateText(event.hero, 64);
    const role = safePrivateText(event.role, 32);
    if (!roomCode || !decisionId || !actionRevision || botSeat === null) return;
    const scriptVersion = safePrivateId(context.scriptVersion) ?? "unavailable";
    const common = {
      component: "bot_scheduler",
      schemaVersion: 1,
      eventTimeUtc: new Date().toISOString(),
      scriptVersion,
      ...(context.wakeSource ? { wakeSource: context.wakeSource } : {}),
      roomCode,
      decisionId,
      actionRevision,
      botSeat,
      hero,
      role,
    };
    let record: Record<string, unknown>;
    if (event.event === "bot_decision_context") {
      const hand = safePrivateCards(event.hand);
      const equipment = safePrivateCards(event.equipment);
      const activeSkills = Array.isArray(event.activeSkills) && event.activeSkills.length <= 12
        ? event.activeSkills.map((skill) => safePrivateText(skill, 64)) : null;
      if (!hand || !equipment || !activeSkills || activeSkills.some((skill) => !skill)) {
        record = { ...common, event: "diagnostic_incomplete", decisionPath: "bot_step.context", expectedHandCount: event.hand?.length ?? 0, loggedHandCount: 0, missingFields: ["allowlisted_hand_or_equipment_schema"] };
      } else {
        const phase = safePrivateText(event.phase, 40);
        const pendingKind = safePrivateText(event.pendingKind, 48);
        const response = event.response ? {
          continuationKind: safePrivateText(event.response.continuationKind, 48) ?? "unknown",
          requirement: safePrivateText(event.response.requirement, 32) ?? "unknown",
          requiredCount: boundedCount(event.response.requiredCount, 108),
          attackOrigin: safePrivateText(event.response.attackOrigin, 40),
          sourceSeat: event.response.sourceSeat === null ? null : safeNullableNumber(event.response.sourceSeat, 7),
          targetSeat: event.response.targetSeat === null ? null : safeNullableNumber(event.response.targetSeat, 7),
          attackCardKind: safePrivateText(event.response.attackCardKind, 40),
          attackCardSuit: safeSuit(event.response.attackCardSuit),
          attackCardRank: safePrivateText(event.response.attackCardRank, 4),
        } : undefined;
        record = {
          ...common, event: event.event, hp: safeNullableNumber(event.hp, 99), maxHp: safeNullableNumber(event.maxHp, 99),
          phase, pendingKind, hand, equipment, activeSkills: activeSkills as string[], ...(response ? { response } : {}),
        };
      }
    } else if (event.event === "bot_decision_evaluation") {
      const options = Array.isArray(event.options) && event.options.length <= 32 ? event.options.map(safePrivateOption) : null;
      const cause = DECISION_CAUSES.has(event.cause) ? event.cause : "no_supported_action";
      record = {
        ...common, event: event.event, phase: safePrivateText(event.phase, 40), pendingKind: safePrivateText(event.pendingKind, 48),
        decisionPath: safePrivateText(event.decisionPath, 80) ?? "bot_step.unknown",
        options: options && !options.some((option) => !option) ? options : [],
        selectedAction: event.selectedAction && DECISION_ACTIONS.has(event.selectedAction) ? event.selectedAction : null,
        cause,
      };
      if (!options || options.some((option) => !option)) {
        record.event = "diagnostic_incomplete";
        record.missingFields = ["canonical_response_options"];
        record.expectedHandCount = 0;
        record.loggedHandCount = 0;
      }
    } else if (event.event === "bot_decision_result") {
      const beforeHand = safePrivateCards(event.before.hand);
      const afterHand = safePrivateCards(event.after.hand);
      const actionRevisionResult = safePrivateText(event.actionRevision, 512);
      const cause = DECISION_CAUSES.has(event.cause) ? event.cause : "bot_action_rejected";
      if (!beforeHand || !afterHand || !actionRevisionResult) {
        record = { ...common, event: "diagnostic_incomplete", decisionPath: safePrivateText(event.decisionPath, 80) ?? "bot_step.result", expectedHandCount: event.before.hand?.length ?? 0, loggedHandCount: 0, missingFields: ["before_or_after_hand_schema"] };
      } else {
        record = {
          ...common, event: event.event,
          decisionPath: safePrivateText(event.decisionPath, 80) ?? "bot_step.unknown",
          selectedAction: event.selectedAction && DECISION_ACTIONS.has(event.selectedAction) ? event.selectedAction : null,
          cause, httpStatus: boundedCount(event.httpStatus, 599),
          canonicalOutcome: safePrivateText(event.canonicalOutcome, 48) ?? "unknown",
          mutationCommitted: event.mutationCommitted === true,
          before: { hp: safeNullableNumber(event.before.hp, 99), hand: beforeHand, phase: safePrivateText(event.before.phase, 40), pendingKind: safePrivateText(event.before.pendingKind, 48) },
          after: { hp: safeNullableNumber(event.after.hp, 99), hand: afterHand, phase: safePrivateText(event.after.phase, 40), pendingKind: safePrivateText(event.after.pendingKind, 48) },
          workStatus: WORK_STATUS_VALUES.has(event.workStatus ?? "") ? event.workStatus : null,
          workErrorCode: ERROR_CODES.has(event.workErrorCode as BotErrorCode) ? event.workErrorCode : null,
          attempts: event.attempts === null ? null : boundedCount(event.attempts ?? 0, 3),
          elapsedMs: boundedCount(event.elapsedMs, 120_000),
        };
      }
    } else {
      record = {
        ...common, event: "diagnostic_incomplete",
        decisionPath: safePrivateText(event.decisionPath, 80) ?? "bot_step.unknown",
        expectedHandCount: boundedCount(event.expectedHandCount, 108),
        loggedHandCount: boundedCount(event.loggedHandCount, 108),
        missingFields: Array.isArray(event.missingFields) ? event.missingFields.map((field) => safePrivateText(field, 64)).filter(Boolean).slice(0, 12) : ["unknown"],
      };
    }
    let line = JSON.stringify(record);
    if (new TextEncoder().encode(line).byteLength > MAX_DECISION_EVENT_BYTES && record.event !== "diagnostic_incomplete") {
      line = JSON.stringify({ ...common, event: "diagnostic_incomplete", decisionPath: "bot_step.size_limit", expectedHandCount: event.event === "bot_decision_context" ? event.hand.length : event.event === "bot_decision_result" ? event.before.hand.length : 0, loggedHandCount: 0, missingFields: ["event_over_220kb"] });
      writeLine({ enabled: true, wakeSource: context.wakeSource ?? "postwrite", sink: context.sink }, line, "warn");
      return;
    }
    const level = record.event === "diagnostic_incomplete" ? "warn" : event.event === "bot_decision_result" && !event.mutationCommitted ? "warn" : "info";
    writeLine({ enabled: true, wakeSource: context.wakeSource ?? "postwrite", sink: context.sink }, line, level);
  } catch {
    // Diagnostic failures must never interrupt the canonical action path.
  }
}

/** Run one scheduler wake, logging at most one bounded summary or one sanitized rejection. */
export async function runBotSchedulerWake<T extends BotSchedulerOutcome>(
  context: BotSchedulerDiagnosticContext,
  run: () => Promise<T>,
): Promise<T | null> {
  try {
    const outcome = await run();
    if (outcome.unsupported + outcome.stale + outcome.failed + outcome.retries > 0) {
      emitBotDiagnostic(context, { event: "bot_scheduler_summary", ...outcome });
    }
    return outcome;
  } catch {
    emitBotDiagnostic(context, { event: "bot_scheduler_error", errorCode: "scheduler_rejected" });
    return null;
  }
}
