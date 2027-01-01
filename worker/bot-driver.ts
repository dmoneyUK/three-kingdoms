import type { BotPolicy } from "../ai/decision-router";
import { roomAvailabilityLimit } from "../game/room-availability";
import {
  attachBotExecutionContext,
  createBotActionPrincipal,
  createBotExecutionContext,
} from "./bot-principal";
import { emitBotDiagnostic, emitBotProgressIssueDiagnostic, emitTargetCardIssueDiagnostic, isBotWorkStatus,
  opaqueReference, type BotErrorCode, type BotProgressIssueFacts, type BotSchedulerDiagnosticContext, type BotWorkStatus } from "./bot-diagnostics";
import { canonicalRoomStamp } from "./bot-obligation-proof";
import {
  isBotActionOutcome,
  type BotActionOutcome,
  type BotActionOutcomeBase,
} from "./bot-outcome";
import { createBotRuntimeCounters, type BotRuntimeCounters } from "./bot-runtime-counters";
import { BotMutationPrepareError, botMutationGuardedDatabase, createBotD1AccessStats,
  finishLocalBotD1AwaitEvidence, startLocalBotD1AwaitEvidence,
  withBotD1AccessStats, withBotMutationGuard } from "./bot-mutation-guard";
import {
  createBotContinuationEvent,
  persistAndPublishBotContinuation,
  sampleBotDelayMs,
  type BotContinuationDelivery,
  type BotContinuationTransport,
} from "./bot-continuation-transport";
import {
  authoritativeBotActor,
  type BotProgressRecovery,
  type LegacyBotProgressRecovery,
  type BotRoomWakeTransport,
  type BotProgressCompletion,
  type BotProgressErrorCode,
  type BotProgressStage,
  type BotRoomIdentity,
  type BotProgressTicket,
  type BotSuccessorObservation,
  type BotActionIssueProbe,
  type BotHarvestIssueProbe,
  type BotTargetCardIssueProbe,
} from "./bot-progress";

type BotStepInput = {
  code: string;
  botId: string;
  actionRevision?: string;
  decisionId?: string;
  diagnostics?: BotSchedulerDiagnosticContext;
  mockPolicy?: BotPolicy;
  runtimeCounters?: BotRuntimeCounters;
  runtimeFence?: { runToken: string; roomLeaseToken: string; workLeaseToken: string };
};

type BotWorkRow = {
  decision_id: string;
  room_id: string;
  bot_id: string;
  action_revision: string;
  status: string;
  attempts: number;
  available_at: number;
  created_at: number;
  lease_token: string | null;
  lease_until: number | null;
  budget_reserved: number;
};

type BotRoomRow = { id: string; code: string; bot_count: number };
type SchedulerOptions = {
  maxRoomsPerWakeup?: number;
  maxStepsPerWakeup?: number;
  roomCode?: string;
  captureRuntimeCounters?: boolean;
  /** Queue consumer/local continuation transport. */
  continuationTransport?: BotContinuationTransport;
  /** Independent room alarm armed before a canonical D1 mutation. */
  continuationRecovery?: LegacyBotProgressRecovery;
  /** Queue wake for canonical timer checkpoints with no eligible Bot actor. */
  roomWakeTransport?: BotRoomWakeTransport;
  delivery?: BotContinuationDelivery;
  /** A Queue/DO wake must be retried when durable work is not yet safe to ack. */
  queueWake?: boolean;
  clock?: () => number;
  random?: () => number;
};
type BotDispatchResult = BotActionOutcome;

const MAX_ATTEMPTS = 3;
// This is a cumulative per-room safety budget, not the Queue scheduler step
// allowance. Each Queue delivery still executes exactly one canonical action;
// D69's Staging evidence showed 200 decisions could be consumed by a live
// match before a legal terminal result, so the compatible Staging migration
// raises only this bounded room budget to 400.
const MAX_ROOM_ACTIONS = 400;
const ROOM_LEASE_MS = 60_000;
const WORK_LEASE_MS = 60_000;
const MAX_ROOMS_PER_WAKEUP = 8;
const LIVE_HUMAN_PRESENCE_MS = 90_000;
const RECENT_ROOM_ACTIVITY_MS = 5 * 60_000;
export const BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP = 4;

export type BotSchedulerSummary = {
  roomsConsidered: number;
  roomsLocked: number;
  steps: number;
  consumed: number;
  waitingForHuman: number;
  unsupported: number;
  stale: number;
  failed: number;
  retries: number;
  skippedLocked: number;
  runtimeCounters?: BotRuntimeCounters;
};

/**
 * Cloudflare acknowledges a Queue batch when the consumer returns normally.
 * A scheduler retry is therefore an explicit negative acknowledgement: keep
 * the message available for redelivery instead of silently losing the next
 * Bot wake after a post-commit or dispatch interruption.
 */
export function assertBotQueueAckSafe(outcome: Pick<BotSchedulerSummary, "retries">) {
  if (outcome.retries > 0) throw new Error("bot_queue_retry_required");
}

async function loadRoomRouteHandlers() {
  // Keep the Cloudflare-only room route out of the Worker entry's eager module
  // graph. Ordinary Node SSR/fast-test imports must not load cloudflare:workers.
  return import("../app/api/rooms/route");
}

async function runBotStepInternal(_db: Pick<D1Database, "prepare">, input: BotStepInput, compactResult: boolean): Promise<Response | BotActionOutcome> {
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
  const invalidInput = { decisionId: input.decisionId ?? "invalid", actorId: input.botId ?? "invalid", actionRevision: input.actionRevision ?? "invalid", kind: "failed" as const, errorCode: "dispatch_rejected" as const, retryable: false };
  if (!code || !input.botId) return compactResult ? invalidInput : Response.json({ error: "A room code and bot ID are required." }, { status: 400 });
  const { beginBotCompactProjection, botControllerSnapshot, endBotCompactProjection, POST: postRoom } = await loadRoomRouteHandlers();
  // Timer settlement belongs to executeBotProgressOne, where it is protected
  // by a durable DO mutation intent. Decision inspection remains read-only.
  const room = await botControllerSnapshot(code, false);
  if (!room) return compactResult ? { ...invalidInput, actorId: input.botId, actionRevision: input.actionRevision ?? "missing", errorCode: "dispatch_rejected" } : Response.json({ error: "Room not found." }, { status: 404 });
  if (!room.botIds.includes(input.botId)) return compactResult ? { ...invalidInput, actorId: input.botId, actionRevision: room.actionRevision, errorCode: "dispatch_rejected" } : Response.json({ error: "The requested actor is not a bot in this room." }, { status: 403 });
  const decisionId = input.decisionId ?? crypto.randomUUID();
  const requestedRevision = input.actionRevision ?? room.actionRevision;
  const correlation = { decisionId, actorId: input.botId, actionRevision: requestedRevision } satisfies BotActionOutcomeBase;
  if (input.actionRevision && input.actionRevision !== room.actionRevision) {
    return compactResult ? { ...correlation, kind: "stale", reason: "revision_changed" }
      : Response.json({ error: "The bot decision is stale." }, { status: 409 });
  }
  if (!room.eligibleBotIds.includes(input.botId)) {
    return compactResult ? { ...correlation, kind: "waiting_for_human" }
      : Response.json({ state: "waiting_for_human", actionRevision: room.actionRevision });
  }

  const context = compactResult
    ? createBotExecutionContext(correlation, { roomId: room.roomId, roomCode: code },
      input.diagnostics?.enabled === true && input.diagnostics?.privateStagingEnabled === true, input.runtimeCounters)
    : null;
  const principalBase = createBotActionPrincipal({
    roomId: room.roomId,
    botId: input.botId,
    actionRevision: room.actionRevision,
    decisionId,
    ...(input.runtimeFence ? { runtimeFence: input.runtimeFence } : {}),
    ...(input.diagnostics ? { diagnostics: input.diagnostics } : {}),
    ...(input.mockPolicy ? { mockPolicy: input.mockPolicy } : {}),
  });
  const principal = context ? attachBotExecutionContext(principalBase, context) : principalBase;
  const actionBody = JSON.stringify({ action: "bot_step", code, token: "" });
  if (input.runtimeCounters) input.runtimeCounters.requestJsonEncodes += 1;
  const actionRequest = new Request("https://internal.invalid/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: actionBody,
  });
  if (compactResult) beginBotCompactProjection(code, context!.projectionToken, context!);
  let actionResponse: Response;
  try {
    actionResponse = await postRoom(actionRequest, principal);
  } finally {
    if (compactResult) endBotCompactProjection(code, context!.projectionToken);
  }
  if (compactResult) {
    const outcome = context!.outcome;
    await emitBotProgressIssueDiagnostic(input.diagnostics,
      botProgressIssueFacts({ roomId: room.roomId, roomCode: code }, room, decisionId, input.diagnostics?.ticketId), {
        stage: "canonical_response", dispatchHttpStatus: actionResponse.status,
        dispatchOutcome: isBotActionOutcome(outcome) ? outcome.kind : "unknown",
        canonicalAction: context!.canonicalAction,
        canonicalProofPresent: Boolean(context!.commit),
        ...(outcome && "errorCode" in outcome ? { blockedReason: outcome.errorCode } : {}),
      });
  }
  if (compactResult) {
    // The live scheduler consumes the private typed value.  A Response is
    // deliberately not parsed or re-encoded between the canonical executor
    // and the scheduler; a missing proof is an ambiguous retryable result.
    return context!.outcome ?? { ...correlation, kind: "failed", errorCode: "malformed_result", retryable: true };
  }
  let payload: unknown;
  try {
    if (input.runtimeCounters) input.runtimeCounters.responseJsonParses += 1;
    payload = await actionResponse.json();
  } catch {
    return Response.json({ error: "The internal bot action returned an invalid response." }, { status: 502 });
  }
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const safePayload = { ...(payload as Record<string, unknown>) };
    delete safePayload.drawnCards;
    if (safePayload.room && typeof safePayload.room === "object" && !Array.isArray(safePayload.room)) {
      const safeRoom = { ...(safePayload.room as Record<string, unknown>) };
      delete safeRoom.myHand;
      delete safeRoom.myHeroOptions;
      safePayload.room = safeRoom;
    }
    return Response.json(safePayload, { status: actionResponse.status });
  }
  return Response.json({ error: "The internal bot action returned an invalid payload." }, { status: 502 });
}

export async function runBotStep(_db: Pick<D1Database, "prepare">, input: BotStepInput): Promise<Response> {
  const result = await runBotStepInternal(_db, input, false);
  return result instanceof Response ? result : Response.json({ error: "The internal bot action returned no human response." }, { status: 502 });
}

export async function runBotStepOutcome(_db: Pick<D1Database, "prepare">, input: BotStepInput): Promise<BotActionOutcome> {
  const candidate = await runBotStepInternal(_db, { ...input, decisionId: input.decisionId ?? crypto.randomUUID() }, true);
  if (isBotActionOutcome(candidate)) return candidate;
  return {
    decisionId: input.decisionId ?? "missing",
    actorId: input.botId,
    actionRevision: input.actionRevision ?? "missing",
    kind: "failed",
    errorCode: "malformed_result",
    retryable: true,
  };
}

async function acquireRoomLease(db: Pick<D1Database, "prepare">, roomId: string, now: number, leaseToken: string) {
  const result = await db.prepare(`INSERT INTO bot_room_scheduler
    (room_id, lease_token, lease_until, actions_reserved, created_at, updated_at)
    SELECT ?, ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))
    ON CONFLICT(room_id) DO UPDATE SET lease_token = excluded.lease_token,
      lease_until = excluded.lease_until, updated_at = excluded.updated_at
    WHERE bot_room_scheduler.lease_until <= ?
      AND EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))`)
    .bind(roomId, leaseToken, now + ROOM_LEASE_MS, now, now, roomId, now, roomId).run();
  return (result.meta.changes ?? 0) > 0;
}

async function markWork(
  db: Pick<D1Database, "prepare">,
  work: BotWorkRow,
  status: BotWorkStatus,
  errorCode: BotErrorCode,
  now: number,
  roomLeaseToken: string,
) {
  const result = await db.prepare(`UPDATE bot_work SET status = ?, error_code = ?, lease_token = NULL,
    lease_until = NULL, updated_at = ? WHERE decision_id = ? AND status = ?
      AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
      AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id
        AND lease_token = ? AND lease_until > ?)`)
    .bind(status, errorCode, now, work.decision_id, work.status, roomLeaseToken, now).run();
  return (result.meta.changes ?? 0) > 0;
}

function logWorkTransition(
  diagnostics: BotSchedulerDiagnosticContext | undefined,
  roomCode: string,
  decisionId: string,
  previousStatus: string,
  nextStatus: BotWorkStatus,
  errorCode: BotErrorCode | undefined,
  attempts: number,
  elapsedMs?: number,
) {
  if (!isBotWorkStatus(previousStatus)) return;
  emitBotDiagnostic(diagnostics, {
    event: "bot_work_transition",
    roomCode,
    decisionId,
    previousStatus,
    nextStatus,
    ...(errorCode ? { errorCode } : {}),
    attempts,
    ...(elapsedMs === undefined ? {} : { elapsedMs }),
  });
}

function testOptions(value: unknown, maximum: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.min(maximum, Math.floor(value)))
    : maximum;
}

/**
 * D1 is the source of truth for pending bot work. The room lease serializes
 * dispatch within a room, while each decision's unique revision row and
 * claim lease recover work after a crashed or duplicated Worker wakeup.
 */
