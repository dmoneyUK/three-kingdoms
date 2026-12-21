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
  type ServerContinuationTicket,
  type BotQueueTicket,
  type BotRoomIdentity,
  type BotSuccessorCompletionReason,
  type BotSuccessorFence,
  type BotSuccessorObservation,
  type BotCanonicalObligation,
  type BotSuccessorExpectedNextKind,
} from "./bot-progress";
import { canonicalRoomStamp, canonicalTimerCheckpointRef } from "./bot-obligation-proof";
import { canonicalPendingTimerDescriptor } from "./bot-obligation";
import { readCanonicalSnapshot } from "../app/api/rooms/canonical/room-snapshot";
import { CanonicalPermitStore } from "../app/api/rooms/canonical/permit-store";
import { buildCanonicalW09NegationSettleInput, buildCanonicalW09SharedWindowSettleInput,
  canonicalIntentDigest, canonicalNegationWinnerWait, compileCanonicalPlan } from "../app/api/rooms/canonical/registry";
import type { CanonicalAckWitness, CanonicalOperationInput, CanonicalPermit, CanonicalPermitRow,
  CanonicalSnapshot, CanonicalSubmissionRow, CanonicalW08WindowClaimInput,
  CanonicalW09WindowSettleInput } from "../app/api/rooms/canonical/contracts";
import {
  canonicalPermitOperationKind,
  canonicalPermitNextAlarmAt,
  canonicalPermitRowIsTerminal,
  canonicalPermitRecord,
  canonicalPermitRuntimeSummary,
  isCanonicalServerContinuationTicket,
  CANONICAL_PERMIT_RECOVERY_MS,
  CANONICAL_PERMIT_STORAGE_KEY,
  parseCanonicalOperationInput,
  type CanonicalContinuationWake,
  type CanonicalContinuationRun,
  type CanonicalPermitDescriptor,
  type StoredCanonicalPermitState,
} from "./canonical-permits";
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
import { IMPLEMENTED_STANDARD_HEROES } from "../game/heroes";
import { responseDecisionFor, resolveResponseDecision, type ResponseContext } from "../game/response-decision";
import type { Card } from "../game/model";
import type { Pending } from "../game/pending";
import { playersInTurnOrder } from "../game/rules";
import { sharedResponsePriority } from "../game/shared-response-strategies";
import { SHARED_RESPONSE_SETTLEMENT_LEASE_MS } from "../game/shared-response-window";
import { STANDARD_108_DECK } from "../game/standard-deck";
import { STANDARD_ROLE_SETS } from "../game/role-sets";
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
  BOT_CONTINUATIONS: { send(message: BotQueueTicket): Promise<void> };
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
const CANONICAL_PERMIT_GRANT_MS = 10_000;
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

function hasCanonicalHeroSelectionSnapshot(snapshot: CanonicalSnapshot): boolean {
  const { room, players } = snapshot;
  if (room.status !== "heroes" || room.phase !== null || room.turn_seat !== null || room.turn_epoch !== 0
    || room.pending_json !== null || room.deck_json !== null || room.discard_json !== null
    || room.log_json !== null || room.skill_state_json !== null || room.causal_envelope_json !== null
    || snapshot.work.length > 1 || snapshot.scratchCount !== 0
    || snapshot.submissions.length !== 0) return false;
  const seated = players.filter((player) => player.seat >= 0).sort((left, right) => left.seat - right.seat);
  const expectedRoles = STANDARD_ROLE_SETS[seated.length];
  if (!expectedRoles || seated.some((player, index) => player.seat !== index || !player.role
    || player.hp !== null || player.max_hp !== null)) return false;
  const validHeroIds = new Set(IMPLEMENTED_STANDARD_HEROES.map((hero) => hero.id));
  const selectedHeroes = seated.flatMap((player) => player.hero ? [player.hero] : []);
  const validPlayers = players.every((player) => {
    if (player.seat < 0) return player.role === null && player.hero === null;
    if (player.hero_options_json === null) return false;
    try {
      const options: unknown = JSON.parse(player.hero_options_json);
      const optionIds = Array.isArray(options) ? options.map((option) =>
        option && typeof option === "object" && !Array.isArray(option)
          ? (option as Record<string, unknown>).id : null) : [];
      return Array.isArray(options) && options.length > 0 && options.every((option) =>
        Boolean(option && typeof option === "object" && !Array.isArray(option)
          && typeof (option as Record<string, unknown>).id === "string"
          && validHeroIds.has((option as Record<string, unknown>).id as string)))
        && new Set(optionIds).size === options.length
        && (player.hero === null || optionIds.includes(player.hero));
    } catch {
      return false;
    }
  });
  const validWork = snapshot.work.length === 0
    ? snapshot.scheduler === null
    : snapshot.work[0].status === "claimed" && snapshot.work[0].budget_reserved === 1
      && snapshot.work[0].lease_token !== null && snapshot.work[0].lease_until !== null
      && Boolean(snapshot.scheduler?.lease_token) && Boolean(snapshot.scheduler?.lease_until)
      && seated.some((player) => player.id === snapshot.work[0].bot_id && player.controller_type === "bot"
        && player.is_test_player === 0 && player.hero !== null);
  return validPlayers && selectedHeroes.length === new Set(selectedHeroes).size && validWork
    && [...seated.map((player) => player.role)].sort().join("\u0000")
      === [...expectedRoles].sort().join("\u0000");
}

function hasCanonicalInitialDealSnapshot(snapshot: CanonicalSnapshot): boolean {
  const { room, players } = snapshot;
  if (room.status !== "playing" || room.turn_epoch !== 1 || room.turn_seat === null
    || room.discard_json !== "[]" || room.causal_envelope_json !== null
    || !Number.isSafeInteger(room.turn_start_public_sequence) && room.turn_start_public_sequence !== null
    || snapshot.scratchCount !== 0 || snapshot.submissions.length !== 0) return false;
  const seated = players.filter((player) => player.seat >= 0).sort((left, right) => left.seat - right.seat);
  const roles = STANDARD_ROLE_SETS[seated.length];
  const lord = seated.find((player) => player.role === "Lord");
  const heroById = new Map(IMPLEMENTED_STANDARD_HEROES.map((hero) => [hero.id, hero]));
  if (!roles || !lord || room.turn_seat !== lord.seat
    || [...seated.map((player) => player.role)].sort().join("\u0000") !== [...roles].sort().join("\u0000")
    || new Set(seated.map((player) => player.hero)).size !== seated.length
    || seated.some((player, index) => {
      const hero = player.hero ? heroById.get(player.hero) : undefined;
      const hp = (hero?.hp ?? -1) + (player.role === "Lord" ? 1 : 0);
      return player.seat !== index || !hero || player.hp !== hp || player.max_hp !== hp || player.alive !== 1
        || player.judgement_json !== "[]" || player.equipment_json !== "{}";
    })) return false;
  const turnPending = (() => {
    try { return room.pending_json === null ? null : JSON.parse(room.pending_json) as Record<string, unknown>; }
    catch { return undefined; }
  })();
  if (!(room.phase === "draw" && room.pending_json === null
    || room.phase === "response" && turnPending?.kind === "trigger" && turnPending.event === "turn_start"
      && turnPending.actorId === lord.id)) return false;
  let deck: unknown;
  try { deck = room.deck_json === null ? null : JSON.parse(room.deck_json); } catch { return false; }
  if (!Array.isArray(deck) || deck.length + seated.length * 4 !== STANDARD_108_DECK.length
    || seated.some((player) => {
      try { return !Array.isArray(JSON.parse(player.hand_json ?? "null")) || JSON.parse(player.hand_json ?? "null").length !== 4; }
      catch { return true; }
    })) return false;
  const cardIds = new Set<string>();
  for (const card of [...deck, ...seated.flatMap((player) => {
    try { return JSON.parse(player.hand_json ?? "[]") as unknown[]; } catch { return []; }
  })]) {
    if (!card || typeof card !== "object" || Array.isArray(card)
      || typeof (card as Record<string, unknown>).id !== "string" || cardIds.has((card as Record<string, unknown>).id as string)) return false;
    cardIds.add((card as Record<string, unknown>).id as string);
  }
  const validWork = snapshot.work.length === 0 ? snapshot.scheduler === null
    : snapshot.work.length === 1 && snapshot.work[0].status === "claimed"
      && snapshot.work[0].budget_reserved === 1 && snapshot.work[0].lease_token !== null
      && snapshot.work[0].lease_until !== null && Boolean(snapshot.scheduler?.lease_token)
      && Boolean(snapshot.scheduler?.lease_until)
      && seated.some((player) => player.id === snapshot.work[0].bot_id
        && player.controller_type === "bot" && player.is_test_player === 0);
  return cardIds.size === STANDARD_108_DECK.length && validWork;
}

function hasCanonicalW04Snapshot(snapshot: CanonicalSnapshot): boolean {
  const { room, players } = snapshot;
  if (room.status !== "playing" || room.write_protocol !== 1 || room.turn_seat === null
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || !["draw", "response", "play", "discard", "resolving"].includes(room.phase ?? "")
    || snapshot.scratchCount !== 0 || snapshot.submissions.length !== 0
    || !players.some((player) => player.seat === room.turn_seat && player.alive === 1)) return false;
  if (room.pending_json !== null) {
    try {
      const pending: unknown = JSON.parse(room.pending_json);
      if (!pending || typeof pending !== "object" || Array.isArray(pending)) return false;
    } catch { return false; }
  }
  return true;
}

function hasCanonicalW05RoomSnapshot(snapshot: CanonicalSnapshot): boolean {
  const { room } = snapshot;
  if (room.status !== "playing" || room.write_protocol !== 1 || room.turn_seat === null
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount !== 0
    || !snapshot.players.some((player) => player.seat === room.turn_seat && player.alive === 1)) return false;
  if (room.phase?.startsWith("play")) return room.pending_json === null;
  if (room.phase !== "response" || room.pending_json === null) return false;
  try {
    const pending: unknown = JSON.parse(room.pending_json);
    if (!pending || typeof pending !== "object" || Array.isArray(pending)) return false;
    const value = pending as Record<string, unknown>;
    if (value.kind === "negation_window") {
      const continuation = value.continuation as Record<string, unknown> | undefined;
      const effect = continuation?.effect as Record<string, unknown> | undefined;
      const rootKinds: Record<string, string> = {
        draw_two: "DrawTwo", oath: "Oath", harvest_target: "BumperHarvest", borrowed_sword: "BorrowedSword",
        dismantle: "Dismantle", steal: "Steal", duel: "Duel", overindulgence: "Overindulgence",
        rations_depleted: "RationsDepleted",
      };
      if (continuation?.kind !== "negation" || typeof continuation.sourceId !== "string"
        || typeof continuation.effectTargetId !== "string" || !effect || typeof effect.kind !== "string") return false;
      if (effect.kind === "group") {
        const response = effect.pending as Record<string, unknown> | undefined;
        const group = response?.continuation as Record<string, unknown> | undefined;
        const outerHeld = continuation.heldCards as unknown[] | undefined;
        const groupHeld = group?.heldCards as unknown[] | undefined;
        return response?.kind === "response" && group?.kind === "group"
          && ["BarbarianInvasion", "RainingArrows"].includes(String(group.cardKind))
          && Array.isArray(outerHeld) && outerHeld.length === 1 && Array.isArray(groupHeld) && groupHeld.length === 1
          && JSON.stringify(outerHeld[0]) === JSON.stringify(groupHeld[0]);
      }
      if (effect.kind === "harvest_target") {
        const harvest = effect.pending as Record<string, unknown> | undefined;
        const held = continuation.heldCards as unknown[] | undefined;
        const harvestHeld = harvest?.heldCards as unknown[] | undefined;
        const progress = harvest?.participantProgress as Record<string, unknown> | undefined;
        const participants = Array.isArray(progress?.participants) ? progress.participants as Record<string, unknown>[] : [];
        return harvest?.kind === "harvest" && Array.isArray(held) && held.length === 1
          && continuation.rootCardKind === "BumperHarvest" && typeof continuation.rootCardId === "string"
          && (held[0] as Record<string, unknown> | undefined)?.id === continuation.rootCardId
          && Array.isArray(harvestHeld) && harvestHeld.length === 1
          && (harvestHeld[0] as Record<string, unknown> | undefined)?.id === continuation.rootCardId
          && progress?.version === 2 && typeof progress.interactionId === "string" && progress.interactionId.length > 0
          && typeof progress.rootFrameId === "string" && progress.rootFrameId.length > 0
          && progress.rootEventId === continuation.rootEventId
          && progress.rootResolutionId === continuation.rootResolutionId
          && progress.rootCardId === continuation.rootCardId
          && progress.currentParticipantId === harvest.actorId
          && participants.some((participant) => participant.playerId === harvest.actorId && participant.status === "CURRENT");
      }
      const expectedRootKind = rootKinds[effect.kind];
      const heldEffect = effect.kind === "dismantle" || effect.kind === "steal";
      const held = continuation.heldCards as unknown[] | undefined;
      return Boolean(expectedRootKind && continuation.rootCardKind === expectedRootKind
        && typeof continuation.rootCardId === "string" && typeof continuation.rootEventId === "string"
        && (heldEffect ? Array.isArray(held) && held.length === 1
          && (held[0] as Record<string, unknown> | undefined)?.id === continuation.rootCardId
          : !Array.isArray(held) || held.length === 0));
    }
    if (value.kind === "trigger" && value.event === "stratagem_used") {
      const continuation = value.continuation as Record<string, unknown> | undefined;
      const effect = continuation?.effect as Record<string, unknown> | undefined;
      return continuation?.kind === "stratagem_used_event" && typeof continuation.sourceId === "string"
        && typeof continuation.physicalCardId === "string" && typeof continuation.effectTargetId === "string"
        && Boolean(effect && ["draw_two", "oath", "harvest", "borrowed_sword", "dismantle", "steal", "duel",
          "group", "overindulgence", "lightning", "rations_depleted"].includes(String(effect.kind)));
    }
    if (value.kind === "shared_response_window") {
      const continuation = value.continuation as Record<string, unknown> | undefined;
      const response = continuation?.response as Record<string, unknown> | undefined;
      const requirement = response?.requirement as Record<string, unknown> | undefined;
      const attack = response?.continuation as Record<string, unknown> | undefined;
      const requesterId = value.requesterId;
      const targetId = value.targetId;
      const requester = typeof requesterId === "string"
        ? snapshot.players.find((player) => player.id === requesterId && player.alive === 1) : null;
      const target = typeof targetId === "string"
        ? snapshot.players.find((player) => player.id === targetId && player.alive === 1) : null;
      const priority = requester ? sharedResponsePriority(snapshot.players.map((player) => ({
        id: player.id, seat: player.seat, hero: player.hero, alive: player.alive === 1,
      })), requester.id, "INFLUENCING_ATTACK") : [];
      return value.version === 1 && typeof value.windowId === "string" && /^[0-9a-f-]{36}$/i.test(value.windowId)
        && Number.isSafeInteger(value.openedAt) && (value.openedAt as number) >= 0
        && Number.isSafeInteger(value.deadline) && value.deadline === (value.openedAt as number) + 8_000
        && value.round === 1 && value.settlement === undefined
        && typeof requesterId === "string" && Boolean(requester && requester.seat === room.turn_seat)
        && Boolean(target && target.id !== requesterId)
        && continuation?.mode === "INFLUENCING_ATTACK" && priority.length > 0
        && JSON.stringify(value.eligiblePlayerIds) === JSON.stringify(priority)
        && JSON.stringify(value.priorityPlayerIds) === JSON.stringify(priority)
        && response?.kind === "response" && response.actorId === requesterId && response.reason === "Influencing Attack"
        && requirement?.kind === "attack" && requirement.sourceId === requesterId && requirement.actorId === requesterId
        && attack?.kind === "influencing_attack" && attack.sourceId === requesterId && attack.targetId === targetId
        && attack.resumePhase === "play" && attack.origin === "triggered"
        && attack.sequenceStartCardId === `influencing-${requesterId}-${targetId}`;
    }
    const requirement = value.requirement as Record<string, unknown> | undefined;
    const continuation = value.continuation as Record<string, unknown> | undefined;
    return value.kind === "response" && typeof value.actorId === "string"
      && requirement?.kind === "dodge" && continuation?.kind === "attack"
      && typeof continuation.sourceId === "string" && typeof continuation.targetId === "string";
  } catch { return false; }
}

