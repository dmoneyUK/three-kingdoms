/**
 * Room-scoped Bot runtime protocol. A Queue message is only an execution
 * ticket; the Durable Object owns the durable wake lifecycle.
 */

import type { BotPacingKind } from "./bot-continuation-transport";
import type { CanonicalOperationInput, CanonicalPermit } from "../app/api/rooms/canonical/contracts";

export type BotRoomIdentity = { roomId: string; roomCode: string };

export type BotProgressTicket = BotRoomIdentity & {
  version: 2;
  generation: number;
  ticketId: string;
};

/** Private transport identity. Queue messages never carry an execution plan. */
export type CanonicalTransportTicket = BotRoomIdentity & {
  version: 3;
  generation: number;
  ticketId: string;
  ordinal: number;
  coveredS: number;
  kind: "bot" | "server";
};
export type CanonicalServerTicket = CanonicalTransportTicket & { kind: "server" };

export function isCanonicalTransportTicket(value: unknown): value is CanonicalTransportTicket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ticket = value as Record<string, unknown>;
  const uuid = (id: unknown) => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
  return Object.keys(ticket).sort().join(",") === "coveredS,generation,kind,ordinal,roomCode,roomId,ticketId,version"
    && ticket.version === 3 && (ticket.kind === "server" || ticket.kind === "bot") && uuid(ticket.roomId) && uuid(ticket.ticketId)
    && typeof ticket.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(ticket.roomCode)
    && Number.isSafeInteger(ticket.generation) && Number(ticket.generation) > 0
    && Number.isSafeInteger(ticket.coveredS) && Number(ticket.coveredS) > 0
    && Number.isSafeInteger(ticket.ordinal) && Number(ticket.ordinal) >= 1 && Number(ticket.ordinal) <= 3;
}

export function isCanonicalServerTicket(value: unknown): value is CanonicalServerTicket {
  return isCanonicalTransportTicket(value) && value.kind === "server";
}

export type BotActionKey = {
  roomId: string;
  actorId: string;
  revision: string;
  /** Minimal public-state metadata used only to correlate sanitized Staging issue logs. */
  issueProbe?: BotActionIssueProbe;
};

export type BotTargetCardIssueProbe = {
  effect: "burning_bridges" | "steal";
  actorSeat: number;
  targetSeat: number;
  candidateCounts: { hand: number; equipment: number; judgement: number };
};

export type BotHarvestIssueProbe = {
  effect: "bumper_harvest";
  actorSeat: number;
  sourceSeat: number;
  participantIndex: number;
  participantCount: number;
  availableCount: number;
  interactionId?: string;
  choiceDeadlineAt?: number;
  completeAt?: number;
};

export type BotActionIssueProbe = BotTargetCardIssueProbe | BotHarvestIssueProbe;

export type BotProgressNext =
  | {
    kind: "bot";
    actionKey: BotActionKey;
    decisionId: string;
    dueAt: number;
  }
  | { kind: "timer"; dueAt: number; timerKind?: string; timerIdentity?: string; checkpointIdentity?: string }
  | { kind: "reconcile"; dueAt: number }
  | { kind: "idle"; reason: "human" | "terminal" };

/** Internal description of the canonical obligation read alongside a successor fence. */
export type BotCanonicalObligation =
  | { kind: "bot_action"; actorId: string; actionRevision: string; pacingKind: BotPacingKind }
  | { kind: "human_action"; actorId: string; actionRevision: string }
  | { kind: "timer"; timerKind: string; checkpointRef: string; dueAt: number }
  | { kind: "immediate_checkpoint"; checkpointKind: string; checkpointRef: string }
  | { kind: "terminal" }
  | { kind: "invalid"; code: string }
  | { kind: "missing" };

export type BotNormalAutomaticDrawPhase = "draw" | "draw-skip-play" | "draw-skip-draw" | "draw-skip-play-skip-draw";
/** Inactive typed descriptor for the bounded CONT-01A normal-Draw classifier slice. */
export type BotNormalAutomaticDrawObligation = {
  kind: "server_immediate";
  operation: "normal_automatic_draw";
  roomUuid: string;
  turnEpoch: number;
  turnSeat: number;
  actorId: string;
  actionRevision: string;
  phase: BotNormalAutomaticDrawPhase;
  observedS: number;
  checkpointRef: string;
};