export async function runBotScheduler(
  db: Pick<D1Database, "prepare">,
  options: SchedulerOptions = {},
  diagnostics?: BotSchedulerDiagnosticContext,
  dispatchStep: (_db: Pick<D1Database, "prepare">, input: BotStepInput) => Promise<BotDispatchResult> = runBotStepOutcome,
): Promise<BotSchedulerSummary> {
  const summary: BotSchedulerSummary = {
    roomsConsidered: 0,
    roomsLocked: 0,
    steps: 0,
    consumed: 0,
    waitingForHuman: 0,
    unsupported: 0,
    stale: 0,
    failed: 0,
    retries: 0,
    skippedLocked: 0,
    ...(options.captureRuntimeCounters ? { runtimeCounters: createBotRuntimeCounters() } : {}),
  };
  const roomLimit = testOptions(options.maxRoomsPerWakeup, MAX_ROOMS_PER_WAKEUP);
  const stepLimit = testOptions(options.maxStepsPerWakeup, BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP);
  const clock = options.clock ?? (() => Date.now());
  const random = options.random ?? Math.random;
  const continuationTransport = options.continuationTransport;
  const continuationRecovery = options.continuationRecovery;
  const roomWakeTransport = options.roomWakeTransport;
  const queueWake = options.queueWake === true;
  let delivery = options.delivery;
  const now = clock();
  // Use an empty sentinel instead of a nullable bind for the unscoped Cron
  // query. It keeps the admission predicate explicit across local D1 and
  // Cloudflare D1's parameter coercion paths.
  const requestedRoomCode = options.roomCode ?? "";
  const roomsResult = await db.prepare(`SELECT rooms.id, rooms.code, COUNT(players.id) AS bot_count,
      COALESCE(bot_room_scheduler.updated_at, 0) AS scheduler_updated_at
    FROM rooms JOIN players ON players.room_id = rooms.id
    LEFT JOIN bot_room_scheduler ON bot_room_scheduler.room_id = rooms.id
    WHERE rooms.status IN ('heroes', 'playing')
      AND (rooms.test_room = 0 OR (rooms.test_room = 1 AND EXISTS (
        SELECT 1 FROM players AS test_controller
        WHERE test_controller.room_id = rooms.id AND test_controller.id = rooms.host_player_id
          AND test_controller.controller_type = 'test' AND test_controller.is_test_player = 1 AND test_controller.seat < 0
      )))
      AND (? = '' OR rooms.code = ?)
      -- A global Cron wake may only touch a room with recent activity or a
      -- live human. Explicit post-write/diagnostic room targeting remains
      -- available for durable recovery of a known room, including a stale
      -- checkpoint, without allowing an unscoped wake to mutate old forensic
      -- rooms.
      AND (? <> '' OR COALESCE(NULLIF(rooms.last_activity_at, 0), rooms.created_at) >= ?
        OR EXISTS (SELECT 1 FROM players AS active_human WHERE active_human.room_id = rooms.id
          AND active_human.controller_type = 'human' AND active_human.is_test_player = 0
          AND active_human.connected_at >= ?))
      AND players.controller_type = 'bot' AND players.is_test_player = 0
    GROUP BY rooms.id, rooms.code, rooms.created_at, bot_room_scheduler.updated_at
    HAVING COUNT(players.id) BETWEEN 1 AND CASE WHEN rooms.test_room = 1 THEN 4 ELSE 3 END
    ORDER BY CASE
      WHEN EXISTS (SELECT 1 FROM players AS human WHERE human.room_id = rooms.id
        AND human.controller_type = 'human' AND human.is_test_player = 0 AND human.connected_at >= ?) THEN 0
      WHEN COALESCE(NULLIF(rooms.last_activity_at, 0), rooms.created_at) >= ? THEN 1
      ELSE 2 END ASC,
      scheduler_updated_at, rooms.created_at LIMIT ?`)
    .bind(requestedRoomCode, requestedRoomCode, requestedRoomCode,
      now - RECENT_ROOM_ACTIVITY_MS, now - LIVE_HUMAN_PRESENCE_MS,
      now - LIVE_HUMAN_PRESENCE_MS, now - RECENT_ROOM_ACTIVITY_MS, roomLimit).all<BotRoomRow>();
  const rooms = roomsResult.results ?? [];

  for (const candidate of rooms) {
    if (summary.steps >= stepLimit) break;
    summary.roomsConsidered++;
    const roomLeaseToken = crypto.randomUUID();
    if (!await acquireRoomLease(db, candidate.id, clock(), roomLeaseToken)) {
      summary.skippedLocked++;
      continue;
    }
    summary.roomsLocked++;

    try {
      while (summary.steps < stepLimit) {
        const { botControllerSnapshot } = await loadRoomRouteHandlers();
        const room = await botControllerSnapshot(candidate.code, true);
        if (!room || room.status !== "heroes" && room.status !== "playing") break;
        // A Queue delivery is bound to the room revision, but its actor is only
        // a wake hint. A shared response window may have moved to another Bot
        // while the message was delayed or redelivered, so the current legal
        // responder is always selected from the authoritative snapshot.
        if (delivery && (candidate.id !== delivery.roomId || candidate.code !== delivery.roomCode)) break;
        if (delivery && delivery.availableAt > clock()) {
          if (queueWake) {
            await continuationRecovery?.arm(candidate.code, delivery.availableAt).catch(() => {});
            summary.retries++;
          }
          break;
        }
        // The delivery revision is a fence for the original wake, not an
        // instruction to abandon the current room. Expiry/recovery can
        // advance the revision while this message is delayed. Re-read the
        // authoritative actor below instead of acknowledging the message and
        // leaving the new response window without a wake.
        if (delivery && room.actionRevision !== delivery.actionRevision) delivery = undefined;
        const actorId = authoritativeBotActor(room.eligibleBotIds, delivery?.botId);
        if (!actorId || !room.actionRevision) {
          if (queueWake && room.wakeAt && room.wakeAt > clock()) {
            await continuationRecovery?.arm(candidate.code, room.wakeAt).catch(() => {});
            summary.retries++;
          }
          break;
        }

        // Any older decision is obsolete once the authoritative room revision
        // advances. An expired in-flight decision is safe to mark stale: the
        // canonical action path compares the same revision before mutation.
        const obsoleteWork = await db.prepare(`SELECT decision_id, status, attempts FROM bot_work
          WHERE room_id = ? AND status IN ('pending', 'claimed') AND action_revision <> ?`)
          .bind(candidate.id, room.actionRevision).all<{ decision_id: string; status: string; attempts: number }>();
        for (const obsolete of obsoleteWork.results ?? []) {
          const updated = await db.prepare(`UPDATE bot_work SET status = 'stale', error_code = 'revision_changed',
            lease_token = NULL, lease_until = NULL, updated_at = ?
            WHERE decision_id = ? AND status = ? AND action_revision <> ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id
                AND lease_token = ? AND lease_until > ?)`)
            .bind(clock(), obsolete.decision_id, obsolete.status, room.actionRevision, roomLeaseToken, clock()).run();
          if ((updated.meta.changes ?? 0) > 0) {
            summary.stale++;
            logWorkTransition(diagnostics, candidate.code, obsolete.decision_id, obsolete.status, "stale", "revision_changed", obsolete.attempts);
          }
        }

        const now = clock();
        const proposedDecisionId = crypto.randomUUID();
        await db.prepare(`INSERT OR IGNORE INTO bot_work
          (decision_id, room_id, bot_id, action_revision, status, attempts, available_at, budget_reserved, created_at, updated_at)
          SELECT ?, ?, ?, ?, 'pending', 0, ?, 0, ?, ?
          WHERE EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM players WHERE room_id = ? AND id = ? AND controller_type = 'bot' AND is_test_player = 0)
            AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = ? AND lease_token = ? AND lease_until > ?)`)
          .bind(proposedDecisionId, candidate.id, actorId, room.actionRevision, now, now, now,
            candidate.id, candidate.id, actorId, candidate.id, roomLeaseToken, now).run();
        const work = await db.prepare(`SELECT * FROM bot_work
          WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
          .bind(candidate.id, actorId, room.actionRevision).first<BotWorkRow>();
        if (!work) break;
        if (["consumed", "waiting_for_human", "unsupported", "stale", "failed"].includes(work.status)) break;
        if (work.status === "claimed" && (work.lease_until ?? 0) > now) {
          if (queueWake) {
            await continuationRecovery?.arm(candidate.code, work.lease_until ?? now + WORK_LEASE_MS).catch(() => {});
            summary.retries++;
          }
          break;
        }
        if (work.available_at > now) {
          if (queueWake) {
            await continuationRecovery?.arm(candidate.code, work.available_at).catch(() => {});
            summary.retries++;
          }
          break;
        }
        if (work.attempts >= MAX_ATTEMPTS) {
          if (await markWork(db, work, "failed", "retry_limit", now, roomLeaseToken)) {
            summary.failed++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, work.status, "failed", "retry_limit", work.attempts);
          }
          break;
        }

        if (!work.budget_reserved) {
          await db.prepare(`INSERT OR IGNORE INTO bot_room_scheduler
            (room_id, lease_token, lease_until, actions_reserved, created_at, updated_at)
            SELECT ?, ?, ?, 0, ?, ? WHERE EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))`)
            .bind(candidate.id, roomLeaseToken, now + ROOM_LEASE_MS, now, now, candidate.id).run();
          const budget = await db.prepare(`SELECT actions_reserved, lease_token FROM bot_room_scheduler WHERE room_id = ?`)
            .bind(candidate.id).first<{ actions_reserved: number; lease_token: string | null }>();
          if (budget?.lease_token !== roomLeaseToken || budget.actions_reserved >= MAX_ROOM_ACTIONS) {
            if (await markWork(db, work, "failed", "action_budget_exhausted", now, roomLeaseToken)) {
              summary.failed++;
              logWorkTransition(diagnostics, candidate.code, work.decision_id, work.status, "failed", "action_budget_exhausted", work.attempts);
            }
            break;
          }
          // Reserve once per decision before dispatch. The cap is deliberately
          // conservative if a Worker dies between reservation and claim.
          const reserved = await db.prepare(`UPDATE bot_room_scheduler SET actions_reserved = actions_reserved + 1, updated_at = ?
            WHERE room_id = ? AND lease_token = ? AND lease_until > ? AND actions_reserved < ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))`)
            .bind(now, candidate.id, roomLeaseToken, now, MAX_ROOM_ACTIONS, candidate.id).run();
          if ((reserved.meta.changes ?? 0) <= 0) {
            if (await markWork(db, work, "failed", "action_budget_exhausted", now, roomLeaseToken)) {
              summary.failed++;
              logWorkTransition(diagnostics, candidate.code, work.decision_id, work.status, "failed", "action_budget_exhausted", work.attempts);
            }
            break;
          }
          await db.prepare(`UPDATE bot_work SET budget_reserved = 1 WHERE decision_id = ? AND budget_reserved = 0
            AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id
              AND lease_token = ? AND lease_until > ?)`)
            .bind(work.decision_id, roomLeaseToken, now).run();
        }

        const decisionLeaseToken = crypto.randomUUID();
        const claimed = await db.prepare(`UPDATE bot_work SET status = 'claimed', attempts = attempts + 1,
          lease_token = ?, lease_until = ?, error_code = NULL, updated_at = ?
          WHERE decision_id = ? AND attempts < ? AND available_at <= ?
            AND (status = 'pending' OR (status = 'claimed' AND COALESCE(lease_until, 0) <= ?))
            AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id
              AND lease_token = ? AND lease_until > ?)`)
          .bind(decisionLeaseToken, now + WORK_LEASE_MS, now, work.decision_id, MAX_ATTEMPTS, now, now, roomLeaseToken, now).run();
        if ((claimed.meta.changes ?? 0) <= 0) break;
        summary.steps++;

        // Queue publication cannot be part of the D1 transaction. Arm the
        // room Durable Object before entering the canonical action so a Worker
        // dying after the game commit still has an independent at-least-once
        // wake. The sampled deadline is installed after the next snapshot.
        if (continuationRecovery) {
          try {
            await continuationRecovery.arm(candidate.code, clock() + 2_000);
          } catch {
            const retryAt = clock();
            const attempts = work.attempts + 1;
            const nextStatus: BotWorkStatus = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
            const updated = await db.prepare(`UPDATE bot_work SET status = ?, available_at = ?, error_code = 'dispatch_error',
              lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
                AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
                AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
              .bind(nextStatus, retryAt + (attempts === 1 ? 1_000 : 5_000), retryAt, work.decision_id, decisionLeaseToken, retryAt,
                roomLeaseToken, retryAt).run();
            if ((updated.meta.changes ?? 0) > 0) {
              if (nextStatus === "failed") summary.failed++;
              else summary.retries++;
              logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", nextStatus, "dispatch_error", attempts);
            }
            break;
          }
        }

        const dispatchStartedAt = clock();
        const runtimeCounters = options.captureRuntimeCounters ? createBotRuntimeCounters() : undefined;
        let actionOutcome: BotActionOutcome;
        try {
          const dispatched = await dispatchStep(db, {
            code: candidate.code,
            botId: actorId,
            actionRevision: room.actionRevision,
            decisionId: work.decision_id,
            diagnostics,
            ...(runtimeCounters ? { runtimeCounters } : {}),
          });
          actionOutcome = dispatched;
        } catch {
          const attempts = work.attempts + 1;
          const transientStatus: BotWorkStatus = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
          const retryAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = ?, available_at = ?, error_code = 'dispatch_error',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(transientStatus, retryAt + (attempts === 1 ? 1_000 : 5_000), retryAt, work.decision_id, decisionLeaseToken, retryAt,
              roomLeaseToken, retryAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            if (transientStatus === "failed") summary.failed++;
            else summary.retries++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", transientStatus, "dispatch_error", attempts, clock() - dispatchStartedAt);
          }
          break;
        }
        if (runtimeCounters && summary.runtimeCounters) {
          for (const key of Object.keys(runtimeCounters) as (keyof BotRuntimeCounters)[]) {
            summary.runtimeCounters[key] += runtimeCounters[key];
          }
        }

        const expectedOutcome = { decisionId: work.decision_id, actorId, actionRevision: room.actionRevision } satisfies BotActionOutcomeBase;
        const correlated = isBotActionOutcome(actionOutcome) && actionOutcome.decisionId === expectedOutcome.decisionId
          && actionOutcome.actorId === expectedOutcome.actorId && actionOutcome.actionRevision === expectedOutcome.actionRevision;
        if (!correlated) {
          const failedAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = 'failed', error_code = 'dispatch_rejected',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(failedAt, work.decision_id, decisionLeaseToken, failedAt, roomLeaseToken, failedAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            summary.failed++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", "failed", "dispatch_rejected", work.attempts + 1, clock() - dispatchStartedAt);
          }
          if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }
        if (actionOutcome.kind === "unsupported") {
          const failedAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = 'unsupported', error_code = 'unsupported_bot_decision',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(failedAt, work.decision_id, decisionLeaseToken, failedAt, roomLeaseToken, failedAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            summary.unsupported++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", "unsupported", "unsupported_bot_decision", work.attempts + 1, clock() - dispatchStartedAt);
          }
          if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }
        if (actionOutcome.kind === "waiting_for_human") {
          const settledAt = clock();
          await db.prepare(`UPDATE bot_work SET status = 'waiting_for_human', error_code = NULL,
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(settledAt, work.decision_id, decisionLeaseToken, settledAt, roomLeaseToken, settledAt).run();
          summary.waitingForHuman++;
          if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }
        if (actionOutcome.kind === "stale") {
          const staleAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = 'stale', error_code = 'revision_changed',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(staleAt, work.decision_id, decisionLeaseToken, staleAt, roomLeaseToken, staleAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            summary.stale++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", "stale", "revision_changed", work.attempts + 1, clock() - dispatchStartedAt);
          }
          // A timer can expire between the scheduler snapshot and the
          // canonical Bot POST. Preserve the wake and replay the current
          // revision in this bounded wake instead of clearing recovery after
          // a non-committed stale attempt. No action budget is consumed by the
          // stale attempt, so the Queue one-step allowance remains intact.
          const current = await botControllerSnapshot(candidate.code, true);
          if (current && current.status === "playing" && current.eligibleBotIds.length > 0
            && current.actionRevision !== room.actionRevision) {
            summary.steps = Math.max(0, summary.steps - 1);
            delivery = undefined;
            continue;
          }
          if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }
        if (actionOutcome.kind === "failed" && actionOutcome.retryable) {
          const attempts = work.attempts + 1;
          const retry = attempts < MAX_ATTEMPTS;
          const nextStatus: BotWorkStatus = retry ? "pending" : "failed";
          const retryAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = ?, available_at = ?, error_code = 'dispatch_error',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(nextStatus, retryAt + (attempts === 1 ? 1_000 : 5_000), retryAt, work.decision_id, decisionLeaseToken, retryAt,
              roomLeaseToken, retryAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            if (retry) summary.retries++;
            else summary.failed++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", nextStatus, "dispatch_error", attempts, clock() - dispatchStartedAt);
          }
          if (continuationRecovery && !retry) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }
        if (actionOutcome.kind !== "committed" || actionOutcome.commitProof.roomId !== candidate.id
          || actionOutcome.commitProof.decisionId !== expectedOutcome.decisionId
          || actionOutcome.commitProof.actorId !== expectedOutcome.actorId
          || actionOutcome.commitProof.actionRevision !== expectedOutcome.actionRevision) {
          const failedAt = clock();
          const updated = await db.prepare(`UPDATE bot_work SET status = 'failed', error_code = 'dispatch_rejected',
            lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
              AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
              AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
            .bind(failedAt, work.decision_id, decisionLeaseToken, failedAt, roomLeaseToken, failedAt).run();
          if ((updated.meta.changes ?? 0) > 0) {
            summary.failed++;
            logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", "failed", "dispatch_rejected", work.attempts + 1, clock() - dispatchStartedAt);
          }
          if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
          break;
        }

        let handoffFailed = false;
        if (continuationTransport) {
          // The post-commit handoff must also observe a deadline that crossed
          // while the canonical action was executing; otherwise it can publish
          // no actor for an already-expired response window.
          const next = await botControllerSnapshot(candidate.code, true);
          const nextBotId = next?.eligibleBotIds[0] ?? null;
          const nextRevision = next?.actionRevision ?? null;
          // A shared response window may keep the same room revision while
          // moving its authoritative responder to another Bot. Actor identity
          // is therefore part of the handoff fence; revision-only checks would
          // strand the window after the first Pass.
          if (next && nextBotId && nextRevision
            && (nextRevision !== room.actionRevision || nextBotId !== actorId)) {
            const availableAt = clock() + sampleBotDelayMs(next.pacingKind, random);
            const nextEvent = createBotContinuationEvent({
              roomId: candidate.id,
              roomCode: candidate.code,
              botId: nextBotId,
              actionRevision: nextRevision,
              decisionId: crypto.randomUUID(),
              availableAt,
              pacingKind: next.pacingKind,
            });
            try {
              // Arm the sampled deadline before publishing. If the Worker
              // dies between the canonical D1 commit and Queue acceptance,
              // the pre-armed room alarm still emits a recovery wake.
              if (continuationRecovery) await continuationRecovery.arm(candidate.code, availableAt);
              const handoff = await persistAndPublishBotContinuation(db, nextEvent, continuationTransport);
              if (handoff.status === "missing") throw new Error("bot_continuation_durable_row_missing");
              if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
            } catch {
              // The canonical action is already committed. Keep this delivery
              // claimed until a Queue redelivery can retry the handoff; never
              // acknowledge the predecessor while its next wake is unproven.
              handoffFailed = true;
              emitBotDiagnostic(diagnostics, {
                event: "bot_handoff_failure",
                roomCode: candidate.code,
                decisionId: work.decision_id,
                attempts: work.attempts + 1,
              });
            }
          } else if (next?.wakeAt && next.wakeAt > clock() && roomWakeTransport) {
            // A canonical commit can leave a timer-only checkpoint (for
            // example the final Bumper Harvest hold or a shared response
            // deadline) with no currently eligible Bot. Publish a room wake
            // so the Queue consumer re-enters the canonical expiry path.
            try {
              if (continuationRecovery) await continuationRecovery.arm(candidate.code, next.wakeAt);
              await roomWakeTransport.publish(candidate.code, next.wakeAt);
              if (continuationRecovery) await continuationRecovery.clear(candidate.code).catch(() => {});
            } catch {
              handoffFailed = true;
              emitBotDiagnostic(diagnostics, {
                event: "bot_handoff_failure",
                roomCode: candidate.code,
                decisionId: work.decision_id,
                attempts: work.attempts + 1,
              });
            }
          } else if (continuationRecovery) {
            await continuationRecovery.clear(candidate.code).catch(() => {});
          }
        } else if (continuationRecovery) {
          // The room is now human-owned or terminal; remove the fallback wake
          // before acknowledging the completed Bot decision.
          await continuationRecovery.clear(candidate.code).catch(() => {});
        }
        if (handoffFailed) {
          summary.retries++;
          break;
        }
        const consumedAt = clock();
        const consumed = await db.prepare(`UPDATE bot_work SET status = 'consumed', error_code = NULL,
          lease_token = NULL, lease_until = NULL, updated_at = ? WHERE decision_id = ? AND lease_token = ? AND lease_until > ?
            AND EXISTS (SELECT 1 FROM rooms WHERE id = bot_work.room_id AND status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = bot_work.room_id AND lease_token = ? AND lease_until > ?)`)
          .bind(consumedAt, work.decision_id, decisionLeaseToken, consumedAt, roomLeaseToken, consumedAt).run();
        if ((consumed.meta.changes ?? 0) > 0) {
          summary.consumed++;
          logWorkTransition(diagnostics, candidate.code, work.decision_id, "claimed", "consumed", undefined, work.attempts + 1, clock() - dispatchStartedAt);
        }
        // A delivered event represents one independent decision.  The next
        // Bot revision is carried by a new delayed delivery, never by a
        // larger scheduler step allowance or an in-Worker sleep loop.
        if (continuationTransport) break;
      }
    } finally {
      await db.prepare(`UPDATE bot_room_scheduler SET lease_token = NULL, lease_until = 0, updated_at = ?
        WHERE room_id = ? AND lease_token = ?
          AND EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status IN ('heroes','playing'))`)
        .bind(clock(), candidate.id, roomLeaseToken, candidate.id).run();
    }
  }

  return summary;
}

