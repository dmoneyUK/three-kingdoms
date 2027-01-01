import { matchesCanonicalPanFengDefeatOwner } from "./canonical-permits";
import { readCanonicalDauntlessCostOrigin } from "../app/api/rooms/canonical/operations/dauntless";
import { readCanonicalOathHandLoss, readCanonicalOathSecondWindResult } from "../app/api/rooms/canonical/operations/oath";
import { classifyCanonicalRecovery, readCanonicalRecovery, readCanonicalRecoveryChoice, type RecoveryObligation } from "../app/api/rooms/canonical/operations/recovery";
import { classifyCanonicalTurnHandoff, readCanonicalDeadTurnHandoff, type TurnHandoffObligation } from "../app/api/rooms/canonical/operations/turn";
import { classifyCanonicalTurnContinue, readCanonicalTurnChoice, readCanonicalTurnContinue, readCanonicalTurnReactionContext,
  type TurnContinueObligation } from "../app/api/rooms/canonical/operations/turn-reactions";
import { judgementRosterIsHumanOrControlledTest } from "../app/api/rooms/canonical/operations/judgement-checkpoint";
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
  type CanonicalServerTicket,
  type CanonicalTransportTicket,
  type CanonicalPermitRuntimeSummary,
  type BotProgressCompletionDisposition,
  isCanonicalServerTicket,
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
import { bindPaidHandLossRestore, canonicalIntentDigest, compileCanonicalPlan } from "../app/api/rooms/canonical/registry";
import { bindCanonicalPhaseResume, readCanonicalResponseWindow, readCanonicalClaimedWindow,
  buildCanonicalW08WindowClaim, buildCanonicalW09SharedWindowSettleInput, buildCanonicalW09NegationSettleInput } from "../app/api/rooms/canonical/registry";
