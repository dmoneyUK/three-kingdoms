import {
  isBotProgressTicket,
  type BotActionIssueProbe,
  type BotHarvestIssueProbe,
  type BotActionKey,
  type BotProgressCompletion,
  type BotProgressErrorCode,
  type BotProgressNext,
  type BotProgressStage,
  type BotProgressStateName,
  type BotProgressStatus,
  type BotProgressTicket,
  type BotRoomIdentity,
} from "./bot-progress";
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
type StoredBotProgress = BotRoomIdentity & {
  version: 2;
  state: BotProgressStateName;
  generation: number;
  dueAt: number | null;
  ticketId: string | null;
  runToken: string | null;
  watchdogAt: number | null;
  attempt: number;
  transportAttempts: number;
  lastError: { stage: BotProgressStage; code: BotProgressErrorCode } | null;
  actionKey: StoredActionKey | null;
  mutationVersion: number;
  mutationIntents: Record<string, MutationIntent>;
  completedTicketId: string | null;
  completedRunToken: string | null;
  lifecycle?: BotTestLifecycle;
};
type StoredIssueDiagnostic = { sequence: number; record: Record<string, unknown> };
type StoredIssueDiagnostics = { version: 1; nextSequence: number; droppedRecords: number; records: StoredIssueDiagnostic[] };

type RoomProbe = { id: string; code: string; status: string; phase: string | null; pending_json: string | null };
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

function parseCompletion(value: unknown): BotProgressCompletion | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  if (result.kind === "committed_or_stale") {
    const next = parseNext(result.next);
    if (!next || result.completedDecisionId !== undefined && !validMutationId(result.completedDecisionId)) return null;
    return { kind: "committed_or_stale", ...(typeof result.completedDecisionId === "string" ? { completedDecisionId: result.completedDecisionId } : {}), next };
  }
  if (result.kind === "deferred" && ["early", "hold", "room_lease", "work_lease", "active_intent"].includes(String(result.reason)) && validDue(result.until)) {
    return { kind: "deferred", reason: result.reason as Extract<BotProgressCompletion, { kind: "deferred" }>['reason'], until: result.until };
  }
  if (result.kind === "retryable_error" && validStage(result.stage) && validErrorCode(result.code) && validDue(result.retryAt)
    && (result.decisionId === undefined || validMutationId(result.decisionId))) {
    return { kind: "retryable_error", stage: result.stage, code: result.code, retryAt: result.retryAt,
      ...(typeof result.decisionId === "string" ? { decisionId: result.decisionId } : {}) };
  }
  if (result.kind === "idle" && ["human", "terminal", "missing"].includes(String(result.reason))) {
    return { kind: "idle", reason: result.reason as Extract<BotProgressCompletion, { kind: "idle" }>['reason'] };
  }
  if (result.kind === "failed" && validStage(result.stage) && validErrorCode(result.code)) {
    if (result.decisionId !== undefined && !validMutationId(result.decisionId)) return null;
    return { kind: "failed", stage: result.stage, code: result.code,
      ...(typeof result.decisionId === "string" ? { decisionId: result.decisionId } : {}) };
  }
  return null;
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
  if (next.kind === "timer" && validDue(next.dueAt)) return { kind: "timer", dueAt: next.dueAt };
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
  return ["prepare", "claim", "reconcile", "dispatch", "canonical_commit", "alarm_set", "queue_send", "complete", "d1_read"].includes(String(value));
}

function validErrorCode(value: unknown): value is BotProgressErrorCode {
  return ["mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch", "d1_unavailable", "work_missing",
    "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed", "transport_exhausted",
    "lease_fence_rejected", "invalid_completion", "unknown_resolving_checkpoint", "unowned_active_state",
    "canonical_checkpoint_no_progress", "canonical_timer_no_progress"].includes(String(value));
}