type RuntimeWork = BotWorkRow;
type RuntimeSnapshot = Awaited<ReturnType<Awaited<ReturnType<typeof loadRoomRouteHandlers>>["botControllerSnapshot"]>>;

type GuardedWorkInsert = { decisionId: string; availableAt: number; changes: number };

/** The only path that may create Work for a canonical Bot obligation. */
async function insertGuardedBotWork(
  db: Pick<D1Database, "prepare">,
  identity: BotRoomIdentity,
  snapshot: Exclude<RuntimeSnapshot, null>,
  roomLeaseToken: string,
  insertedAt: number,
  random: () => number,
  fastTestPacing: boolean,
): Promise<GuardedWorkInsert | null> {
  const obligation = snapshot.obligation;
  if (snapshot.roomId !== identity.roomId || snapshot.status !== "playing" && snapshot.status !== "heroes"
    || obligation.kind !== "bot_action" || !snapshot.actionRevision
    || snapshot.actionRevision !== obligation.actionRevision || snapshot.actorSeat === null
    || !snapshot.eligibleBotIds.includes(obligation.actorId)) return null;
  const decisionId = crypto.randomUUID();
  const availableAt = insertedAt + (fastTestPacing ? 0 : sampleBotDelayMs(obligation.pacingKind, random));
  const result = await db.prepare(`INSERT OR IGNORE INTO bot_work
    (decision_id, room_id, bot_id, action_revision, status, attempts, available_at, budget_reserved, created_at, updated_at)
    SELECT ?, ?, ?, ?, 'pending', 0, ?, 0, ?, ?
    WHERE EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
      AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
        AND p.controller_type = 'bot' AND p.is_test_player = 0)
      AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ? AND s.lease_until > ?)`)
    .bind(decisionId, identity.roomId, obligation.actorId, obligation.actionRevision, availableAt, insertedAt, insertedAt,
      identity.roomId, identity.roomCode, identity.roomId, obligation.actorId, snapshot.actorSeat,
      identity.roomId, roomLeaseToken, insertedAt).run();
  return { decisionId, availableAt, changes: result.meta.changes ?? 0 };
}

function targetCardIssueFacts(identity: BotRoomIdentity, snapshot: RuntimeSnapshot) {
  const issueProbe = snapshot?.targetCardIssue as BotTargetCardIssueProbe | undefined;
  return snapshot?.actionRevision && issueProbe
    ? { roomId: identity.roomId, actionRevision: snapshot.actionRevision, ...issueProbe }
    : null;
}

function botActionIssueProbe(snapshot: RuntimeSnapshot): BotActionIssueProbe | undefined {
  return snapshot?.targetCardIssue as BotTargetCardIssueProbe | undefined
    ?? snapshot?.harvestIssue as BotHarvestIssueProbe | undefined;
}

function botProgressIssueFacts(identity: BotRoomIdentity, snapshot: RuntimeSnapshot, decisionId?: string, ticketId?: string): BotProgressIssueFacts {
  const harvest = snapshot?.harvestIssue as BotHarvestIssueProbe | undefined;
  return {
    roomId: identity.roomId,
    actionRevision: snapshot?.actionRevision,
    decisionId,
    ticketId,
    effect: harvest ? "bumper_harvest" : "bot_progress",
    ...(snapshot?.actorSeat === null || snapshot?.actorSeat === undefined ? {} : { actorSeat: snapshot.actorSeat }),
    ...(harvest ? {
      sourceSeat: harvest.sourceSeat,
      participantIndex: harvest.participantIndex,
      participantCount: harvest.participantCount,
      availableCount: harvest.availableCount,
      ...(harvest.interactionId ? { interactionId: harvest.interactionId } : {}),
    } : {}),
  };
}

function botActionIssueKey(identity: BotRoomIdentity, snapshot: RuntimeSnapshot, actorId: string, revision: string) {
  const issueProbe = botActionIssueProbe(snapshot);
  return { roomId: identity.roomId, actorId, revision, ...(issueProbe ? { issueProbe } : {}) };
}

const RUN_LEASE_MS = 60_000;

function withSuccessorObservation(result: BotProgressCompletion, observation?: BotSuccessorObservation,
  completedDecisionId?: string): BotProgressCompletion {
  const proof = completedDecisionId ?? result.completedDecisionId;
  const withProof = { ...result, ...(proof ? { completedDecisionId: proof } : {}) };
  if (!observation) return withProof;
  if (result.kind === "retryable_error") return { ...withProof, successorObservation: observation };
  if (result.kind === "deferred" || result.kind === "idle") return { ...withProof, successorObservation: observation,
    successorFence: observation.successorFence, successorObligation: observation.obligation };
  if (result.kind === "failed" && result.stage === "reconcile") return { ...withProof, successorObservation: observation,
    successorFence: observation.successorFence, successorObligation: observation.obligation };
  if (result.kind === "committed_or_stale") return { ...withProof, successorObservation: observation,
    successorFence: observation.successorFence, successorObligation: observation.obligation };
  return withProof;
}

class SuccessorObservationUnavailable extends Error {
  constructor() { super("successor_observation_unavailable"); }
}

async function readFencedSnapshot(
  identity: BotRoomIdentity,
  recovery: BotProgressRecovery,
  ticket: BotProgressTicket | undefined,
  db: Pick<D1Database, "prepare">,
  handlers: Awaited<ReturnType<typeof loadRoomRouteHandlers>>,
): Promise<{ snapshot: RuntimeSnapshot; observation?: BotSuccessorObservation }> {
  let status: Awaited<ReturnType<BotProgressRecovery["status"]>>;
  const readTerminalSnapshot = async () => {
    try {
      const snapshot = await handlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
      if (snapshot?.roomId === identity.roomId
        && (snapshot.status === "finished" || snapshot.obligation.kind === "terminal")) return { snapshot };
    } catch { /* A terminal fallback is only useful when the canonical read itself succeeds. */ }
    throw new SuccessorObservationUnavailable();
  };
  try { status = await recovery.status(identity); }
  catch { return readTerminalSnapshot(); }
  if (!ticket || status.state !== "running" || status.generation !== ticket.generation
    || status.ticketId !== ticket.ticketId || !Number.isSafeInteger(status.mutationVersion) || status.mutationVersion! < 0) {
    // A lifecycle close retires the running ticket before the late Worker
    // reaches its successor check. It may safely observe a canonical terminal
    // room, but it must not use a stale ticket to schedule or execute work.
    return readTerminalSnapshot();
  }
  // Keep the DO version and generation adjacent to this exact read. A later
  // status sample must never be attached to an earlier canonical snapshot.
  const snapshot = await handlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
  if (!snapshot) {
    let room: { id: string; code: string; status: string; phase: string | null; turn_epoch: number | null;
      turn_seat: number | null; pending_json: string | null } | null;
    try {
      room = await db.prepare("SELECT id, code, status, phase, turn_epoch, turn_seat, pending_json FROM rooms WHERE id = ?")
        .bind(identity.roomId).first();
    } catch { throw new SuccessorObservationUnavailable(); }
    if (room) throw new SuccessorObservationUnavailable();
    return { snapshot, observation: { successorFence: { mutationVersion: status.mutationVersion!, generation: status.generation },
      obligation: { kind: "missing" }, roomStamp: null } };
  }
  const observation = { successorFence: { mutationVersion: status.mutationVersion!, generation: status.generation },
    obligation: snapshot.obligation, roomStamp: snapshot.roomStamp };
  return { snapshot, observation };
}

function canonicalSnapshotFailure(snapshot: RuntimeSnapshot): BotProgressCompletion | null {
  if (!snapshot || snapshot.obligation.kind !== "invalid") return null;
  const supported: BotProgressErrorCode[] = ["unknown_resolving_checkpoint", "unowned_active_state",
    "canonical_checkpoint_no_progress", "canonical_timer_no_progress"];
  const code = supported.includes(snapshot.obligation.code as BotProgressErrorCode)
    ? snapshot.obligation.code as BotProgressErrorCode : "unowned_active_state";
  return { kind: "failed", stage: "reconcile", code };
}

async function acquireRuntimeRoomLease(
  db: Pick<D1Database, "prepare">,
  identity: BotRoomIdentity,
  actorId: string,
  actorSeat: number,
  clock: () => number,
  token: string,
) {
  const now = clock();
  const result = await db.prepare(`INSERT INTO bot_room_scheduler
    (room_id, lease_token, lease_until, actions_reserved, created_at, updated_at)
    SELECT ?, ?, ?, 0, ?, ?
    WHERE EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
      AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
        AND p.controller_type = 'bot' AND p.is_test_player = 0)
    ON CONFLICT(room_id) DO UPDATE SET lease_token = excluded.lease_token,
      lease_until = excluded.lease_until, updated_at = excluded.updated_at
    WHERE bot_room_scheduler.lease_until <= ?
      AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
      AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
        AND p.controller_type = 'bot' AND p.is_test_player = 0)`)
    .bind(identity.roomId, token, now + RUN_LEASE_MS, now, now,
      identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
      now, identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat).run();
  return (result.meta.changes ?? 0) > 0;
}

async function releaseRuntimeRoomLease(db: Pick<D1Database, "prepare">, identity: BotRoomIdentity, token: string, clock: () => number) {
  const now = clock();
  await db.prepare(`UPDATE bot_room_scheduler SET lease_token = NULL, lease_until = 0, updated_at = ?
    WHERE room_id = ? AND lease_token = ?
      AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ?)`)
    .bind(now, identity.roomId, token, identity.roomId, identity.roomCode).run();
}