import { classifyPaidPhaseResume, type PaidPhaseResumeObligation } from "../app/api/rooms/canonical/obligations";
import { classifyCanonicalDying, readCanonicalDying, readCanonicalDyingWindow, type DyingResumeObligation } from "../app/api/rooms/canonical/operations/dying";
import { readCanonicalSelfSacrificeDraw } from "../app/api/rooms/canonical/operations/self-sacrifice";
import { readPaidCheckpoint, readPaidHandLossResume } from "../app/api/rooms/canonical/paid-checkpoint";
import { classifyCanonicalKirinResume, readCanonicalKirin, type KirinResumeObligation } from "../app/api/rooms/canonical/operations/attack-reactions";
import { readCanonicalYinYang } from "../app/api/rooms/canonical/operations/yin-yang-swords";
import { readCanonicalDeflectionChoice } from "../app/api/rooms/canonical/operations/deflection";
import { readCanonicalGreenDragon } from "../app/api/rooms/canonical/operations/green-dragon-blade";
import { classifyCanonicalAxeResume, readCanonicalAxe, type AxeResumeObligation } from "../app/api/rooms/canonical/operations/rock-cleaving-axe";
import { classifyCanonicalFrostSwordResume, readCanonicalFrostSword, type FrostSwordResumeObligation } from "../app/api/rooms/canonical/operations/frost-sword";
import { classifyCanonicalJudgementCheckpoint, readCanonicalJudgementEffectiveWait, readCanonicalJudgementRevealedWait, readCanonicalLightningResolution, readCanonicalEightTrigramsResolution, type JudgementCheckpointObligation } from "../app/api/rooms/canonical/operations/judgement-checkpoint";
import { readCanonicalCavalryTarget, readCanonicalCavalryFinal, readCanonicalGanglieTarget, readCanonicalGanglieConsequence, readCanonicalGanglieFinal, readCanonicalExtraJudgementWait, readCanonicalExtraJudgementFinal, readCanonicalExtraJudgementExit, readCanonicalLuoshenPurpose } from "../app/api/rooms/canonical/operations/judgement-extra";
import { classifyCanonicalHarvestCompletion, readCanonicalHarvestChoice, type HarvestCompletionObligation } from "../app/api/rooms/canonical/operations/choices";
import { readCanonicalTargetChoice } from "../app/api/rooms/canonical/operations/target-choice";
import { isCanonicalPaidReactionWait } from "../app/api/rooms/canonical/operations/paid-reactions";
import { readCanonicalBorrowedSword } from "../app/api/rooms/canonical/operations/borrowed-sword";
import { executeRegisteredCanonicalOperation } from "../app/api/rooms/canonical/writer";
import type { CanonicalAckWitness, CanonicalOperationInput, CanonicalPermit, CanonicalPermitRow, CanonicalSnapshot } from "../app/api/rooms/canonical/contracts";
import {
  canonicalPermitOperationKind,
  initialCanonicalServerTransport,
  advanceCanonicalTransport,
  recordCanonicalSendResult,
  type CanonicalServerTransport,
  type CanonicalWindowTransportDescriptor,
  canonicalPermitNextAlarmAt,
  canonicalPermitRowIsTerminal,
  canonicalPermitRecord,
  matchesCanonicalDyingWindowOwner,
  matchesCanonicalTriggerOriginOwner,
  canonicalPermitRuntimeSummary,
  CANONICAL_PERMIT_RECOVERY_MS,
  CANONICAL_PERMIT_STORAGE_KEY,
  parseCanonicalOperationInput,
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
  BOT_CONTINUATIONS: { send(message: BotProgressTicket | CanonicalTransportTicket): Promise<void> };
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
const TEST_PHASE_RESUME_STOP_KEY = "bot-progress.test.phase-resume-stop";
const TEST_W06_RESPONSE_LOSS_KEY = "bot-progress.test.w06-response-loss";
const TEST_W06_COVERAGE_STOP_KEY = "bot-progress.test.w06-coverage-stop";
const MUTATION_EXECUTION_BOUND_MS = 10_000;
const QUEUE_TRANSPORT_RETRY_MS = [2_000, 5_000] as const;
const MAX_QUEUE_TRANSPORT_ATTEMPTS = 3;
const ISSUED_WATCHDOG_MS = 10_000;
const RUNNING_WATCHDOG_MS = 60_000;
const FINAL_CLAIM_GRACE_MS = 60_000;
const MAX_SUCCESSOR_SUPERSESSIONS = 3;
const SUCCESSOR_RECONCILE_BACKOFF_MS = [0, 1_000, 2_000] as const;

function validIdentity(value: unknown): value is BotRoomIdentity & Record<string, unknown> {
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

function matchesCanonicalWindowWake(snapshot: CanonicalSnapshot, d: CanonicalWindowTransportDescriptor, now: number): boolean {
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  if (!control || control.lifecycle !== "active" || control.scheduler_initialized !== 1
    || snapshot.room.id !== d.roomUuid || snapshot.room.turn_epoch !== d.turnEpoch || snapshot.room.turn_seat !== d.turnSeat
    || control.scheduling_revision !== d.observedS || control.projection_revision !== d.observedP
    || snapshot.work.length !== 0 || snapshot.scheduler !== null || snapshot.scratchCount !== 0) return false;
  if (d.operation === "settle") {
    const claimed = readCanonicalClaimedWindow(snapshot, d.windowId, d.claimId, now);
    return Boolean(claimed && claimed.kind === d.windowKind && claimed.deadlineAt === d.deadlineAt
      && claimed.leaseUntil === d.leaseUntil && d.leaseUntil !== null && d.leaseUntil > now);
  }
  const window = readCanonicalResponseWindow(snapshot, now, d.claimId);
  if (!window || window.kind !== d.windowKind || window.windowId !== d.windowId || window.deadlineAt !== d.deadlineAt) return false;
  return now >= d.deadlineAt || window.allSubmitted && (window.kind === "shared" || d.earlyCause !== null);
}

export function hasCanonicalW05Snapshot(snapshot: CanonicalSnapshot): boolean {
  const { room } = snapshot;
  if (room.status !== "playing" || room.write_protocol !== 1 || room.turn_seat === null
    || !Number.isSafeInteger(room.turn_epoch) || room.turn_epoch < 1
    || snapshot.scratchCount !== 0 || snapshot.submissions.length !== 0
    || !snapshot.players.some((player) => player.seat === room.turn_seat && player.alive === 1)) return false;
  if (room.phase?.startsWith("play")) return room.pending_json === null;
  if (room.phase !== "response" || room.pending_json === null) return false;
  if (readCanonicalYinYang(snapshot) || readCanonicalDeflectionChoice(snapshot) || readCanonicalCavalryTarget(snapshot) || readCanonicalGanglieConsequence(snapshot) || isCanonicalPaidReactionWait(snapshot)) return true;
  if (readCanonicalBorrowedSword(snapshot, "choose") || readCanonicalBorrowedSword(snapshot, "force")
    || readCanonicalBorrowedSword(snapshot, "attack")) return true;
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
      const heldEffect = effect.kind === "dismantle" || effect.kind === "steal" || effect.kind === "borrowed_sword";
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
    const requirement = value.requirement as Record<string, unknown> | undefined;
    const continuation = value.continuation as Record<string, unknown> | undefined;
    return value.kind === "response" && typeof value.actorId === "string"
      && requirement?.kind === "dodge" && continuation?.kind === "attack"
      && typeof continuation.sourceId === "string" && typeof continuation.targetId === "string";
  } catch { return false; }
}

/** Validate the paid producer independently of the private restore choice. */
function hasCanonicalPaidHandLoss(snapshot: CanonicalSnapshot): boolean {
  const trigger = readPaidHandLossResume(snapshot.room);
  const actor = snapshot.players.find((player) => player.id === trigger?.actorId);
  if (!trigger || !actor || actor.hero !== "lu-xun" || snapshot.protocol.kind !== "protected"
    || snapshot.work.length || snapshot.scheduler || snapshot.submissions.length || snapshot.scratchCount) return false;
  const checkpoint = trigger.continuation.canonicalResume;
  if (checkpoint.stage === "recovery" || checkpoint.stage === "dying_resume" || checkpoint.stage === "phase_resume") {
    const room = { ...snapshot.room, phase: "resolving", pending_json: JSON.stringify(checkpoint) };
    if (checkpoint.stage === "recovery" && !readCanonicalRecovery({ ...snapshot, room })) return false;
    if (checkpoint.stage === "phase_resume" && !bindCanonicalPhaseResume({ ...snapshot, room })) return false;
    return Boolean(bindPaidHandLossRestore(snapshot, { actorId: actor.id, tokenHash: actor.token_hash,
      expectedPendingJson: snapshot.room.pending_json!, expectedSchedulingRevision: snapshot.protocol.control.scheduling_revision }));
  }
  if (actor.seat !== snapshot.room.turn_seat || snapshot.room.test_room !== 1) return false;
  if (checkpoint.stage !== "phase_resume" || checkpoint.task.playerId !== actor.id
    || !["play", "play-struck"].includes(checkpoint.task.phase) || !checkpoint.paidEventId
    || checkpoint.rootEventId !== checkpoint.paidEventId) return false;
  try {
    const log: unknown = JSON.parse(snapshot.room.log_json ?? "[]");
    if (!Array.isArray(log)) return false;
    const events = log.flatMap((entry: unknown) => {
      if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
      try { const event = JSON.parse(entry.slice(6)); return event && event.id === checkpoint.paidEventId ? [event] : []; }
      catch { return []; }
    });
    const equipment = JSON.parse(actor.equipment_json ?? "{}") as Record<string, { id?: string } | null>;
    return events.length === 1 && events[0].action === "equip" && events[0].player === actor.name
      && Object.values(equipment).some((card) => card?.id === events[0].card?.id)
      && Boolean(bindPaidHandLossRestore(snapshot, { actorId: actor.id, tokenHash: actor.token_hash,
        expectedPendingJson: snapshot.room.pending_json!, expectedSchedulingRevision: snapshot.protocol.control.scheduling_revision }));
  } catch { return false; }
}

/**
 * One SQLite Durable Object per immutable room UUID. It is the only scheduler:
 * Queue carries a single fenced execution ticket and never decides a successor.
 */
export class BotProgressAlarm {
  private localW06CoverageStopped = false;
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
    stage: BotRuntimeTimingStage, elapsedMs: number, attempt?: number, atMs = this.now(), sendCallStartedAtMs?: number) {
    const decisionId = state.actionKey?.decisionId ?? state.ticketId;
    if (!decisionId) return;
    context.roomId = state.roomId;
    emitBotDiagnostic(context, { event: "bot_runtime_timing", roomCode: state.roomCode, decisionId, stage,
      elapsedMs, atMs, ...(sendCallStartedAtMs === undefined ? {} : { sendCallStartedAtMs }),
      ...(state.actionKey ? { dueAtMs: state.actionKey.dueAt } : {}),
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
    const canonicalRaw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
    if (canonicalRaw !== undefined) throw new Error("canonical_v2_state_conflict");
    if (state.state !== "issued") clearIssuedDelivery(state);
    const alarmAt = nextAlarmAt(state);
    // SQLite-backed DO storage coalesces writes issued without an intervening
    // await. State and its one alarm therefore become durable together.
    const writes: Promise<unknown>[] = [this.state.storage.put(STORAGE_KEY, state)];
    writes.push(alarmAt === null ? this.state.storage.deleteAlarm() : this.state.storage.setAlarm(Math.max(this.now(), alarmAt)));
    await Promise.all(writes);
  }

  private async persistCanonicalPermit(record: StoredCanonicalPermitState, state: StoredBotProgress) {
    // A protected owner never inherits or runs a live v2 scheduler. Preserve both
    // records as evidence rather than clearing an incompatible legacy owner.
    const incompatible = state.state !== "idle" || state.dueAt !== null || state.ticketId !== null
      || state.runToken !== null || state.watchdogAt !== null || state.actionKey !== null
      || Object.keys(state.mutationIntents).length > 0 || normalizeBotTestLifecycle(state.lifecycle).closure !== "none"
      || normalizeBotTestLifecycle(state.lifecycle).smokeExpiresAt !== null;
    const next = incompatible ? { ...record, blocked: true, initState: "blocked" as const } : record;
    const alarmAt = canonicalPermitNextAlarmAt(next, this.now());
    // The canonical record and its single alarm are coalesced by SQLite-backed
    // storage. Do not create or rewrite a v2 owner for a protected room.
    const writes: Promise<unknown>[] = [this.state.storage.put(CANONICAL_PERMIT_STORAGE_KEY, next)];
    if (!incompatible) writes.push(alarmAt === null ? this.state.storage.deleteAlarm()
      : this.state.storage.setAlarm(Math.max(this.now(), alarmAt)));
    await Promise.all(writes);
    if (incompatible) throw new Error("canonical_v2_state_conflict");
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
    // Read the D1 fence while holding the same serialization used for the
    // private owner. A pre-lock read can describe the previous generation.
    const prepared = await this.serialized(async () => {
      const snapshot = await this.canonicalPermitSnapshot(identity);
      if (snapshot.kind !== "snapshot" || snapshot.snapshot.protocol.kind !== "protected") {
        return { kind: "unavailable" as const, status: snapshot.kind === "missing" ? 404 : 503 };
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
      const raw = await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY);
      const current = raw === undefined ? null : canonicalPermitRecord(raw, identity);
      if (raw !== undefined && !current) return { kind: "blocked" as const };
      if (current) {
        if (current.blocked || current.initState === "blocked") return { kind: "blocked" as const };
        if (current.initState === "ready") {
          const ackCoherent = current.confirmedAckThrough === control.acked_through
            || Boolean(current.ackPending && current.ackPending.through === control.acked_through
              && current.coveredThrough >= current.ackPending.through);
          const allocating = current.entries.at(-1);
          if (control.scheduler_initialized === 1 && control.lifecycle === "active" && ackCoherent
            && current.coveredThrough <= control.sealed_through
            && current.entries.length === current.allocatedHigh - current.confirmedAckThrough
            && current.allocatedHigh === control.reserved_high + 1
            && allocating?.disposition === "allocated" && allocating.permit.sequence === current.allocatedHigh
            && allocating.expiresAt > this.now()) return { kind: "busy" as const };
          if (control.scheduler_initialized !== 1 || current.allocatedHigh !== control.reserved_high
            || current.coveredThrough > control.sealed_through || !ackCoherent
            || current.entries.length !== current.allocatedHigh - current.confirmedAckThrough) return { kind: "blocked" as const };
          return { kind: "ready" as const, summary: canonicalPermitRuntimeSummary(current, await this.state.storage.getAlarm()) };
        }
        if (initialControl && initialLobby && control.scheduler_initialized === 0) return { kind: "busy" as const };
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
        ackPending: null, recoveryDue: now + CANONICAL_PERMIT_RECOVERY_MS[0], failures: 0, blocked: false,
        serverTransport: initialCanonicalServerTransport(),
      };
      await this.persistCanonicalPermit(record, await this.load(identity));
      return { kind: "retry" as const, generation: record.generation };
    });

    if (prepared.kind === "unavailable") return { summary: null, status: prepared.status };
    if (prepared.kind === "busy") return { summary: null, status: 409 };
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

  private canonicalStoreWithLocalW06Faults(identity: BotRoomIdentity): CanonicalPermitStore {
    const db = this.env.DB as D1Database;
    if (this.env.WTK_TEST_CAPABILITIES !== "1") return new CanonicalPermitStore(db);
    return new CanonicalPermitStore(db, async (boundary) => {
      const lost = await this.serialized(async () => {
        const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        if (!record) return false;
        const fault = await this.state.storage.get<{ mode: string; seen: string[] }>(TEST_W06_RESPONSE_LOSS_KEY);
        if (!fault || fault.mode !== "losses" || fault.seen.includes(boundary)) return false;
        await this.state.storage.put(TEST_W06_RESPONSE_LOSS_KEY, { ...fault, seen: [...fault.seen, boundary] });
        return true;
      });
      if (lost) throw new Error("local_test_w06_response_lost");
    });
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
    if (snapshot.protocol.kind !== "protected") return { result: null, status: 503 };
    const control = snapshot.protocol.control;
    if (operation.kind === "w08_window_claim" || operation.kind === "w09_window_settle") {
      const owner = await this.serialized(async () => canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
      const t = owner?.serverTransport, d = t?.run?.descriptor;
      if (t?.state !== "running" || d?.kind !== "server_window" || d.windowId !== operation.windowId
        || d.claimId !== operation.claimId || d.operation !== (operation.kind === "w08_window_claim" ? "claim" : "settle")
        || operation.now !== t.run?.claimedAt || d.leaseUntil !== null && d.leaseUntil <= this.now()) return { result: null, status: 409 };
    }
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
        entries: [...current.entries, { permit, expiresAt, disposition: "allocated",
          ...(operation.kind === "w07_negation_submission" ? { earlyNegationWindowId: operation.windowId } : {}) }],
        recoveryDue: null,
        failures: 0,
      };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return next.generation;
    });
    if (allocatedGeneration === null) return { result: null, status: 409 };

    const store = this.canonicalStoreWithLocalW06Faults(identity);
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

  private async coverAndAckCanonicalPermit(identity: BotRoomIdentity, recoveryToken?: string): Promise<{
    summary: CanonicalPermitRuntimeSummary | null;
    status: number;
  }> {
    const snapshotResult = await this.canonicalPermitSnapshot(identity);
    if (snapshotResult.kind !== "snapshot" || snapshotResult.snapshot.protocol.kind !== "protected") {
      return { summary: null, status: snapshotResult.kind === "missing" ? 404 : 503 };
    }
    const snapshot = snapshotResult.snapshot;
    if (snapshot.protocol.kind !== "protected") return { summary: null, status: 503 };
    const control = snapshot.protocol.control;
    const windowRead = readCanonicalResponseWindow(snapshot, this.now(), this.uuid());
    const exactLobbyWait = snapshot.room.status === "lobby" && snapshot.room.pending_json === null
      && snapshot.room.turn_seat === null && snapshot.work.length === 0 && snapshot.scheduler === null
      && snapshot.scratchCount === 0;
    let coverageKind: CanonicalPermitDescriptor["kind"] | null = exactLobbyWait ? "no_obligation_lobby"
      : windowRead ? "w07_response_window"
      : hasCanonicalInitialDealSnapshot(snapshot) ? "w03_initial_deal"
        : hasCanonicalHeroSelectionSnapshot(snapshot) ? "w03_hero_selection"
          : hasCanonicalW04Snapshot(snapshot) ? "w04_turn_progress" : null;
    const recoveryObligation = await classifyCanonicalRecovery(snapshot);
    const recoveryChoice = readCanonicalRecoveryChoice(snapshot);
    const resumeObligation = await classifyPaidPhaseResume(snapshot);
    const judgementObligation = await classifyCanonicalJudgementCheckpoint(snapshot);
    const kirinObligation = await classifyCanonicalKirinResume(snapshot);
    const harvestRead = readCanonicalHarvestChoice(snapshot);
    const targetRead = readCanonicalTargetChoice(snapshot);
    const harvestObligation = await classifyCanonicalHarvestCompletion(snapshot);
    const axeObligation = await classifyCanonicalAxeResume(snapshot);
    const frostObligation = await classifyCanonicalFrostSwordResume(snapshot);
    const turnContinue = await classifyCanonicalTurnContinue(snapshot);
    const persistedHandoff = await classifyCanonicalTurnHandoff(snapshot);
    // Nested turn effects take precedence over the enclosing discard handoff.
    const turnHandoff = turnContinue ? null : persistedHandoff;
    const deadHandoff = readCanonicalDeadTurnHandoff(snapshot);
    // A dead turn owner has no live client action to wake. Publish its
    // successor only after the W12/W13 receipt has been acknowledged.
    const afterDeadHandoffAck = (current: StoredCanonicalPermitState): CanonicalServerTransport | null => {
      const t = current.serverTransport;
      if (!deadHandoff || !turnHandoff || t.state !== "idle" || current.descriptor.kind !== "w13_turn_handoff"
        || current.coveredS !== turnHandoff.observedS || control.projection_revision !== turnHandoff.observedP) return null;
      return { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
        retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: turnHandoff,
          dueAt: turnHandoff.stage === "waiting" ? turnHandoff.deadline : this.now() } };
    };
    const dyingObligation = recoveryObligation ? null : await classifyCanonicalDying(snapshot);
    const directDying = readCanonicalDying(snapshot);
    const dyingHandLoss = (() => {
      const trigger = readPaidHandLossResume(snapshot.room);
      const cp = trigger?.continuation.canonicalResume;
      if (!trigger || cp?.stage !== "recovery" || cp.task.resume.kind !== "dying") return false;
      const actor = snapshot.players.find(p => p.id === trigger.actorId);
      return Boolean(actor && snapshot.protocol.kind === "protected"
        && bindPaidHandLossRestore(snapshot, { actorId: actor.id, tokenHash: actor.token_hash,
          expectedPendingJson: snapshot.room.pending_json!, expectedSchedulingRevision: snapshot.protocol.control.scheduling_revision }));
    })();
    const oathLossProof = readCanonicalOathHandLoss(snapshot);
    const oathResult = readCanonicalOathSecondWindResult(snapshot);
    const oathHandLoss = Boolean(oathLossProof);
    const paidHandLoss = hasCanonicalPaidHandLoss(snapshot) || oathHandLoss;
    if (kirinObligation) coverageKind = "w11_kirin_checkpoint";
    else if (readCanonicalKirin(snapshot, "choice")) coverageKind = "w11_damage";
    if (axeObligation) coverageKind = "w11_axe_checkpoint";
    else if (readCanonicalAxe(snapshot, "choice") || readCanonicalGreenDragon(snapshot, "choice")) coverageKind = "w11_damage";
    if (frostObligation) coverageKind = "w11_frost_checkpoint";
    else if (readCanonicalFrostSword(snapshot, "choice")) coverageKind = "w11_damage";
    if (paidHandLoss) coverageKind = "w05_paid_hand_loss";
    else if (resumeObligation) coverageKind = "w06_phase_resume";
    else if (judgementObligation) coverageKind = "w10_judgement_checkpoint";
    const captured = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!record || record.blocked || record.initState !== "ready"
        || control.lifecycle !== "active" || control.scheduler_initialized !== 1
        || control.reserved_high > record.allocatedHigh || control.acked_through > record.coveredThrough
        || record.entries.length !== record.allocatedHigh - record.confirmedAckThrough
        || record.confirmedAckThrough > record.coveredThrough || snapshot.scratchCount !== 0) return null;
      return { generation: record.generation, record };
    });
    if (!captured) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    const store = this.canonicalStoreWithLocalW06Faults(identity);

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
          const deadTransport = deadHandoff ? afterDeadHandoffAck(current) : null;
          if (deadHandoff && !deadTransport) return null;
          const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
            confirmedAckThrough: pending.through, entries: current.entries.filter((entry) => entry.permit.sequence > pending.through),
            ackPending: null, recoveryDue: null, failures: 0, ...(deadTransport ? { serverTransport: deadTransport } : {}) };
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
    const terminalRows: CanonicalPermitRow[] = [];
    let lastTerminalRow: CanonicalPermitRow | null = null;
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
      terminalRows.push(observed.permit);
      lastTerminalRow = observed.permit;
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
    const lastPermit = permits.at(-1);
    const previous = captured.record.descriptor;
    const transport = captured.record.serverTransport;
    const owner = transport.state === "running" ? transport.run?.descriptor : null;
    const windowOwner = owner?.kind === "server_window" ? owner : null;
    const claimedWindow = windowOwner?.operation === "claim"
      ? readCanonicalClaimedWindow(snapshot, windowOwner.windowId, windowOwner.claimId, this.now()) : null;
    const exactCommit = Boolean(lastTerminalRow?.state === "committed"
      && lastTerminalRow.committedS === control.scheduling_revision && lastTerminalRow.committedP === control.projection_revision);
    // A settled Negation may suspend its original Oath window for Second Wind.
    // Retire only the exact covered W08 owner whose W09 produced this paid loss.
    const oathSettlementCommit = Boolean(oathLossProof?.lost.kind === "Negation"
      && exactCommit && lastPermit?.operationKind === "f1.w09.window_settle"
      && lastPermit.roomUuid === identity.roomId && identity.roomId === snapshot.room.id
      && lastTerminalRow?.state === "committed" && lastTerminalRow.roomUuid === lastPermit.roomUuid
      && lastTerminalRow.sequence === lastPermit.sequence && lastTerminalRow.mutationId === lastPermit.mutationId
      && lastTerminalRow.intentDigest === lastPermit.intentDigest && lastTerminalRow.operationKind === lastPermit.operationKind
      && lastTerminalRow.effectId === `f1:${lastPermit.mutationId}`
      && previous.kind === "w08_window_claim" && windowOwner?.operation === "settle" && windowOwner.windowKind === "negation"
      && windowOwner.roomUuid === identity.roomId && windowOwner.turnEpoch === snapshot.room.turn_epoch
      && windowOwner.turnSeat === snapshot.room.turn_seat
      && previous.schedulingRevision === windowOwner.observedS && previous.projectionRevision === windowOwner.observedP
      && captured.record.coveredS === previous.schedulingRevision && captured.record.coveredThrough + 1 === lastPermit.sequence
      && control.scheduling_revision === windowOwner.observedS + 1 && control.projection_revision === windowOwner.observedP + 1
      && transport.state === "running" && JSON.stringify(transport.run?.descriptor) === JSON.stringify(windowOwner)
      && JSON.stringify(transport.nextWake?.descriptor) === JSON.stringify(windowOwner));
    // A W06 commit may be observed again after its transport has retired but
    // before coverage/ACK. Only the exact successor of the covered recovery
    // may establish the persisted dying checkpoint's wake.
    const dyingRecoveryCheckpoint = dyingObligation && previous.kind === "w06_recovery"
      ? readPaidCheckpoint(snapshot.room)?.checkpoint : null;
    const dyingRecoveryCommit = Boolean(exactCommit && lastPermit?.operationKind === "f1.w06.recovery"
      && lastPermit.roomUuid === identity.roomId && identity.roomId === snapshot.room.id
      && lastTerminalRow?.effectId === `f1:${lastPermit.mutationId}`
      && previous.kind === "w06_recovery" && previous.schedulingRevision + 1 === control.scheduling_revision
      && previous.projectionRevision + 1 === control.projection_revision
      && dyingObligation && dyingRecoveryCheckpoint?.stage === "dying_resume"
      && dyingObligation.roomUuid === snapshot.room.id && dyingObligation.turnEpoch === snapshot.room.turn_epoch
      && dyingObligation.turnSeat === snapshot.room.turn_seat && dyingObligation.checkpointId === dyingRecoveryCheckpoint.id
      && dyingObligation.paidEventId === dyingRecoveryCheckpoint.paidEventId
      && dyingObligation.observedS === control.scheduling_revision && dyingObligation.observedP === control.projection_revision);
    // Recovery is a distinct paid continuation. Its receipt must cover exactly
    // this successor; a visible optional choice remains a human wait.
    const recoveryOwner = owner?.kind === "server_immediate" && owner.operation === "recovery_continue" ? owner : null;
    const recoveryCommit = exactCommit && (lastPermit?.operationKind === "f1.w09.private_choice" && recoveryObligation
        && previous.kind === "w04_turn_progress" && previous.schedulingRevision + 1 === control.scheduling_revision
        && previous.projectionRevision + 1 === control.projection_revision
      || lastPermit?.operationKind === "f1.w13.turn_reaction" && Boolean(recoveryObligation || recoveryChoice)
      || lastPermit?.operationKind === "f1.w05.play"
      || lastPermit?.operationKind === "f1.w12.dying" || lastPermit?.operationKind === "f1.w12.continue"
      || lastPermit?.operationKind === "f1.w09.window_settle" && windowOwner?.operation === "settle"
        && control.scheduling_revision === windowOwner.observedS + 1 && control.projection_revision === windowOwner.observedP + 1
      || lastPermit?.operationKind === "f1.w06.paid_hand_loss_restore" && previous.kind === "w05_paid_hand_loss"
      || lastPermit?.operationKind === "f1.w06.recovery" && recoveryOwner
        && control.scheduling_revision === recoveryOwner.observedS + 1
        && control.projection_revision === recoveryOwner.observedP + 1
      || lastPermit?.operationKind === "f1.w06.recovery" && previous.kind === "w06_recovery_choice"
      || dyingRecoveryCommit);
    const judgementOwner = owner?.kind === "server_immediate" && owner.operation === "judgement_checkpoint" ? owner : null;
    const judgementKind = lastPermit?.operationKind;
    // A real Ganglie replacement can move directly from the covered public
    // judgement choice to the paid final checkpoint in a W10 step.
    const ganglieStepCommit = exactCommit && lastTerminalRow?.state === "committed"
      && judgementKind === "f1.w10.judgement_step" && judgementObligation?.stage === "ganglie_final"
      && previous.kind === "w04_turn_progress"
      && previous.schedulingRevision + 1 === control.scheduling_revision
      && previous.projectionRevision + 1 === control.projection_revision
      && Boolean(readCanonicalGanglieFinal(snapshot));
    const judgementCommit = exactCommit && (ganglieStepCommit || judgementKind === "f1.w10.judgement_record"
      || judgementKind === "f1.w10.judgement_step" && judgementObligation?.stage === "cavalry_final"
        && previous.schedulingRevision + 1 === control.scheduling_revision
        && previous.projectionRevision + 1 === control.projection_revision && Boolean(readCanonicalCavalryFinal(snapshot))
      || judgementKind === "f1.w10.judgement_step" && judgementObligation?.stage === "purpose"
        && Boolean(readCanonicalLuoshenPurpose(snapshot))
      || Boolean(judgementOwner && control.scheduling_revision === judgementOwner.observedS + 1
        && control.projection_revision === judgementOwner.observedP + 1
        && (judgementKind === "f1.w10.judgement_destination" || judgementKind === "f1.w10.judgement_resume")));
    if (!judgementObligation && judgementCommit && judgementOwner && judgementKind === "f1.w10.judgement_resume"
      && (judgementOwner.stage === "resume_draw" || judgementOwner.stage === "cavalry_final" || judgementOwner.stage === "purpose" || judgementOwner.stage === "ganglie_final")) coverageKind = "w10_judgement_checkpoint";
    const sameWindowCoverage = windowRead && previous.kind === "w07_response_window"
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision
      && transport.nextWake?.descriptor.kind === "server_window" && transport.nextWake.descriptor.windowId === windowRead.windowId;
    const pendingWindowAck = captured.record.ackPending?.through === lastPermit?.sequence
      && captured.record.coveredS === control.scheduling_revision
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision;
    if (pendingWindowAck && previous.kind === "w08_window_claim" && lastPermit?.operationKind === "f1.w08.window_claim"
      && transport.nextWake?.descriptor.kind === "server_window" && transport.nextWake.descriptor.operation === "settle"
      && exactCommit) coverageKind = "w08_window_claim";
    if (pendingWindowAck && previous.kind === "w09_window_settle" && lastPermit?.operationKind === "f1.w09.window_settle"
      && exactCommit) coverageKind = "w09_window_settle";
    const sameSettledCoverage = previous.kind === "w09_window_settle" && !lastPermit
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision;
    if (windowOwner?.operation === "claim" && claimedWindow && lastPermit?.operationKind === "f1.w08.window_claim"
      && claimedWindow.kind === windowOwner.windowKind && exactCommit) coverageKind = "w08_window_claim";
    else if (windowOwner?.operation === "settle" && lastPermit?.operationKind === "f1.w09.window_settle" && exactCommit
      && (hasCanonicalW05Snapshot(snapshot) || windowRead
        || windowOwner.windowKind === "negation" && (harvestRead || targetRead || readCanonicalJudgementRevealedWait(snapshot)
          || readCanonicalLightningResolution(snapshot)))) coverageKind = "w09_window_settle";
    else if (sameSettledCoverage) coverageKind = "w09_window_settle";
    const harvestOwner = owner?.kind === "server_immediate" && owner.operation === "harvest_complete" ? owner : null;
    if (!windowRead && lastPermit?.operationKind === "f1.w09.harvest_step" && exactCommit
      && (harvestRead || harvestOwner && hasCanonicalW05Snapshot(snapshot))) coverageKind = "w09_harvest_step";
    if (pendingWindowAck && previous.kind === "w09_harvest_step"
      && lastPermit?.operationKind === "f1.w09.harvest_step" && exactCommit) coverageKind = "w09_harvest_step";
    if (!lastPermit && previous.kind === "w09_harvest_step"
      && previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision) coverageKind = "w09_harvest_step";
    if (!windowRead && lastPermit?.operationKind === "f1.w09.target_hand" && exactCommit
      && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w09_target_hand";
    if (pendingWindowAck && previous.kind === "w09_target_hand"
      && lastPermit?.operationKind === "f1.w09.target_hand" && exactCommit) coverageKind = "w09_target_hand";
    if (!lastPermit && previous.kind === "w09_target_hand"
      && previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision) coverageKind = "w09_target_hand";
    if (!windowRead && lastPermit?.operationKind === "f1.w09.target_card" && exactCommit
      && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w09_target_card";
    if (pendingWindowAck && previous.kind === "w09_target_card"
      && lastPermit?.operationKind === "f1.w09.target_card" && exactCommit) coverageKind = "w09_target_card";
    if (!lastPermit && previous.kind === "w09_target_card"
      && previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision) coverageKind = "w09_target_card";
    if (coverageKind === "w07_response_window" && windowRead) {
      const expected = windowRead.kind === "shared" ? "f1.test.w07.shared_submission" : "f1.test.w07.negation_submission";
      const matchingCommit = terminalRows.some(row => row.state === "committed" && row.committedS === control.scheduling_revision
        && row.committedP === control.projection_revision && (row.operationKind === expected
          || row.operationKind === "f1.w05.play" || row.operationKind === "f1.w09.harvest_step"
          || Boolean(readCanonicalDyingWindow(snapshot)) && (row.operationKind === "f1.w09.private_choice" || row.operationKind === "f1.w11.ordinary_damage"
            || row.operationKind === "f1.w13.turn_reaction" || row.operationKind === "f1.w12.continue" || row.operationKind === "f1.w09.window_settle")))
        || windowRead.kind === "negation" && lastPermit?.operationKind === "f1.w09.private_choice"
          && previous.kind === "w05_paid_hand_loss" && exactCommit
          && control.scheduling_revision === previous.schedulingRevision + 1 && control.projection_revision === previous.projectionRevision + 1
        || windowRead.kind === "negation" && lastPermit?.operationKind === "f1.w10.judgement_step"
          && lastTerminalRow?.state === "committed" && exactCommit;
      if (!sameWindowCoverage && !matchingCommit) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    // An expired phase-resume grant is not evidence of a resumed phase.
    // Only its current running owner may retire it and durably reschedule.
    const retryUncommittedResume = lastPermit?.operationKind === "f1.phase_resume"
      && lastTerminalRow?.state === "sealed_uncommitted";
    const retryUncommittedJudgement = (judgementKind === "f1.w10.judgement_destination"
      || judgementKind === "f1.w10.judgement_resume") && lastTerminalRow?.state === "sealed_uncommitted";
    const retryUncommittedHarvest = lastPermit?.operationKind === "f1.w09.harvest_step"
      && lastTerminalRow?.state === "sealed_uncommitted";
    if (retryUncommittedHarvest) coverageKind = "w09_harvest_step";
    const resumeTransport = captured.record.serverTransport;
    const retryAlreadyScheduled = retryUncommittedResume && resumeTransport?.state === "scheduled"
      && captured.record.ackPending?.through === lastPermit?.sequence
      && captured.record.coveredThrough === lastPermit?.sequence;
    if (retryUncommittedResume && (!resumeObligation || !resumeTransport?.nextWake
      || JSON.stringify(resumeObligation) !== JSON.stringify(resumeTransport.nextWake.descriptor)
      || !retryAlreadyScheduled && (resumeTransport.state !== "running"
        || !recoveryToken || resumeTransport.run?.token !== recoveryToken))) {
      return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    }
    const judgementAlreadyScheduled = retryUncommittedJudgement && transport.state === "scheduled"
      && captured.record.ackPending?.through === lastPermit?.sequence && captured.record.coveredThrough === lastPermit?.sequence;
    const harvestAlreadyScheduled = retryUncommittedHarvest && transport.state === "scheduled"
      && captured.record.ackPending?.through === lastPermit?.sequence && captured.record.coveredThrough === lastPermit?.sequence;
    if (retryUncommittedJudgement && (!judgementObligation || !transport.nextWake
      || JSON.stringify(judgementObligation) !== JSON.stringify(transport.nextWake.descriptor)
      || !judgementAlreadyScheduled && (transport.state !== "running" || !recoveryToken || transport.run?.token !== recoveryToken))) {
      return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    }
    if (retryUncommittedHarvest && (!harvestObligation || !transport.nextWake
      || JSON.stringify(transport.nextWake.descriptor) !== JSON.stringify(harvestObligation)
      || control.scheduling_revision !== harvestObligation.observedS || control.projection_revision !== harvestObligation.observedP
      || !harvestAlreadyScheduled && (transport.state !== "running" || !recoveryToken || transport.run?.token !== recoveryToken))) {
      return { summary: await this.canonicalPermitSummary(identity), status: 409 };
    }
    if (coverageKind === "w05_paid_hand_loss" && !dyingHandLoss && !(lastPermit?.operationKind === "f1.w05.play" && lastTerminalRow?.state === "committed")
      && !oathSettlementCommit
      && !(captured.record.descriptor.kind === coverageKind && captured.record.coveredS === control.scheduling_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w06_phase_resume" && (!(lastPermit?.operationKind === "f1.w06.paid_hand_loss_restore"
      && lastTerminalRow?.state === "committed" && lastTerminalRow.committedS === control.scheduling_revision
      && lastTerminalRow.committedP === control.projection_revision)
      && !(captured.record.descriptor.kind === coverageKind && captured.record.coveredS === control.scheduling_revision
        && captured.record.serverTransport?.nextWake))) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w10_judgement_checkpoint" && !retryUncommittedJudgement) {
      const sameCoverage = previous.kind === coverageKind && previous.schedulingRevision === control.scheduling_revision
        && previous.projectionRevision === control.projection_revision;
      const nextStage = judgementObligation && (ganglieStepCommit || judgementKind === "f1.w10.judgement_step" && judgementObligation.stage === "cavalry_final"
        || judgementKind === "f1.w10.judgement_record" && judgementObligation.stage === "choice_recorded"
        || judgementKind === "f1.w10.judgement_step" && judgementObligation.stage === "purpose" && Boolean(readCanonicalLuoshenPurpose(snapshot))
        || judgementOwner && judgementOwner.checkpointId === judgementObligation.checkpointId
          && (judgementKind === "f1.w10.judgement_destination" && judgementOwner.stage === "choice_recorded"
            && judgementObligation.stage === "destination_committed"
            || judgementKind === "f1.w10.judgement_resume" && judgementOwner.stage === "destination_committed"
              && judgementObligation.stage === "resume_draw"));
      const finalStage = !judgementObligation && (judgementOwner?.stage === "resume_draw" || judgementOwner?.stage === "cavalry_final" || judgementOwner?.stage === "purpose" || judgementOwner?.stage === "ganglie_final")
        && judgementKind === "f1.w10.judgement_resume";
      if (!sameCoverage && (!judgementCommit || !nextStage && !finalStage)) {
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      }
    }
    if (hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.phase_resume"
      && captured.record.serverTransport?.state === "running") coverageKind = "phase_resume_play";
    if (hasCanonicalW05Snapshot(snapshot) && !lastPermit && captured.record.descriptor.kind === "phase_resume_play"
      && captured.record.coveredS === control.scheduling_revision) coverageKind = "phase_resume_play";
    if (coverageKind === "phase_resume_play" && (!hasCanonicalW05Snapshot(snapshot)
      || lastPermit && (lastPermit.operationKind !== "f1.phase_resume" || lastTerminalRow?.state !== "committed"))) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && ["f1.w05.play", "f1.w05.yin_yang_choice"].includes(permits.at(-1)?.operationKind ?? "")) {
      coverageKind = "w05_play";
    }
    const turnOwner = owner?.kind === "server_immediate" && owner.operation === "turn_handoff" ? owner : null;
    const turnContinueOwner = owner?.kind === "server_immediate" && owner.operation === "turn_end_continue" ? owner : null;
    const ordinaryTurnSnapshot = hasCanonicalW04Snapshot(snapshot) && judgementRosterIsHumanOrControlledTest(snapshot)
      && snapshot.work.length === 0 && snapshot.scheduler === null && snapshot.scratchCount === 0
      && snapshot.submissions.length === 0 && !snapshot.room.shared_response_commit_id;
    const sameTurnRevision = previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision;
    const discardOpenCommit = exactCommit && lastPermit?.operationKind === "f1.w13.discard_open"
      && ordinaryTurnSnapshot && snapshot.room.phase === "discard" && snapshot.room.pending_json === null;
    const discardCommit = exactCommit && lastPermit?.operationKind === "f1.w13.discard_commit"
      && !turnOwner && transport.state === "idle" && persistedHandoff?.stage === "checkpoint"
      && (previous.kind === "w04_turn_progress" || previous.kind === "w13_turn_reaction")
      && control.scheduling_revision === previous.schedulingRevision + 1
      && control.projection_revision === previous.projectionRevision + 1;
    const turnStepCommit = Boolean(exactCommit && turnOwner
      && control.scheduling_revision === turnOwner.observedS + 1 && control.projection_revision === turnOwner.observedP + 1
      && lastPermit?.operationKind === ("f1.w13." + ({ checkpoint: "handoff_wait", waiting: "handoff_due", advancing: "handoff_advance" } as const)[turnOwner.stage])
      && (turnOwner.stage === "advancing" ? !turnHandoff && ordinaryTurnSnapshot
        && snapshot.room.turn_epoch === turnOwner.turnEpoch + 1
        && snapshot.room.turn_seat === (snapshot.players.filter(p => p.alive === 1 && (p.hp ?? 0) > 0)
          .sort((a, b) => a.seat - b.seat).find(p => p.seat > turnOwner.turnSeat)
          ?? snapshot.players.filter(p => p.alive === 1 && (p.hp ?? 0) > 0).sort((a, b) => a.seat - b.seat)[0])?.seat
        && (snapshot.room.phase === "draw" && snapshot.room.pending_json === null
          || snapshot.room.phase === "response" && (() => {
            try {
              const pending = JSON.parse(snapshot.room.pending_json ?? "null");
              const next = snapshot.players.find(p => p.seat === snapshot.room.turn_seat && p.alive === 1);
              return Boolean(next && readCanonicalTurnChoice(snapshot)?.kind === "turn_start" && pending?.kind === "trigger" && pending.event === "turn_start"
                && pending.actorId === next.id && pending.continuation?.kind === "turn_start_event"
                && pending.continuation.playerId === next.id);
            } catch { return false; }
          })())
        : turnHandoff && turnHandoff.stage === (turnOwner.stage === "checkpoint" ? "waiting" : "advancing")
          && turnHandoff.roomUuid === turnOwner.roomUuid && turnHandoff.actorId === turnOwner.actorId
          && turnHandoff.turnEpoch === turnOwner.turnEpoch && turnHandoff.turnSeat === turnOwner.turnSeat
          && turnHandoff.eventId === turnOwner.eventId && turnHandoff.deadline === turnOwner.deadline
          && (turnOwner.stage !== "waiting" || this.now() >= turnOwner.deadline)));
    const turnCommit = Boolean(discardCommit || turnStepCommit);
    const turnReactionCommit = exactCommit && lastPermit?.operationKind === "f1.w13.turn_reaction"
      && ordinaryTurnSnapshot && Boolean(readCanonicalTurnReactionContext(snapshot)) && (!turnContinueOwner || control.scheduling_revision === turnContinueOwner.observedS + 1
        && control.projection_revision === turnContinueOwner.observedP + 1);
    const dyingOwner = owner?.kind === "server_immediate" && owner.operation === "dying_continue" ? owner : null;
    const turnDamageCommit = exactCommit && lastPermit?.operationKind === "f1.w13.turn_reaction"
      && Boolean(readCanonicalDyingWindow(snapshot)) && !turnContinueOwner;
    // A paid turn-end consequence may return through W12, W09 or W06. The
    // persisted turn checkpoint is independently validated above. Require the
    // exact successor of its owner or of the previously covered reaction.
    const turnResumeCommit = exactCommit && Boolean(
      lastPermit?.operationKind === "f1.w12.continue" && dyingOwner
        && control.scheduling_revision === dyingOwner.observedS + 1 && control.projection_revision === dyingOwner.observedP + 1
      || lastPermit?.operationKind === "f1.w09.private_choice"
        && (previous.kind === "w13_turn_reaction" || previous.kind === "w04_turn_progress"
          && readCanonicalTurnContinue(snapshot)?.continuation.resolvedEffectIds?.includes("yue_jin_dauntless"))
        && control.scheduling_revision === previous.schedulingRevision + 1 && control.projection_revision === previous.projectionRevision + 1
      || lastPermit?.operationKind === "f1.w06.recovery" && recoveryOwner
        && control.scheduling_revision === recoveryOwner.observedS + 1 && control.projection_revision === recoveryOwner.observedP + 1
      || lastPermit?.operationKind === "f1.w06.recovery" && previous.kind === "w06_recovery_choice"
        && control.scheduling_revision === previous.schedulingRevision + 1 && control.projection_revision === previous.projectionRevision + 1);
    const sameTurnReaction = previous.kind === "w13_turn_reaction" && sameTurnRevision
      && control.reserved_high === control.sealed_through && control.sealed_through === captured.record.coveredThrough
      && captured.record.allocatedHigh === control.reserved_high
      && (control.acked_through === captured.record.confirmedAckThrough && control.acked_through === control.reserved_high && !lastPermit
        || pendingWindowAck && captured.record.ackPending?.through === control.reserved_high && lastPermit?.sequence === control.reserved_high);
    if (lastPermit?.operationKind === "f1.w13.turn_reaction" && !turnReactionCommit && !turnDamageCommit && !sameTurnReaction)
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    const sameTurnCoverage = previous.kind === "w13_turn_handoff" && sameTurnRevision
      && control.reserved_high === control.sealed_through && control.sealed_through === captured.record.coveredThrough
      && captured.record.allocatedHigh === control.reserved_high
      && (control.acked_through === captured.record.confirmedAckThrough && control.acked_through === control.reserved_high && !lastPermit
        || pendingWindowAck && captured.record.ackPending?.through === control.reserved_high && lastPermit?.sequence === control.reserved_high);
    const isTurnHandoffCommit = ["f1.w13.discard_commit", "f1.w13.handoff_wait", "f1.w13.handoff_due", "f1.w13.handoff_advance"]
      .includes(lastPermit?.operationKind ?? "");
    if (isTurnHandoffCommit && !turnCommit && !sameTurnCoverage || lastPermit?.operationKind === "f1.w13.discard_open" && !discardOpenCommit) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (turnContinue) {
      if (!turnCommit && !turnReactionCommit && !turnResumeCommit && !sameTurnReaction && !sameTurnCoverage)
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      coverageKind = "w13_turn_reaction";
    } else if (turnHandoff) {
      if (!turnCommit && !turnReactionCommit && !turnResumeCommit && !sameTurnReaction && !sameTurnCoverage)
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      coverageKind = "w13_turn_handoff";
    } else if (turnReactionCommit || sameTurnReaction) coverageKind = "w13_turn_reaction";
    else if (turnCommit && turnOwner?.stage === "advancing" && hasCanonicalW04Snapshot(snapshot)) {
      coverageKind = "w04_turn_progress";
    }
    const dyingWindowSettle = windowOwner?.operation === "settle" && windowOwner.windowKind === "shared"
      && lastPermit?.operationKind === "f1.w09.window_settle" && exactCommit
      && control.scheduling_revision === windowOwner.observedS + 1 && control.projection_revision === windowOwner.observedP + 1;
    const dyingCommit = exactCommit && (turnDamageCommit || dyingWindowSettle || dyingRecoveryCommit
      || lastPermit?.operationKind === "f1.w05.play" && Boolean(dyingObligation && readCanonicalSelfSacrificeDraw(snapshot))
      || lastPermit?.operationKind === "f1.w09.private_choice" && Boolean(readCanonicalDyingWindow(snapshot)) || lastPermit?.operationKind === "f1.w06.recovery" && Boolean(recoveryOwner || previous.kind === "w06_recovery_choice") || lastPermit?.operationKind === "f1.w11.ordinary_damage"
      || lastPermit?.operationKind === "f1.w12.dying"
      || lastPermit?.operationKind === "f1.w12.continue" && dyingOwner
        && control.scheduling_revision === dyingOwner.observedS + 1 && control.projection_revision === dyingOwner.observedP + 1
      || lastPermit?.operationKind === "f1.w06.paid_hand_loss_restore" && previous.kind === "w05_paid_hand_loss");
    const idleExpiryCommit = exactCommit && lastPermit?.operationKind === "f1.w14.idle_expiry";
    const exactIdleExpiryTerminal = snapshot.room.status === "finished" && snapshot.room.phase === "finished"
      && snapshot.room.pending_json === null && snapshot.work.length === 0 && snapshot.scheduler === null;
    if (idleExpiryCommit && exactIdleExpiryTerminal || !lastPermit && previous.kind === "w14_finished"
      && previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision && exactIdleExpiryTerminal) coverageKind = "w14_finished";
    const sameDyingCoverage = previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision;
    if (dyingObligation || directDying || dyingHandLoss) {
      const kind = dyingObligation ? "w12_checkpoint" : directDying ? "w12_dying" : "w05_paid_hand_loss";
      if (!dyingCommit && !(previous.kind === kind && sameDyingCoverage))
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      coverageKind = kind;
    } else if (dyingCommit && !turnContinue && !turnHandoff && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w11_damage";
    else if (dyingCommit && !turnContinue && !turnHandoff && hasCanonicalW04Snapshot(snapshot)) coverageKind = "w04_turn_progress";
    else if (dyingCommit && snapshot.room.status === "finished" && snapshot.room.phase === "finished"
      && snapshot.room.pending_json === null && snapshot.work.length === 0 && !snapshot.scheduler) coverageKind = "w12_finished";
    const kirinOwner = owner?.kind === "server_immediate" && owner.operation === "kirin_resume" ? owner : null;
    const kirinCommit = exactCommit && (lastPermit?.operationKind === "f1.w11.kirin"
      || lastPermit?.operationKind === "f1.w11.kirin_resume" && kirinOwner
        && control.scheduling_revision === kirinOwner.observedS + 1 && control.projection_revision === kirinOwner.observedP + 1);
    if (kirinObligation && !kirinCommit && !(previous.kind === "w11_kirin_checkpoint"
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (readCanonicalKirin(snapshot, "choice") && !(kirinCommit
      || previous.kind === "w11_damage" && previous.schedulingRevision === control.scheduling_revision
        && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.w11.kirin_resume"
      && kirinCommit && kirinOwner) coverageKind = "w11_damage";
    const axeOwner = owner?.kind === "server_immediate" && owner.operation === "axe_resume" ? owner : null;
    const axeCommit = exactCommit && (lastPermit?.operationKind === "f1.w11.axe"
      || lastPermit?.operationKind === "f1.w11.axe_resume" && axeOwner
        && control.scheduling_revision === axeOwner.observedS + 1 && control.projection_revision === axeOwner.observedP + 1);
    if (axeObligation && !axeCommit && !(previous.kind === "w11_axe_checkpoint"
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (readCanonicalGreenDragon(snapshot, "choice") && !(exactCommit && lastPermit?.operationKind === "f1.w11.green_dragon"
      || previous.kind === "w11_damage" && previous.schedulingRevision === control.scheduling_revision
        && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (readCanonicalAxe(snapshot, "choice") && !(axeCommit
      || previous.kind === "w11_damage" && previous.schedulingRevision === control.scheduling_revision
        && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.w11.axe_resume"
      && axeCommit && axeOwner) coverageKind = "w11_damage";
    const frostOwner = owner?.kind === "server_immediate" && owner.operation === "frost_sword_resume" ? owner : null;
    const frostCommit = exactCommit && (lastPermit?.operationKind === "f1.w11.frost"
      || lastPermit?.operationKind === "f1.w11.frost_resume" && frostOwner
        && control.scheduling_revision === frostOwner.observedS + 1 && control.projection_revision === frostOwner.observedP + 1);
    if (frostObligation && !frostCommit && !(previous.kind === "w11_frost_checkpoint"
      && previous.schedulingRevision === control.scheduling_revision && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (readCanonicalFrostSword(snapshot, "choice") && !(frostCommit
      || previous.kind === "w11_damage" && previous.schedulingRevision === control.scheduling_revision
        && previous.projectionRevision === control.projection_revision)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.w11.frost_resume"
      && frostCommit && frostOwner) coverageKind = "w11_damage";
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.w11.green_dragon"
      && lastTerminalRow?.state === "committed" && exactCommit) coverageKind = "w11_damage";
    if (!windowRead && hasCanonicalW05Snapshot(snapshot) && lastPermit?.operationKind === "f1.w11.damage"
      && lastTerminalRow?.state === "committed" && exactCommit) coverageKind = "w11_damage";
    if (!lastPermit && hasCanonicalW05Snapshot(snapshot) && captured.record.descriptor.kind === "w11_damage"
      && captured.record.descriptor.schedulingRevision === control.scheduling_revision
      && captured.record.descriptor.projectionRevision === control.projection_revision) coverageKind = "w11_damage";
    const privateChoiceCommit = lastPermit?.operationKind === "f1.w09.private_choice"
      && lastTerminalRow?.state === "committed" && exactCommit;
    if (privateChoiceCommit && !windowRead && !turnContinue && !turnHandoff && hasCanonicalW04Snapshot(snapshot)) coverageKind = "w04_turn_progress";
    else if (privateChoiceCommit && !windowRead && !turnContinue && !turnHandoff && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w11_damage";
    if (coverageKind === "w03_hero_selection"
      && !["f1.w03.start_heroes", "f1.w03.choose_hero"].includes(permits.at(-1)?.operationKind ?? "")) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w03_initial_deal"
      && permits.at(-1)?.operationKind !== "f1.w03.initial_deal") {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    const judgementWaitCommit = lastPermit?.operationKind === "f1.w10.judgement_step"
      && lastTerminalRow?.state === "committed" && exactCommit
      && Boolean(readCanonicalJudgementEffectiveWait(snapshot) || readCanonicalLightningResolution(snapshot)
        || readCanonicalEightTrigramsResolution(snapshot) || readCanonicalExtraJudgementWait(snapshot)
        || readCanonicalExtraJudgementFinal(snapshot) || readCanonicalExtraJudgementExit(snapshot));
    if (judgementWaitCommit && !coverageKind && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w04_turn_progress";
    const ganglieCommit = lastPermit?.operationKind === "f1.w11.ordinary_damage" && exactCommit
      && lastTerminalRow?.state === "committed" && Boolean(readCanonicalGanglieTarget(snapshot));
    if (coverageKind === "w04_turn_progress"
      && permits.at(-1)?.operationKind !== "f1.w04.transition"
      && permits.at(-1)?.operationKind !== "f1.w13.turn_end" && !discardOpenCommit
      && !judgementWaitCommit && !privateChoiceCommit && !dyingCommit && !turnCommit && !recoveryCommit && !ganglieCommit) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    if (coverageKind === "w05_play"
      && ((!["f1.w05.play", "f1.w05.yin_yang_choice"].includes(permits.at(-1)?.operationKind ?? "") && !recoveryCommit) || !hasCanonicalW05Snapshot(snapshot))) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }

    if (coverageKind === "w08_window_claim" && !pendingWindowAck && (!windowOwner || !claimedWindow || !exactCommit)
      || coverageKind === "w09_window_settle" && !sameSettledCoverage && !pendingWindowAck && (!windowOwner || !exactCommit)) {
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    }
    const needsCoverageWrite = captured.record.coveredThrough !== coverThrough
      || captured.record.coveredS !== control.scheduling_revision
      || captured.record.descriptor.kind !== coverageKind
      || captured.record.descriptor.schedulingRevision !== control.scheduling_revision
      || captured.record.descriptor.projectionRevision !== control.projection_revision;
    // Only an actual recovery exit may replace the ordinary coverage kind.
    // W05 can open a window and W09 can settle one without being a recovery.
    const recoveryExitCommit = recoveryCommit && (lastPermit?.operationKind === "f1.w06.recovery"
      || lastPermit?.operationKind === "f1.w06.paid_hand_loss_restore");
    const sameRecovery = previous.schedulingRevision === control.scheduling_revision
      && previous.projectionRevision === control.projection_revision;
    if (recoveryObligation || recoveryChoice) {
      const kind = recoveryObligation ? "w06_recovery" : "w06_recovery_choice";
      if (!recoveryCommit && !(previous.kind === kind && sameRecovery))
        return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
      coverageKind = kind;
    } else if (!windowRead && !turnContinue && !turnHandoff && recoveryExitCommit && !dyingObligation && !directDying && !dyingHandLoss
      && hasCanonicalW05Snapshot(snapshot)) coverageKind = "w05_play";
    else if (!windowRead && !turnContinue && !turnHandoff && recoveryExitCommit && !dyingObligation && !directDying && !dyingHandLoss
      && hasCanonicalW04Snapshot(snapshot)) coverageKind = "w04_turn_progress";
    else if (!windowRead && recoveryExitCommit && paidHandLoss) coverageKind = "w05_paid_hand_loss";
    else if (!windowRead && !turnContinue && !turnHandoff && recoveryExitCommit && !dyingObligation && !directDying)
      return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    // Retain the exact committed payment identity across ACK reclamation. The
    // public projection still revalidates the suspended window and owner.
    const oathPaymentWitness = oathLossProof && exactCommit && lastPermit && lastTerminalRow?.state === "committed"
      && lastTerminalRow.roomUuid === identity.roomId && lastPermit.roomUuid === identity.roomId
      && lastTerminalRow.sequence === lastPermit.sequence && lastPermit.sequence === coverThrough
      && lastTerminalRow.mutationId === lastPermit.mutationId && lastTerminalRow.intentDigest === lastPermit.intentDigest
      && lastTerminalRow.operationKind === lastPermit.operationKind && lastTerminalRow.effectId === `f1:${lastPermit.mutationId}`
      && (oathLossProof.lost.kind === "Oath" && lastPermit.operationKind === "f1.w05.play"
        || oathLossProof.lost.kind === "Negation" && lastPermit.operationKind === "f1.w09.window_settle" && oathSettlementCommit)
      ? { originEventId: oathLossProof.paidEventId,
        operationKind: lastPermit.operationKind as "f1.w05.play" | "f1.w09.window_settle",
        sequence: lastPermit.sequence, mutationId: lastPermit.mutationId, intentDigest: lastPermit.intentDigest }
      : undefined;
    // The W09 choice can restore an Oath window only from the exact covered
    // payment. Retain both committed tuples before ACK reclaims their rows.
    const priorOathPayment = previous.oathPayment;
    const oathResultWitness = oathResult && windowRead?.kind === "negation"
      && windowRead.windowId === oathResult.windowId && previous.kind === "w05_paid_hand_loss"
      && priorOathPayment && priorOathPayment.originEventId === oathResult.paymentEventId
      && priorOathPayment.sequence === captured.record.coveredThrough
      && lastPermit?.operationKind === "f1.w09.private_choice" && exactCommit
      && lastTerminalRow?.state === "committed" && lastPermit.roomUuid === identity.roomId
      && lastTerminalRow.roomUuid === identity.roomId && lastTerminalRow.sequence === lastPermit.sequence
      && lastTerminalRow.mutationId === lastPermit.mutationId && lastTerminalRow.intentDigest === lastPermit.intentDigest
      && lastTerminalRow.operationKind === lastPermit.operationKind && lastTerminalRow.effectId === `f1:${lastPermit.mutationId}`
      && lastPermit.sequence === priorOathPayment.sequence + 1 && coverThrough === lastPermit.sequence
      && control.scheduling_revision === previous.schedulingRevision + 1
      && control.projection_revision === previous.projectionRevision + 1
      ? { payment: priorOathPayment, resultEventId: oathResult.resultEventId, windowId: oathResult.windowId,
        sequence: lastPermit.sequence, mutationId: lastPermit.mutationId, intentDigest: lastPermit.intentDigest }
      : undefined;
    // Retain the actual W13 tuple before ACK reclaims its permit. Only the
    // target-owned Dauntless equipment choice can carry this witness.
    const dauntlessCost = coverageKind === "w13_turn_reaction" ? readCanonicalDauntlessCostOrigin(snapshot) : null;
    const priorTurnEndCost = previous.kind === "w13_turn_reaction" && sameTurnRevision ? previous.turnEndCost : undefined;
    const retainedTurnEndCost = dauntlessCost && priorTurnEndCost && priorTurnEndCost.sequence === coverThrough
      && priorTurnEndCost.originEventId === dauntlessCost.originEventId
      && priorTurnEndCost.rootResolutionId === dauntlessCost.rootResolutionId
      && priorTurnEndCost.triggerNoticeEventId === dauntlessCost.triggerNoticeEventId
      && priorTurnEndCost.sourceId === dauntlessCost.sourceId && priorTurnEndCost.targetId === dauntlessCost.targetId
      && priorTurnEndCost.turnEpoch === snapshot.room.turn_epoch && priorTurnEndCost.turnSeat === snapshot.room.turn_seat
      ? priorTurnEndCost : undefined;
    const turnEndCostWitness = dauntlessCost && exactCommit && lastPermit?.operationKind === "f1.w13.turn_reaction"
      && lastTerminalRow?.state === "committed" && lastPermit.roomUuid === identity.roomId
      && lastTerminalRow.roomUuid === identity.roomId && lastTerminalRow.sequence === lastPermit.sequence
      && lastTerminalRow.mutationId === lastPermit.mutationId && lastTerminalRow.intentDigest === lastPermit.intentDigest
      && lastTerminalRow.operationKind === lastPermit.operationKind && lastTerminalRow.effectId === `f1:${lastPermit.mutationId}`
      && lastPermit.sequence === coverThrough
      ? { originEventId: dauntlessCost.originEventId, rootResolutionId: dauntlessCost.rootResolutionId,
        triggerNoticeEventId: dauntlessCost.triggerNoticeEventId, sourceId: dauntlessCost.sourceId, targetId: dauntlessCost.targetId,
        turnEpoch: snapshot.room.turn_epoch, turnSeat: snapshot.room.turn_seat!, sequence: lastPermit.sequence,
        mutationId: lastPermit.mutationId, intentDigest: lastPermit.intentDigest } : retainedTurnEndCost;
    if (dauntlessCost && !turnEndCostWitness) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
    const provenCoverageKind = coverageKind;
    if (!provenCoverageKind) return { summary: await this.canonicalPermitSummary(identity, true), status: 503 };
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
          descriptor: { kind: provenCoverageKind, schedulingRevision: control.scheduling_revision,
            projectionRevision: control.projection_revision,
            ...(provenCoverageKind === "w05_paid_hand_loss" && oathPaymentWitness ? { oathPayment: oathPaymentWitness } : {}),
            ...(provenCoverageKind === "w07_response_window" && oathResultWitness ? { oathResult: oathResultWitness } : {}),
            ...(provenCoverageKind === "w13_turn_reaction" && turnEndCostWitness ? { turnEndCost: turnEndCostWitness } : {}) },
          ackPending, recoveryDue: ackPending ? this.now() + CANONICAL_PERMIT_RECOVERY_MS[0] : null };
        if (provenCoverageKind === "w13_turn_reaction" || turnContinue) {
          const t = current.serverTransport;
          if (t.state === "running" && !(turnContinueOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(turnContinueOwner))
            && !(turnResumeCommit && dyingOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(dyingOwner))
            && !(turnResumeCommit && recoveryOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(recoveryOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (turnContinue) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(turnContinue)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: turnContinue, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (!turnContinue && (provenCoverageKind === "w13_turn_handoff" || turnOwner && turnCommit)) {
          const t = current.serverTransport;
          if (t.state === "running" && !(turnOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(turnOwner))
            && !(turnResumeCommit && dyingOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(dyingOwner))
            && !(turnResumeCommit && recoveryOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(recoveryOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (turnHandoff && deadHandoff && ackPending) {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          } else if (turnHandoff) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(turnHandoff)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: turnHandoff,
                dueAt: turnHandoff.stage === "waiting" ? turnHandoff.deadline : this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (provenCoverageKind === "w05_paid_hand_loss" && lastPermit?.operationKind === "f1.w09.window_settle") {
          const t = current.serverTransport;
          if (!oathSettlementCommit || !windowOwner || t.state !== "running"
            || JSON.stringify(t.run?.descriptor) !== JSON.stringify(windowOwner)
            || JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(windowOwner)) return null;
          // No wake is scheduled while the real Second Wind choice is pending.
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration };
        }
        if (provenCoverageKind === "w07_response_window" && windowRead && readCanonicalDyingWindow(snapshot)
          && dyingOwner && dyingCommit) {
          const t = current.serverTransport;
          if (t.state !== "running" || JSON.stringify(t.run?.descriptor) !== JSON.stringify(dyingOwner)) return null;
          const descriptor: CanonicalWindowTransportDescriptor = { kind: "server_window", operation: "claim",
            roomUuid: identity.roomId, turnEpoch: snapshot.room.turn_epoch, turnSeat: snapshot.room.turn_seat!,
            windowKind: "shared", windowId: windowRead.windowId, claimId: this.uuid(),
            observedS: control.scheduling_revision, observedP: control.projection_revision,
            deadlineAt: windowRead.deadlineAt, leaseUntil: null, earlyCause: null };
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor,
              dueAt: windowRead.allSubmitted ? this.now() : windowRead.deadlineAt } };
        } else if (provenCoverageKind === "w07_response_window" || provenCoverageKind === "w08_window_claim" || provenCoverageKind === "w09_window_settle") {
          const t = current.serverTransport;
          const old = t.nextWake?.descriptor;
          const d = old?.kind === "server_window" ? old : null;
          const retire = () => ({ ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration });
          if (provenCoverageKind === "w08_window_claim") {
            if (!d || d.operation !== "claim" || t.state !== "running" || !claimedWindow
              || d.windowId !== windowOwner?.windowId || d.claimId !== windowOwner.claimId) return null;
            next.serverTransport = { ...retire(), state: "scheduled", nextWake: { dueAt: this.now(), descriptor: {
              ...d, operation: "settle", observedS: control.scheduling_revision, observedP: control.projection_revision,
              leaseUntil: claimedWindow.leaseUntil, earlyCause: null } } };
          } else {
            if (t.state === "running" && (provenCoverageKind !== "w09_window_settle" || !d || d.operation !== "settle"
              || d.claimId !== windowOwner?.claimId || d.windowId !== windowOwner.windowId)) return null;
            if (t.state !== "idle" && !d) return null;
            if (windowRead) {
              const priorCause = d?.operation === "claim" && d.windowId === windowRead.windowId
                && d.observedS === control.scheduling_revision && d.observedP === control.projection_revision ? d.earlyCause : null;
              const lastEntry = current.entries.find(entry => entry.permit.sequence === lastPermit?.sequence);
              const explicit = windowRead.kind === "negation" && windowRead.allSubmitted
                && lastEntry?.earlyNegationWindowId === windowRead.windowId && lastPermit?.operationKind === "f1.test.w07.negation_submission"
                && (lastTerminalRow?.state === "committed" || lastTerminalRow?.state === "no_effect" && lastTerminalRow.reason === "identical");
              const cause = explicit && lastPermit ? { sequence: lastPermit.sequence, mutationId: lastPermit.mutationId,
                intentDigest: lastPermit.intentDigest } : priorCause;
              const ready = windowRead.allSubmitted && (windowRead.kind === "shared" || cause !== null);
              const descriptor: CanonicalWindowTransportDescriptor = { kind: "server_window", operation: "claim", roomUuid: identity.roomId,
                turnEpoch: snapshot.room.turn_epoch, turnSeat: snapshot.room.turn_seat!, windowKind: windowRead.kind,
                windowId: windowRead.windowId, claimId: d?.operation === "claim" && d.windowId === windowRead.windowId ? d.claimId : this.uuid(),
                observedS: control.scheduling_revision, observedP: control.projection_revision, deadlineAt: windowRead.deadlineAt,
                leaseUntil: null, earlyCause: cause };
              next.serverTransport = { ...retire(), state: "scheduled", nextWake: { descriptor,
                dueAt: ready ? this.now() : windowRead.deadlineAt } };
            } else if (provenCoverageKind === "w09_window_settle") next.serverTransport = retire();
          }
        }
        if (provenCoverageKind === "w09_harvest_step" && harvestOwner && !retryUncommittedHarvest) {
          const t = current.serverTransport;
          if (t.state !== "running" || !t.run || JSON.stringify(t.run.descriptor) !== JSON.stringify(harvestOwner)
            || !exactCommit || lastPermit?.operationKind !== "f1.w09.harvest_step"
            || control.scheduling_revision !== harvestOwner.observedS + 1
            || control.projection_revision !== harvestOwner.observedP + 1) return null;
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration };
        }
        if (retryUncommittedHarvest && harvestObligation && !harvestAlreadyScheduled) {
          const t = current.serverTransport;
          if (t.state !== "running" || t.run?.token !== recoveryToken || !t.nextWake
            || JSON.stringify(t.nextWake.descriptor) !== JSON.stringify(harvestObligation)
            || current.confirmedAckThrough !== current.coveredThrough
            || lastPermit?.sequence !== current.confirmedAckThrough + 1 || lastPermit.sequence !== current.allocatedHigh) return null;
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: harvestObligation,
              dueAt: harvestObligation.completeAt } };
        }
        if ((provenCoverageKind === "w09_window_settle" || provenCoverageKind === "w09_harvest_step") && harvestObligation) {
          const t = next.serverTransport;
          if (t.state !== "idle" && t.state !== "scheduled") return null;
          if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(harvestObligation)) return null;
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration, state: "scheduled",
            nextWake: { descriptor: harvestObligation, dueAt: harvestObligation.completeAt } };
        }
        if (retryUncommittedResume && !retryAlreadyScheduled) {
          const transport = current.serverTransport;
          if (!transport || transport.state !== "running" || transport.run?.token !== recoveryToken
            || !transport.nextWake || !resumeObligation
            || JSON.stringify(transport.nextWake.descriptor) !== JSON.stringify(resumeObligation)
            || current.confirmedAckThrough !== current.coveredThrough
            || lastPermit?.sequence !== current.confirmedAckThrough + 1
            || lastPermit.sequence !== current.allocatedHigh
            || control.scheduling_revision !== resumeObligation.observedS
            || control.projection_revision !== resumeObligation.observedP) return null;
          next.serverTransport = { ...initialCanonicalServerTransport(),
            transportGeneration: transport.transportGeneration, retiredGeneration: transport.transportGeneration,
            state: "scheduled", nextWake: { ...transport.nextWake, dueAt: this.now() } };
        }
        if (retryUncommittedJudgement && !judgementAlreadyScheduled) {
          const t = current.serverTransport;
          if (t.state !== "running" || t.run?.token !== recoveryToken || !t.nextWake || !judgementObligation
            || JSON.stringify(t.nextWake.descriptor) !== JSON.stringify(judgementObligation)
            || current.confirmedAckThrough !== current.coveredThrough || lastPermit?.sequence !== current.confirmedAckThrough + 1
            || lastPermit.sequence !== current.allocatedHigh || control.scheduling_revision !== judgementObligation.observedS
            || control.projection_revision !== judgementObligation.observedP) return null;
          next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
            retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { ...t.nextWake, dueAt: this.now() } };
        }
        if (coverageKind === "w06_phase_resume" && resumeObligation && lastPermit?.operationKind === "f1.w06.paid_hand_loss_restore") {
          const transport = current.serverTransport;
          if (transport.state !== "idle" && transport.state !== "scheduled") return null;
          next.serverTransport = { ...transport, state: "scheduled", nextWake: {
            descriptor: resumeObligation, dueAt: this.now() } };
        }
        if (!turnContinue && !turnHandoff && (provenCoverageKind === "w06_recovery" || recoveryOwner && recoveryCommit
          || provenCoverageKind === "w06_recovery_choice" && recoveryCommit)) {
          const t = current.serverTransport;
          if (t.state === "running" && !(recoveryOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(recoveryOwner))
            && !(windowOwner?.operation === "settle" && JSON.stringify(t.run?.descriptor) === JSON.stringify(windowOwner))
            && !(dyingOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(dyingOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (recoveryObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(recoveryObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: recoveryObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (!turnContinue && !turnHandoff && (provenCoverageKind === "w12_checkpoint" || dyingOwner && dyingCommit
          || dyingHandLoss && dyingCommit)) {
          const t = current.serverTransport;
          if (t.state === "running" && !(dyingOwner && JSON.stringify(t.run?.descriptor) === JSON.stringify(dyingOwner))
            && !(dyingWindowSettle && JSON.stringify(t.run?.descriptor) === JSON.stringify(windowOwner))
            && !(dyingRecoveryCommit && dyingObligation && recoveryOwner
              && JSON.stringify(t.run?.descriptor) === JSON.stringify(recoveryOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (dyingObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(dyingObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: dyingObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (provenCoverageKind === "w11_kirin_checkpoint" || provenCoverageKind === "w11_damage" && kirinOwner) {
          const t = current.serverTransport;
          const d = t.run?.descriptor;
          if (t.state === "running" && (!d || d.kind !== "server_immediate" || d.operation !== "kirin_resume"
            || !kirinOwner || JSON.stringify(d) !== JSON.stringify(kirinOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (kirinObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(kirinObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: kirinObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (provenCoverageKind === "w11_axe_checkpoint" || provenCoverageKind === "w11_damage" && axeOwner) {
          const t = current.serverTransport;
          const d = t.run?.descriptor;
          if (t.state === "running" && (!d || d.kind !== "server_immediate" || d.operation !== "axe_resume"
            || !axeOwner || JSON.stringify(d) !== JSON.stringify(axeOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (axeObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(axeObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: axeObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (provenCoverageKind === "w11_frost_checkpoint" || provenCoverageKind === "w11_damage" && frostOwner) {
          const t = current.serverTransport;
          const d = t.run?.descriptor;
          if (t.state === "running" && (!d || d.kind !== "server_immediate" || d.operation !== "frost_sword_resume"
            || !frostOwner || JSON.stringify(d) !== JSON.stringify(frostOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (frostObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(frostObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: frostObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
        if (provenCoverageKind === "w10_judgement_checkpoint" && !retryUncommittedJudgement) {
          const t = current.serverTransport;
          const d = t.run?.descriptor;
          if (t.state === "running" && (!d || d.kind !== "server_immediate" || d.operation !== "judgement_checkpoint"
            || !judgementOwner || JSON.stringify(d) !== JSON.stringify(judgementOwner))) return null;
          if (t.state !== "idle" && t.state !== "running" && t.state !== "scheduled") return null;
          if (judgementObligation) {
            if (t.state === "scheduled" && JSON.stringify(t.nextWake?.descriptor) !== JSON.stringify(judgementObligation)) return null;
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration, state: "scheduled", nextWake: { descriptor: judgementObligation, dueAt: this.now() } };
          } else if (t.state === "running") {
            next.serverTransport = { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
              retiredGeneration: t.transportGeneration };
          }
        }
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

    if (this.env.WTK_TEST_CAPABILITIES === "1" && permits.at(-1)?.operationKind === "f1.w06.paid_hand_loss_restore") {
      const stopped = await this.serialized(async () => {
        const state = await this.state.storage.get<string>(TEST_W06_COVERAGE_STOP_KEY);
        if (state === "committed") return this.localW06CoverageStopped;
        if (state !== "armed") return false;
        await this.state.storage.put(TEST_W06_COVERAGE_STOP_KEY, "committed");
        this.localW06CoverageStopped = true;
        return true;
      });
      if (stopped) return { summary: await this.canonicalPermitSummary(identity), status: 503 };
    }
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
      const deadTransport = deadHandoff ? afterDeadHandoffAck(current) : null;
      if (deadHandoff && !deadTransport) return null;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        confirmedAckThrough: ack.through, entries: current.entries.filter((entry) => entry.permit.sequence > ack.through),
        ackPending: null, recoveryDue: null, failures: 0, ...(deadTransport ? { serverTransport: deadTransport } : {}) };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return canonicalPermitRuntimeSummary(next, await this.state.storage.getAlarm());
    });
    return finalized ? { summary: finalized, status: 200 } : { summary: await this.canonicalPermitSummary(identity), status: 409 };
  }

  private async updateCanonicalServerTransport(identity: BotRoomIdentity,
    change: (record: StoredCanonicalPermitState, transport: CanonicalServerTransport) => CanonicalServerTransport | null) {
    return await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!current || current.blocked || current.initState !== "ready" || !current.serverTransport) return null;
      const transport = change(current, current.serverTransport);
      if (!transport) return null;
      const next: StoredCanonicalPermitState = { ...current, generation: current.generation + 1,
        serverTransport: transport, ...(transport.state === "blocked" ? { blocked: true, initState: "blocked" } as const : {}) };
      await this.persistCanonicalPermit(next, await this.load(identity));
      return next;
    });
  }

  private async issueCanonicalServerWake(identity: BotRoomIdentity) {
    let shouldSend = false;
    const issued = await this.updateCanonicalServerTransport(identity, (record, t) => {
      if (record.ackPending || record.confirmedAckThrough !== record.coveredThrough) return null;
      const advance = advanceCanonicalTransport(t, this.now(), () => this.uuid());
      if (!advance) return null;
      shouldSend = advance.send;
      return advance.transport;
    });
    const t = issued?.serverTransport;
    if (!shouldSend || !t || t.state !== "issued" || !t.ticketId || !t.issuedCoveredS || !t.ticketKind) return;
    const ticket: CanonicalTransportTicket = { version: 3, ...identity, generation: t.transportGeneration,
      ticketId: t.ticketId, ordinal: t.sendAttempts.length, coveredS: t.issuedCoveredS, kind: t.ticketKind };
    // Recheck the durable owner after the state/alarm write and before the external call.
    const current = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const active = record?.serverTransport;
      return Boolean(record && !record.blocked && active?.state === "issued" && active.transportGeneration === ticket.generation
        && active.ticketId === ticket.ticketId && active.ticketKind === ticket.kind && active.issuedCoveredS === ticket.coveredS
        && active.sendAttempts[ticket.ordinal - 1]?.outcome === "pending" && active.sendAttempts.length === ticket.ordinal);
    });
    if (!current) return;
    let outcome: "accepted" | "rejected" | "unknown" = "accepted";
    try { await this.env.BOT_CONTINUATIONS.send(ticket); }
    catch (error) { outcome = definiteQueueSendRejection(error) ? "rejected" : "unknown"; }
    const completedAt = this.now();
    await this.updateCanonicalServerTransport(identity, (_record, current) =>
      recordCanonicalSendResult(current, ticket, completedAt, outcome));
  }

  private async claimCanonicalServerWake(identity: BotRoomIdentity, ticket: CanonicalServerTicket) {
    const captured = await this.serialized(async () =>
      canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
    if (!captured) return { disposition: "retry" as const };
    const snapshot = await this.canonicalPermitSnapshot(identity);
    if (snapshot.kind !== "snapshot" || snapshot.snapshot.protocol.kind !== "protected") return { disposition: "retry" as const };
    const obligation = ticket.kind === "server"
      ? (await classifyCanonicalTurnContinue(snapshot.snapshot)) ?? (await classifyCanonicalTurnHandoff(snapshot.snapshot)) ?? (await classifyCanonicalRecovery(snapshot.snapshot)) ?? (await classifyCanonicalDying(snapshot.snapshot)) ?? (await classifyPaidPhaseResume(snapshot.snapshot)) ?? (await classifyCanonicalJudgementCheckpoint(snapshot.snapshot)) ?? (await classifyCanonicalKirinResume(snapshot.snapshot)) ?? (await classifyCanonicalHarvestCompletion(snapshot.snapshot)) ?? (await classifyCanonicalAxeResume(snapshot.snapshot)) ?? (await classifyCanonicalFrostSwordResume(snapshot.snapshot)) : null;
    const control = snapshot.snapshot.protocol.control;
    const result: { disposition: "retry" | "covered" | "granted" } = { disposition: "retry" };
    const claimed = await this.updateCanonicalServerTransport(identity, (record, t) => {
      // The snapshot was read outside the serializer. Never grant against a changed F1 owner.
      if (record.generation !== captured.generation || record.ackPending
        || record.coveredS !== control.scheduling_revision || record.confirmedAckThrough !== control.acked_through
        || record.coveredThrough !== record.confirmedAckThrough || record.allocatedHigh !== record.confirmedAckThrough
        || snapshot.snapshot.work.length || snapshot.snapshot.scheduler || snapshot.snapshot.scratchCount) return null;
      if (ticket.generation <= t.retiredGeneration && t.state !== "blocked") {
        const covered = t.state === "idle" ? record.descriptor.kind !== "w06_phase_resume"
          : t.nextWake?.descriptor.observedS === record.coveredS;
        if (covered) result.disposition = "covered";
        return null;
      }
      if (t.state !== "issued" || t.transportGeneration !== ticket.generation || t.ticketId !== ticket.ticketId
        || t.issuedCoveredS !== ticket.coveredS || t.ticketKind !== ticket.kind || !t.nextWake
        || (t.nextWake.descriptor.kind === "server_window"
          ? !matchesCanonicalWindowWake(snapshot.snapshot, t.nextWake.descriptor, this.now())
          : !obligation || JSON.stringify(obligation) !== JSON.stringify(t.nextWake.descriptor))
        || control.scheduling_revision !== ticket.coveredS || t.nextWake.dueAt > this.now()
        || !t.sendAttempts.some((a) => a.ordinal === ticket.ordinal && a.outcome !== "rejected")) return null;
      const now = this.now();
      result.disposition = "granted";
      return { ...t, state: "running", retryDue: null, finalGraceUntil: null,
        run: { token: this.uuid(), claimedAt: now, watchdogAt: now + 60_000, descriptor: t.nextWake.descriptor,
          claimedOrdinal: ticket.ordinal, issuedS: ticket.coveredS } };
    });
    if (result.disposition === "covered") return { disposition: "covered" as const };
    if (!claimed || !claimed.serverTransport?.run) return { disposition: "retry" as const };
    return { disposition: "granted" as const, token: claimed.serverTransport.run.token };
  }

  private async runCanonicalWindowWake(identity: BotRoomIdentity, token: string, descriptor: CanonicalWindowTransportDescriptor) {
    const active = await this.serialized(async () => canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
    const t = active?.serverTransport, run = t?.run;
    if (!active || t?.state !== "running" || !run || run.token !== token
      || JSON.stringify(run.descriptor) !== JSON.stringify(descriptor)) return false;
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const entry = active.entries.find(e => e.permit.sequence === active.confirmedAckThrough + 1);
    const expectedKind = descriptor.operation === "claim" ? "f1.w08.window_claim" : "f1.w09.window_settle";
    const matches = (row: CanonicalPermitRow, permit: CanonicalPermit) => row.roomUuid === permit.roomUuid
      && row.sequence === permit.sequence && row.mutationId === permit.mutationId
      && row.intentDigest === permit.intentDigest && row.operationKind === permit.operationKind && row.operationKind === expectedKind;
    if (entry) {
      if (entry.permit.operationKind !== expectedKind) return false;
      const receipt = await store.lookup(identity.roomId, entry.permit.sequence);
      if (receipt.kind === "permit" && matches(receipt.permit, entry.permit) && receipt.permit.state === "committed") {
        if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
        return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
      }
      if (receipt.kind !== "missing_permit" && (receipt.kind !== "permit" || !matches(receipt.permit, entry.permit) || receipt.permit.state !== "registered")) return false;
    }
    if (!matchesCanonicalWindowWake(read.snapshot, descriptor, this.now())) return false;
    const input = descriptor.operation === "claim"
      ? buildCanonicalW08WindowClaim(read.snapshot, descriptor.windowId, descriptor.claimId, run.claimedAt)
      : descriptor.windowKind === "shared"
        ? await buildCanonicalW09SharedWindowSettleInput(read.snapshot, descriptor.windowId, descriptor.claimId, run.claimedAt)
        : await buildCanonicalW09NegationSettleInput(read.snapshot, descriptor.windowId, descriptor.claimId, run.claimedAt);
    if (!input) return false;
    let permit: CanonicalPermit;
    if (!entry) {
      const allocated = await this.allocateCanonicalPermit(identity, input);
      if (!allocated.result || allocated.result.permit.operationKind !== expectedKind) return false;
      permit = allocated.result.permit;
    } else {
      permit = entry.permit;
      const digest = await canonicalIntentDigest(read.snapshot, permit, input).catch(() => null);
      if (digest !== permit.intentDigest || entry.expiresAt <= this.now()) return false;
      const receipt = await store.lookup(identity.roomId, permit.sequence);
      if (receipt.kind === "missing_permit" && entry.disposition === "allocated") {
        await store.register(permit);
        const registered = await store.lookup(identity.roomId, permit.sequence);
        if (registered.kind !== "permit" || !matches(registered.permit, permit) || registered.permit.state !== "registered") return false;
      } else if (receipt.kind !== "permit" || !matches(receipt.permit, permit) || receipt.permit.state !== "registered") return false;
    }
    const stillOwned = await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return current?.serverTransport.state === "running" && current.serverTransport.run?.token === token
        && current.entries.some(e => e.permit.mutationId === permit.mutationId);
    });
    if (!stillOwned) return false;
    const fresh = await this.canonicalPermitSnapshot(identity);
    if (fresh.kind !== "snapshot" || !matchesCanonicalWindowWake(fresh.snapshot, descriptor, this.now())) return false;
    const applied = await executeRegisteredCanonicalOperation(store, permit, fresh.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || !matches(receipt.permit, permit) || receipt.permit.state !== "committed"
      || receipt.permit.committedS !== applied.outcome.s || receipt.permit.committedP !== applied.outcome.p
      || receipt.permit.effectId !== applied.outcome.effectId || receipt.permit.effectId !== "f1:" + permit.mutationId) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async retireCanonicalServerWake(identity: BotRoomIdentity, token: string) {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected" || !hasCanonicalW05Snapshot(read.snapshot)) return false;
    const control = read.snapshot.protocol.control;
    const retired = await this.updateCanonicalServerTransport(identity, (record, t) => {
      if (t.state !== "running" || t.run?.token !== token || record.ackPending
        || record.descriptor.kind !== "phase_resume_play" || record.coveredS !== control.scheduling_revision
        || record.confirmedAckThrough !== control.acked_through || !t.nextWake
        || control.scheduling_revision !== t.nextWake.descriptor.observedS + 1
        || record.coveredThrough !== record.confirmedAckThrough || read.snapshot.work.length || read.snapshot.scheduler) return null;
      return { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration,
        retiredGeneration: t.transportGeneration };
    });
    return Boolean(retired);
  }

  private async runCanonicalTurnContinueWake(identity: BotRoomIdentity, token: string, descriptor: TurnContinueObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalTurnContinue(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(record && record.serverTransport.state === "running" && record.serverTransport.run?.token === token
        && JSON.stringify(record.serverTransport.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalTurnReaction } = await import("../app/api/rooms/route");
    const actor = read.snapshot.players.find(p => p.id === descriptor.actorId && p.alive === 1);
    if (!actor) return false;
    const input = buildCanonicalTurnReaction(read.snapshot, { kind: "w13_turn_reaction", stage: "advance",
      actorId: actor.id, tokenHash: actor.token_hash, actionRevision: descriptor.actionRevision,
      seed: this.uuid(), now: this.now(), effectId: null, cardId: null });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w13.turn_reaction") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalTurnContinue(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed" || receipt.permit.roomUuid !== permit.roomUuid
      || receipt.permit.sequence !== permit.sequence || receipt.permit.mutationId !== permit.mutationId
      || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
      || receipt.permit.committedS !== applied.outcome.s || receipt.permit.committedP !== applied.outcome.p
      || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalTurnWake(identity: BotRoomIdentity, token: string, descriptor: TurnHandoffObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalTurnHandoff(read.snapshot)) !== JSON.stringify(descriptor)
      || descriptor.stage === "waiting" && this.now() < descriptor.deadline) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      return Boolean(record && !record.blocked && record.serverTransport?.state === "running"
        && record.serverTransport.run?.token === token && JSON.stringify(record.serverTransport.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalTurnHandoff } = await import("../app/api/rooms/route");
    const step = descriptor.stage === "checkpoint" ? "handoff_wait" : descriptor.stage === "waiting" ? "handoff_due" : "handoff_advance";
    const input = buildCanonicalTurnHandoff(read.snapshot, step, this.uuid(), this.now());
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== ("f1.w13." + step)) return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalTurnHandoff(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalDyingWake(identity: BotRoomIdentity, token: string, descriptor: DyingResumeObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalDying(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalDying } = await import("../app/api/rooms/route");
    const actor = read.snapshot.players.find(player => player.id === descriptor.actorId);
    if (!actor) return false;
    const input = buildCanonicalDying(read.snapshot, { kind: "w12_continue", stage: "continue", actorId: actor.id,
      tokenHash: actor.token_hash, actionRevision: descriptor.actionRevision, seed: this.uuid(), now: this.now(), providerId: null, cardId: null });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w12.continue") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalDying(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalRecoveryWake(identity: BotRoomIdentity, token: string, descriptor: RecoveryObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalRecovery(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const actor = read.snapshot.players.find(player => player.id === descriptor.actorId);
    if (!actor) return false;
    const { buildCanonicalRecovery } = await import("../app/api/rooms/route");
    const input = buildCanonicalRecovery(read.snapshot, { kind: "w06_recovery", stage: "advance", actorId: actor.id,
      tokenHash: actor.token_hash, actionRevision: descriptor.actionRevision, seed: this.uuid(), now: this.now(),
      effectId: null, targetId: null });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w06.recovery") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalRecovery(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed" || receipt.permit.roomUuid !== permit.roomUuid
      || receipt.permit.sequence !== permit.sequence || receipt.permit.mutationId !== permit.mutationId
      || receipt.permit.intentDigest !== permit.intentDigest || receipt.permit.operationKind !== permit.operationKind
      || receipt.permit.committedS !== applied.outcome.s || receipt.permit.committedP !== applied.outcome.p
      || receipt.permit.effectId !== applied.outcome.effectId || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalKirinWake(identity: BotRoomIdentity, token: string, descriptor: KirinResumeObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalKirinResume(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalKirin } = await import("../app/api/rooms/route");
    const actor = read.snapshot.players.find(player => player.id === descriptor.actorId);
    if (!actor) return false;
    const input = buildCanonicalKirin(read.snapshot, { stage: "resume", actorId: actor.id, tokenHash: actor.token_hash,
      actionRevision: descriptor.actionRevision, observedAtMs: this.now(), mountId: null,
      ids: { event: this.uuid(), notice: this.uuid(), finish: this.uuid(), checkpoint: this.uuid() } });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w11.kirin_resume") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalKirinResume(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalHarvestWake(identity: BotRoomIdentity, token: string, descriptor: HarvestCompletionObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || this.now() < descriptor.completeAt
      || JSON.stringify(await classifyCanonicalHarvestCompletion(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalHarvestStep } = await import("../app/api/rooms/route");
    const input = buildCanonicalHarvestStep(read.snapshot, "complete", descriptor.actorId, null, null,
      descriptor.checkpointId, this.now());
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== canonicalPermitOperationKind(input)) return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalHarvestCompletion(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalAxeWake(identity: BotRoomIdentity, token: string, descriptor: AxeResumeObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalAxeResume(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalAxe } = await import("../app/api/rooms/route");
    const actor = read.snapshot.players.find(player => player.id === descriptor.actorId);
    if (!actor) return false;
    const input = buildCanonicalAxe(read.snapshot, { stage: "resume", actorId: actor.id, tokenHash: actor.token_hash,
      actionRevision: descriptor.actionRevision, observedAtMs: this.now(), dodgeCardId: null, cardIds: null,
      ids: { event: this.uuid(), notice: this.uuid(), finish: this.uuid(), checkpoint: this.uuid() } });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w11.axe_resume") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalAxeResume(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalFrostSwordWake(identity: BotRoomIdentity, token: string, descriptor: FrostSwordResumeObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalFrostSwordResume(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalFrostSword } = await import("../app/api/rooms/route");
    const actor = read.snapshot.players.find(player => player.id === descriptor.actorId);
    if (!actor) return false;
    const input = buildCanonicalFrostSword(read.snapshot, { stage: "resume", actorId: actor.id, tokenHash: actor.token_hash,
      actionRevision: descriptor.actionRevision, observedAtMs: this.now(), cardKeys: null,
      ids: { event: this.uuid(), notice: this.uuid(), finish: this.uuid(), checkpoint: this.uuid() } });
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.w11.frost_resume") return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalFrostSwordResume(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalJudgementWake(identity: BotRoomIdentity, token: string, descriptor: JudgementCheckpointObligation): Promise<boolean> {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalJudgementCheckpoint(read.snapshot)) !== JSON.stringify(descriptor)) return false;
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && JSON.stringify(t.run.descriptor) === JSON.stringify(descriptor)
        && record.allocatedHigh === record.confirmedAckThrough && !record.ackPending);
    });
    if (!active) return false;
    const { buildCanonicalJudgementStep, buildCanonicalDying } = await import("../app/api/rooms/route");
    const cavalry = descriptor.stage === "cavalry_final" ? readCanonicalCavalryFinal(read.snapshot) : null;
    const input = cavalry?.task.result === "satisfied"
      ? buildCanonicalDying(read.snapshot, { kind: "w11_ordinary_damage", stage: "damage", actorId: cavalry.source.id,
        tokenHash: cavalry.source.token_hash, actionRevision: descriptor.actionRevision, seed: this.uuid(), now: this.now(),
        providerId: null, cardId: null })
      : buildCanonicalJudgementStep(read.snapshot);
    if (!input || (descriptor.stage === "cavalry_final" && cavalry?.task.result === "satisfied"
      ? input.kind !== "w11_ordinary_damage" : descriptor.stage === "choice_recorded"
        ? input.kind !== "w10_judgement_destination" : input.kind !== "w10_judgement_resume")) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== canonicalPermitOperationKind(input)) return false;
    const permit = allocated.result.permit;
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected"
      || JSON.stringify(await classifyCanonicalJudgementCheckpoint(before.snapshot)) !== JSON.stringify(descriptor)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    return (await this.coverAndAckCanonicalPermit(identity)).status < 400;
  }

  private async runCanonicalServerWake(identity: BotRoomIdentity, ticket: CanonicalServerTicket) {
    const claim = await this.claimCanonicalServerWake(identity, ticket);
    if (claim.disposition !== "granted") return claim.disposition === "covered";
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") return false;
    const running = await this.serialized(async () => canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
    const windowDescriptor = running?.serverTransport.run?.descriptor;
    if (windowDescriptor?.kind === "server_window") return this.runCanonicalWindowWake(identity, claim.token, windowDescriptor);
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "axe_resume") {
      return this.runCanonicalAxeWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "frost_sword_resume") {
      return this.runCanonicalFrostSwordWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "turn_end_continue") {
      return this.runCanonicalTurnContinueWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "turn_handoff") {
      return this.runCanonicalTurnWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "recovery_continue") {
      return this.runCanonicalRecoveryWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "dying_continue") {
      return this.runCanonicalDyingWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "kirin_resume") {
      return this.runCanonicalKirinWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "judgement_checkpoint") {
      return this.runCanonicalJudgementWake(identity, claim.token, windowDescriptor);
    }
    if (windowDescriptor?.kind === "server_immediate" && windowDescriptor.operation === "harvest_complete") {
      return this.runCanonicalHarvestWake(identity, claim.token, windowDescriptor);
    }
    const obligation = await classifyPaidPhaseResume(read.snapshot);
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === claim.token
        && t.transportGeneration === ticket.generation && t.ticketId === ticket.ticketId && t.nextWake && obligation
        && JSON.stringify(t.nextWake.descriptor) === JSON.stringify(obligation));
    });
    if (!active) return false;
    const input = bindCanonicalPhaseResume(read.snapshot);
    if (!input) return false;
    const allocated = await this.allocateCanonicalPermit(identity, input);
    if (!allocated.result || allocated.result.permit.operationKind !== "f1.phase_resume") return false;
    const permit = allocated.result.permit;
    if (this.env.WTK_TEST_CAPABILITIES === "1") {
      const stopped = await this.serialized(async () => {
        const fault = await this.state.storage.get<string>(TEST_PHASE_RESUME_STOP_KEY);
        if (fault !== "armed") return false;
        const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        const t = record?.serverTransport;
        if (!record || t?.state !== "running" || t.run?.token !== claim.token || t.ticketId !== ticket.ticketId
          || !record.entries.some((entry) => entry.permit.mutationId === permit.mutationId
            && entry.permit.sequence === permit.sequence && entry.disposition === "registered")) return false;
        await this.state.storage.put(TEST_PHASE_RESUME_STOP_KEY, "registered");
        return true;
      });
      // Trusted local fault seam: simulate loss of the continuation after its
      // durable claim and registered grant. The real Alarm owns recovery.
      if (stopped) return false;
    }
    const before = await this.canonicalPermitSnapshot(identity);
    if (before.kind !== "snapshot" || before.snapshot.protocol.kind !== "protected") return false;
    const current = await classifyPaidPhaseResume(before.snapshot);
    if (!current || JSON.stringify(current) !== JSON.stringify(obligation)) return false;
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    const applied = await executeRegisteredCanonicalOperation(store, permit, before.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return false;
    const receipt = await store.lookup(identity.roomId, permit.sequence);
    if (receipt.kind !== "permit" || receipt.permit.state !== "committed"
      || receipt.permit.roomUuid !== permit.roomUuid || receipt.permit.sequence !== permit.sequence
      || receipt.permit.mutationId !== permit.mutationId || receipt.permit.intentDigest !== permit.intentDigest
      || receipt.permit.operationKind !== permit.operationKind || receipt.permit.committedS !== applied.outcome.s
      || receipt.permit.committedP !== applied.outcome.p || receipt.permit.effectId !== applied.outcome.effectId
      || receipt.permit.effectId !== `f1:${permit.mutationId}`) return false;
    if ((await this.reconcileCanonicalPermit(identity)).status >= 400) return false;
    if ((await this.coverAndAckCanonicalPermit(identity)).status >= 400) return false;
    return await this.retireCanonicalServerWake(identity, claim.token);
  }

  private async recoverCanonicalServerWake(identity: BotRoomIdentity, token: string) {
    const block = async () => {
      await this.updateCanonicalServerTransport(identity, (_record, t) =>
        t.state === "running" && t.run?.token === token ? { ...t, state: "blocked" } : null);
    };
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") return block();
    const snapshot = read.snapshot;
    if (snapshot.protocol.kind !== "protected") return block();
    const control = snapshot.protocol.control;
    const captured = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return record && !record.blocked && t?.state === "running" && t.run?.token === token
        && t.nextWake && t.ticketId && t.run.issuedS === t.issuedCoveredS
        && t.run.claimedOrdinal >= 1 && t.run.claimedOrdinal <= t.sendAttempts.length
        && t.retiredGeneration < t.transportGeneration ? { record, wake: t.nextWake, generation: t.transportGeneration,
          ticketId: t.ticketId } : null;
    });
    if (!captured) return;
    const { record, wake } = captured;
    const sameRun = async () => await this.serialized(async () => {
      const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = current?.serverTransport;
      return Boolean(current && !current.blocked && t?.state === "running" && t.run?.token === token
        && t.transportGeneration === captured.generation && t.ticketId === captured.ticketId
        && JSON.stringify(t.nextWake) === JSON.stringify(wake));
    });
    const finish = async () => {
      if (!(await sameRun())) return;
      const current = await this.serialized(async () =>
        canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity));
      if (!current) return block();
      if (!current.ackPending && (await this.reconcileCanonicalPermit(identity)).status >= 400) return block();
      if (!(await sameRun())) return;
      if ((await this.coverAndAckCanonicalPermit(identity, token)).status >= 400) return block();
      if (await this.retireCanonicalServerWake(identity, token)) return;
      // The uncommitted path atomically retired this run and scheduled its successor
      // before acknowledging its sealed receipt.
      if (!(await sameRun())) return;
      return block();
    };
    const store = new CanonicalPermitStore(this.env.DB as D1Database);
    // A sealed, uncommitted attempt may already have been ACKed before a
    // later ticket crashes. The W06 source remains fixed; the next permit
    // follows the confirmed floor, never the original source sequence.
    if (wake.descriptor.kind === "server_window") {
      const ok = await this.runCanonicalWindowWake(identity, token, wake.descriptor);
      if (!ok && await sameRun()) return block();
      return;
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "turn_end_continue") {
      return this.runCanonicalTurnContinueWake(identity, token, wake.descriptor);
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "turn_handoff") {
      const descriptor = wake.descriptor;
      const kind = "f1.w13." + ({ checkpoint: "handoff_wait", waiting: "handoff_due", advancing: "handoff_advance" } as const)[descriptor.stage];
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === kind
        && entry.permit.operationKind === kind) {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalTurnHandoff(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "dying_continue") {
      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === "f1.w12.continue"
        && entry.permit.operationKind === "f1.w12.continue") {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalDying(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "kirin_resume") {
      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === "f1.w11.kirin_resume"
        && entry.permit.operationKind === "f1.w11.kirin_resume") {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalKirinResume(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "axe_resume") {
      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === "f1.w11.axe_resume"
        && entry.permit.operationKind === "f1.w11.axe_resume") {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalAxeResume(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "frost_sword_resume") {
      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === "f1.w11.frost_resume"
        && entry.permit.operationKind === "f1.w11.frost_resume") {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalFrostSwordResume(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate" && wake.descriptor.operation === "recovery_continue") {
      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && entry.permit.operationKind === "f1.w06.recovery" && observed.kind === "permit"
        && observed.permit.roomUuid === entry.permit.roomUuid && observed.permit.sequence === entry.permit.sequence
        && observed.permit.mutationId === entry.permit.mutationId && observed.permit.intentDigest === entry.permit.intentDigest
        && observed.permit.operationKind === entry.permit.operationKind) {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if (observed.permit.state === "registered" && entry.expiresAt <= this.now()
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(await classifyCanonicalRecovery(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: this.now() } } : null);
        return;
      }
      return block();
    }
    if (wake.descriptor.kind === "server_immediate"
      && (wake.descriptor.operation === "judgement_checkpoint" || wake.descriptor.operation === "harvest_complete")) {

      const descriptor = wake.descriptor;
      const sequence = record.confirmedAckThrough + 1;
      const entry = record.entries.find(candidate => candidate.permit.sequence === sequence);
      const observed = await store.lookup(identity.roomId, sequence);
      if (!(await sameRun())) return;
      if (entry && observed.kind === "permit" && observed.permit.roomUuid === entry.permit.roomUuid
        && observed.permit.sequence === entry.permit.sequence && observed.permit.mutationId === entry.permit.mutationId
        && observed.permit.intentDigest === entry.permit.intentDigest && observed.permit.operationKind === entry.permit.operationKind
        && (descriptor.operation === "harvest_complete" ? entry.permit.operationKind === "f1.w09.harvest_step"
          : entry.permit.operationKind === "f1.w10.judgement_destination" || entry.permit.operationKind === "f1.w10.judgement_resume")) {
        if (observed.permit.state === "committed" && observed.permit.committedS === descriptor.observedS + 1
          && observed.permit.committedP === descriptor.observedP + 1
          && control.scheduling_revision === observed.permit.committedS && control.projection_revision === observed.permit.committedP) return finish();
        if ((observed.permit.state === "registered" && entry.expiresAt <= this.now())
          || observed.permit.state === "sealed_uncommitted") return finish();
        return block();
      }
      if (entry && observed.kind === "missing_permit" && entry.expiresAt <= this.now()) return finish();
      if (!entry && observed.kind === "missing_permit" && !record.ackPending
        && record.allocatedHigh === record.confirmedAckThrough && record.coveredThrough === record.confirmedAckThrough
        && JSON.stringify(descriptor.operation === "harvest_complete" ? await classifyCanonicalHarvestCompletion(snapshot)
          : await classifyCanonicalJudgementCheckpoint(snapshot)) === JSON.stringify(descriptor)) {
        await this.updateCanonicalServerTransport(identity, (current, t) => t.state === "running" && t.run?.token === token
          && current.allocatedHigh === current.confirmedAckThrough && !current.ackPending
          ? { ...initialCanonicalServerTransport(), transportGeneration: t.transportGeneration, retiredGeneration: t.transportGeneration,
            state: "scheduled", nextWake: { descriptor, dueAt: descriptor.operation === "harvest_complete"
              ? descriptor.completeAt : this.now() } } : null);
        return;
      }
      return block();
    }
    if (!wake || wake.descriptor.kind !== "server_immediate" || wake.descriptor.operation !== "phase_resume") return block();
    const descriptor = wake.descriptor;
    if (record.coveredS < descriptor.observedS || record.confirmedAckThrough > record.coveredThrough) return block();
    const sequence = record.confirmedAckThrough + 1;
    const entry = record.entries.find((candidate) => candidate.permit.sequence === sequence);
    const observed = await store.lookup(identity.roomId, sequence);
    if (!(await sameRun())) return;
    const exact = entry && observed.kind === "permit"
      && observed.permit.roomUuid === entry.permit.roomUuid && observed.permit.sequence === entry.permit.sequence
      && observed.permit.mutationId === entry.permit.mutationId && observed.permit.intentDigest === entry.permit.intentDigest
      && observed.permit.operationKind === entry.permit.operationKind && entry.permit.operationKind === "f1.phase_resume";
    // A committed receipt, including one whose response was lost, may only be reconciled.
    if (exact && observed.permit.state === "committed") {
      if (!hasCanonicalW05Snapshot(snapshot) || snapshot.room.phase !== descriptor.phase
        || snapshot.room.turn_epoch !== descriptor.turnEpoch || snapshot.room.turn_seat !== descriptor.turnSeat
        || observed.permit.committedS !== descriptor.observedS + 1
        || observed.permit.committedP !== descriptor.observedP + 1
        || control.scheduling_revision !== observed.permit.committedS
        || control.projection_revision !== observed.permit.committedP) return block();
      return finish();
    }
    // A lost ACK response can reclaim the committed receipt while its durable
    // ACK intent still owns it. Confirm that intent, never execute again.
    if (observed.kind === "missing_permit" && record.ackPending?.through === sequence
      && control.acked_through === sequence && record.descriptor.kind === "phase_resume_play"
      && control.scheduling_revision === descriptor.observedS + 1
      && control.projection_revision === descriptor.observedP + 1
      && hasCanonicalW05Snapshot(snapshot) && snapshot.room.phase === descriptor.phase
      && snapshot.room.turn_epoch === descriptor.turnEpoch && snapshot.room.turn_seat === descriptor.turnSeat) {
      return finish();
    }
    // A previously covered/ACKed commit can have had its receipt reclaimed.
    if (observed.kind === "missing_permit" && !entry && record.descriptor.kind === "phase_resume_play"
      && record.confirmedAckThrough > 0 && control.acked_through === record.confirmedAckThrough
      && record.coveredThrough === record.confirmedAckThrough && record.allocatedHigh === record.confirmedAckThrough
      && control.scheduling_revision === descriptor.observedS + 1
      && control.projection_revision === descriptor.observedP + 1
      && hasCanonicalW05Snapshot(snapshot) && snapshot.room.phase === descriptor.phase
      && snapshot.room.turn_epoch === descriptor.turnEpoch && snapshot.room.turn_seat === descriptor.turnSeat) {
      await this.retireCanonicalServerWake(identity, token);
      return;
    }
    const obligation = await classifyPaidPhaseResume(snapshot);
    const input = bindCanonicalPhaseResume(snapshot);
    if (!obligation || !input || JSON.stringify(obligation) !== JSON.stringify(wake.descriptor)
      || control.scheduling_revision !== descriptor.observedS
      || control.projection_revision !== descriptor.observedP || snapshot.scratchCount !== 0
      || record.coveredThrough !== record.confirmedAckThrough
      || record.ackPending || record.allocatedHigh !== (entry ? sequence : record.confirmedAckThrough)
      || record.entries.length !== (entry ? 1 : 0)) return block();
    if (!entry) {
      if (observed.kind !== "missing_permit" || control.reserved_high !== record.confirmedAckThrough
        || control.sealed_through !== record.confirmedAckThrough || control.acked_through !== record.confirmedAckThrough) return block();
      const allocated = await this.allocateCanonicalPermit(identity, input);
      if (!allocated.result || allocated.result.permit.operationKind !== "f1.phase_resume") return block();
      return this.applyCanonicalServerResume(identity, token, descriptor, allocated.result.permit, finish, block);
    }
    if (entry.permit.operationKind !== "f1.phase_resume") return block();
    if (exact && observed.permit.state === "sealed_uncommitted" || entry.expiresAt <= this.now()) return finish();
    if (observed.kind !== "missing_permit" && (!exact || observed.permit.state !== "registered")) return block();
    const digest = await canonicalIntentDigest(snapshot, entry.permit, input).catch(() => null);
    const compiled = digest === entry.permit.intentDigest ? await compileCanonicalPlan(snapshot, entry.permit, input) : null;
    if (!compiled || compiled.kind !== "plan" || !(await sameRun())) return block();
    if (observed.kind === "missing_permit") {
      if (control.reserved_high !== record.confirmedAckThrough || entry.disposition !== "allocated") return block();
      await store.register(entry.permit);
    }
    const registered = await store.lookup(identity.roomId, sequence);
    if (!(await sameRun())) return;
    if (registered.kind !== "permit" || registered.permit.state !== "registered"
      || registered.permit.roomUuid !== entry.permit.roomUuid || registered.permit.sequence !== sequence
      || registered.permit.mutationId !== entry.permit.mutationId
      || registered.permit.intentDigest !== entry.permit.intentDigest
      || registered.permit.operationKind !== entry.permit.operationKind) return block();
    if (entry.disposition === "allocated") {
      const granted = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        const t = current?.serverTransport;
        if (!current || current.blocked || t?.state !== "running" || t.run?.token !== token
          || t.transportGeneration !== captured.generation || t.ticketId !== captured.ticketId) return false;
        const index = current.entries.findIndex((candidate) => candidate.permit.sequence === sequence
          && candidate.permit.mutationId === entry.permit.mutationId
          && candidate.permit.intentDigest === entry.permit.intentDigest && candidate.disposition === "allocated");
        if (index < 0) return false;
        const entries = [...current.entries];
        entries[index] = { ...entries[index]!, disposition: "registered" };
        await this.persistCanonicalPermit({ ...current, generation: current.generation + 1, entries }, await this.load(identity));
        return true;
      });
      if (!granted) return;
    }
    return this.applyCanonicalServerResume(identity, token, descriptor, entry.permit, finish, block);
  }

  private async applyCanonicalServerResume(identity: BotRoomIdentity, token: string,
    descriptor: PaidPhaseResumeObligation, permit: CanonicalPermit,
    finish: () => Promise<void>, block: () => Promise<void>) {
    const read = await this.canonicalPermitSnapshot(identity);
    if (read.kind !== "snapshot" || read.snapshot.protocol.kind !== "protected") return block();
    const current = await classifyPaidPhaseResume(read.snapshot);
    const input = bindCanonicalPhaseResume(read.snapshot);
    const active = await this.serialized(async () => {
      const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      const t = record?.serverTransport;
      return Boolean(record && !record.blocked && t?.state === "running" && t.run?.token === token
        && record.entries.some((entry) => entry.permit.sequence === permit.sequence
          && entry.permit.mutationId === permit.mutationId && entry.permit.intentDigest === permit.intentDigest
          && entry.permit.operationKind === "f1.phase_resume" && entry.disposition === "registered"
          && entry.expiresAt > this.now()));
    });
    if (!active) return;
    if (!current || !input || JSON.stringify(current) !== JSON.stringify(descriptor)) return block();
    const applied = await executeRegisteredCanonicalOperation(new CanonicalPermitStore(this.env.DB as D1Database),
      permit, read.snapshot, input);
    if (applied.kind !== "outcome" || applied.outcome.kind !== "committed") return block();
    return finish();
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
    const f1AlarmAt = canonicalPermitNextAlarmAt(record, now, false);
    if (f1AlarmAt !== null && f1AlarmAt <= now) {
      // Re-arm a durable watchdog before any D1 work. An exception, lost
      // response or Worker shutdown after this point therefore remains
      // recoverable without retaining the serializer over I/O.
      const attempt = await this.beginCanonicalPermitAlarmAttempt(identity, record.generation);
      if (!attempt) return;
      const result = attempt.initState === "awaiting_latch"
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
        } else if (snapshot.snapshot.protocol.control.sealed_through > coverageAttempt.confirmedAckThrough
          && coverageAttempt.serverTransport?.state === "running"
          && coverageAttempt.entries.at(-1)?.permit.operationKind === "f1.phase_resume") {
          // The running owner resolves its exact receipt at the watchdog. Do not
          // reclaim a sealed-uncommitted grant before its retry is durably armed.
          await this.finishCanonicalPermitAlarmAttempt(identity, coverageAttempt.generation);
        } else if (snapshot.snapshot.protocol.control.sealed_through > coverageAttempt.confirmedAckThrough) {
          const covered = await this.coverAndAckCanonicalPermit(identity);
          if (covered.status >= 400) await this.scheduleCanonicalPermitRecovery(identity, coverageAttempt.generation);
          else await this.finishCanonicalPermitAlarmAttempt(identity, coverageAttempt.generation);
        } else {
          await this.finishCanonicalPermitAlarmAttempt(identity, coverageAttempt.generation);
        }
      }
    }

    const server = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity)?.serverTransport;
    if (server?.state === "running" && server.run && server.run.watchdogAt <= this.now()) {
      await this.recoverCanonicalServerWake(identity, server.run.token);
    } else if (server && (server.state === "scheduled" || server.state === "issued")) {
      await this.issueCanonicalServerWake(identity);
    }
    // A protected Alarm never executes the legacy v2 scheduler. Re-check
    // ownership under the serializer before changing the single alarm.
    await this.serialized(async () => {
      const latest = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
      if (!latest || latest.blocked) return;
      await this.persistCanonicalPermit(latest, await this.load(identity));
    });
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

    if (path === "/canonical/pan-feng-defeat-owner" && request.method === "POST") {
      const owned = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return Boolean(current && matchesCanonicalPanFengDefeatOwner(current, body.fence));
      });
      return Response.json({ owned });
    }

    if (path === "/canonical/trigger-origin-owner" && request.method === "POST") {
      const owned = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return Boolean(current && matchesCanonicalTriggerOriginOwner(current, body.fence));
      });
      return Response.json({ owned });
    }

    if (path === "/canonical/window-owner" && request.method === "POST") {
      // Binding-only read. Do not initialize, reconcile, schedule or ACK from a GET.
      const owned = await this.serialized(async () => {
        const current = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
        return Boolean(current && matchesCanonicalDyingWindowOwner(current, body.fence));
      });
      return Response.json({ owned });
    }

    if (path === "/canonical/server/run" && request.method === "POST") {
      const ticket = body.ticket;
      if (!isCanonicalServerTicket(ticket) || ticket.roomId !== identity.roomId || ticket.roomCode !== identity.roomCode)
        return Response.json({ durable: false }, { status: 400 });
      try {
        const durable = await this.runCanonicalServerWake(identity, ticket);
        return Response.json({ durable }, { status: durable ? 200 : 503 });
      } catch {
        return Response.json({ durable: false }, { status: 503 });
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
      if (body.operation === "arm-w06-reconcile-stop" || body.operation === "w06-reconcile-stop-status") {
        const result = await this.serialized(async () => {
          const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          const state = await this.state.storage.get<string>(TEST_W06_COVERAGE_STOP_KEY);
          if (!record || record.blocked || record.initState !== "ready") return null;
          if (body.operation === "w06-reconcile-stop-status") return state ?? "absent";
          if (state) return null;
          await this.state.storage.put(TEST_W06_COVERAGE_STOP_KEY, "armed");
          return "armed";
        });
        return Response.json({ state: result }, { status: result === null ? 409 : 200 });
      }
      if (body.operation === "arm-w06-response-loss" || body.operation === "w06-response-loss-status") {
        const result = await this.serialized(async () => {
          const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          const fault = await this.state.storage.get<{ mode: string; seen: string[] }>(TEST_W06_RESPONSE_LOSS_KEY);
          if (!record || record.blocked || record.initState !== "ready") return null;
          if (body.operation === "w06-response-loss-status") return fault?.seen ?? [];
          if (fault) return null;
          await this.state.storage.put(TEST_W06_RESPONSE_LOSS_KEY, { mode: "losses", seen: [] });
          return [];
        });
        return Response.json({ seen: result }, { status: result === null ? 409 : 200 });
      }
      if (body.operation === "arm-phase-resume-stop" || body.operation === "phase-resume-stop-status") {
        const result = await this.serialized(async () => {
          const state = await this.state.storage.get<string>(TEST_PHASE_RESUME_STOP_KEY);
          if (body.operation === "phase-resume-stop-status") return state === "registered" ? "registered" : state === "armed" ? "armed" : "absent";
          const record = canonicalPermitRecord(await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY), identity);
          if (state || !record || record.blocked || record.initState !== "ready") return "unavailable";
          await this.state.storage.put(TEST_PHASE_RESUME_STOP_KEY, "armed");
          return "armed";
        });
        return Response.json({ state: result }, { status: result === "unavailable" ? 409 : 200 });
      }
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

    if (["/prepare-mutation", "/finish-mutation", "/claim", "/complete"].includes(path)
      && await this.state.storage.get<unknown>(CANONICAL_PERMIT_STORAGE_KEY) !== undefined) {
      return Response.json({ durable: false, disposition: "retry" }, { status: 409 });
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
    let sendCallStartedAt: number | null = null;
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
      if (this.env.WTK_TEST_CAPABILITIES === "1") sendCallStartedAt = this.now();
      await this.env.BOT_CONTINUATIONS.send(snapshot.ticket);
      sendEndedAt = this.now();
    } catch (error) {
      sendEndedAt = this.now();
      sendOutcome = definiteQueueSendRejection(error) ? "rejected" : "unknown";
    }
    // The earlier start event marks when an attempt became possible. Record
    // the actual Queue.send await only after it settles, including rejections.
    if (this.env.WTK_TEST_CAPABILITIES === "1" && sendCallStartedAt !== null) {
      try { await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_call", sendEndedAt - sendCallStartedAt,
        attemptOrdinal, sendEndedAt, sendCallStartedAt); }
      catch { /* Timing evidence cannot change the delivery decision. */ }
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
