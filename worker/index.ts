import { BOT_CHOICE_KINDS, type BotChoiceKind } from "../ai/bot-observation";
import { createOpenAIMockDecisionPolicy } from "../ai/openai-decision-transport";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { seedPlayingGame, type SeedPlayingGameInput } from "./test-playing-game";
import { BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP, executeBotProgressOne, runBotScheduler, runBotStep, runBotStepOutcome } from "./bot-driver";
import { armLocalTurnBoundaryMutationPause, clearLocalTurnBoundaryMutationPauses,
  localTurnBoundaryMutationPauseStatus, releaseLocalTurnBoundaryMutationPause } from "./bot-mutation-guard";
import { emitBotDiagnostic, emitBotProgressIssueDiagnostic, runBotSchedulerWake,
  type BotSchedulerDiagnosticContext, type BotWakeSource } from "./bot-diagnostics";
import {
  appendBotIssueDiagnostic,
  BotProgressHttpError,
  createBotProgressRecovery,
  isBotProgressTicket,
  isCanonicalTransportTicket,
  type BotRoomIdentity,
  type BotProgressNamespace,
  type BotQueueBinding,
} from "./bot-progress";
import { BotProgressAlarm } from "./bot-progress-do";
import { CanonicalPermitStore, armLocalCanonicalJoinCommitResponseLoss,
  armLocalCanonicalInitialDealCommitResponseLoss, armLocalCanonicalW05PlayCommitResponseLoss, armLocalCanonicalW06CommitResponseLoss,
  clearLocalCanonicalJoinCommitResponseLoss } from "../app/api/rooms/canonical/permit-store";
import { readCanonicalSnapshot } from "../app/api/rooms/canonical/room-snapshot";
import { prepareReadControl, validateReadControl } from "../app/api/rooms/canonical/read-control";
import type { ReadControlRow } from "../app/api/rooms/canonical/types";
import { canonicalPermitOperationKind, createCanonicalPermitTransport } from "./canonical-permits";
import {
  acknowledgeCanonicalLocalTestPrefix,
  bootstrapCanonicalTestLobby,
  canonicalTestResult,
  clearCanonicalLocalTestCapabilities,
  executeCanonicalOperation,
  initializeCanonicalLocalTestLatch,
  lookupCanonicalTestResult,
  sealCanonicalLocalTestPrefix,
  registerCanonicalOperation,
  executeRegisteredCanonicalOperation,
} from "../app/api/rooms/canonical/writer";
import type { CanonicalOperationInput, CanonicalPermit } from "../app/api/rooms/canonical/contracts";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  WTK_TEST_CAPABILITIES?: string;
  BOT_TEST_FAST_PACING?: string;
  BOT_TEST_D1_AWAIT_EVIDENCE?: string;
  BOT_DEMO_ENABLED?: string;
  BOT_TEST_MODE_ENABLED?: string;
  BOT_POSTWRITE_SCHEDULER_ENABLED?: string;
  BOT_DIAGNOSTICS_ENABLED?: string;
  BOT_DIAGNOSTICS_PRIVATE_STAGING?: string;
  BOT_ISSUE_DIAGNOSTICS_ENABLED?: string;
  BOT_CONTINUATIONS?: BotQueueBinding;
  BOT_PROGRESS_DO?: BotProgressNamespace;
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

type BotQueueMessage = { body: unknown; attempts?: number; ack?(): void; retry?(options?: { delaySeconds?: number }): void };
type BotQueueBatch = { messages: readonly BotQueueMessage[]; queue: string };

type LocalCanonicalRequest = {
  action?: unknown; roomUuid?: unknown; code?: unknown; token?: unknown; actorId?: unknown; kind?: unknown;
  ready?: unknown; windowId?: unknown; choice?: unknown; authorizedAt?: unknown; now?: unknown; sequence?: unknown; through?: unknown;
  revokeRegistered?: unknown; hostName?: unknown; maxPlayers?: unknown;
  mutationId?: unknown; intentDigest?: unknown; holdAfterCommit?: unknown; consume?: unknown;
};

async function localCanonicalTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function localCanonicalCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (byte) => alphabet[byte % alphabet.length]).join("");
}

function canonicalTestInput(body: LocalCanonicalRequest, tokenHash: string): CanonicalOperationInput | null {
  if (typeof body.actorId !== "string" || !body.actorId || typeof body.kind !== "string") return null;
  if (body.kind === "w19_ready" && typeof body.ready === "boolean") {
    return { kind: "w19_ready", actorId: body.actorId, tokenHash, ready: body.ready };
  }
  if (body.kind === "w02_enable_all_bot") return { kind: "w02_enable_all_bot", actorId: body.actorId, tokenHash };
  if ((body.kind === "w07_shared_submission" || body.kind === "w07_negation_submission")
    && typeof body.windowId === "string" && body.choice && typeof body.choice === "object") {
    const choice = body.choice as { kind?: unknown; providerId?: unknown; cardIds?: unknown };
    const now = typeof body.now === "number" ? body.now : Date.now();
    const authorizedAt = typeof body.authorizedAt === "number" ? body.authorizedAt : now;
    if (choice.kind === "pass") return {
      kind: body.kind, actorId: body.actorId, tokenHash, windowId: body.windowId, choice: { kind: "pass" },
      authorizedAt, now,
    };
    if (choice.kind === "intent" && typeof choice.providerId === "string" && Array.isArray(choice.cardIds)
      && choice.cardIds.every((cardId) => typeof cardId === "string")) return {
      kind: body.kind, actorId: body.actorId, tokenHash, windowId: body.windowId,
      choice: { kind: "intent", providerId: choice.providerId, cardIds: choice.cardIds as string[] },
      authorizedAt, now,
    };
  }
  return null;
}

let testCapabilityCleanup: (() => void) | null = null;
let testCapabilitySetup: Promise<void> | null = null;
let localBotQueuePaused = false;
const localBotQueueTickets = new Map<string, import("./bot-progress").BotProgressTicket>();
const localBotQueueHeldRooms = new Set<string>();
const localBotQueueDeliveryBypassRooms = new Set<string>();
const localBotQueueDeliveryBudgets = new Map<string, number>();
const localHarvestChoiceDispatchFailureSeats = new Map<string, number>();
const localHarvestCommittedAckDropSeats = new Map<string, number>();
const localSuccessorReadFailures = new Set<string>();
const localProtectedInsertFailures = new Map<string, number>();
const localJoinCommitResponseLosses = new Map<string, { roomId: string; state: "armed" | "response_lost_after_commit" }>();
type LocalW05ResponseLoss = {
  roomId: string;
  state: "armed" | "committed_waiting" | "response_lost_after_commit" | "barrier_timeout";
  released: boolean;
};
const localW05PlayCommitResponseLosses = new Map<string, LocalW05ResponseLoss>();
const localW06CommitResponseLosses = new Map<string, { roomId: string; state: "armed" | "response_lost_after_commit" }>();
const localInitialDealCommitResponseLosses = new Map<string, { roomId: string; state: "armed" | "response_lost_after_commit" }>();
type LocalCompletionSummary = {
  resultKind: string;
  nextKind: string;
  completedDecisionId?: string;
  timerKind?: string;
  timerIdentity?: string;
  dueAt?: number;
  successorFence?: { mutationVersion: number; generation: number };
  successorObligationKind?: string;
  successorObservationPresent: boolean;
};
type LocalCompletionPause = { expectedResultKind: string; expectedNextKind?: string; expectedAction?: "negation_pass"; entered: boolean;
  released: boolean; summary?: LocalCompletionSummary; timer: ReturnType<typeof setTimeout> };
const localCompletionPauses = new Map<string, LocalCompletionPause>();

function localCompletionSummary(result: import("./bot-progress").BotProgressCompletion): LocalCompletionSummary {
  const observation = result.successorObservation;
  const proofFields = {
    successorObservationPresent: Boolean(observation),
    ...(observation ? { successorFence: observation.successorFence, successorObligationKind: observation.obligation.kind } : {}),
    ...(result.completedDecisionId ? { completedDecisionId: result.completedDecisionId } : {}),
  };
  if (result.kind === "committed_or_stale") {
    const nextKind = result.next.kind === "idle" ? result.next.reason : result.next.kind;
    return { resultKind: result.kind, nextKind, ...proofFields,
      ...(result.next.kind === "timer" ? { timerKind: result.next.timerKind ?? "unknown",
        ...(result.next.timerIdentity ? { timerIdentity: result.next.timerIdentity } : {}), dueAt: result.next.dueAt } : {}) };
  }
  if (result.kind === "idle") return { resultKind: result.kind, nextKind: result.reason, ...proofFields };
  if (result.kind === "failed") return { resultKind: result.kind, nextKind: "failed", ...proofFields };
  return { resultKind: result.kind, nextKind: "retry", ...proofFields };
}

function clearLocalCompletionPause(roomId: string) {
  const pause = localCompletionPauses.get(roomId);
  if (!pause) return false;
  clearTimeout(pause.timer);
  // Do not resolve a Promise from another Worker request context: Miniflare
  // cancels the Queue continuation in that case. The waiting Queue request
  // observes this local-only flag and resumes its own continuation.
  pause.released = true;
  if (!pause.entered && localCompletionPauses.get(roomId) === pause) localCompletionPauses.delete(roomId);
  return true;
}