type TransitionWorkRow = Pick<BotWorkRow, "decision_id" | "bot_id" | "action_revision" | "status" | "attempts"
  | "available_at" | "lease_token" | "lease_until" | "budget_reserved"> & {
    seat: number | null;
    controller_type: string | null;
    is_test_player: number | null;
    max_players: number | null;
  };
type TransitionRoomRow = {
  id: string;
  code: string;
  status: string;
  phase: string | null;
  turn_epoch: number | null;
  turn_seat: number | null;
  pending_json: string | null;
  skill_state_json: string | null;
  max_players: number;
};
type TransitionLeaseRow = { lease_token: string | null; lease_until: number | null };

function sameTransitionDescriptor(left: RuntimeSnapshot, right: RuntimeSnapshot) {
  if (!left || !right) return false;
  return left.roomId === right.roomId && left.status === right.status
    && left.roomStamp === right.roomStamp && left.actionRevision === right.actionRevision
    && JSON.stringify(left.obligation) === JSON.stringify(right.obligation)
    && [...left.eligibleBotIds].sort().join("|") === [...right.eligibleBotIds].sort().join("|")
    && JSON.stringify(left.transitionDependencies ?? null) === JSON.stringify(right.transitionDependencies ?? null);
}

function transitionDependencyPredicate(snapshot: RuntimeSnapshot) {
  const dependencies = snapshot?.transitionDependencies;
  if (!dependencies || !Array.isArray(dependencies.players) || dependencies.players.length > 8) return null;
  const clauses = [
    "r.skill_state_json IS ?",
    "(SELECT COUNT(*) FROM players p WHERE p.room_id = r.id) = ?",
    ...dependencies.players.map(() => `EXISTS (SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?
      AND json_array(p.id,p.seat,p.role,p.ready,p.hero,p.hp,p.max_hp,p.hero_options_json,p.hand_json,p.judgement_json,
        p.equipment_json,p.alive,p.is_test_player,p.controller_type) = ?)`),
  ];
  const binds: unknown[] = [dependencies.skillStateJson, dependencies.players.length];
  for (const player of dependencies.players) {
    binds.push(player.id, JSON.stringify([player.id, player.seat, player.role, player.ready, player.hero, player.hp,
      player.maxHp, player.heroOptionsJson, player.handJson, player.judgementJson, player.equipmentJson,
      player.alive, player.isTestPlayer, player.controllerType]));
  }
  const responseWindow = dependencies.responseWindow;
  if (responseWindow) {
    if (responseWindow.table !== "negation_window_submissions" && responseWindow.table !== "shared_response_window_submissions") return null;
    clauses.push(`(SELECT COUNT(*) FROM ${responseWindow.table} s WHERE s.room_id = w.room_id AND s.window_id = ?) = ?`);
    binds.push(responseWindow.windowId, responseWindow.rows.length);
    for (const row of responseWindow.rows) {
      clauses.push(`EXISTS (SELECT 1 FROM ${responseWindow.table} s WHERE s.room_id = w.room_id AND s.window_id = ?
        AND json_array(s.player_id,s.submission_json,s.created_at) = ?)`);
      binds.push(responseWindow.windowId, JSON.stringify([row.playerId, row.submissionJson, row.createdAt]));
    }
  }
  return { sql: clauses.join(" AND "), binds };
}

async function readTransitionSnapshot(identity: BotRoomIdentity, recovery: BotProgressRecovery | undefined,
  ticket: BotProgressTicket | undefined, db: Pick<D1Database, "prepare">) {
  const handlers = await loadRoomRouteHandlers();
  if (recovery) return readFencedSnapshot(identity, recovery, ticket, db, handlers);
  return { snapshot: await handlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId) };
}

/**
 * Reconcile only room-scoped Bot Work that cannot own the current human/timer
 * boundary. The canonical room descriptor and a genuine Bot room lease fence
 * every stale transition; live claims and eligible simultaneous responders
 * are never rewritten.
 */
async function reconcileTransitionWorkBeforeIdle(
  db: Pick<D1Database, "prepare" | "batch">,
  identity: BotRoomIdentity,
  snapshot: RuntimeSnapshot,
  observation: BotSuccessorObservation | undefined,
  recovery: BotProgressRecovery | undefined,
  ticket: BotProgressTicket | undefined,
  diagnostics: BotSchedulerDiagnosticContext | undefined,
  heldRoomLeaseToken: string | undefined,
  clock: () => number,
  beforeCleanup?: (input: { snapshot: RuntimeSnapshot; roomLeaseToken: string }) => Promise<void>,
): Promise<BotProgressCompletion | null> {
  if (!snapshot || snapshot.roomId !== identity.roomId
    || snapshot.status !== "playing" && snapshot.status !== "heroes"
    || snapshot.obligation.kind !== "human_action" && snapshot.obligation.kind !== "timer") return null;

  const now = clock();
  let workRows: TransitionWorkRow[];
  let schedulerLease: TransitionLeaseRow | null;
  try {
    const [workRead, leaseRead] = await db.batch([
      db.prepare(`SELECT w.decision_id, w.bot_id, w.action_revision, w.status, w.attempts, w.available_at,
          w.lease_token, w.lease_until, w.budget_reserved, p.seat, p.controller_type, p.is_test_player, r.max_players
        FROM bot_work w LEFT JOIN players p ON p.room_id = w.room_id AND p.id = w.bot_id
        JOIN rooms r ON r.id = w.room_id
        WHERE w.room_id = ? AND w.status IN ('pending','claimed') ORDER BY w.created_at, w.decision_id LIMIT 513`)
        .bind(identity.roomId),
      db.prepare("SELECT lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?").bind(identity.roomId),
    ]);
    workRows = (workRead?.results ?? []) as TransitionWorkRow[];
    schedulerLease = (leaseRead?.results?.[0] ?? null) as TransitionLeaseRow | null;
  } catch {
    return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: now + 1_000 },
      observation);
  }
  if (!workRows.length) return null;

  const pendingRows = workRows.filter((row) => row.status === "pending");
  const claimedRows = workRows.filter((row) => row.status === "claimed");
  const genuineBotWork = (row: TransitionWorkRow) => row.controller_type === "bot" && row.is_test_player === 0
    && Number.isInteger(row.seat) && row.seat! >= 0 && row.max_players !== null
    && row.seat! < roomAvailabilityLimit(row.max_players);
  const activeClaimed = claimedRows.filter((row) => row.lease_until !== null && row.lease_until > now);
  const unknownClaimed = claimedRows.filter((row) => row.lease_until === null);
  const expiredClaimed = claimedRows.filter((row) => row.lease_until !== null && row.lease_until <= now);
  const currentObligationRef = await opaqueReference("wtk-transition-obligation",
    `${identity.roomId}|${snapshot.roomStamp}|${snapshot.actionRevision}|${JSON.stringify(snapshot.obligation)}`);
  const emitTransition = async (reason: NonNullable<Parameters<typeof emitBotProgressIssueDiagnostic>[2]["transitionWorkReason"]>,
    retiredCount: number, nextSnapshot: RuntimeSnapshot = snapshot) => {
    const nextObligationRef = await opaqueReference("wtk-transition-obligation",
      `${identity.roomId}|${nextSnapshot?.roomStamp ?? "missing"}|${nextSnapshot?.actionRevision ?? "missing"}|${JSON.stringify(nextSnapshot?.obligation ?? { kind: "missing" })}`);
    await emitBotProgressIssueDiagnostic(diagnostics, {
      roomId: identity.roomId, actionRevision: nextSnapshot?.actionRevision ?? snapshot.actionRevision,
      ticketId: diagnostics?.ticketId, effect: "bot_progress",
    }, {
      stage: "transition_work_reconciled",
      result: retiredCount > 0 ? "recovered"
        : reason === "unresolved_work" ? "retry"
          : reason === "room_lease_active" || reason === "work_lease_active" ? "deferred" : "idle",
      obligation: nextSnapshot?.obligation?.kind === "human_action" ? "human_action"
        : nextSnapshot?.obligation?.kind === "timer" ? "timer" : "invalid",
      transitionWorkReason: reason,
      transitionPendingCount: pendingRows.length,
      transitionClaimedCount: claimedRows.length,
      transitionActiveClaimedCount: activeClaimed.length,
      transitionExpiredClaimedCount: expiredClaimed.length,
      transitionRetiredCount: retiredCount,
      priorObligationRef: currentObligationRef,
      nextObligationRef,
      ...(nextSnapshot?.actorSeat === null || nextSnapshot?.actorSeat === undefined ? {} : { nextActorSeat: nextSnapshot.actorSeat }),
    });
  };

  if (workRows.length > 512) {
    await emitTransition("unresolved_work", 0);
    return withSuccessorObservation({ kind: "failed", stage: "reconcile", code: "dispatch_failed" }, observation);
  }
  const liveRoomLeaseUntil = schedulerLease?.lease_until ?? 0;
  const heldLeaseIsCurrent = Boolean(heldRoomLeaseToken && schedulerLease?.lease_token === heldRoomLeaseToken
    && liveRoomLeaseUntil > now);
  if (liveRoomLeaseUntil > now && !heldLeaseIsCurrent) {
    await emitTransition("room_lease_active", 0);
    return withSuccessorObservation({ kind: "deferred", reason: "room_lease", until: liveRoomLeaseUntil }, observation);
  }
  if (activeClaimed.length || unknownClaimed.length) {
    const until = Math.max(now + (unknownClaimed.length ? WORK_LEASE_MS : 0), ...activeClaimed.map((row) => row.lease_until!));
    await emitTransition("work_lease_active", 0);
    return withSuccessorObservation({ kind: "deferred", reason: "work_lease", until }, observation);
  }

  const firstGenuineWork = workRows.find(genuineBotWork);
  if (!firstGenuineWork) {
    await emitTransition("unresolved_work", 0);
    return withSuccessorObservation({ kind: "failed", stage: "reconcile", code: "unowned_active_state" }, observation);
  }
  const roomLeaseToken = heldLeaseIsCurrent ? heldRoomLeaseToken! : crypto.randomUUID();
  const acquiredHere = !heldLeaseIsCurrent;
  if (acquiredHere) {
    let acquired = false;
    try {
      acquired = await acquireRuntimeRoomLease(db, identity, firstGenuineWork.bot_id, firstGenuineWork.seat!, clock, roomLeaseToken);
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "claim", code: "d1_unavailable", retryAt: clock() + 1_000 },
        observation);
    }
    if (!acquired) {
      let latestLease: TransitionLeaseRow | null = null;
      try {
        latestLease = await db.prepare("SELECT lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?")
          .bind(identity.roomId).first<TransitionLeaseRow>();
      } catch {
        return withSuccessorObservation({ kind: "retryable_error", stage: "claim", code: "d1_unavailable", retryAt: clock() + 1_000 },
          observation);
      }
      const until = latestLease?.lease_until ?? 0;
      if (until > clock()) {
        await emitTransition("room_lease_active", 0);
        return withSuccessorObservation({ kind: "deferred", reason: "room_lease", until }, observation);
      }
      return withSuccessorObservation({ kind: "deferred", reason: "early", until: clock() + 1_000 }, observation);
    }
  }

  try {
    let fresh: Awaited<ReturnType<typeof readTransitionSnapshot>>;
    try { fresh = await readTransitionSnapshot(identity, recovery, ticket, db); }
    catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        observation);
    }
    if (!sameTransitionDescriptor(snapshot, fresh.snapshot)) {
      await emitTransition("canonical_changed", 0, fresh.snapshot);
      return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() },
      }, fresh.observation);
    }
    let roomRow: TransitionRoomRow | null;
    try {
      roomRow = await db.prepare(`SELECT id, code, status, phase, turn_epoch, turn_seat, pending_json, skill_state_json, max_players FROM rooms
        WHERE id = ? AND code = ?`).bind(identity.roomId, identity.roomCode).first<TransitionRoomRow>();
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        fresh.observation);
    }
    if (!roomRow || !fresh.snapshot?.roomStamp || await canonicalRoomStamp(roomRow) !== fresh.snapshot.roomStamp) {
      await emitTransition("canonical_changed", 0, fresh.snapshot);
      return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() },
      }, fresh.observation);
    }
    const humanWait = fresh.snapshot.obligation.kind === "human_action" && fresh.snapshot.eligibleBotIds.length === 0;
    const timerWait = fresh.snapshot.obligation.kind === "timer";
    if (!humanWait && !timerWait) {
      await emitTransition("canonical_changed", 0, fresh.snapshot);
      return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() },
      }, fresh.observation);
    }

    // Refresh the Work list under the exact room descriptor and held lease;
    // the pre-lease list above is only used to find a genuine Bot lease owner.
    const rows = await db.prepare(`SELECT w.decision_id, w.bot_id, w.action_revision, w.status, w.attempts, w.available_at,
        w.lease_token, w.lease_until, w.budget_reserved, p.seat, p.controller_type, p.is_test_player, r.max_players
      FROM bot_work w LEFT JOIN players p ON p.room_id = w.room_id AND p.id = w.bot_id
      JOIN rooms r ON r.id = w.room_id
      WHERE w.room_id = ? AND w.status IN ('pending','claimed') ORDER BY w.created_at, w.decision_id LIMIT 513`)
      .bind(identity.roomId).all<TransitionWorkRow>();
    const currentRows = rows.results ?? [];
    const currentClaimed = currentRows.filter((row) => row.status === "claimed");
    const currentActiveClaimed = currentClaimed.filter((row) => row.lease_until !== null && row.lease_until > clock());
    const currentUnknownClaimed = currentClaimed.filter((row) => row.lease_until === null);
    if (currentActiveClaimed.length || currentUnknownClaimed.length) {
      const until = Math.max(clock() + (currentUnknownClaimed.length ? WORK_LEASE_MS : 0),
        ...currentActiveClaimed.map((row) => row.lease_until!));
      await emitTransition("work_lease_active", 0, fresh.snapshot);
      return withSuccessorObservation({ kind: "deferred", reason: "work_lease", until }, fresh.observation);
    }
    const eligible = new Set(fresh.snapshot.eligibleBotIds);
    const obsolete = (row: TransitionWorkRow) => genuineBotWork(row) && !eligible.has(row.bot_id)
      && (humanWait || row.action_revision !== fresh.snapshot.actionRevision);
    const staleCandidates = currentRows.filter((row) => obsolete(row)
      && (row.status === "pending" || row.status === "claimed" && row.lease_until !== null && row.lease_until <= clock()));
    if (staleCandidates.length) {
      await beforeCleanup?.({ snapshot: fresh.snapshot, roomLeaseToken });
      let preCleanupRead: Awaited<ReturnType<typeof readTransitionSnapshot>>;
      try { preCleanupRead = await readTransitionSnapshot(identity, recovery, ticket, db); }
      catch {
        return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
          fresh.observation);
      }
      if (!sameTransitionDescriptor(fresh.snapshot, preCleanupRead.snapshot)) {
        await emitTransition("canonical_changed", 0, preCleanupRead.snapshot);
        return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() } },
          preCleanupRead.observation);
      }
      const dependencyFence = transitionDependencyPredicate(fresh.snapshot);
      if (!dependencyFence) {
        await emitTransition("canonical_changed", 0, fresh.snapshot);
        return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() } }, fresh.observation);
      }
      const updates = staleCandidates.map((row) => {
        const statusPredicate = row.status === "pending"
          ? "w.status = 'pending' AND w.lease_token IS ? AND w.lease_until IS ?"
          : "w.status = 'claimed' AND w.lease_token IS ? AND w.lease_until IS ? AND w.lease_until IS NOT NULL AND w.lease_until <= ?";
        const claimFenceValues = row.status === "pending" ? [row.lease_token, row.lease_until]
          : [row.lease_token, row.lease_until, clock()];
        return db.prepare(`UPDATE bot_work AS w SET status = 'stale', error_code = 'revision_changed',
            lease_token = NULL, lease_until = NULL, updated_at = ?
          WHERE w.decision_id = ? AND w.room_id = ? AND w.bot_id = ? AND w.action_revision = ?
            AND w.status = ? AND w.attempts = ? AND w.available_at = ? AND w.budget_reserved = ?
            AND ${statusPredicate}
            AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IS ?
              AND r.phase IS ? AND r.turn_epoch IS ? AND r.turn_seat IS ? AND r.pending_json IS ?
              AND r.max_players IS ?
              AND ${dependencyFence.sql})
            AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = w.room_id AND p.id = w.bot_id
              AND p.seat = ? AND p.controller_type = 'bot' AND p.is_test_player = 0)
            AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = w.room_id
              AND s.lease_token = ? AND s.lease_until > ?)`)
          .bind(clock(), row.decision_id, identity.roomId, row.bot_id, row.action_revision, row.status,
            row.attempts, row.available_at, row.budget_reserved, ...claimFenceValues,
            identity.roomId, identity.roomCode, roomRow!.status, roomRow!.phase, roomRow!.turn_epoch,
            roomRow!.turn_seat, roomRow!.pending_json, roomRow!.max_players, ...dependencyFence.binds, row.seat, roomLeaseToken, clock());
      });
      try { await db.batch(updates); }
      catch {
        return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
          fresh.observation);
      }
    }
    let afterRows: TransitionWorkRow[];
    try {
      const after = await db.prepare(`SELECT w.decision_id, w.bot_id, w.action_revision, w.status, w.attempts, w.available_at,
          w.lease_token, w.lease_until, w.budget_reserved, p.seat, p.controller_type, p.is_test_player, r.max_players
        FROM bot_work w LEFT JOIN players p ON p.room_id = w.room_id AND p.id = w.bot_id
        JOIN rooms r ON r.id = w.room_id
        WHERE w.room_id = ? AND w.status IN ('pending','claimed') ORDER BY w.created_at, w.decision_id LIMIT 513`)
        .bind(identity.roomId).all<TransitionWorkRow>();
      afterRows = after.results ?? [];
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        fresh.observation);
    }
    const retiredCount = staleCandidates.length - afterRows.filter((row) => staleCandidates.some((candidate) =>
      candidate.decision_id === row.decision_id && candidate.status === row.status)).length;
    let afterRead: Awaited<ReturnType<typeof readTransitionSnapshot>>;
    try { afterRead = await readTransitionSnapshot(identity, recovery, ticket, db); }
    catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        fresh.observation);
    }
    let afterRoom: TransitionRoomRow | null;
    try {
      afterRoom = await db.prepare(`SELECT id, code, status, phase, turn_epoch, turn_seat, pending_json, skill_state_json, max_players FROM rooms
        WHERE id = ? AND code = ?`).bind(identity.roomId, identity.roomCode).first<TransitionRoomRow>();
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        fresh.observation);
    }
    const roomStampMatched = Boolean(afterRoom && afterRead.snapshot?.roomStamp
      && await canonicalRoomStamp(afterRoom) === afterRead.snapshot.roomStamp);
    if (!sameTransitionDescriptor(fresh.snapshot, afterRead.snapshot) || !roomStampMatched) {
      await emitTransition("canonical_changed", retiredCount, afterRead.snapshot);
      return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() },
      }, afterRead.observation);
    }
    let afterLease: TransitionLeaseRow | null;
    try {
      afterLease = await db.prepare("SELECT lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?")
        .bind(identity.roomId).first<TransitionLeaseRow>();
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 },
        afterRead.observation);
    }
    const leaseCheckedAt = clock();
    if (afterLease?.lease_token !== roomLeaseToken || (afterLease.lease_until ?? 0) <= leaseCheckedAt) {
      if ((afterLease?.lease_until ?? 0) > leaseCheckedAt) {
        await emitTransition("room_lease_active", retiredCount, afterRead.snapshot);
        return withSuccessorObservation({ kind: "deferred", reason: "room_lease", until: afterLease!.lease_until! },
          afterRead.observation);
      }
      return withSuccessorObservation({ kind: "deferred", reason: "early", until: leaseCheckedAt + 1_000 },
        afterRead.observation);
    }
    const remainingActive = afterRows.filter((row) => row.status === "claimed" && row.lease_until !== null && row.lease_until > clock());
    const remainingUnknown = afterRows.filter((row) => row.status === "claimed" && row.lease_until === null);
    if (remainingActive.length || remainingUnknown.length) {
      const until = Math.max(clock() + (remainingUnknown.length ? WORK_LEASE_MS : 0),
        ...remainingActive.map((row) => row.lease_until!));
      await emitTransition("work_lease_active", retiredCount, afterRead.snapshot);
      return withSuccessorObservation({ kind: "deferred", reason: "work_lease", until }, afterRead.observation);
    }
    const unresolvedGenuine = afterRows.filter((row) => !genuineBotWork(row));
    const stillEligible = afterRows.filter((row) => genuineBotWork(row) && eligible.has(row.bot_id));
    if (stillEligible.length) {
      // Never clear a simultaneous legal Bot response merely because this
      // snapshot was concurrently classified as a timer/human boundary.
      // Re-enter canonical classification with the Work row intact.
      await emitTransition("canonical_changed", retiredCount, afterRead.snapshot);
      return withSuccessorObservation({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: clock() } },
        afterRead.observation);
    }
    if (unresolvedGenuine.length || afterRows.length) {
      await emitTransition("unresolved_work", retiredCount, afterRead.snapshot);
      return withSuccessorObservation({ kind: "failed", stage: "reconcile", code: "unowned_active_state" },
        afterRead.observation);
    }
    await emitTransition(retiredCount ? "stale_work_retired" : timerWait ? "timer_wait" : "human_wait",
      retiredCount, afterRead.snapshot);
    return null;
  } finally {
    if (acquiredHere) await releaseRuntimeRoomLease(db, identity, roomLeaseToken, clock);
  }
}