export function hasCanonicalW05Snapshot(snapshot: CanonicalSnapshot): boolean {
  return snapshot.submissions.length === 0 && hasCanonicalW05RoomSnapshot(snapshot);
}

/**
 * Validate the exact public response window and every stored private response.
 * Empty submissions are accepted only by the timer-binding caller before the
 * deadline; they never become a W08-ready window until the actual deadline.
 */
function hasCanonicalResponseWindowSnapshot(snapshot: CanonicalSnapshot, now = Date.now(),
  allowEmptyBeforeDeadline = false): boolean {
  const { room, players, submissions, work, scheduler, protocol } = snapshot;
  const control = protocol.kind === "protected" ? protocol.control : null;
  if (!control || room.status !== "playing" || room.write_protocol !== 1 || room.turn_seat === null
    || !Number.isSafeInteger(room.turn_seat) || room.turn_seat < 0
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || !["response", "dying"].includes(room.phase ?? "") || control.lifecycle !== "active"
    || control.protocol !== 1 || control.room_uuid !== room.id || control.scheduler_initialized !== 1
    || !Number.isSafeInteger(control.scheduling_revision) || control.scheduling_revision < 0
    || !Number.isSafeInteger(control.projection_revision) || control.projection_revision < 0
    || !Number.isSafeInteger(control.reserved_high) || !Number.isSafeInteger(control.sealed_through)
    || !Number.isSafeInteger(control.acked_through) || control.reserved_high !== control.sealed_through
    || control.acked_through > control.sealed_through || snapshot.scratchCount !== 0
    || !players.some((player) => player.seat === room.turn_seat && player.alive === 1)
    || !Number.isSafeInteger(now) || now < 0) return false;

  let pending: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(room.pending_json ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    pending = parsed as Record<string, unknown>;
  } catch { return false; }
  if (typeof pending.windowId !== "string" || !pending.windowId || pending.windowId.length > 128
    || !Number.isSafeInteger(pending.openedAt) || !Number.isSafeInteger(pending.deadline)
    || (pending.openedAt as number) > now
    || (pending.deadline as number) <= (pending.openedAt as number) || pending.settlement != null) return false;

  let participantIds: unknown[];
  let tableKind: CanonicalSubmissionRow["table_kind"];
  if (pending.kind === "negation_window") {
    if (room.phase !== "response" || !hasCanonicalW05RoomSnapshot(snapshot)
      || !Number.isSafeInteger(pending.startSeat)) return false;
    const continuation = pending.continuation as Record<string, unknown> | undefined;
    if (!continuation || continuation.kind !== "negation" || typeof continuation.sourceId !== "string"
      || typeof continuation.effectTargetId !== "string") return false;
    const seated = players.filter((player) => player.seat >= 0 && player.alive === 1)
      .sort((left, right) => left.seat - right.seat);
    if (!seated.length) return false;
    const exactStart = seated.findIndex((player) => player.seat === pending.startSeat);
    const following = seated.findIndex((player) => player.seat > (pending.startSeat as number));
    const start = exactStart >= 0 ? exactStart : following >= 0 ? following : 0;
    const expectedOrder = [...seated.slice(start), ...seated.slice(0, start)].map((player) => player.id);
    participantIds = pending.seatOrderPlayerIds as unknown[];
    if (!Array.isArray(participantIds) || JSON.stringify(participantIds) !== JSON.stringify(expectedOrder)) return false;
    tableKind = "negation";
  } else if (pending.kind === "shared_response_window") {
    if (!["response", "dying"].includes(room.phase ?? "") || pending.version !== 1
      || !Number.isSafeInteger(pending.round) || (pending.round as number) < 1
      || typeof pending.requesterId !== "string" || typeof pending.targetId !== "string") return false;
    const continuation = pending.continuation as Record<string, unknown> | undefined;
    const mode = continuation?.mode;
    if (!continuation || !["ENTOURAGE_DODGE", "INFLUENCING_ATTACK", "DYING_PEACH"].includes(String(mode))) return false;
    if (mode === "DYING_PEACH") {
      const dying = continuation.dying as Record<string, unknown> | undefined;
      if (room.phase !== "dying" || dying?.kind !== "dying" || dying.targetId !== pending.targetId) return false;
    } else {
      const response = continuation.response as Record<string, unknown> | undefined;
      const requirement = response?.requirement as Record<string, unknown> | undefined;
      if (room.phase !== "response" || response?.kind !== "response"
        || requirement?.kind !== (mode === "ENTOURAGE_DODGE" ? "dodge" : "attack")) return false;
    }
    const eligible = pending.eligiblePlayerIds as unknown[];
    const priority = pending.priorityPlayerIds as unknown[];
    if (!Array.isArray(eligible) || !eligible.length || !Array.isArray(priority)
      || JSON.stringify(eligible) !== JSON.stringify(priority)
      || mode !== "DYING_PEACH" && eligible.includes(pending.requesterId)
      || !players.some((player) => player.id === pending.requesterId && player.seat >= 0 && player.alive === 1)
      || !players.some((player) => player.id === pending.targetId && player.seat >= 0 && player.alive === 1)) return false;
    participantIds = eligible;
    tableKind = "shared";
  } else return false;

  if (!Array.isArray(participantIds) || participantIds.length === 0
    || participantIds.length > players.length || participantIds.some((id) => typeof id !== "string" || !id)
    || new Set(participantIds).size !== participantIds.length
    || participantIds.some((id) => !players.some((player) => player.id === id && player.seat >= 0 && player.alive === 1))) return false;

  const terminalWorkStatuses = new Set(["consumed", "waiting_for_human", "unsupported", "stale", "failed"]);
  const unresolvedWork = work.filter((row) => !terminalWorkStatuses.has(row.status));
  if (unresolvedWork.length > 1) return false;
  if (unresolvedWork.length === 0) {
    if (scheduler && (scheduler.room_id !== room.id || scheduler.lease_token !== null || scheduler.lease_until !== 0)) return false;
  } else {
    const active = unresolvedWork[0];
    if (active.room_id !== room.id || active.status !== "claimed" || active.budget_reserved !== 1
      || !active.lease_token || !Number.isSafeInteger(active.lease_until) || active.lease_until! <= now
      || !scheduler || scheduler.room_id !== room.id || !scheduler.lease_token
      || !Number.isSafeInteger(scheduler.lease_until) || scheduler.lease_until <= now
      || !players.some((player) => player.id === active.bot_id && player.controller_type === "bot" && player.is_test_player === 0)) return false;
  }

  const submitted = new Set<string>();
  if (!Array.isArray(submissions) || submissions.length > participantIds.length
    || submissions.length === 0 && !allowEmptyBeforeDeadline && (pending.deadline as number) > now) return false;
  for (const row of submissions) {
    if (row.table_kind !== tableKind || row.room_id !== room.id || row.window_id !== pending.windowId
      || !participantIds.includes(row.player_id) || submitted.has(row.player_id)
      || !Number.isSafeInteger(row.created_at) || row.created_at < (pending.openedAt as number)
      || row.created_at >= (pending.deadline as number) || row.created_at > now) return false;
    let choice: unknown;
    try { choice = JSON.parse(row.submission_json); } catch { return false; }
    if (!choice || typeof choice !== "object" || Array.isArray(choice)) return false;
    const value = choice as Record<string, unknown>;
    if (value.kind === "pass") {
      if (Object.keys(value).length !== 1 || !Object.hasOwn(value, "kind")) return false;
    } else if (value.kind === "intent") {
      if (Object.keys(value).length !== 3 || typeof value.providerId !== "string" || !value.providerId.trim()
        || !Array.isArray(value.cardIds) || value.cardIds.some((id) => typeof id !== "string" || !id)
        || new Set(value.cardIds).size !== value.cardIds.length) return false;
    } else return false;
    submitted.add(row.player_id);
  }

  // Once every legal participant has recorded a choice, or the exact current
  // deadline has elapsed, this is a server-owned W08 claim obligation rather
  // than a player choice. The active Queue transport owns that next stage.
  const windowReady = submitted.size === participantIds.length || (pending.deadline as number) <= now;
  if (windowReady) return unresolvedWork.length === 0;

  const nextActorId = participantIds.find((id) => !submitted.has(id));
  const nextActor = players.find((player) => player.id === nextActorId && player.alive === 1);
  if (!nextActor) return false;
  if (nextActor.controller_type === "human") return nextActor.is_test_player === 0;
  if (nextActor.controller_type === "test") return room.test_room === 1 && nextActor.is_test_player === 1;
  if (nextActor.controller_type !== "bot" || nextActor.is_test_player !== 0) return false;
  return unresolvedWork.length === 1 && unresolvedWork[0].bot_id === nextActor.id && scheduler !== null;
}

function canonicalW07SubmissionOperation(snapshot: CanonicalSnapshot): CanonicalPermit["operationKind"] | null {
  try {
    const pending: unknown = JSON.parse(snapshot.room.pending_json ?? "");
    if (!pending || typeof pending !== "object" || Array.isArray(pending)) return null;
    const kind = (pending as Record<string, unknown>).kind;
    if (kind === "shared_response_window") return "f1.test.w07.shared_submission";
    if (kind === "negation_window") return "f1.test.w07.negation_submission";
    return null;
  } catch { return null; }
}

function canonicalW07WindowDeadline(snapshot: CanonicalSnapshot): { windowId: string; deadlineAt: number } | null {
  try {
    const pending: unknown = JSON.parse(snapshot.room.pending_json ?? "");
    if (!pending || typeof pending !== "object" || Array.isArray(pending)) return null;
    const value = pending as Record<string, unknown>;
    if (!["shared_response_window", "negation_window"].includes(String(value.kind))
      || typeof value.windowId !== "string" || !value.windowId || value.windowId.length > 128
      || !Number.isSafeInteger(value.deadline) || (value.deadline as number) < 0) return null;
    return { windowId: value.windowId, deadlineAt: value.deadline as number };
  } catch { return null; }
}

function canonicalSupportedWindowDeadline(snapshot: CanonicalSnapshot, now = Date.now()):
  { windowId: string; deadlineAt: number } | null {
  if (!hasCanonicalResponseWindowSnapshot(snapshot, now, true)) return null;
  let pending: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(snapshot.room.pending_json ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    pending = parsed as Record<string, unknown>;
  } catch { return null; }
  const continuation = pending.continuation as Record<string, unknown> | undefined;
  const supported = pending.kind === "shared_response_window" && continuation?.mode === "INFLUENCING_ATTACK"
    || pending.kind === "negation_window" && continuation?.kind === "negation"
      && (continuation.effect as Record<string, unknown> | undefined)?.kind === "draw_two";
  return supported ? canonicalW07WindowDeadline(snapshot) : null;
}

function canonicalPermitResponseWindowDeadline(descriptor: CanonicalPermitDescriptor):
  { windowId: string; deadlineAt: number } | null {
  if (descriptor.kind === "w07_response_window" && typeof descriptor.windowId === "string"
    && typeof descriptor.deadlineAt === "number") {
    return { windowId: descriptor.windowId, deadlineAt: descriptor.deadlineAt };
  }
  if ((descriptor.kind === "w05_play" || descriptor.kind === "w09_window_settle") && descriptor.windowDeadline) {
    return descriptor.windowDeadline;
  }
  return null;
}

function canonicalReadyWindowWake(snapshot: CanonicalSnapshot, now: number, claimId: string): CanonicalContinuationWake | null {
  if (snapshot.protocol.kind !== "protected" || !hasCanonicalResponseWindowSnapshot(snapshot, now)
    || !validMutationId(claimId)) return null;
  let pending: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(snapshot.room.pending_json ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    pending = parsed as Record<string, unknown>;
  } catch { return null; }
  const shared = pending.kind === "shared_response_window";
  const negation = pending.kind === "negation_window";
  if ((!shared && !negation) || typeof pending.windowId !== "string"
    || typeof pending.deadline !== "number" || pending.settlement != null) return null;
  const continuation = pending.continuation as Record<string, unknown> | undefined;
  if (shared && continuation?.mode !== "INFLUENCING_ATTACK"
    || negation && (continuation?.kind !== "negation"
      || !continuation.effect || typeof continuation.effect !== "object"
      || (continuation.effect as Record<string, unknown>).kind !== "draw_two")) return null;
  const participantIds = (shared ? pending.eligiblePlayerIds : pending.seatOrderPlayerIds) as unknown;
  if (!Array.isArray(participantIds) || participantIds.length === 0
    || participantIds.some((id) => typeof id !== "string")) return null;
  const submitted = new Set(snapshot.submissions.filter((row) => row.room_id === snapshot.room.id
    && row.window_id === pending.windowId && row.table_kind === (shared ? "shared" : "negation"))
    .map((row) => row.player_id));
  const ready = (pending.deadline as number) <= now || participantIds.every((id) => submitted.has(id as string));
  if (!ready) return null;
  const operationNow = now;
  return { kind: shared ? "shared_window_claim" : "negation_window_claim", windowId: pending.windowId,
    claimId, dueAt: now, coveredS: snapshot.protocol.control.scheduling_revision, operationNow };
}

