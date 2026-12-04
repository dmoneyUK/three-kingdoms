import type { BotRoomIdentity } from "./bot-progress";

export const BOT_TEST_SMOKE_FALLBACK_MS = 210_000;
export const BOT_TEST_STOP_MAX_ATTEMPTS = 3;
export const BOT_TEST_STOP_MAX_AGE_MS = 90_000;
export const BOT_TEST_STOP_RECOVERY_MS = 1_000;
export const BOT_TEST_STOP_EVENT_KEY = "all-bot-test-lifecycle-stop-v1";
export const BOT_TEST_STOP_HISTORY_MARKER = "All-Bot test stopped by test lifecycle.";

export type BotTestLifecycleClosure = "none" | "draining" | "closed" | "failed";
export type BotTestLifecycle = {
  smokeExpiresAt: number | null;
  stopRequestedAt: number | null;
  closure: BotTestLifecycleClosure;
  attempt: number;
  lastError: string | null;
};

export type BotTestLifecycleRoom = {
  id: string;
  code: string;
  host_player_id: string;
  status: string;
  phase: string | null;
  turn_epoch: number;
  turn_seat: number | null;
  pending_json: string | null;
  log_json: string | null;
  test_room: number;
};

export type BotTestLifecyclePlayer = {
  id: string;
  seat: number;
  controller_type: string;
  is_test_player: number;
};

export type BotTestLifecycleProbe = {
  room: BotTestLifecycleRoom;
  players: BotTestLifecyclePlayer[];
  pendingWorkCount: number;
  claimedWorkCount: number;
  roomLeaseToken: string | null;
  roomLeaseUntil: number;
  maxWorkLeaseUntil: number | null;
  claimedWithoutLease: boolean;
  stopMarkerPresent: boolean;
};

export type BotTestLifecycleStopResult = {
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

type LifecycleDatabase = Pick<D1Database, "prepare" | "batch">;

export function initialBotTestLifecycle(): BotTestLifecycle {
  return { smokeExpiresAt: null, stopRequestedAt: null, closure: "none", attempt: 0, lastError: null };
}

export function normalizeBotTestLifecycle(value: unknown): BotTestLifecycle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return initialBotTestLifecycle();
  const source = value as Record<string, unknown>;
  return {
    smokeExpiresAt: isSafeTimestamp(source.smokeExpiresAt) ? source.smokeExpiresAt : null,
    stopRequestedAt: isSafeTimestamp(source.stopRequestedAt) ? source.stopRequestedAt : null,
    closure: ["none", "draining", "closed", "failed"].includes(String(source.closure))
      ? source.closure as BotTestLifecycleClosure : "none",
    attempt: Number.isSafeInteger(source.attempt) && Number(source.attempt) >= 0
      && Number(source.attempt) <= BOT_TEST_STOP_MAX_ATTEMPTS ? Number(source.attempt) : 0,
    lastError: typeof source.lastError === "string" && /^[a-z0-9_]{1,48}$/.test(source.lastError)
      ? source.lastError : null,
  };
}

function isSafeTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function armBotTestSmokeLifecycle(lifecycle: BotTestLifecycle, now: number): BotTestLifecycle {
  if (lifecycle.closure !== "none" || lifecycle.stopRequestedAt !== null) throw new Error("lifecycle_already_stopping");
  if (lifecycle.smokeExpiresAt !== null) return lifecycle;
  return { ...lifecycle, smokeExpiresAt: now + BOT_TEST_SMOKE_FALLBACK_MS };
}

export function requestBotTestLifecycleStop(lifecycle: BotTestLifecycle, now: number): BotTestLifecycle {
  if (lifecycle.closure === "closed" || lifecycle.closure === "failed") return lifecycle;
  if (lifecycle.stopRequestedAt !== null) return lifecycle;
  return { ...lifecycle, stopRequestedAt: now, closure: "draining", attempt: 0, lastError: null };
}

/** The DO must never grant work after the durable stop latch has been written. */
export function mayScheduleBotTestWork(lifecycle: BotTestLifecycle | null | undefined) {
  return !lifecycle || lifecycle.closure === "none" && lifecycle.stopRequestedAt === null;
}

export function lifecycleAlarmPurpose(lifecycle: BotTestLifecycle, now: number) {
  if (lifecycle.closure === "closed" || lifecycle.closure === "failed") return "terminal" as const;
  if (lifecycle.closure === "draining" || lifecycle.stopRequestedAt !== null) return "drain" as const;
  if (lifecycle.smokeExpiresAt !== null && lifecycle.smokeExpiresAt <= now) return "expire" as const;
  return "runtime" as const;
}