async function resolveRuntimeLeaseFence(
  db: Pick<D1Database, "prepare">,
  identity: BotRoomIdentity,
  roomLeaseToken: string,
  clock: () => number,
  recovery: BotProgressRecovery,
  grantedTicket: BotProgressTicket | undefined,
  failedProtectedAttempt?: { actorId: string; actionRevision: string; completedDecisionId?: string },
  diagnostics?: BotSchedulerDiagnosticContext,
): Promise<BotProgressCompletion> {
  let snapshot: RuntimeSnapshot;
  let observation: BotSuccessorObservation | undefined;
  try {
    const handlers = await loadRoomRouteHandlers();
    const read = await readFencedSnapshot(identity, recovery, grantedTicket, db, handlers);
    snapshot = read.snapshot;
    observation = read.observation;
  } catch {
    return { kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000,
      ...(failedProtectedAttempt?.completedDecisionId ? { completedDecisionId: failedProtectedAttempt.completedDecisionId } : {}) };
  }
  const fenced = (result: BotProgressCompletion) => withSuccessorObservation(result, observation,
    failedProtectedAttempt?.completedDecisionId);
  if (!snapshot) return fenced({ kind: "idle", reason: "missing" });
  if (snapshot.roomId !== identity.roomId) return fenced({ kind: "failed", stage: "reconcile", code: "room_identity_mismatch" });
  if (snapshot.status === "finished" || snapshot.obligation.kind === "terminal") {
    return fenced({ kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } });
  }
  if (snapshot.status !== "playing" && snapshot.status !== "heroes") return fenced({ kind: "idle", reason: "missing" });
  const failed = canonicalSnapshotFailure(snapshot);
  if (failed) return fenced(failed);
  if (snapshot.obligation.kind === "human_action" || snapshot.obligation.kind === "timer") {
    const transition = await reconcileTransitionWorkBeforeIdle(db, identity, snapshot, observation, recovery,
      grantedTicket, diagnostics, roomLeaseToken, clock);
    if (transition) return transition;
  }
  if (snapshot.obligation.kind === "human_action") {
    return fenced({ kind: "committed_or_stale", next: { kind: "idle", reason: "human" } });
  }
  if (snapshot.obligation.kind === "timer") {
    return fenced({ kind: "committed_or_stale", next: { kind: "timer", timerKind: snapshot.obligation.timerKind,
      timerIdentity: snapshot.obligation.checkpointRef, dueAt: snapshot.obligation.dueAt } });
  }
  if (snapshot.obligation.kind === "immediate_checkpoint") {
    return fenced({ kind: "committed_or_stale", next: { kind: "timer", timerKind: "immediate_checkpoint",
      checkpointIdentity: snapshot.obligation.checkpointRef, dueAt: clock() } });
  }
  if (snapshot.obligation.kind !== "bot_action" || snapshot.actorSeat === null
    || !snapshot.actionRevision || snapshot.actionRevision !== snapshot.obligation.actionRevision
    || !snapshot.eligibleBotIds.includes(snapshot.obligation.actorId)) {
    return fenced({ kind: "failed", stage: "reconcile", code: "unowned_active_state" });
  }
  const actorId = snapshot.obligation.actorId;
  let leaseRow: D1Result<unknown>;
  let work: D1Result<unknown>;
  try {
    [leaseRow, work] = await db.batch([
      db.prepare("SELECT lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?").bind(identity.roomId),
      db.prepare("SELECT * FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?")
        .bind(identity.roomId, actorId, snapshot.actionRevision),
    ]);
  } catch {
    return fenced({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 });
  }
  const lease = (leaseRow?.results?.[0] ?? null) as { lease_token: string | null; lease_until: number | null } | null;
  const currentWork = (work?.results?.[0] ?? null) as RuntimeWork | null;
  const now = clock();
  if (lease?.lease_token !== roomLeaseToken && (lease?.lease_until ?? 0) > now) {
    return fenced({ kind: "deferred", reason: "room_lease", until: lease!.lease_until! });
  }
  if (!currentWork) {
    if (failedProtectedAttempt && snapshot.obligation.actorId === failedProtectedAttempt.actorId
      && snapshot.actionRevision === failedProtectedAttempt.actionRevision) {
      return fenced({ kind: "retryable_error", stage: "reconcile", code: "work_missing", retryAt: now + 1_000 });
    }
    return fenced({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: now } });
  }
  if (currentWork.status === "claimed" && (currentWork.lease_until ?? 0) > now) {
    return fenced({ kind: "deferred", reason: "work_lease", until: currentWork.lease_until! });
  }
  if (currentWork.status === "consumed") return fenced({ kind: "failed", stage: "reconcile", code: "same_key_still_eligible",
    decisionId: currentWork.decision_id });
  if (["unsupported", "failed", "stale", "waiting_for_human"].includes(currentWork.status)) {
    return fenced({ kind: "failed", stage: "reconcile", code: currentWork.status === "stale" ? "invalid_completion" : "dispatch_failed" });
  }
  if (currentWork.status !== "pending" && currentWork.status !== "claimed") {
    return fenced({ kind: "failed", stage: "reconcile", code: "invalid_completion" });
  }
  const dueAt = currentWork.status === "claimed" ? Math.max(now, currentWork.available_at) : currentWork.available_at;
  return fenced({ kind: "committed_or_stale", next: { kind: "bot",
    actionKey: botActionIssueKey(identity, snapshot, actorId, snapshot.actionRevision),
    decisionId: currentWork.decision_id, dueAt } });
}

