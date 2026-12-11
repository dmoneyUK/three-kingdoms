import {
  isBotProgressTicket,
  type BotActionIssueProbe,
  type BotHarvestIssueProbe,
  type BotActionKey,
  type BotProgressCompletion,
  type BotPriorCheckpointEvidence,
  type BotProgressErrorCode,
  type BotProgressNext,
  type BotProgressStage,
  type BotProgressStateName,
  type BotProgressStatus,
  type BotProgressTicket,
  type BotRoomIdentity,
  type BotSuccessorCompletionReason,
  type BotSuccessorFence,
  type BotSuccessorObservation,
  type BotCanonicalObligation,
  type BotSuccessorExpectedNextKind,
} from "./bot-progress";
import { canonicalRoomStamp, canonicalTimerCheckpointRef } from "./bot-obligation-proof";
import { canonicalPendingTimerDescriptor } from "./bot-obligation";
import {
  BOT_TEST_STOP_MAX_AGE_MS,
  BOT_TEST_STOP_MAX_ATTEMPTS,
  BOT_TEST_STOP_RECOVERY_MS,
  armBotTestSmokeLifecycle,
  closeBotTestLifecycleRoom,
  initialBotTestLifecycle,
  inspectBotTestLifecycleRoom,
  mayScheduleBotTestWork,
  normalizeBotTestLifecycle,
  planBotTestLifecycleDrain,
  requestBotTestLifecycleStop,
  type BotTestLifecycle,
  type BotTestLifecycleProbe,
  type BotTestLifecycleStopResult,
} from "./bot-test-lifecycle";
import { emitBotDiagnostic, emitBotProgressIssueDiagnostic, emitTargetCardIssueDiagnostic, opaqueReference, sanitizePersistedBotIssueDiagnostic,
  type BotRuntimeTimingStage, type BotSchedulerDiagnosticContext } from "./bot-diagnostics";

type StorageLike = {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
  getAlarm(): Promise<number | null>;
};

type D1Like = Pick<D1Database, "prepare" | "batch">;

export type BotProgressDurableObjectState = { storage: StorageLike };

export type BotProgressDurableObjectEnv = {
  DB: D1Like;
  BOT_CONTINUATIONS: { send(message: BotProgressTicket): Promise<void> };
  WTK_TEST_CAPABILITIES?: string;
  BOT_DIAGNOSTICS_ENABLED?: string;
  BOT_ISSUE_DIAGNOSTICS_ENABLED?: string;
  CF_VERSION_METADATA?: { id: string };
};

export type BotProgressDurableObjectDependencies = {
  now?: () => number;
  uuid?: () => string;
};

type MutationIntent = { expiresAt: number };
type StoredActionKey = BotActionKey & { decisionId: string; dueAt: number };
type SuccessorRecovery = {
  consecutive: number;
  recheckUsed: boolean;
  lastReason?: BotSuccessorCompletionReason;
};
type QueueSendAttempt = {
  ordinal: number;
  possibleAt: number;
  completedAt: number | null;
  status: "pending" | "accepted" | "rejected" | "unknown";
};
type StoredBotProgress = BotRoomIdentity & {
  version: 2;
  state: BotProgressStateName;
  generation: number;
  dueAt: number | null;
  ticketId: string | null;
  runToken: string | null;
  watchdogAt: number | null;
  /** Optional v2 delivery metadata; absent on records written before D100. */
  issuedAt?: number | null;
  /** Ordinal and pre-send timestamp for the exact persisted Queue.send attempt. */
  sendAttemptOrdinal?: number | null;
  sendAttemptPossibleAt?: number | null;
  /** Bounded per-ordinal Queue evidence; older releases persisted only the latest attempt. */
  sendAttempts?: QueueSendAttempt[];
  lastPublishAcceptedAt?: number | null;
  lastPossiblePublishAt?: number | null;
  lastSendOutcome?: "accepted" | "rejected" | "unknown" | null;
  finalClaimDeadline?: number | null;
  attempt: number;
  transportAttempts: number;
  lastError: { stage: BotProgressStage; code: BotProgressErrorCode } | null;
  actionKey: StoredActionKey | null;
  mutationVersion: number;
  mutationIntents: Record<string, MutationIntent>;
  successorRecovery?: SuccessorRecovery;
  completedTicketId: string | null;
  completedRunToken: string | null;
  lifecycle?: BotTestLifecycle;
};
type StoredIssueDiagnostic = { sequence: number; record: Record<string, unknown> };
type StoredIssueDiagnostics = { version: 1; nextSequence: number; droppedRecords: number; records: StoredIssueDiagnostic[]; criticalRecords?: StoredIssueDiagnostic[] };

type RoomProbe = { id: string; code: string; status: string; phase: string | null; turn_epoch?: number | null; turn_seat?: number | null; pending_json: string | null };
type WorkProbe = { decision_id: string; bot_id: string; action_revision: string; status: string; available_at: number; lease_until: number | null; attempts: number };
type LeaseProbe = { room_lease_until: number | null; work_lease_until: number | null };

const STORAGE_KEY = "bot-progress.runtime.v2";
const ISSUE_DIAGNOSTICS_STORAGE_KEY = "bot-progress.issue-diagnostics.v1";
const ISSUE_DIAGNOSTICS_MAX_RECORDS = 512;
const ISSUE_DIAGNOSTICS_RETENTION_MS = 7 * 24 * 60 * 60_000;
const LEGACY_WAKE_KEY = "wake";
const TEST_QUEUE_SEND_FAILURES_KEY = "bot-progress.test.queue-send-failures";
const TEST_HARVEST_QUEUE_SEND_FAILURES_KEY = "bot-progress.test.harvest-queue-send-failures";
const TEST_HARVEST_QUEUE_SEND_ACTOR_SEAT_KEY = "bot-progress.test.harvest-queue-send-actor-seat";
const TEST_LIFECYCLE_FAULT_KEY = "bot-progress.test.lifecycle-fault";
const MUTATION_EXECUTION_BOUND_MS = 10_000;
const QUEUE_TRANSPORT_RETRY_MS = [2_000, 5_000] as const;
const MAX_QUEUE_TRANSPORT_ATTEMPTS = 3;
const ISSUED_WATCHDOG_MS = 10_000;
const RUNNING_WATCHDOG_MS = 60_000;
const FINAL_CLAIM_GRACE_MS = 60_000;
const MAX_SUCCESSOR_SUPERSESSIONS = 3;
const SUCCESSOR_RECONCILE_BACKOFF_MS = [0, 1_000, 2_000] as const;

function validIdentity(value: unknown): value is BotRoomIdentity {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const identity = value as Record<string, unknown>;
  return typeof identity.roomId === "string" && /^[0-9a-f-]{36}$/i.test(identity.roomId)
    && typeof identity.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(identity.roomCode);
}

function validMutationId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);
}

function validDue(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

const SUCCESSOR_COMPLETION_REASONS = ["version_advanced", "active_intent", "legacy_unfenced", "timer_missing", "timer_changed",
  "idle_conflict", "next_work_missing", "next_work_status", "next_work_due", "proof_invalid", "reconcile_exhausted",
  "obligation_missing", "room_stamp_changed", "prior_work_terminal", "timer_no_progress", "checkpoint_no_progress",
  "same_key_still_eligible"] as const;

function parsePriorCheckpoint(value: unknown): BotPriorCheckpointEvidence | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const checkpoint = value as Record<string, unknown>;
  if (checkpoint.kind === "timer" && Object.keys(checkpoint).sort().join(",") === "checkpointRef,dueAt,kind,timerKind"
    && typeof checkpoint.timerKind === "string" && checkpoint.timerKind.length > 0 && checkpoint.timerKind.length <= 64
    && typeof checkpoint.checkpointRef === "string" && checkpoint.checkpointRef.length > 0 && checkpoint.checkpointRef.length <= 512
    && validDue(checkpoint.dueAt)) {
    return { kind: "timer", timerKind: checkpoint.timerKind, checkpointRef: checkpoint.checkpointRef, dueAt: checkpoint.dueAt };
  }
  if (checkpoint.kind === "immediate_checkpoint" && Object.keys(checkpoint).sort().join(",") === "checkpointRef,kind"
    && typeof checkpoint.checkpointRef === "string" && checkpoint.checkpointRef.length > 0 && checkpoint.checkpointRef.length <= 512) {
    return { kind: "immediate_checkpoint", checkpointRef: checkpoint.checkpointRef };
  }
  return null;
}

function parseSuccessorFence(value: unknown): BotSuccessorFence | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fence = value as Record<string, unknown>;
  if (Object.keys(fence).sort().join(",") !== "generation,mutationVersion"
    || typeof fence.mutationVersion !== "number" || !Number.isSafeInteger(fence.mutationVersion) || fence.mutationVersion < 0
    || typeof fence.generation !== "number" || !Number.isSafeInteger(fence.generation) || fence.generation <= 0) return null;
  return { mutationVersion: fence.mutationVersion, generation: fence.generation };
}

function parseSuccessorObligation(value: unknown): BotCanonicalObligation | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obligation = value as Record<string, unknown>;
  if (obligation.kind === "bot_action" || obligation.kind === "human_action") {
    const allowedPacing = ["hero_selection", "response", "discard", "draw", "card", "skill", "peach_rescue", "end_turn"];
    const expectedKeys = obligation.kind === "bot_action" ? "actionRevision,actorId,kind,pacingKind" : "actionRevision,actorId,kind";
    if (Object.keys(obligation).sort().join(",") !== expectedKeys) return null;
    if (typeof obligation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(obligation.actorId)
      || typeof obligation.actionRevision !== "string" || obligation.actionRevision.length < 1 || obligation.actionRevision.length > 512) return null;
    if (obligation.kind === "bot_action") {
      if (!allowedPacing.includes(String(obligation.pacingKind))) return null;
      return { kind: "bot_action", actorId: obligation.actorId, actionRevision: obligation.actionRevision,
        pacingKind: obligation.pacingKind as Extract<BotCanonicalObligation, { kind: "bot_action" }>["pacingKind"] };
    }
    return { kind: "human_action", actorId: obligation.actorId, actionRevision: obligation.actionRevision };
  }
  if (obligation.kind === "timer" && typeof obligation.timerKind === "string" && /^[a-z_]{1,64}$/.test(obligation.timerKind)
    && typeof obligation.checkpointRef === "string" && obligation.checkpointRef.length > 0 && obligation.checkpointRef.length <= 256
    && validDue(obligation.dueAt) && Object.keys(obligation).sort().join(",") === "checkpointRef,dueAt,kind,timerKind") {
    return { kind: "timer", timerKind: obligation.timerKind, checkpointRef: obligation.checkpointRef, dueAt: obligation.dueAt };
  }
  if (obligation.kind === "immediate_checkpoint" && typeof obligation.checkpointKind === "string"
    && /^[a-z_]{1,64}$/.test(obligation.checkpointKind) && typeof obligation.checkpointRef === "string"
    && obligation.checkpointRef.length > 0 && obligation.checkpointRef.length <= 256
    && Object.keys(obligation).sort().join(",") === "checkpointKind,checkpointRef,kind") {
    return { kind: "immediate_checkpoint", checkpointKind: obligation.checkpointKind, checkpointRef: obligation.checkpointRef };
  }
  if (obligation.kind === "terminal" && Object.keys(obligation).join(",") === "kind") return { kind: "terminal" };
  if (obligation.kind === "missing" && Object.keys(obligation).join(",") === "kind") return { kind: "missing" };
  if (obligation.kind === "invalid" && typeof obligation.code === "string"
    && /^[a-z_]{1,64}$/.test(obligation.code) && Object.keys(obligation).sort().join(",") === "code,kind") {
    return { kind: "invalid", code: obligation.code };
  }
  return null;
}

function parseSuccessorObservation(value: unknown): BotSuccessorObservation | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const observation = value as Record<string, unknown>;
  if (Object.keys(observation).sort().join(",") !== "obligation,roomStamp,successorFence") return null;
  const successorFence = parseSuccessorFence(observation.successorFence);
  const obligation = parseSuccessorObligation(observation.obligation);
  const roomStamp = observation.roomStamp;
  if (!successorFence || !obligation || roomStamp !== null
    && (typeof roomStamp !== "string" || !/^[a-f0-9]{64}$/.test(roomStamp))
    || roomStamp === null && obligation.kind !== "missing"
    || roomStamp !== null && obligation.kind === "missing") return null;
  return { successorFence, obligation, roomStamp: roomStamp as string | null };
}

function parseLegacyObservationFields(value: Record<string, unknown>) {
  const successorFence = parseSuccessorFence(value.successorFence);
  const rawObligation = value.successorObligation;
  let successorObligation = parseSuccessorObligation(rawObligation);
  if (successorObligation === null && rawObligation && typeof rawObligation === "object" && !Array.isArray(rawObligation)) {
    const legacy = rawObligation as Record<string, unknown>;
    if (legacy.kind === "timer" && typeof legacy.identity === "string") {
      successorObligation = parseSuccessorObligation({ kind: "timer", timerKind: legacy.timerKind,
        checkpointRef: legacy.identity, dueAt: legacy.dueAt });
    } else if (legacy.kind === "immediate_checkpoint" && typeof legacy.identity === "string") {
      successorObligation = parseSuccessorObligation({ kind: "immediate_checkpoint", checkpointKind: legacy.checkpointKind,
        checkpointRef: legacy.identity });
    }
  }
  if (value.successorFence !== undefined && !successorFence
    || value.successorObligation !== undefined && !successorObligation) return null;
  return { ...(successorFence ? { successorFence } : {}), ...(successorObligation ? { successorObligation } : {}) };
}

function normalizeSuccessorRecovery(value: unknown): SuccessorRecovery {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { consecutive: 0, recheckUsed: false };
  }
  const recovery = value as Record<string, unknown>;
  const consecutive = typeof recovery.consecutive === "number" && Number.isSafeInteger(recovery.consecutive)
    ? Math.max(0, Math.min(MAX_SUCCESSOR_SUPERSESSIONS, recovery.consecutive)) : 0;
  const reason = typeof recovery.lastReason === "string" && SUCCESSOR_COMPLETION_REASONS.includes(recovery.lastReason as BotSuccessorCompletionReason)
    ? recovery.lastReason as BotSuccessorCompletionReason : undefined;
  return { consecutive, recheckUsed: recovery.recheckUsed === true
    || recovery.unfencedUsed === true || recovery.mismatchRetryUsed === true, ...(reason ? { lastReason: reason } : {}) };
}

type BotCompletionValidationCode = "result_shape" | "successor_observation" | "legacy_successor_observation"
  | "completed_decision_id" | "next_obligation" | "deferred_result" | "retry_result" | "idle_result"
  | "failed_result" | "unknown_result_kind" | "successor_fence" | "successor_obligation"
  | "successor_obligation_keys" | "successor_obligation_identity" | "successor_obligation_revision"
  | "successor_obligation_pacing" | "successor_room_stamp";

function invalidSuccessorObligationCode(value: unknown): BotCompletionValidationCode {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "successor_obligation";
  const obligation = value as Record<string, unknown>;
  if (obligation.kind === "bot_action" || obligation.kind === "human_action") {
    const expectedKeys = obligation.kind === "bot_action" ? "actionRevision,actorId,kind,pacingKind" : "actionRevision,actorId,kind";
    if (Object.keys(obligation).sort().join(",") !== expectedKeys) return "successor_obligation_keys";
    if (typeof obligation.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(obligation.actorId)) return "successor_obligation_identity";
    if (typeof obligation.actionRevision !== "string" || obligation.actionRevision.length < 1
      || obligation.actionRevision.length > 512) return "successor_obligation_revision";
    if (obligation.kind === "bot_action"
      && !["hero_selection", "response", "discard", "draw", "card", "skill", "peach_rescue", "end_turn"]
        .includes(String(obligation.pacingKind))) return "successor_obligation_pacing";
  }
  return "successor_obligation";
}

