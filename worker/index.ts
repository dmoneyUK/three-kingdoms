import { BOT_CHOICE_KINDS, type BotChoiceKind } from "../ai/bot-observation";
import { createOpenAIMockDecisionPolicy } from "../ai/openai-decision-transport";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { seedPlayingGame, type SeedPlayingGameInput } from "./test-playing-game";
import { assertBotQueueAckSafe, BOT_SCHEDULER_MAX_STEPS_PER_WAKEUP, runBotScheduler, runBotStep, runBotStepOutcome } from "./bot-driver";
import { runBotSchedulerWake, type BotSchedulerDiagnosticContext, type BotWakeSource } from "./bot-diagnostics";
import { runBoundedPostWriteBotScheduler } from "./postwrite-bot-scheduler";
import {
  createBotProgressRecovery,
  createBotRoomWakeTransport,
  createBotQueueTransport,
  isBotProgressQueueMessage,
  isBotRoomWakeMessage,
  type BotProgressNamespace,
  type BotQueueBinding,
} from "./bot-progress";
import { BotProgressAlarm } from "./bot-progress-do";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  WTK_TEST_CAPABILITIES?: string;
  BOT_DEMO_ENABLED?: string;
  BOT_TEST_MODE_ENABLED?: string;
  BOT_POSTWRITE_SCHEDULER_ENABLED?: string;
  BOT_DIAGNOSTICS_ENABLED?: string;
  BOT_DIAGNOSTICS_PRIVATE_STAGING?: string;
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

type BotQueueMessage = { body: unknown };
type BotQueueBatch = { messages: readonly BotQueueMessage[]; queue: string };

let testCapabilityCleanup: (() => void) | null = null;
let testCapabilitySetup: Promise<void> | null = null;

async function setupTestCapabilities(env: Env) {
  if (env.WTK_TEST_CAPABILITIES !== "1" || testCapabilityCleanup) return;
  testCapabilitySetup ??= import("../game/capabilities/test-fixtures").then(({ registerTestSemanticCapabilities }) => {
    testCapabilityCleanup = registerTestSemanticCapabilities();
  });
  await testCapabilitySetup;
}