async function reconcileRuntimeNext(
  db: Pick<D1Database, "prepare">,
  identity: BotRoomIdentity,
  random: () => number,
  fastTestPacing = false,
  diagnostics?: BotSchedulerDiagnosticContext,
  completedDecisionId?: string,
  recovery?: BotProgressRecovery,
  grantedTicket?: BotProgressTicket,
  priorCheckpoint?: { kind: "timer"; timerKind: string; identity: string; dueAt: number } | { kind: "immediate"; identity: string },
  heldRoomLeaseToken?: string,
): Promise<BotProgressCompletion> {
  const { botControllerSnapshot } = await loadRoomRouteHandlers();
  let snapshot: RuntimeSnapshot;
  let observation: BotSuccessorObservation | undefined;
  if (recovery) {
    try {
      const read = await readFencedSnapshot(identity, recovery, grantedTicket,
        db,
        { botControllerSnapshot } as Awaited<ReturnType<typeof loadRoomRouteHandlers>>);
      snapshot = read.snapshot;
      observation = read.observation;
    } catch {
      return withSuccessorObservation({ kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: Date.now() + 1_000 },
        undefined, completedDecisionId);
    }
  } else {
    snapshot = await botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
  }
  const fenced = (result: BotProgressCompletion) => withSuccessorObservation(result, observation, completedDecisionId);
  if (!snapshot) return fenced({ kind: "idle", reason: "missing" });
  if (snapshot.roomId !== identity.roomId) return fenced({ kind: "failed", stage: "reconcile", code: "room_identity_mismatch" });
  if (snapshot.status === "finished") return fenced({ kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } });
  const failed = canonicalSnapshotFailure(snapshot);
  if (failed) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: failed.code,
    });
    return fenced(failed);
  }
  if (snapshot.status !== "playing" && snapshot.status !== "heroes") return fenced({ kind: "idle", reason: "missing" });
  if (priorCheckpoint && (priorCheckpoint.kind === "timer"
    ? snapshot.obligation.kind === "timer" && snapshot.obligation.timerKind === priorCheckpoint.timerKind
      && snapshot.obligation.checkpointRef === priorCheckpoint.identity
      && snapshot.obligation.dueAt === priorCheckpoint.dueAt
    : snapshot.obligation.kind === "immediate_checkpoint" && snapshot.obligation.checkpointRef === priorCheckpoint.identity)) {
    return fenced({ kind: "failed", stage: "reconcile", code: priorCheckpoint.kind === "timer"
      ? "canonical_timer_no_progress" : "canonical_checkpoint_no_progress",
    priorCheckpoint: priorCheckpoint.kind === "timer"
      ? { kind: "timer", timerKind: priorCheckpoint.timerKind, checkpointRef: priorCheckpoint.identity, dueAt: priorCheckpoint.dueAt }
      : { kind: "immediate_checkpoint", checkpointRef: priorCheckpoint.identity } });
  }
  if (snapshot.obligation.kind === "terminal") {
    return fenced({ kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } });
  }
  if (snapshot.obligation.kind === "human_action") {
    const transition = await reconcileTransitionWorkBeforeIdle(db, identity, snapshot, observation, recovery,
      grantedTicket, diagnostics, heldRoomLeaseToken, () => Date.now());
    if (transition) return transition;
    return fenced({ kind: "committed_or_stale", next: { kind: "idle", reason: "human" } });
  }
  if (snapshot.obligation.kind === "timer") {
    const transition = await reconcileTransitionWorkBeforeIdle(db, identity, snapshot, observation, recovery,
      grantedTicket, diagnostics, heldRoomLeaseToken, () => Date.now());
    if (transition) return transition;
    return fenced({ kind: "committed_or_stale", next: { kind: "timer", timerKind: snapshot.obligation.timerKind,
      timerIdentity: snapshot.obligation.checkpointRef, dueAt: snapshot.obligation.dueAt } });
  }
  if (snapshot.obligation.kind === "immediate_checkpoint") {
    return fenced({ kind: "committed_or_stale", next: { kind: "timer", timerKind: "immediate_checkpoint",
      checkpointIdentity: snapshot.obligation.checkpointRef, dueAt: Date.now() } });
  }
  const actorId = snapshot.obligation.kind === "bot_action" ? snapshot.obligation.actorId : null;
  if (!actorId || !snapshot.eligibleBotIds.includes(actorId)) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: "unowned_active_state",
    });
    return fenced({ kind: "failed", stage: "reconcile", code: "unowned_active_state" });
  }
  if (!snapshot.actionRevision) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: "invalid_completion",
    });
    return fenced({ kind: "failed", stage: "reconcile", code: "invalid_completion" });
  }

  const scheduleStartedAt = Date.now();
  const now = Date.now();
  let work = await db.prepare(`SELECT * FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
    .bind(identity.roomId, actorId, snapshot.actionRevision).first<RuntimeWork>();
  if (!work && heldRoomLeaseToken) {
    const inserted = await insertGuardedBotWork(db, identity, snapshot, heldRoomLeaseToken, now, random, fastTestPacing);
    if (inserted && inserted.changes > 0) {
      await emitBotProgressIssueDiagnostic(diagnostics,
        botProgressIssueFacts(identity, snapshot, inserted.decisionId, diagnostics?.ticketId), {
        stage: "work_created", result: "scheduled", obligation: "bot_action", workStatus: "pending",
        attempt: 0, generation: diagnostics?.generation, dueAt: inserted.availableAt,
        availableDelayMs: Math.max(0, inserted.availableAt - now), candidateCount: snapshot.harvestIssue?.availableCount,
        ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
      });
      const targetCardFacts = targetCardIssueFacts(identity, snapshot);
      if (targetCardFacts) await emitTargetCardIssueDiagnostic(diagnostics, targetCardFacts, {
        stage: "work_created", phase: "response", result: "scheduled", nextObligation: "bot",
        workStatus: "pending", attempt: 0, generation: diagnostics?.generation,
        availableDelayMs: Math.max(0, inserted.availableAt - now), leaseValid: false,
      });
    }
    work = await db.prepare(`SELECT * FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
      .bind(identity.roomId, actorId, snapshot.actionRevision).first<RuntimeWork>();
  }
  if (!work && heldRoomLeaseToken && recovery) {
    return resolveRuntimeLeaseFence(db, identity, heldRoomLeaseToken, () => Date.now(), recovery, grantedTicket,
      { actorId, actionRevision: snapshot.actionRevision, ...(completedDecisionId ? { completedDecisionId } : {}) }, diagnostics);
  }
  if (!work) return fenced({ kind: "committed_or_stale", next: { kind: "reconcile", dueAt: Date.now() } });
  if (work.status === "consumed") return fenced({ kind: "failed", stage: "reconcile", code: "same_key_still_eligible",
    decisionId: work.decision_id });
  if (["unsupported", "failed", "stale", "waiting_for_human"].includes(work.status)) {
    return fenced({ kind: "failed", stage: "reconcile", code: work.status === "stale" ? "invalid_completion" : "dispatch_failed" });
  }
  if (work.status === "claimed") {
    const dueAt = (work.lease_until ?? 0) > now ? work.lease_until! : Math.max(now, work.available_at);
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(diagnostics, issueFacts, {
      stage: "work_claimed", result: "scheduled", workStatus: "claimed", attempt: work.attempts,
      availableDelayMs: Math.max(0, work.available_at - now), leaseValid: (work.lease_until ?? 0) > now,
    });
    await emitBotProgressIssueDiagnostic(diagnostics, botProgressIssueFacts(identity, snapshot, work.decision_id, diagnostics?.ticketId), {
      stage: "work_claimed", result: "scheduled", obligation: "bot_action", workStatus: "claimed",
      attempt: work.attempts, generation: diagnostics?.generation, dueAt,
      availableDelayMs: Math.max(0, work.available_at - now), leaseValid: (work.lease_until ?? 0) > now,
      candidateCount: snapshot.harvestIssue?.availableCount,
      ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
    });
    return fenced({ kind: "committed_or_stale", next: { kind: "bot", actionKey: botActionIssueKey(identity, snapshot, actorId, snapshot.actionRevision), decisionId: work.decision_id, dueAt } });
  }
  if (work.status !== "pending") return fenced({ kind: "failed", stage: "reconcile", code: "invalid_completion" });
  emitBotDiagnostic(diagnostics, { event: "bot_runtime_timing", roomCode: identity.roomCode,
    decisionId: work.decision_id, stage: "next_schedule", elapsedMs: Date.now() - scheduleStartedAt,
    atMs: Date.now(), createdAtMs: work.created_at, availableAtMs: work.available_at, dueAtMs: work.available_at,
    actorSeat: snapshot.actorSeat ?? undefined, heroSelection: snapshot.status === "heroes" && !snapshot.heroFinalizationRequired });
  if (completedDecisionId) emitBotDiagnostic(diagnostics, { event: "bot_runtime_timing", roomCode: identity.roomCode,
    decisionId: completedDecisionId, stage: "successor_schedule", elapsedMs: Date.now() - scheduleStartedAt,
    atMs: Date.now(), createdAtMs: work.created_at, availableAtMs: work.available_at, dueAtMs: work.available_at,
    actorSeat: snapshot.actorSeat ?? undefined, heroSelection: snapshot.status === "heroes" && !snapshot.heroFinalizationRequired });
  const issueFacts = targetCardIssueFacts(identity, snapshot);
  if (issueFacts) await emitTargetCardIssueDiagnostic(diagnostics, issueFacts, {
    stage: "work_scheduled", result: "scheduled", workStatus: "pending", attempt: work.attempts,
    availableDelayMs: Math.max(0, work.available_at - now), leaseValid: false,
  });
  await emitBotProgressIssueDiagnostic(diagnostics, botProgressIssueFacts(identity, snapshot, work.decision_id, diagnostics?.ticketId), {
    stage: "successor_scheduled", result: "scheduled", obligation: "bot_action", workStatus: "pending",
    attempt: work.attempts, generation: diagnostics?.generation, dueAt: work.available_at,
    availableDelayMs: Math.max(0, work.available_at - now), candidateCount: snapshot.harvestIssue?.availableCount,
    ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
  });
  return fenced({ kind: "committed_or_stale", next: { kind: "bot", actionKey: botActionIssueKey(identity, snapshot, actorId, snapshot.actionRevision), decisionId: work.decision_id, dueAt: work.available_at } });
}

type ExecuteBotProgressOptions = { clock?: () => number; random?: () => number; dispatch?: typeof runBotStepOutcome; fastTestPacing?: boolean;
  diagnostics?: BotSchedulerDiagnosticContext;
  grantedTicket?: BotProgressTicket;
  /** Local boundary injection, supplied only by the WTK_TEST_CAPABILITIES harness. */
  beforeInitialWorkRead?: (fence: { roomLeaseToken: string; actorId: string; actorSeat: number; actionRevision: string }) => Promise<void>;
  beforeInitialWorkInsert?: (fence: { roomLeaseToken: string }) => Promise<void>;
  /** Local-only boundary for claim, takeover and lifecycle regressions. */
  beforeWorkClaim?: (fence: { roomLeaseToken: string; decisionId: string }) => Promise<void>;
  /** Local-only fence change immediately before stale transition Work CAS. */
  beforeTransitionWorkCleanup?: (input: { snapshot: RuntimeSnapshot; roomLeaseToken: string }) => Promise<void>;
  /** Local-only failure point after a real canonical commit but before Work settlement. */
  afterCanonicalCommitBeforeWorkSettlement?: (fence: { roomLeaseToken: string; workLeaseToken: string;
    decisionId: string; actorId: string; actionRevision: string }) => Promise<void>;
  /** Local-only fault point after canonical state and consumed Work are durable, before successor probing. */
  afterCanonicalCommitBeforeSuccessor?: (fence: { decisionId: string; actorId: string; actionRevision: string }) => Promise<void> };

/** Execute one D74 Queue ticket. This path never publishes or arms its successor. */
export async function executeBotProgressOne(
  db: Pick<D1Database, "prepare" | "batch">,
  identity: BotRoomIdentity,
  runToken: string,
  recovery: BotProgressRecovery,
  options: ExecuteBotProgressOptions = {},
): Promise<BotProgressCompletion> {
  const stats = createBotD1AccessStats();
  if (options.diagnostics) {
    options.diagnostics.roomId = identity.roomId;
    options.diagnostics.d1Access = stats;
  }
  const trackedDb = botMutationGuardedDatabase(db as D1Database) as Pick<D1Database, "prepare" | "batch">;
  try {
    const completion = await withBotD1AccessStats(stats, () => executeBotProgressOneImpl(trackedDb, identity, runToken, recovery, options));
    if (completion.kind === "failed" || completion.kind === "idle") {
      try {
        const handlers = await loadRoomRouteHandlers();
        const snapshot = await handlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
        if (completion.kind === "failed") await emitBotProgressIssueDiagnostic(options.diagnostics,
          snapshot ? botProgressIssueFacts(identity, snapshot, completion.decisionId, options.diagnostics?.ticketId)
            : { roomId: identity.roomId, decisionId: completion.decisionId, ticketId: options.diagnostics?.ticketId, effect: "bot_progress" }, {
            stage: "terminal_failure", result: "failed", obligation: !snapshot ? "none"
              : snapshot.obligation.kind === "immediate_checkpoint" ? "timer" : snapshot.obligation.kind,
            blockedReason: completion.code, errorCode: completion.code,
            runtimeState: "failed", workStatus: completion.decisionId ? "failed" : undefined,
            generation: options.diagnostics?.generation,
            ...(snapshot?.actorSeat === null || snapshot?.actorSeat === undefined ? {} : { nextActorSeat: snapshot.actorSeat }),
          });
        else if (snapshot?.obligation.kind === "bot_action") await emitBotProgressIssueDiagnostic(options.diagnostics,
          botProgressIssueFacts(identity, snapshot, undefined, options.diagnostics?.ticketId), {
            stage: "idle_mismatch", result: "failed", obligation: "bot_action", runtimeState: "failed",
            blockedReason: "invalid_completion", errorCode: "invalid_completion",
            generation: options.diagnostics?.generation,
            ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
          });
      } catch { /* Diagnosis is best-effort and cannot change Queue acknowledgement. */ }
    }
    return completion;
  } finally {
    if (options.diagnostics) options.diagnostics.d1Access = undefined;
  }
}