function parseCompletion(value: unknown): { result: BotProgressCompletion | null; validationCode?: BotCompletionValidationCode } {
  const reject = (validationCode: BotCompletionValidationCode) => ({ result: null, validationCode });
  if (!value || typeof value !== "object" || Array.isArray(value)) return reject("result_shape");
  const result = value as Record<string, unknown>;
  const observation = parseSuccessorObservation(result.successorObservation);
  const legacyObservation = parseLegacyObservationFields(result);
  const completedDecisionId = result.completedDecisionId === undefined ? undefined
    : validMutationId(result.completedDecisionId) ? result.completedDecisionId : null;
  if (observation === null) {
    const rawObservation = result.successorObservation;
    if (rawObservation && typeof rawObservation === "object" && !Array.isArray(rawObservation)) {
      const raw = rawObservation as Record<string, unknown>;
      const fence = parseSuccessorFence(raw.successorFence);
      const obligation = parseSuccessorObligation(raw.obligation);
      const roomStamp = raw.roomStamp;
      if (!fence) return reject("successor_fence");
      if (!obligation) return reject(invalidSuccessorObligationCode(raw.obligation));
      if (roomStamp !== null && (typeof roomStamp !== "string" || !/^[a-f0-9]{64}$/.test(roomStamp))
        || roomStamp === null && obligation.kind !== "missing"
        || roomStamp !== null && obligation.kind === "missing") return reject("successor_room_stamp");
    }
    return reject("successor_observation");
  }
  if (!legacyObservation) return reject("legacy_successor_observation");
  if (completedDecisionId === null) return reject("completed_decision_id");
  if (result.kind === "retryable_error" && result.stage === "reconcile" && result.code === "work_missing") {
    if (result.decisionId !== undefined) return reject("retry_result");
    if (!observation) return reject("successor_observation");
    if (observation.obligation.kind !== "bot_action") return reject("successor_obligation");
  }
  const shared = { ...(completedDecisionId ? { completedDecisionId } : {}),
    ...(observation ? { successorObservation: observation } : {}), ...legacyObservation };
  if (result.kind === "committed_or_stale") {
    const next = parseNext(result.next);
    if (!next) return reject("next_obligation");
    return { result: { kind: "committed_or_stale", ...shared, next } };
  }
  if (result.kind === "deferred" && ["early", "hold", "room_lease", "work_lease", "active_intent"].includes(String(result.reason)) && validDue(result.until)) {
    return { result: { kind: "deferred", ...shared, reason: result.reason as Extract<BotProgressCompletion, { kind: "deferred" }>['reason'], until: result.until } };
  }
  if (result.kind === "retryable_error" && validStage(result.stage) && validErrorCode(result.code) && validDue(result.retryAt)
    && (result.decisionId === undefined || validMutationId(result.decisionId))) {
    return { result: { kind: "retryable_error", ...shared, stage: result.stage, code: result.code, retryAt: result.retryAt,
      ...(typeof result.decisionId === "string" ? { decisionId: result.decisionId } : {}) } };
  }
  if (result.kind === "idle" && ["human", "terminal", "missing"].includes(String(result.reason))) {
    return { result: { kind: "idle", ...shared, reason: result.reason as Extract<BotProgressCompletion, { kind: "idle" }>['reason'] } };
  }
  if (result.kind === "failed" && validStage(result.stage) && validErrorCode(result.code)) {
    if (result.decisionId !== undefined && !validMutationId(result.decisionId)) return reject("failed_result");
    const priorCheckpoint = parsePriorCheckpoint(result.priorCheckpoint);
    if (priorCheckpoint === null) return reject("failed_result");
    return { result: { kind: "failed", ...shared, stage: result.stage, code: result.code,
      ...(typeof result.decisionId === "string" ? { decisionId: result.decisionId } : {}),
      ...(priorCheckpoint ? { priorCheckpoint } : {}),
    } };
  }
  if (result.kind === "deferred") return reject("deferred_result");
  if (result.kind === "retryable_error") return reject("retry_result");
  if (result.kind === "idle") return reject("idle_result");
  if (result.kind === "failed") return reject("failed_result");
  return reject(typeof result.kind === "string" ? "unknown_result_kind" : "result_shape");
}

function isSnapshotDerivedCompletion(result: BotProgressCompletion): boolean {
  if (result.kind === "committed_or_stale" || result.kind === "idle") return true;
  if (result.kind === "deferred" || result.kind === "retryable_error") return Boolean(result.successorObservation);
  return result.kind === "failed" && result.stage === "reconcile";
}

function expectedNextKind(result: BotProgressCompletion): BotSuccessorExpectedNextKind {
  if (result.kind === "committed_or_stale") {
    return result.next.kind === "bot" ? "bot" : result.next.kind === "timer" ? "timer"
      : result.next.kind === "reconcile" ? "reconcile"
      : result.next.reason === "human" ? "human" : "terminal";
  }
  if (result.kind === "idle") return result.reason === "human" ? "human" : result.reason === "terminal" ? "terminal" : "unknown";
  if (result.kind === "failed") return "failed";
  return "retry";
}

function successorObligationMatches(result: BotProgressCompletion): boolean {
  if (result.kind === "retryable_error" && result.stage === "reconcile" && result.code === "work_missing") {
    return Boolean(result.successorObservation && result.successorObservation.obligation.kind === "bot_action");
  }
  if (result.kind !== "committed_or_stale" && result.kind !== "idle"
    && !(result.kind === "failed" && result.stage === "reconcile")
    && !(result.kind === "deferred" && result.successorObservation)) {
    return true;
  }
  const observation = result.successorObservation;
  if (!observation) return false;
  const obligation = observation.obligation;
  if (!obligation) return false;
  if (result.kind === "committed_or_stale") {
    if (result.next.kind === "bot") return obligation.kind === "bot_action"
      && obligation.actorId === result.next.actionKey.actorId
      && obligation.actionRevision === result.next.actionKey.revision;
    if (result.next.kind === "reconcile") return obligation.kind === "bot_action";
    if (result.next.kind === "timer") {
      if (result.next.timerKind === "immediate_checkpoint") return obligation.kind === "immediate_checkpoint"
        && obligation.checkpointRef === result.next.checkpointIdentity;
      return obligation.kind === "timer" && obligation.timerKind === result.next.timerKind
        && obligation.checkpointRef === result.next.timerIdentity && obligation.dueAt === result.next.dueAt;
    }
    return result.next.reason === "human" ? obligation.kind === "human_action" : obligation.kind === "terminal";
  }
  if (result.kind === "idle") return result.reason === "human" ? obligation.kind === "human_action"
    : result.reason === "terminal" ? obligation.kind === "terminal" : obligation.kind === "missing";
  if (result.kind === "deferred") {
    if (obligation.kind === "bot_action" || obligation.kind === "timer" || obligation.kind === "immediate_checkpoint") return true;
    // A valid room/work lease can temporarily prevent stale-Work cleanup at
    // an otherwise stable human boundary. That is a real deferral until the
    // lease expiry, not an idle contradiction that should spend recheck budget.
    return (result.reason === "room_lease" || result.reason === "work_lease") && obligation.kind === "human_action";
  }
  if (result.kind !== "failed") return true;
  if (result.code === "canonical_timer_no_progress") {
    return result.priorCheckpoint?.kind === "timer" && obligation.kind === "timer"
      && obligation.timerKind === result.priorCheckpoint.timerKind
      && obligation.checkpointRef === result.priorCheckpoint.checkpointRef
      && obligation.dueAt === result.priorCheckpoint.dueAt;
  }
  if (result.code === "canonical_checkpoint_no_progress") {
    return result.priorCheckpoint?.kind === "immediate_checkpoint" && obligation.kind === "immediate_checkpoint"
      && obligation.checkpointRef === result.priorCheckpoint.checkpointRef;
  }
  if (result.code === "same_key_still_eligible") return result.stage === "reconcile" && Boolean(result.decisionId)
    && obligation.kind === "bot_action";
  return obligation.kind === "invalid" && obligation.code === result.code;
}

function successorMismatchReason(result: BotProgressCompletion): BotSuccessorCompletionReason | null {
  if (result.kind === "committed_or_stale") {
    if (result.next.kind === "timer") return "timer_changed";
    if (result.next.kind === "bot") return "next_work_status";
    if (result.next.kind === "reconcile") return "next_work_missing";
    return "idle_conflict";
  }
  if (result.kind === "idle" || result.kind === "deferred") return "idle_conflict";
  return null;
}

function stableRecheckError(reason: BotSuccessorCompletionReason): BotProgressErrorCode {
  if (reason === "timer_missing" || reason === "timer_changed") return "canonical_timer_no_progress";
  if (reason === "next_work_missing") return "work_missing";
  if (reason === "next_work_status") return "same_key_still_eligible";
  if (reason === "obligation_missing") return "invalid_completion";
  if (reason === "legacy_unfenced" || reason === "reconcile_exhausted") return "successor_reconcile_exhausted";
  if (reason === "prior_work_terminal") return "d1_unavailable";
  return "invalid_completion";
}

function parseNext(value: unknown): BotProgressNext | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const next = value as Record<string, unknown>;
  if (next.kind === "bot" && next.actionKey && typeof next.actionKey === "object" && !Array.isArray(next.actionKey)) {
    const key = next.actionKey as Record<string, unknown>;
    if (typeof key.roomId !== "string" || !/^[0-9a-f-]{36}$/i.test(key.roomId)
      || typeof key.actorId !== "string" || !/^[0-9a-f-]{36}$/i.test(key.actorId)
      || typeof key.revision !== "string" || !key.revision.trim() || key.revision.length > 512
      || !validMutationId(next.decisionId) || !validDue(next.dueAt)) return null;
    const issueProbe = parseBotActionIssueProbe(key.issueProbe);
    if (key.issueProbe !== undefined && !issueProbe) return null;
    return { kind: "bot", actionKey: { roomId: key.roomId, actorId: key.actorId, revision: key.revision,
      ...(issueProbe ? { issueProbe } : {}) }, decisionId: next.decisionId, dueAt: next.dueAt };
  }
  if (next.kind === "timer" && validDue(next.dueAt)
    && (next.timerKind === undefined || typeof next.timerKind === "string" && /^[a-z_]{1,64}$/.test(next.timerKind))
    && (next.timerIdentity === undefined || typeof next.timerIdentity === "string"
      && next.timerIdentity.length > 0 && next.timerIdentity.length <= 256)
    && (next.checkpointIdentity === undefined || typeof next.checkpointIdentity === "string"
      && next.checkpointIdentity.length > 0 && next.checkpointIdentity.length <= 256)
    && (next.timerKind === "immediate_checkpoint" ? typeof next.checkpointIdentity === "string" && next.timerIdentity === undefined
      : next.checkpointIdentity === undefined)) {
    return { kind: "timer", dueAt: next.dueAt,
      ...(typeof next.timerKind === "string" ? { timerKind: next.timerKind } : {}),
      ...(typeof next.timerIdentity === "string" ? { timerIdentity: next.timerIdentity } : {}),
      ...(typeof next.checkpointIdentity === "string" ? { checkpointIdentity: next.checkpointIdentity } : {}) };
  }
  if (next.kind === "reconcile" && validDue(next.dueAt) && Object.keys(next).sort().join(",") === "dueAt,kind") {
    return { kind: "reconcile", dueAt: next.dueAt };
  }
  if (next.kind === "idle" && ["human", "terminal"].includes(String(next.reason))) {
    return { kind: "idle", reason: next.reason as "human" | "terminal" };
  }
  return null;
}

function parseBotActionIssueProbe(value: unknown): BotActionIssueProbe | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const probe = value as Record<string, unknown>;
  if (probe.effect === "bumper_harvest") {
    if (!["actorSeat", "sourceSeat"].every((key) => Number.isInteger(probe[key]) && (probe[key] as number) >= 0 && (probe[key] as number) <= 3)
      || !Number.isInteger(probe.participantIndex) || (probe.participantIndex as number) < 1 || (probe.participantIndex as number) > 4
      || !Number.isInteger(probe.participantCount) || (probe.participantCount as number) < 1 || (probe.participantCount as number) > 4
      || !Number.isInteger(probe.availableCount) || (probe.availableCount as number) < 0 || (probe.availableCount as number) > 4
      || probe.interactionId !== undefined && (typeof probe.interactionId !== "string" || probe.interactionId.length > 128)
      || probe.choiceDeadlineAt !== undefined && !validDue(probe.choiceDeadlineAt)
      || probe.completeAt !== undefined && !validDue(probe.completeAt)) return null;
    return { effect: "bumper_harvest", actorSeat: probe.actorSeat as number, sourceSeat: probe.sourceSeat as number,
      participantIndex: probe.participantIndex as number, participantCount: probe.participantCount as number,
      availableCount: probe.availableCount as number,
      ...(typeof probe.interactionId === "string" ? { interactionId: probe.interactionId } : {}),
      ...(typeof probe.choiceDeadlineAt === "number" ? { choiceDeadlineAt: probe.choiceDeadlineAt } : {}),
      ...(typeof probe.completeAt === "number" ? { completeAt: probe.completeAt } : {}) } satisfies BotHarvestIssueProbe;
  }
  const counts = probe.candidateCounts;
  if (!(probe.effect === "burning_bridges" || probe.effect === "steal")
    || !Number.isInteger(probe.actorSeat) || (probe.actorSeat as number) < 0 || (probe.actorSeat as number) > 3
    || !Number.isInteger(probe.targetSeat) || (probe.targetSeat as number) < 0 || (probe.targetSeat as number) > 3
    || !counts || typeof counts !== "object" || Array.isArray(counts)) return null;
  const zoneCounts = counts as Record<string, unknown>;
  if (!["hand", "equipment", "judgement"].every((key) => Number.isInteger(zoneCounts[key])
    && (zoneCounts[key] as number) >= 0 && (zoneCounts[key] as number) <= 108)) return null;
  return { effect: probe.effect, actorSeat: probe.actorSeat as number, targetSeat: probe.targetSeat as number,
    candidateCounts: { hand: zoneCounts.hand as number, equipment: zoneCounts.equipment as number,
      judgement: zoneCounts.judgement as number } } as const;
}

function validStage(value: unknown): value is BotProgressStage {
  return ["prepare", "claim", "reconcile", "dispatch", "canonical_commit", "alarm_set", "queue_send", "queue_claim", "complete", "d1_read"].includes(String(value));
}

function validErrorCode(value: unknown): value is BotProgressErrorCode {
  return ["mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch", "d1_unavailable", "work_missing",
    "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed", "transport_exhausted", "claim_timeout",
    "lease_fence_rejected", "invalid_completion", "unknown_resolving_checkpoint", "unowned_active_state",
    "canonical_checkpoint_no_progress", "canonical_timer_no_progress", "successor_reconcile_exhausted"].includes(String(value));
}

function initialState(identity: BotRoomIdentity): StoredBotProgress {
  return { ...identity, version: 2, state: "idle", generation: 0, dueAt: null, ticketId: null, runToken: null, watchdogAt: null,
    attempt: 0, transportAttempts: 0, sendAttempts: [], lastError: null, actionKey: null, mutationVersion: 0, mutationIntents: {},
    successorRecovery: normalizeSuccessorRecovery(undefined),
    completedTicketId: null, completedRunToken: null, lifecycle: initialBotTestLifecycle() };
}

function clearIssuedDelivery(state: StoredBotProgress) {
  state.issuedAt = null;
  state.sendAttemptOrdinal = null;
  state.sendAttemptPossibleAt = null;
  state.sendAttempts = [];
  state.lastPublishAcceptedAt = null;
  state.lastPossiblePublishAt = null;
  state.lastSendOutcome = null;
  state.finalClaimDeadline = null;
}

function normalizeIssuedDelivery(state: StoredBotProgress, now: number) {
  if (state.state !== "issued") return state;
  const deliveryMetadataMissing = state.lastSendOutcome === undefined;
  if (!validDue(state.issuedAt)) state.issuedAt = validDue(state.dueAt) ? state.dueAt : now;
  if (!Number.isSafeInteger(state.sendAttemptOrdinal) || (state.sendAttemptOrdinal ?? 0) < 1
    || (state.sendAttemptOrdinal ?? 0) > MAX_QUEUE_TRANSPORT_ATTEMPTS) {
    state.sendAttemptOrdinal = state.transportAttempts > 0
      ? Math.min(MAX_QUEUE_TRANSPORT_ATTEMPTS, state.transportAttempts) : null;
  }
  if (state.sendAttemptPossibleAt === undefined) {
    state.sendAttemptPossibleAt = state.transportAttempts > 0
      ? state.lastPossiblePublishAt ?? state.lastPublishAcceptedAt ?? state.issuedAt : null;
  } else if (state.sendAttemptPossibleAt !== null && !validDue(state.sendAttemptPossibleAt)) {
    state.sendAttemptPossibleAt = null;
  }
  if (!validDue(state.lastPublishAcceptedAt)) state.lastPublishAcceptedAt = null;
  if (state.lastPossiblePublishAt === undefined) {
    state.lastPossiblePublishAt = state.transportAttempts > 0 ? now : null;
  } else if (state.lastPossiblePublishAt !== null && !validDue(state.lastPossiblePublishAt)) {
    state.lastPossiblePublishAt = null;
  }
  if (!["accepted", "rejected", "unknown"].includes(String(state.lastSendOutcome))) {
    // Legacy issued records cannot prove delivery or rejection. Treat them as
    // possibly published so recovery remains bounded but does not fail early.
    state.lastSendOutcome = state.transportAttempts > 0 ? "unknown" : null;
  }
  if (!validDue(state.finalClaimDeadline)) state.finalClaimDeadline = null;
  const currentOrdinal = state.sendAttemptOrdinal ?? 0;
  const existingAttempts = Array.isArray(state.sendAttempts) ? state.sendAttempts : null;
  const normalizedAttempts = new Map<number, QueueSendAttempt>();
  if (existingAttempts) {
    for (const attempt of existingAttempts) {
      if (!attempt || !Number.isSafeInteger(attempt.ordinal) || attempt.ordinal < 1
        || attempt.ordinal > MAX_QUEUE_TRANSPORT_ATTEMPTS || attempt.ordinal > state.transportAttempts
        || !validDue(attempt.possibleAt)
        || !["pending", "accepted", "rejected", "unknown"].includes(String(attempt.status))) continue;
      const completedAt = validDue(attempt.completedAt) ? attempt.completedAt : null;
      normalizedAttempts.set(attempt.ordinal, {
        ordinal: attempt.ordinal,
        possibleAt: attempt.possibleAt,
        completedAt,
        status: attempt.status,
      });
    }
  }
  const fallbackPossibleAt = validDue(state.sendAttemptPossibleAt) ? state.sendAttemptPossibleAt
    : state.issuedAt ?? state.lastPossiblePublishAt ?? state.lastPublishAcceptedAt ?? now;
  for (let ordinal = 1; ordinal <= state.transportAttempts; ordinal += 1) {
    if (normalizedAttempts.has(ordinal)) continue;
    const isCurrent = ordinal === currentOrdinal;
    const status = isCurrent && ["accepted", "rejected", "unknown"].includes(String(state.lastSendOutcome))
      ? state.lastSendOutcome as QueueSendAttempt["status"] : "unknown";
    normalizedAttempts.set(ordinal, {
      ordinal,
      possibleAt: isCurrent && validDue(state.sendAttemptPossibleAt) ? state.sendAttemptPossibleAt : fallbackPossibleAt,
      completedAt: status === "accepted" ? state.lastPublishAcceptedAt ?? null
        : status === "unknown" ? state.lastPossiblePublishAt ?? null : null,
      status,
    });
  }
  state.sendAttempts = [...normalizedAttempts.values()].sort((left, right) => left.ordinal - right.ordinal)
    .slice(0, MAX_QUEUE_TRANSPORT_ATTEMPTS);
  if (state.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS && deliveryMetadataMissing && state.finalClaimDeadline === null) {
    state.finalClaimDeadline = now + FINAL_CLAIM_GRACE_MS;
    state.lastPossiblePublishAt = now;
  }
  return state;
}