async function waitAtLocalCompletionBoundary(env: Env, roomId: string, result: import("./bot-progress").BotProgressCompletion) {
  if (env.WTK_TEST_CAPABILITIES !== "1") return;
  const pause = localCompletionPauses.get(roomId);
  const summary = localCompletionSummary(result);
  if (!pause || pause.expectedResultKind !== summary.resultKind
    || pause.expectedNextKind && pause.expectedNextKind !== summary.nextKind) return;
  if (pause.expectedAction === "negation_pass") {
    if (result.kind !== "committed_or_stale" || !result.completedDecisionId) return;
    const pass = await env.DB.prepare(`SELECT 1 FROM bot_work w
      JOIN negation_window_submissions s ON s.room_id = w.room_id AND s.player_id = w.bot_id
      JOIN rooms r ON r.id = w.room_id
      WHERE w.room_id = ? AND w.decision_id = ? AND w.status = 'consumed'
        AND json_extract(s.submission_json, '$.kind') = 'pass'
        AND json_extract(r.pending_json, '$.kind') = 'negation_window'
        AND json_extract(r.pending_json, '$.windowId') = s.window_id
      LIMIT 1`).bind(roomId, result.completedDecisionId).first();
    if (!pass) return;
  }
  pause.entered = true;
  pause.summary = summary;
  try {
    while (!pause.released) await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
  finally {
    clearTimeout(pause.timer);
    if (localCompletionPauses.get(roomId) === pause) localCompletionPauses.delete(roomId);
  }
}

async function setupTestCapabilities(env: Env) {
  if (env.WTK_TEST_CAPABILITIES !== "1" || testCapabilityCleanup) return;
  testCapabilitySetup ??= import("../game/capabilities/test-fixtures").then(({ registerTestSemanticCapabilities }) => {
    testCapabilityCleanup = registerTestSemanticCapabilities();
  });
  await testCapabilitySetup;
}

function botSchedulerDiagnostics(env: Env, wakeSource: BotWakeSource, sink?: BotSchedulerDiagnosticContext["sink"], identity?: BotRoomIdentity): BotSchedulerDiagnosticContext {
  return {
    enabled: env.BOT_DIAGNOSTICS_ENABLED === "true",
    localD1AwaitEvidenceEnabled: env.WTK_TEST_CAPABILITIES === "1" && env.BOT_TEST_D1_AWAIT_EVIDENCE === "true",
    issueDiagnosticsEnabled: env.BOT_ISSUE_DIAGNOSTICS_ENABLED === "true",
    // D74 runtime evidence is strictly sanitized, including local test output.
    // Never enable private hand/role decision traces through the runtime path.
    privateStagingEnabled: false,
    scriptVersion: env.CF_VERSION_METADATA?.id ?? (env.WTK_TEST_CAPABILITIES === "1" && sink ? "local-test" : "unavailable"),
    wakeSource,
    ...(identity ? { roomId: identity.roomId, roomCode: identity.roomCode } : {}),
    ...(env.BOT_PROGRESS_DO && identity ? {
      persistIssueDiagnostic: (record) => appendBotIssueDiagnostic(env.BOT_PROGRESS_DO!, identity, record),
    } : {}),
    maxSuccessfulTransitions: BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP * 2,
    successfulTransitionsLogged: 0,
    ...(sink ? { sink } : {}),
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

/** Queue protocol authority comes from the room/control pair, never the code or wire version. */
async function queueRoomProtocol(database: D1Database, room: BotRoomIdentity): Promise<"legacy" | "protected" | "unavailable"> {
  try {
    const result = await prepareReadControl(database, { code: room.roomCode, expectedRoomId: room.roomId }).all<ReadControlRow>();
    const control = validateReadControl(result.results ?? []);
    return control.kind === "legacy" || control.kind === "protected" ? control.kind : "unavailable";
  } catch {
    // The old, explicitly pre-migration schema has neither the protocol column
    // nor the control table. Do not interpret an arbitrary D1 error as legacy.
    try {
      const [columns, objects] = await database.batch([
        database.prepare("PRAGMA table_info(rooms)"),
        database.prepare("SELECT name FROM sqlite_master WHERE name = 'canonical_room_control'"),
      ]);
      const names = (columns?.results ?? []) as { name: string }[];
      if (!names.some((column) => column.name === "id") || names.some((column) => column.name === "write_protocol")
        || (objects?.results ?? []).length) return "unavailable";
      const row = await database.prepare("SELECT id FROM rooms WHERE id = ? AND code = ?")
        .bind(room.roomId, room.roomCode).first<{ id: string }>();
      return row?.id === room.roomId ? "legacy" : "unavailable";
    } catch { return "unavailable"; }
  }
}

const worker = {
  async queue(batch: BotQueueBatch, env: Env): Promise<void> {
    const recovery = env.BOT_PROGRESS_DO ? createBotProgressRecovery(env.BOT_PROGRESS_DO) : null;
    for (const message of batch.messages) {
      const ack = () => message.ack?.();
      const retry = (delaySeconds: 2 | 5 = 2) => message.retry?.({ delaySeconds });
      if (isCanonicalTransportTicket(message.body)) {
        const ticket = message.body;
        const protocol = await queueRoomProtocol(env.DB, ticket);
        if (protocol !== "protected" || !env.BOT_PROGRESS_DO) { retry(5); continue; }
        // B2 owns genuine Bot execution. Never dispatch a v3 Bot to the v2 executor.
        if (ticket.kind === "bot") { retry(2); continue; }
        try {
          const response = await env.BOT_PROGRESS_DO.get(env.BOT_PROGRESS_DO.idFromName(ticket.roomId))
            .fetch(new Request("https://bot-progress.invalid/canonical/server/run", { method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ roomId: ticket.roomId, roomCode: ticket.roomCode, ticket }) }));
          const result: unknown = await response.json().catch(() => null);
          if (response.ok && result && typeof result === "object" && "durable" in result && result.durable === true) ack();
          else retry(2);
        } catch { retry(2); }
        continue;
      }
      if (!isBotProgressTicket(message.body)) {
        console.warn(JSON.stringify({ event: "bot_progress_invalid_ticket", queue: batch.queue }));
        ack();
        continue;
      }
      const ticket = message.body;
      if (await queueRoomProtocol(env.DB, ticket) !== "legacy") { retry(5); continue; }
      const diagnostics = botSchedulerDiagnostics(env, "queue", (line, level) => console[level](line), ticket);
      diagnostics.ticketId = ticket.ticketId;
      diagnostics.generation = ticket.generation;
      const issueFacts = { roomId: ticket.roomId, ticketId: ticket.ticketId, effect: "bot_progress" as const };
      const deliveryAttempt = Number.isSafeInteger(message.attempts) && message.attempts! >= 0
        ? Math.min(10_000, message.attempts!) : undefined;
      const reportQueueEvent = async (stage: Parameters<typeof emitBotProgressIssueDiagnostic>[2]["stage"],
        event: Omit<Parameters<typeof emitBotProgressIssueDiagnostic>[2], "stage">) => {
        await emitBotProgressIssueDiagnostic(diagnostics, issueFacts, { stage,
          generation: ticket.generation, ...(deliveryAttempt === undefined ? {} : { queueDeliveryAttempt: deliveryAttempt }),
          ...event });
      };
      await reportQueueEvent("queue_received", { result: "received", runtimeState: "issued" });
      if (!recovery) {
        retry(5);
        await reportQueueEvent("queue_retry_requested", { result: "retry", claimDisposition: "error", queueDisposition: "retry" });
        continue;
      }
      const testDeliveryBudget = env.WTK_TEST_CAPABILITIES === "1" ? localBotQueueDeliveryBudgets.get(ticket.roomId) : undefined;
      if (env.WTK_TEST_CAPABILITIES === "1" && !localBotQueueDeliveryBypassRooms.has(ticket.roomId)
        && (localBotQueuePaused || localBotQueueHeldRooms.has(ticket.roomId) || testDeliveryBudget === 0)) {
        localBotQueueTickets.set(ticket.roomId, ticket);
        ack();
        await reportQueueEvent("queue_acknowledged", { result: "consumed", queueDisposition: "ack", watchdogReason: "none" });
        continue;
      }
      const queueReceivedAt = Date.now();
      emitBotDiagnostic(diagnostics, { event: "bot_runtime_timing", roomCode: ticket.roomCode,
        decisionId: ticket.ticketId, stage: "queue_receive", elapsedMs: 0, atMs: queueReceivedAt,
        ticketId: ticket.ticketId, generation: ticket.generation });
      const claimStartedAt = Date.now();
      let claim;
      try { claim = await recovery.claim(ticket); }
      catch {
        retry(2);
        await reportQueueEvent("queue_claim_error", { result: "retry", claimDisposition: "error", queueDisposition: "retry" });
        continue;
      }
      const claimStage = claim.disposition === "granted" ? "queue_claimed"
        : claim.disposition === "deferred" ? "queue_claim_deferred"
          : claim.disposition === "covered" ? "queue_claim_covered"
            : claim.disposition === "stale" ? "queue_claim_stale" : "queue_claim_retry";
      const queueDisposition = claim.disposition === "retry" || !claim.durable ? "retry" : "ack";
      if (claim.disposition !== "granted") {
        if (queueDisposition === "ack") ack(); else retry(claim.disposition === "retry" ? claim.delaySeconds : 2);
        await reportQueueEvent(claimStage, { result: queueDisposition === "ack" ? "received" : "retry",
          claimDisposition: claim.disposition, queueDisposition,
          watchdogReason: claim.disposition === "deferred" ? "intent_active" : claim.disposition === "granted" ? "claim_granted" : "none",
          dueAt: "dueAt" in claim ? claim.dueAt ?? undefined : undefined });
        continue;
      }
      await reportQueueEvent("queue_claimed", { result: "received", claimDisposition: "granted",
        watchdogReason: "claim_granted" });
      if (claim.disposition === "granted") emitBotDiagnostic(diagnostics, {
        event: "bot_runtime_timing", roomCode: ticket.roomCode, decisionId: ticket.ticketId,
        stage: "claim", elapsedMs: Date.now() - claimStartedAt, atMs: Date.now(),
        ticketId: ticket.ticketId, generation: ticket.generation,
      });
      if (testDeliveryBudget !== undefined) localBotQueueDeliveryBudgets.set(ticket.roomId, Math.max(0, testDeliveryBudget - 1));
      let result;
      try {
        let injectedDispatch: typeof runBotStepOutcome | undefined;
        const failureSeat = env.WTK_TEST_CAPABILITIES === "1" ? localHarvestChoiceDispatchFailureSeats.get(ticket.roomId) : undefined;
        const dropAckSeat = env.WTK_TEST_CAPABILITIES === "1" ? localHarvestCommittedAckDropSeats.get(ticket.roomId) : undefined;
        if (failureSeat !== undefined || dropAckSeat !== undefined) {
          injectedDispatch = async (database, input) => {
            // Inspect the canonical action at the dispatcher boundary. Earlier
            // Negation response work for the same Harvest participant passes
            // through normally; the second mode drops only a real successful
            // canonical choice result to model a lost dispatch acknowledgement.
            const { botControllerSnapshot } = await import("../app/api/rooms/route");
            const snapshot = await botControllerSnapshot(ticket.roomCode, false, undefined, ticket.roomId);
            const pending = await database.prepare("SELECT json_extract(pending_json, '$.kind') AS kind FROM rooms WHERE id = ?")
              .bind(ticket.roomId).first<{ kind: string | null }>();
            const actorSeat = snapshot?.actorSeat;
            const harvestChoice = snapshot?.obligation.kind === "bot_action" && snapshot.harvestIssue
              && snapshot.harvestIssue.actorSeat === actorSeat && pending?.kind === "harvest";
            if (failureSeat !== undefined && harvestChoice && actorSeat === failureSeat) {
              localHarvestChoiceDispatchFailureSeats.delete(ticket.roomId);
              return {
                decisionId: input.decisionId ?? "missing",
                actorId: input.botId,
                actionRevision: input.actionRevision ?? "missing",
                kind: "failed",
                errorCode: "dispatch_error",
                retryable: true,
              };
            }
            const outcome = await runBotStepOutcome(database, input);
            if (dropAckSeat !== undefined && harvestChoice && actorSeat === dropAckSeat && outcome.kind === "committed") {
              localHarvestCommittedAckDropSeats.delete(ticket.roomId);
              return {
                decisionId: input.decisionId ?? "missing",
                actorId: input.botId,
                actionRevision: input.actionRevision ?? "missing",
                kind: "failed",
                errorCode: "dispatch_error",
                retryable: true,
              };
            }
            return outcome;
          };
        }
        result = await executeBotProgressOne(env.DB, { roomId: ticket.roomId, roomCode: ticket.roomCode }, claim.runToken, recovery, {
          fastTestPacing: env.WTK_TEST_CAPABILITIES === "1" && env.BOT_TEST_FAST_PACING === "true",
          diagnostics,
          ...(injectedDispatch ? { dispatch: injectedDispatch } : {}),
          ...(env.WTK_TEST_CAPABILITIES === "1" ? { afterCanonicalCommitBeforeSuccessor: async () => {
            if (localSuccessorReadFailures.delete(ticket.roomId)) throw new Error("injected_successor_probe_unavailable");
          } } : {}),
          ...(env.WTK_TEST_CAPABILITIES === "1" ? { beforeInitialWorkInsert: async ({ roomLeaseToken }) => {
            const remaining = localProtectedInsertFailures.get(ticket.roomId) ?? 0;
            if (remaining <= 0) return;
            if (remaining === 1) localProtectedInsertFailures.delete(ticket.roomId);
            else localProtectedInsertFailures.set(ticket.roomId, remaining - 1);
            const now = Date.now();
            const expired = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_until = ?, updated_at = ?
              WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
              .bind(now - 1, now, ticket.roomId, roomLeaseToken, now).run();
            if ((expired.meta.changes ?? 0) !== 1) throw new Error("protected_insert_fixture_lease_expiry_failed");
            // Expiring the acquired D1 lease before the guarded INSERT makes
            // the real production fence reject exactly this local Queue attempt.
          } } : {}),
          grantedTicket: ticket,
        });
      } catch {
        emitBotDiagnostic(diagnostics, { event: "bot_progress_failure", roomCode: ticket.roomCode,
          stage: "dispatch", code: "dispatch_failed" });
        result = { kind: "retryable_error" as const, stage: "dispatch" as const, code: "dispatch_failed" as const, retryAt: Date.now() + 1_000 };
      }
      try {
        await waitAtLocalCompletionBoundary(env, ticket.roomId, result);
        const completionStartedAt = Date.now();
        const completed = await recovery.complete(ticket, claim.runToken, result);
        const completionDecisionId = result.kind === "committed_or_stale"
          ? result.completedDecisionId ?? ticket.ticketId
          : "decisionId" in result && result.decisionId ? result.decisionId : ticket.ticketId;
        emitBotDiagnostic(diagnostics, { event: "bot_runtime_timing", roomCode: ticket.roomCode,
          decisionId: completionDecisionId, stage: "do_completion", elapsedMs: Date.now() - completionStartedAt,
          atMs: Date.now(), ticketId: ticket.ticketId, generation: ticket.generation,
          heroSelection: diagnostics.heroSelection });
        if (completed.durable) {
          ack();
          await reportQueueEvent("queue_acknowledged", { result: "consumed", claimDisposition: "granted", queueDisposition: "ack" });
        } else {
          retry(2);
          await reportQueueEvent("queue_retry_requested", { result: "retry", claimDisposition: "granted", queueDisposition: "retry" });
        }
      } catch (error) {
        if (error instanceof BotProgressHttpError && error.operation === "complete") {
          const code = error.status === 503 ? "d1_unavailable" as const
            : error.status === 409 ? "room_identity_mismatch" as const : "invalid_completion" as const;
          emitBotDiagnostic(diagnostics, { event: "bot_progress_failure", roomCode: ticket.roomCode,
            stage: "complete", code, httpStatus: error.status });
        }
        // The DO running watchdog remains the independent obligation. Queue
        // redelivery is only a transport retry, never a second owner.
        retry(2);
        await reportQueueEvent("queue_retry_requested", { result: "retry", claimDisposition: "granted", queueDisposition: "retry" });
      }
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/__test/canonical" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<LocalCanonicalRequest>().catch(() => ({} as LocalCanonicalRequest));
      const action = body.action;
      if (action === "arm-join-commit-response-loss" || action === "join-commit-response-loss-status") {
        if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
          || typeof body.roomUuid !== "string" || typeof body.code !== "string") {
          return Response.json({ armed: false, state: "invalid_test_request" }, { status: 400 });
        }
        const code = body.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
        const room = await env.DB.prepare("SELECT id FROM rooms WHERE id = ? AND code = ? AND write_protocol = 1 AND status = 'lobby' AND test_room = 0")
          .bind(body.roomUuid, code).first<{ id: string }>();
        if (!room) return Response.json({ armed: false, state: "room_not_eligible" }, { status: 409 });
        if (action === "arm-join-commit-response-loss") {
          const existing = localJoinCommitResponseLosses.get(code);
          if (existing && existing.state !== "response_lost_after_commit") {
            return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          }
          const injection: { roomId: string; state: "armed" | "response_lost_after_commit" } = {
            roomId: room.id, state: "armed",
          };
          if (!armLocalCanonicalJoinCommitResponseLoss(room.id, () => {
            injection.state = "response_lost_after_commit";
          })) return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          localJoinCommitResponseLosses.set(code, injection);
          return Response.json({ armed: true });
        }
        const injection = localJoinCommitResponseLosses.get(code);
        if (!injection || injection.roomId !== room.id) {
          return Response.json({ state: "missing" }, { status: 404 });
        }
        localJoinCommitResponseLosses.delete(code);
        clearLocalCanonicalJoinCommitResponseLoss(room.id);
        return Response.json({ state: injection.state });
      }
      if (action === "arm-initial-deal-commit-response-loss" || action === "initial-deal-commit-response-loss-status") {
        if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
          || typeof body.roomUuid !== "string" || typeof body.code !== "string") {
          return Response.json({ armed: false, state: "invalid_test_request" }, { status: 400 });
        }
        const code = body.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
        const room = await env.DB.prepare("SELECT id, status, phase FROM rooms WHERE id = ? AND code = ? AND write_protocol = 1")
          .bind(body.roomUuid, code).first<{ id: string; status: string; phase: string | null }>();
        if (!room) return Response.json({ armed: false, state: "room_not_eligible" }, { status: 409 });
        if (action === "arm-initial-deal-commit-response-loss") {
          if (room.status !== "heroes" || room.phase !== null) {
            return Response.json({ armed: false, state: "room_not_eligible" }, { status: 409 });
          }
          const existing = localInitialDealCommitResponseLosses.get(code);
          if (existing && existing.state !== "response_lost_after_commit") {
            return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          }
          const injection: { roomId: string; state: "armed" | "response_lost_after_commit" } = {
            roomId: room.id, state: "armed",
          };
          if (!armLocalCanonicalInitialDealCommitResponseLoss(room.id, () => {
            injection.state = "response_lost_after_commit";
          })) return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          localInitialDealCommitResponseLosses.set(code, injection);
          return Response.json({ armed: true });
        }
        const injection = localInitialDealCommitResponseLosses.get(code);
        if (!injection || injection.roomId !== room.id) {
          return Response.json({ state: "missing" }, { status: 404 });
        }
        localInitialDealCommitResponseLosses.delete(code);
        clearLocalCanonicalJoinCommitResponseLoss(room.id);
        return Response.json({ state: injection.state });
      }
      if (action === "arm-w06-commit-response-loss" || action === "w06-commit-response-loss-status") {
        if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
          || typeof body.roomUuid !== "string" || typeof body.code !== "string")
          return Response.json({ state: "invalid" }, { status: 400 });
        const room = await env.DB.prepare(`SELECT id, pending_json FROM rooms WHERE id = ? AND code = ?
          AND write_protocol = 1 AND test_room = 1 AND status = 'playing'`)
          .bind(body.roomUuid, body.code).first<{ id: string; pending_json: string | null }>();
        const pending = room?.pending_json ? JSON.parse(room.pending_json) as { event?: string } : null;
        if (!room) return Response.json({ state: "unavailable" }, { status: 409 });
        if (action === "arm-w06-commit-response-loss") {
          if (pending?.event !== "hand_lost") return Response.json({ state: "unavailable" }, { status: 409 });
          const injection: { roomId: string; state: "armed" | "response_lost_after_commit" } = { roomId: room.id, state: "armed" };
          if (!armLocalCanonicalW06CommitResponseLoss(room.id, () => { injection.state = "response_lost_after_commit"; }))
            return Response.json({ state: "unavailable" }, { status: 409 });
          localW06CommitResponseLosses.set(room.id, injection);
          return Response.json({ state: "armed" });
        }
        return Response.json({ state: localW06CommitResponseLosses.get(room.id)?.state ?? "missing" });
      }
      if (action === "arm-w05-play-commit-response-loss" || action === "w05-play-commit-response-loss-status"
        || action === "release-w05-play-commit-response-loss") {
        if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
          || typeof body.roomUuid !== "string" || typeof body.code !== "string"
          || typeof body.token !== "string" || !body.token
          || (body.holdAfterCommit !== undefined && body.holdAfterCommit !== true)
          || (body.consume !== undefined && body.consume !== true)) {
          return Response.json({ armed: false, state: "invalid_test_request" }, { status: 400 });
        }
        const code = body.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5);
        const room = await env.DB.prepare(`SELECT r.id, r.phase, r.pending_json FROM rooms r
          JOIN players p ON p.id = r.host_player_id AND p.room_id = r.id
          WHERE r.id = ? AND r.code = ? AND r.write_protocol = 1 AND r.test_room = 1
          AND r.status = 'playing' AND p.token_hash = ?`)
          .bind(body.roomUuid, code, await localCanonicalTokenHash(body.token))
          .first<{ id: string; phase: string | null; pending_json: string | null }>();
        if (!room) return Response.json({ armed: false, state: "room_not_eligible" }, { status: 409 });
        if (action === "arm-w05-play-commit-response-loss") {
          if (!room.phase?.startsWith("play") || room.pending_json !== null) {
            return Response.json({ armed: false, state: "room_not_eligible" }, { status: 409 });
          }
          const existing = localW05PlayCommitResponseLosses.get(code);
          if (existing && existing.state !== "response_lost_after_commit") {
            return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          }
          const injection: LocalW05ResponseLoss = { roomId: room.id, state: "armed", released: false };
          if (!armLocalCanonicalW05PlayCommitResponseLoss(room.id, async () => {
            if (body.holdAfterCommit === true) {
              injection.state = "committed_waiting";
              const deadline = Date.now() + 15_000;
              while (!injection.released && Date.now() < deadline) {
                await new Promise<void>((resolve) => setTimeout(resolve, 20));
              }
              if (!injection.released) {
                injection.state = "barrier_timeout";
                return;
              }
            }
            injection.state = "response_lost_after_commit";
          })) return Response.json({ armed: false, state: "already_armed" }, { status: 409 });
          localW05PlayCommitResponseLosses.set(code, injection);
          return Response.json({ armed: true });
        }
        const injection = localW05PlayCommitResponseLosses.get(code);
        if (!injection || injection.roomId !== room.id) return Response.json({ state: "missing" }, { status: 404 });
        if (action === "release-w05-play-commit-response-loss") {
          injection.released = true;
          return Response.json({ state: "release_requested" });
        }
        if (body.consume === true && injection.state !== "committed_waiting") {
          localW05PlayCommitResponseLosses.delete(code);
          clearLocalCanonicalJoinCommitResponseLoss(room.id);
        }
        return Response.json({ state: injection.state });
      }
      if (action === "create-protected-lobby") {
        if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
          || typeof body.hostName !== "string" || body.hostName.length < 2 || body.hostName.length > 64) {
          return Response.json({ error: "A local canonical lobby test request is required." }, { status: 400 });
        }
        const { runLocalCanonicalCreateRouteTest } = await import("../app/api/rooms/route");
        const createdAt = body.now === undefined ? undefined : Number.isSafeInteger(body.now) ? Number(body.now) : NaN;
        if (createdAt !== undefined && (!Number.isSafeInteger(createdAt) || createdAt < 0)) {
          return Response.json({ error: "A valid local test timestamp is required." }, { status: 400 });
        }
        return await runLocalCanonicalCreateRouteTest(body.hostName, createdAt);
      }
      if (action === "schema") {
        return Response.json({ kind: await new CanonicalPermitStore(env.DB).checkSchema() ? "valid" : "blocked" });
      }
      if (action === "bootstrap") {
        const roomUuid = crypto.randomUUID();
        const hostId = crypto.randomUUID();
        const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("");
        const code = localCanonicalCode();
        const result = await bootstrapCanonicalTestLobby(new CanonicalPermitStore(env.DB), {
          roomUuid, roomCode: code, hostId, hostName: typeof body.hostName === "string" ? body.hostName.slice(0, 64) : "Canonical Test Host",
          tokenHash: await localCanonicalTokenHash(token), maxPlayers: Number.isInteger(body.maxPlayers) ? Number(body.maxPlayers) : 4,
          now: Date.now(),
        });
        return Response.json(result.kind === "ok" ? { kind: "created", roomUuid, code, hostId, token }
          : { ...canonicalTestResult(result), roomUuid, roomCode: code },
          { status: result.kind === "ok" ? 201 : 409 });
      }
      if (typeof body.roomUuid !== "string" || typeof body.code !== "string") {
        return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
      }
      if (action === "latch") {
        const result = await initializeCanonicalLocalTestLatch(new CanonicalPermitStore(env.DB), body.roomUuid, body.code);
        return Response.json(canonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      if (action === "snapshot") {
        const read = await readCanonicalSnapshot(env.DB, body.roomUuid, body.code);
        if (read.kind !== "snapshot") return Response.json({ kind: read.kind === "blocked" ? "blocked" : "missing" }, { status: 409 });
        const control = read.snapshot.protocol.kind === "protected" ? read.snapshot.protocol.control : null;
        return Response.json({ kind: read.snapshot.protocol.kind, status: read.snapshot.room.status,
          phase: read.snapshot.room.phase, players: read.snapshot.players.length,
          pendingIsNull: read.snapshot.room.pending_json === null,
          turnSeatIsNull: read.snapshot.room.turn_seat === null,
          schedulerInitialized: control?.scheduler_initialized ?? null,
          lifecycle: control?.lifecycle ?? null,
          schedulingRevision: control?.scheduling_revision ?? null,
          projectionRevision: control?.projection_revision ?? null,
          reservedHigh: control?.reserved_high ?? null, sealedThrough: control?.sealed_through ?? null,
          ackedThrough: control?.acked_through ?? null, scratchCount: read.snapshot.scratchCount });
      }
      if (action === "lookup") {
        if (!Number.isSafeInteger(body.sequence)) return Response.json({ kind: "blocked" }, { status: 400 });
        const result = await new CanonicalPermitStore(env.DB).lookup(body.roomUuid, Number(body.sequence));
        return Response.json(lookupCanonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      if (action === "seal") {
        const result = await sealCanonicalLocalTestPrefix(env.DB, body.roomUuid, body.code, body.revokeRegistered === true);
        return Response.json(canonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      if (action === "ack") {
        if (!Number.isSafeInteger(body.through)) return Response.json({ kind: "blocked" }, { status: 400 });
        const result = await acknowledgeCanonicalLocalTestPrefix(env.DB, body.roomUuid, Number(body.through));
        return Response.json(canonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      if (action === "execute-registered" && typeof body.token === "string"
        && Number.isSafeInteger(body.sequence) && typeof body.mutationId === "string"
        && typeof body.intentDigest === "string") {
        const input = canonicalTestInput(body, await localCanonicalTokenHash(body.token));
        if (!input) return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
        const read = await readCanonicalSnapshot(env.DB, body.roomUuid, body.code);
        if (read.kind !== "snapshot") return Response.json({ kind: "blocked", code: "snapshot_invalid" }, { status: 409 });
        const permit: CanonicalPermit = { roomUuid: body.roomUuid, sequence: Number(body.sequence),
          mutationId: body.mutationId, intentDigest: body.intentDigest, operationKind: canonicalPermitOperationKind(input) };
        const result = await executeRegisteredCanonicalOperation(new CanonicalPermitStore(env.DB), permit, read.snapshot, input);
        return Response.json(canonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      if ((action === "register" || action === "execute") && typeof body.token === "string") {
        const input = canonicalTestInput(body, await localCanonicalTokenHash(body.token));
        if (!input) return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
        if (action === "register") {
          const result = await registerCanonicalOperation(env.DB, body.roomUuid, body.code, input);
          return Response.json(result.kind === "registered"
            ? { kind: "registered", sequence: result.permit.sequence }
            : result.kind === "outcome" ? { kind: result.outcome.kind }
              : { kind: "blocked", code: result.code }, { status: result.kind === "blocked" ? 409 : 200 });
        }
        const result = await executeCanonicalOperation(env.DB, body.roomUuid, body.code, input);
        return Response.json(canonicalTestResult(result), { status: result.kind === "blocked" ? 409 : 200 });
      }
      return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
    }

    if (url.pathname === "/__test/canonical-permit" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ action?: unknown; roomId?: unknown; roomCode?: unknown; operation?: unknown }>().catch(() => ({}));
      if ((body.action !== "init" && body.action !== "allocate" && body.action !== "reconcile"
        && body.action !== "cover-and-ack" && body.action !== "deliver-alarm"
        && body.action !== "expire-and-deliver-alarm" && body.action !== "drop-owner-state"
        && body.action !== "corrupt-owner-state" && body.action !== "arm-phase-resume-stop"
        && body.action !== "phase-resume-stop-status" && body.action !== "arm-w06-response-loss"
        && body.action !== "w06-response-loss-status" && body.action !== "arm-w06-reconcile-stop"
        && body.action !== "w06-reconcile-stop-status") || typeof body.roomId !== "string"
        || typeof body.roomCode !== "string" || !env.BOT_PROGRESS_DO) {
        return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
      }
      try {
        const transport = createCanonicalPermitTransport(env.BOT_PROGRESS_DO);
        if (body.action === "drop-owner-state" || body.action === "corrupt-owner-state"
          || body.action === "arm-phase-resume-stop" || body.action === "phase-resume-stop-status"
          || body.action === "arm-w06-response-loss" || body.action === "w06-response-loss-status"
          || body.action === "arm-w06-reconcile-stop" || body.action === "w06-reconcile-stop-status") {
          const response = await env.BOT_PROGRESS_DO.get(env.BOT_PROGRESS_DO.idFromName(body.roomId))
            .fetch(new Request("https://bot-progress.invalid/__test/canonical-permit-state", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ roomId: body.roomId, roomCode: body.roomCode,
                operation: body.action === "drop-owner-state" ? "drop" : body.action === "corrupt-owner-state"
                  ? "corrupt" : body.action }),
            }));
          const result: unknown = await response.json();
          return Response.json(result, { status: response.status });
        }
        if (body.action === "init") {
          const result = await transport.initialize({ roomId: body.roomId, roomCode: body.roomCode });
          return Response.json(result);
        }
        if (body.action === "reconcile") {
          const result = await transport.reconcile({ roomId: body.roomId, roomCode: body.roomCode });
          return Response.json(result);
        }
        if (body.action === "cover-and-ack") {
          const result = await transport.coverAndAck({ roomId: body.roomId, roomCode: body.roomCode });
          return Response.json(result);
        }
        if (body.action === "deliver-alarm" || body.action === "expire-and-deliver-alarm") {
          const response = await env.BOT_PROGRESS_DO.get(env.BOT_PROGRESS_DO.idFromName(body.roomId))
            .fetch(new Request("https://bot-progress.invalid/__test/canonical-permit-alarm", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ roomId: body.roomId, roomCode: body.roomCode,
                operation: body.action === "deliver-alarm" ? "deliver" : "expire-and-deliver" }),
            }));
          const result: unknown = await response.json();
          return Response.json(result, { status: response.status });
        }
        const operation = body.operation;
        if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
          return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
        }
        const operationBody = operation as LocalCanonicalRequest;
        if (typeof operationBody.token !== "string") return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
        const input = canonicalTestInput(operationBody, await localCanonicalTokenHash(operationBody.token));
        if (!input) return Response.json({ kind: "blocked", code: "invalid_test_request" }, { status: 400 });
        const result = await transport.allocate({ roomId: body.roomId, roomCode: body.roomCode }, input);
        return Response.json(result);
      } catch (error) {
        const status = error instanceof BotProgressHttpError ? error.status : 503;
        return Response.json({ kind: "blocked", code: "canonical_permit_unavailable" }, { status });
      }
    }

    if (url.pathname === "/__test/cleanup-capabilities" && env.WTK_TEST_CAPABILITIES === "1") {
      testCapabilityCleanup?.();
      testCapabilityCleanup = null;
      testCapabilitySetup = null;
      localBotQueuePaused = false;
      localBotQueueTickets.clear();
      localBotQueueHeldRooms.clear();
      localBotQueueDeliveryBypassRooms.clear();
      localBotQueueDeliveryBudgets.clear();
      localHarvestChoiceDispatchFailureSeats.clear();
      localHarvestCommittedAckDropSeats.clear();
      localSuccessorReadFailures.clear();
      localProtectedInsertFailures.clear();
      localJoinCommitResponseLosses.clear();
      localW05PlayCommitResponseLosses.clear();
      localW06CommitResponseLosses.clear();
      clearLocalCanonicalJoinCommitResponseLoss();
      clearCanonicalLocalTestCapabilities(env.DB);
      for (const roomId of localCompletionPauses.keys()) clearLocalCompletionPause(roomId);
      clearLocalTurnBoundaryMutationPauses();
      return new Response("ok");
    }
    if (url.pathname === "/__test/bot-runtime-control" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{
        op?: unknown; roomId?: unknown; roomCode?: unknown; ticket?: unknown; mutationId?: unknown;
        actorSeat?: unknown; count?: unknown;
        dropComplete?: unknown; raceMutation?: unknown; steps?: unknown;
        operation?: unknown; runToken?: unknown; closeRoomBeforeWorkInsert?: unknown;
        effect?: unknown;
        takeoverBeforeWorkInsert?: unknown; controllerToken?: unknown;
        interruptBeforeWorkClaim?: unknown; takeoverBeforeWorkClaim?: unknown; closeRoomBeforeWorkClaim?: unknown;
        expireWorkLeaseAfterCanonicalCommit?: unknown; changeLeaseDuringTransitionCleanup?: unknown;
        lateTakeoverBeforeInitialDeal?: unknown; closeRoomBeforeInitialDeal?: unknown;
        raceInitialDealAttempts?: unknown;
        makeBotEligibleDuringTransitionCleanup?: unknown;
        deleteBotSubmissionDuringTransitionCleanup?: unknown;
        submissionPlayerId?: unknown;
        expectedResultKind?: unknown;
        expectedAction?: unknown;
        initialConsumedDecisionId?: unknown;
      }>().catch(() => ({}));
      const op = body.op;
      if (op === "pause-queue") {
        localBotQueuePaused = true;
        localBotQueueTickets.clear();
        return Response.json({ paused: true });
      }
      if (op === "resume-queue") {
        localBotQueuePaused = false;
        return Response.json({ paused: false });
      }
      if (typeof body.roomId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.roomId)
        || typeof body.roomCode !== "string" || !/^[A-Z0-9]{1,5}$/.test(body.roomCode)) {
        return Response.json({ error: "A local Test Mode room identity is required." }, { status: 400 });
      }
      const identity = { roomId: body.roomId, roomCode: body.roomCode };
      const testRoom = await env.DB.prepare(`SELECT 1 FROM rooms WHERE id = ? AND code = ? AND test_room = 1
        AND EXISTS (SELECT 1 FROM players WHERE room_id = rooms.id AND controller_type = 'test' AND is_test_player = 1)`)
        .bind(identity.roomId, identity.roomCode).first();
      // Mixed-game Worker regressions use normal-mode rooms so humans own
      // authenticated seats. Permit the local runtime controls only for a
      // canonical 4–6 seat fixture with one to three genuine Bots, at least
      // one human, and no Test Player/controller; Production has no test route.
      const mixedGameQueueFaultRoom = op === "fail-next-queue-send" || op === "fail-next-harvest-dispatch"
        || op === "drop-next-harvest-commit-ack" || op === "pause-before-complete"
        || op === "wake-mixed-runtime" || op === "run-ticket"
        || op === "fail-next-successor-read-after-commit"
        || op === "fail-protected-work-insert"
        || op === "read-transition-snapshot"
        || op === "completion-pause-status" || op === "resume-before-complete"
        || op === "limit-queue-messages" || op === "pause-after-turn-boundary-commit"
        || op === "turn-boundary-mutation-pause-status" || op === "resume-turn-boundary-mutation-pause"
        || op === "fail-next-mutation-finish-ack-after-commit" || op === "lifecycle-status"
        || op === "captured-ticket" || op === "deliver-captured-ticket" || op === "replay-captured-ticket"
        || op === "read-issue-diagnostics" || op === "finish-issued-mutation" || op === "expire-watchdog"
        ? await env.DB.prepare(`SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status = 'playing'
          AND r.test_room = 0
          AND (SELECT COUNT(*) FROM players p WHERE p.room_id = r.id AND p.seat >= 0
            AND p.seat < MIN(r.max_players, 6)) BETWEEN 4 AND MIN(r.max_players, 6)
          AND (SELECT COUNT(*) FROM players p WHERE p.room_id = r.id AND p.controller_type = 'human'
            AND p.is_test_player = 0 AND p.seat >= 0 AND p.seat < MIN(r.max_players, 6)) >= 1
          AND (SELECT COUNT(*) FROM players p WHERE p.room_id = r.id AND p.controller_type = 'bot'
            AND p.is_test_player = 0 AND p.seat >= 0 AND p.seat < MIN(r.max_players, 6)) BETWEEN 1 AND 3
          AND NOT EXISTS (SELECT 1 FROM players p WHERE p.room_id = r.id
            AND (p.controller_type = 'test' OR p.is_test_player = 1))`)
          .bind(identity.roomId, identity.roomCode).first()
        : null;
      if (!testRoom && !mixedGameQueueFaultRoom) {
        return Response.json({ error: "Only a local runtime test fixture is available." }, { status: 404 });
      }
      if (op === "limit-queue-messages") {
        if (typeof body.steps !== "number" || !Number.isSafeInteger(body.steps) || body.steps < 1 || body.steps > 64) {
          return Response.json({ error: "A local Queue delivery budget between 1 and 64 is required." }, { status: 400 });
        }
        localBotQueueDeliveryBudgets.set(identity.roomId, body.steps);
        return Response.json({ remainingDeliveries: body.steps });
      }
      if (op === "wake-mixed-runtime") {
        const namespace = env.BOT_PROGRESS_DO;
        if (!namespace) return Response.json({ error: "The local Durable Object binding is unavailable." }, { status: 503 });
        const recovery = createBotProgressRecovery(namespace);
        const mutationId = crypto.randomUUID();
        await recovery.prepareMutation(identity, mutationId, Date.now() + 10_000);
        await recovery.finishMutation(identity, mutationId);
        const status = await recovery.status(identity);
        return Response.json({ durable: status.durable, state: status.state, generation: status.generation });
      }
      if (op === "read-transition-snapshot") {
        const { botControllerSnapshot } = await import("../app/api/rooms/route");
        const snapshot = await botControllerSnapshot(identity.roomCode, false, undefined, identity.roomId);
        if (!snapshot) return Response.json({ error: "The local canonical snapshot is unavailable." }, { status: 404 });
        return Response.json({ actionRevision: snapshot.actionRevision, roomStamp: snapshot.roomStamp,
          obligationKind: snapshot.obligation.kind, eligibleBotIds: snapshot.eligibleBotIds,
          responseWindowOpen: Boolean(snapshot.transitionDependencies.responseWindow) });
      }
      if (op === "hold-room") {
        localBotQueueHeldRooms.add(identity.roomId);
        localBotQueueTickets.delete(identity.roomId);
        clearLocalCompletionPause(identity.roomId);
        releaseLocalTurnBoundaryMutationPause(identity.roomId);
        localHarvestChoiceDispatchFailureSeats.delete(identity.roomId);
        localHarvestCommittedAckDropSeats.delete(identity.roomId);
        localSuccessorReadFailures.delete(identity.roomId);
        localProtectedInsertFailures.delete(identity.roomId);
        return Response.json({ held: true });
      }
      if (op === "pause-after-turn-boundary-commit") {
        const armed = armLocalTurnBoundaryMutationPause(identity.roomId);
        return Response.json({ armed }, { status: armed ? 200 : 409 });
      }
      if (op === "turn-boundary-mutation-pause-status") {
        return Response.json(localTurnBoundaryMutationPauseStatus(identity.roomId));
      }
      if (op === "resume-turn-boundary-mutation-pause") {
        return Response.json({ resumed: releaseLocalTurnBoundaryMutationPause(identity.roomId) });
      }
      if (op === "pause-before-complete") {
        const expectedResultKind = body.expectedResultKind;
        const expectedNextKind = body.expectedNextKind;
        const expectedAction = body.expectedAction;
        if (!["committed_or_stale", "idle", "failed", "deferred", "retryable_error"].includes(String(expectedResultKind))) {
          return Response.json({ error: "A local completion result kind is required." }, { status: 400 });
        }
        if (expectedNextKind !== undefined && !["bot", "timer", "reconcile", "human", "terminal", "missing", "failed", "retry"].includes(String(expectedNextKind))) {
          return Response.json({ error: "A sanitized local successor kind is required." }, { status: 400 });
        }
        if (expectedAction !== undefined && expectedAction !== "negation_pass") {
          return Response.json({ error: "A supported local canonical action filter is required." }, { status: 400 });
        }
        if (localCompletionPauses.has(identity.roomId)) return Response.json({ error: "A local completion pause is already armed." }, { status: 409 });
        const pause: LocalCompletionPause = { expectedResultKind: String(expectedResultKind),
          ...(typeof expectedNextKind === "string" ? { expectedNextKind } : {}),
          ...(expectedAction === "negation_pass" ? { expectedAction } : {}), entered: false, released: false,
          timer: setTimeout(() => clearLocalCompletionPause(identity.roomId), 10_000) };
        localCompletionPauses.set(identity.roomId, pause);
        return Response.json({ armed: true, entered: false, expectedResultKind,
          ...(typeof expectedNextKind === "string" ? { expectedNextKind } : {}),
          ...(expectedAction === "negation_pass" ? { expectedAction } : {}) });
      }
      if (op === "completion-pause-status") {
        const pause = localCompletionPauses.get(identity.roomId);
        return Response.json(pause ? { armed: true, entered: pause.entered, expectedResultKind: pause.expectedResultKind,
          ...(pause.expectedNextKind ? { expectedNextKind: pause.expectedNextKind } : {}),
          ...(pause.expectedAction ? { expectedAction: pause.expectedAction } : {}), ...(pause.summary ? { summary: pause.summary } : {}) }
          : { armed: false, entered: false });
      }
      if (op === "resume-before-complete") {
        const pause = localCompletionPauses.get(identity.roomId);
        const entered = pause?.entered ?? false;
        const resumed = clearLocalCompletionPause(identity.roomId);
        return Response.json({ resumed, entered });
      }
      if (op === "captured-ticket") {
        const ticket = localBotQueueTickets.get(identity.roomId);
        return ticket ? Response.json({ ticket }) : Response.json({ error: "No local Queue ticket has been captured." }, { status: 404 });
      }
      if (op === "deliver-captured-ticket" || op === "replay-captured-ticket") {
        const suppliedTicket = op === "replay-captured-ticket" ? body.ticket : undefined;
        const ticket = suppliedTicket !== undefined
          ? isBotProgressTicket(suppliedTicket) && suppliedTicket.roomId === identity.roomId
            && suppliedTicket.roomCode === identity.roomCode ? suppliedTicket : null
          : localBotQueueTickets.get(identity.roomId) ?? null;
        if (!ticket) return Response.json({ error: "No local Queue ticket has been captured." }, { status: 404 });
        if (op === "deliver-captured-ticket") localBotQueueTickets.delete(identity.roomId);
        let acknowledged = false;
        let retryDelay: number | null = null;
        localBotQueueDeliveryBypassRooms.add(identity.roomId);
        try {
          // Exercise the production Queue consumer with the exact locally
          // held Queue ticket; the adapter does not call scheduler/alarm code.
          await worker.queue({ queue: "local-held-continuation", messages: [{ body: ticket, attempts: 1,
            ack: () => { acknowledged = true; }, retry: ({ delaySeconds } = {}) => { retryDelay = delaySeconds ?? 2; } }] }, env);
        } finally {
          localBotQueueDeliveryBypassRooms.delete(identity.roomId);
        }
        return Response.json({ delivered: true, acknowledged, retryDelay });
      }
      if (op === "read-issue-diagnostics") {
        const stub = env.BOT_PROGRESS_DO?.get(env.BOT_PROGRESS_DO.idFromName(identity.roomId));
        if (!stub) return Response.json({ error: "The local Durable Object binding is unavailable." }, { status: 503 });
        const response = await stub.fetch("https://bot-progress.invalid/diagnostics/read", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
        });
        return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json" } });
      }
      if (op === "finish-issued-mutation") {
        if (!env.BOT_PROGRESS_DO) return Response.json({ error: "The local Durable Object binding is unavailable." }, { status: 503 });
        const recovery = createBotProgressRecovery(env.BOT_PROGRESS_DO);
        const before = await recovery.status(identity);
        if (before.state !== "issued" || !before.ticketId) {
          return Response.json({ error: "A current issued ticket is required." }, { status: 409 });
        }
        const mutationId = crypto.randomUUID();
        await recovery.prepareMutation(identity, mutationId, Date.now() + 5_000);
        await recovery.finishMutation(identity, mutationId);
        const after = await recovery.status(identity);
        return Response.json({ before, after });
      }
      if (op === "forged-hero-principal") {
        const { runCanonicalBotHeroSelection } = await import("../app/api/rooms/route");
        const result = await runCanonicalBotHeroSelection(body.principal ?? {
          roomId: identity.roomId, botId: body.botId ?? "00000000-0000-4000-8000-000000000000",
          decisionId: crypto.randomUUID(), actionRevision: "forged-revision", runtimeFence: {
            runToken: crypto.randomUUID(), roomLeaseToken: crypto.randomUUID(), workLeaseToken: crypto.randomUUID(),
          },
        });
        return Response.json({ result });
      }
      if (op === "interrupt-final-hero-before-begin-match") {
        const { armLocalHeroFinalizationInterrupt } = await import("../app/api/rooms/route");
        const armed = armLocalHeroFinalizationInterrupt(identity.roomId);
        return Response.json({ armed }, { status: armed ? 200 : 403 });
      }
      if (op === "fail-next-harvest-dispatch") {
        if (!mixedGameQueueFaultRoom || body.effect !== "bumper_harvest"
          || typeof body.actorSeat !== "number" || !Number.isSafeInteger(body.actorSeat)
          || body.actorSeat < 1 || body.actorSeat > 3) {
          return Response.json({ error: "A local mixed-game Harvest Bot seat is required." }, { status: 400 });
        }
        localHarvestChoiceDispatchFailureSeats.set(identity.roomId, body.actorSeat);
        return Response.json({ armed: true, actorSeat: body.actorSeat });
      }
      if (op === "drop-next-harvest-commit-ack") {
        if (!mixedGameQueueFaultRoom || body.effect !== "bumper_harvest"
          || typeof body.actorSeat !== "number" || !Number.isSafeInteger(body.actorSeat)
          || body.actorSeat < 1 || body.actorSeat > 3) {
          return Response.json({ error: "A local mixed-game Harvest Bot seat is required." }, { status: 400 });
        }
        localHarvestCommittedAckDropSeats.set(identity.roomId, body.actorSeat);
        return Response.json({ armed: true, actorSeat: body.actorSeat });
      }
      if (op === "fail-next-successor-read-after-commit") {
        localSuccessorReadFailures.add(identity.roomId);
        return Response.json({ armed: true });
      }
      if (op === "fail-protected-work-insert") {
        if (!mixedGameQueueFaultRoom || typeof body.count !== "number" || !Number.isSafeInteger(body.count)
          || body.count < 1 || body.count > 3) {
          return Response.json({ error: "A local mixed-game protected insert failure count from 1 to 3 is required." }, { status: 400 });
        }
        localProtectedInsertFailures.set(identity.roomId, body.count);
        return Response.json({ armed: true, failures: body.count });
      }
      const namespace = env.BOT_PROGRESS_DO;
      if (!namespace) return Response.json({ error: "The local Durable Object binding is unavailable." }, { status: 503 });
      const stub = namespace.get(namespace.idFromName(identity.roomId));
      const recovery = createBotProgressRecovery(namespace);
      if (op === "fail-next-queue-send") {
        const response = await stub.fetch("https://bot-progress.invalid/__test/fail-next-queue-send", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...identity, count: 1,
            ...(body.effect !== undefined ? { effect: body.effect } : {}),
            ...(body.actorSeat !== undefined ? { actorSeat: body.actorSeat } : {}) }),
        });
        return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json" } });
      }
      if (op === "expire-watchdog") {
        const response = await stub.fetch("https://bot-progress.invalid/__test/expire-watchdog", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
        });
        return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json" } });
      }
      if (op === "fail-next-mutation-finish-ack-after-commit") {
        const response = await stub.fetch("https://bot-progress.invalid/__test/fail-next-mutation-finish-ack-after-commit", {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
        });
        return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json" } });
      }
      if (op === "lifecycle-control" || op === "lifecycle-status") {
        const stub = env.BOT_PROGRESS_DO?.get(env.BOT_PROGRESS_DO.idFromName(identity.roomId));
        if (!stub) return Response.json({ error: "The local Durable Object binding is unavailable." }, { status: 503 });
        const operation = op === "lifecycle-status" ? "status" : body.operation;
        const response = await stub.fetch("https://bot-progress.invalid/__test/lifecycle-control", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...identity, operation }),
        });
        return new Response(await response.text(), { status: response.status, headers: { "content-type": "application/json" } });
      }
      if (op === "claim") {
        if (!isBotProgressTicket(body.ticket) || body.ticket.roomId !== identity.roomId || body.ticket.roomCode !== identity.roomCode) {
          return Response.json({ error: "The local ticket does not match its room." }, { status: 400 });
        }
        return Response.json(await recovery.claim(body.ticket));
      }
      if (op === "prepare-test-mutation") {
        if (typeof body.mutationId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.mutationId)) {
          return Response.json({ error: "A local mutation ID is required." }, { status: 400 });
        }
        await recovery.prepareMutation(identity, body.mutationId, Date.now() + 10_000);
        return Response.json({ prepared: true });
      }
      if (op === "complete-held") {
        if (!isBotProgressTicket(body.ticket) || body.ticket.roomId !== identity.roomId || body.ticket.roomCode !== identity.roomCode
          || typeof body.runToken !== "string" || !/^[0-9a-f-]{36}$/i.test(body.runToken)) {
          return Response.json({ error: "The local running grant is invalid." }, { status: 400 });
        }
        const completion = await recovery.complete(body.ticket, body.runToken,
          { kind: "deferred", reason: "active_intent", until: Date.now() + 1_000 });
        return Response.json({ completion });
      }
      if (op === "finish-mutation") {
        if (typeof body.mutationId !== "string") return Response.json({ error: "A mutation ID is required." }, { status: 400 });
        await recovery.finishMutation(identity, body.mutationId);
        return Response.json({ finished: true });
      }
      if (op === "run-ticket") {
        if (!isBotProgressTicket(body.ticket) || body.ticket.roomId !== identity.roomId || body.ticket.roomCode !== identity.roomCode) {
          return Response.json({ error: "The local ticket does not match its room." }, { status: 400 });
        }
        if (body.initialConsumedDecisionId !== undefined && (typeof body.initialConsumedDecisionId !== "string"
          || !/^[0-9a-f-]{36}$/i.test(body.initialConsumedDecisionId))) {
          return Response.json({ error: "A local consumed-Work decision ID is invalid." }, { status: 400 });
        }
        const initialConsumedDecisionId = typeof body.initialConsumedDecisionId === "string"
          ? body.initialConsumedDecisionId : null;
        const closeAtBoundary = body.closeRoomBeforeWorkInsert === true || body.closeRoomBeforeWorkClaim === true
          || body.closeRoomBeforeInitialDeal === true;
        const incompatibleBoundaries = [body.closeRoomBeforeWorkInsert, body.takeoverBeforeWorkInsert,
          body.interruptBeforeWorkClaim, body.expireWorkLeaseAfterCanonicalCommit, body.changeLeaseDuringTransitionCleanup,
          body.makeBotEligibleDuringTransitionCleanup, body.deleteBotSubmissionDuringTransitionCleanup,
          body.takeoverBeforeWorkClaim, body.closeRoomBeforeWorkClaim,
          body.lateTakeoverBeforeInitialDeal, body.closeRoomBeforeInitialDeal, body.raceInitialDealAttempts,
          initialConsumedDecisionId !== null]
          .filter((enabled) => enabled === true).length > 1;
        if ((closeAtBoundary && typeof body.controllerToken !== "string") || incompatibleBoundaries) {
          return Response.json({ error: "The local late-writer boundary options are invalid." }, { status: 400 });
        }
        const claim = await recovery.claim(body.ticket);
        if (claim.disposition !== "granted") return Response.json({ claim });
        if (body.lateTakeoverBeforeInitialDeal === true || body.closeRoomBeforeInitialDeal === true || body.raceInitialDealAttempts === true) {
          const { armLocalHeroFinalizationBoundary } = await import("../app/api/rooms/route");
          const mode = body.lateTakeoverBeforeInitialDeal === true ? "takeover"
            : body.closeRoomBeforeInitialDeal === true ? "close" : "race";
          const armed = armLocalHeroFinalizationBoundary(identity.roomId, mode,
            mode === "race" ? undefined : async (principal) => {
              const fence = principal.runtimeFence;
              if (!fence) throw new Error("initial_deal_fixture_requires_runtime_fence");
              const now = Date.now();
              if (mode === "takeover") {
                const [roomLease, workLease] = await env.DB.batch([
                  env.DB.prepare(`UPDATE bot_room_scheduler SET lease_token = ?, lease_until = ?, updated_at = ?
                    WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
                    .bind(crypto.randomUUID(), now - 1, now, identity.roomId, fence.roomLeaseToken, now),
                  env.DB.prepare(`UPDATE bot_work SET lease_until = ?, updated_at = ?
                    WHERE room_id = ? AND decision_id = ? AND bot_id = ? AND action_revision = ?
                      AND status = 'claimed' AND lease_token = ? AND lease_until > ?`)
                    .bind(now - 1, now, identity.roomId, principal.decisionId, principal.botId,
                      principal.actionRevision, fence.workLeaseToken, now),
                ]);
                if ((roomLease?.meta.changes ?? 0) !== 1 || (workLease?.meta.changes ?? 0) !== 1) {
                  throw new Error("initial_deal_fixture_lease_takeover_failed");
                }
                return;
              }
              const stopRequest = () => handler.fetch(new Request(`${url.origin}/api/rooms`, {
                method: "POST", headers: { "content-type": "application/json" },
                body: JSON.stringify({ action: "stop_all_bot_test", code: identity.roomCode,
                  token: body.controllerToken, roomId: identity.roomId }),
              }), env, ctx);
              const firstResponse = await stopRequest();
              const firstResult = await firstResponse.json() as { closure?: string };
              if (firstResponse.status === 202 && firstResult.closure === "pending") {
                const stoppedAt = Date.now();
                const [roomLease, workLease] = await env.DB.batch([
                  env.DB.prepare(`UPDATE bot_room_scheduler SET lease_until = ?, updated_at = ?
                    WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
                    .bind(stoppedAt - 1, stoppedAt, identity.roomId, fence.roomLeaseToken, stoppedAt),
                  env.DB.prepare(`UPDATE bot_work SET lease_until = ?, updated_at = ?
                    WHERE room_id = ? AND decision_id = ? AND bot_id = ? AND action_revision = ?
                      AND status = 'claimed' AND lease_token = ? AND lease_until > ?`)
                    .bind(stoppedAt - 1, stoppedAt, identity.roomId, principal.decisionId, principal.botId,
                      principal.actionRevision, fence.workLeaseToken, stoppedAt),
                ]);
                if ((roomLease?.meta.changes ?? 0) !== 1 || (workLease?.meta.changes ?? 0) !== 1) {
                  throw new Error("initial_deal_fixture_lease_expiry_failed");
                }
                const stub = env.BOT_PROGRESS_DO!.get(env.BOT_PROGRESS_DO!.idFromName(identity.roomId));
                const expiredWatchdog = await stub.fetch("https://bot-progress.invalid/__test/expire-watchdog", {
                  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
                });
                if (!expiredWatchdog.ok) throw new Error("initial_deal_fixture_watchdog_expiry_failed");
              } else if (firstResponse.status !== 200 || !["closed", "already_terminal"].includes(firstResult.closure ?? "")) {
                throw new Error("initial_deal_fixture_stop_latch_failed");
              }
              const finalResponse = firstResponse.status === 200 ? firstResponse : await stopRequest();
              const finalResult = await finalResponse.json() as { closure?: string; runtimeIdle?: boolean;
                pendingWorkCount?: number; claimedWorkCount?: number; leaseActive?: boolean; alarmCleared?: boolean };
              if (finalResponse.status !== 200 || finalResult.closure !== "closed" || finalResult.runtimeIdle !== true
                || finalResult.pendingWorkCount !== 0 || finalResult.claimedWorkCount !== 0
                || finalResult.leaseActive !== false || finalResult.alarmCleared !== true) {
                throw new Error("initial_deal_fixture_close_not_verified");
              }
            });
          if (!armed) return Response.json({ error: "The local initial-deal boundary injection was refused." }, { status: 403 });
        }
        const result = await executeBotProgressOne(env.DB, identity, claim.runToken, recovery, {
          fastTestPacing: env.BOT_TEST_FAST_PACING === "true" || env.WTK_TEST_CAPABILITIES === "1",
          diagnostics: botSchedulerDiagnostics(env, "queue", (line, level) => console[level](line), identity),
          grantedTicket: body.ticket,
          ...(body.interruptBeforeWorkClaim === true || body.takeoverBeforeWorkClaim === true || body.closeRoomBeforeWorkClaim === true ? {
            beforeWorkClaim: async ({ roomLeaseToken, decisionId }) => {
              if (body.interruptBeforeWorkClaim === true) throw new Error("injected_process_interruption_before_work_claim");
              const now = Date.now();
              if (body.takeoverBeforeWorkClaim === true) {
                const newLeaseToken = crypto.randomUUID();
                const takenOver = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_token = ?, lease_until = ?, updated_at = ?
                  WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
                  .bind(newLeaseToken, now - 1, now, identity.roomId, roomLeaseToken, now).run();
                if ((takenOver.meta.changes ?? 0) !== 1) throw new Error("claim_fixture_lease_takeover_failed");
                return;
              }
              const expired = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_until = ?, updated_at = ?
                WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
                .bind(now - 1, now, identity.roomId, roomLeaseToken, now).run();
              if ((expired.meta.changes ?? 0) !== 1) throw new Error("claim_fixture_lease_expiry_failed");
              const stopRequest = () => handler.fetch(new Request(`${url.origin}/api/rooms`, {
                method: "POST", headers: { "content-type": "application/json" },
                body: JSON.stringify({ action: "stop_all_bot_test", code: identity.roomCode,
                  token: body.controllerToken, roomId: identity.roomId }),
              }), env, ctx);
              const firstResponse = await stopRequest();
              const firstResult = await firstResponse.json() as { closure?: string };
              if (firstResponse.status === 202 && firstResult.closure === "pending") {
                const stub = env.BOT_PROGRESS_DO!.get(env.BOT_PROGRESS_DO!.idFromName(identity.roomId));
                const expiredWatchdog = await stub.fetch("https://bot-progress.invalid/__test/expire-watchdog", {
                  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
                });
                if (!expiredWatchdog.ok) throw new Error("claim_fixture_watchdog_expiry_failed");
              } else if (firstResponse.status !== 200 || !["closed", "already_terminal"].includes(firstResult.closure ?? "")) {
                throw new Error("claim_fixture_stop_latch_failed");
              }
              const finalResponse = firstResponse.status === 200 ? firstResponse : await stopRequest();
              const finalResult = await finalResponse.json() as { closure?: string; runtimeIdle?: boolean;
                pendingWorkCount?: number; claimedWorkCount?: number; leaseActive?: boolean; alarmCleared?: boolean };
              if (finalResponse.status !== 200 || finalResult.closure !== "closed" || finalResult.runtimeIdle !== true
                || finalResult.pendingWorkCount !== 0 || finalResult.claimedWorkCount !== 0 || finalResult.leaseActive !== false
                || finalResult.alarmCleared !== true) throw new Error("claim_fixture_close_not_verified");
              void decisionId;
            },
          } : {}),
          ...(body.expireWorkLeaseAfterCanonicalCommit === true ? {
            afterCanonicalCommitBeforeWorkSettlement: async ({ roomLeaseToken, workLeaseToken, decisionId, actorId, actionRevision }) => {
              const now = Date.now();
              const [work, roomLease] = await env.DB.batch([
                env.DB.prepare(`UPDATE bot_work SET lease_until = ?, updated_at = ?
                  WHERE room_id = ? AND decision_id = ? AND bot_id = ? AND action_revision = ? AND status = 'claimed'
                    AND lease_token = ? AND lease_until > ?
                    AND EXISTS (SELECT 1 FROM bot_room_scheduler WHERE room_id = ? AND lease_token = ? AND lease_until > ?)`)
                  .bind(now - 1, now, identity.roomId, decisionId, actorId, actionRevision,
                    workLeaseToken, now, identity.roomId, roomLeaseToken, now),
                env.DB.prepare(`UPDATE bot_room_scheduler SET lease_until = ?, updated_at = ?
                  WHERE room_id = ? AND lease_token = ? AND lease_until > ?
                    AND EXISTS (SELECT 1 FROM bot_work WHERE room_id = ? AND decision_id = ? AND bot_id = ?
                      AND action_revision = ? AND status = 'claimed' AND lease_token = ? AND lease_until <= ?)`)
                  .bind(now - 1, now, identity.roomId, roomLeaseToken, now,
                    identity.roomId, decisionId, actorId, actionRevision, workLeaseToken, now),
              ]);
              if ((work?.meta.changes ?? 0) !== 1 || (roomLease?.meta.changes ?? 0) !== 1) {
                throw new Error("post_commit_work_lease_expiry_fixture_failed");
              }
            },
          } : {}),
          ...(body.changeLeaseDuringTransitionCleanup === true || body.makeBotEligibleDuringTransitionCleanup === true
            || body.deleteBotSubmissionDuringTransitionCleanup === true ? {
            beforeTransitionWorkCleanup: async ({ snapshot, roomLeaseToken }) => {
              if (body.changeLeaseDuringTransitionCleanup === true) {
                const now = Date.now();
              const changed = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_token = ?, lease_until = ?, updated_at = ?
                WHERE room_id = ? AND lease_until > ?`)
                .bind("fixture-late-room-owner", now + 750, now, identity.roomId, now).run();
              if ((changed.meta.changes ?? 0) !== 1) throw new Error("transition_cleanup_lease_change_fixture_failed");
                return;
              }
              if (body.deleteBotSubmissionDuringTransitionCleanup === true) {
                const window = snapshot.transitionDependencies.responseWindow;
                const waitingWithoutBot = snapshot.obligation.kind === "human_action" || snapshot.obligation.kind === "timer";
                if (!waitingWithoutBot || snapshot.eligibleBotIds.length !== 0 || !window) {
                  throw new Error("transition_dependency_fixture_requires_human_or_timer_response_wait");
                }
                if (typeof body.submissionPlayerId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.submissionPlayerId)) {
                  throw new Error("transition_dependency_fixture_requires_bot_id");
                }
                const submittedBot = window.rows.find((row) => row.playerId === body.submissionPlayerId
                  && snapshot.transitionDependencies.players.some((player) => player.id === row.playerId
                    && player.controllerType === "bot" && player.isTestPlayer === 0));
                if (!submittedBot) throw new Error("transition_dependency_fixture_requires_bot_submission");
                const removed = await env.DB.prepare(`DELETE FROM ${window.table}
                  WHERE room_id = ? AND window_id = ? AND player_id = ? AND submission_json = ?`)
                  .bind(identity.roomId, window.windowId, submittedBot.playerId, submittedBot.submissionJson).run();
                if ((removed.meta.changes ?? 0) !== 1) throw new Error("transition_dependency_fixture_submission_delete_failed");
                return;
              }
              if (snapshot.obligation.kind !== "human_action" || snapshot.eligibleBotIds.length !== 0
                || !snapshot.actionRevision) throw new Error("transition_dependency_fixture_requires_human_wait");
              const actorId = snapshot.obligation.actorId;
              const now = Date.now();
              const decisionId = crypto.randomUUID();
              const [controller, work] = await env.DB.batch([
                env.DB.prepare(`UPDATE players SET controller_type = 'bot' WHERE room_id = ? AND id = ?
                  AND controller_type = 'human' AND is_test_player = 0 AND seat BETWEEN 0 AND 3`)
                  .bind(identity.roomId, actorId),
                env.DB.prepare(`INSERT INTO bot_work
                  (decision_id, room_id, bot_id, action_revision, status, attempts, available_at, lease_token, lease_until,
                    budget_reserved, error_code, created_at, updated_at)
                  SELECT ?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, 0, NULL, ?, ?
                  WHERE EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ?
                    AND p.controller_type = 'bot' AND p.is_test_player = 0 AND p.seat BETWEEN 0 AND 3)
                    AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ? AND s.lease_token = ? AND s.lease_until > ?)`)
                  .bind(decisionId, identity.roomId, actorId, snapshot.actionRevision, now, now, now,
                    identity.roomId, actorId, identity.roomId, roomLeaseToken, now),
              ]);
              if ((controller?.meta.changes ?? 0) !== 1 || (work?.meta.changes ?? 0) !== 1) {
                throw new Error("transition_dependency_fixture_bot_work_insert_failed");
              }
            },
          } : {}),
          ...(initialConsumedDecisionId !== null ? {
            beforeInitialWorkRead: async ({ roomLeaseToken, actorId, actorSeat, actionRevision }) => {
              const seededAt = Date.now();
              const existing = await env.DB.prepare(`SELECT decision_id FROM bot_work WHERE room_id = ? AND bot_id = ? AND action_revision = ?`)
                .bind(identity.roomId, actorId, actionRevision).first<{ decision_id: string }>();
              if (existing) {
                const seeded = await env.DB.prepare(`UPDATE bot_work SET status='consumed',attempts=MAX(attempts,1),
                  available_at=?,lease_token=NULL,lease_until=NULL,budget_reserved=1,error_code=NULL,updated_at=?
                  WHERE decision_id=? AND room_id=? AND bot_id=? AND action_revision=?
                    AND EXISTS (SELECT 1 FROM rooms r WHERE r.id=? AND r.code=? AND r.status IN ('heroes','playing'))
                    AND EXISTS (SELECT 1 FROM players p WHERE p.room_id=? AND p.id=? AND p.seat=?
                      AND p.controller_type='bot' AND p.is_test_player=0)
                    AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id=? AND s.lease_token=? AND s.lease_until>?)`)
                  .bind(seededAt, seededAt, existing.decision_id, identity.roomId, actorId, actionRevision,
                    identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
                    identity.roomId, roomLeaseToken, seededAt).run();
                if ((seeded.meta.changes ?? 0) !== 1) throw new Error("initial_consumed_work_fixture_update_failed");
                return;
              }
              const seeded = await env.DB.prepare(`INSERT INTO bot_work
                (decision_id,room_id,bot_id,action_revision,status,attempts,available_at,lease_token,lease_until,
                  budget_reserved,error_code,created_at,updated_at)
                SELECT ?, ?, ?, ?, 'consumed', 1, ?, NULL, NULL, 1, NULL, ?, ?
                WHERE EXISTS (SELECT 1 FROM rooms r WHERE r.id = ? AND r.code = ? AND r.status IN ('heroes','playing'))
                  AND EXISTS (SELECT 1 FROM players p WHERE p.room_id = ? AND p.id = ? AND p.seat = ?
                    AND p.controller_type = 'bot' AND p.is_test_player = 0)
                  AND EXISTS (SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ?
                    AND s.lease_token = ? AND s.lease_until > ?)`)
                .bind(initialConsumedDecisionId, identity.roomId, actorId, actionRevision, seededAt, seededAt, seededAt,
                  identity.roomId, identity.roomCode, identity.roomId, actorId, actorSeat,
                  identity.roomId, roomLeaseToken, seededAt).run();
              if ((seeded.meta.changes ?? 0) !== 1) throw new Error("initial_consumed_work_fixture_insert_failed");
            },
          } : {}),
          ...(body.closeRoomBeforeWorkInsert === true || body.takeoverBeforeWorkInsert === true ? {
            beforeInitialWorkInsert: async ({ roomLeaseToken }) => {
              const now = Date.now();
              const expired = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_until = ?, updated_at = ?
                WHERE room_id = ? AND lease_token = ? AND lease_until > ?`)
                .bind(now - 1, now, identity.roomId, roomLeaseToken, now).run();
              if ((expired.meta.changes ?? 0) !== 1) throw new Error("late_writer_fixture_lease_expiry_failed");
              if (body.closeRoomBeforeWorkInsert === true) {
                const stopRequest = () => handler.fetch(new Request(`${url.origin}/api/rooms`, {
                  method: "POST", headers: { "content-type": "application/json" },
                  body: JSON.stringify({ action: "stop_all_bot_test", code: identity.roomCode,
                    token: body.controllerToken, roomId: identity.roomId }),
                }), env, ctx);
                const firstResponse = await stopRequest();
                const firstResult = await firstResponse.json() as { closure?: string };
                if (firstResponse.status === 202 && firstResult.closure === "pending") {
                  const stub = env.BOT_PROGRESS_DO!.get(env.BOT_PROGRESS_DO!.idFromName(identity.roomId));
                  const expiredWatchdog = await stub.fetch("https://bot-progress.invalid/__test/expire-watchdog", {
                    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(identity),
                  });
                  if (!expiredWatchdog.ok) throw new Error("late_writer_fixture_watchdog_expiry_failed");
                } else if (firstResponse.status !== 200 || !["closed", "already_terminal"].includes(firstResult.closure ?? "")) {
                  throw new Error("late_writer_fixture_stop_latch_failed");
                }
                const finalResponse = firstResponse.status === 200 ? firstResponse : await stopRequest();
                const finalResult = await finalResponse.json() as { closure?: string; runtimeIdle?: boolean;
                  pendingWorkCount?: number; claimedWorkCount?: number; leaseActive?: boolean };
                if (finalResponse.status !== 200 || finalResult.closure !== "closed" || finalResult.runtimeIdle !== true
                  || finalResult.pendingWorkCount !== 0 || finalResult.claimedWorkCount !== 0 || finalResult.leaseActive !== false) {
                  throw new Error("late_writer_fixture_close_not_verified");
                }
              } else {
                const newLeaseToken = crypto.randomUUID();
                const takeoverAt = Date.now();
                const takenOver = await env.DB.prepare(`UPDATE bot_room_scheduler SET lease_token = ?, lease_until = ?, updated_at = ?
                  WHERE room_id = ? AND lease_token = ? AND lease_until <= ?`)
                  .bind(newLeaseToken, takeoverAt + 300, takeoverAt, identity.roomId, roomLeaseToken, takeoverAt).run();
                if ((takenOver.meta.changes ?? 0) !== 1) throw new Error("late_writer_fixture_lease_takeover_failed");
              }
            },
          } : {}),
        });
        if (body.dropComplete === true) {
          return Response.json({ claim, result, completion: null, syntheticBoundary: "canonical_commit_before_do_complete" });
        }
        await waitAtLocalCompletionBoundary(env, identity.roomId, result);
        let mutationId: string | null = null;
        if (body.raceMutation === true) {
          mutationId = crypto.randomUUID();
          await recovery.prepareMutation(identity, mutationId, Date.now() + 10_000);
        }
        const completion = await recovery.complete(body.ticket, claim.runToken, result);
        return Response.json({ claim, result, completion, mutationId });
      }
      return Response.json({ error: "Unsupported local Bot runtime control operation." }, { status: 400 });
    }
    if (url.pathname === "/__test/bot-runtime-capabilities" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "GET") {
      return Response.json({
        d1: Boolean(env.DB),
        queue: Boolean(env.BOT_CONTINUATIONS),
        durableObject: Boolean(env.BOT_PROGRESS_DO),
        legacySchedulerEnabled: env.BOT_POSTWRITE_SCHEDULER_ENABLED === "true",
      });
    }
    if (url.pathname === "/__test/bot-runtime-status" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "GET") {
      const roomId = url.searchParams.get("roomId") ?? "";
      const roomCode = url.searchParams.get("roomCode") ?? "";
      const namespace = env.BOT_PROGRESS_DO;
      if (!namespace || !/^[0-9a-f-]{36}$/i.test(roomId) || !/^[A-Z0-9]{1,5}$/.test(roomCode)) {
        return Response.json({ error: "A local Bot runtime room identity is required." }, { status: 400 });
      }
      try {
        const recovery = createBotProgressRecovery(namespace);
        return Response.json(await recovery.status({ roomId, roomCode }));
      } catch {
        return Response.json({ error: "Local Bot runtime status is unavailable." }, { status: 503 });
      }
    }
    if (url.pathname === "/__test/seed-playing-game" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<SeedPlayingGameInput>().catch(() => ({}));
      try {
        const fixture = await seedPlayingGame(env.DB, body);
        if (body.botRuntime === true) {
          if (!env.BOT_PROGRESS_DO || !fixture.token) return Response.json({ error: "Local Bot runtime fixture bindings are unavailable." }, { status: 503 });
          const identity = { roomId: fixture.roomId, roomCode: fixture.code };
          if (body.runtimeTest?.completionPause) {
            const pause = body.runtimeTest.completionPause;
            if (pause.expectedResultKind !== "committed_or_stale" || pause.expectedNextKind !== "timer"
              || localCompletionPauses.has(identity.roomId)) {
              return Response.json({ error: "The local timer-successor completion barrier is invalid or already armed." }, { status: 400 });
            }
            localCompletionPauses.set(identity.roomId, {
              expectedResultKind: pause.expectedResultKind,
              expectedNextKind: pause.expectedNextKind,
              entered: false,
              released: false,
              timer: setTimeout(() => clearLocalCompletionPause(identity.roomId), 20_000),
            });
          }
          if (body.runtimeTest?.testDeliveryBudget !== undefined) {
            localBotQueueDeliveryBudgets.set(identity.roomId, body.runtimeTest.testDeliveryBudget);
          }
          const recovery = createBotProgressRecovery(env.BOT_PROGRESS_DO);
          if (body.runtimeTest?.queueSendFailures === 1) {
            const stub = env.BOT_PROGRESS_DO.get(env.BOT_PROGRESS_DO.idFromName(identity.roomId));
            const injected = await stub.fetch("https://bot-progress.invalid/__test/fail-next-queue-send", {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ ...identity, count: 1 }),
            });
            if (!injected.ok) return Response.json({ error: "Local Queue send fault injection was refused." }, { status: 503 });
          }
          const mutationId = crypto.randomUUID();
          await recovery.prepareMutation(identity, mutationId, Date.now() + 10_000);
          await recovery.finishMutation(identity, mutationId);
        }
        return Response.json(fixture);
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : "Invalid test fixture." }, { status: 400 });
      }
    }
    if (url.pathname === "/__test/run-bot-step" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ code?: unknown; botId?: unknown; actionRevision?: unknown; decisionId?: unknown; mockChoiceKind?: unknown; compactOutcome?: unknown; runtimeFence?: unknown }>().catch(() => ({}));
      const runtimeFence = body.runtimeFence && typeof body.runtimeFence === "object" && !Array.isArray(body.runtimeFence)
        ? body.runtimeFence as Record<string, unknown> : null;
      if (typeof body.code !== "string" || typeof body.botId !== "string"
        || body.actionRevision !== undefined && typeof body.actionRevision !== "string"
        || body.decisionId !== undefined && typeof body.decisionId !== "string"
        || body.runtimeFence !== undefined && (!runtimeFence || !["runToken", "roomLeaseToken", "workLeaseToken"].every((key) =>
          typeof runtimeFence[key] === "string" && /^[0-9a-f-]{36}$/i.test(runtimeFence[key] as string)))
        || body.mockChoiceKind !== undefined && !BOT_CHOICE_KINDS.includes(body.mockChoiceKind as BotChoiceKind)
        || body.compactOutcome !== undefined && typeof body.compactOutcome !== "boolean") {
        return Response.json({ error: "A valid room, bot, and optional revision/decision ID are required." }, { status: 400 });
      }
      const stepInput = {
        code: body.code,
        botId: body.botId,
        ...(typeof body.actionRevision === "string" ? { actionRevision: body.actionRevision } : {}),
        ...(typeof body.decisionId === "string" ? { decisionId: body.decisionId } : {}),
        ...(runtimeFence ? { runtimeFence: {
          runToken: runtimeFence.runToken as string,
          roomLeaseToken: runtimeFence.roomLeaseToken as string,
          workLeaseToken: runtimeFence.workLeaseToken as string,
        } } : {}),
        ...(body.mockChoiceKind ? { mockPolicy: createOpenAIMockDecisionPolicy({
          enabled: "true",
          model: "ci-mock",
          fetch: async (_url, init) => {
            const envelope = JSON.parse(String(init.body)) as { input: string };
            const observation = JSON.parse(envelope.input) as {
              observationVersion: number; decisionId: string; choices: { id: string; kind: BotChoiceKind }[];
            };
            const result = { observationVersion: observation.observationVersion, decisionId: observation.decisionId,
              selectedCandidateId: observation.choices.find(({ kind }) => kind === body.mockChoiceKind)?.id ?? "not-offered",
              reason: "CI mock selection" };
            return Response.json({ status: "completed", output: [{ type: "message", status: "completed",
              content: [{ type: "output_text", text: JSON.stringify(result) }] }] });
          },
        }) } : {}),
      };
      // This remains behind the existing local test capability gate and only
      // returns the server-owned compact outcome needed by proof regressions.
      // It is not a public runtime response mode.
      if (body.compactOutcome === true) return Response.json(await runBotStepOutcome(env.DB, stepInput));
      return runBotStep(env.DB, stepInput);
    }
    if (url.pathname === "/__test/run-bot-scheduler" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ maxRoomsPerWakeup?: unknown; maxStepsPerWakeup?: unknown; captureDiagnostics?: unknown; captureRuntimeCounters?: unknown; roomCode?: unknown; simulateDispatchError?: unknown }>().catch(() => ({}));
      if (body.maxRoomsPerWakeup !== undefined && typeof body.maxRoomsPerWakeup !== "number"
        || body.maxStepsPerWakeup !== undefined && typeof body.maxStepsPerWakeup !== "number"
        || body.captureDiagnostics !== undefined && typeof body.captureDiagnostics !== "boolean"
        || body.captureRuntimeCounters !== undefined && typeof body.captureRuntimeCounters !== "boolean"
        || body.simulateDispatchError !== undefined && typeof body.simulateDispatchError !== "boolean"
        || body.roomCode !== undefined && (typeof body.roomCode !== "string" || !/^[A-Z0-9]{1,5}$/i.test(body.roomCode))) {
        return Response.json({ error: "Scheduler test options are invalid." }, { status: 400 });
      }
      const capturedLines: string[] = [];
      const diagnostics = botSchedulerDiagnostics(env, "cron", body.captureDiagnostics === true ? (line) => capturedLines.push(line) : undefined);
      // Legacy Scheduler regressions run only behind WTK_TEST_CAPABILITIES and
      // explicitly request an in-memory capture. Keep their decision fixtures
      // inspectable without enabling private diagnostics on Queue/Staging.
      if (body.captureDiagnostics === true) diagnostics.privateStagingEnabled = true;
      const outcome = await runBotSchedulerWake(diagnostics, () => runBotScheduler(env.DB, {
        ...(typeof body.roomCode === "string" ? { roomCode: body.roomCode.toUpperCase() } : {}),
        ...(typeof body.maxRoomsPerWakeup === "number" ? { maxRoomsPerWakeup: body.maxRoomsPerWakeup } : {}),
        ...(typeof body.maxStepsPerWakeup === "number" ? { maxStepsPerWakeup: body.maxStepsPerWakeup } : {}),
        ...(body.captureRuntimeCounters === true ? { captureRuntimeCounters: true } : {}),
      }, diagnostics, body.simulateDispatchError === true
        ? async () => { throw new Error("test-only dispatch exception token=must-not-be-logged"); }
        : undefined));
      const captured = body.captureDiagnostics === true ? capturedLines.map((line) => JSON.parse(line) as { event?: string }) : null;
      return Response.json({
        ...(outcome ?? {}),
        ...(captured ? {
          diagnostics: captured.filter((event) => ["bot_work_transition", "bot_scheduler_summary", "bot_scheduler_error"].includes(event.event ?? "")),
          decisionDiagnostics: captured.filter((event) => ["bot_decision_context", "bot_decision_evaluation", "bot_decision_result", "diagnostic_incomplete"].includes(event.event ?? "")),
        } : {}),
      });
    }
    if (url.pathname === "/__test/enable-seeded-controller" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ code?: unknown; hostToken?: unknown; targetPlayerId?: unknown }>().catch(() => ({}));
      if (typeof body.code !== "string" || typeof body.hostToken !== "string" || typeof body.targetPlayerId !== "string") {
        return Response.json({ error: "A seeded room, authenticated host token, and target player are required." }, { status: 400 });
      }
      const room = await env.DB.prepare("SELECT id, host_player_id, status, phase, pending_json FROM rooms WHERE code = ?")
        .bind(body.code.toUpperCase())
        .first<{ id: string; host_player_id: string; status: string; phase: string; pending_json: string | null }>();
      if (!room || room.status !== "playing" || room.phase !== "response") {
        return Response.json({ error: "A seeded room with an active choice is required." }, { status: 409 });
      }
      let pending: { kind?: unknown } | null = null;
      try { pending = room.pending_json ? JSON.parse(room.pending_json) as { kind?: unknown } : null; } catch { /* fail closed */ }
      if (pending?.kind !== "harvest" && pending?.kind !== "target_card") {
        return Response.json({ error: "The controller can only be enabled during a seeded card choice." }, { status: 409 });
      }
      const tokenBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body.hostToken));
      const hostTokenHash = Array.from(new Uint8Array(tokenBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const host = await env.DB.prepare("SELECT id FROM players WHERE room_id = ? AND id = ? AND token_hash = ?")
        .bind(room.id, room.host_player_id, hostTokenHash)
        .first<{ id: string }>();
      if (!host) return Response.json({ error: "The supplied token is not the seeded room host session." }, { status: 403 });
      const target = await env.DB.prepare("SELECT id FROM players WHERE room_id = ? AND id = ? AND id <> ?")
        .bind(room.id, body.targetPlayerId, room.host_player_id)
        .first<{ id: string }>();
      if (!target) return Response.json({ error: "The target must be another player in this seeded room." }, { status: 404 });
      const update = await env.DB.prepare("UPDATE players SET token_hash = ?, is_test_player = 1 WHERE room_id = ? AND id = ? AND EXISTS (SELECT 1 FROM rooms WHERE id = ? AND status = 'playing' AND phase = 'response' AND json_extract(pending_json, '$.kind') IN ('harvest', 'target_card'))")
        .bind(hostTokenHash, room.id, target.id, room.id)
        .run();
      if ((update.meta.changes ?? 0) <= 0) return Response.json({ error: "The card choice advanced before the controller was enabled." }, { status: 409 });
      return Response.json({ enabled: true, targetPlayerId: target.id });
    }
    if (url.pathname === "/__test/negation-window-clock" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ code?: unknown; windowId?: unknown; mode?: unknown }>().catch(() => ({}));
      if (typeof body.code !== "string" || typeof body.windowId !== "string" || body.mode !== "hold" && body.mode !== "expire") {
        return Response.json({ error: "A room code, shared Negation window ID, and clock mode are required." }, { status: 400 });
      }
      const room = await env.DB.prepare("SELECT id, phase, pending_json FROM rooms WHERE code = ?").bind(body.code).first<{ id: string; phase: string; pending_json: string | null }>();
      if (!room?.pending_json) return Response.json({ adjusted: false, reason: "room-or-pending-missing" });
      let pending: { kind?: unknown; windowId?: unknown; settlement?: unknown };
      try {
        pending = JSON.parse(room.pending_json) as typeof pending;
      } catch {
        return Response.json({ adjusted: false, reason: "pending-invalid" });
      }
      if (room.phase !== "response" || pending.kind !== "negation_window" || pending.windowId !== body.windowId || pending.settlement != null) {
        return Response.json({ adjusted: false, reason: "window-not-open", phase: room.phase, kind: pending.kind });
      }
      const deadline = body.mode === "hold" ? Date.now() + 60_000 : Date.now() - 1;
      const updated = await env.DB.prepare(
        "UPDATE rooms SET pending_json = json_set(pending_json, '$.openedAt', ?, '$.deadline', ?) WHERE id = ? AND phase = 'response' AND pending_json = ?",
      ).bind(deadline - 8_000, deadline, room.id, room.pending_json).run();
      const stored = await env.DB.prepare("SELECT phase, pending_json FROM rooms WHERE id = ?").bind(room.id).first<{ phase: string; pending_json: string | null }>();
      const storedPending = stored?.pending_json ? JSON.parse(stored.pending_json) as { kind?: unknown; windowId?: unknown; openedAt?: unknown; deadline?: unknown } : null;
      const adjusted = stored?.phase === "response"
        && storedPending?.kind === "negation_window"
        && storedPending.windowId === body.windowId
        && storedPending.openedAt === deadline - 8_000
        && storedPending.deadline === deadline;
      return Response.json({ adjusted, ...(adjusted ? {} : { reason: "window-changed", reportedChanges: updated.meta.changes ?? null }) });
    }
    await setupTestCapabilities(env);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },

};

export { BotProgressAlarm };
export default worker;