function canonicalContinuationAckTransition(record: StoredCanonicalPermitState, sequence: number,
  coveredS: number, now: number): Partial<StoredCanonicalPermitState> | null {
  const entry = record.entries.find((candidate) => candidate.permit.sequence === sequence);
  const run = record.run;
  if (record.transportState !== "running" || !run || !entry) return null;
  if ((run.descriptor.kind === "shared_window_claim" || run.descriptor.kind === "negation_window_claim")
    && entry.permit.operationKind === "f1.w08.window_claim") {
    return { run: { ...run,
      descriptor: { ...run.descriptor,
        kind: run.descriptor.kind === "shared_window_claim" ? "shared_window_settle" : "negation_window_settle",
        dueAt: now, coveredS, operationNow: run.operationNow } } };
  }
  if ((run.descriptor.kind === "shared_window_settle" || run.descriptor.kind === "negation_window_settle")
    && entry.permit.operationKind === "f1.w09.window_settle") {
    return { transportState: "idle", retiredGeneration: record.transportGeneration,
      ticketId: null, issuedCoveredS: null, ticketKind: null, nextWake: null, run: null,
      sendAttempts: [], retryDue: null, issuedAt: null, finalGraceUntil: null };
  }
  return null;
}

function canonicalCardsFromJson(value: string | null): Card[] | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.some((card) => !card || typeof card !== "object" || Array.isArray(card)
      || typeof (card as Record<string, unknown>).id !== "string"
      || typeof (card as Record<string, unknown>).kind !== "string")) return null;
    return parsed as Card[];
  } catch { return null; }
}

function canonicalEquipmentCardsFromJson(value: string | null): Card[] | null {
  if (value === null) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const entries = Object.entries(parsed as Record<string, unknown>);
    if (entries.some(([slot, card]) => !["weapon", "armor", "offensiveHorse", "defensiveHorse"].includes(slot)
      || card !== null && (!card || typeof card !== "object" || Array.isArray(card)
        || typeof (card as Record<string, unknown>).id !== "string"
        || typeof (card as Record<string, unknown>).kind !== "string"))) return null;
    return entries.flatMap(([, card]) => card === null ? [] : [card as Card]);
  } catch { return null; }
}

/** Proves one exact committed Influencing winner left an actionable Dodge wait for its original target. */
function canonicalInfluencingWinnerWait(snapshot: CanonicalSnapshot, windowId: string, claimId: string, now: number): boolean {
  if (snapshot.protocol.kind !== "protected" || snapshot.room.status !== "playing" || snapshot.room.phase !== "response"
    || snapshot.room.write_protocol !== 1 || snapshot.room.pending_json === null || snapshot.scratchCount !== 0
    || snapshot.submissions.length !== 0 || snapshot.work.length !== 0
    || snapshot.scheduler !== null && snapshot.scheduler.lease_token !== null && snapshot.scheduler.lease_until > now) return false;
  try {
    const parsedPending: unknown = JSON.parse(snapshot.room.pending_json);
    if (!parsedPending || typeof parsedPending !== "object" || Array.isArray(parsedPending)) return false;
    const pending = parsedPending as Record<string, unknown>;
    const continuation = pending.continuation as Record<string, unknown> | undefined;
    const requirement = pending.requirement as Record<string, unknown> | undefined;
    const attackRequirement = requirement?.attack as Record<string, unknown> | undefined;
    if (pending.kind !== "response" || typeof pending.actorId !== "string"
      || continuation?.kind !== "attack" || continuation.origin !== "triggered"
      || continuation.rootEventId !== claimId || continuation.sequenceStartCardId !== continuation.physicalCardId
      || typeof continuation.sourceId !== "string" || typeof continuation.targetId !== "string"
      || pending.actorId !== continuation.targetId || requirement?.kind !== "dodge"
      || requirement.sourceId !== continuation.sourceId || requirement.targetId !== continuation.targetId
      || !Number.isSafeInteger(requirement.count) || requirement.count !== continuation.requiredDodgeCount
      || typeof continuation.physicalCardId !== "string" || !Array.isArray(continuation.damageCards)
      || continuation.damageCards.length !== 1 || !continuation.damageCards[0]
      || typeof continuation.damageCards[0] !== "object" || Array.isArray(continuation.damageCards[0])
      || (continuation.damageCards[0] as Record<string, unknown>).id !== continuation.physicalCardId
      || attackRequirement?.cardId !== continuation.physicalCardId
      || attackRequirement.suit !== continuation.physicalSuit
      || Boolean(attackRequirement.ignoresArmor) !== Boolean(continuation.ignoresArmor)
      || typeof pending.readyAfterEventId !== "string") return false;

    const target = snapshot.players.find((player) => player.id === pending.actorId && player.seat >= 0 && player.alive === 1);
    const source = snapshot.players.find((player) => player.id === continuation.sourceId && player.seat >= 0);
    if (!target || !source || !(target.controller_type === "human" && target.is_test_player === 0
      || target.controller_type === "test" && target.is_test_player === 1)) return false;

    const log: unknown = JSON.parse(snapshot.room.log_json ?? "[]");
    if (!Array.isArray(log) || log.some((entry) => typeof entry !== "string")) return false;
    const winnerEntries = (log as string[]).flatMap((entry, index) => {
      if (!entry.startsWith("@card:") && !entry.startsWith("@cards:")) return [];
      try {
        const value: unknown = JSON.parse(entry.slice(entry.indexOf(":") + 1));
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const event = value as Record<string, unknown>;
        const contribution = event.sharedResponseContribution as Record<string, unknown> | undefined;
        return event.id === claimId && contribution ? [{ index, event, contribution }] : [];
      } catch { return []; }
    });
    if (winnerEntries.length !== 1) return false;
    const { index, event, contribution } = winnerEntries[0]!;
    const card = event.card as Record<string, unknown> | undefined;
    const fact = event.publicFact as Record<string, unknown> | undefined;
    const effect = fact?.effect as Record<string, unknown> | undefined;
    const cardIds = contribution.cardIds as unknown;
    if (event.action !== "play" || event.presentation !== true || typeof event.actorId !== "string"
      || card?.id !== continuation.physicalCardId || card.kind !== "Attack"
      || contribution.semantics !== "PROVEN" || contribution.eventId !== claimId
      || contribution.windowId !== windowId || contribution.mode !== "INFLUENCING_ATTACK"
      || contribution.actorId !== event.actorId || contribution.requesterId !== continuation.sourceId
      || contribution.targetId !== continuation.targetId || contribution.effectiveKind !== "Attack"
      || !Array.isArray(cardIds) || cardIds.length !== 1 || cardIds[0] !== continuation.physicalCardId
      || fact?.semantics !== "PROVEN" || fact.visibility !== "PUBLIC" || fact.category !== "CARD_PLAYED"
      || fact.rootEventId !== claimId || fact.actorId !== event.actorId || effect?.kind !== "card_play"
      || !Array.isArray(fact.affectedPlayerIds) || fact.affectedPlayerIds.length !== 1
      || fact.affectedPlayerIds[0] !== continuation.targetId) return false;

    const barrierEntry = (log as string[])[index + 1];
    if (!barrierEntry?.startsWith("@event:")) return false;
    const barrierValue: unknown = JSON.parse(barrierEntry.slice("@event:".length));
    if (!barrierValue || typeof barrierValue !== "object" || Array.isArray(barrierValue)) return false;
    const barrier = barrierValue as Record<string, unknown>;
    if (barrier.id !== pending.readyAfterEventId || barrier.resolutionId !== claimId
      || barrier.message !== `${target.name} must respond to ${source.name}'s Influencing Attack.`) return false;

    const causal = pending.causal as Record<string, unknown> | undefined;
    const continuationCausal = continuation.causal as Record<string, unknown> | undefined;
    const envelopeValue: unknown = JSON.parse(snapshot.room.causal_envelope_json ?? "null");
    if (!causal || !continuationCausal || causal.interactionId !== continuationCausal.interactionId
      || causal.frameId !== continuationCausal.frameId || !envelopeValue || typeof envelopeValue !== "object"
      || Array.isArray(envelopeValue)) return false;
    const envelope = envelopeValue as Record<string, unknown>;
    const frames = envelope.frames as unknown;
    const checkpoint = envelope.checkpoint as Record<string, unknown> | undefined;
    if (envelope.interactionId !== causal.interactionId || !Array.isArray(frames) || frames.length !== 1
      || envelope.activeFrameId !== causal.frameId || checkpoint?.frameId !== causal.frameId
      || checkpoint.stage !== "ATTACK_RESPONSE") return false;
    const frame = frames[0] as Record<string, unknown>;
    const origin = frame.origin as Record<string, unknown> | undefined;
    const current = frame.current as Record<string, unknown> | undefined;
    if (frame.frameId !== causal.frameId || frame.stage !== "ATTACK_RESPONSE"
      || origin?.originSourceId !== continuation.sourceId || origin.originEffect !== "triggered"
      || JSON.stringify(origin.originalTargetIds) !== JSON.stringify([continuation.targetId])
      || current?.currentSourceId !== continuation.sourceId || current.currentEffect !== "triggered"
      || JSON.stringify(current.currentTargetIds) !== JSON.stringify([continuation.targetId])
      || current.resolvingPlayerId !== target.id) return false;

    const deck = canonicalCardsFromJson(snapshot.room.deck_json);
    const discard = canonicalCardsFromJson(snapshot.room.discard_json);
    if (!deck || !discard) return false;
    const physical = [...deck, ...discard];
    for (const player of snapshot.players) {
      const hand = canonicalCardsFromJson(player.hand_json);
      const judgement = canonicalCardsFromJson(player.judgement_json);
      const equipment = canonicalEquipmentCardsFromJson(player.equipment_json);
      if (!hand || !judgement || !equipment) return false;
      physical.push(...hand, ...judgement, ...equipment);
    }
    if (discard.filter((candidate) => candidate.id === continuation.physicalCardId).length !== 1
      || physical.filter((candidate) => candidate.id === continuation.physicalCardId).length !== 1) return false;

    const targetHand = canonicalCardsFromJson(target.hand_json);
    const targetEquipment = canonicalEquipmentCardsFromJson(target.equipment_json);
    if (!targetHand || !targetEquipment) return false;
    const ordered = playersInTurnOrder([...snapshot.players], snapshot.room.turn_seat ?? target.seat);
    const delegates: NonNullable<ResponseContext["delegates"]> = [];
    for (const player of ordered.slice(1)) {
      const hand = canonicalCardsFromJson(player.hand_json);
      const equipment = canonicalEquipmentCardsFromJson(player.equipment_json);
      if (!hand || !equipment) return false;
      delegates.push({ id: player.id, hero: player.hero, hand, equipment });
    }
    const context: ResponseContext = { hand: targetHand, equipment: targetEquipment, hero: target.hero, role: target.role,
      playerId: target.id, turnPlayerId: ordered[0]?.id, delegates };
    const responseDecision = responseDecisionFor(pending as unknown as Pending, context);
    const executableDodge = responseDecision?.requirement === "dodge" && responseDecision.options.some((option) => {
      if (option.satisfies !== "dodge") return false;
      if (option.selection === null) {
        const execution = resolveResponseDecision(pending as unknown as Pending, context, option.providerId, {});
        return execution?.status === "satisfied" && execution.satisfies === "dodge";
      }
      const { min, max, eligibleCardIds } = option.selection;
      if (option.selection.type !== "cards" || min < 1 || max < min || eligibleCardIds.length < min) return false;
      const execution = resolveResponseDecision(pending as unknown as Pending, context, option.providerId,
        { cardIds: eligibleCardIds.slice(0, min) });
      return execution?.status === "satisfied" && execution.satisfies === "dodge"
        && (execution.consumeCardIds?.length ?? 0) === min;
    });
    return executableDodge;
  } catch { return false; }
}

/**
 * One SQLite Durable Object per immutable room UUID. It is the only scheduler:
 * Queue carries a single fenced execution ticket and never decides a successor.
 */