function hasCanonicalImmediateCheckpoint(room: RoomProbe) {
  if (room.status !== "playing" || room.phase !== "resolving" || !room.pending_json) return false;
  try {
    const pending = JSON.parse(room.pending_json) as Record<string, unknown>;
    return ["defeat_handoff", "recovery_checkpoint", "turn_end_checkpoint"].includes(String(pending.kind))
      && pending.version === 1 && typeof pending.id === "string" && pending.id.length > 0;
  } catch { return false; }
}

function initialState(identity: BotRoomIdentity): StoredBotProgress {
  return { ...identity, version: 2, state: "idle", generation: 0, dueAt: null, ticketId: null, runToken: null, watchdogAt: null,
    attempt: 0, transportAttempts: 0, lastError: null, actionKey: null, mutationVersion: 0, mutationIntents: {},
    completedTicketId: null, completedRunToken: null, lifecycle: initialBotTestLifecycle() };
}

function earliestIntentExpiry(state: StoredBotProgress) {
  const due = Object.values(state.mutationIntents).map(({ expiresAt }) => expiresAt).filter(validDue);
  return due.length ? Math.min(...due) : null;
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
    mutationIntentCount: Object.keys(state.mutationIntents).length, durable: true };
}

function parseCanonicalTimer(room: RoomProbe): number | null {
  if (!room.pending_json) return null;
  let pending: Record<string, unknown> | null = null;
  try { pending = JSON.parse(room.pending_json) as Record<string, unknown>; } catch { return null; }
  if (!pending) return null;
  const settlement = pending.settlement && typeof pending.settlement === "object" ? pending.settlement as Record<string, unknown> : null;
  const candidates: unknown[] = [];
  switch (pending.kind) {
    case "discard_turn_handoff":
    case "dying":
    case "trigger":
    case "response":
      candidates.push(pending.deadline);
      break;
    case "negation_window":
    case "shared_response_window":
      candidates.push(settlement?.leaseUntil ?? pending.deadline);
      break;
    case "harvest":
      // Bot runtime advances only the persisted settlement checkpoint. A
      // choice deadline remains owned by its canonical seated actor.
      candidates.push(pending.completeAt);
      break;
    default:
      return null;
  }
  const valid = candidates.filter(validDue);
  return valid.length ? Math.min(...valid) : null;
}

/**
 * One SQLite Durable Object per immutable room UUID. It is the only scheduler:
 * Queue carries a single fenced execution ticket and never decides a successor.
 */