function botSchedulerDiagnostics(env: Env, wakeSource: BotWakeSource, sink?: BotSchedulerDiagnosticContext["sink"]): BotSchedulerDiagnosticContext {
  return {
    enabled: env.BOT_DIAGNOSTICS_ENABLED === "true",
    privateStagingEnabled: env.BOT_DIAGNOSTICS_PRIVATE_STAGING === "true"
      || env.WTK_TEST_CAPABILITIES === "1" && Boolean(sink),
    scriptVersion: env.CF_VERSION_METADATA?.id ?? (env.WTK_TEST_CAPABILITIES === "1" && sink ? "local-test" : "unavailable"),
    wakeSource,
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

const worker = {
  async queue(batch: BotQueueBatch, env: Env): Promise<void> {
    if (!env.BOT_CONTINUATIONS) return;
    const transport = createBotQueueTransport(env.BOT_CONTINUATIONS);
    const roomWakeTransport = createBotRoomWakeTransport(env.BOT_CONTINUATIONS);
    const recovery = env.BOT_PROGRESS_DO ? createBotProgressRecovery(env.BOT_PROGRESS_DO) : undefined;
    for (const message of batch.messages) {
      if (!isBotProgressQueueMessage(message.body)) continue;
      const diagnostics = botSchedulerDiagnostics(env, "queue");
      const directDelivery = isBotRoomWakeMessage(message.body) ? undefined : message.body;
      const outcome = await runBotScheduler(env.DB, {
        roomCode: message.body.roomCode,
        maxRoomsPerWakeup: 1,
        maxStepsPerWakeup: 1,
        queueWake: true,
        continuationTransport: transport,
        roomWakeTransport,
        ...(recovery ? { continuationRecovery: recovery } : {}),
        ...(directDelivery ? { delivery: directDelivery } : {}),
      }, diagnostics);
      // A valid Queue message that was already made stale is still safely
      // acknowledged. D1 revision/CAS fencing makes duplicate delivery a
      // no-op. A retryable scheduler outcome is the explicit exception to
      // normal return: Cloudflare must redeliver the message instead of
      // acknowledging a pending work row or an unproven post-commit handoff.
      assertBotQueueAckSafe(outcome);
    }
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/__test/cleanup-capabilities" && env.WTK_TEST_CAPABILITIES === "1") {
      testCapabilityCleanup?.();
      testCapabilityCleanup = null;
      testCapabilitySetup = null;
      return new Response("ok");
    }
    if (url.pathname === "/__test/seed-playing-game" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<SeedPlayingGameInput>().catch(() => ({}));
      try {
        return Response.json(await seedPlayingGame(env.DB, body));
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : "Invalid test fixture." }, { status: 400 });
      }
    }
    if (url.pathname === "/__test/run-bot-step" && env.WTK_TEST_CAPABILITIES === "1" && request.method === "POST") {
      const body = await request.json<{ code?: unknown; botId?: unknown; actionRevision?: unknown; decisionId?: unknown; mockChoiceKind?: unknown; compactOutcome?: unknown }>().catch(() => ({}));
      if (typeof body.code !== "string" || typeof body.botId !== "string"
        || body.actionRevision !== undefined && typeof body.actionRevision !== "string"
        || body.decisionId !== undefined && typeof body.decisionId !== "string"
        || body.mockChoiceKind !== undefined && !BOT_CHOICE_KINDS.includes(body.mockChoiceKind as BotChoiceKind)
        || body.compactOutcome !== undefined && typeof body.compactOutcome !== "boolean") {
        return Response.json({ error: "A valid room, bot, and optional revision/decision ID are required." }, { status: 400 });
      }
      const stepInput = {
        code: body.code,
        botId: body.botId,
        ...(typeof body.actionRevision === "string" ? { actionRevision: body.actionRevision } : {}),
        ...(typeof body.decisionId === "string" ? { decisionId: body.decisionId } : {}),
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

    const postWriteRequest = env.BOT_DEMO_ENABLED === "true"
      && (env.WTK_TEST_CAPABILITIES !== "1" || env.BOT_POSTWRITE_SCHEDULER_ENABLED === "true")
      && request.method === "POST" && url.pathname === "/api/rooms" ? request.clone() : null;
    let progressPrearmed = false;
    if (postWriteRequest && env.BOT_CONTINUATIONS && env.BOT_PROGRESS_DO) {
      const body = await postWriteRequest.clone().json<{ code?: unknown; action?: unknown }>().catch(() => null);
      const lobbyAdmissionWrite = body?.action === "create" || body?.action === "join"
        || body?.action === "add_bot" || body?.action === "remove_bot"
        || body?.action === "enable_all_bot_test_mode";
      if (!lobbyAdmissionWrite && typeof body?.code === "string" && /^[A-Z0-9]{1,5}$/i.test(body.code)) {
        const progressRoomCode = body.code.toUpperCase();
        // This await is intentional: a gameplay write is not allowed to commit
        // until the independent room alarm has been armed.
        await createBotProgressRecovery(env.BOT_PROGRESS_DO).arm(progressRoomCode, Date.now() + 2_000);
        progressPrearmed = true;
      }
    }
    const response = await handler.fetch(request, env, ctx);
    if (postWriteRequest && response.ok) {
      const diagnostics = botSchedulerDiagnostics(env, "postwrite");
      const body = await postWriteRequest.json<{ code?: unknown; action?: unknown }>().catch(() => null);
      // Lobby admission writes do not create an actionable Bot decision. Do
      // not queue a wake for them: an add_bot request can otherwise race the
      // canonical start wake and leave one of the two room leases stale.
      const lobbyAdmissionWrite = body?.action === "create" || body?.action === "join"
        || body?.action === "add_bot" || body?.action === "remove_bot"
        || body?.action === "enable_all_bot_test_mode";
      if (!lobbyAdmissionWrite && typeof body?.code === "string" && /^[A-Z0-9]{1,5}$/i.test(body.code)) {
        const roomCode = body.code.toUpperCase();
        if (!progressPrearmed && env.BOT_CONTINUATIONS && env.BOT_PROGRESS_DO) {
          ctx.waitUntil(createBotProgressRecovery(env.BOT_PROGRESS_DO).arm(roomCode, Date.now() + 2_000));
        } else if (!env.BOT_CONTINUATIONS || !env.BOT_PROGRESS_DO) {
          // Local API tests do not provision Cloudflare Queue/DO bindings. Keep
          // their existing bounded fallback; isolated Staging always uses the
          // event-driven path above.
          ctx.waitUntil(runBotSchedulerWake(diagnostics, () => runBoundedPostWriteBotScheduler(env.DB, roomCode, diagnostics)));
        }
      }
    } else if (postWriteRequest) {
      void postWriteRequest.body?.cancel().catch(() => {});
    }
    return response;
  },

};

export { BotProgressAlarm };
export default worker;