export type BotSuccessorFence = { mutationVersion: number; generation: number };
export type BotSuccessorObservation = {
  successorFence: BotSuccessorFence;
  obligation: BotCanonicalObligation;
  roomStamp: string | null;
};
export type BotPriorCheckpointEvidence =
  | { kind: "timer"; timerKind: string; checkpointRef: string; dueAt: number }
  | { kind: "immediate_checkpoint"; checkpointRef: string };
export type BotSuccessorCompletionReason = "version_advanced" | "active_intent" | "legacy_unfenced"
  | "timer_missing" | "timer_changed" | "idle_conflict" | "next_work_missing" | "next_work_status"
  | "next_work_due" | "proof_invalid" | "reconcile_exhausted" | "obligation_missing" | "room_stamp_changed"
  | "prior_work_terminal" | "timer_no_progress" | "checkpoint_no_progress" | "same_key_still_eligible";
export type BotSuccessorExpectedNextKind = "bot" | "timer" | "reconcile" | "human" | "terminal" | "failed" | "retry" | "unknown";

export type BotProgressCompletion =
  | { kind: "committed_or_stale"; completedDecisionId?: string; next: BotProgressNext; successorObservation?: BotSuccessorObservation;
      /** Compatibility for old local/rolling Worker messages; never accepted as current proof. */
      successorFence?: BotSuccessorFence; successorObligation?: BotCanonicalObligation }
  | { kind: "deferred"; reason: "early" | "hold" | "room_lease" | "work_lease" | "active_intent"; until: number;
      completedDecisionId?: string; successorObservation?: BotSuccessorObservation }
  | { kind: "retryable_error"; stage: BotProgressStage; code: BotProgressErrorCode; retryAt: number; decisionId?: string;
      completedDecisionId?: string; successorObservation?: BotSuccessorObservation }
  | { kind: "idle"; reason: "human" | "terminal" | "missing"; completedDecisionId?: string; successorObservation?: BotSuccessorObservation;
      successorFence?: BotSuccessorFence; successorObligation?: BotCanonicalObligation }
  | { kind: "failed"; stage: BotProgressStage; code: BotProgressErrorCode; decisionId?: string; completedDecisionId?: string;
      successorObservation?: BotSuccessorObservation; successorFence?: BotSuccessorFence; successorObligation?: BotCanonicalObligation;
      priorCheckpoint?: BotPriorCheckpointEvidence };

export type BotProgressCompletionDisposition = "applied" | "reconciled" | "rejected" | "stale" | "duplicate";

export type BotProgressStage = "prepare" | "claim" | "reconcile" | "dispatch" | "canonical_commit" | "alarm_set" | "queue_send" | "queue_claim" | "complete" | "d1_read";

export type BotProgressErrorCode = "mutation_prepare_failed" | "mutation_expired" | "room_missing" | "room_identity_mismatch"
  | "d1_unavailable" | "work_missing" | "same_key_still_eligible" | "dispatch_failed" | "canonical_rejected"
  | "queue_send_failed" | "transport_exhausted" | "claim_timeout" | "lease_fence_rejected" | "invalid_completion"
  | "unknown_resolving_checkpoint" | "unowned_active_state" | "canonical_checkpoint_no_progress" | "canonical_timer_no_progress"
  | "successor_reconcile_exhausted";

export type BotProgressStateName = "idle" | "scheduled" | "issued" | "running" | "retry_scheduled" | "failed";

export type BotProgressStatus = BotRoomIdentity & {
  state: BotProgressStateName;
  generation: number;
  dueAt: number | null;
  ticketId: string | null;
  watchdogAt: number | null;
  attempt: number;
  transportAttempts: number;
  lastError: { stage: BotProgressStage; code: BotProgressErrorCode } | null;
  hasActionKey: boolean;
  mutationIntentCount: number;
  /** Binding-only optimistic fence for snapshot-derived completion proposals. */
  mutationVersion?: number;
  durable: true;
};