export class BotProgressAlarm {
  private mutationTail: Promise<void> = Promise.resolve();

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
    const issueStage = stage === "queue_send_start" ? "queue_send_started"
      : stage === "queue_send_end" ? "queue_published"
        : stage === "queue_send_failed" ? "queue_send_failed"
          : stage === "alarm_entry" || stage === "alarm_retry_entry" ? "alarm_fired"
            : stage === "claim" ? "queue_claimed" : null;
    context.roomId = state.roomId;
    context.roomCode = state.roomCode;
    context.persistIssueDiagnostic = (record) => this.appendIssueDiagnostic(
      { roomId: state.roomId, roomCode: state.roomCode }, record,
      stage === "alarm_entry" || stage === "alarm_retry_entry" || stage === "claim",
    );
    if (!issueStage) return;
    const commonEvent = {
      stage: issueStage,
      result: stage === "queue_send_end" ? "scheduled" as const : stage === "queue_send_failed" ? "retry" as const : undefined,
      generation: state.generation,
      attempt: attempt ?? Math.max(1, state.transportAttempts),
      availableDelayMs: Math.max(0, ((state.actionKey?.dueAt ?? state.dueAt) ?? atMs) - atMs),
      runtimeState: state.state,
      dueAt: state.actionKey?.dueAt ?? state.dueAt ?? undefined,
      alarmAt: await this.state.storage.getAlarm(),
      watchdogAt: state.watchdogAt ?? undefined,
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
      let droppedRecords = Number.isSafeInteger(previous?.droppedRecords) ? previous!.droppedRecords : 0;
      const retained = existing.flatMap((item) => {
        const safeRecord = item && sanitizePersistedBotIssueDiagnostic(item.record);
        return safeRecord && Number.isSafeInteger(item.sequence) && Date.parse(String(safeRecord.eventTimeUtc)) >= cutoff
          ? [{ sequence: item.sequence, record: safeRecord }] : [];
      }).slice(-ISSUE_DIAGNOSTICS_MAX_RECORDS);
      const eventKey = record.schemaVersion === 2 ? record.eventKey : undefined;
      if (eventKey && retained.some((item) => item.record.schemaVersion === 2 && item.record.eventKey === eventKey)) return;
      droppedRecords = Math.min(1_000_000_000, droppedRecords + existing.length - retained.length);
      const nextSequence = Number.isSafeInteger(previous?.nextSequence) && previous!.nextSequence > 0 ? previous!.nextSequence : 1;
      retained.push({ sequence: nextSequence, record });
      if (retained.length > ISSUE_DIAGNOSTICS_MAX_RECORDS) {
        const overflow = retained.length - ISSUE_DIAGNOSTICS_MAX_RECORDS;
        retained.splice(0, overflow);
        droppedRecords = Math.min(1_000_000_000, droppedRecords + overflow);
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
      let droppedRecords = Number.isSafeInteger(previous?.droppedRecords) ? previous!.droppedRecords : 0;
      const retained = existing.flatMap((item) => {
        const record = item && sanitizePersistedBotIssueDiagnostic(item.record);
        return record && Number.isSafeInteger(item.sequence) && Date.parse(String(record.eventTimeUtc)) >= cutoff
          ? [{ sequence: item.sequence, record }] : [];
      }).slice(-ISSUE_DIAGNOSTICS_MAX_RECORDS);
      droppedRecords = Math.min(1_000_000_000, droppedRecords + existing.length - retained.length);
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
        recordCount: retained.length,
        droppedRecords,
        recordsReadStatus: recordsResult.status === "fulfilled" ? "ok" as const : "error" as const,
        records: retained.sort((a, b) => a.sequence - b.sequence).map((item) => item.record),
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
    return { ...current, lifecycle: normalizeBotTestLifecycle(current.lifecycle) };
  }

  private async persist(state: StoredBotProgress) {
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
          for (const [id, intent] of Object.entries(current.mutationIntents)) if (intent.expiresAt <= now) delete current.mutationIntents[id];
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
            current.watchdogAt = Math.max(current.watchdogAt ?? now, earliestIntentExpiry(current) ?? now);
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
        const status = await this.serialized(async () => {
          const current = await this.load(identity);
          const hadIntent = Object.hasOwn(current.mutationIntents, body.mutationId as string);
          if (!hadIntent) return publicStatus(current);
          delete current.mutationIntents[body.mutationId as string];
          current.mutationVersion += 1;
          const now = this.now();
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
            current.watchdogAt = Math.min(current.watchdogAt ?? now, now);
          }
          await this.persist(current);
          return publicStatus(current);
        });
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
        for (const [id, intent] of Object.entries(current.mutationIntents)) if (intent.expiresAt <= now) delete current.mutationIntents[id];
        if (Object.keys(current.mutationIntents).length > 0) {
          const dueAt = earliestIntentExpiry(current) ?? now + MUTATION_EXECUTION_BOUND_MS;
          if (current.state === "issued" || current.state === "running") current.watchdogAt = Math.max(current.watchdogAt ?? now, dueAt);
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
      const result = parseCompletion(body.result);
      const runToken = body.runToken;
      if (!isBotProgressTicket(ticket) || ticket.roomId !== identity.roomId || ticket.roomCode !== identity.roomCode
        || typeof runToken !== "string" || !/^[0-9a-f-]{36}$/i.test(runToken) || !result) {
        return Response.json({ error: "Invalid Bot completion." }, { status: 400 });
      }
      let mutationVersion = 0;
      try { mutationVersion = await this.serialized(async () => (await this.load(identity)).mutationVersion); }
      catch { return Response.json({ error: "Room identity mismatch." }, { status: 409 }); }
      let probe: { room: RoomProbe | null; nextWork?: WorkProbe | null; completedWork?: WorkProbe | null; pendingWorkCount?: number };
      try { probe = await this.probeCompletion(identity, result); }
      catch { return Response.json({ error: "Canonical completion read failed." }, { status: 503 }); }
      const completion = await this.serialized(async () => {
        const persisted = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
        if (!persisted) return { status: "idle" as BotProgressStateName, durable: false };
        const current = await this.load(identity);
        if (current.completedTicketId === ticket.ticketId && current.completedRunToken === runToken) return { status: current.state, durable: true };
        if (current.state !== "running" || current.generation !== ticket.generation || current.ticketId !== ticket.ticketId || current.runToken !== runToken) {
          const durable = !mayScheduleBotTestWork(current.lifecycle)
            || current.state === "scheduled" || current.state === "retry_scheduled" || current.state === "issued"
            || current.state === "running" || Object.keys(current.mutationIntents).length > 0;
          return { status: current.state, durable };
        }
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
          await this.persist(current);
          return { status: current.state, durable: true };
        }
        if (current.mutationVersion !== mutationVersion) {
          current.state = "scheduled";
          current.generation += 1;
          current.dueAt = this.now();
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.transportAttempts = 0;
          current.attempt = 0;
          current.actionKey = null;
          current.lastError = null;
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          await this.persist(current);
          return { status: current.state, durable: true };
        }
        if (result.kind === "committed_or_stale" && result.completedDecisionId
          && (!probe.completedWork || probe.completedWork.decision_id !== result.completedDecisionId
            || !["consumed", "stale", "waiting_for_human"].includes(probe.completedWork.status))) {
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.lastError = { stage: "complete", code: "invalid_completion" };
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          await this.persist(current);
          return { status: current.state, durable: true };
        }
        if (result.kind === "failed" && result.decisionId
          && (!probe.completedWork || probe.completedWork.decision_id !== result.decisionId
            || !["failed", "unsupported"].includes(probe.completedWork.status)
            || result.stage === "dispatch" && probe.completedWork.status === "failed" && probe.completedWork.attempts < 3)) {
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.lastError = { stage: "complete", code: "invalid_completion" };
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          await this.persist(current);
          return { status: current.state, durable: true };
        }
        if (!probe.room || probe.room.id !== identity.roomId) {
          if (Object.keys(current.mutationIntents).length) {
            current.state = "scheduled";
            current.dueAt = earliestIntentExpiry(current) ?? this.now() + MUTATION_EXECUTION_BOUND_MS;
            current.ticketId = null;
            current.runToken = null;
            current.watchdogAt = null;
            current.actionKey = null;
            current.completedTicketId = ticket.ticketId;
            current.completedRunToken = runToken;
            await this.persist(current);
            return { status: current.state, durable: true };
          }
          current.state = "idle";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.actionKey = null;
          current.lastError = null;
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          await this.persist(current);
          return { status: current.state, durable: true };
        }
        if (probe.room.code !== identity.roomCode) {
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.runToken = null;
          current.watchdogAt = null;
          current.lastError = { stage: "reconcile", code: "room_identity_mismatch" };
          current.completedTicketId = ticket.ticketId;
          current.completedRunToken = runToken;
          await this.persist(current);
          return { status: current.state, durable: true };
        }

        current.completedTicketId = ticket.ticketId;
        current.completedRunToken = runToken;
        current.ticketId = null;
        current.runToken = null;
        current.watchdogAt = null;
        current.transportAttempts = 0;
        const unresolvedIntents = Object.keys(current.mutationIntents).length > 0;

        if (result.kind === "committed_or_stale") {
          current.attempt = 0;
          current.lastError = null;
          if (unresolvedIntents) {
            current.state = "scheduled";
            current.dueAt = Math.min(this.now(), earliestIntentExpiry(current) ?? this.now());
            current.actionKey = null;
          } else {
            this.applyNext(current, result.next, probe);
          }
        } else if (result.kind === "deferred") {
          current.state = "scheduled";
          current.dueAt = Math.max(this.now(), result.until);
          current.lastError = null;
        } else if (result.kind === "retryable_error") {
          if (result.decisionId && probe.completedWork?.decision_id === result.decisionId && probe.completedWork.status === "consumed") {
            current.state = "scheduled";
            current.dueAt = Math.min(this.now(), earliestIntentExpiry(current) ?? this.now());
            current.actionKey = null;
            current.attempt = 0;
            current.lastError = { stage: result.stage, code: result.code };
            await this.persist(current);
            return { status: current.state, durable: true };
          }
          if (result.decisionId && probe.completedWork?.decision_id === result.decisionId
            && probe.completedWork.status === "claimed" && (probe.completedWork.lease_until ?? 0) > this.now()) {
            current.state = "scheduled";
            current.dueAt = probe.completedWork.lease_until;
            current.actionKey = null;
            current.lastError = { stage: result.stage, code: result.code };
            await this.persist(current);
            return { status: current.state, durable: true };
          }
          if (result.decisionId && probe.completedWork?.decision_id === result.decisionId
            && probe.completedWork.status === "claimed" && (probe.completedWork.lease_until ?? 0) <= this.now()) {
            current.state = "scheduled";
            current.dueAt = this.now();
            current.actionKey = { roomId: identity.roomId, actorId: probe.completedWork.bot_id,
              revision: probe.completedWork.action_revision, decisionId: probe.completedWork.decision_id,
              dueAt: Math.max(this.now(), probe.completedWork.available_at),
              ...(current.actionKey?.revision === probe.completedWork.action_revision && current.actionKey.issueProbe
                ? { issueProbe: current.actionKey.issueProbe } : {}) };
            current.lastError = { stage: result.stage, code: result.code };
            await this.persist(current);
            return { status: current.state, durable: true };
          }
          current.attempt += 1;
          current.lastError = { stage: result.stage, code: result.code };
          if (current.attempt >= 3) {
            current.state = "failed";
            current.dueAt = null;
            current.actionKey = null;
            current.lastError = { stage: result.stage, code: result.code };
          } else {
            current.state = "retry_scheduled";
            current.dueAt = Math.max(this.now(), result.retryAt);
            if (result.decisionId && probe.completedWork && probe.completedWork.decision_id === result.decisionId
              && probe.completedWork.status === "pending" && probe.completedWork.available_at === result.retryAt) {
              current.dueAt = probe.completedWork.available_at;
              current.actionKey = { roomId: identity.roomId, actorId: probe.completedWork.bot_id,
                revision: probe.completedWork.action_revision, decisionId: probe.completedWork.decision_id, dueAt: current.dueAt,
                ...(current.actionKey?.revision === probe.completedWork.action_revision && current.actionKey.issueProbe
                  ? { issueProbe: current.actionKey.issueProbe } : {}) };
            } else if (result.decisionId) {
              current.state = "failed";
              current.dueAt = null;
              current.lastError = { stage: "complete", code: "invalid_completion" };
            }
          }
        } else if (result.kind === "idle") {
          const legitimateIdle = result.reason === "missing" ? !probe.room
            : result.reason === "terminal" ? probe.room.status === "finished"
              : ["playing", "heroes"].includes(probe.room.status) && (probe.pendingWorkCount ?? 0) === 0;
          if (!legitimateIdle || unresolvedIntents) {
            current.state = "failed";
            current.dueAt = null;
            current.actionKey = null;
            current.lastError = { stage: "complete", code: "invalid_completion" };
          } else {
            current.state = "idle";
            current.dueAt = null;
            current.actionKey = null;
            current.lastError = null;
          }
        } else {
          current.state = "failed";
          current.dueAt = null;
          current.actionKey = null;
          current.lastError = { stage: result.stage, code: result.code };
        }
        await this.persist(current);
        return { status: current.state, durable: true };
      });
      const afterCompletion = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (afterCompletion) {
        const nextObligation = result.kind === "committed_or_stale"
          ? result.next.kind === "bot" ? "bot_action" : result.next.kind === "timer" ? "timer"
            : result.next.reason === "human" ? "human_action" : "terminal"
          : result.kind === "idle" ? result.reason === "human" ? "human_action" : "terminal"
            : result.kind === "deferred" || result.kind === "retryable_error" ? "retry"
              : result.kind === "failed" ? "invalid" : "none";
        await emitBotProgressIssueDiagnostic(this.timingContext(), this.progressIssueFacts(afterCompletion), {
          stage: afterCompletion.state === "failed" ? result.kind === "idle" ? "idle_mismatch" : "terminal_failure" : "successor_scheduled",
          result: afterCompletion.state === "failed" ? "failed"
            : afterCompletion.state === "idle" ? "idle" : afterCompletion.state === "retry_scheduled" ? "retry" : "scheduled",
          obligation: nextObligation, runtimeState: afterCompletion.state,
          generation: afterCompletion.generation, dueAt: afterCompletion.dueAt ?? undefined,
          watchdogAt: afterCompletion.watchdogAt ?? undefined, alarmAt: await this.state.storage.getAlarm(),
          attempt: afterCompletion.attempt, errorCode: afterCompletion.lastError?.code,
          blockedReason: afterCompletion.lastError?.code,
          ...(afterCompletion.actionKey?.issueProbe?.effect === "bumper_harvest"
            ? { candidateCount: afterCompletion.actionKey.issueProbe.availableCount,
              nextActorSeat: afterCompletion.actionKey.issueProbe.actorSeat,
              deadlineState: afterCompletion.actionKey.issueProbe.completeAt ? "settlement" as const
                : afterCompletion.actionKey.issueProbe.choiceDeadlineAt ? "choice" as const : "none" as const,
              ...(afterCompletion.actionKey.issueProbe.choiceDeadlineAt ? { choiceDeadlineAt: afterCompletion.actionKey.issueProbe.choiceDeadlineAt } : {}),
              ...(afterCompletion.actionKey.issueProbe.completeAt ? { completeAt: afterCompletion.actionKey.issueProbe.completeAt } : {}) }
            : {}),
        });
      }
      if (afterCompletion && (normalizeBotTestLifecycle(afterCompletion.lifecycle).closure === "draining"
        || normalizeBotTestLifecycle(afterCompletion.lifecycle).smokeExpiresAt !== null && probe.room?.status === "finished")) {
        await this.requestLifecycleStop(identity);
      }
      return Response.json(completion);
    }