export class BotProgressAlarm {
  private mutationTail: Promise<void> = Promise.resolve();
  private failNextMutationFinishAckAfterCommit = false;
  private readonly activeCanonicalContinuationRuns = new Set<string>();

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
    const canonicalRaw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
    const canonical = canonicalRaw === undefined ? null : canonicalPermitRecord(canonicalRaw, state);
    const existingAlarm = canonicalRaw === undefined ? null
      : canonical ? canonicalPermitNextAlarmAt(canonical, this.now()) : this.now() + CANONICAL_PERMIT_RECOVERY_MS[0];
    const candidates = [nextAlarmAt(state), existingAlarm].filter((value): value is number => value !== null);
    const alarmAt = candidates.length ? Math.min(...candidates) : null;
    // SQLite-backed DO storage coalesces writes issued without an intervening
    // await. State and its one alarm therefore become durable together.
    const writes: Promise<unknown>[] = [this.state.storage.put(STORAGE_KEY, state)];
    writes.push(alarmAt === null ? this.state.storage.deleteAlarm() : this.state.storage.setAlarm(Math.max(this.now(), alarmAt)));
    await Promise.all(writes);
  }

  private async persistCanonicalPermit(record: StoredCanonicalPermitState, state: StoredBotProgress) {
    if (state.state !== "issued") clearIssuedDelivery(state);
    const candidates = [nextAlarmAt(state), canonicalPermitNextAlarmAt(record, this.now())]
      .filter((value): value is number => value !== null);
    const alarmAt = candidates.length ? Math.min(...candidates) : null;
    // Issue both SQLite writes and the one alarm operation before awaiting so
    // the durable record is never exposed without its recovery wake.
    const writes: Promise<unknown>[] = [
      this.state.storage.put(STORAGE_KEY, state),
      this.state.storage.put(CANONICAL_PERMIT_STORAGE_KEY, record),
    ];
    writes.push(alarmAt === null ? this.state.storage.deleteAlarm() : this.state.storage.setAlarm(Math.max(this.now(), alarmAt)));
    await Promise.all(writes);
  }

  private async canonicalPermitSnapshot(identity: BotRoomIdentity) {
    return await readCanonicalSnapshot(this.env.DB as D1Database, identity.roomId, identity.roomCode);
  }

  private async canonicalPermitSummary(identity: BotRoomIdentity, blocked = false) {
    return await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const record = canonicalPermitRecord(raw, identity);
      if (!record) return null;
      const state = blocked ? { ...record, blocked: true, initState: "blocked" as const } : record;
      return canonicalPermitRuntimeSummary(state, await this.state.storage.getAlarm());
    });
  }

  private async failCanonicalPermitAttempt(identity: BotRoomIdentity, generation: number) {
    return await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const current = canonicalPermitRecord(raw, identity);
      if (!current || current.generation !== generation || current.initState !== "awaiting_latch") return null;
      const failures = Math.min(current.failures + 1, CANONICAL_PERMIT_RECOVERY_MS.length + 1);
      const retryAt = failures <= CANONICAL_PERMIT_RECOVERY_MS.length
        ? this.now() + CANONICAL_PERMIT_RECOVERY_MS[failures - 1] : null;
      const next: StoredCanonicalPermitState = {
        ...current,
        generation: current.generation + 1,
        failures,
        recoveryDue: retryAt,
        blocked: retryAt === null,
        initState: retryAt === null ? "blocked" : "awaiting_latch",
      };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
    });
  }

  private async initializeCanonicalPermit(identity: BotRoomIdentity): Promise<{
    summary: CanonicalPermitRuntimeSummary | null;
    status: number;
  }> {
    const snapshot = await this.canonicalPermitSnapshot(identity);
    if (snapshot.kind !== "snapshot" || snapshot.snapshot.protocol.kind !== "protected") {
      return { summary: null, status: snapshot.kind === "missing" ? 404 : 503 };
    }
    const control = snapshot.snapshot.protocol.control;
    const initialLobby = snapshot.snapshot.room.status === "lobby" && snapshot.snapshot.room.pending_json === null
      && snapshot.snapshot.room.turn_seat === null && snapshot.snapshot.players.length === 1
      && snapshot.snapshot.players[0]?.id === snapshot.snapshot.room.host_player_id
      && snapshot.snapshot.players[0]?.seat === 0 && snapshot.snapshot.work.length === 0
      && snapshot.snapshot.scheduler === null && snapshot.snapshot.scratchCount === 0;
    const initialControl = control.lifecycle === "active" && control.scheduling_revision === 1
      && control.projection_revision === 1 && control.reserved_high === 0 && control.sealed_through === 0
      && control.acked_through === 0;

    const prepared = await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const current = raw === undefined ? null : canonicalPermitRecord(raw, identity);
      if (raw !== undefined && !current) return { kind: "blocked" as const };
      if (current) {
        if (current.blocked || current.initState === "blocked") return { kind: "blocked" as const };
        if (current.initState === "ready") {
          const ackCoherent = current.confirmedAckThrough === control.acked_through
            || Boolean(current.ackPending && current.ackPending.through === control.acked_through
              && current.coveredThrough >= current.ackPending.through);
          if (control.scheduler_initialized !== 1 || current.allocatedHigh !== control.reserved_high
            || current.coveredThrough > control.sealed_through || !ackCoherent
            || current.entries.length !== current.allocatedHigh - current.confirmedAckThrough) return { kind: "blocked" as const };
          return { kind: "ready" as const, summary: canonicalPermitRuntimeSummary(current, await this.state.storage.getAlarm()) };
        }
        if (!initialControl || !initialLobby || control.scheduler_initialized !== 1) return { kind: "blocked" as const };
        return { kind: "retry" as const, generation: current.generation };
      }

      // Never reconstruct a lost private owner after D1 has crossed its latch.
      if (!initialControl || !initialLobby || control.scheduler_initialized !== 0) return { kind: "blocked" as const };
      const now = this.now();
      const record: StoredCanonicalPermitState = {
        version: 1, roomUuid: identity.roomId, roomCode: identity.roomCode,
        initState: "awaiting_latch", generation: 1, allocatedHigh: 0, coveredThrough: 0,
        confirmedAckThrough: 0, coveredS: control.scheduling_revision, entries: [],
        descriptor: { kind: "no_obligation_lobby", schedulingRevision: control.scheduling_revision,
          projectionRevision: control.projection_revision },
        transportGeneration: 0, retiredGeneration: 0, transportState: "idle", ticketId: null,
        issuedCoveredS: null, ticketKind: null, nextWake: null, run: null, sendAttempts: [],
        retryDue: null, issuedAt: null, finalGraceUntil: null,
        ackPending: null, recoveryDue: now + CANONICAL_PERMIT_RECOVERY_MS[0], failures: 0, blocked: false,
      };
      await this.persistCanonicalPermit(record, await this.load(identity));
      return { kind: "retry" as const, generation: record.generation };
    });

    if (prepared.kind === "blocked") return { summary: null, status: 503 };
    if (prepared.kind === "ready") return { summary: prepared.summary, status: 200 };

    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    let latchResult = await store.initializeSchedulerLatch(identity.roomId, identity.roomCode);
    const afterLatchFence = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return current?.generation === prepared.generation && current.initState === "awaiting_latch";
    });
    if (!afterLatchFence) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    // A concurrent initializer may have committed the exact latch already.
    if (latchResult.kind !== "ok") {
      const afterRace = await this.canonicalPermitSnapshot(identity);
      const afterRaceFence = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return current?.generation === prepared.generation;
      });
      if (!afterRaceFence) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      if (afterRace.kind === "snapshot" && afterRace.snapshot.protocol.kind === "protected"
        && afterRace.snapshot.protocol.control.scheduler_initialized === 1
        && afterRace.snapshot.protocol.control.reserved_high === 0
        && afterRace.snapshot.protocol.control.sealed_through === 0
        && afterRace.snapshot.protocol.control.acked_through === 0) {
        latchResult = { kind: "ok", control: afterRace.snapshot.protocol.control };
      }
    }
    const confirmed = latchResult.kind === "ok" ? await this.canonicalPermitSnapshot(identity) : null;
    const confirmedFence = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return current?.generation === prepared.generation;
    });
    if (!confirmedFence) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    const confirmedControl = confirmed?.kind === "snapshot" && confirmed.snapshot.protocol.kind === "protected"
      ? confirmed.snapshot.protocol.control : null;
    if (!confirmedControl || confirmedControl.scheduler_initialized !== 1 || confirmedControl.reserved_high !== 0
      || confirmedControl.sealed_through !== 0 || confirmedControl.acked_through !== 0
      || confirmedControl.scheduling_revision !== 1 || confirmedControl.projection_revision !== 1) {
      const summary = await this.failCanonicalPermitAttempt(identity, prepared.generation);
      return { summary, status: 503 };
    }

    const ready = await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const current = canonicalPermitRecord(raw, identity);
      if (!current || current.generation !== prepared.generation) {
        return current ? canonicalPermitRuntimeSummary(current, await this.state.storage.getAlarm()) : null;
      }
      if (current.initState !== "awaiting_latch") return canonicalPermitRuntimeSummary(current, await this.state.storage.getAlarm());
      const next: StoredCanonicalPermitState = {
        ...current, initState: "ready", generation: current.generation + 1,
        coveredS: confirmedControl.scheduling_revision,
        descriptor: { kind: "no_obligation_lobby", schedulingRevision: confirmedControl.scheduling_revision,
          projectionRevision: confirmedControl.projection_revision },
        recoveryDue: null, failures: 0, blocked: false,
      };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
    });
    return { summary: ready, status: ready?.state === "ready" ? 200 : 503 };
  }

  private async allocateCanonicalPermit(identity: BotRoomIdentity, operation: CanonicalOperationInput): Promise<{
    result: { kind: "registered"; permit: CanonicalPermit; summary: CanonicalPermitRuntimeSummary } | null;
    status: number;
  }> {
    const snapshotResult = await this.canonicalPermitSnapshot(identity);
    if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") {
      return { result: null, status: snapshotResult.kind === "missing" ? 404 : 503 };
    }
    const snapshot = snapshotResult.snapshot;
    const control = snapshot.protocol.control;
    const prepared = await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const record = canonicalPermitRecord(raw, identity);
      if (!record || record.blocked || record.initState !== "ready" || control.scheduler_initialized !== 1
        || control.lifecycle !== "active" || control.reserved_high !== record.allocatedHigh
        || control.acked_through !== record.confirmedAckThrough || control.sealed_through < record.coveredThrough
        || snapshot.scratchCount !== 0 || record.entries.length !== record.allocatedHigh - record.confirmedAckThrough
        || record.allocatedHigh >= Number.MAX_SAFE_INTEGER
        || record.allocatedHigh - record.confirmedAckThrough >= 32) return null;
      return { generation: record.generation, sequence: record.allocatedHigh + 1 };
    });
    if (!prepared) return { result: null, status: 409 };

    const mutationId = `${prepared.sequence}:${crypto.randomUUID().replaceAll("-", "").toLowerCase()}`;
    const permit: CanonicalPermit = {
      roomUuid: identity.roomId,
      sequence: prepared.sequence,
      mutationId,
      intentDigest: "0".repeat(64),
      operationKind: canonicalPermitOperationKind(operation),
    };
    try {
      permit.intentDigest = await canonicalIntentDigest(snapshot, permit, operation);
    } catch {
      return { result: null, status: 409 };
    }
    const compiled = await compileCanonicalPlan(snapshot, permit, operation);
    if (compiled.kind !== "plan") return { result: null, status: 409 };
    const expiresAt = this.now() + CANONICAL_PERMIT_GRANT_MS;
    const allocatedGeneration = await this.serialized(async () => {
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const current = canonicalPermitRecord(raw, identity);
      if (!current || current.generation !== prepared.generation || current.initState !== "ready"
        || current.allocatedHigh !== prepared.sequence - 1 || current.blocked
        || current.entries.length >= 32) return null;
      const next: StoredCanonicalPermitState = {
        ...current,
        generation: current.generation + 1,
        allocatedHigh: permit.sequence,
        entries: [...current.entries, { permit, expiresAt, disposition: "allocated" }],
        recoveryDue: null,
        failures: 0,
      };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return next.generation;
    });
    if (allocatedGeneration === null) return { result: null, status: 409 };

    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const registered = await store.register(permit);
    const afterRegisterFence = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(current && !current.blocked && current.generation === allocatedGeneration
        && current.entries.some((entry) => entry.permit.sequence === permit.sequence
          && entry.permit.mutationId === permit.mutationId && entry.disposition === "allocated"));
    });
    if (!afterRegisterFence) return { result: null, status: 409 };

    // The register response can be lost after D1 commits. Read the exact tuple
    // from the primary before transitioning the durable owner to grantable.
    const lookup = await store.lookup(identity.roomId, permit.sequence);
    const exactRegistered = lookup.kind === "permit" && lookup.permit.state === "registered"
      && lookup.permit.roomUuid === permit.roomUuid && lookup.permit.sequence === permit.sequence
      && lookup.permit.mutationId === permit.mutationId && lookup.permit.intentDigest === permit.intentDigest
      && lookup.permit.operationKind === permit.operationKind;
    const fencedAfterLookup = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(current && !current.blocked && current.generation === allocatedGeneration);
    });
    if (!fencedAfterLookup) return { result: null, status: 409 };
    const readback = exactRegistered ? await this.canonicalPermitSnapshot(identity) : null;
    const fencedAfterSnapshot = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(current && !current.blocked && current.generation === allocatedGeneration);
    });
    if (!fencedAfterSnapshot) return { result: null, status: 409 };
    const exactControl = readback?.kind === "snapshot" && readback.snapshot.protocol.kind === "protected"
      && readback.snapshot.protocol.control.scheduler_initialized === 1
      && readback.snapshot.protocol.control.reserved_high === permit.sequence
      && readback.snapshot.scratchCount === 0;
    if (registered.kind === "blocked" && !exactRegistered || !exactRegistered || !exactControl) {
      return { result: null, status: 503 };
    }
    const fencedAfterReadback = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(current && !current.blocked && current.generation === allocatedGeneration
        && current.entries.some((entry) => entry.permit.sequence === permit.sequence
          && entry.permit.mutationId === permit.mutationId && entry.disposition === "allocated"));
    });
    if (!fencedAfterReadback) return { result: null, status: 409 };

    const granted = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.generation !== allocatedGeneration || current.blocked) return null;
      const index = current.entries.findIndex((entry) => entry.permit.sequence === permit.sequence
        && entry.permit.mutationId === permit.mutationId && entry.disposition === "allocated");
      if (index < 0) return null;
      const entries = [...current.entries];
      entries[index] = { ...entries[index]!, disposition: "registered" };
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        entries, failures: 0, recoveryDue: null };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return { kind: "registered" as const, permit, summary: canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm()) };
    });
    return granted ? { result: granted, status: 200 } : { result: null, status: 409 };
  }

  private async reconcileCanonicalPermit(identity: BotRoomIdentity): Promise<{
    summary: CanonicalPermitRuntimeSummary | null;
    status: number;
  }> {
    const snapshotResult = await this.canonicalPermitSnapshot(identity);
    if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") {
      return { summary: null, status: snapshotResult.kind === "missing" ? 404 : 503 };
    }
    const snapshotControl = snapshotResult.snapshot.protocol.control;
    const captured = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!record || record.blocked || record.initState !== "ready" || snapshotControl.scheduler_initialized !== 1
        || snapshotControl.lifecycle !== "active" || snapshotControl.reserved_high > record.allocatedHigh
        || snapshotControl.acked_through !== record.confirmedAckThrough
        || record.allocatedHigh - record.confirmedAckThrough > 32
        || record.entries.length !== record.allocatedHigh - record.confirmedAckThrough
        || snapshotResult.snapshot.scratchCount !== 0) return null;
      return { generation: record.generation, record };
    });
    if (!captured) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };

    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const dispositionBySequence = new Map<number, StoredCanonicalPermitState["entries"][number]["disposition"]>();
    const d1Rows = new Map<number, CanonicalPermitRow | null>();
    let d1Control = snapshotControl;
    for (const entry of captured.record.entries) {
      const observed = await store.lookup(identity.roomId, entry.permit.sequence);
      const currentGeneration = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return current?.generation === captured.generation;
      });
      if (!currentGeneration) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      if (observed.kind === "blocked" || observed.kind === "missing_room") {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
      d1Control = observed.kind === "permit" || observed.kind === "missing_permit" ? observed.control : d1Control;
      if (observed.kind === "permit") {
        const row = observed.permit;
        if (row.roomUuid !== entry.permit.roomUuid || row.sequence !== entry.permit.sequence
          || row.mutationId !== entry.permit.mutationId || row.intentDigest !== entry.permit.intentDigest
          || row.operationKind !== entry.permit.operationKind) {
          return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
        }
        d1Rows.set(entry.permit.sequence, row);
        dispositionBySequence.set(entry.permit.sequence, canonicalPermitRowIsTerminal(row) ? "terminal"
          : entry.expiresAt <= this.now() ? "revoked" : "registered");
      } else {
        d1Rows.set(entry.permit.sequence, null);
        if (entry.permit.sequence <= observed.control.acked_through) {
          const pending = captured.record.ackPending;
          if (!pending || entry.permit.sequence > pending.through || pending.coveredS > captured.record.coveredS) {
            return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
          }
          return { summary: await this.canonicalPermitSummary(identity), status: 503 };
        }
        if (entry.permit.sequence <= observed.control.reserved_high) {
          return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
        }
        dispositionBySequence.set(entry.permit.sequence, entry.expiresAt <= this.now() ? "revoked" : "allocated");
      }
    }

    let workingGeneration = captured.generation;
    const nextDisposition = (sequence: number) => dispositionBySequence.get(sequence) ?? "allocated";
    if ([...dispositionBySequence].some(([sequence, disposition]) =>
      captured.record.entries.find((entry) => entry.permit.sequence === sequence)?.disposition !== disposition)) {
      const persisted = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (!current || current.generation !== captured.generation || current.blocked) return null;
        const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
          entries: current.entries.map((entry) => ({ ...entry, disposition: nextDisposition(entry.permit.sequence) })) };
        await this.persistCanonicalPermit(next, await this.load(identity));
        return next;
      });
      if (!persisted) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      workingGeneration = persisted.generation;
      captured.record = persisted;
    }

    // An expired allocation which never reached D1 was never returned to a
    // caller. Materialize its immutable tombstone before sealing so q is never reused.
    for (const entry of captured.record.entries) {
      if (entry.disposition !== "revoked" || d1Rows.get(entry.permit.sequence) !== null) continue;
      const beforeWrite = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (!current || current.generation !== workingGeneration || current.blocked) return false;
        const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
          recoveryDue: this.now() + CANONICAL_PERMIT_RECOVERY_MS[0] };
        await this.persistCanonicalPermit(next, await this.load(identity));
        workingGeneration = next.generation;
        captured.record = next;
        return true;
      });
      if (!beforeWrite) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      const registered = await store.register(entry.permit);
      const currentGeneration = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return current?.generation === workingGeneration;
      });
      if (!currentGeneration) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      const lookup = await store.lookup(identity.roomId, entry.permit.sequence);
      if (lookup.kind !== "permit" || lookup.permit.mutationId !== entry.permit.mutationId
        || lookup.permit.intentDigest !== entry.permit.intentDigest || lookup.permit.state !== "registered") {
        return { summary: await this.canonicalPermitSummary(identity, true), status: registered.kind === "blocked" ? 503 : 409 };
      }
      d1Control = lookup.control;
      d1Rows.set(entry.permit.sequence, lookup.permit);
      const currentAfterLookup = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return current?.generation === workingGeneration;
      });
      if (!currentAfterLookup) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    }

    const stableSnapshot = await this.canonicalPermitSnapshot(identity);
    const stableGeneration = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return current?.generation === workingGeneration;
    });
    if (!stableGeneration || stableSnapshot.kind !== "snapshot" || stableSnapshot.snapshot.protocol.kind !== "protected") {
      return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    }
    d1Control = stableSnapshot.snapshot.protocol.control;
    if (d1Control.acked_through !== captured.record.confirmedAckThrough
      || d1Control.reserved_high > captured.record.allocatedHigh) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }

    let sealThrough = d1Control.sealed_through;
    while (sealThrough < captured.record.allocatedHigh) {
      const next = captured.record.entries.find((entry) => entry.permit.sequence === sealThrough + 1);
      const row = next ? d1Rows.get(next.permit.sequence) : null;
      if (!next || next.disposition !== "revoked" && (!row || !canonicalPermitRowIsTerminal(row))) break;
      sealThrough += 1;
    }
    if (sealThrough > d1Control.sealed_through) {
      const sealEntries = captured.record.entries.filter((entry) => entry.permit.sequence > d1Control.sealed_through
        && entry.permit.sequence <= sealThrough).map((entry) => ({ permit: entry.permit,
        revoked: entry.disposition === "revoked" || d1Rows.get(entry.permit.sequence)?.state === "registered" }));
      const sealed = await store.seal(d1Control, sealEntries);
      const currentGeneration = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return current?.generation === workingGeneration;
      });
      if (!currentGeneration) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      if (sealed.kind !== "ok" || !sealed.control || sealed.control.sealed_through !== sealThrough) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
      d1Control = sealed.control;
    }

    const finalized = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.generation !== workingGeneration || current.blocked) return null;
      const entries = current.entries.map((entry) => entry.permit.sequence <= d1Control.sealed_through
        ? { ...entry, disposition: "terminal" as const } : entry);
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        entries, failures: 0, recoveryDue: null };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
    });
    return finalized ? { summary: finalized, status: 200 } : { summary: await this.canonicalPermitSummary(identity), status: 409 };
  }

  private async coverAndAckCanonicalPermitCore(identity: BotRoomIdentity): Promise<{
    summary: CanonicalPermitRuntimeSummary | null;
    status: number;
  }> {
    const snapshotResult = await this.canonicalPermitSnapshot(identity);
    if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") {
      return { summary: null, status: snapshotResult.kind === "missing" ? 404 : 503 };
    }
    const snapshot = snapshotResult.snapshot;
    const control = snapshot.protocol.control;
    const exactLobbyWait = snapshot.room.status === "lobby" && snapshot.room.pending_json === null
      && snapshot.room.turn_seat === null && snapshot.work.length === 0 && snapshot.scheduler === null
      && snapshot.scratchCount === 0;
    const w07Current = hasCanonicalResponseWindowSnapshot(snapshot, this.now());
    const supportedWindowDeadline = canonicalSupportedWindowDeadline(snapshot, this.now());
    const w07Operation = w07Current
      ? canonicalW07SubmissionOperation(snapshot) : null;
    let coverageKind: CanonicalPermitDescriptor["kind"] | null = exactLobbyWait ? "no_obligation_lobby"
      : hasCanonicalInitialDealSnapshot(snapshot) ? "w03_initial_deal"
        : hasCanonicalHeroSelectionSnapshot(snapshot) ? "w03_hero_selection"
          : w07Current || supportedWindowDeadline ? "w07_response_window"
            : hasCanonicalW04Snapshot(snapshot) ? "w04_turn_progress" : null;
    let continuationDescriptor: Pick<CanonicalPermitDescriptor, "windowId" | "claimId" | "leaseUntil"> = {};
    const captured = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (record?.transportState === "running" && record.run) {
        const wake = record.run.descriptor;
        const lastOperation = record.entries.at(-1)?.permit.operationKind;
        const pending = (() => {
          try {
            const parsed: unknown = JSON.parse(snapshot.room.pending_json ?? "");
            return parsed && typeof parsed === "object" && !Array.isArray(parsed)
              ? parsed as Record<string, unknown> : null;
          } catch { return null; }
        })();
        const settlement = pending?.settlement as Record<string, unknown> | undefined;
        const lastEntry = record.entries.at(-1);
        const matchingW09Run = (wake.kind === "shared_window_settle" || wake.kind === "negation_window_settle")
          && record.run.descriptor.kind === wake.kind && record.run.descriptor.windowId === wake.windowId
          && record.run.descriptor.claimId === wake.claimId && record.run.claimId === wake.claimId
          && record.run.operationNow === wake.operationNow && lastOperation === "f1.w09.window_settle"
          && lastEntry?.disposition === "terminal" && lastEntry.permit.sequence === control.reserved_high;
        if ((wake.kind === "shared_window_claim" || wake.kind === "negation_window_claim")
          && lastOperation === "f1.w08.window_claim" && snapshot.room.phase === "resolving"
          && pending?.kind === (wake.kind === "shared_window_claim" ? "shared_response_window" : "negation_window")
          && pending?.windowId === wake.windowId && settlement?.state === "CLAIMED"
          && settlement.claimId === wake.claimId && Number.isSafeInteger(settlement.leaseUntil)
          && record.run.claimId === wake.claimId && record.run.operationNow === wake.operationNow) {
          coverageKind = "w08_window_claim";
          continuationDescriptor = { windowId: wake.windowId, claimId: wake.claimId,
            leaseUntil: settlement.leaseUntil as number };
        } else if (matchingW09Run && (() => {
            try {
              const log: unknown = JSON.parse(snapshot.room.log_json ?? "[]");
              if (!Array.isArray(log)) return false;
              const matchingEvents = log.flatMap((entry) => {
                if (typeof entry !== "string" || !entry.startsWith("@event:")) return [];
                try {
                  const parsed: unknown = JSON.parse(entry.slice(7));
                  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
                    && (parsed as Record<string, unknown>).id === wake.claimId ? [parsed as Record<string, unknown>] : [];
                } catch { return []; }
              });
              const noWinner = matchingEvents.some((event) => event.message === (wake.kind === "shared_window_settle"
                ? "No Attack was provided with Influencing." : "DrawTwo resolves after Negation.")
                || wake.kind === "negation_window_settle" && event.effect && typeof event.effect === "object"
                  && !Array.isArray(event.effect) && (event.effect as Record<string, unknown>).kind === "cancel_effect"
                  && (event.effect as Record<string, unknown>).label === "Something Out of Nothing");
              const winner = wake.kind === "shared_window_settle"
                ? canonicalInfluencingWinnerWait(snapshot, wake.windowId, wake.claimId, this.now())
                : canonicalNegationWinnerWait(snapshot, wake.windowId, wake.claimId, this.now());
              const noWinnerSettled = noWinner && snapshot.room.status === "playing"
                && snapshot.room.phase === "play" && snapshot.room.pending_json === null
                && snapshot.work.length === 0
                && (!snapshot.scheduler || snapshot.scheduler.lease_token === null || snapshot.scheduler.lease_until <= this.now())
                && snapshot.scratchCount === 0;
              return winner || noWinnerSettled;
            } catch { return false; }
          })()) {
          coverageKind = "w09_window_settle";
          continuationDescriptor = { windowId: wake.windowId, claimId: wake.claimId };
        }
      }
      if (!record || record.blocked || record.initState !== "ready" || !coverageKind
        || control.lifecycle !== "active" || control.scheduler_initialized !== 1
        || control.reserved_high > record.allocatedHigh || control.acked_through > record.coveredThrough
        || record.entries.length !== record.allocatedHigh - record.confirmedAckThrough
        || record.confirmedAckThrough > record.coveredThrough || snapshot.scratchCount !== 0) return null;
      return { generation: record.generation, record, continuationDescriptor };
    });
    if (!captured) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    const store = new CanonicalPermitStore(this.env.DB as D1Database);

    const currentGeneration = async (generation: number) => await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(current && !current.blocked && current.generation === generation);
    });

    // A lost D1 ACK response is resolved only from the durable ACK intent plus
    // primary watermark readback; permit rows may already have been reclaimed.
    if (captured.record.ackPending) {
      const pending = captured.record.ackPending;
      if (control.acked_through === pending.through) {
        const last = await store.lookup(identity.roomId, pending.through);
        if (!(await currentGeneration(captured.generation))) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
        if (last.kind !== "missing_permit" || last.control.acked_through !== pending.through
          || captured.record.coveredThrough < pending.through) {
          return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
        }
        const finalized = await this.serialized(async () => {
          const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          if (!current || current.generation !== captured.generation || current.ackPending?.through !== pending.through) return null;
          const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
            confirmedAckThrough: pending.through, entries: current.entries.filter((entry) => entry.permit.sequence > pending.through),
            ackPending: null, recoveryDue: null, failures: 0,
            ...(canonicalContinuationAckTransition(current, pending.through, pending.coveredS, this.now()) ?? {}) };
          await this.persistCanonicalPermit(next, await this.load(identity));
          return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
        });
        return finalized ? { summary: finalized, status: 200 } : { summary: await this.canonicalPermitSummary(identity), status: 409 };
      }
      if (control.acked_through !== captured.record.confirmedAckThrough || pending.through > control.sealed_through
        || pending.coveredS > control.scheduling_revision) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
    } else if (control.acked_through !== captured.record.confirmedAckThrough) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }

    const coverThrough = control.sealed_through;
    if (coverThrough < captured.record.coveredThrough || coverThrough > captured.record.allocatedHigh) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    const permits: CanonicalPermit[] = [];
    let lastObservedPermit: CanonicalPermitRow | null = null;
    for (let sequence = captured.record.confirmedAckThrough + 1; sequence <= coverThrough; sequence += 1) {
      const entry = captured.record.entries.find((candidate) => candidate.permit.sequence === sequence);
      if (!entry || entry.disposition !== "terminal") return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await currentGeneration(captured.generation))) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      if (observed.kind !== "permit" || observed.permit.roomUuid !== entry.permit.roomUuid
        || observed.permit.sequence !== entry.permit.sequence || observed.permit.mutationId !== entry.permit.mutationId
        || observed.permit.intentDigest !== entry.permit.intentDigest || observed.permit.operationKind !== entry.permit.operationKind
        || !canonicalPermitRowIsTerminal(observed.permit)
        || observed.permit.committedS !== null && observed.permit.committedS > control.scheduling_revision) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
      permits.push(entry.permit);
      lastObservedPermit = observed.permit;
    }

    // A hero-selection snapshot is coverable only when the exact terminal
    // permit that produced it belongs to the W03 start transition. Ordinary
    // lobby operations cannot use a status change as an ACK witness.
    // The first canonical turn start can have the same visible shape as the
    // initial-deal checkpoint. The terminal operation kind is the witness
    // that distinguishes a W04 transition from the W03 initial deal itself.
    if (coverageKind === "w03_initial_deal" && permits.at(-1)?.operationKind === "f1.w04.transition"
      && hasCanonicalW04Snapshot(snapshot)) {
      coverageKind = "w04_turn_progress";
    }
    if (hasCanonicalW05Snapshot(snapshot) && permits.at(-1)?.operationKind === "f1.w05.play") {
      coverageKind = "w05_play";
    }
    if (coverageKind === "w07_response_window") {
      const lastOperation = permits.at(-1)?.operationKind;
      const isW07Operation = lastOperation === "f1.test.w07.shared_submission"
        || lastOperation === "f1.test.w07.negation_submission";
      const currentWindowId = canonicalW07WindowDeadline(snapshot)?.windowId;
      const sameExistingCoverage = permits.length === 0
        && captured.record.descriptor.kind === "w07_response_window"
        && captured.record.descriptor.windowId === currentWindowId
        && captured.record.coveredS === control.scheduling_revision;
      if (!hasCanonicalResponseWindowSnapshot(snapshot, this.now())
        || (w07Operation !== null ? lastOperation !== w07Operation : permits.length > 0 && !isW07Operation)
        || permits.length === 0 && !sameExistingCoverage) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
    }
    if (coverageKind === "w03_hero_selection"
      && !["f1.w03.start_heroes", "f1.w03.choose_hero"].includes(permits.at(-1)?.operationKind ?? "")) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w03_initial_deal"
      && permits.at(-1)?.operationKind !== "f1.w03.initial_deal") {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w04_turn_progress"
      && permits.at(-1)?.operationKind !== "f1.w04.transition") {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w05_play"
      && (permits.at(-1)?.operationKind !== "f1.w05.play" || !hasCanonicalW05Snapshot(snapshot))) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w08_window_claim" && (permits.at(-1)?.operationKind !== "f1.w08.window_claim"
      || captured.record.transportState !== "running" || !captured.record.run
      || continuationDescriptor.windowId !== captured.record.run.descriptor.windowId
      || continuationDescriptor.claimId !== captured.record.run.claimId)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w09_window_settle" && (permits.at(-1)?.operationKind !== "f1.w09.window_settle"
      || captured.record.transportState !== "running" || !captured.record.run
      || continuationDescriptor.windowId !== captured.record.run.descriptor.windowId
      || continuationDescriptor.claimId !== captured.record.run.claimId)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w09_window_settle") {
      const terminalPermit = permits.at(-1);
      if (!terminalPermit || terminalPermit.sequence !== control.reserved_high || !lastObservedPermit
        || lastObservedPermit.roomUuid !== identity.roomId || lastObservedPermit.sequence !== terminalPermit.sequence
        || lastObservedPermit.operationKind !== "f1.w09.window_settle"
        || lastObservedPermit.state !== "committed" || lastObservedPermit.committedS !== control.scheduling_revision
        || lastObservedPermit.committedP !== control.projection_revision) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
    }

    const w07Deadline = coverageKind === "w07_response_window" ? canonicalW07WindowDeadline(snapshot) : null;
    if (coverageKind === "w07_response_window" && !w07Deadline) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    const openedWindowDeadline = coverageKind === "w05_play" || coverageKind === "w09_window_settle"
      ? canonicalSupportedWindowDeadline(snapshot, this.now()) : null;
    const coverageDescriptor: CanonicalPermitDescriptor = {
      kind: coverageKind,
      schedulingRevision: control.scheduling_revision,
      projectionRevision: control.projection_revision,
      ...(w07Deadline ?? {}),
      ...(coverageKind === "w05_play" || coverageKind === "w09_window_settle"
        ? { windowDeadline: openedWindowDeadline } : {}),
      ...continuationDescriptor,
    };

    const needsCoverageWrite = captured.record.coveredThrough !== coverThrough
      || captured.record.coveredS !== control.scheduling_revision
      || captured.record.descriptor.kind !== coverageKind
      || captured.record.descriptor.schedulingRevision !== control.scheduling_revision
      || captured.record.descriptor.projectionRevision !== control.projection_revision
      || coverageKind === "w07_response_window"
        && (captured.record.descriptor.windowId !== w07Deadline?.windowId
          || captured.record.descriptor.deadlineAt !== w07Deadline?.deadlineAt)
      || (coverageKind === "w05_play" || coverageKind === "w09_window_settle")
        && JSON.stringify(captured.record.descriptor.windowDeadline ?? null) !== JSON.stringify(openedWindowDeadline)
      || (coverageKind === "w08_window_claim" || coverageKind === "w09_window_settle")
        && (captured.record.descriptor.windowId !== continuationDescriptor.windowId
          || captured.record.descriptor.claimId !== continuationDescriptor.claimId
          || captured.record.descriptor.leaseUntil !== continuationDescriptor.leaseUntil);
    let coverageGeneration = captured.generation;
    let coveredRecord = captured.record;
    if (needsCoverageWrite || !captured.record.ackPending && coverThrough > captured.record.confirmedAckThrough) {
      const covered = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (!current || current.generation !== captured.generation || current.blocked) return null;
        const through = Math.max(current.coveredThrough, coverThrough);
        const ackPending = through > current.confirmedAckThrough
          ? { through, coveredS: control.scheduling_revision } : null;
        const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
          coveredThrough: through, coveredS: control.scheduling_revision,
          descriptor: coverageDescriptor,
          ackPending, recoveryDue: ackPending ? this.now() + CANONICAL_PERMIT_RECOVERY_MS[0] : null };
        await this.persistCanonicalPermit(next, await this.load(identity));
        return next;
      });
      if (!covered) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
      coverageGeneration = covered.generation;
      coveredRecord = covered;
    }

    if (coverThrough <= coveredRecord.confirmedAckThrough) {
      const summary = await this.canonicalPermitSummary(identity);
      return summary ? { summary, status: 200 } : { summary: null, status: 503 };
    }
    const ack = coveredRecord.ackPending;
    if (!ack || ack.through !== coverThrough || ack.coveredS !== control.scheduling_revision
      || !(await currentGeneration(coverageGeneration))) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };

    const witness: CanonicalAckWitness = { roomUuid: identity.roomId,
      oldAck: coveredRecord.confirmedAckThrough, through: ack.through, coveredS: ack.coveredS, permits };
    const acknowledged = await store.acknowledge(witness, control.reserved_high);
    if (!(await currentGeneration(coverageGeneration))) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    if (acknowledged.kind !== "ok" || !acknowledged.control || acknowledged.control.acked_through !== ack.through) {
      return { summary: await this.canonicalPermitSummary(identity), status: 503 };
    }
    const readback = await this.canonicalPermitSnapshot(identity);
    if (!(await currentGeneration(coverageGeneration))) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    if (readback.kind !== "snapshot" || readback.snapshot.protocol.kind !== "protected"
      || readback.snapshot.protocol.control.acked_through !== ack.through
      || readback.snapshot.protocol.control.scheduling_revision < ack.coveredS) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    const receiptReadback = await store.lookup(identity.roomId, ack.through);
    if (!(await currentGeneration(coverageGeneration))) return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    if (receiptReadback.kind !== "missing_permit" || receiptReadback.control.acked_through !== ack.through) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }

    const finalized = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.generation !== coverageGeneration || current.ackPending?.through !== ack.through) return null;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        confirmedAckThrough: ack.through, entries: current.entries.filter((entry) => entry.permit.sequence > ack.through),
        ackPending: null, recoveryDue: null, failures: 0,
        ...(canonicalContinuationAckTransition(current, ack.through, ack.coveredS, this.now()) ?? {}) };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
    });
    return finalized ? { summary: finalized, status: 200 } : { summary: await this.canonicalPermitSummary(identity), status: 409 };
  }

  private async coverAndAckCanonicalPermit(identity: BotRoomIdentity): Promise<{
    summary: CanonicalPermitRuntimeSummary | null;
    status: number;
  }> {
    const result = await this.coverAndAckCanonicalPermitCore(identity);
    if (result.status < 400) await this.scheduleReadyWindowContinuation(identity);
    return result;
  }

  private async scheduleReadyWindowContinuation(identity: BotRoomIdentity): Promise<void> {
    const result = await this.canonicalPermitSnapshot(identity);
    if (result.kind !== "snapshot" || result.snapshot.protocol.kind !== "protected") return;
    const snapshot = result.snapshot;
    const now = this.now();
    const wake = canonicalReadyWindowWake(snapshot, now, this.uuid());
    if (!wake) return;
    await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
      if (!current || current.blocked || current.initState !== "ready" || !control
        || current.transportState !== "idle" || current.nextWake !== null || current.run !== null
        || current.entries.length !== 0 || current.ackPending !== null
        || current.allocatedHigh !== control.reserved_high || current.coveredThrough !== control.sealed_through
        || current.confirmedAckThrough !== control.acked_through || control.reserved_high !== control.sealed_through
        || control.sealed_through !== control.acked_through || current.coveredS !== control.scheduling_revision
        || current.descriptor.kind !== "w07_response_window"
        || current.descriptor.windowId !== wake.windowId
        || current.descriptor.schedulingRevision !== control.scheduling_revision
        || current.descriptor.projectionRevision !== control.projection_revision) return;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        transportState: "scheduled", nextWake: wake, failures: 0, recoveryDue: null };
      await this.persistCanonicalPermit(next, await this.load(identity));
    });
  }

  private async prepareCanonicalContinuationSend(identity: BotRoomIdentity): Promise<{
    ticket: ServerContinuationTicket; transportGeneration: number; ticketId: string; ordinal: number;
  } | null> {
    const now = this.now();
    return await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked || current.initState !== "ready" || current.run
        || current.entries.length !== 0 || current.ackPending !== null) return null;
      let next = current;
      if (current.transportState === "scheduled") {
        const wake = current.nextWake;
        if (!wake || (wake.kind !== "shared_window_claim" && wake.kind !== "negation_window_claim") || wake.dueAt > now
          || current.descriptor.kind !== "w07_response_window" || current.descriptor.windowId !== wake.windowId
          || current.coveredS !== wake.coveredS || current.descriptor.schedulingRevision !== wake.coveredS
          || current.transportGeneration >= Number.MAX_SAFE_INTEGER) return null;
        next = { ...current, generation: current.generation + 1,
          transportGeneration: current.transportGeneration + 1,
          transportState: "issued", ticketId: this.uuid(), issuedCoveredS: wake.coveredS, ticketKind: "server",
          sendAttempts: [], retryDue: null, issuedAt: now, finalGraceUntil: null };
      } else if (current.transportState !== "issued" || current.finalGraceUntil !== null
        || current.retryDue === null || current.retryDue > now
        || current.sendAttempts.length >= MAX_QUEUE_TRANSPORT_ATTEMPTS
        || current.ticketId === null || current.issuedCoveredS === null || current.ticketKind !== "server") {
        return null;
      }
      const ordinal = next.sendAttempts.length + 1;
      if (ordinal < 1 || ordinal > MAX_QUEUE_TRANSPORT_ATTEMPTS || !next.ticketId || next.issuedCoveredS === null) return null;
      const sendAttempts = [...next.sendAttempts, { ordinal, startedAt: now, completedAt: null, outcome: "pending" as const }];
      next = { ...next, generation: next === current ? current.generation + 1 : next.generation,
        sendAttempts, retryDue: now + ISSUED_WATCHDOG_MS, finalGraceUntil: null };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return { ticket: { version: 3, roomId: identity.roomId, roomCode: identity.roomCode,
        generation: next.transportGeneration, ticketId: next.ticketId, ordinal, coveredS: next.issuedCoveredS, kind: "server" },
        transportGeneration: next.transportGeneration, ticketId: next.ticketId, ordinal };
    });
  }

  private async recordCanonicalContinuationSend(identity: BotRoomIdentity, prepared: {
    ticket: ServerContinuationTicket; transportGeneration: number; ticketId: string; ordinal: number;
  }, outcome: "accepted" | "rejected" | "unknown", completedAt: number): Promise<void> {
    await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), prepared.ticket);
      if (!current || current.transportState !== "issued" || current.transportGeneration !== prepared.transportGeneration
        || current.ticketId !== prepared.ticketId) return;
      const index = current.sendAttempts.findIndex((attempt) => attempt.ordinal === prepared.ordinal);
      if (index < 0) return;
      const attempts = current.sendAttempts.map((attempt, attemptIndex) => attemptIndex === index && attempt.outcome === "pending"
        ? { ...attempt, completedAt, outcome } : attempt);
      const newlyRecorded = current.sendAttempts[index]?.outcome === "pending";
      const latestOrdinal = current.sendAttempts.at(-1)?.ordinal ?? 0;
      let retryDue = current.retryDue;
      let finalGraceUntil = current.finalGraceUntil;
      let transportState = current.transportState;
      let blocked = current.blocked;
      let initState = current.initState;
      if (newlyRecorded && prepared.ordinal === latestOrdinal) {
        if (outcome === "rejected" && prepared.ordinal === MAX_QUEUE_TRANSPORT_ATTEMPTS) {
          const possible = attempts.filter((attempt) => attempt.outcome === "accepted" || attempt.outcome === "unknown"
            || attempt.outcome === "pending");
          if (possible.length === 0) {
            transportState = "blocked"; blocked = true; initState = "blocked";
            retryDue = null; finalGraceUntil = null;
          } else {
            const latestPossibleAt = Math.max(...possible.map((attempt) => attempt.completedAt ?? attempt.startedAt));
            retryDue = null; finalGraceUntil = latestPossibleAt + FINAL_CLAIM_GRACE_MS;
          }
        } else if (prepared.ordinal === MAX_QUEUE_TRANSPORT_ATTEMPTS) {
          retryDue = null;
          finalGraceUntil = outcome === "rejected"
            ? current.finalGraceUntil
            : completedAt + FINAL_CLAIM_GRACE_MS;
        } else {
          retryDue = completedAt + QUEUE_TRANSPORT_RETRY_MS[Math.min(prepared.ordinal - 1, 1)];
          finalGraceUntil = null;
        }
      } else if (newlyRecorded && outcome !== "rejected" && prepared.ordinal < latestOrdinal
        && latestOrdinal >= MAX_QUEUE_TRANSPORT_ATTEMPTS && finalGraceUntil !== null) {
        finalGraceUntil = Math.max(finalGraceUntil, completedAt + FINAL_CLAIM_GRACE_MS);
      }
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1, sendAttempts: attempts,
        transportState, blocked, initState, retryDue, finalGraceUntil };
      await this.persistCanonicalPermit(next, await this.load(identity));
    });
  }

  private async publishCanonicalContinuation(identity: BotRoomIdentity): Promise<void> {
    const prepared = await this.prepareCanonicalContinuationSend(identity);
    if (!prepared) return;
    let outcome: "accepted" | "rejected" | "unknown" = "accepted";
    try {
      await this.env.BOT_CONTINUATIONS.send(prepared.ticket);
    } catch (error) {
      outcome = definiteQueueSendRejection(error) ? "rejected" : "unknown";
    }
    await this.recordCanonicalContinuationSend(identity, prepared, outcome, this.now());
  }

  private async canonicalContinuationRunCurrent(identity: BotRoomIdentity, token: string): Promise<StoredCanonicalPermitState | null> {
    return await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return current && !current.blocked && current.transportState === "running" && current.run?.token === token
        ? current : null;
    });
  }

  private async applyCanonicalContinuationOperation(identity: BotRoomIdentity, runToken: string,
    operation: CanonicalW08WindowClaimInput | CanonicalW09WindowSettleInput): Promise<boolean> {
    if (!(await this.canonicalContinuationRunCurrent(identity, runToken))) return false;
    const initial = await this.canonicalPermitSnapshot(identity);
    if (initial.kind !== "snapshot" || initial.snapshot.protocol.kind !== "protected") return false;
    const permitKind = canonicalPermitOperationKind(operation);
    const observed = await this.serialized(async () => canonicalPermitRecord(
      await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
    if (!observed || observed.transportState !== "running" || observed.run?.token !== runToken) return false;
    let permit: CanonicalPermit;
    if (observed.entries.length === 0) {
      const grant = await this.allocateCanonicalPermit(identity, operation);
      if (grant.status >= 400 || !grant.result || grant.result.permit.operationKind !== permitKind) return false;
      permit = grant.result.permit;
    } else {
      if (observed.entries.length !== 1 || observed.entries[0]?.permit.operationKind !== permitKind
        || observed.entries[0]?.disposition !== "registered") return false;
      permit = observed.entries[0].permit;
    }
    if (!(await this.canonicalContinuationRunCurrent(identity, runToken))) return false;
    const fresh = await this.canonicalPermitSnapshot(identity);
    if (fresh.kind !== "snapshot" || fresh.snapshot.protocol.kind !== "protected") return false;
    let digest: string;
    try { digest = await canonicalIntentDigest(fresh.snapshot, permit, operation); } catch { return false; }
    if (digest !== permit.intentDigest) return false;
    const compiled = await compileCanonicalPlan(fresh.snapshot, permit, operation);
    if (compiled.kind !== "plan") return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await store.apply(compiled.plan);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    if (!(await this.canonicalContinuationRunCurrent(identity, runToken))) return false;
    const reconciled = await this.reconcileCanonicalPermit(identity);
    if (reconciled.status >= 400 || !(await this.canonicalContinuationRunCurrent(identity, runToken))) return false;
    const covered = await this.coverAndAckCanonicalPermit(identity);
    return covered.status < 400;
  }

  private async runCanonicalContinuation(identity: BotRoomIdentity, run: CanonicalContinuationRun): Promise<boolean> {
    const lock = `${identity.roomId}:${run.token}`;
    if (this.activeCanonicalContinuationRuns.has(lock)) return true;
    this.activeCanonicalContinuationRuns.add(lock);
    try {
      let current = await this.canonicalContinuationRunCurrent(identity, run.token);
      if (!current?.run) return false;
      const expectedTransportGeneration = current.transportGeneration;
      let descriptor = current.run.descriptor;
      if (descriptor.kind === "shared_window_claim" || descriptor.kind === "negation_window_claim") {
        const snapshotResult = await this.canonicalPermitSnapshot(identity);
        if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") return false;
        const snapshot = snapshotResult.snapshot;
        const pending = (() => {
          try {
            const value: unknown = JSON.parse(snapshot.room.pending_json ?? "");
            return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
          } catch { return null; }
        })();
        const settlement = pending?.settlement as Record<string, unknown> | undefined;
        const sharedWindow = descriptor.kind === "shared_window_claim";
        const expectedWindowKind = sharedWindow ? "shared_response_window" : "negation_window";
        const settleKind = sharedWindow ? "shared_window_settle" : "negation_window_settle";
        const alreadyClaimed = snapshot.room.phase === "resolving" && pending?.kind === expectedWindowKind
          && pending.windowId === descriptor.windowId && settlement?.state === "CLAIMED"
          && settlement.claimId === run.claimId && Number.isSafeInteger(settlement.leaseUntil);
        if (alreadyClaimed) {
          const reconciled = await this.reconcileCanonicalPermit(identity);
          if (reconciled.status >= 400) return false;
          const covered = await this.coverAndAckCanonicalPermit(identity);
          if (covered.status >= 400) return false;
        } else {
          const ready = canonicalReadyWindowWake(snapshot, this.now(), run.claimId);
          if (!ready || ready.windowId !== descriptor.windowId || ready.coveredS !== run.issuedS
            || snapshot.protocol.control.scheduling_revision !== run.issuedS
            || snapshot.protocol.control.projection_revision !== current.descriptor.projectionRevision
            || descriptor.operationNow !== run.operationNow) return false;
          const leaseUntil = run.operationNow + SHARED_RESPONSE_SETTLEMENT_LEASE_MS;
          if (!Number.isSafeInteger(leaseUntil) || leaseUntil <= this.now()) return false;
          const pendingValue = JSON.parse(snapshot.room.pending_json ?? "null") as Record<string, unknown>;
          const operation: CanonicalW08WindowClaimInput = { kind: "w08_window_claim", windowId: descriptor.windowId,
            claimId: run.claimId, now: run.operationNow, leaseUntil,
            claimedPendingJson: JSON.stringify({ ...pendingValue,
              settlement: { state: "CLAIMED", claimId: run.claimId, leaseUntil } }) };
          if (!(await this.applyCanonicalContinuationOperation(identity, run.token, operation))) return false;
        }
        current = await this.canonicalContinuationRunCurrent(identity, run.token);
        if (!current?.run || current.run.descriptor.kind !== settleKind) return false;
        descriptor = current.run.descriptor;
      }
      if (descriptor.kind !== "shared_window_settle" && descriptor.kind !== "negation_window_settle") return false;
      const settledSnapshot = await this.canonicalPermitSnapshot(identity);
      if (settledSnapshot.kind !== "snapshot" || settledSnapshot.snapshot.protocol.kind !== "protected") return false;
      const snapshot = settledSnapshot.snapshot;
      const pending = (() => {
        try {
          const value: unknown = JSON.parse(snapshot.room.pending_json ?? "");
          return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
        } catch { return null; }
      })();
      const settlement = pending?.settlement as Record<string, unknown> | undefined;
      const alreadySettled = snapshot.room.status === "playing" && snapshot.room.phase === "play"
        && snapshot.room.pending_json === null && (() => {
          try {
            const log: unknown = JSON.parse(snapshot.room.log_json ?? "[]");
            return Array.isArray(log) && log.some((entry) => {
              if (typeof entry !== "string" || !entry.startsWith("@event:")) return false;
              const event: unknown = JSON.parse(entry.slice(7));
              if (!event || typeof event !== "object" || Array.isArray(event)) return false;
              const value = event as Record<string, unknown>;
              const effect = value.effect && typeof value.effect === "object" && !Array.isArray(value.effect)
                ? value.effect as Record<string, unknown> : null;
              return value.id === run.claimId && (value.message === (descriptor.kind === "shared_window_settle"
                ? "No Attack was provided with Influencing." : "DrawTwo resolves after Negation.")
                || descriptor.kind === "negation_window_settle" && effect?.kind === "cancel_effect"
                  && effect.label === "Something Out of Nothing");
            });
          } catch { return false; }
        })();
      const latestEntry = current.entries.at(-1);
      const alreadySettledWinner = current.run?.token === run.token
        && (current.run.descriptor.kind === "shared_window_settle" || current.run.descriptor.kind === "negation_window_settle")
        && current.run.descriptor.windowId === descriptor.windowId && current.run.claimId === run.claimId
        && latestEntry?.permit.operationKind === "f1.w09.window_settle" && latestEntry.disposition === "terminal"
        && latestEntry.permit.sequence === snapshot.protocol.control.reserved_high
        && (descriptor.kind === "shared_window_settle"
          ? canonicalInfluencingWinnerWait(snapshot, descriptor.windowId, run.claimId, this.now())
          : canonicalNegationWinnerWait(snapshot, descriptor.windowId, run.claimId, this.now()));
      if (alreadySettled || alreadySettledWinner) {
        const reconciled = await this.reconcileCanonicalPermit(identity);
        if (reconciled.status >= 400) return false;
        const covered = await this.coverAndAckCanonicalPermit(identity);
        if (covered.status >= 400) return false;
      } else {
        const sharedWindow = descriptor.kind === "shared_window_settle";
        if (snapshot.room.status !== "playing" || snapshot.room.phase !== "resolving"
          || pending?.kind !== (sharedWindow ? "shared_response_window" : "negation_window") || pending.windowId !== descriptor.windowId
          || settlement?.state !== "CLAIMED" || settlement.claimId !== run.claimId
          || !Number.isSafeInteger(settlement.leaseUntil) || (settlement.leaseUntil as number) <= this.now()) return false;
        const operation: CanonicalW09WindowSettleInput | null = sharedWindow
          ? buildCanonicalW09SharedWindowSettleInput(snapshot, descriptor.windowId, run.claimId, this.now())
          : buildCanonicalW09NegationSettleInput(snapshot, descriptor.windowId, run.claimId, this.now());
        if (!operation) return false;
        if (!(await this.applyCanonicalContinuationOperation(identity, run.token, operation))) return false;
      }
      const finalState = await this.canonicalContinuationRunCurrent(identity, run.token);
      const retired = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return !finalState && retired?.transportState === "idle"
        && retired.transportGeneration === expectedTransportGeneration
        && retired.retiredGeneration === expectedTransportGeneration;
    } catch {
      return false;
    } finally {
      this.activeCanonicalContinuationRuns.delete(lock);
    }
  }

  private async receiveCanonicalContinuation(identity: BotRoomIdentity, ticket: ServerContinuationTicket): Promise<"ack" | "retry"> {
    const claimed = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked) return { disposition: "retry" as const };
      if (ticket.generation <= current.retiredGeneration) return { disposition: "ack" as const };
      if (current.transportGeneration !== ticket.generation || current.ticketId !== ticket.ticketId
        || current.issuedCoveredS !== ticket.coveredS || current.ticketKind !== "server") return { disposition: "retry" as const };
      const attempt = current.sendAttempts.find((candidate) => candidate.ordinal === ticket.ordinal);
      if (!attempt || attempt.outcome === "rejected") return { disposition: "retry" as const };
      if (current.transportState === "running" && current.run) {
        return { disposition: "run" as const, run: current.run };
      }
      if (current.transportState !== "issued" || !current.nextWake
        || (current.nextWake.kind !== "shared_window_claim" && current.nextWake.kind !== "negation_window_claim")
        || current.nextWake.coveredS !== ticket.coveredS) return { disposition: "retry" as const };
      const now = this.now();
      const descriptor: CanonicalContinuationWake = { ...current.nextWake, dueAt: now, operationNow: now };
      const run: CanonicalContinuationRun = { token: this.uuid(), claimedAt: now, watchdogAt: now + RUNNING_WATCHDOG_MS,
        claimedOrdinal: ticket.ordinal, descriptor, issuedS: ticket.coveredS, claimId: descriptor.claimId, operationNow: now };
      const sendAttempts = current.sendAttempts.map((entry) => entry.ordinal === ticket.ordinal && entry.outcome === "pending"
        ? { ...entry, completedAt: now, outcome: "accepted" as const } : entry);
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        transportState: "running", nextWake: null, run, sendAttempts, retryDue: null, finalGraceUntil: null };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return { disposition: "run" as const, run };
    });
    if (claimed.disposition !== "run") return claimed.disposition;
    return await this.runCanonicalContinuation(identity, claimed.run) ? "ack" : "retry";
  }

  private async handleCanonicalContinuationAlarm(identity: BotRoomIdentity, observed: StoredCanonicalPermitState): Promise<void> {
    if (observed.transportState === "scheduled") {
      if (observed.nextWake && observed.nextWake.dueAt <= this.now()) await this.publishCanonicalContinuation(identity);
      return;
    }
    if (observed.transportState === "issued") {
      if (observed.finalGraceUntil !== null && observed.finalGraceUntil <= this.now()) {
        await this.serialized(async () => {
          const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          if (!current || current.transportState !== "issued" || current.generation !== observed.generation
            || current.finalGraceUntil === null || current.finalGraceUntil > this.now()) return;
          const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
            transportState: "blocked", blocked: true, initState: "blocked", nextWake: null,
            retryDue: null, finalGraceUntil: null, recoveryDue: null };
          await this.persistCanonicalPermit(next, await this.load(identity));
        });
      } else if (observed.retryDue !== null && observed.retryDue <= this.now()) {
        await this.publishCanonicalContinuation(identity);
      }
      return;
    }
    if (observed.transportState === "running" && observed.run && observed.run.watchdogAt <= this.now()) {
      await this.runCanonicalContinuation(identity, observed.run);
    }
  }

  private async scheduleCanonicalPermitRecovery(identity: BotRoomIdentity, expectedGeneration: number) {
    await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      // A stale Alarm callback may not consume a retry or replace the wake
      // belonging to a newer operation.
      if (!current || current.blocked || current.generation !== expectedGeneration) return;
      const failures = Math.min(current.failures + 1, CANONICAL_PERMIT_RECOVERY_MS.length + 1);
      const recoveryDue = failures <= CANONICAL_PERMIT_RECOVERY_MS.length
        ? this.now() + CANONICAL_PERMIT_RECOVERY_MS[failures - 1] : null;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        failures, recoveryDue, blocked: recoveryDue === null,
        initState: recoveryDue === null ? "blocked" : current.initState };
      await this.persistCanonicalPermit(next, await this.load(identity));
    });
  }

  private async beginCanonicalPermitAlarmAttempt(identity: BotRoomIdentity, expectedGeneration: number) {
    return await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked || current.generation !== expectedGeneration) return null;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        recoveryDue: this.now() + MUTATION_EXECUTION_BOUND_MS };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return next;
    });
  }

  private async finishCanonicalPermitAlarmAttempt(identity: BotRoomIdentity, expectedGeneration: number) {
    await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked || current.generation !== expectedGeneration) return;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        recoveryDue: null, failures: 0 };
      await this.persistCanonicalPermit(next, await this.load(identity));
    });
  }

  private async transferCanonicalWindowDeadlineContinuation(identity: BotRoomIdentity,
    attempt: StoredCanonicalPermitState): Promise<
    "scheduled" | "consumed" | "stale" | "superseded" | "unavailable"
  > {
    const descriptor = attempt.descriptor;
    const storedDeadline = canonicalPermitResponseWindowDeadline(descriptor);
    if (!storedDeadline || storedDeadline.deadlineAt > this.now()) return "stale";

    let snapshotResult: Awaited<ReturnType<typeof this.canonicalPermitSnapshot>>;
    try { snapshotResult = await this.canonicalPermitSnapshot(identity); }
    catch { return "unavailable"; }
    if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") return "unavailable";
    const snapshot = snapshotResult.snapshot;
    const control = snapshot.protocol.control;
    const observedWindow = canonicalW07WindowDeadline(snapshot);
    const continuationWake = canonicalReadyWindowWake(snapshot, this.now(), this.uuid());
    const supportedDeadline = canonicalSupportedWindowDeadline(snapshot, storedDeadline.deadlineAt - 1);
    const exactDeadlineSnapshot = descriptor.kind === "w07_response_window"
      ? hasCanonicalResponseWindowSnapshot(snapshot, storedDeadline.deadlineAt - 1)
      : supportedDeadline?.windowId === storedDeadline.windowId
        && supportedDeadline.deadlineAt === storedDeadline.deadlineAt;
    const sameAcknowledgedWindow = observedWindow?.windowId === storedDeadline.windowId
      && observedWindow.deadlineAt === storedDeadline.deadlineAt
      && control.lifecycle === "active" && control.protocol === 1 && control.scheduler_initialized === 1
      && control.scheduling_revision === descriptor.schedulingRevision
      && control.projection_revision === descriptor.projectionRevision
      && control.reserved_high === attempt.allocatedHigh && control.sealed_through === attempt.coveredThrough
      && control.acked_through === attempt.confirmedAckThrough
      && attempt.allocatedHigh === attempt.coveredThrough
      && attempt.coveredThrough === attempt.confirmedAckThrough && attempt.entries.length === 0
      && attempt.ackPending === null && attempt.coveredS === descriptor.schedulingRevision && exactDeadlineSnapshot;
    if (!sameAcknowledgedWindow) return "stale";

    return await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked || current.initState !== "ready" || current.generation !== attempt.generation) {
        return "superseded" as const;
      }
      const currentDeadline = canonicalPermitResponseWindowDeadline(current.descriptor);
      if (current.descriptor.kind !== descriptor.kind || currentDeadline?.windowId !== storedDeadline.windowId
        || currentDeadline.deadlineAt !== storedDeadline.deadlineAt
        || current.descriptor.windowId !== descriptor.windowId || current.descriptor.deadlineAt !== descriptor.deadlineAt
        || current.descriptor.claimId !== descriptor.claimId || current.confirmedAckThrough !== attempt.confirmedAckThrough
        || current.coveredThrough !== attempt.coveredThrough || current.allocatedHigh !== attempt.allocatedHigh
        || current.coveredS !== control.scheduling_revision || current.descriptor.schedulingRevision !== control.scheduling_revision
        || current.descriptor.projectionRevision !== control.projection_revision
        || current.transportState !== "idle" || current.nextWake !== null || current.run !== null
        || current.ticketId !== null || current.issuedCoveredS !== null || current.ticketKind !== null
        || current.sendAttempts.length !== 0 || current.retryDue !== null || current.issuedAt !== null
        || current.finalGraceUntil !== null || current.entries.length !== 0 || current.ackPending !== null
        || control.reserved_high !== control.sealed_through || control.sealed_through !== control.acked_through
        || continuationWake !== null && (continuationWake.windowId !== storedDeadline.windowId
          || continuationWake.coveredS !== control.scheduling_revision || continuationWake.dueAt < storedDeadline.deadlineAt)) {
        return "superseded" as const;
      }
      // Transfer an eligible due window to its exact durable W08 wake in the
      // same fenced storage update that retires its one-shot deadline.
      const nextDescriptor: CanonicalPermitDescriptor = current.descriptor.kind === "w07_response_window"
        ? { ...current.descriptor, deadlineAt: null }
        : { kind: "w07_response_window", schedulingRevision: current.descriptor.schedulingRevision,
          projectionRevision: current.descriptor.projectionRevision, windowId: storedDeadline.windowId, deadlineAt: null };
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        descriptor: nextDescriptor, recoveryDue: null, failures: 0,
        ...(continuationWake ? { transportState: "scheduled" as const, nextWake: continuationWake } : {}) };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return continuationWake ? "scheduled" as const : "consumed" as const;
    });
  }

  async alarm(): Promise<void> {
    const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
    if (raw === undefined) return this.runBotAlarm();
    const identity = raw && typeof raw === "object" && !Array.isArray(raw)
      && typeof (raw as Record<string, unknown>).roomUuid === "string"
      && typeof (raw as Record<string, unknown>).roomCode === "string"
      ? { roomId: (raw as Record<string, unknown>).roomUuid as string,
        roomCode: (raw as Record<string, unknown>).roomCode as string } : null;
    if (!identity) return;
    const record = canonicalPermitRecord(raw, identity);
    // A corrupt private owner is never normalized from v2 or inferred as idle.
    if (!record || record.blocked || record.initState === "blocked") return;
    const now = this.now();
    if (record.transportState === "scheduled" || record.transportState === "issued" || record.transportState === "running") {
      await this.handleCanonicalContinuationAlarm(identity, record);
      const latest = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!latest || latest.blocked) return;
      const v2 = await this.load(identity);
      const candidates = [canonicalPermitNextAlarmAt(latest, this.now()), nextAlarmAt(v2)]
        .filter((value): value is number => value !== null);
      const alarmAt = candidates.length ? Math.min(...candidates) : null;
      if (alarmAt === null) await this.state.storage.deleteAlarm();
      else await this.state.storage.setAlarm(Math.max(this.now(), alarmAt));
      return;
    }
    const f1AlarmAt = canonicalPermitNextAlarmAt(record, now);
    const responseWindowDeadline = canonicalPermitResponseWindowDeadline(record.descriptor);
    const responseWindowDeadlineDue = responseWindowDeadline !== null && responseWindowDeadline.deadlineAt <= now;
    if (responseWindowDeadlineDue || f1AlarmAt !== null && f1AlarmAt <= now) {
      // Re-arm a durable watchdog before any D1 work. An exception, lost
      // response or Worker shutdown after this point therefore remains
      // recoverable without retaining the serializer over I/O.
      const attempt = await this.beginCanonicalPermitAlarmAttempt(identity, record.generation);
      if (!attempt) return;
      const deadlineDisposition = responseWindowDeadlineDue
        ? await this.transferCanonicalWindowDeadlineContinuation(identity, attempt) : "stale";
      if (deadlineDisposition === "superseded") return;
      if (deadlineDisposition !== "scheduled") {
        const result = deadlineDisposition === "consumed" ? { status: 200 }
          : deadlineDisposition === "unavailable" ? { status: 503 }
            : attempt.initState === "awaiting_latch"
              ? await this.initializeCanonicalPermit(identity)
              : attempt.ackPending ? await this.coverAndAckCanonicalPermit(identity)
                : await this.reconcileCanonicalPermit(identity);
        if (result.status >= 400) await this.scheduleCanonicalPermitRecovery(identity, attempt.generation);
        else await this.finishCanonicalPermitAlarmAttempt(identity, attempt.generation);
        const afterReconcile = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (result.status < 400 && afterReconcile && !afterReconcile.blocked && afterReconcile.initState === "ready"
          && !afterReconcile.ackPending && afterReconcile.coveredThrough < afterReconcile.allocatedHigh) {
          const coverageAttempt = await this.beginCanonicalPermitAlarmAttempt(identity, afterReconcile.generation);
          if (!coverageAttempt) return;
          const snapshot = await this.canonicalPermitSnapshot(identity);
          if (snapshot.kind !== "snapshot" || snapshot.snapshot.protocol.kind !== "protected") {
            await this.scheduleCanonicalPermitRecovery(identity, coverageAttempt.generation);
          } else if (snapshot.snapshot.protocol.control.sealed_through > coverageAttempt.confirmedAckThrough) {
            const covered = await this.coverAndAckCanonicalPermit(identity);
            if (covered.status >= 400) await this.scheduleCanonicalPermitRecovery(identity, coverageAttempt.generation);
            else await this.finishCanonicalPermitAlarmAttempt(identity, coverageAttempt.generation);
          } else {
            await this.finishCanonicalPermitAlarmAttempt(identity, coverageAttempt.generation);
          }
        }
      }
    }

    const v2 = await this.load(identity);
    const v2AlarmAt = nextAlarmAt(v2);
    if (v2AlarmAt !== null && v2AlarmAt <= this.now()) await this.runBotAlarm();
    const latest = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
    if (!latest || latest.blocked) return;
    const currentV2 = await this.load(identity);
    const candidates = [canonicalPermitNextAlarmAt(latest, this.now()), nextAlarmAt(currentV2)]
      .filter((value): value is number => value !== null);
    const alarmAt = candidates.length ? Math.min(...candidates) : null;
    if (alarmAt === null) await this.state.storage.deleteAlarm();
    else await this.state.storage.setAlarm(Math.max(this.now(), alarmAt));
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

    if (path === "/canonical/continuation" && request.method === "POST") {
      const ticket = body.ticket;
      if (Object.keys(body).sort().join(",") !== "roomCode,roomId,ticket"
        || !isCanonicalServerContinuationTicket(ticket)
        || ticket.roomId !== identity.roomId || ticket.roomCode !== identity.roomCode) {
        return Response.json({ error: "Invalid server continuation ticket." }, { status: 400 });
      }
      try {
        const disposition = await this.receiveCanonicalContinuation(identity, ticket);
        return Response.json({ disposition });
      } catch {
        return Response.json({ disposition: "retry" });
      }
    }

    if (path === "/canonical/init" && request.method === "POST") {
      try {
        const result = await this.initializeCanonicalPermit(identity);
        return Response.json(result.summary ?? { error: "Canonical permit initialization is unavailable." },
          { status: result.status });
      } catch {
        return Response.json({ error: "Canonical permit initialization is unavailable." }, { status: 503 });
      }
    }
    if (path === "/canonical/allocate" && request.method === "POST") {
      const operation = parseCanonicalOperationInput(body.operation);
      if (!operation) return Response.json({ error: "Invalid canonical operation." }, { status: 400 });
      try {
        const result = await this.allocateCanonicalPermit(identity, operation);
        return Response.json(result.result ?? { error: "Canonical permit allocation is unavailable." },
          { status: result.status });
      } catch {
        return Response.json({ error: "Canonical permit allocation is unavailable." }, { status: 503 });
      }
    }
    if (path === "/canonical/reconcile" && request.method === "POST") {
      try {
        const result = await this.reconcileCanonicalPermit(identity);
        return Response.json(result.summary ?? { error: "Canonical permit reconciliation is unavailable." },
          { status: result.status });
      } catch {
        return Response.json({ error: "Canonical permit reconciliation is unavailable." }, { status: 503 });
      }
    }
    if (path === "/canonical/cover-and-ack" && request.method === "POST") {
      try {
        const result = await this.coverAndAckCanonicalPermit(identity);
        return Response.json(result.summary ?? { error: "Canonical coverage confirmation is unavailable." },
          { status: result.status });
      } catch {
        return Response.json({ error: "Canonical coverage confirmation is unavailable." }, { status: 503 });
      }
    }
    if (this.env.WTK_TEST_CAPABILITIES === "1" && path === "/__test/canonical-permit-state" && request.method === "POST") {
      if (body.operation !== "drop" && body.operation !== "corrupt") {
        return Response.json({ error: "Unsupported local permit-state operation." }, { status: 400 });
      }
      const changed = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (!current || current.initState !== "ready" || current.blocked) return false;
        if (body.operation === "drop") {
          await this.state.storage.delete(CANONICAL_PERMIT_STORAGE_KEY);
        } else {
          await this.state.storage.put(CANONICAL_PERMIT_STORAGE_KEY, {
            version: 999, roomUuid: identity.roomId, roomCode: identity.roomCode,
          });
        }
        return true;
      });
      return changed
        ? Response.json({ kind: "changed" })
        : Response.json({ error: "A ready local permit owner is required." }, { status: 409 });
    }
    if (this.env.WTK_TEST_CAPABILITIES === "1" && path === "/__test/canonical-permit-alarm" && request.method === "POST") {
      if (body.operation !== "deliver" && body.operation !== "expire-and-deliver") {
        return Response.json({ error: "Unsupported local permit alarm operation." }, { status: 400 });
      }
      if (body.operation === "expire-and-deliver") {
        const changed = await this.serialized(async () => {
          const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          if (!current || current.blocked) return false;
          const index = current.entries.findIndex((entry) => entry.disposition === "allocated" || entry.disposition === "registered");
          if (index < 0) return false;
          const entries = [...current.entries];
          entries[index] = { ...entries[index]!, expiresAt: this.now() - 1 };
          const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
            entries, recoveryDue: null };
          await this.persistCanonicalPermit(next, await this.load(identity));
          return true;
        });
        if (!changed) return Response.json({ error: "No unresolved local permit can be expired." }, { status: 409 });
      }
      try {
        await this.alarm();
        const summary = await this.canonicalPermitSummary(identity);
        return summary ? Response.json(summary) : Response.json({ error: "Local permit state is unavailable." }, { status: 503 });
      } catch {
        return Response.json({ error: "Local permit Alarm delivery failed." }, { status: 503 });
      }
    }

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

  private async runBotAlarm(): Promise<void> {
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