export type BotTestLifecycleResult = {
  roomId: string;
  closure: "pending" | "closed" | "already_terminal" | "failed";
  runtimeIdle: boolean;
  pendingWorkCount: number;
  claimedWorkCount: number;
  leaseActive: boolean;
  alarmCleared?: boolean;
  nextAttemptAt?: number;
  errorCode?: string;
};

export type BotClaimResult =
  | { disposition: "granted"; runToken: string; watchdogAt: number; durable: true }
  | { disposition: "deferred" | "stale" | "covered"; dueAt: number | null; durable: true }
  | { disposition: "retry"; delaySeconds: 2 | 5; durable: false };

export function isBotProgressTicket(value: unknown): value is BotProgressTicket {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const ticket = value as Record<string, unknown>;
  const keys = Object.keys(ticket).sort();
  return keys.join(",") === "generation,roomCode,roomId,ticketId,version"
    && ticket.version === 2
    && typeof ticket.roomId === "string" && /^[0-9a-f-]{36}$/i.test(ticket.roomId)
    && typeof ticket.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(ticket.roomCode)
    && typeof ticket.generation === "number" && Number.isSafeInteger(ticket.generation) && ticket.generation > 0
    && typeof ticket.ticketId === "string" && /^[0-9a-f-]{36}$/i.test(ticket.ticketId);
}

export interface BotQueueBinding {
  send(message: BotProgressTicket | CanonicalTransportTicket): Promise<void>;
}

export interface BotProgressStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface BotProgressNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): BotProgressStub;
}

export type CanonicalPermitRuntimeSummary = {
  state: "awaiting_latch" | "ready" | "blocked";
  generation: number;
  allocatedHigh: number;
  coveredThrough: number;
  confirmedAckThrough: number;
  coveredS: number;
  entryCount: number;
  alarmAt: number | null;
};

/** Private binding-only transport for the inactive canonical DO permit owner. */
export type CanonicalPermitTransportBinding = {
  initialize(identity: BotRoomIdentity): Promise<CanonicalPermitRuntimeSummary>;
  reconcile(identity: BotRoomIdentity): Promise<CanonicalPermitRuntimeSummary>;
  coverAndAck(identity: BotRoomIdentity): Promise<CanonicalPermitRuntimeSummary>;
  allocate(identity: BotRoomIdentity, operation: CanonicalOperationInput): Promise<{
    kind: "registered";
    permit: CanonicalPermit;
    summary: CanonicalPermitRuntimeSummary;
  }>;
};

export class BotProgressHttpError extends Error {
  constructor(readonly operation: string, readonly status: number) {
    super(`bot_progress_${operation}_http_${status}`);
    this.name = "BotProgressHttpError";
  }
}

export type BotIssueDiagnosticsSnapshot = {
  schemaVersion: 2;
  captureEnabled: boolean;
  generatedAt: string;
  retentionDays: number;
  maxRecords: number;
  recordCount: number;
  criticalRecordCount?: number;
  droppedRecords: number;
  recordsReadStatus: "ok" | "error";
  records: Record<string, unknown>[];
  runtimeSnapshot: Record<string, unknown>;
};

export type BotProgressRecovery = {
  prepareMutation(identity: BotRoomIdentity, mutationId: string, expiresAt: number): Promise<void>;
  finishMutation(identity: BotRoomIdentity, mutationId: string): Promise<void>;
  claim(ticket: BotProgressTicket): Promise<BotClaimResult>;
  complete(ticket: BotProgressTicket, runToken: string, result: BotProgressCompletion): Promise<{
    durable: boolean; status: BotProgressStateName; completionDisposition?: BotProgressCompletionDisposition;
  }>;
  armSmokeLifecycle(identity: BotRoomIdentity): Promise<{ smokeExpiresAt: number }>;
  requestTestLifecycleStop(identity: BotRoomIdentity): Promise<BotTestLifecycleResult>;
  status(identity: BotRoomIdentity): Promise<BotProgressStatus>;
};

/** Legacy harness-only interfaces. Production Queue consumption never uses them. */
export type LegacyBotProgressRecovery = {
  arm(roomCode: string, availableAt: number): Promise<void>;
  clear(roomCode: string): Promise<void>;
};