    if (path === "/status" && request.method === "POST") {
      try { return Response.json(await this.responseState(identity)); }
      catch { return Response.json({ error: "Room identity mismatch." }, { status: 409 }); }
    }

    return Response.json({ error: "Not found." }, { status: 404 });
  }

  private async probeCompletion(identity: BotRoomIdentity, result: BotProgressCompletion) {
    const room = await this.env.DB.prepare("SELECT id, code, status, phase, pending_json FROM rooms WHERE id = ?")
      .bind(identity.roomId).first<RoomProbe>();
    const probe: { room: RoomProbe | null; nextWork?: WorkProbe | null; completedWork?: WorkProbe | null; pendingWorkCount?: number } = { room };
    if (!room || room.code !== identity.roomCode) return probe;
    if (result.kind === "committed_or_stale" && result.completedDecisionId) {
      probe.completedWork = await this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE decision_id = ? AND room_id = ?")
        .bind(result.completedDecisionId, identity.roomId).first<WorkProbe>();
    }
    if (result.kind === "retryable_error" && result.decisionId) {
      probe.completedWork = await this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE decision_id = ? AND room_id = ?")
        .bind(result.decisionId, identity.roomId).first<WorkProbe>();
    }
    if (result.kind === "failed" && result.decisionId) {
      probe.completedWork = await this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE decision_id = ? AND room_id = ?")
        .bind(result.decisionId, identity.roomId).first<WorkProbe>();
    }
    if (result.kind === "committed_or_stale" && result.next.kind === "bot") {
      if (result.next.actionKey.roomId !== identity.roomId) throw new Error("invalid bot action key");
      probe.nextWork = await this.env.DB.prepare("SELECT decision_id, bot_id, action_revision, status, available_at, lease_until, attempts FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?")
        .bind(identity.roomId, result.next.actionKey.actorId, result.next.actionKey.revision).first<WorkProbe>();
    }
    const waitingForHuman = result.kind === "idle" && result.reason === "human"
      || result.kind === "committed_or_stale" && result.next.kind === "idle" && result.next.reason === "human";
    if (waitingForHuman && room) {
      const pending = await this.env.DB.prepare("SELECT COUNT(*) AS count FROM bot_work WHERE room_id = ? AND status IN ('pending', 'claimed')")
        .bind(identity.roomId).first<{ count: number }>();
      probe.pendingWorkCount = pending?.count ?? 0;
    }
    return probe;
  }

  private applyNext(current: StoredBotProgress, next: BotProgressNext, probe: { room: RoomProbe | null; nextWork?: WorkProbe | null }) {
    if (next.kind === "idle") {
      if (next.reason === "terminal" && probe.room?.status !== "finished"
        || next.reason === "human" && (!probe.room || !["playing", "heroes"].includes(probe.room.status)
          || (probe.pendingWorkCount ?? 0) > 0)) {
        current.state = "failed";
        current.dueAt = null;
        current.lastError = { stage: "reconcile", code: "invalid_completion" };
        current.actionKey = null;
        return;
      }
      current.state = "idle";
      current.dueAt = null;
      current.lastError = null;
      current.actionKey = null;
      return;
    }
    if (next.kind === "timer") {
      const canonicalDue = probe.room ? parseCanonicalTimer(probe.room) : null;
      if (probe.room && hasCanonicalImmediateCheckpoint(probe.room) && next.dueAt <= this.now() + 1_000) {
        current.state = "scheduled";
        current.dueAt = this.now();
        current.lastError = null;
        current.actionKey = null;
        return;
      }
      if (canonicalDue === null || canonicalDue !== next.dueAt) {
        current.state = "failed";
        current.dueAt = null;
        current.lastError = { stage: "reconcile", code: "invalid_completion" };
        current.actionKey = null;
        return;
      }
      current.state = "scheduled";
      current.dueAt = next.dueAt;
      current.lastError = null;
      current.actionKey = null;
      return;
    }

    const work = probe.nextWork;
    if (!work || work.decision_id !== next.decisionId || work.bot_id !== next.actionKey.actorId
      || work.action_revision !== next.actionKey.revision) {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "work_missing" };
      current.actionKey = null;
      return;
    }
    if (work.status === "consumed") {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "same_key_still_eligible" };
      current.actionKey = null;
      return;
    }
    if (work.status === "claimed") {
      if ((work.lease_until ?? 0) > this.now() && next.dueAt === work.lease_until) {
        current.state = "scheduled";
        current.dueAt = work.lease_until;
        current.actionKey = null;
        current.lastError = null;
        return;
      }
      if ((work.lease_until ?? 0) <= this.now() && next.dueAt >= this.now()) {
        current.state = "scheduled";
        current.dueAt = next.dueAt;
        current.actionKey = { ...next.actionKey, decisionId: next.decisionId, dueAt: next.dueAt };
        current.lastError = null;
        return;
      }
    }
    if (work.status !== "pending" || work.available_at !== next.dueAt) {
      current.state = "failed";
      current.dueAt = null;
      current.lastError = { stage: "reconcile", code: "invalid_completion" };
      current.actionKey = null;
      return;
    }
    current.state = "scheduled";
    current.dueAt = next.dueAt;
    current.actionKey = { ...next.actionKey, decisionId: next.decisionId, dueAt: next.dueAt };
    current.lastError = null;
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
      const state = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
      if (!state) {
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
      const now = this.now();
      const alarmEntryAt = now;
      const lifecycle = normalizeBotTestLifecycle(state.lifecycle);
      if (!mayScheduleBotTestWork(lifecycle)) {
        await this.persist({ ...state, lifecycle });
        return null;
      }
      for (const [id, intent] of Object.entries(state.mutationIntents)) if (intent.expiresAt <= now) delete state.mutationIntents[id];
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
        if (state.state === "issued" || state.state === "running") state.watchdogAt = Math.max(state.watchdogAt ?? now, intentDue);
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
        state.state = "failed";
        state.lastError = { stage: "queue_send", code: "transport_exhausted" };
        state.ticketId = null;
        state.watchdogAt = null;
        state.dueAt = null;
        await this.persist(state);
        return null;
      }
      if (state.state === "scheduled" || state.state === "retry_scheduled") {
        state.generation += 1;
        state.state = "issued";
        state.ticketId = this.uuid();
        state.runToken = null;
        state.watchdogAt = now + ISSUED_WATCHDOG_MS;
        state.dueAt = Math.max(now, state.dueAt ?? now);
        state.transportAttempts = 0;
      } else if (state.state === "issued") {
        state.watchdogAt = now + ISSUED_WATCHDOG_MS;
      }
      state.transportAttempts += 1;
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
    if (snapshot.kind === "running") {
      await this.recoverRunning(snapshot.state);
      return;
    }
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
        throw new Error("test-only Queue send failure");
      }
      const sendStartedAt = this.now();
      await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_start", 0,
        snapshot.state.transportAttempts, sendStartedAt);
      await this.env.BOT_CONTINUATIONS.send(snapshot.ticket);
      const sendEndedAt = this.now();
      await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_end", sendEndedAt - sendStartedAt,
        snapshot.state.transportAttempts, sendEndedAt);
    } catch {
      const sendFailedAt = this.now();
      await this.emitRuntimeTiming(diagnostics, snapshot.state, "queue_send_failed", 0,
        snapshot.state.transportAttempts, sendFailedAt);
      await this.serialized(async () => {
        const current = await this.load(snapshot.state);
        if (current.generation !== snapshot.state.generation || current.ticketId !== snapshot.state.ticketId || current.state !== "issued") return;
        if (current.transportAttempts >= MAX_QUEUE_TRANSPORT_ATTEMPTS) {
          current.state = "failed";
          current.dueAt = null;
          current.ticketId = null;
          current.watchdogAt = null;
          current.lastError = { stage: "queue_send", code: "transport_exhausted" };
        } else {
          current.lastError = { stage: "queue_send", code: "queue_send_failed" };
          current.watchdogAt = this.now() + QUEUE_TRANSPORT_RETRY_MS[Math.min(current.transportAttempts - 1, 1)];
        }
        await this.persist(current);
      });
      // The watchdog owns retrying the same persisted ticket. Returning
      // normally avoids an immediate platform alarm retry racing that policy.
    }
  }

  private ticket(state: StoredBotProgress): BotProgressTicket {
    return { version: 2, roomId: state.roomId, roomCode: state.roomCode, generation: state.generation, ticketId: state.ticketId! };
  }

  private async recoverRunning(observed: StoredBotProgress) {
    const diagnostics = this.timingContext();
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
        return;
      }
      if (room.code !== observed.roomCode) {
        await this.setTerminal(observed, "failed", { stage: "reconcile", code: "room_identity_mismatch" });
        return;
      }
      lease = await this.env.DB.prepare(`SELECT
        (SELECT lease_until FROM bot_room_scheduler WHERE room_id = ?) AS room_lease_until,
        (SELECT MAX(lease_until) FROM bot_work WHERE room_id = ? AND status = 'claimed') AS work_lease_until`)
        .bind(observed.roomId, observed.roomId).first<LeaseProbe>();
    } catch {
      await this.deferRecovery(observed, this.now() + 2_000, { stage: "d1_read", code: "d1_unavailable" });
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
        attempt: observed.attempt, leaseValid: true,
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
    await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, {
      stage: "recovery_completed", result: "recovered", runtimeState: current?.state ?? "absent",
      generation: current?.generation ?? observed.generation, dueAt: current?.dueAt ?? undefined,
      watchdogAt: current?.watchdogAt ?? undefined, alarmAt: await this.state.storage.getAlarm(),
      attempt: observed.attempt, leaseValid: false,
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