function definiteQueueSendRejection(error: unknown) {
  return Boolean(error && typeof error === "object"
    && (error as { code?: unknown }).code === "QUEUE_SEND_REJECTED");
}

function earliestIntentExpiry(state: StoredBotProgress) {
  const due = Object.values(state.mutationIntents).map(({ expiresAt }) => expiresAt).filter(validDue);
  return due.length ? Math.min(...due) : null;
}

function latestPossiblePublishAt(state: StoredBotProgress) {
  const attemptEvidence = (state.sendAttempts ?? []).flatMap((attempt) => attempt.status === "rejected" ? []
    : [attempt.completedAt ?? attempt.possibleAt]);
  const values = [state.lastPublishAcceptedAt, state.lastPossiblePublishAt,
    state.lastSendOutcome === "unknown" ? state.sendAttemptPossibleAt : null,
    ...attemptEvidence].filter(validDue);
  return values.length ? Math.max(...values) : null;
}
function hasPossibleQueueDelivery(state: StoredBotProgress) {
  return (state.sendAttempts ?? []).some((attempt) => attempt.status !== "rejected")
    || latestPossiblePublishAt(state) !== null
    || state.lastSendOutcome === "unknown" || state.lastSendOutcome === "accepted";
}
function finalClaimGraceDeadline(state: StoredBotProgress, now: number) {
  if (validDue(state.finalClaimDeadline)) return state.finalClaimDeadline;
  const latestPossibleAt = latestPossiblePublishAt(state);
  // Arm the final grace once from durable send evidence (or this transition if
  // an older record has no timestamp). A still-pending Queue promise is not
  // new completion evidence and must not rebase the deadline on every alarm.
  return (latestPossibleAt ?? now) + FINAL_CLAIM_GRACE_MS;
}

function removeExpiredMutationIntents(state: StoredBotProgress, now: number) {
  let removed = false;
  for (const [id, intent] of Object.entries(state.mutationIntents)) {
    if (intent.expiresAt <= now) {
      delete state.mutationIntents[id];
      removed = true;
    }
  }
  // Expiry changes which canonical observations may safely own a successor.
  // Keep the version monotonic so a prior snapshot can never become current
  // again when its durable mutation intent disappears.
  if (removed) state.mutationVersion += 1;
  return removed;
}

function armExpiredIntentWake(state: StoredBotProgress, now: number) {
  if (!mayScheduleBotTestWork(state.lifecycle)) return;
  if (state.state === "idle" || state.state === "failed") {
    state.state = "scheduled";
    state.generation += 1;
    state.dueAt = now;
    state.ticketId = null;
    state.runToken = null;
    state.watchdogAt = null;
    state.actionKey = null;
    state.transportAttempts = 0;
    state.lastError = null;
  } else if (state.state === "scheduled" || state.state === "retry_scheduled") {
    state.state = "scheduled";
    state.dueAt = Math.min(state.dueAt ?? now, now);
  } else if (state.state === "issued" || state.state === "running") {
    if (state.state === "issued") {
      state.watchdogAt ??= now + ISSUED_WATCHDOG_MS;
    } else {
      state.watchdogAt = Math.min(state.watchdogAt ?? now, now);
    }
  }
}

function nextAlarmAt(state: StoredBotProgress) {
  const scheduleDue = Object.keys(state.mutationIntents).length || state.state === "issued" || state.state === "running" ? null : state.dueAt;
  const lifecycle = normalizeBotTestLifecycle(state.lifecycle);
  const lifecycleDue = lifecycle.closure === "closed" || lifecycle.closure === "failed" ? null
    : lifecycle.closure === "draining" ? null : lifecycle.smokeExpiresAt;
  const candidates = [scheduleDue, state.watchdogAt, earliestIntentExpiry(state), lifecycleDue]
    .filter((value): value is number => value !== null && Number.isSafeInteger(value));
  return candidates.length ? Math.min(...candidates) : null;
}

function publicStatus(state: StoredBotProgress): BotProgressStatus {
  return { roomId: state.roomId, roomCode: state.roomCode, state: state.state, generation: state.generation,
    dueAt: state.dueAt, ticketId: state.ticketId, watchdogAt: state.watchdogAt, attempt: Math.min(3, state.attempt),
    transportAttempts: Math.min(MAX_QUEUE_TRANSPORT_ATTEMPTS, state.transportAttempts),
    lastError: state.lastError, hasActionKey: state.actionKey !== null,
    mutationIntentCount: Object.keys(state.mutationIntents).length, mutationVersion: state.mutationVersion, durable: true };
}

/**
 * One SQLite Durable Object per immutable room UUID. It is the only scheduler:
 * Queue carries a single fenced execution ticket and never decides a successor.
 */
export class BotProgressAlarm {
  private mutationTail: Promise<void> = Promise.resolve();
  private failNextMutationFinishAckAfterCommit = false;

  constructor(
    private readonly state: BotProgressDurableObjectState,
    private readonly env: BotProgressDurableObjectEnv,
    private readonly dependencies: BotProgressDurableObjectDependencies = {},
  ) {}

  private now() { return this.dependencies.now?.() ?? Date.now(); }
  private uuid() { return this.dependencies.uuid?.() ?? crypto.randomUUID(); }

  private timingContext(): BotSchedulerDiagnosticContext {
    return { enabled: this.env.BOT_DIAGNOSTICS_ENABLED === "true",
      issueDiagnosticsEnabled: this.env.BOT_ISSUE_DIAGNOSTICS_ENABLED === "true", privateStagingEnabled: false,
      scriptVersion: this.env.CF_VERSION_METADATA?.id ?? (this.env.WTK_TEST_CAPABILITIES === "1" ? "local-test" : "unavailable"),
      wakeSource: "queue" };
  }

  private completionDiagnosticContext(identity: BotRoomIdentity): BotSchedulerDiagnosticContext {
    const context = this.timingContext();
    context.roomId = identity.roomId;
    context.roomCode = identity.roomCode;
    context.persistIssueDiagnostic = (record) => this.appendIssueDiagnostic(identity, record);
    return context;
  }

  private progressIssueFacts(state: StoredBotProgress) {
    const probe = state.actionKey?.issueProbe;
    const harvest = probe?.effect === "bumper_harvest" ? probe : null;
    return {
      roomId: state.roomId,
      actionRevision: state.actionKey?.revision,
      decisionId: state.actionKey?.decisionId,
      ticketId: state.ticketId ?? undefined,
      effect: harvest ? "bumper_harvest" as const : "bot_progress" as const,
      ...(harvest ? {
        actorSeat: harvest.actorSeat, sourceSeat: harvest.sourceSeat,
        participantIndex: harvest.participantIndex, participantCount: harvest.participantCount,
        availableCount: harvest.availableCount,
        ...(harvest.interactionId ? { interactionId: harvest.interactionId } : {}),
      } : {}),
    };
  }

  private async emitRuntimeTiming(context: BotSchedulerDiagnosticContext, state: StoredBotProgress,
    stage: BotRuntimeTimingStage, elapsedMs: number, attempt?: number, atMs = this.now()) {
    const decisionId = state.actionKey?.decisionId ?? state.ticketId;
    if (!decisionId) return;
    context.roomId = state.roomId;
    emitBotDiagnostic(context, { event: "bot_runtime_timing", roomCode: state.roomCode, decisionId, stage,
      elapsedMs, atMs, ...(state.actionKey ? { dueAtMs: state.actionKey.dueAt } : {}),
      ...(state.ticketId ? { ticketId: state.ticketId } : {}), generation: state.generation,
      attempt: attempt ?? Math.max(1, state.transportAttempts) });
    const issueProbe = state.actionKey?.issueProbe;
    const targetCardIssueProbe = issueProbe?.effect === "burning_bridges" || issueProbe?.effect === "steal";
    const issueStage = stage === "queue_send_start" ? "queue_send_started"
      : targetCardIssueProbe && stage === "queue_send_end" ? "queue_published"
        : targetCardIssueProbe && stage === "queue_send_failed" ? "queue_send_failed"
          : stage === "alarm_entry" || stage === "alarm_retry_entry" ? "alarm_fired"
            : targetCardIssueProbe && stage === "claim" ? "queue_claimed" : null;
    context.roomId = state.roomId;
    context.roomCode = state.roomCode;
    context.persistIssueDiagnostic = (record) => this.appendIssueDiagnostic(
      { roomId: state.roomId, roomCode: state.roomCode }, record,
      stage === "alarm_entry" || stage === "alarm_retry_entry" || stage === "claim",
    );
    if (!issueStage) return;
    const commonEvent = {
      stage: issueStage,
      result: stage === "queue_send_end" ? "scheduled" as const : stage === "queue_send_failed" || stage === "queue_send_unknown" ? "retry" as const : undefined,
      generation: state.generation,
      attempt: attempt ?? Math.max(1, state.transportAttempts),
      availableDelayMs: Math.max(0, ((state.actionKey?.dueAt ?? state.dueAt) ?? atMs) - atMs),
      runtimeState: state.state,
      dueAt: state.actionKey?.dueAt ?? state.dueAt ?? undefined,
      alarmAt: await this.state.storage.getAlarm(),
      watchdogAt: state.watchdogAt ?? undefined,
      ...(state.sendAttemptOrdinal === null || state.sendAttemptOrdinal === undefined
        ? {} : { sendAttemptOrdinal: state.sendAttemptOrdinal }),
      ...(state.sendAttemptPossibleAt === null || state.sendAttemptPossibleAt === undefined
        ? {} : { sendAttemptPossibleAt: state.sendAttemptPossibleAt }),
      ...(stage === "queue_send_failed" ? { errorCode: "queue_send_failed" as const } : {}),
    };
    if (issueProbe && issueProbe.effect !== "bumper_harvest") {
      await emitTargetCardIssueDiagnostic(context, {
        roomId: state.roomId,
        actionRevision: state.actionKey?.revision ?? "",
        ...issueProbe,
      }, {
        stage: issueStage,
        phase: "response",
        result: commonEvent.result,
        generation: state.generation,
        attempt: commonEvent.attempt,
        availableDelayMs: commonEvent.availableDelayMs,
      });
      return;
    }
    const harvestProbe = issueProbe?.effect === "bumper_harvest" ? issueProbe : null;
    await emitBotProgressIssueDiagnostic(context, this.progressIssueFacts(state), {
      ...commonEvent,
      ...(harvestProbe ? {
        deadlineState: harvestProbe.completeAt ? "settlement" as const : harvestProbe.choiceDeadlineAt ? "choice" as const : "none" as const,
        ...(harvestProbe.choiceDeadlineAt ? { choiceDeadlineAt: harvestProbe.choiceDeadlineAt } : {}),
        ...(harvestProbe.completeAt ? { completeAt: harvestProbe.completeAt } : {}),
        candidateCount: harvestProbe.availableCount,
      } : {}),
    });
  }

  private async emitDeliveryEvent(state: StoredBotProgress, stage: Parameters<typeof emitBotProgressIssueDiagnostic>[2]["stage"],
    event: Omit<Parameters<typeof emitBotProgressIssueDiagnostic>[2], "stage">) {
    const identity = { roomId: state.roomId, roomCode: state.roomCode };
    await emitBotProgressIssueDiagnostic(this.completionDiagnosticContext(identity), this.progressIssueFacts(state), {
      stage,
      generation: state.generation,
      attempt: Math.max(0, Math.min(MAX_QUEUE_TRANSPORT_ATTEMPTS, state.transportAttempts)),
      runtimeState: state.state,
      ...(state.sendAttemptOrdinal === null || state.sendAttemptOrdinal === undefined
        ? {} : { sendAttemptOrdinal: state.sendAttemptOrdinal }),
      ...(state.sendAttemptPossibleAt === null || state.sendAttemptPossibleAt === undefined
        ? {} : { sendAttemptPossibleAt: state.sendAttemptPossibleAt }),
      issuedAt: state.issuedAt ?? undefined,
      lastPublishAcceptedAt: state.lastPublishAcceptedAt ?? null,
      lastPossiblePublishAt: state.lastPossiblePublishAt ?? null,
      finalClaimDeadline: state.finalClaimDeadline ?? null,
      watchdogAt: state.watchdogAt ?? undefined,
      transportAttempts: state.transportAttempts,
      ...event,
    });
  }