export type LifecycleDrainGate = {
  now: number;
  lifecycle: BotTestLifecycle;
  runtimeState: string;
  runtimeWatchdogAt: number | null;
  activeMutationExpiries: number[];
  roomLeaseUntil: number;
  maxWorkLeaseUntil: number | null;
  claimedWithoutLease: boolean;
};

export type LifecycleDrainPlan = { kind: "open" | "expire" | "closed" | "failed" | "close" }
  | { kind: "wait"; wakeAt: number; reason: "writer" | "lease" | "intent" };

/** Pure virtual-clock decision shared by DO alarms and the lifecycle regressions. */
export function planBotTestLifecycleDrain(input: LifecycleDrainGate): LifecycleDrainPlan {
  const { now, lifecycle } = input;
  const purpose = lifecycleAlarmPurpose(lifecycle, now);
  if (purpose === "terminal") return { kind: lifecycle.closure };
  if (purpose === "expire") return { kind: "expire" };
  if (purpose === "runtime") return { kind: "open" };
  if (lifecycle.stopRequestedAt === null) return { kind: "failed" };
  if (lifecycle.attempt >= BOT_TEST_STOP_MAX_ATTEMPTS
    || now - lifecycle.stopRequestedAt >= BOT_TEST_STOP_MAX_AGE_MS) return { kind: "failed" };
  if (input.claimedWithoutLease) return { kind: "failed" };

  const liveIntents = input.activeMutationExpiries.filter((expiry) => expiry > now);
  const liveLeases = [input.roomLeaseUntil, input.maxWorkLeaseUntil ?? 0].filter((expiry) => expiry > now);
  const liveWriterWatchdog = input.runtimeState === "running" && input.runtimeWatchdogAt !== null && input.runtimeWatchdogAt > now
    ? [input.runtimeWatchdogAt] : [];
  if (input.runtimeState === "running" && input.runtimeWatchdogAt === null && liveLeases.length === 0 && liveIntents.length === 0) {
    return { kind: "failed" };
  }
  if (liveIntents.length) return { kind: "wait", wakeAt: Math.max(...liveIntents), reason: "intent" };
  if (liveLeases.length) return { kind: "wait", wakeAt: Math.max(...liveLeases), reason: "lease" };
  if (liveWriterWatchdog.length) return { kind: "wait", wakeAt: Math.max(...liveWriterWatchdog), reason: "writer" };
  return { kind: "close" };
}

export function isAuthorizedAllBotTestRoster(
  room: Pick<BotTestLifecycleRoom, "host_player_id" | "status" | "test_room">,
  players: readonly BotTestLifecyclePlayer[],
) {
  if (room.test_room !== 1) return false;
  const controllers = players.filter((player) => player.id === room.host_player_id
    && player.seat < 0 && player.controller_type === "test" && player.is_test_player === 1);
  if (controllers.length !== 1) return false;
  const seated = players.filter((player) => player.seat >= 0);
  if (seated.length > 4) return false;
  if (["heroes", "playing"].includes(room.status) && seated.length !== 4) return false;
  if (room.status !== "lobby" && room.status !== "heroes" && room.status !== "playing" && room.status !== "finished") return false;
  if (!players.every((player) => player.id === room.host_player_id
    || player.seat >= 0 && player.controller_type === "bot" && player.is_test_player === 0)) return false;
  if (!seated.every((player) => player.controller_type === "bot" && player.is_test_player === 0
    && player.seat >= 0 && player.seat < 4)) return false;
  return new Set(seated.map((player) => player.seat)).size === seated.length;
}