export type BotRoomWakeTransport = {
  publish(roomCode: string, availableAt: number): Promise<void>;
};

export function authoritativeBotActor(eligibleBotIds: readonly string[], preferredBotId?: string | null) {
  return preferredBotId && eligibleBotIds.includes(preferredBotId) ? preferredBotId : eligibleBotIds[0] ?? null;
}

function validIdentity(identity: BotRoomIdentity) {
  return typeof identity.roomId === "string" && /^[0-9a-f-]{36}$/i.test(identity.roomId)
    && typeof identity.roomCode === "string" && /^[A-Z0-9]{1,5}$/.test(identity.roomCode);
}

export async function appendBotIssueDiagnostic(
  namespace: BotProgressNamespace,
  identity: BotRoomIdentity,
  record: Record<string, unknown>,
): Promise<void> {
  if (!validIdentity(identity) || JSON.stringify(record).length > 4096) throw new Error("bot_issue_diagnostic_invalid_record");
  const response = await namespace.get(namespace.idFromName(identity.roomId))
    .fetch(internalRequest("/diagnostics/append", { ...identity, record }));
  if (!response.ok) throw new Error("bot_issue_diagnostic_persist_failed");
}

export async function readBotIssueDiagnostics(
  namespace: BotProgressNamespace,
  identity: BotRoomIdentity,
): Promise<BotIssueDiagnosticsSnapshot> {
  if (!validIdentity(identity)) throw new Error("bot_issue_diagnostic_invalid_room_identity");
  const response = await namespace.get(namespace.idFromName(identity.roomId))
    .fetch(internalRequest("/diagnostics/read", identity));
  if (!response.ok) throw new Error("bot_issue_diagnostic_read_failed");
  const value = await response.json() as Partial<BotIssueDiagnosticsSnapshot>;
  if (value.schemaVersion !== 2 || typeof value.captureEnabled !== "boolean"
    || typeof value.generatedAt !== "string" || !Number.isSafeInteger(value.retentionDays)
    || !Number.isSafeInteger(value.maxRecords) || !Number.isSafeInteger(value.recordCount)
    || !Number.isSafeInteger(value.droppedRecords) || !Array.isArray(value.records)
    || value.criticalRecordCount !== undefined && !Number.isSafeInteger(value.criticalRecordCount)
    || value.records.length !== value.recordCount || value.records.some((record) => !record || typeof record !== "object" || Array.isArray(record))
    || !["ok", "error"].includes(String(value.recordsReadStatus))
    || !value.runtimeSnapshot || typeof value.runtimeSnapshot !== "object" || Array.isArray(value.runtimeSnapshot)) {
    throw new Error("bot_issue_diagnostic_invalid_snapshot");
  }
  return value as BotIssueDiagnosticsSnapshot;
}

function validMutationId(value: string) {
  return /^[0-9a-f-]{36}$/i.test(value);
}