async function executeBotProgressOneImpl(
  db: Pick<D1Database, "prepare" | "batch">,
  identity: BotRoomIdentity,
  runToken: string,
  recovery: BotProgressRecovery,
  options: ExecuteBotProgressOptions = {},
): Promise<BotProgressCompletion> {
  const clock = options.clock ?? (() => Date.now());
  const random = options.random ?? Math.random;
  const fastTestPacing = options.fastTestPacing === true;
  let stage: BotProgressStage = "d1_read";
  let handlers: Awaited<ReturnType<typeof loadRoomRouteHandlers>>;
  let snapshot: RuntimeSnapshot;
  let initialObservation: BotSuccessorObservation | undefined;
  try {
    stage = "reconcile";
    handlers = await loadRoomRouteHandlers();
    const read = await readFencedSnapshot(identity, recovery, options.grantedTicket, db, handlers);
    snapshot = read.snapshot;
    initialObservation = read.observation;
  } catch {
    return { kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000 };
  }
  const fencedInitial = (result: BotProgressCompletion, completedDecisionId?: string) =>
    withSuccessorObservation(result, initialObservation, completedDecisionId);
  if (!snapshot || snapshot.roomId !== identity.roomId) return fencedInitial({ kind: "idle", reason: "missing" });
  if (options.diagnostics) options.diagnostics.heroSelection = snapshot.status === "heroes" && !snapshot.heroFinalizationRequired;
  if (snapshot.status === "finished") return fencedInitial({ kind: "idle", reason: "terminal" });
  const initialSnapshotFailure = canonicalSnapshotFailure(snapshot);
  if (initialSnapshotFailure) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: initialSnapshotFailure.code,
      generation: options.diagnostics?.generation,
    });
    return fencedInitial(initialSnapshotFailure);
  }
  if (snapshot.status !== "playing" && snapshot.status !== "heroes") return fencedInitial({ kind: "idle", reason: "missing" });
  const immediateCheckpoint = snapshot.obligation.kind === "immediate_checkpoint" ? snapshot.obligation : null;
  const dueTimer = snapshot.obligation.kind === "timer" && snapshot.obligation.dueAt <= clock()
    ? snapshot.obligation : null;
  if (immediateCheckpoint || dueTimer) {
    let checkpointFailure: unknown;
    try {
      stage = "canonical_commit";
      snapshot = await withBotMutationGuard(identity, recovery,
        () => handlers.botControllerSnapshot(identity.roomCode, true, undefined, identity.roomId), { now: clock });
    } catch (error) {
      checkpointFailure = error;
    }
    if (checkpointFailure) {
      emitBotDiagnostic(options.diagnostics, { event: "bot_progress_failure", roomCode: identity.roomCode,
        stage: checkpointFailure instanceof BotMutationPrepareError ? "prepare" : "canonical_commit",
        code: checkpointFailure instanceof BotMutationPrepareError ? "mutation_prepare_failed" : "canonical_rejected" });
      return checkpointFailure instanceof BotMutationPrepareError
        ? { kind: "retryable_error", stage: "prepare", code: "mutation_prepare_failed", retryAt: clock() + 1_000 }
        : { kind: "retryable_error", stage: "canonical_commit", code: "canonical_rejected", retryAt: clock() + 1_000 };
    }
    return reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, undefined, recovery, options.grantedTicket,
      immediateCheckpoint ? { kind: "immediate", identity: immediateCheckpoint.checkpointRef }
        : dueTimer ? { kind: "timer", timerKind: dueTimer.timerKind, identity: dueTimer.checkpointRef, dueAt: dueTimer.dueAt } : undefined);
  }

  if (snapshot.obligation.kind === "timer") {
    const transition = await reconcileTransitionWorkBeforeIdle(db, identity, snapshot, initialObservation, recovery,
      options.grantedTicket, options.diagnostics, undefined, clock, options.beforeTransitionWorkCleanup);
    if (transition) return transition;
    return fencedInitial({ kind: "committed_or_stale", next: { kind: "timer", timerKind: snapshot.obligation.timerKind,
      timerIdentity: snapshot.obligation.checkpointRef, dueAt: snapshot.obligation.dueAt } });
  }
  if (snapshot.obligation.kind === "human_action") {
    const transition = await reconcileTransitionWorkBeforeIdle(db, identity, snapshot, initialObservation, recovery,
      options.grantedTicket, options.diagnostics, undefined, clock, options.beforeTransitionWorkCleanup);
    if (transition) return transition;
    return fencedInitial({ kind: "idle", reason: "human" });
  }
  if (snapshot.obligation.kind === "terminal") return fencedInitial({ kind: "idle", reason: "terminal" });
  const actorId = snapshot.obligation.kind === "bot_action" ? snapshot.obligation.actorId : null;
  if (!actorId || !snapshot.eligibleBotIds.includes(actorId)) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: "unowned_active_state",
      generation: options.diagnostics?.generation,
    });
    return fencedInitial({ kind: "failed", stage: "reconcile", code: "unowned_active_state" });
  }
  if (!snapshot.actionRevision) {
    const issueFacts = targetCardIssueFacts(identity, snapshot);
    if (issueFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, issueFacts, {
      stage: "runtime_failure", phase: "response", result: "failed", errorCode: "invalid_completion",
      generation: options.diagnostics?.generation,
    });
    return fencedInitial({ kind: "failed", stage: "reconcile", code: "invalid_completion" });
  }
  const actionRevision = snapshot.actionRevision;
  const roomLeaseToken = crypto.randomUUID();
  const actorSeat = snapshot.actorSeat;
  try {
    stage = "claim";
    if (actorSeat === null) return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
      undefined, options.diagnostics);
    if (!await acquireRuntimeRoomLease(db, identity, actorId, actorSeat, clock, roomLeaseToken)) {
      return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
        { actorId, actionRevision }, options.diagnostics);
    }
  } catch {
    return { kind: "retryable_error", stage: "claim", code: "d1_unavailable", retryAt: clock() + 1_000 };
  }

  let work: RuntimeWork | null = null;
  let workCreated = false;
  let workLeaseToken: string | null = null;
  let updateClaimedWork: ((status: BotWorkStatus, errorCode: BotErrorCode | null, availableAt?: number, attempts?: number) => Promise<boolean>) | null = null;
  try {
    stage = "reconcile";
    await options.beforeInitialWorkRead?.({ roomLeaseToken, actorId, actorSeat, actionRevision: snapshot.actionRevision });
    work = await db.prepare(`SELECT * FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
      .bind(identity.roomId, actorId, snapshot.actionRevision).first<RuntimeWork>();
    if (!work) {
      await options.beforeInitialWorkInsert?.({ roomLeaseToken });
      const insertNow = clock();
      const scheduleStartedAt = clock();
      const inserted = await insertGuardedBotWork(db, identity, snapshot, roomLeaseToken, insertNow, random, fastTestPacing);
      workCreated = (inserted?.changes ?? 0) > 0;
      work = await db.prepare(`SELECT * FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
        .bind(identity.roomId, actorId, snapshot.actionRevision).first<RuntimeWork>();
      if (workCreated && work) {
        await emitBotProgressIssueDiagnostic(options.diagnostics,
          botProgressIssueFacts(identity, snapshot, work.decision_id, options.diagnostics?.ticketId), {
          stage: "work_created", result: "scheduled", obligation: "bot_action", workStatus: "pending",
          attempt: 0, generation: options.diagnostics?.generation, dueAt: work.available_at,
          availableDelayMs: Math.max(0, work.available_at - insertNow), candidateCount: snapshot.harvestIssue?.availableCount,
          ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
        });
        const targetCardFacts = targetCardIssueFacts(identity, snapshot);
        if (targetCardFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
          stage: "work_created", phase: "response", result: "scheduled", nextObligation: "bot",
          workStatus: "pending", attempt: 0, generation: options.diagnostics?.generation,
          availableDelayMs: Math.max(0, work.available_at - insertNow), leaseValid: false,
        });
      }
      if (inserted?.changes) emitBotDiagnostic(options.diagnostics, {
        event: "bot_runtime_timing", roomCode: identity.roomCode, decisionId: inserted.decisionId,
        stage: "work_schedule", elapsedMs: Math.max(0, clock() - scheduleStartedAt), atMs: clock(),
        createdAtMs: insertNow, availableAtMs: inserted.availableAt, actorSeat, heroSelection: snapshot.status === "heroes" && !snapshot.heroFinalizationRequired,
      });
      if (!work && (inserted?.changes ?? 0) <= 0) return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
        { actorId, actionRevision: snapshot.actionRevision }, options.diagnostics);
    }
    if (!work) return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
      { actorId, actionRevision: snapshot.actionRevision }, options.diagnostics);
    const workNow = clock();
    if (work.status === "consumed") return fencedInitial({ kind: "failed", stage: "reconcile", code: "same_key_still_eligible",
      decisionId: work.decision_id });
    if (["unsupported", "failed", "stale", "waiting_for_human"].includes(work.status)) {
      return fencedInitial({ kind: "failed", stage: "reconcile", code: "dispatch_failed" });
    }
    if (work.status === "claimed" && (work.lease_until ?? 0) > workNow) {
      return fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until! });
    }
    if (work.available_at > workNow) return fencedInitial({ kind: "deferred", reason: "early", until: work.available_at });
    if (work.attempts >= MAX_ATTEMPTS) {
      const failedAt = clock();
      const failed = await db.prepare(`UPDATE bot_work SET status = 'failed', error_code = 'dispatch_error', lease_token = NULL,
        lease_until = NULL, updated_at = ? WHERE decision_id = ? AND room_id = ? AND bot_id = ? AND action_revision = ? AND attempts >= ?
          AND (status = 'pending' OR (status = 'claimed' AND COALESCE(lease_until, 0) <= ?))
          AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
          AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
            AND p.controller_type = 'bot' AND p.is_test_player = 0)
          AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ? AND s.lease_until > ?)`)
        .bind(failedAt, work.decision_id, identity.roomId, actorId, snapshot.actionRevision, MAX_ATTEMPTS, failedAt,
          identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
          identity.roomId, roomLeaseToken, failedAt).run();
      return (failed.meta.changes ?? 0) > 0
        ? fencedInitial({ kind: "failed", stage: "dispatch", code: "dispatch_failed", decisionId: work.decision_id })
        : await resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
          undefined, options.diagnostics);
    }

    const staleAt = clock();
    const stalePending = await db.prepare(`UPDATE bot_work SET status = 'stale', error_code = 'revision_changed', updated_at = ?
      WHERE room_id = ? AND status = 'pending' AND action_revision != ?
        AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
        AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
          AND p.controller_type = 'bot' AND p.is_test_player = 0)
        AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ? AND s.lease_until > ?)`)
      .bind(staleAt, identity.roomId, snapshot.actionRevision,
        identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
        identity.roomId, roomLeaseToken, staleAt).run();
    void stalePending;

    stage = "claim";
    await options.beforeWorkClaim?.({ roomLeaseToken, decisionId: work.decision_id });
    const ownedWorkLeaseToken = crypto.randomUUID();
    workLeaseToken = ownedWorkLeaseToken;
    const claimAt = clock();
    const workLeaseUntil = claimAt + RUN_LEASE_MS;
    let claimChanges = 0;
    let reservationChanges = 0;
    if (work.budget_reserved) {
      const claimed = await db.prepare(`UPDATE bot_work SET status = 'claimed', attempts = attempts + 1,
        lease_token = ?, lease_until = ?, error_code = NULL, updated_at = ?
        WHERE decision_id = ? AND room_id = ? AND bot_id = ? AND action_revision = ? AND budget_reserved = 1
          AND attempts = ? AND attempts < ? AND available_at = ? AND available_at <= ?
          AND (status = 'pending' OR (status = 'claimed' AND COALESCE(lease_until, 0) <= ?))
          AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
          AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
            AND p.controller_type = 'bot' AND p.is_test_player = 0)
          AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ? AND s.lease_until > ?)`)
        .bind(ownedWorkLeaseToken, workLeaseUntil, claimAt, work.decision_id, identity.roomId, actorId, snapshot.actionRevision,
          work.attempts, MAX_ATTEMPTS, work.available_at, claimAt, claimAt, identity.roomId, identity.roomCode,
          identity.roomId, actorId, actorSeat, identity.roomId, roomLeaseToken, claimAt).run();
      claimChanges = claimed.meta.changes ?? 0;
    } else {
      const [claimed, reserved] = await db.batch([
        db.prepare(`UPDATE bot_work SET status = 'claimed', budget_reserved = 1, attempts = attempts + 1,
          lease_token = ?, lease_until = ?, error_code = NULL, updated_at = ?
          WHERE decision_id = ? AND room_id = ? AND bot_id = ? AND action_revision = ? AND budget_reserved = 0
            AND attempts = ? AND attempts < ? AND available_at = ? AND available_at <= ?
            AND (status = 'pending' OR (status = 'claimed' AND COALESCE(lease_until, 0) <= ?))
            AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
              AND p.controller_type = 'bot' AND p.is_test_player = 0)
            AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ?
              AND s.lease_until > ? AND s.actions_reserved < ?)`)
          .bind(ownedWorkLeaseToken, workLeaseUntil, claimAt, work.decision_id, identity.roomId, actorId, snapshot.actionRevision,
            work.attempts, MAX_ATTEMPTS, work.available_at, claimAt, claimAt, identity.roomId, identity.roomCode,
            identity.roomId, actorId, actorSeat, identity.roomId, roomLeaseToken, claimAt, MAX_ROOM_ACTIONS),
        db.prepare(`UPDATE bot_room_scheduler SET actions_reserved = actions_reserved + 1, updated_at = ?
          WHERE room_id = ? AND lease_token = ? AND lease_until > ? AND actions_reserved < ?
            AND EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
            AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
              AND p.controller_type = 'bot' AND p.is_test_player = 0)
            AND EXISTS (SELECT 1 FROM bot_work w WHERE w.decision_id = ? AND w.room_id = ? AND w.bot_id = ?
              AND w.action_revision = ? AND w.status = 'claimed' AND w.budget_reserved = 1
              AND w.lease_token = ? AND w.lease_until = ? AND w.attempts = ?
              AND w.available_at = ? AND w.available_at <= ?)`)
          .bind(claimAt, identity.roomId, roomLeaseToken, claimAt, MAX_ROOM_ACTIONS,
            identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
            work.decision_id, identity.roomId, actorId, snapshot.actionRevision,
            ownedWorkLeaseToken, workLeaseUntil, work.attempts + 1, work.available_at, claimAt),
      ]);
      claimChanges = claimed?.meta.changes ?? 0;
      reservationChanges = reserved?.meta.changes ?? 0;
      if (claimChanges !== reservationChanges || claimChanges > 1 || reservationChanges > 1) {
        emitBotDiagnostic(options.diagnostics, { event: "bot_progress_failure", roomCode: identity.roomCode,
          stage: "claim", code: "invalid_completion" });
        return fencedInitial({ kind: "failed", stage: "claim", code: "invalid_completion", decisionId: work.decision_id });
      }
    }
    if (claimChanges <= 0) {
      const [current, currentBudget] = await db.batch([
        db.prepare("SELECT * FROM bot_work WHERE decision_id = ? AND room_id = ?").bind(work.decision_id, identity.roomId),
        db.prepare("SELECT actions_reserved, lease_token, lease_until FROM bot_room_scheduler WHERE room_id = ?").bind(identity.roomId),
      ]);
      const liveWork = (current?.results?.[0] ?? null) as RuntimeWork | null;
      const budget = (currentBudget?.results?.[0] ?? null) as { actions_reserved: number; lease_token: string | null; lease_until: number | null } | null;
      const checkedAt = clock();
      if (liveWork?.status === "claimed" && (liveWork.lease_until ?? 0) > checkedAt) {
        return fencedInitial({ kind: "deferred", reason: "work_lease", until: liveWork.lease_until! });
      }
      if (!work.budget_reserved && budget?.lease_token === roomLeaseToken && (budget.lease_until ?? 0) > checkedAt
        && budget.actions_reserved >= MAX_ROOM_ACTIONS && liveWork?.budget_reserved === 0
        && liveWork.status === "pending") return fencedInitial({ kind: "failed", stage: "claim", code: "dispatch_failed", decisionId: work.decision_id });
      return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
        undefined, options.diagnostics);
    }
    work = { ...work, attempts: work.attempts + 1, status: "claimed", budget_reserved: 1,
      lease_token: ownedWorkLeaseToken, lease_until: workLeaseUntil };
    const targetCardFacts = targetCardIssueFacts(identity, snapshot);
    const progressFacts = botProgressIssueFacts(identity, snapshot, work.decision_id, options.diagnostics?.ticketId);
    await emitBotProgressIssueDiagnostic(options.diagnostics, progressFacts, {
      stage: "work_claimed", result: "scheduled", obligation: "bot_action", workStatus: "claimed",
      attempt: work.attempts, generation: options.diagnostics?.generation, dueAt: work.lease_until ?? undefined,
      availableDelayMs: Math.max(0, work.available_at - claimAt), leaseValid: work.lease_until > claimAt,
      candidateCount: snapshot.harvestIssue?.availableCount,
      ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
    });
    if (targetCardFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
      stage: "work_claimed", result: "scheduled", workStatus: "claimed", attempt: work.attempts,
      generation: options.diagnostics?.generation, availableDelayMs: Math.max(0, work.available_at - claimAt), leaseValid: work.lease_until > claimAt,
    });

    const updateWork = async (status: BotWorkStatus, errorCode: BotErrorCode | null, availableAt?: number, attempts?: number) => {
      const updateAt = clock();
      const nextAvailableAt = availableAt ?? updateAt;
      const updated = await db.prepare(`UPDATE bot_work SET status = ?, error_code = ?, available_at = ?,
        attempts = COALESCE(?, attempts), lease_token = NULL, lease_until = NULL, updated_at = ?
        WHERE decision_id = ? AND status = 'claimed' AND lease_token = ? AND lease_until > ?
          AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = ? AND lease_token = ? AND lease_until > ?)`)
        .bind(status, errorCode, nextAvailableAt, attempts ?? null, updateAt, work!.decision_id, ownedWorkLeaseToken, updateAt,
          identity.roomId, roomLeaseToken, updateAt).run();
      const changed = (updated.meta.changes ?? 0) > 0;
      if (changed && work) work = { ...work, status, error_code: errorCode, available_at: nextAvailableAt,
        attempts: attempts ?? work.attempts, lease_token: null, lease_until: null };
      if (changed && targetCardFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
        stage: status === "consumed" ? "work_consumed"
          : status === "failed" || status === "stale" || status === "unsupported" ? "runtime_failure" : "dispatch_completed",
        result: status === "consumed" ? "consumed"
          : status === "pending" ? "retry"
            : status === "stale" ? "stale"
              : status === "failed" || status === "unsupported" ? "failed" : "rejected",
        workStatus: status, attempt: work?.attempts ?? attempts ?? 0,
        generation: options.diagnostics?.generation,
        availableDelayMs: status === "pending" ? Math.max(0, nextAvailableAt - updateAt) : 0,
        leaseValid: false,
        ...(errorCode ? { errorCode } : {}),
      });
      if (changed) await emitBotProgressIssueDiagnostic(options.diagnostics, progressFacts, {
        stage: status === "consumed" ? "work_consumed"
          : status === "stale" ? "cas_rejected"
            : status === "failed" || status === "unsupported" ? "terminal_failure" : "dispatch_completed",
        result: status === "consumed" ? "consumed"
          : status === "pending" ? "retry"
            : status === "stale" ? "stale"
              : status === "failed" || status === "unsupported" ? "failed" : "rejected",
        workStatus: status, attempt: work?.attempts ?? attempts ?? 0, generation: options.diagnostics?.generation,
        dueAt: status === "pending" ? nextAvailableAt : undefined,
        availableDelayMs: status === "pending" ? Math.max(0, nextAvailableAt - updateAt) : 0,
        leaseValid: false, ...(errorCode ? { errorCode, blockedReason: errorCode } : {}),
        ...(snapshot.harvestIssue ? { candidateCount: snapshot.harvestIssue.availableCount } : {}),
      });
      return changed;
    };
    updateClaimedWork = updateWork;

    stage = "dispatch";
    const dispatchStartedAt = clock();
    emitBotDiagnostic(options.diagnostics, { event: "bot_runtime_timing", roomCode: identity.roomCode,
      decisionId: work.decision_id, stage: "dispatch_start", elapsedMs: 0, atMs: dispatchStartedAt,
      ticketId: options.diagnostics?.ticketId, generation: options.diagnostics?.generation,
      actorSeat, heroSelection: snapshot.status === "heroes" && !snapshot.heroFinalizationRequired });
    await emitBotProgressIssueDiagnostic(options.diagnostics, progressFacts, {
      stage: "dispatch_started", result: "received", obligation: "bot_action", workStatus: "claimed",
      attempt: work.attempts, generation: options.diagnostics?.generation, dueAt: work.lease_until ?? undefined,
      leaseValid: work.lease_until > dispatchStartedAt, candidateCount: snapshot.harvestIssue?.availableCount,
      ...(snapshot.actorSeat === null ? {} : { nextActorSeat: snapshot.actorSeat }),
    });
    if (targetCardFacts) await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
      stage: "dispatch_started", phase: "response", workStatus: "claimed", attempt: work.attempts,
      generation: options.diagnostics?.generation, leaseValid: work.lease_until > dispatchStartedAt,
    });
    const runtimeFence = { runToken, roomLeaseToken, workLeaseToken: ownedWorkLeaseToken };
    const localD1AwaitEnabled = options.diagnostics?.localD1AwaitEvidenceEnabled && snapshot.localC07D1AwaitRoom;
    if (localD1AwaitEnabled) startLocalBotD1AwaitEvidence(options.diagnostics?.d1Access);
    const actionOutcome = snapshot.status === "heroes" && !options.dispatch
      ? await handlers.runCanonicalBotHeroSelection(attachBotExecutionContext(createBotActionPrincipal({
        roomId: identity.roomId, botId: actorId, actionRevision: snapshot.actionRevision,
        decisionId: work.decision_id, runtimeFence, diagnostics: options.diagnostics,
      }), createBotExecutionContext({ decisionId: work.decision_id, actorId, actionRevision: snapshot.actionRevision },
        { roomId: identity.roomId, roomCode: identity.roomCode }, false)))
      : await (options.dispatch ?? runBotStepOutcome)(db, {
        code: identity.roomCode,
        botId: actorId,
        actionRevision: snapshot.actionRevision,
        decisionId: work.decision_id,
        runtimeFence,
        diagnostics: options.diagnostics,
      });
    if (localD1AwaitEnabled) finishLocalBotD1AwaitEvidence(options.diagnostics?.d1Access);
    const dispatchEndedAt = clock();
    emitBotDiagnostic(options.diagnostics, { event: "bot_runtime_timing", roomCode: identity.roomCode,
      decisionId: work.decision_id, stage: "dispatch_end", elapsedMs: dispatchEndedAt - dispatchStartedAt,
      atMs: dispatchEndedAt, ticketId: options.diagnostics?.ticketId, generation: options.diagnostics?.generation,
      actorSeat, heroSelection: snapshot.status === "heroes" && !snapshot.heroFinalizationRequired });
    await emitBotProgressIssueDiagnostic(options.diagnostics, progressFacts, {
      stage: "dispatch_completed", result: !isBotActionOutcome(actionOutcome) || actionOutcome.kind === "failed" ? "failed"
        : actionOutcome.kind === "committed" ? "committed" : actionOutcome.kind === "stale" ? "stale" : "rejected",
      obligation: "bot_action", workStatus: "claimed", attempt: work.attempts,
      generation: options.diagnostics?.generation, availableDelayMs: Math.max(0, dispatchEndedAt - dispatchStartedAt),
      leaseValid: work.lease_until > dispatchEndedAt, candidateCount: snapshot.harvestIssue?.availableCount,
      dispatchOutcome: isBotActionOutcome(actionOutcome) ? actionOutcome.kind : "unknown",
      ...(isBotActionOutcome(actionOutcome) && "errorCode" in actionOutcome ? { blockedReason: actionOutcome.errorCode } : {}),
    });
    if (targetCardFacts) {
      const outcomeKind = isBotActionOutcome(actionOutcome) ? actionOutcome.kind : "failed";
      await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
        stage: "dispatch_completed", phase: "response",
        result: outcomeKind === "committed" ? "committed"
          : outcomeKind === "stale" ? "stale"
            : outcomeKind === "unsupported" ? "rejected" : "failed",
        workStatus: "claimed", attempt: work.attempts, generation: options.diagnostics?.generation,
        leaseValid: work.lease_until > dispatchEndedAt,
        ...("errorCode" in actionOutcome && typeof actionOutcome.errorCode === "string"
          && ["dispatch_error", "dispatch_rejected", "unsupported_bot_decision", "revision_changed"].includes(actionOutcome.errorCode)
          ? { errorCode: actionOutcome.errorCode as BotErrorCode } : {}),
      });
    }
    stage = "canonical_commit";
    const correlated = isBotActionOutcome(actionOutcome)
      && actionOutcome.decisionId === work.decision_id && actionOutcome.actorId === actorId
      && actionOutcome.actionRevision === snapshot.actionRevision;
    if (!correlated) {
      const failed = await updateWork("failed", "dispatch_rejected");
      return failed ? fencedInitial({ kind: "failed", stage: "dispatch", code: "invalid_completion", decisionId: work.decision_id })
        : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
    }
    if (actionOutcome.kind === "committed") {
      const proof = actionOutcome.commitProof;
      if (proof.roomId !== identity.roomId || proof.decisionId !== work.decision_id || proof.actorId !== actorId
        || proof.actionRevision !== snapshot.actionRevision) {
        const failed = await updateWork("failed", "dispatch_rejected");
        return failed ? fencedInitial({ kind: "failed", stage: "canonical_commit", code: "invalid_completion", decisionId: work.decision_id })
          : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
      }
      await options.afterCanonicalCommitBeforeWorkSettlement?.({ roomLeaseToken, workLeaseToken: ownedWorkLeaseToken,
        decisionId: work.decision_id, actorId, actionRevision: snapshot.actionRevision });
      const consumedStartedAt = clock();
      if (!await updateWork("consumed", null)) {
        const current = await db.prepare("SELECT lease_until FROM bot_work WHERE decision_id = ? AND room_id = ?")
          .bind(work.decision_id, identity.roomId).first<{ lease_until: number | null }>();
        return fencedInitial({ kind: "deferred", reason: "work_lease", until: Math.max(clock(), current?.lease_until ?? clock() + RUN_LEASE_MS) });
      }
      emitBotDiagnostic(options.diagnostics, { event: "bot_runtime_timing", roomCode: identity.roomCode,
        decisionId: work.decision_id, stage: "work_consumed", elapsedMs: Math.max(0, clock() - consumedStartedAt),
        atMs: clock(), ticketId: options.diagnostics?.ticketId, generation: options.diagnostics?.generation,
        actorSeat, heroSelection: options.diagnostics?.heroSelection });
      await emitBotProgressIssueDiagnostic(options.diagnostics, progressFacts, {
        stage: "cas_committed", result: "committed", casOutcome: "committed", dispatchOutcome: "committed",
        workStatus: "consumed", attempt: work.attempts, generation: options.diagnostics?.generation,
        leaseValid: false, candidateCount: snapshot.harvestIssue?.availableCount,
      });
      await options.afterCanonicalCommitBeforeSuccessor?.({
        decisionId: work.decision_id, actorId, actionRevision: snapshot.actionRevision,
      });
      const next = await reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, work.decision_id,
        recovery, options.grantedTicket, undefined, roomLeaseToken);
      if (targetCardFacts) {
        const nextObligation = next.kind === "committed_or_stale"
          ? next.next.kind === "idle" ? next.next.reason : next.next.kind
          : next.kind === "retryable_error" || next.kind === "deferred" ? "retry"
            : next.kind === "idle" ? next.reason : "failed";
        await emitTargetCardIssueDiagnostic(options.diagnostics, targetCardFacts, {
          stage: "successor_scheduled",
          phase: "play",
          result: nextObligation === "retry" ? "retry" : nextObligation === "failed" ? "failed" : "scheduled",
          nextObligation,
          workStatus: "consumed",
          attempt: work.attempts,
          generation: options.diagnostics?.generation,
        });
      }
      return next;
    }
    if (actionOutcome.kind === "stale") {
      if (!await updateWork("stale", "revision_changed", undefined, Math.max(0, work.attempts - 1))) {
        return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
          undefined, options.diagnostics);
      }
      const next = await reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, work.decision_id,
        recovery, options.grantedTicket, undefined, roomLeaseToken);
      return next;
    }
    if (actionOutcome.kind === "waiting_for_human") {
      if (!await updateWork("waiting_for_human", null, undefined, Math.max(0, work.attempts - 1))) {
        return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
          undefined, options.diagnostics);
      }
      const next = await reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, work.decision_id,
        recovery, options.grantedTicket, undefined, roomLeaseToken);
      return next;
    }
    if (actionOutcome.kind === "unsupported") {
      const failed = await updateWork("unsupported", "unsupported_bot_decision");
      return failed ? fencedInitial({ kind: "failed", stage: "dispatch", code: "canonical_rejected", decisionId: work.decision_id })
        : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
    }
    if (actionOutcome.kind === "failed" && actionOutcome.retryable) {
      // The canonical write can succeed even when its typed result is lost or
      // malformed on the way back to the scheduler. Before retrying that
      // action, re-read the canonical actor/revision. If authority has moved,
      // stale this exact leased work item and continue from the new canonical
      // obligation instead of retrying a choice that already settled.
      let postDispatchSnapshot: RuntimeSnapshot = null;
      try {
        postDispatchSnapshot = await handlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
      } catch { /* A failed canonical read keeps the existing bounded retry path. */ }
      const stillCanonicalActor = postDispatchSnapshot?.roomId === identity.roomId
        && postDispatchSnapshot.obligation.kind === "bot_action"
        && postDispatchSnapshot.obligation.actorId === actorId
        && postDispatchSnapshot.actionRevision === snapshot.actionRevision
        && postDispatchSnapshot.eligibleBotIds.includes(actorId);
      if (postDispatchSnapshot?.roomId === identity.roomId && !stillCanonicalActor) {
        if (!await updateWork("stale", "revision_changed", clock(), Math.max(0, work.attempts - 1))) {
          return resolveRuntimeLeaseFence(db, identity, roomLeaseToken, clock, recovery, options.grantedTicket,
            undefined, options.diagnostics);
        }
        const next = await reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, work.decision_id,
          recovery, options.grantedTicket, undefined, roomLeaseToken);
        return next;
      }
      const attempts = work.attempts;
      if (attempts >= MAX_ATTEMPTS) {
        const failed = await updateWork("failed", "dispatch_error");
        return failed ? fencedInitial({ kind: "failed", stage: "dispatch", code: "dispatch_failed", decisionId: work.decision_id })
          : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
      }
      const retryAt = clock() + (attempts === 1 ? 1_000 : 5_000);
      if (!await updateWork("pending", "dispatch_error", retryAt)) return { kind: "retryable_error", stage: "dispatch", code: "lease_fence_rejected", retryAt, decisionId: work.decision_id };
      return { kind: "retryable_error", stage: "dispatch", code: "dispatch_failed", retryAt, decisionId: work.decision_id };
    }
    const failed = await updateWork("failed", "dispatch_rejected");
    return failed ? fencedInitial({ kind: "failed", stage: "dispatch", code: "canonical_rejected", decisionId: work.decision_id })
      : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
  } catch {
    if (work && workLeaseToken && updateClaimedWork) {
      if (["consumed", "stale", "waiting_for_human"].includes(work.status)) {
        return { kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000,
          completedDecisionId: work.decision_id };
      }
      if (work.status === "claimed") {
        try {
          const latestHandlers = await loadRoomRouteHandlers();
          const latest = await latestHandlers.botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
          if (!latest || latest.roomId !== identity.roomId || latest.actionRevision !== work.action_revision
            || !latest.eligibleBotIds.includes(work.bot_id)) {
            if (await updateClaimedWork("stale", "revision_changed", clock(), Math.max(0, work.attempts - 1))) {
              const next = await reconcileRuntimeNext(db, identity, random, fastTestPacing, options.diagnostics, work.decision_id,
                recovery, options.grantedTicket, undefined, roomLeaseToken);
              return next;
            }
          } else if (work.attempts >= MAX_ATTEMPTS) {
            const failed = await updateClaimedWork("failed", "dispatch_error");
            return failed ? fencedInitial({ kind: "failed", stage, code: "dispatch_failed", decisionId: work.decision_id })
              : fencedInitial({ kind: "deferred", reason: "work_lease", until: work.lease_until ?? clock() + RUN_LEASE_MS });
          } else {
            const retryAt = clock() + (work.attempts === 1 ? 1_000 : 5_000);
            if (await updateClaimedWork("pending", "dispatch_error", retryAt)) {
              return { kind: "retryable_error", stage, code: "dispatch_failed", retryAt, decisionId: work.decision_id };
            }
          }
          const current = await db.prepare("SELECT status, lease_until, available_at FROM bot_work WHERE decision_id = ? AND room_id = ?")
            .bind(work.decision_id, identity.roomId).first<{ status: string; lease_until: number | null; available_at: number }>();
          if (current?.status === "pending") return { kind: "retryable_error", stage, code: "dispatch_failed", retryAt: current.available_at, decisionId: work.decision_id };
          if (current?.status === "claimed") return fencedInitial({ kind: "deferred", reason: "work_lease", until: Math.max(clock(), current.lease_until ?? clock() + RUN_LEASE_MS) });
          if (current && ["consumed", "stale", "waiting_for_human"].includes(current.status)) {
            return { kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: clock() + 1_000,
              completedDecisionId: work.decision_id };
          }
          return fencedInitial({ kind: "failed", stage: "complete", code: "invalid_completion" });
        } catch {
          return fencedInitial({ kind: "deferred", reason: "work_lease", until: Math.max(clock(), work.lease_until ?? clock() + RUN_LEASE_MS) });
        }
      }
    }
    return { kind: "retryable_error", stage, code: stage === "d1_read" ? "d1_unavailable" : "dispatch_failed", retryAt: clock() + 1_000 };
  } finally {
    await releaseRuntimeRoomLease(db, identity, roomLeaseToken, clock);
  }
}
