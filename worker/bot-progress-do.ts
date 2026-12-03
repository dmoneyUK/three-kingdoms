import {
  isBotProgressTicket,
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

type StorageLike = {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
};

type D1Like = Pick<D1Database, "prepare">;

export type BotProgressDurableObjectState = { storage: StorageLike };

export type BotProgressDurableObjectEnv = {
  DB: D1Like;
  BOT_CONTINUATIONS: { send(message: BotProgressTicket): Promise<void> };
  WTK_TEST_CAPABILITIES?: string;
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
};

type RoomProbe = { id: string; code: string; status: string; phase: string | null; pending_json: string | null };
type WorkProbe = { decision_id: string; bot_id: string; action_revision: string; status: string; available_at: number; lease_until: number | null; attempts: number };
type LeaseProbe = { room_lease_until: number | null; work_lease_until: number | null };

const STORAGE_KEY = "bot-progress.runtime.v2";
const LEGACY_WAKE_KEY = "wake";
const TEST_QUEUE_SEND_FAILURES_KEY = "bot-progress.test.queue-send-failures";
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
    return { kind: "bot", actionKey: { roomId: key.roomId, actorId: key.actorId, revision: key.revision }, decisionId: next.decisionId, dueAt: next.dueAt };
  }
  if (next.kind === "timer" && validDue(next.dueAt)) return { kind: "timer", dueAt: next.dueAt };
  if (next.kind === "idle" && ["human", "terminal"].includes(String(next.reason))) {
    return { kind: "idle", reason: next.reason as "human" | "terminal" };
  }
  return null;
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
    attempt: 0, transportAttempts: 0, lastError: null, actionKey: null, mutationVersion: 0, mutationIntents: {}, completedTicketId: null, completedRunToken: null };
}

function earliestIntentExpiry(state: StoredBotProgress) {
  const due = Object.values(state.mutationIntents).map(({ expiresAt }) => expiresAt).filter(validDue);
  return due.length ? Math.min(...due) : null;
}

function nextAlarmAt(state: StoredBotProgress) {
  const scheduleDue = Object.keys(state.mutationIntents).length || state.state === "issued" || state.state === "running" ? null : state.dueAt;
  const candidates = [scheduleDue, state.watchdogAt, earliestIntentExpiry(state)].filter((value): value is number => value !== null && Number.isSafeInteger(value));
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

  private async serialized<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.mutationTail;
    let release = () => {};
    this.mutationTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await work(); } finally { release(); }
  }

  private async load(identity: BotRoomIdentity) {
    const current = await this.state.storage.get<StoredBotProgress>(STORAGE_KEY);
    if (!current) return initialState(identity);
    if (current.roomId !== identity.roomId || current.roomCode !== identity.roomCode) throw new Error("bot_progress_room_identity_mismatch");
    return current;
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
      if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 1) {
        return Response.json({ error: "A single local Queue send failure may be injected." }, { status: 400 });
      }
      await this.state.storage.put(TEST_QUEUE_SEND_FAILURES_KEY, count);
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

    if (path === "/prepare-mutation" && request.method === "POST") {
      const now = this.now();
      if (!validMutationId(body.mutationId) || !validDue(body.expiresAt) || body.expiresAt <= now
        || body.expiresAt > now + MUTATION_EXECUTION_BOUND_MS) return Response.json({ error: "Invalid mutation intent." }, { status: 400 });
      try {
        const state = await this.serialized(async () => {
          const current = await this.load(identity);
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
        if (!state) return Response.json({ error: "Too many active room mutations." }, { status: 503 });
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
          const durable = current.state === "scheduled" || current.state === "retry_scheduled" || current.state === "issued"
            || current.state === "running" || Object.keys(current.mutationIntents).length > 0;
          return { status: current.state, durable };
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
              dueAt: Math.max(this.now(), probe.completedWork.available_at) };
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
                revision: probe.completedWork.action_revision, decisionId: probe.completedWork.decision_id, dueAt: current.dueAt };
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
      return { kind: "send" as const, state: structuredClone(state), ticket: this.ticket(state) };
    });

    if (!snapshot) return;
    if (snapshot.kind === "running") {
      await this.recoverRunning(snapshot.state);
      return;
    }
    try {
      const injectedFailures = this.env.WTK_TEST_CAPABILITIES === "1"
        ? await this.state.storage.get<number>(TEST_QUEUE_SEND_FAILURES_KEY) ?? 0
        : 0;
      if (injectedFailures > 0) {
        await this.state.storage.put(TEST_QUEUE_SEND_FAILURES_KEY, injectedFailures - 1);
        throw new Error("test-only Queue send failure");
      }
      await this.env.BOT_CONTINUATIONS.send(snapshot.ticket);
    } catch {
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
      return;
    }
    await this.serialized(async () => {
      const current = await this.load(observed);
      if (current.state !== "running" || current.generation !== observed.generation || current.ticketId !== observed.ticketId
        || current.runToken !== observed.runToken) return;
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