function internalRequest(path: string, body: Record<string, unknown>) {
  return new Request(`https://bot-progress.invalid${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Adapter for the binding-only v2 Durable Object protocol. */
export function createBotProgressRecovery(namespace: BotProgressNamespace): BotProgressRecovery {
  async function call<T>(identity: BotRoomIdentity, path: string, body: Record<string, unknown>): Promise<T> {
    if (!validIdentity(identity)) throw new Error("bot_progress_invalid_room_identity");
    const response = await namespace.get(namespace.idFromName(identity.roomId))
      .fetch(internalRequest(path, { roomId: identity.roomId, roomCode: identity.roomCode, ...body }));
    if (!response.ok) throw new BotProgressHttpError(path.slice(1), response.status);
    return await response.json() as T;
  }

  return {
    async prepareMutation(identity, mutationId, expiresAt) {
      if (!validMutationId(mutationId) || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) {
        throw new Error("bot_progress_invalid_mutation_intent");
      }
      await call(identity, "/prepare-mutation", { mutationId, expiresAt });
    },
    async finishMutation(identity, mutationId) {
      if (!validMutationId(mutationId)) throw new Error("bot_progress_invalid_mutation_intent");
      await call(identity, "/finish-mutation", { mutationId });
    },
    async claim(ticket) {
      if (!isBotProgressTicket(ticket)) throw new Error("bot_progress_invalid_ticket");
      const result = await call<unknown>(ticket, "/claim", ticket);
      if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("bot_progress_invalid_claim_result");
      const value = result as Record<string, unknown>;
      if (value.disposition === "granted" && typeof value.runToken === "string" && /^[0-9a-f-]{36}$/i.test(value.runToken)
        && typeof value.watchdogAt === "number" && value.durable === true) return value as BotClaimResult;
      if (["deferred", "stale", "covered"].includes(String(value.disposition)) && value.durable === true
        && (value.dueAt === null || typeof value.dueAt === "number")) return value as BotClaimResult;
      if (value.disposition === "retry" && value.durable === false && (value.delaySeconds === 2 || value.delaySeconds === 5)) return value as BotClaimResult;
      throw new Error("bot_progress_invalid_claim_result");
    },
    async complete(ticket, runToken, result) {
      if (!isBotProgressTicket(ticket) || !validMutationId(runToken)) throw new Error("bot_progress_invalid_completion");
      const completion = await call<unknown>(ticket, "/complete", { ...ticket, runToken, result });
      if (!completion || typeof completion !== "object" || Array.isArray(completion)) throw new Error("bot_progress_invalid_completion_result");
      const value = completion as Record<string, unknown>;
      if (typeof value.durable !== "boolean" || !["idle", "scheduled", "issued", "running", "retry_scheduled", "failed"].includes(String(value.status))) {
        throw new Error("bot_progress_invalid_completion_result");
      }
      const completionDisposition = ["applied", "reconciled", "rejected", "stale", "duplicate"].includes(String(value.completionDisposition))
        ? value.completionDisposition as BotProgressCompletionDisposition : undefined;
      return { durable: value.durable, status: value.status as BotProgressStateName, ...(completionDisposition ? { completionDisposition } : {}) };
    },
    async armSmokeLifecycle(identity) {
      const value = await call<unknown>(identity, "/arm-smoke-lifecycle", {});
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bot_progress_invalid_lifecycle_arm");
      const result = value as Record<string, unknown>;
      if (result.armed !== true || typeof result.smokeExpiresAt !== "number" || !Number.isSafeInteger(result.smokeExpiresAt)) {
        throw new Error("bot_progress_invalid_lifecycle_arm");
      }
      return { smokeExpiresAt: result.smokeExpiresAt };
    },
    async requestTestLifecycleStop(identity) {
      const value = await call<unknown>(identity, "/request-stop", {});
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bot_progress_invalid_lifecycle_result");
      const result = value as Record<string, unknown>;
      if (result.roomId !== identity.roomId || !["pending", "closed", "already_terminal", "failed"].includes(String(result.closure))
        || typeof result.runtimeIdle !== "boolean" || !Number.isSafeInteger(result.pendingWorkCount)
        || !Number.isSafeInteger(result.claimedWorkCount) || typeof result.leaseActive !== "boolean"
        || result.alarmCleared !== undefined && typeof result.alarmCleared !== "boolean") {
        throw new Error("bot_progress_invalid_lifecycle_result");
      }
      return result as BotTestLifecycleResult;
    },
    async status(identity) {
      const value = await call<unknown>(identity, "/status", {});
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("bot_progress_invalid_status_result");
      const status = value as Record<string, unknown>;
      if (status.roomId !== identity.roomId || status.roomCode !== identity.roomCode
        || !["idle", "scheduled", "issued", "running", "retry_scheduled", "failed"].includes(String(status.state))
        || typeof status.generation !== "number" || !Number.isSafeInteger(status.generation) || status.generation < 0
        || status.mutationVersion !== undefined && (typeof status.mutationVersion !== "number"
          || !Number.isSafeInteger(status.mutationVersion) || status.mutationVersion < 0)
        || status.durable !== true) throw new Error("bot_progress_invalid_status_result");
      return status as unknown as BotProgressStatus;
    },
  };
}