  private async serialized<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.mutationTail;
    let release = () => {};
    this.mutationTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await work(); } finally { release(); }
  }

  private async appendIssueDiagnostic(identity: BotRoomIdentity, value: Record<string, unknown>, alreadySerialized = false) {
    const append = async () => {
      await this.load(identity);
      const record = sanitizePersistedBotIssueDiagnostic(value);
      if (!record) throw new Error("bot_issue_diagnostic_invalid_record");
      const previous = await this.state.storage.get<StoredIssueDiagnostics>(ISSUE_DIAGNOSTICS_STORAGE_KEY);
      const cutoff = this.now() - ISSUE_DIAGNOSTICS_RETENTION_MS;
      const existing = previous?.version === 1 && Array.isArray(previous.records) ? previous.records : [];
      const existingCritical = previous?.version === 1 && Array.isArray(previous.criticalRecords) ? previous.criticalRecords : [];
      let droppedRecords = Number.isSafeInteger(previous?.droppedRecords) ? previous!.droppedRecords : 0;
      const allExisting = [...existing, ...existingCritical];
      const byEvent = new Map<string, StoredIssueDiagnostic>();
      for (const item of allExisting) {
        const safeRecord = item && sanitizePersistedBotIssueDiagnostic(item.record);
        if (!safeRecord || !Number.isSafeInteger(item.sequence) || Date.parse(String(safeRecord.eventTimeUtc)) < cutoff) continue;
        const key = safeRecord.schemaVersion === 2 && typeof safeRecord.eventKey === "string"
          ? safeRecord.eventKey : `legacy:${item.sequence}`;
        const prior = byEvent.get(key);
        if (!prior || item.sequence > prior.sequence) byEvent.set(key, { sequence: item.sequence, record: safeRecord });
      }
      let retained = [...byEvent.values()].sort((left, right) => left.sequence - right.sequence);
      droppedRecords = Math.min(1_000_000_000, droppedRecords + allExisting.length - retained.length);
      const eventKey = record.schemaVersion === 2 ? record.eventKey : undefined;
      if (eventKey && retained.some((item) => item.record.schemaVersion === 2 && item.record.eventKey === eventKey)) return;
      const nextSequence = Number.isSafeInteger(previous?.nextSequence) && previous!.nextSequence > 0 ? previous!.nextSequence : 1;
      retained.push({ sequence: nextSequence, record });
      retained.sort((left, right) => left.sequence - right.sequence);
      const critical = retained.filter((item) => item.record.critical === true);
      if (critical.length > 16) {
        const evicted = new Set(critical.slice(0, critical.length - 16));
        retained = retained.filter((item) => !evicted.has(item));
        droppedRecords = Math.min(1_000_000_000, droppedRecords + evicted.size);
      }
      while (retained.length > ISSUE_DIAGNOSTICS_MAX_RECORDS) {
        const oldestRoutine = retained.findIndex((item) => item.record.critical !== true);
        const evictIndex = oldestRoutine >= 0 ? oldestRoutine : 0;
        retained.splice(evictIndex, 1);
        droppedRecords = Math.min(1_000_000_000, droppedRecords + 1);
      }
      await this.state.storage.put<StoredIssueDiagnostics>(ISSUE_DIAGNOSTICS_STORAGE_KEY, {
        version: 1, nextSequence: nextSequence + 1, droppedRecords, records: retained,
      });
    };
    if (alreadySerialized) await append();
    else await this.serialized(append);
  }

  private async readIssueDiagnostics(identity: BotRoomIdentity) {
    return await this.serialized(async () => {
      const [recordsResult, runtimeResult, alarmResult] = await Promise.allSettled([
        this.state.storage.get<StoredIssueDiagnostics>(ISSUE_DIAGNOSTICS_STORAGE_KEY),
        this.state.storage.get<StoredBotProgress>(STORAGE_KEY),
        this.state.storage.getAlarm(),
      ]);
      const previous = recordsResult.status === "fulfilled" ? recordsResult.value : undefined;
      const cutoff = this.now() - ISSUE_DIAGNOSTICS_RETENTION_MS;
      const existing = previous?.version === 1 && Array.isArray(previous.records) ? previous.records : [];
      const existingCritical = previous?.version === 1 && Array.isArray(previous.criticalRecords) ? previous.criticalRecords : [];
      let droppedRecords = Number.isSafeInteger(previous?.droppedRecords) ? previous!.droppedRecords : 0;
      const storedCandidateCount = existing.length + existingCritical.length;
      const byEvent = new Map<string, StoredIssueDiagnostic>();
      for (const item of [...existing, ...existingCritical]) {
        const record = item && sanitizePersistedBotIssueDiagnostic(item.record);
        if (!record || !Number.isSafeInteger(item.sequence) || Date.parse(String(record.eventTimeUtc)) < cutoff) continue;
        const eventKey = record.schemaVersion === 2 && typeof record.eventKey === "string" ? record.eventKey : `legacy:${item.sequence}`;
        const prior = byEvent.get(eventKey);
        if (!prior || item.sequence > prior.sequence) byEvent.set(eventKey, { sequence: item.sequence, record });
      }
      let visible = [...byEvent.values()].sort((a, b) => a.sequence - b.sequence);
      const criticalCandidates = visible.filter((item) => item.record.critical === true);
      if (criticalCandidates.length > 16) {
        const evicted = new Set(criticalCandidates.slice(0, criticalCandidates.length - 16));
        visible = visible.filter((item) => !evicted.has(item));
      }
      while (visible.length > ISSUE_DIAGNOSTICS_MAX_RECORDS) {
        const oldestRoutine = visible.findIndex((item) => item.record.critical !== true);
        visible.splice(oldestRoutine >= 0 ? oldestRoutine : 0, 1);
      }
      const critical = visible.filter((item) => item.record.critical === true);
      droppedRecords = Math.min(1_000_000_000, droppedRecords + storedCandidateCount - visible.length);
      const stored = runtimeResult.status === "fulfilled" ? runtimeResult.value : undefined;
      if (stored && (stored.roomId !== identity.roomId || stored.roomCode !== identity.roomCode)) {
        throw new Error("bot_issue_diagnostic_room_identity_mismatch");
      }
      const knownError = stored?.lastError && validStage(stored.lastError.stage)
        && validErrorCode(stored.lastError.code) ? { stage: stored.lastError.stage, code: stored.lastError.code } : null;
      return {
        schemaVersion: 2 as const,
        captureEnabled: this.env.BOT_ISSUE_DIAGNOSTICS_ENABLED === "true",
        generatedAt: new Date(this.now()).toISOString(),
        retentionDays: 7,
        maxRecords: ISSUE_DIAGNOSTICS_MAX_RECORDS,
        recordCount: visible.length,
        droppedRecords,
        criticalRecordCount: critical.length,
        recordsReadStatus: recordsResult.status === "fulfilled" ? "ok" as const : "error" as const,
        records: visible.map((item) => item.record),
        runtimeSnapshot: {
          readStatus: runtimeResult.status === "fulfilled" && alarmResult.status === "fulfilled" ? "ok" : "error",
          ...(runtimeResult.status === "rejected" || alarmResult.status === "rejected" ? { errorCode: "storage_read_failed" } : {}),
          exists: Boolean(stored),
          state: stored?.state ?? "absent",
          ...(stored ? {
            generation: Number.isSafeInteger(stored.generation) ? Math.max(0, Math.min(1_000_000, stored.generation)) : 0,
            dueAt: validDue(stored.dueAt) ? stored.dueAt : null,
            watchdogAt: validDue(stored.watchdogAt) ? stored.watchdogAt : null,
            lastError: knownError,
            ticketRef: stored.ticketId ? await opaqueReference("wtk-ticket", `${identity.roomId}|${stored.ticketId}`) : null,
            actionKeyPresent: Boolean(stored.actionKey),
          } : {}),
          alarmPresent: alarmResult.status === "fulfilled" && alarmResult.value !== null,
          alarmAt: alarmResult.status === "fulfilled" && alarmResult.value !== null && Number.isSafeInteger(alarmResult.value)
            ? alarmResult.value : null,
        },
      };
    });
  }

  private async load(identity: BotRoomIdentity) {
    const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
    if (!current) return initialState(identity);
    if (current.roomId !== identity.roomId || current.roomCode !== identity.roomCode) throw new Error("bot_progress_room_identity_mismatch");
    // D80 is an additive extension of the existing v2 record. Records written
    // before lifecycle support remain valid and acquire the inert `none`
    // state when next persisted.
    const normalized = { ...current, lifecycle: normalizeBotTestLifecycle(current.lifecycle),
      successorRecovery: normalizeSuccessorRecovery(current.successorRecovery) };
    return normalizeIssuedDelivery(normalized, this.now());
  }

  private async persist(state: StoredBotProgress) {
    if (state.state !== "issued") clearIssuedDelivery(state);
    const alarmAt = nextAlarmAt(state);
    // SQLite-backed DO storage coalesces writes issued without an intervening
    // await. State and its one alarm therefore become durable together.
    const writes: Promise<unknown>[] = [this.state.storage.put(STORAGE_KEY, state)];
    writes.push(alarmAt === null ? this.state.storage.deleteAlarm() : this.state.storage.setAlarm(Math.max(this.now(), alarmAt)));
    await Promise.all(writes);
  }

  private async responseState(identity: BotRoomIdentity) {
    return await this.serialized(async () => publicStatus(await this.load(identity)));
  }

  private async armSmokeLifecycle(identity: BotRoomIdentity) {
    const result = await this.serialized(async () => {
      const inspected = await inspectBotTestLifecycleRoom(this.env.DB, identity, this.now());
      if (inspected.kind !== "ready" || inspected.snapshot.room.status !== "lobby"
        || inspected.snapshot.players.filter((player) => player.seat >= 0).length !== 4) {
        throw new Error("lifecycle_room_not_ready");
      }
      const current = await this.load(identity);
      const lifecycle = normalizeBotTestLifecycle(current.lifecycle);
      if (lifecycle.smokeExpiresAt !== null) {
        if (lifecycle.closure !== "none" || lifecycle.stopRequestedAt !== null) throw new Error("lifecycle_already_stopping");
        return lifecycle.smokeExpiresAt;
      }
      current.lifecycle = armBotTestSmokeLifecycle(lifecycle, this.now());
      await this.persist(current);
      return current.lifecycle.smokeExpiresAt!;
    });
    return { armed: true as const, smokeExpiresAt: result };
  }

  private async requestLifecycleStop(identity: BotRoomIdentity): Promise<BotTestLifecycleStopResult> {
    await this.serialized(async () => {
      const current = await this.load(identity);
      const lifecycle = normalizeBotTestLifecycle(current.lifecycle);
      if (lifecycle.closure === "none") {
        current.lifecycle = requestBotTestLifecycleStop(lifecycle, this.now());
        if (current.state === "idle" || current.state === "scheduled" || current.state === "retry_scheduled" || current.state === "failed") {
          current.state = "idle";
          current.generation += 1;
          current.dueAt = this.now() + BOT_TEST_STOP_RECOVERY_MS;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
        }
        await this.persist(current);
      } else if (lifecycle.stopRequestedAt === null && lifecycle.closure !== "closed") {
        current.lifecycle = requestBotTestLifecycleStop(lifecycle, this.now());
        await this.persist(current);
      }
    });
    if (this.env.WTK_TEST_CAPABILITIES === "1"
      && await this.state.storage.get<string>(TEST_LIFECYCLE_FAULT_KEY) === "after-stop-latch") {
      await this.state.storage.delete(TEST_LIFECYCLE_FAULT_KEY);
      throw new Error("test_lifecycle_interrupted_after_stop_latch");
    }
    return await this.drainLifecycle(identity);
  }

  /** Run one bounded, serialized stop attempt after the durable stop latch. */
  private async drainLifecycle(identity: BotRoomIdentity): Promise<BotTestLifecycleStopResult> {
    return await this.serialized(async () => {
      const now = this.now();
      const current = await this.load(identity);
      const lifecycle = normalizeBotTestLifecycle(current.lifecycle);
      if (lifecycle.closure === "none" || lifecycle.stopRequestedAt === null) {
        return { roomId: identity.roomId, closure: "failed", runtimeIdle: false,
          pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false, errorCode: "stop_not_requested" };
      }

      const inspected = await inspectBotTestLifecycleRoom(this.env.DB, identity, now);
      if (inspected.kind === "invalid") {
        return this.failLifecycle(current, inspected.errorCode);
      }
      const probe = inspected.snapshot;
      if (lifecycle.closure === "closed") {
        const verified = await this.verifyClosed(current, probe, now);
        if (verified) return this.resultFromProbe(identity.roomId,
          probe.stopMarkerPresent ? "closed" : "already_terminal", true, probe);
        return this.failLifecycle(current, "closed_readback_failed");
      }
      if (lifecycle.closure === "failed") {
        return { roomId: identity.roomId, closure: "failed", runtimeIdle: false,
          pendingWorkCount: probe.pendingWorkCount, claimedWorkCount: probe.claimedWorkCount,
          leaseActive: true, errorCode: lifecycle.lastError ?? "stop_attempts_exhausted" };
      }
      const activeMutationExpiries = Object.values(current.mutationIntents)
        .map((intent) => intent.expiresAt).filter((expiry) => expiry > now);
      const plan = planBotTestLifecycleDrain({ now, lifecycle,
        runtimeState: current.state, runtimeWatchdogAt: current.watchdogAt,
        activeMutationExpiries, roomLeaseUntil: probe.roomLeaseUntil,
        maxWorkLeaseUntil: probe.maxWorkLeaseUntil, claimedWithoutLease: probe.claimedWithoutLease });
      if (plan.kind === "failed") return this.failLifecycle(current,
        lifecycle.attempt >= BOT_TEST_STOP_MAX_ATTEMPTS || now - lifecycle.stopRequestedAt >= BOT_TEST_STOP_MAX_AGE_MS
          ? "stop_attempts_exhausted" : "writer_state_unproven");
      if (plan.kind === "wait") {
        if (current.state === "running") current.watchdogAt = Math.max(current.watchdogAt ?? plan.wakeAt, plan.wakeAt);
        else current.dueAt = plan.wakeAt;
        await this.persist(current);
        return this.resultFromProbe(identity.roomId, "pending", false, probe, plan.wakeAt);
      }
      if (plan.kind !== "close") return this.failLifecycle(current, "invalid_stop_plan");
      if (lifecycle.attempt >= BOT_TEST_STOP_MAX_ATTEMPTS || now - lifecycle.stopRequestedAt >= BOT_TEST_STOP_MAX_AGE_MS) {
        return this.failLifecycle(current, "stop_attempts_exhausted");
      }

      // Fence every queued/issued grant before touching canonical D1 state.
      // If this storage write succeeds and the D1 batch or a later storage
      // write is interrupted, the alarm remains an independent recovery path.
      current.lifecycle = { ...lifecycle, attempt: lifecycle.attempt + 1 };
      current.generation += 1;
      current.state = "idle";
      current.dueAt = now + BOT_TEST_STOP_RECOVERY_MS;
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.actionKey = null;
      current.transportAttempts = 0;
      current.lastError = null;
      await this.persist(current);

      const closed = await closeBotTestLifecycleRoom(this.env.DB, identity, now);
      if (this.env.WTK_TEST_CAPABILITIES === "1"
        && await this.state.storage.get<string>(TEST_LIFECYCLE_FAULT_KEY) === "after-d1-close") {
        await this.state.storage.delete(TEST_LIFECYCLE_FAULT_KEY);
        throw new Error("test_lifecycle_interrupted_after_d1_close");
      }
      if (closed.closure === "failed") return this.failLifecycle(current, closed.errorCode ?? "room_close_failed");
      if (closed.closure === "pending") {
        const reread = await inspectBotTestLifecycleRoom(this.env.DB, identity, now);
        if (reread.kind === "invalid") return this.failLifecycle(current, reread.errorCode);
        const wakeAt = reread.kind === "busy" ? reread.nextAttemptAt ?? now + BOT_TEST_STOP_RECOVERY_MS
          : now + BOT_TEST_STOP_RECOVERY_MS;
        current.dueAt = wakeAt;
        await this.persist(current);
        return this.resultFromProbe(identity.roomId, "pending", false, reread.snapshot, wakeAt);
      }

      // D1 is terminal and quiescent. The terminal DO latch is stored before
      // alarm deletion; a retried stop call repairs either partial write.
      current.lifecycle = { ...current.lifecycle!, closure: "closed", lastError: null };
      current.generation += 1;
      current.state = "idle";
      current.dueAt = null;
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.actionKey = null;
      current.mutationIntents = {};
      current.transportAttempts = 0;
      current.lastError = null;
      await this.persist(current);
      const readback = await inspectBotTestLifecycleRoom(this.env.DB, identity, this.now());
      if (readback.kind !== "ready" || !await this.verifyClosed(current, readback.snapshot, this.now())) {
        return this.failLifecycle(current, "closed_readback_failed");
      }
      return this.resultFromProbe(identity.roomId, closed.closure, true, readback.snapshot);
    });
  }

  private async verifyClosed(state: StoredBotProgress,
    probe: BotTestLifecycleProbe, now: number) {
    if (probe.room.status !== "finished" || probe.pendingWorkCount !== 0 || probe.claimedWorkCount !== 0
      || probe.roomLeaseUntil > now || (probe.maxWorkLeaseUntil ?? 0) > now || probe.claimedWithoutLease
      || state.state !== "idle" || state.ticketId !== null || state.runToken !== null || state.actionKey !== null) return false;
    const stored = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
    if (!stored || stored.generation !== state.generation
      || normalizeBotTestLifecycle(stored.lifecycle).closure !== "closed") return false;
    return await this.state.storage.getAlarm() === null;
  }

  private resultFromProbe(roomId: string, closure: BotTestLifecycleStopResult["closure"], runtimeIdle: boolean,
    probe: BotTestLifecycleProbe, nextAttemptAt?: number): BotTestLifecycleStopResult {
    return { roomId, closure, runtimeIdle, pendingWorkCount: probe.pendingWorkCount,
      claimedWorkCount: probe.claimedWorkCount,
      leaseActive: probe.roomLeaseUntil > this.now() || (probe.maxWorkLeaseUntil ?? 0) > this.now() || probe.claimedWithoutLease,
      ...(runtimeIdle && (closure === "closed" || closure === "already_terminal") ? { alarmCleared: true } : {}),
      ...(nextAttemptAt ? { nextAttemptAt } : {}) };
  }

  private async failLifecycle(current: StoredBotProgress, errorCode: string): Promise<BotTestLifecycleStopResult> {
    const lifecycle = normalizeBotTestLifecycle(current.lifecycle);
    current.lifecycle = { ...lifecycle, closure: "failed", attempt: BOT_TEST_STOP_MAX_ATTEMPTS,
      lastError: /^[a-z0-9_]{1,48}$/.test(errorCode) ? errorCode : "stop_failed" };
    current.generation += 1;
    current.state = "failed";
    current.dueAt = null;
    current.ticketId = null;
    current.runToken = null;
    current.watchdogAt = null;
    current.actionKey = null;
    current.mutationIntents = {};
    await this.persist(current);
    return { roomId: current.roomId, closure: "failed", runtimeIdle: false,
      pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: true, errorCode: current.lifecycle.lastError ?? "stop_failed" };
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const parsed: unknown = await request.json().catch(() => null);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return Response.json({ error: "Invalid request." }, { status: 400 });
    const body = parsed as Record<string, unknown>;
    if (!validIdentity(body)) return Response.json({ error: "Invalid room identity." }, { status: 400 });
    const identity = { roomId: body.roomId, roomCode: body.roomCode };

    // Local-only deterministic boundary injection. These operations are
    // unreachable unless the Worker test capability is explicitly enabled.
    if (this.env.WTK_TEST_CAPABILITIES === "1" && path === "/__test/fail-next-queue-send" && request.method === "POST") {
      const count = body.count;
      const effect = body.effect;
      const actorSeat = body.actorSeat;
      if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 1
        || effect !== undefined && effect !== "bumper_harvest"
        || actorSeat !== undefined && (effect !== "bumper_harvest" || !Number.isInteger(actorSeat)
          || (actorSeat as number) < 1 || (actorSeat as number) > 3)) {
        return Response.json({ error: "A single local Queue send failure may be injected." }, { status: 400 });
      }
      await this.state.storage.put(effect === "bumper_harvest" ? TEST_HARVEST_QUEUE_SEND_FAILURES_KEY
        : TEST_QUEUE_SEND_FAILURES_KEY, count);
      if (effect === "bumper_harvest" && actorSeat !== undefined) {
        await this.state.storage.put(TEST_HARVEST_QUEUE_SEND_ACTOR_SEAT_KEY, actorSeat);
      } else if (effect === "bumper_harvest") {
        await this.state.storage.delete(TEST_HARVEST_QUEUE_SEND_ACTOR_SEAT_KEY);
      }
      return Response.json({ injected: count });
    }
    if (this.env.WTK_TEST_CAPABILITIES === "1"
      && path === "/__test/fail-next-mutation-finish-ack-after-commit" && request.method === "POST") {
      this.failNextMutationFinishAckAfterCommit = true;
      return Response.json({ armed: true });
    }
    if (this.env.WTK_TEST_CAPABILITIES === "1" && path === "/__test/expire-watchdog" && request.method === "POST") {
      try {
        const changed = await this.serialized(async () => {
          const state = await this.load(identity);
          if (!["issued", "running"].includes(state.state) || state.watchdogAt === null) return false;
          state.watchdogAt = this.now() - 1;
          await this.persist(state);
          return true;
        });
        if (!changed) return Response.json({ delivered: false, reason: "no-active-watchdog" }, { status: 409 });
        // A synthetic alarm delivery with a test-advanced clock is explicitly
        // distinguishable from the ordinary auto-delivered R01 alarm path.
        await this.alarm();
        return Response.json({ delivered: true, synthetic: true });
      } catch {
        return Response.json({ error: "Local watchdog delivery failed." }, { status: 503 });
      }
    }
    if (this.env.WTK_TEST_CAPABILITIES === "1" && path === "/__test/lifecycle-control" && request.method === "POST") {
      const operation = body.operation;
      try {
        if (operation === "fault-after-stop-latch" || operation === "fault-after-d1-close") {
          await this.state.storage.put(TEST_LIFECYCLE_FAULT_KEY,
            operation === "fault-after-stop-latch" ? "after-stop-latch" : "after-d1-close");
          return Response.json({ injected: operation });
        }
        if (operation === "expire-smoke-deadline" || operation === "expire-stop-watchdog") {
          const changed = await this.serialized(async () => {
            const current = await this.load(identity);
            const lifecycle = normalizeBotTestLifecycle(current.lifecycle);
            if (operation === "expire-smoke-deadline") {
              if (lifecycle.smokeExpiresAt === null || lifecycle.stopRequestedAt !== null) return false;
              current.lifecycle = { ...lifecycle, smokeExpiresAt: this.now() - 1 };
            } else {
              if (lifecycle.closure !== "draining" || lifecycle.stopRequestedAt === null || current.state !== "running") return false;
              current.watchdogAt = this.now() - 1;
            }
            await this.persist(current);
            return true;
          });
          return Response.json(changed ? { armed: true } : { armed: false }, { status: changed ? 200 : 409 });
        }
        if (operation === "status") {
          const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
          if (!current) return Response.json({ exists: false, alarmAt: await this.state.storage.getAlarm() });
          return Response.json({ exists: true, state: current.state, generation: current.generation,
            ticketId: current.ticketId, runTokenPresent: Boolean(current.runToken),
            pendingIntentCount: Object.keys(current.mutationIntents ?? {}).length,
            lifecycle: normalizeBotTestLifecycle(current.lifecycle), alarmAt: await this.state.storage.getAlarm() });
        }
      } catch {
        return Response.json({ error: "Local lifecycle boundary injection failed." }, { status: 503 });
      }
      return Response.json({ error: "Unsupported local lifecycle operation." }, { status: 400 });
    }

    if (path === "/diagnostics/append" && request.method === "POST") {
      if (this.env.BOT_ISSUE_DIAGNOSTICS_ENABLED !== "true") return Response.json({ error: "Issue diagnostics are disabled." }, { status: 404 });
      try {
        if (!body.record || typeof body.record !== "object" || Array.isArray(body.record)) return Response.json({ error: "Invalid diagnostic record." }, { status: 400 });
        await this.appendIssueDiagnostic(identity, body.record as Record<string, unknown>);
        return Response.json({ stored: true });
      } catch {
        return Response.json({ error: "Issue diagnostic persistence failed." }, { status: 503 });
      }
    }

    if (path === "/diagnostics/read" && request.method === "POST") {
      try { return Response.json(await this.readIssueDiagnostics(identity)); }
      catch { return Response.json({ error: "Issue diagnostic read failed." }, { status: 503 }); }
    }

    if (path === "/arm-smoke-lifecycle" && request.method === "POST") {
      try { return Response.json(await this.armSmokeLifecycle(identity)); }
      catch (error) {
        const code = error instanceof Error && error.message === "lifecycle_room_not_ready" ? 409 : 503;
        return Response.json({ error: "The Test Mode lifecycle could not be armed." }, { status: code });
      }
    }

    if (path === "/request-stop" && request.method === "POST") {
      try {
        const result = await this.requestLifecycleStop(identity);
        return Response.json(result, { status: result.closure === "failed" ? 503 : result.closure === "pending" ? 202 : 200 });
      } catch {
        return Response.json({ roomId: identity.roomId, closure: "failed", runtimeIdle: false,
          pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: true, errorCode: "stop_unavailable" }, { status: 503 });
      }
    }

    if (path === "/prepare-mutation" && request.method === "POST") {
      const now = this.now();
      if (!validMutationId(body.mutationId) || !validDue(body.expiresAt) || body.expiresAt <= now
        || body.expiresAt > now + MUTATION_EXECUTION_BOUND_MS) return Response.json({ error: "Invalid mutation intent." }, { status: 400 });
      try {
        const state = await this.serialized(async () => {
          const current = await this.load(identity);
          if (!mayScheduleBotTestWork(current.lifecycle)) return null;
          if (removeExpiredMutationIntents(current, now)) armExpiredIntentWake(current, now);
          if (!current.mutationIntents[body.mutationId as string]) {
            current.mutationIntents[body.mutationId as string] = { expiresAt: body.expiresAt as number };
            current.mutationVersion += 1;
          }
          if (current.state === "idle" || current.state === "failed") {
            current.state = "scheduled";
            current.generation += 1;
            current.dueAt = now;
            current.ticketId = null;
            current.runToken = null;
            current.watchdogAt = null;
            current.transportAttempts = 0;
            current.lastError = null;
          } else if (current.state === "scheduled" || current.state === "retry_scheduled") {
            current.state = "scheduled";
            current.dueAt = Math.min(current.dueAt ?? now, now);
          }
          if (Object.keys(current.mutationIntents).length > 32) return null;
          if (current.state === "issued" || current.state === "running") {
            current.watchdogAt = Math.max(current.watchdogAt ?? now + ISSUED_WATCHDOG_MS, earliestIntentExpiry(current) ?? now);
          }
          await this.persist(current);
          return publicStatus(current);
        });
        if (!state) return Response.json({ error: "Bot runtime is stopping or has too many active room mutations." }, { status: 503 });
        return Response.json({ prepared: true, state: state.state, generation: state.generation, durable: true });
      } catch {
        return Response.json({ error: "Bot runtime mutation preparation failed." }, { status: 503 });
      }
    }

    if (path === "/finish-mutation" && request.method === "POST") {
      if (!validMutationId(body.mutationId)) return Response.json({ error: "Invalid mutation intent." }, { status: 400 });
      try {
        let finishedIntent = false;
        const status = await this.serialized(async () => {
          const current = await this.load(identity);
          const now = this.now();
          const hadIntent = Object.hasOwn(current.mutationIntents, body.mutationId as string);
          if (!hadIntent) return publicStatus(current);
          finishedIntent = true;
          const expired = current.mutationIntents[body.mutationId as string].expiresAt <= now;
          delete current.mutationIntents[body.mutationId as string];
          current.mutationVersion += 1;
          if (expired) armExpiredIntentWake(current, now);
          if (!mayScheduleBotTestWork(current.lifecycle)) {
            if (current.state === "running") current.watchdogAt = Math.min(current.watchdogAt ?? now, now);
            await this.persist(current);
            return publicStatus(current);
          }
          if (current.state === "idle" || current.state === "failed") {
            current.state = "scheduled";
            current.generation += 1;
            current.dueAt = now;
            current.ticketId = null;
            current.runToken = null;
            current.watchdogAt = null;
            current.transportAttempts = 0;
            current.attempt = 0;
            current.actionKey = null;
            current.lastError = null;
          } else if (current.state === "scheduled" || current.state === "retry_scheduled") {
            current.state = "scheduled";
            current.dueAt = Math.min(current.dueAt ?? now, now);
          } else if (current.state === "issued") {
            // Finishing a concurrent canonical mutation is not a delivery
            // attempt. Keep the issue's persisted send/claim grace intact.
            current.watchdogAt ??= now + ISSUED_WATCHDOG_MS;
          }
          await this.persist(current);
          return publicStatus(current);
        });
        if (finishedIntent && this.env.WTK_TEST_CAPABILITIES === "1" && this.failNextMutationFinishAckAfterCommit) {
          this.failNextMutationFinishAckAfterCommit = false;
          return Response.json({ error: "Injected lost mutation finish acknowledgement after durable commit." }, { status: 503 });
        }
        const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (current && normalizeBotTestLifecycle(current.lifecycle).closure === "draining") await this.drainLifecycle(identity);
        return Response.json({ finished: true, state: status.state, generation: status.generation, durable: true });
      } catch {
        return Response.json({ error: "Bot runtime mutation completion was not persisted." }, { status: 503 });
      }
    }

    if (path === "/claim" && request.method === "POST") {
      const ticket = body as unknown as BotProgressTicket;
      if (!isBotProgressTicket(ticket) || ticket.roomId !== identity.roomId || ticket.roomCode !== identity.roomCode) {
        return Response.json({ disposition: "retry", delaySeconds: 2, durable: false });
      }
      const result = await this.serialized(async () => {
        const persisted = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (!persisted) return { disposition: "retry" as const, delaySeconds: 2 as const, durable: false as const };
        const current = await this.load(identity);
        if (!mayScheduleBotTestWork(current.lifecycle)) return { disposition: "stale" as const, dueAt: null, durable: true as const };
        const now = this.now();
        if (removeExpiredMutationIntents(current, now)) {
          armExpiredIntentWake(current, now);
          await this.persist(current);
        }
        if (Object.keys(current.mutationIntents).length > 0) {
          const dueAt = earliestIntentExpiry(current) ?? now + MUTATION_EXECUTION_BOUND_MS;
          if (current.state === "issued" || current.state === "running") {
            current.watchdogAt = Math.max(current.watchdogAt ?? now + ISSUED_WATCHDOG_MS, dueAt);
          }
          await this.persist(current);
          return { disposition: "deferred" as const, dueAt, durable: true as const };
        }
        if (current.state === "issued" && current.generation === ticket.generation && current.ticketId === ticket.ticketId
          && (current.dueAt ?? Number.MAX_SAFE_INTEGER) <= now) {
          const runToken = this.uuid();
          current.state = "running";
          current.runToken = runToken;
          current.dueAt = null;
          current.watchdogAt = now + RUNNING_WATCHDOG_MS;
          clearIssuedDelivery(current);
          await this.persist(current);
          await this.emitRuntimeTiming(this.timingContext(), current, "claim", 0, Math.max(1, current.transportAttempts), now);
          return { disposition: "granted" as const, runToken, watchdogAt: current.watchdogAt, durable: true as const };
        }
        const dueAt = nextAlarmAt(current);
        if (current.state === "issued" && current.generation === ticket.generation && current.ticketId === ticket.ticketId
          && (current.dueAt ?? 0) > now) {
          await this.persist(current);
          return { disposition: "deferred" as const, dueAt: current.dueAt, durable: true as const };
        }
        const durable = current.state === "scheduled" || current.state === "retry_scheduled" || current.state === "issued" || current.state === "running"
          || current.generation === ticket.generation && current.ticketId !== ticket.ticketId && current.state !== "failed"
          || current.state === "running" && current.generation === ticket.generation && current.ticketId === ticket.ticketId;
        return { disposition: durable ? "covered" as const : "stale" as const, dueAt, durable };
      });
      if (result.disposition === "stale" && !result.durable) {
        try {
          const room = await this.env.DB.prepare("SELECT id, code, status FROM rooms WHERE id = ?")
            .bind(identity.roomId).first<{ id: string; code: string; status: string }>();
          if (!room || room.code === identity.roomCode && room.status === "finished") return Response.json({ ...result, durable: true });
        } catch { /* No canonical proof means the queue delivery must retry. */ }
      }
      return Response.json(result);
    }

    if (path === "/complete" && request.method === "POST") {
      const ticket = {
        version: body.version,
        roomId: body.roomId,
        roomCode: body.roomCode,
        generation: body.generation,
        ticketId: body.ticketId,
      } as unknown as BotProgressTicket;
      const parsedCompletion = parseCompletion(body.result);
      const result = parsedCompletion.result;
      const runToken = body.runToken;
      if (!isBotProgressTicket(ticket) || ticket.roomId !== identity.roomId || ticket.roomCode !== identity.roomCode
        || typeof runToken !== "string" || !/^[0-9a-f-]{36}$/i.test(runToken) || !result) {
        if (parsedCompletion.validationCode && this.env.BOT_ISSUE_DIAGNOSTICS_ENABLED === "true") {
          await emitBotProgressIssueDiagnostic(this.completionDiagnosticContext(identity), {
            roomId: identity.roomId,
            ...(isBotProgressTicket(ticket) ? { ticketId: ticket.ticketId } : {}),
            ...(body.result && typeof body.result === "object" && !Array.isArray(body.result)
              && validMutationId((body.result as Record<string, unknown>).completedDecisionId)
              ? { decisionId: (body.result as Record<string, string>).completedDecisionId } : {}),
            effect: "bot_progress",
          }, {
            stage: "completion_rejected", result: "rejected", obligation: "invalid", runtimeState: "running",
            ...(isBotProgressTicket(ticket) ? { generation: ticket.generation } : {}),
            errorCode: "invalid_completion", blockedReason: "invalid_completion", coverage: "retry",
            completionDisposition: "rejected", completionValidationCode: parsedCompletion.validationCode, critical: true,
          });
        }
        return Response.json({ error: "Invalid Bot completion." }, { status: 400 });
      }

      let completionEntryMutationVersion: number;
      try {
        const admission = await this.serialized(async () => {
          const current = await this.load(identity);
          if (current.completedTicketId === ticket.ticketId && current.completedRunToken === runToken) {
            return { duplicate: true as const, status: current.state };
          }
          if (current.state !== "running" || current.generation !== ticket.generation
            || current.ticketId !== ticket.ticketId || current.runToken !== runToken) {
            const durable = !mayScheduleBotTestWork(current.lifecycle)
              || ["scheduled", "retry_scheduled", "issued", "running"].includes(current.state)
              || Object.keys(current.mutationIntents).length > 0;
            return { stale: true as const, status: current.state, durable };
          }
          const now = this.now();
          if (removeExpiredMutationIntents(current, now)) {
            armExpiredIntentWake(current, now);
            await this.persist(current);
          }
          return { duplicate: false as const, mutationVersion: current.mutationVersion };
        });
        if (admission.duplicate) return Response.json({ status: admission.status, durable: true, duplicate: true,
          completionDisposition: "duplicate" satisfies BotProgressCompletionDisposition });
        if ("stale" in admission) return Response.json({ status: admission.status, durable: admission.durable,
          completionDisposition: "stale" satisfies BotProgressCompletionDisposition });
        completionEntryMutationVersion = admission.mutationVersion;
      } catch {
        return Response.json({ error: "Room identity mismatch." }, { status: 409 });
      }

      let probe: { room: RoomProbe | null; roomStamp: string | null; nextWork?: WorkProbe | null;
        completedWork?: WorkProbe | null; decisionWork?: WorkProbe | null; pendingWorkCount?: number };
      try { probe = await this.probeCompletion(identity, result); }
      catch (error) {
        if (this.env.BOT_ISSUE_DIAGNOSTICS_ENABLED === "true") {
          await emitBotProgressIssueDiagnostic(this.completionDiagnosticContext(identity), {
            roomId: identity.roomId, decisionId: result.completedDecisionId,
            ticketId: ticket.ticketId, effect: "bot_progress",
          }, {
            stage: "completion_probe_failed", result: "retry", obligation: "none", runtimeState: "running",
            generation: ticket.generation, errorCode: "d1_unavailable", blockedReason: "d1_unavailable",
            coverage: "retry", critical: true,
          });
          const errorName = error instanceof Error && ["Error", "TypeError", "RangeError"].includes(error.name)
            ? error.name : "UnknownError";
          console.error(JSON.stringify({ component: "bot_progress_do", event: "completion_probe_failed",
            errorCode: "d1_unavailable", errorName }));
        }
        return Response.json({ error: "Canonical completion read failed." }, { status: 503 });
      }
      const observedTimer = probe.room ? canonicalPendingTimerDescriptor(probe.room.pending_json) : null;
      const observedTimerIdentity = observedTimer
        ? observedTimer.identity ?? await canonicalTimerCheckpointRef(probe.room?.pending_json ?? "null", observedTimer.timerKind)
        : null;

      const completion = await this.serialized(async () => {
        const persisted = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (!persisted) return { response: { status: "idle" as BotProgressStateName, durable: false }, evidence: null, final: null };
        const current = await this.load(identity);
        if (current.completedTicketId === ticket.ticketId && current.completedRunToken === runToken) {
          return { response: { status: current.state, durable: true, duplicate: true,
            completionDisposition: "duplicate" satisfies BotProgressCompletionDisposition }, evidence: null, final: current };
        }
        if (current.state !== "running" || current.generation !== ticket.generation
          || current.ticketId !== ticket.ticketId || current.runToken !== runToken) {
          const durable = !mayScheduleBotTestWork(current.lifecycle)
            || ["scheduled", "retry_scheduled", "issued", "running"].includes(current.state)
            || Object.keys(current.mutationIntents).length > 0;
          return { response: { status: current.state, durable,
            completionDisposition: "stale" satisfies BotProgressCompletionDisposition }, evidence: null, final: current };
        }

        const preCompletionFacts = { ...this.progressIssueFacts(current),
          ...(result.completedDecisionId ? { decisionId: result.completedDecisionId } : {}) };
        const proposalKind = expectedNextKind(result);
        const observation = result.successorObservation;
        const observedObligation = observation?.obligation;
        const proposedTimer = result.kind === "committed_or_stale" && result.next.kind === "timer" ? result.next : null;
        const expectedTimerDueAt = proposedTimer?.dueAt;
        const observedTimerDueAt = observedTimer?.dueAt ?? null;
        const observedTimerKind = observedTimer?.timerKind ?? null;
        const finish = async (disposition: "applied" | "superseded" | "recheck" | "rejected",
          reason?: BotSuccessorCompletionReason) => {
          await this.persist(current);
          const final = structuredClone(current);
          const alarmAt = await this.state.storage.getAlarm();
          const nextKind = proposalKind;
          const proposedObligationLabel = nextKind === "bot" ? "bot_action" as const : nextKind === "timer" ? "timer" as const
            : nextKind === "human" ? "human_action" as const : nextKind === "terminal" ? "terminal" as const
              : nextKind === "retry" ? "retry" as const : nextKind === "failed" ? "invalid" as const
                : nextKind === "reconcile" ? "bot_action" as const : "none" as const;
          const failed = final.state === "failed";
          const responseDisposition: BotProgressCompletionDisposition = failed || disposition === "rejected" ? "rejected"
            : disposition === "recheck" || disposition === "superseded" ? "reconciled" : "applied";
          const observedKind = observedObligation?.kind;
          const idleClaimed = result.kind === "idle"
            || result.kind === "committed_or_stale" && result.next.kind === "idle";
          const reconciliationIdleConflict = idleClaimed && responseDisposition === "reconciled" && reason === "idle_conflict";
          const completedWorkProofMatches = result.kind !== "committed_or_stale" || !result.completedDecisionId
            || Boolean(probe.completedWork && probe.completedWork.decision_id === result.completedDecisionId
              && ["consumed", "stale", "waiting_for_human"].includes(probe.completedWork.status));
          const idleProofMatchesProbe = isSnapshotDerivedCompletion(result) && Boolean(observation)
            && observation!.successorFence.generation === ticket.generation
            && observation!.successorFence.mutationVersion === completionEntryMutationVersion
            && current.mutationVersion === completionEntryMutationVersion
            && observation!.roomStamp === probe.roomStamp
            && Object.keys(current.mutationIntents).length === 0
            && completedWorkProofMatches
            && successorObligationMatches(result);
          const idleDiagnostic = idleClaimed && responseDisposition === "applied" && final.state === "idle"
            && idleProofMatchesProbe;
          const unverifiedIdle = final.state === "idle" && responseDisposition === "applied" && !idleDiagnostic;
          const confirmedHumanWait = observedKind === "human_action" && Boolean(probe.room)
            && ["playing", "heroes"].includes(probe.room!.status) && (probe.pendingWorkCount ?? 0) === 0;
          const confirmedTerminal = observedKind === "terminal" && probe.room?.status === "finished";
          const confirmedMissing = observedKind === "missing" && result.kind === "idle"
            && result.reason === "missing" && probe.room === null;
          const autonomousObserved = observedKind === "bot_action" || observedKind === "timer"
            || observedKind === "immediate_checkpoint";
          const uncertainIdle = reconciliationIdleConflict || unverifiedIdle
            || idleDiagnostic && (autonomousObserved || !confirmedHumanWait && !confirmedTerminal && !confirmedMissing);
          const coverage: NonNullable<import("./bot-diagnostics").BotProgressIssueEvent["coverage"]> = failed ? "genuine_failed"
            : uncertainIdle ? "work_missing"
              : idleDiagnostic && confirmedHumanWait ? "human_wait"
                : idleDiagnostic && (confirmedTerminal || confirmedMissing) ? "terminal"
                  : responseDisposition === "reconciled" ? reason === "next_work_missing" ? "work_missing" : "reconciliation_scheduled"
                    : final.state === "idle" ? "work_missing"
                      : final.state === "retry_scheduled" ? "retry"
                        : proposalKind === "timer" ? "timer" : proposalKind === "bot" ? "bot_work"
                          : proposalKind === "reconcile" ? "reconciliation_scheduled"
                            : proposalKind === "human" ? "human_wait" : proposalKind === "terminal" ? "terminal" : "work_missing";
          const event = {
            stage: failed ? "terminal_failure" as const : "successor_scheduled" as const,
            result: failed ? "failed" as const : final.state === "idle" ? "idle" as const
              : final.state === "retry_scheduled" ? "retry" as const : "scheduled" as const,
            obligation: proposedObligationLabel, runtimeState: final.state, generation: final.generation,
            ...(final.dueAt === null ? {} : { dueAt: final.dueAt }),
            ...(final.watchdogAt === null ? {} : { watchdogAt: final.watchdogAt }),
            alarmAt, attempt: final.attempt,
            ...(final.lastError ? { errorCode: final.lastError.code, blockedReason: final.lastError.code } : {}),
            completionDisposition: disposition, coverage, expectedNextKind: nextKind,
            expectedObligationKind: observedObligation?.kind ?? null,
            observedPhase: probe.room?.phase ?? null,
            ...(expectedTimerDueAt === undefined ? {} : { expectedTimerDueAt }),
            observedTimerDueAt,
            ...(proposedTimer && proposedTimer.timerKind !== "immediate_checkpoint"
              ? { expectedTimerKind: proposedTimer.timerKind, observedTimerKind,
                observedTimerPresent: observedTimer !== null,
                timerIdentityMatches: observedTimer?.timerKind === proposedTimer.timerKind
                  && observedTimerIdentity === proposedTimer.timerIdentity
                  && observedTimer.dueAt === proposedTimer.dueAt } : {}),
            ...(observation ? { snapshotMutationVersion: observation.successorFence.mutationVersion,
              roomStampMatched: observation.roomStamp === probe.roomStamp } : {}),
            completionMutationVersion: completionEntryMutationVersion,
            finalMutationVersion: final.mutationVersion,
            intentCount: Object.keys(final.mutationIntents).length,
            reconcileCount: normalizeSuccessorRecovery(final.successorRecovery).consecutive,
            ...(reason ? { completionReason: reason } : {}),
            ...((failed || disposition !== "applied" || uncertainIdle) ? { critical: true } : {}),
          };
          return {
            response: { status: final.state, durable: true, completionDisposition: responseDisposition },
            evidence: { facts: preCompletionFacts, event },
            final,
          };
        };
        const fail = async (code: BotProgressErrorCode, reason: BotSuccessorCompletionReason = "proof_invalid") => {
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          current.generation += 1;
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.lastError = { stage: "reconcile", code };
          current.successorRecovery = { ...normalizeSuccessorRecovery(current.successorRecovery), lastReason: reason };
          return finish("rejected", reason);
        };
        const reconcile = async (reason: BotSuccessorCompletionReason,
          disposition: "superseded" | "recheck" = reason === "version_advanced" ? "superseded" : "recheck") => {
          const scheduled = this.scheduleFreshReconciliation(current, ticket, runToken, reason);
          if (scheduled === "failed") {
            const lastReason = normalizeSuccessorRecovery(current.successorRecovery).lastReason ?? reason;
            return finish("rejected", lastReason);
          }
          return finish(disposition, reason);
        };

        if (normalizeBotTestLifecycle(current.lifecycle).closure === "draining") {
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          current.state = "idle";
          current.generation += 1;
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.lastError = null;
          return finish("applied");
        }

        // Canonical proof has precedence over a stale observation: a bad
        // completed-work claim cannot obtain a fresh reconciliation wake.
        const completedWork = result.completedDecisionId ? probe.completedWork : null;
        if (result.completedDecisionId && (!completedWork || completedWork.decision_id !== result.completedDecisionId
          || !["consumed", "stale", "waiting_for_human"].includes(completedWork.status))) return fail("invalid_completion");
        if (result.kind === "retryable_error" && result.stage === "reconcile" && result.completedDecisionId
          && current.actionKey && (current.actionKey.roomId !== identity.roomId
            || current.actionKey.decisionId !== completedWork?.decision_id
            || current.actionKey.actorId !== completedWork?.bot_id
            || current.actionKey.revision !== completedWork?.action_revision)) {
          return fail("invalid_completion");
        }
        const decisionWork = result.kind === "failed" || result.kind === "retryable_error" ? probe.decisionWork : null;
        const terminalRetryableWork = Boolean(result.kind === "retryable_error" && result.stage === "reconcile" && result.decisionId
          && decisionWork?.decision_id === result.decisionId
          && ["consumed", "stale", "waiting_for_human"].includes(decisionWork.status));
        const terminalRetryCorrelationValid = result.kind === "retryable_error" && result.decisionId && terminalRetryableWork
          && (result.completedDecisionId === undefined || result.completedDecisionId === result.decisionId)
          && (current.actionKey
            ? current.actionKey.roomId === identity.roomId
              && current.actionKey.decisionId === decisionWork?.decision_id
              && current.actionKey.actorId === decisionWork?.bot_id
              && current.actionKey.revision === decisionWork?.action_revision
            : result.completedDecisionId === result.decisionId);
        if (result.kind === "retryable_error" && result.completedDecisionId && result.stage !== "reconcile") {
          return fail("invalid_completion");
        }
        if (result.kind === "failed" && result.decisionId
          && (result.code === "same_key_still_eligible" && result.stage === "reconcile"
            ? (!decisionWork || decisionWork.decision_id !== result.decisionId || decisionWork.status !== "consumed")
            : (!decisionWork || decisionWork.decision_id !== result.decisionId
              || !["failed", "unsupported"].includes(decisionWork.status)
              || result.stage === "dispatch" && decisionWork.status === "failed" && decisionWork.attempts < 3))) {
          return fail("invalid_completion");
        }
        if (result.kind === "failed" && result.code === "same_key_still_eligible") {
          const obligation = result.successorObservation?.obligation;
          if (!decisionWork || decisionWork.status !== "consumed" || obligation?.kind !== "bot_action"
            || obligation.actorId !== decisionWork.bot_id || obligation.actionRevision !== decisionWork.action_revision) {
            return fail("invalid_completion");
          }
        }
        if (result.kind === "retryable_error" && result.decisionId
          && (!decisionWork || decisionWork.decision_id !== result.decisionId
            || !["pending", "claimed"].includes(decisionWork.status) && !terminalRetryCorrelationValid)) {
          return fail("invalid_completion");
        }
        if (result.kind === "retryable_error" && result.completedDecisionId && result.decisionId
          && result.completedDecisionId !== result.decisionId) return fail("invalid_completion");
        if (probe.room && probe.room.id !== identity.roomId || probe.room && probe.room.code !== identity.roomCode) {
          return fail("room_identity_mismatch");
        }

        const snapshotDerived = isSnapshotDerivedCompletion(result);
        const successorFence = snapshotDerived ? result.successorObservation?.successorFence : undefined;
        if (snapshotDerived && successorFence
          && (successorFence.generation !== ticket.generation || successorFence.generation !== current.generation
            || successorFence.mutationVersion > completionEntryMutationVersion
            || successorFence.mutationVersion > current.mutationVersion)) {
          return fail("invalid_completion");
        }

        const now = this.now();
        if (removeExpiredMutationIntents(current, now)) armExpiredIntentWake(current, now);
        if (snapshotDerived && Object.keys(current.mutationIntents).length > 0) {
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          current.generation += 1;
          current.state = "scheduled";
          current.dueAt = now;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.transportAttempts = 0;
          current.lastError = null;
          return finish("recheck", "active_intent");
        }

        if (snapshotDerived && !result.successorObservation) return reconcile("legacy_unfenced", "recheck");
        if (snapshotDerived && successorFence
          && (successorFence.mutationVersion < completionEntryMutationVersion
            || successorFence.mutationVersion < current.mutationVersion
            || current.mutationVersion !== completionEntryMutationVersion)) {
          return reconcile("version_advanced", "superseded");
        }
        if (snapshotDerived && result.successorObservation
          && result.successorObservation.roomStamp !== probe.roomStamp) return reconcile("room_stamp_changed", "recheck");
        if (snapshotDerived && !successorObligationMatches(result)) {
          const mismatch = successorMismatchReason(result);
          if (mismatch) return reconcile(mismatch, "recheck");
          return fail("invalid_completion");
        }

        if (!snapshotDerived && current.mutationVersion !== completionEntryMutationVersion) {
          // Preserve the existing mutation-race recovery for transport and
          // lease results, without treating those errors as successor proof.
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          current.generation += 1;
          current.state = "scheduled";
          current.dueAt = now;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.transportAttempts = 0;
          current.actionKey = null;
          current.lastError = null;
          return finish("superseded", "version_advanced");
        }

        current.completedTicketId = ticket.ticketId;
        current.completedRunToken = runToken;
        current.ticketId = null;
        current.runToken = null;
        current.watchdogAt = null;
        current.transportAttempts = 0;

        if (!probe.room) {
          current.state = "idle";
          current.dueAt = null;
          current.actionKey = null;
          current.lastError = null;
          current.successorRecovery = normalizeSuccessorRecovery(undefined);
          return finish("applied");
        }

        const retryableTerminalPredecessor = result.kind === "retryable_error"
          && result.stage === "reconcile"
          && (Boolean(terminalRetryableWork) || Boolean(result.completedDecisionId && result.code !== "work_missing"));
        if (retryableTerminalPredecessor) {
          current.actionKey = null;
          return reconcile("prior_work_terminal", "recheck");
        }

        if (result.kind === "committed_or_stale") {
          current.attempt = 0;
          current.lastError = null;
          const conflict = this.applyNext(current, result.next, probe, result.successorObservation!);
          if (conflict?.recheckable) return reconcile(conflict.reason, "recheck");
          if (conflict) return finish("rejected", conflict.reason);
          current.successorRecovery = normalizeSuccessorRecovery(undefined);
        } else if (result.kind === "deferred") {
          current.state = "scheduled";
          current.dueAt = Math.max(now, result.until);
          current.lastError = null;
        } else if (result.kind === "retryable_error") {
          if (result.decisionId && decisionWork?.decision_id === result.decisionId
            && decisionWork.status === "claimed" && (decisionWork.lease_until ?? 0) > now) {
            current.state = "scheduled";
            current.dueAt = decisionWork.lease_until;
            current.actionKey = null;
            current.lastError = { stage: result.stage, code: result.code };
            return finish("applied");
          }
          if (result.decisionId && decisionWork?.decision_id === result.decisionId
            && decisionWork.status === "claimed" && (decisionWork.lease_until ?? 0) <= now) {
            current.state = "scheduled";
            current.dueAt = now;
            current.actionKey = { roomId: identity.roomId, actorId: decisionWork.bot_id,
              revision: decisionWork.action_revision, decisionId: decisionWork.decision_id,
              dueAt: Math.max(now, decisionWork.available_at),
              ...(current.actionKey?.revision === decisionWork.action_revision && current.actionKey.issueProbe
                ? { issueProbe: current.actionKey.issueProbe } : {}) };
            current.lastError = { stage: result.stage, code: result.code };
            return finish("applied");
          }
          current.attempt += 1;
          current.lastError = { stage: result.stage, code: result.code };
          if (current.attempt >= 3) {
            current.state = "failed";
            current.dueAt = null;
            current.actionKey = null;
            return finish("rejected");
          }
          current.state = "retry_scheduled";
          current.dueAt = Math.max(now, result.retryAt);
          if (result.completedDecisionId || result.stage === "reconcile" && result.code === "work_missing" && !result.decisionId) {
            current.actionKey = null;
          }
          if (result.stage === "reconcile" && result.code === "work_missing" && !result.decisionId) {
            current.dueAt = Math.max(current.dueAt, now + (current.attempt === 1 ? 1_000 : 5_000));
          }
          if (result.decisionId && decisionWork && decisionWork.decision_id === result.decisionId
            && decisionWork.status === "pending" && decisionWork.available_at === result.retryAt) {
            current.dueAt = decisionWork.available_at;
            current.actionKey = { roomId: identity.roomId, actorId: decisionWork.bot_id,
              revision: decisionWork.action_revision, decisionId: decisionWork.decision_id, dueAt: current.dueAt,
              ...(current.actionKey?.revision === decisionWork.action_revision && current.actionKey.issueProbe
                ? { issueProbe: current.actionKey.issueProbe } : {}) };
          } else if (result.decisionId) {
            current.state = "failed";
            current.dueAt = null;
            current.lastError = { stage: "complete", code: "invalid_completion" };
            return finish("rejected", "proof_invalid");
          }
        } else if (result.kind === "idle") {
          const legitimateIdle = result.reason === "missing" ? !probe.room && observedObligation?.kind === "missing"
            : result.reason === "terminal" ? probe.room.status === "finished" && observedObligation?.kind === "terminal"
              : ["playing", "heroes"].includes(probe.room.status) && observedObligation?.kind === "human_action"
                && (probe.pendingWorkCount ?? 0) === 0;
          if (!legitimateIdle) {
            current.state = "failed";
            current.dueAt = null;
            current.actionKey = null;
            current.lastError = { stage: "complete", code: "invalid_completion" };
            return reconcile("idle_conflict", "recheck");
          }
          current.state = "idle";
          current.dueAt = null;
          current.actionKey = null;
          current.lastError = null;
          current.successorRecovery = normalizeSuccessorRecovery(undefined);
        } else {
          current.state = "failed";
          current.dueAt = null;
          current.actionKey = null;
          current.lastError = { stage: result.stage, code: result.code };
          const terminalReason: BotSuccessorCompletionReason = result.code === "canonical_timer_no_progress" ? "timer_no_progress"
            : result.code === "canonical_checkpoint_no_progress" ? "checkpoint_no_progress"
              : result.code === "same_key_still_eligible" ? "same_key_still_eligible" : "proof_invalid";
          current.successorRecovery = { ...normalizeSuccessorRecovery(current.successorRecovery), lastReason: terminalReason };
          return finish("rejected", terminalReason);
        }

        return finish("applied");
      });

      if (completion.evidence) {
        await emitBotProgressIssueDiagnostic(this.completionDiagnosticContext(identity), completion.evidence.facts, completion.evidence.event);
      }
      const afterCompletion = completion.final;
      if (afterCompletion && (normalizeBotTestLifecycle(afterCompletion.lifecycle).closure === "draining"
        || normalizeBotTestLifecycle(afterCompletion.lifecycle).smokeExpiresAt !== null && probe.room?.status === "finished")) {
        await this.requestLifecycleStop(identity);
      }
      return Response.json(completion.response);
    }

    if (path === "/status" && request.method === "POST") {
      try { return Response.json(await this.responseState(identity)); }
      catch { return Response.json({ error: "Room identity mismatch." }, { status: 409 }); }
    }

    return Response.json({ error: "Not found." }, { status: 404 });
  }

  private async probeCompletion(identity: BotRoomIdentity, result: BotProgressCompletion) {
    const statements = [this.env.DB.prepare("SELECT id, code, status, phase, turn_epoch, turn_seat, pending_json FROM rooms WHERE id = ?")
      .bind(identity.roomId)];
    let completedWorkIndex: number | undefined;
    let decisionWorkIndex: number | undefined;
    let nextWorkIndex: number | undefined;
    const completedDecisionId = result.completedDecisionId;
    const decisionId = result.kind === "retryable_error" || result.kind === "failed" ? result.decisionId : undefined;
    if (completedDecisionId) {
      completedWorkIndex = statements.length;
      statements.push(this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE decision_id = ? AND room_id = ?")
        .bind(completedDecisionId, identity.roomId));
    }
    if (decisionId && decisionId !== completedDecisionId) {
      decisionWorkIndex = statements.length;
      statements.push(this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE decision_id = ? AND room_id = ?")
        .bind(decisionId, identity.roomId));
    }
    if (result.kind === "committed_or_stale" && result.next.kind === "bot") {
      if (result.next.actionKey.roomId !== identity.roomId) throw new Error("invalid bot action key");
      nextWorkIndex = statements.length;
      statements.push(this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?")
        .bind(identity.roomId, result.next.actionKey.actorId, result.next.actionKey.revision));
    }
    const pendingWorkIndex = statements.length;
    statements.push(this.env.DB.prepare("SELECT COUNT(*) AS count FROM bot_work WHERE room_id = ? AND status IN ('pending', 'claimed')")
      .bind(identity.roomId));
    const results = await this.env.DB.batch(statements);
    const first = (index: number) => results[index]?.results?.[0] ?? null;
    const room = first(0) as RoomProbe | null;
    const roomStamp = room ? await canonicalRoomStamp(room) : null;
    const proofWork = completedWorkIndex === undefined ? null : first(completedWorkIndex) as WorkProbe | null;
    const decisionWork = decisionId ? decisionId === completedDecisionId ? proofWork
      : decisionWorkIndex === undefined ? null : first(decisionWorkIndex) as WorkProbe | null : null;
    const probe: { room: RoomProbe | null; roomStamp: string | null; nextWork?: WorkProbe | null;
      completedWork?: WorkProbe | null; decisionWork?: WorkProbe | null; pendingWorkCount?: number } = {
      room, roomStamp,
      pendingWorkCount: Number((first(pendingWorkIndex) as { count?: number } | null)?.count ?? 0),
    };
    if (completedDecisionId) probe.completedWork = proofWork;
    else if (decisionId) probe.completedWork = decisionWork;
    if (decisionId) probe.decisionWork = decisionWork;
    if (nextWorkIndex !== undefined) probe.nextWork = first(nextWorkIndex) as WorkProbe | null;
    return probe;
  }

  private scheduleFreshReconciliation(current: StoredBotProgress, ticket: BotProgressTicket, runToken: string,
    reason: BotSuccessorCompletionReason): "scheduled" | "failed" {
    const successorRecovery = normalizeSuccessorRecovery(current.successorRecovery);
    const isRecheck = reason === "legacy_unfenced" || reason === "timer_missing" || reason === "timer_changed"
      || reason === "idle_conflict" || reason === "next_work_missing" || reason === "next_work_status" || reason === "next_work_due"
      || reason === "obligation_missing" || reason === "room_stamp_changed" || reason === "prior_work_terminal";
    if (successorRecovery.consecutive >= MAX_SUCCESSOR_SUPERSESSIONS) {
      current.successorRecovery = { ...successorRecovery, lastReason: "reconcile_exhausted" };
      current.completedTicketId = ticket.ticketId;
      current.completedRunToken = runToken;
      current.generation += 1;
      current.state = "failed";
      current.dueAt = null;
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.actionKey = null;
      current.lastError = { stage: "reconcile", code: "successor_reconcile_exhausted" };
      return "failed";
    }
    if (isRecheck && successorRecovery.recheckUsed) {
      current.successorRecovery = { ...successorRecovery, lastReason: reason };
      current.completedTicketId = ticket.ticketId;
      current.completedRunToken = runToken;
      current.generation += 1;
      current.state = "failed";
      current.dueAt = null;
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.actionKey = null;
      current.lastError = { stage: "reconcile", code: stableRecheckError(reason) };
      return "failed";
    }
    const previous = successorRecovery.consecutive;
    current.successorRecovery = {
      ...successorRecovery,
      consecutive: Math.min(MAX_SUCCESSOR_SUPERSESSIONS, previous + 1),
      ...(isRecheck ? { recheckUsed: true } : {}),
      lastReason: reason,
    };
    current.completedTicketId = ticket.ticketId;
    current.completedRunToken = runToken;
    current.generation += 1;
    current.state = "scheduled";
    current.dueAt = this.now() + SUCCESSOR_RECONCILE_BACKOFF_MS[Math.min(previous, SUCCESSOR_RECONCILE_BACKOFF_MS.length - 1)];
    current.ticketId = null;
    current.runToken = null;
    current.watchdogAt = null;
    current.actionKey = null;
    current.transportAttempts = 0;
    current.lastError = null;
    if (reason === "prior_work_terminal") current.dueAt = this.now() + 1_000;
    return "scheduled";
  }

  private applyNext(current: StoredBotProgress, next: BotProgressNext,
    probe: { room: RoomProbe | null; nextWork?: WorkProbe | null; pendingWorkCount?: number },
    observation: BotSuccessorObservation): { reason: BotSuccessorCompletionReason; recheckable: boolean } | null {
    const obligation = observation.obligation;
    if (next.kind === "idle") {
      if (next.reason === "terminal" && (probe.room?.status !== "finished" || obligation.kind !== "terminal")
        || next.reason === "human" && (!probe.room || !["playing", "heroes"].includes(probe.room.status)
          || obligation.kind !== "human_action" || (probe.pendingWorkCount ?? 0) > 0)) {
        current.state = "failed";
        current.dueAt = null;
        current.lastError = { stage: "reconcile", code: "invalid_completion" };
        current.actionKey = null;
        return { reason: "idle_conflict", recheckable: true };
      }
      current.state = "idle";
      current.dueAt = null;
      current.lastError = null;
      current.actionKey = null;
      return null;
    }
    if (next.kind === "timer") {
      if (next.timerKind === "immediate_checkpoint" && obligation.kind === "immediate_checkpoint"
        && next.checkpointIdentity === obligation.checkpointRef && next.dueAt <= this.now() + 1_000) {
        current.state = "scheduled";
        current.dueAt = this.now();
        current.lastError = null;
        current.actionKey = null;
        return null;
      }
      if (obligation.kind !== "timer" || next.timerKind === undefined || !next.timerIdentity
        || obligation.timerKind !== next.timerKind || obligation.checkpointRef !== next.timerIdentity
        || obligation.dueAt !== next.dueAt) {
        current.state = "failed";
        current.dueAt = null;
        current.lastError = { stage: "reconcile", code: "invalid_completion" };
        current.actionKey = null;
        return { reason: "timer_changed", recheckable: true };
      }
      current.state = "scheduled";
      current.dueAt = next.dueAt;
      current.lastError = null;
      current.actionKey = null;
      return null;
    }

    if (next.kind === "reconcile") {
      if (!probe.room || !["playing", "heroes"].includes(probe.room.status) || obligation.kind !== "bot_action") {
        current.state = "failed";
        current.dueAt = null;
        current.lastError = { stage: "reconcile", code: "invalid_completion" };
        current.actionKey = null;
        return { reason: "proof_invalid", recheckable: false };
      }
      current.state = "scheduled";
      current.dueAt = Math.max(this.now(), next.dueAt);
      current.lastError = null;
      current.actionKey = null;
      return null;
    }

    const work = probe.nextWork;
    if (obligation.kind !== "bot_action" || obligation.actorId !== next.actionKey.actorId
      || obligation.actionRevision !== next.actionKey.revision) {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "invalid_completion" };
      current.actionKey = null;
      return { reason: "proof_invalid", recheckable: false };
    }
    if (!work || work.decision_id !== next.decisionId || work.bot_id !== next.actionKey.actorId
      || work.action_revision !== next.actionKey.revision) {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "work_missing" };
      current.actionKey = null;
      return { reason: work ? "proof_invalid" : "next_work_missing", recheckable: !work };
    }
    if (work.status === "consumed") {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "same_key_still_eligible" };
      current.actionKey = null;
      return { reason: "next_work_status", recheckable: true };
    }
    if (work.status === "claimed") {
      if ((work.lease_until ?? 0) > this.now() && next.dueAt === work.lease_until) {
        current.state = "scheduled";
        current.dueAt = work.lease_until;
        current.actionKey = null;
        current.lastError = null;
        return null;
      }
      if ((work.lease_until ?? 0) <= this.now() && next.dueAt >= this.now()) {
        current.state = "scheduled";
        current.dueAt = next.dueAt;
        current.actionKey = { ...next.actionKey, decisionId: next.decisionId, dueAt: next.dueAt };
        current.lastError = null;
        return null;
      }
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "invalid_completion" };
      current.actionKey = null;
      return { reason: "next_work_due", recheckable: true };
    }
    if (work.status === "pending" && work.available_at !== next.dueAt) {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "invalid_completion" };
      current.actionKey = null;
      return { reason: "next_work_due", recheckable: true };
    }
    if (work.status !== "pending") {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "invalid_completion" };
      current.actionKey = null;
      return { reason: "next_work_status", recheckable: false };
    }
    current.state = "scheduled";
    current.dueAt = next.dueAt;
    current.actionKey = { ...next.actionKey, decisionId: next.decisionId, dueAt: next.dueAt };
    current.lastError = null;
    return null;
  }

  async alarm(): Promise<void> {
    const diagnostics = this.timingContext();
    const lifecycleAction = await this.serialized(async () => {
      const stored = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (!stored) return "none" as const;
      const state = await this.load(stored);
      const lifecycle = normalizeBotTestLifecycle(state.lifecycle);
      if (lifecycle.closure === "closed" || lifecycle.closure === "failed") {
        await this.state.storage.deleteAlarm();
        return "terminal" as const;
      }
      if (lifecycle.closure === "draining" || lifecycle.stopRequestedAt !== null
        || lifecycle.smokeExpiresAt !== null && lifecycle.smokeExpiresAt <= this.now()) {
        if (lifecycle.stopRequestedAt === null) state.lifecycle = requestBotTestLifecycleStop(lifecycle, this.now());
        if (state.state !== "running") state.dueAt ??= this.now() + BOT_TEST_STOP_RECOVERY_MS;
        await this.persist(state);
        return "drain" as const;
      }
      return "none" as const;
    });
    if (lifecycleAction === "terminal") return;
    if (lifecycleAction === "drain") {
      const stored = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (stored) await this.drainLifecycle(stored);
      return;
    }

    const snapshot = await this.serialized(async () => {
      const stored = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (!stored) {
        // D70 deployments previously keyed objects by reusable room code and
        // stored a v1 `wake`. It cannot safely identify a D1 room UUID, so
        // drain that obsolete owner without publishing an executable message.
        const legacy = await this.state.storage.get<unknown>(LEGACY_WAKE_KEY);
        if (legacy) {
          const writes = [this.state.storage.delete(LEGACY_WAKE_KEY), this.state.storage.deleteAlarm()];
          await Promise.all(writes);
        }
        return null;
      }
      // The lifecycle preflight normalizes legacy records, but does not persist
      // them when there is no lifecycle transition. Re-load through the same
      // normalizer before transport/final-grace decisions so a three-send
      // pre-D100 record cannot be mistaken for a definite rejection.
      const state = await this.load(stored);
      const now = this.now();
      const alarmEntryAt = now;
      const lifecycle = normalizeBotTestLifecycle(state.lifecycle);
      if (!mayScheduleBotTestWork(lifecycle)) {
        await this.persist({ ...state, lifecycle });
        return null;
      }
      if (removeExpiredMutationIntents(state, now)) armExpiredIntentWake(state, now);
      if (state.state === "idle" || state.state === "failed") {
        if (Object.keys(state.mutationIntents).length === 0) {
          await this.persist(state);
          return null;
        }
        state.state = "scheduled";
        state.generation += 1;
        state.dueAt = earliestIntentExpiry(state) ?? now + MUTATION_EXECUTION_BOUND_MS;
        state.ticketId = null;
        state.runToken = null;
        state.watchdogAt = null;
        state.lastError = null;
      }
      if (Object.keys(state.mutationIntents).length > 0) {
        const intentDue = earliestIntentExpiry(state) ?? now + MUTATION_EXECUTION_BOUND_MS;
        if (state.state === "issued" || state.state === "running") {
          state.watchdogAt = Math.max(state.watchdogAt ?? now + ISSUED_WATCHDOG_MS, intentDue);
        }
        else state.dueAt = Math.max(state.dueAt ?? intentDue, intentDue);
        await this.persist(state);
        return null;
      }
      const due = nextAlarmAt(state);
      if (due !== null && due > now) {
        await this.persist(state);
        return null;
      }
      if (state.state === "running") return { kind: "running" as const, state: structuredClone(state) };
      if (state.state === "issued" && (state.watchdogAt ?? 0) > now) {
        await this.persist(state);
        return null;
      }
      if ((state.state === "issued" || state.state === "retry_scheduled") && state.state === "issued"
        && state.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
        const mayStillBeDelivered = hasPossibleQueueDelivery(state);
        if (mayStillBeDelivered) {
          const finalClaimDeadline = finalClaimGraceDeadline(state, now);
          if (now < finalClaimDeadline) {
            state.finalClaimDeadline = finalClaimDeadline;
            state.watchdogAt = Math.max(finalClaimDeadline, earliestIntentExpiry(state) ?? finalClaimDeadline);
            await this.persist(state);
            return { kind: "final_grace" as const, state: structuredClone(state) };
          }
          const terminal = structuredClone(state);
          terminal.state = "failed";
          terminal.lastError = { stage: "queue_claim", code: "claim_timeout" };
          state.state = "failed";
          state.lastError = { stage: "queue_claim", code: "claim_timeout" };
          state.ticketId = null;
          state.runToken = null;
          state.watchdogAt = null;
          state.dueAt = null;
          state.actionKey = null;
          clearIssuedDelivery(state);
          await this.persist(state);
          return { kind: "terminal" as const, state: terminal, errorCode: "claim_timeout" as const };
        }
        const terminal = structuredClone(state);
        state.state = "failed";
        state.lastError = { stage: "queue_send", code: "transport_exhausted" };
        state.ticketId = null;
        state.runToken = null;
        state.watchdogAt = null;
        state.dueAt = null;
        state.actionKey = null;
        clearIssuedDelivery(state);
        await this.persist(state);
        return { kind: "terminal" as const, state: terminal, errorCode: "transport_exhausted" as const };
      }
      if (state.state === "scheduled" || state.state === "retry_scheduled") {
        state.generation += 1;
        state.state = "issued";
        state.ticketId = this.uuid();
        state.runToken = null;
        state.watchdogAt = now + ISSUED_WATCHDOG_MS;
        state.dueAt = Math.max(now, state.dueAt ?? now);
        state.transportAttempts = 0;
        clearIssuedDelivery(state);
        state.issuedAt = now;
        state.lastSendOutcome = "unknown";
        state.lastPossiblePublishAt = null;
      } else if (state.state === "issued") {
        if (state.finalClaimDeadline !== null && state.finalClaimDeadline !== undefined) {
          // Once the final no-republish grace has begun, only an exact ticket
          // claim or its bounded terminal timeout may move the state.
          state.watchdogAt = Math.max(state.finalClaimDeadline, earliestIntentExpiry(state) ?? state.finalClaimDeadline);
          await this.persist(state);
          return { kind: "final_grace" as const, state: structuredClone(state) };
        }
        state.watchdogAt = now + ISSUED_WATCHDOG_MS;
        state.issuedAt ??= now;
        state.lastSendOutcome = "unknown";
      }
      state.transportAttempts += 1;
      state.sendAttemptOrdinal = state.transportAttempts;
      state.sendAttemptPossibleAt = now;
      state.sendAttempts = [...(state.sendAttempts ?? []).filter((attempt) => attempt.ordinal !== state.transportAttempts), {
        ordinal: state.transportAttempts, possibleAt: now, completedAt: null, status: "pending" as const,
      }].sort((left, right) => left.ordinal - right.ordinal).slice(0, MAX_QUEUE_TRANSPORT_ATTEMPTS);
      state.lastSendOutcome = "unknown";
      state.lastError = null;
      await this.persist(state);
      await this.emitRuntimeTiming(diagnostics, state,
        state.transportAttempts === 1 ? "alarm_entry" : "alarm_retry_entry",
        Math.max(0, alarmEntryAt - (state.dueAt ?? alarmEntryAt)), state.transportAttempts, alarmEntryAt);
      return { kind: "send" as const, state: structuredClone(state), ticket: this.ticket(state) };
    });

    if (!snapshot) {
      const stored = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (stored && normalizeBotTestLifecycle(stored.lifecycle).closure === "draining") await this.drainLifecycle(stored);
      return;
    }
    if (snapshot.kind === "final_grace") {
      await this.emitDeliveryEvent(snapshot.state, "final_claim_grace", { result: "scheduled", critical: true,
        sendOutcome: snapshot.state.lastSendOutcome ?? "unknown", watchdogReason: "final_claim_grace" });
      return;
    }
    if (snapshot.kind === "terminal") {
      await this.emitDeliveryEvent(snapshot.state, "terminal_failure", { result: "failed", critical: true,
        errorCode: snapshot.errorCode, blockedReason: snapshot.errorCode, watchdogReason: "terminal" });
      return;
    }
    if (snapshot.kind === "running") {
      await this.recoverRunning(snapshot.state);
      return;
    }
    let sendOutcome: "accepted" | "rejected" | "unknown" = "accepted";
    const attemptOrdinal = snapshot.state.sendAttemptOrdinal ?? snapshot.state.transportAttempts;
    const attemptPossibleAt = snapshot.state.sendAttemptPossibleAt ?? this.now();
    let sendStartedAt = attemptPossibleAt;
    let sendEndedAt = sendStartedAt;
    try {
      const injectedFailures = this.env.WTK_TEST_CAPABILITIES === "1"
        ? await this.state.storage.get<number>(TEST_QUEUE_SEND_FAILURES_KEY) ?? 0
        : 0;
      const harvestFailureActorSeat = this.env.WTK_TEST_CAPABILITIES === "1"
        ? await this.state.storage.get<number>(TEST_HARVEST_QUEUE_SEND_ACTOR_SEAT_KEY)
        : undefined;
      const injectedHarvestFailures = this.env.WTK_TEST_CAPABILITIES === "1"
        && snapshot.state.actionKey?.issueProbe?.effect === "bumper_harvest"
        && (harvestFailureActorSeat === undefined
          || snapshot.state.actionKey.issueProbe.actorSeat
            === harvestFailureActorSeat)
        ? await this.state.storage.get<number>(TEST_HARVEST_QUEUE_SEND_FAILURES_KEY) ?? 0
        : 0;
      if (injectedFailures > 0 || injectedHarvestFailures > 0) {
        const key = injectedFailures > 0 ? TEST_QUEUE_SEND_FAILURES_KEY : TEST_HARVEST_QUEUE_SEND_FAILURES_KEY;
        const remaining = injectedFailures > 0 ? injectedFailures : injectedHarvestFailures;
        await this.state.storage.put(key, remaining - 1);
        if (key === TEST_HARVEST_QUEUE_SEND_FAILURES_KEY) await this.state.storage.delete(TEST_HARVEST_QUEUE_SEND_ACTOR_SEAT_KEY);
        throw Object.assign(new Error("test-only Queue send failure"), { code: "QUEUE_SEND_REJECTED" });
      }
      sendStartedAt = attemptPossibleAt;
      try { await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_start", 0,
        snapshot.state.transportAttempts, sendStartedAt); }
      catch { /* Delivery is independent of timing instrumentation. */ }
      await this.env.BOT_CONTINUATIONS.send(snapshot.ticket);
      sendEndedAt = this.now();
    } catch (error) {
      sendEndedAt = this.now();
      sendOutcome = definiteQueueSendRejection(error) ? "rejected" : "unknown";
    }
    let updatedDelivery: StoredBotProgress | null = null;
    let receiptCurrentAttempt = false;
    await this.serialized(async () => {
      const current = await this.load(snapshot.state);
      if (current.generation !== snapshot.state.generation || current.ticketId !== snapshot.state.ticketId || current.state !== "issued") return;

      receiptCurrentAttempt = current.sendAttemptOrdinal === attemptOrdinal
        && current.transportAttempts === attemptOrdinal;
      const attemptEvidence = current.sendAttempts?.find((attempt) => attempt.ordinal === attemptOrdinal);
      const newlyRecordedReceipt = attemptEvidence?.status === "pending";
      if (attemptEvidence && newlyRecordedReceipt) {
        attemptEvidence.status = sendOutcome;
        attemptEvidence.completedAt = sendEndedAt;
      }
      if (sendOutcome === "accepted") {
        current.lastPublishAcceptedAt = Math.max(current.lastPublishAcceptedAt ?? 0, sendEndedAt);
        current.lastPossiblePublishAt = Math.max(current.lastPossiblePublishAt ?? 0, sendEndedAt);
      } else if (sendOutcome === "unknown") {
        // The promise may have completed a publish before its ambiguous result
        // reached this Worker. Persist completion time, not just call start.
        current.lastPossiblePublishAt = Math.max(current.lastPossiblePublishAt ?? 0, sendEndedAt);
      }
      if (newlyRecordedReceipt && sendOutcome !== "rejected"
        && current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS
        && current.finalClaimDeadline !== null && current.finalClaimDeadline !== undefined) {
        // A newly completed accepted or ambiguous publish is new delivery
        // evidence even after final grace began. Extend only from that receipt's
        // completion time; timers and unresolved attempts never rearm the grace.
        current.finalClaimDeadline = Math.max(current.finalClaimDeadline, sendEndedAt + FINAL_CLAIM_GRACE_MS);
        current.watchdogAt = Math.max(current.finalClaimDeadline,
          earliestIntentExpiry(current) ?? current.finalClaimDeadline);
      }

      if (receiptCurrentAttempt) {
        current.lastSendOutcome = sendOutcome;
        if (sendOutcome === "accepted") {
          current.lastError = null;
          if (current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
            current.finalClaimDeadline = finalClaimGraceDeadline(current, sendEndedAt);
            current.watchdogAt = Math.max(current.finalClaimDeadline, earliestIntentExpiry(current) ?? current.finalClaimDeadline);
          } else {
            current.watchdogAt = Math.max(sendEndedAt + ISSUED_WATCHDOG_MS, earliestIntentExpiry(current) ?? 0);
          }
        } else if (sendOutcome === "unknown") {
          current.lastError = null;
          if (current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
            current.finalClaimDeadline = finalClaimGraceDeadline(current, sendEndedAt);
            current.watchdogAt = Math.max(current.finalClaimDeadline, earliestIntentExpiry(current) ?? current.finalClaimDeadline);
          } else {
            current.watchdogAt = Math.max(sendEndedAt + QUEUE_TRANSPORT_RETRY_MS[Math.min(attemptOrdinal - 1, 1)],
              earliestIntentExpiry(current) ?? 0);
          }
        } else {
          if (current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS && hasPossibleQueueDelivery(current)) {
            current.lastError = { stage: "queue_send", code: "queue_send_failed" };
            current.finalClaimDeadline = finalClaimGraceDeadline(current, sendEndedAt);
            current.watchdogAt = Math.max(current.finalClaimDeadline, earliestIntentExpiry(current) ?? current.finalClaimDeadline);
          } else if (current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
            const terminal = structuredClone(current);
            terminal.state = "failed";
            terminal.lastError = { stage: "queue_send", code: "transport_exhausted" };
            updatedDelivery = terminal;
            current.state = "failed";
            current.dueAt = null;
            current.ticketId = null;
            current.runToken = null;
            current.watchdogAt = null;
            current.lastError = { stage: "queue_send", code: "transport_exhausted" };
            current.actionKey = null;
            clearIssuedDelivery(current);
          } else {
            current.lastError = { stage: "queue_send", code: "queue_send_failed" };
            current.watchdogAt = Math.max(sendEndedAt + QUEUE_TRANSPORT_RETRY_MS[Math.min(attemptOrdinal - 1, 1)],
              earliestIntentExpiry(current) ?? 0);
          }
        }
      }
      // A late receipt from an older send contributes monotonic delivery
      // evidence, but cannot replace the active attempt's status or watchdog.
      await this.persist(current);
      if (current.state === "issued") updatedDelivery = structuredClone(current);
    });
    try {
      if (sendOutcome === "accepted") await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_end", sendEndedAt - sendStartedAt,
        snapshot.state.transportAttempts, sendEndedAt);
      else if (sendOutcome === "rejected") await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_failed", 0,
        snapshot.state.transportAttempts, sendEndedAt);
      else await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_unknown", 0,
        snapshot.state.transportAttempts, sendEndedAt);
    } catch { /* Timing evidence cannot alter the persisted delivery decision. */ }
    if (updatedDelivery) {
      if (updatedDelivery.state === "failed") {
        await this.emitDeliveryEvent(updatedDelivery, "terminal_failure", { result: "failed", critical: true,
          sendOutcome, errorCode: "transport_exhausted", blockedReason: "transport_exhausted", watchdogReason: "terminal" });
      } else {
        const stage = sendOutcome === "accepted" ? "queue_published"
          : sendOutcome === "rejected" ? "queue_send_failed" : "queue_send_unknown";
        await this.emitDeliveryEvent(updatedDelivery, stage, { result: sendOutcome === "accepted" ? "scheduled" : "retry",
          sendOutcome, errorCode: sendOutcome === "rejected" ? "queue_send_failed" : undefined,
          attempt: attemptOrdinal, sendAttemptOrdinal: attemptOrdinal, sendAttemptPossibleAt: attemptPossibleAt,
          sendReceiptCurrentAttempt: receiptCurrentAttempt,
          watchdogReason: sendOutcome === "accepted" ? updatedDelivery.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS
            ? "final_claim_grace" : "publish_grace" : sendOutcome === "rejected" ? "send_rejected" : "send_unknown" });
        if (updatedDelivery.finalClaimDeadline !== null && updatedDelivery.finalClaimDeadline !== undefined) {
          await this.emitDeliveryEvent(updatedDelivery, "final_claim_grace", { result: "scheduled", critical: true,
            sendOutcome, watchdogReason: "final_claim_grace" });
        }
      }
    }
    // The persisted watchdog owns retrying the same issued ticket. Returning
    // normally avoids an immediate platform alarm retry racing that policy.
  }

  private ticket(state: StoredBotProgress): BotProgressTicket {
    return { version: 2, roomId: state.roomId, roomCode: state.roomCode, generation: state.generation, ticketId: state.ticketId! };
  }

  private async recoverRunning(observed: StoredBotProgress) {
    const diagnostics = this.completionDiagnosticContext({ roomId: observed.roomId, roomCode: observed.roomCode });
    const alarmAt = await this.state.storage.getAlarm().catch(() => null);
    const issueFacts = this.progressIssueFacts(observed);
    await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
      stage: "recovery_started", result: "received", runtimeState: observed.state,
      generation: observed.generation, dueAt: observed.dueAt ?? undefined,
      watchdogAt: observed.watchdogAt ?? undefined, alarmAt,
      attempt: observed.attempt,
    });
    let room: RoomProbe | null;
    let lease: LeaseProbe | null;
    try {
      room = await this.env.DB.prepare("SELECT id, code, status, phase, pending_json FROM rooms WHERE id = ?")
        .bind(observed.roomId).first<RoomProbe>();
      if (!room) {
        await this.setTerminal(observed, "idle", null);
        const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (current) await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
          stage: "recovery_completed", result: "idle", obligation: "terminal", runtimeState: current.state,
          generation: current.generation, alarmAt: await this.state.storage.getAlarm(), attempt: observed.attempt,
          coverage: "terminal",
        });
        return;
      }
      if (room.code !== observed.roomCode) {
        await this.setTerminal(observed, "failed", { stage: "reconcile", code: "room_identity_mismatch" });
        const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (current) await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
          stage: "recovery_completed", result: "failed", obligation: "invalid", runtimeState: current.state,
          generation: current.generation, alarmAt: await this.state.storage.getAlarm(), attempt: observed.attempt,
          errorCode: "room_identity_mismatch", blockedReason: "room_identity_mismatch", coverage: "genuine_failed",
          observedPhase: room.phase, critical: true,
        });
        return;
      }
      lease = await this.env.DB.prepare(`SELECT
        (SELECT lease_until FROM bot_room_scheduler WHERE room_id = ?) AS room_lease_until,
        (SELECT MAX(lease_until) FROM bot_work WHERE room_id = ? AND status = 'claimed') AS work_lease_until`)
        .bind(observed.roomId, observed.roomId).first<LeaseProbe>();
    } catch {
      await this.deferRecovery(observed, this.now() + 2_000, { stage: "d1_read", code: "d1_unavailable" });
      const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (current) await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
        stage: "recovery_completed", result: "retry", obligation: "retry", runtimeState: current.state,
        generation: current.generation, dueAt: current.dueAt ?? undefined,
        watchdogAt: current.watchdogAt ?? undefined, alarmAt: await this.state.storage.getAlarm(),
        attempt: current.attempt, errorCode: "d1_unavailable", blockedReason: "d1_unavailable",
        coverage: "retry", critical: true,
      });
      return;
    }
    const now = this.now();
    const activeLeaseUntil = Math.max(lease?.room_lease_until ?? 0, lease?.work_lease_until ?? 0);
    if (activeLeaseUntil > now) {
      // Preserve the running ticket until the actual D1 lease expiry. No hot
      // queue retry is used for ordinary lease contention.
      await this.deferRecovery(observed, activeLeaseUntil, null, false);
      const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
        stage: "recovery_completed", result: "retry", runtimeState: current?.state ?? "absent",
        generation: current?.generation ?? observed.generation, dueAt: current?.dueAt ?? activeLeaseUntil,
        watchdogAt: current?.watchdogAt ?? activeLeaseUntil, alarmAt: await this.state.storage.getAlarm(),
        attempt: observed.attempt, leaseValid: true, coverage: "retry",
      });
      return;
    }
    await this.serialized(async () => {
      const current = await this.load(observed);
      if (current.state !== "running" || current.generation !== observed.generation || current.ticketId !== observed.ticketId
        || current.runToken !== observed.runToken) return;
      if (!mayScheduleBotTestWork(current.lifecycle)) {
        current.state = "idle";
        current.generation += 1;
        current.ticketId = null;
        current.runToken = null;
        current.watchdogAt = null;
        current.dueAt = null;
        current.actionKey = null;
        current.lastError = null;
        await this.persist(current);
        return;
      }
      current.state = "scheduled";
      current.generation += 1; // fences a late completion from the old run
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.dueAt = Math.min(this.now(), earliestIntentExpiry(current) ?? this.now());
      current.actionKey = null;
      current.attempt = 0;
      current.transportAttempts = 0;
      current.lastError = null;
      await this.persist(current);
    });
    const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
    const recoveryCoverage: NonNullable<import("./bot-diagnostics").BotProgressIssueEvent["coverage"]> = !current
      ? "unverified" : current.state === "failed" ? "genuine_failed"
        : room.status === "finished" ? "terminal"
          : current.state === "retry_scheduled" ? "retry"
            : current.state === "scheduled" ? "reconciliation_scheduled" : "unverified";
    const recoveryResult: NonNullable<import("./bot-diagnostics").BotProgressIssueEvent["result"]> = !current
      ? "deferred" : current.state === "failed" ? "failed"
        : current.state === "idle" ? "idle" : current.state === "retry_scheduled" ? "retry"
          : current.state === "scheduled" ? "recovered" : "deferred";
    await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
      stage: "recovery_completed", result: recoveryResult, runtimeState: current?.state ?? "absent",
      generation: current?.generation ?? observed.generation, dueAt: current?.dueAt ?? undefined,
      watchdogAt: current?.watchdogAt ?? undefined, alarmAt: await this.state.storage.getAlarm(),
      attempt: observed.attempt, leaseValid: false, coverage: recoveryCoverage, observedPhase: room.phase,
      ...(current?.state === "failed" ? { obligation: "invalid" as const, critical: true,
        errorCode: current.lastError?.code, blockedReason: current.lastError?.code } : {}),
      ...(recoveryCoverage === "unverified" ? { critical: true } : {}),
    });
    if (current && normalizeBotTestLifecycle(current.lifecycle).closure === "draining") {
      await this.drainLifecycle(observed);
    }
  }

  private async deferRecovery(observed: StoredBotProgress, until: number, error: StoredBotProgress["lastError"], advanceAttempt = true) {
    await this.serialized(async () => {
      const current = await this.load(observed);
      if (current.state !== "running" || current.generation !== observed.generation || current.ticketId !== observed.ticketId
        || current.runToken !== observed.runToken) return;
      if (error) {
        current.attempt = advanceAttempt ? current.attempt + 1 : current.attempt;
        current.lastError = error;
        if (current.attempt >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.lastError = { stage: error.stage, code: "transport_exhausted" };
          await this.persist(current);
          return;
        }
      }
      current.watchdogAt = Math.max(this.now(), until);
      await this.persist(current);
    });
  }

  private async setTerminal(observed: StoredBotProgress, stateName: "idle" | "failed", error: StoredBotProgress["lastError"]) {
    await this.serialized(async () => {
      const current = await this.load(observed);
      if (current.generation !== observed.generation || current.ticketId !== observed.ticketId || current.runToken !== observed.runToken) return;
      current.state = stateName;
      current.dueAt = null;
      current.ticketId = null;
      current.runToken = null;
      current.watchdogAt = null;
      current.actionKey = null;
      current.lastError = error;
      await this.persist(current);
    });
  }
}