export async function inspectBotTestLifecycleRoom(database: LifecycleDatabase, identity: BotRoomIdentity, now: number) {
  const room = await database.prepare(`SELECT id, code, host_player_id, status, phase, turn_epoch, turn_seat,
      pending_json, log_json, test_room FROM rooms WHERE id = ? AND code = ?`)
    .bind(identity.roomId, identity.roomCode).first<BotTestLifecycleRoom>();
  if (!room) return { kind: "invalid" as const, errorCode: "room_identity_mismatch" };
  const playersResult = await database.prepare(`SELECT id, seat, controller_type, is_test_player
    FROM players WHERE room_id = ? ORDER BY seat, id`).bind(identity.roomId).all<BotTestLifecyclePlayer>();
  const players = playersResult.results ?? [];
  if (!isAuthorizedAllBotTestRoster(room, players)) return { kind: "invalid" as const, errorCode: "invalid_test_roster" };
  const [work, lease, marker] = await Promise.all([
    database.prepare(`SELECT
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END) AS claimed_count,
        MAX(CASE WHEN status = 'claimed' THEN lease_until END) AS max_work_lease_until,
        MAX(CASE WHEN status = 'claimed' AND lease_until IS NULL THEN 1 ELSE 0 END) AS claimed_without_lease
      FROM bot_work WHERE room_id = ?`).bind(identity.roomId)
      .first<{ pending_count: number | null; claimed_count: number | null; max_work_lease_until: number | null; claimed_without_lease: number | null }>(),
    database.prepare("SELECT lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?")
      .bind(identity.roomId).first<{ lease_token: string | null; lease_until: number }>(),
    database.prepare("SELECT 1 AS present FROM game_audit WHERE room_id = ? AND event_key = ? LIMIT 1")
      .bind(identity.roomId, BOT_TEST_STOP_EVENT_KEY).first<{ present: number }>(),
  ]);
  const snapshot: BotTestLifecycleProbe = {
    room, players,
    pendingWorkCount: work?.pending_count ?? 0,
    claimedWorkCount: work?.claimed_count ?? 0,
    roomLeaseToken: lease?.lease_token ?? null,
    roomLeaseUntil: lease?.lease_until ?? 0,
    maxWorkLeaseUntil: work?.max_work_lease_until ?? null,
    claimedWithoutLease: (work?.claimed_without_lease ?? 0) > 0,
    stopMarkerPresent: Boolean(marker),
  };
  const leaseActive = snapshot.roomLeaseUntil > now
    || (snapshot.maxWorkLeaseUntil ?? 0) > now
    || snapshot.claimedWithoutLease;
  if (leaseActive) return { kind: "busy" as const, snapshot, leaseActive: true,
    nextAttemptAt: Math.max(snapshot.roomLeaseUntil, snapshot.maxWorkLeaseUntil ?? 0) || null };
  return { kind: "ready" as const, snapshot, leaseActive: false };
}

export async function closeBotTestLifecycleRoom(database: LifecycleDatabase, identity: BotRoomIdentity, now: number): Promise<BotTestLifecycleStopResult> {
  const inspected = await inspectBotTestLifecycleRoom(database, identity, now);
  if (inspected.kind === "invalid") return failedResult(identity.roomId, inspected.errorCode);
  if (inspected.kind === "busy") return pendingResult(identity.roomId, inspected.snapshot, true, inspected.nextAttemptAt ?? undefined);
  const { snapshot } = inspected;
  const wasTerminal = snapshot.room.status === "finished";

  const closeRoom = database.prepare(`UPDATE rooms SET status = 'finished', phase = 'finished'
    WHERE id = ? AND code = ? AND host_player_id = ? AND test_room = 1
      AND status = ? AND phase IS ? AND turn_epoch = ? AND turn_seat IS ?
      AND status <> 'finished'
      AND pending_json IS ? AND log_json IS ?
      AND EXISTS (SELECT 1 FROM players AS controller WHERE controller.room_id = rooms.id
        AND controller.id = rooms.host_player_id AND controller.seat < 0
        AND controller.controller_type = 'test' AND controller.is_test_player = 1)
      AND NOT EXISTS (SELECT 1 FROM players AS participant WHERE participant.room_id = rooms.id
        AND participant.id <> rooms.host_player_id
        AND (participant.seat < 0 OR participant.controller_type <> 'bot' OR participant.is_test_player <> 0))
      AND (rooms.status NOT IN ('heroes','playing') OR
        (SELECT COUNT(*) FROM players AS bot WHERE bot.room_id = rooms.id AND bot.seat >= 0
          AND bot.controller_type = 'bot' AND bot.is_test_player = 0) = 4)
      AND (SELECT COUNT(*) FROM players AS bot WHERE bot.room_id = rooms.id AND bot.seat >= 0
        AND bot.controller_type = 'bot' AND bot.is_test_player = 0) <= 4
      AND NOT EXISTS (SELECT 1 FROM bot_room_scheduler AS scheduler WHERE scheduler.room_id = rooms.id AND scheduler.lease_until > ?)
      AND NOT EXISTS (SELECT 1 FROM bot_work AS work WHERE work.room_id = rooms.id AND work.status = 'claimed'
        AND (work.lease_until IS NULL OR work.lease_until > ?))`)
    .bind(identity.roomId, identity.roomCode, snapshot.room.host_player_id, snapshot.room.status, snapshot.room.phase,
      snapshot.room.turn_epoch, snapshot.room.turn_seat, snapshot.room.pending_json, snapshot.room.log_json, now, now);
  const auditMarker = database.prepare(`INSERT OR IGNORE INTO game_audit
      (room_id, event_key, event_type, actor_name, action, phase_before, phase_after,
       turn_seat_before, turn_seat_after, detail_json, created_at)
    SELECT ?, ?, 'test_lifecycle_stopped', 'Test lifecycle', ?, ?, 'finished', ?, ?, '{"outcome":"cancelled"}', ?
    WHERE changes() = 1`)
    .bind(identity.roomId, BOT_TEST_STOP_EVENT_KEY, BOT_TEST_STOP_HISTORY_MARKER,
      snapshot.room.phase, snapshot.room.turn_seat, snapshot.room.turn_seat, now);
  const staleRoomWork = database.prepare(`UPDATE bot_work SET status = 'stale', error_code = 'room_finished',
      lease_token = NULL, lease_until = NULL, updated_at = ?
    WHERE room_id = ? AND status IN ('pending', 'claimed') AND EXISTS (
      SELECT 1 FROM rooms WHERE id = ? AND code = ? AND host_player_id = ? AND test_room = 1 AND status = 'finished'
        AND EXISTS (SELECT 1 FROM players AS controller WHERE controller.room_id = rooms.id
          AND controller.id = rooms.host_player_id AND controller.seat < 0
          AND controller.controller_type = 'test' AND controller.is_test_player = 1)
        AND NOT EXISTS (SELECT 1 FROM players AS participant WHERE participant.room_id = rooms.id
          AND participant.id <> rooms.host_player_id
          AND (participant.seat < 0 OR participant.controller_type <> 'bot' OR participant.is_test_player <> 0)))`)
    .bind(now, identity.roomId, identity.roomId, identity.roomCode, snapshot.room.host_player_id);
  const releaseRoomLease = database.prepare(`UPDATE bot_room_scheduler SET lease_token = NULL, lease_until = 0, updated_at = ?
    WHERE room_id = ? AND lease_token IS ? AND lease_until = ? AND lease_until <= ?
      AND EXISTS (SELECT 1 FROM rooms WHERE id = ? AND code = ? AND test_room = 1 AND status = 'finished')`)
    .bind(now, identity.roomId, snapshot.roomLeaseToken, snapshot.roomLeaseUntil, now,
      identity.roomId, identity.roomCode);

  try {
    await database.batch([closeRoom, auditMarker, staleRoomWork, releaseRoomLease]);
  } catch {
    return failedResult(identity.roomId, "close_batch_failed");
  }

  const readback = await inspectBotTestLifecycleRoom(database, identity, now);
  if (readback.kind === "invalid") return failedResult(identity.roomId, readback.errorCode);
  if (readback.kind === "busy") return pendingResult(identity.roomId, readback.snapshot, true, readback.nextAttemptAt ?? undefined);
  if (readback.snapshot.room.status !== "finished" || readback.snapshot.pendingWorkCount !== 0
    || readback.snapshot.claimedWorkCount !== 0 || readback.snapshot.roomLeaseUntil > now
    || (readback.snapshot.maxWorkLeaseUntil ?? 0) > now || readback.snapshot.claimedWithoutLease) {
    return pendingResult(identity.roomId, readback.snapshot, false);
  }
  if (readback.snapshot.room.status !== "finished") return pendingResult(identity.roomId, readback.snapshot, false);
  const closure = readback.snapshot.stopMarkerPresent ? "closed"
    : wasTerminal || readback.snapshot.room.status === "finished" ? "already_terminal" : "closed";
  return {
    roomId: identity.roomId, closure, runtimeIdle: false,
    pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false,
  };
}

export function lifecycleClosureOutcome(roomStatus: string, stopMarkerPresent: boolean) {
  if (roomStatus !== "finished") return "pending" as const;
  return stopMarkerPresent ? "closed" as const : "already_terminal" as const;
}

export function lifecycleReadbackVerified(input: {
  roomStatus: string;
  pendingWorkCount: number;
  claimedWorkCount: number;
  leaseActive: boolean;
  runtimeIdle: boolean;
  alarmActive: boolean;
  lifecycleClosure: BotTestLifecycleClosure;
}) {
  return input.lifecycleClosure === "closed" && input.roomStatus === "finished"
    && input.pendingWorkCount === 0 && input.claimedWorkCount === 0
    && !input.leaseActive && input.runtimeIdle && !input.alarmActive;
}

export function botTestLifecycleCleanupDeadline(smokeStartedAt: number, now: number) {
  return Math.min(now + 20_000, smokeStartedAt + BOT_TEST_SMOKE_FALLBACK_MS);
}

function pendingResult(roomId: string, snapshot: BotTestLifecycleProbe, leaseActive: boolean, nextAttemptAt?: number): BotTestLifecycleStopResult {
  return { roomId, closure: "pending", runtimeIdle: false, pendingWorkCount: snapshot.pendingWorkCount,
    claimedWorkCount: snapshot.claimedWorkCount, leaseActive, ...(nextAttemptAt ? { nextAttemptAt } : {}) };
}

function failedResult(roomId: string, errorCode: string): BotTestLifecycleStopResult {
  return { roomId, closure: "failed", runtimeIdle: false, pendingWorkCount: 0,
    claimedWorkCount: 0, leaseActive: false, errorCode };
}
