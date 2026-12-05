import assert from "node:assert/strict";
import test from "node:test";
import { emitBotDecisionDiagnostic, emitBotDiagnostic, runBotSchedulerWake } from "../worker/bot-diagnostics.ts";

const decisionId = "d713f8a3-55c2-4b45-8f89-8095bd1557c2";

test("bot diagnostics use a fixed privacy-safe schema and ignore extra secret fields", () => {
  const lines = [];
  emitBotDiagnostic({ enabled: true, wakeSource: "cron", sink: (line) => lines.push(line) }, {
    event: "bot_work_transition",
    roomCode: "pu99v",
    decisionId,
    previousStatus: "claimed",
    nextStatus: "unsupported",
    errorCode: "unsupported_bot_decision",
    attempts: 99,
    elapsedMs: 999_999,
    token: "token-secret",
    myHand: ["hidden-card"],
    role: "hidden-role",
    pending_json: "private-pending",
    exception: "raw exception secret",
  });

  assert.equal(lines.length, 1);
  const line = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(line).sort(), [
    "attempts", "component", "decisionId", "elapsedMs", "errorCode", "event", "level", "nextStatus", "previousStatus", "roomCode", "version", "wakeSource",
  ].sort());
  assert.equal(line.roomCode, "PU99V");
  assert.equal(line.decisionId, decisionId);
  assert.equal(line.attempts, 3);
  assert.equal(line.elapsedMs, 120_000);
  assert.equal(line.level, "warn");
  for (const secret of ["token-secret", "hidden-card", "hidden-role", "private-pending", "raw exception secret"]) {
    assert.equal(lines[0].includes(secret), false);
  }
});

test("scheduler rejection is logged once with a fixed error code and no exception text", async () => {
  const captured = [];
  const outcome = await runBotSchedulerWake({
    enabled: true,
    wakeSource: "postwrite",
    sink: (line, level) => captured.push({ event: JSON.parse(line), level }),
  }, async () => {
    throw new Error("raw response body token=secret myHand=hidden pending_json=private");
  });

  assert.equal(outcome, null);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].level, "error");
  assert.deepEqual(captured[0].event, {
    component: "bot_scheduler",
    version: 1,
    event: "bot_scheduler_error",
    wakeSource: "postwrite",
    level: "error",
    errorCode: "scheduler_rejected",
  });
  assert.equal(JSON.stringify(captured).includes("raw response body"), false);
  assert.equal(JSON.stringify(captured).includes("secret"), false);
});

test("disabled diagnostics and failing log sinks cannot change scheduler outcomes", async () => {
  const lines = [];
  emitBotDiagnostic({ enabled: false, wakeSource: "cron", sink: (line) => lines.push(line) }, {
    event: "bot_scheduler_error",
    errorCode: "scheduler_rejected",
  });
  assert.equal(lines.length, 0);

  const outcome = await runBotSchedulerWake({ enabled: true, wakeSource: "cron", sink: () => { throw new Error("logger failure"); } }, async () => ({
    roomsConsidered: 1,
    roomsLocked: 1,
    steps: 1,
    consumed: 1,
    unsupported: 1,
    stale: 0,
    failed: 0,
    retries: 0,
  }));
  assert.equal(outcome?.consumed, 1);
});

test("successful-action diagnostics obey a per-wake cap", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "postwrite", maxSuccessfulTransitions: 2, sink: (line) => lines.push(line) };
  for (let index = 0; index < 3; index++) {
    emitBotDiagnostic(context, {
      event: "bot_work_transition",
      roomCode: "CAP01",
      decisionId: `d713f8a3-55c2-4b45-8f89-8095bd1557c${index}`,
      previousStatus: "claimed",
      nextStatus: "consumed",
      attempts: 1,
    });
  }
  assert.equal(lines.length, 2);
});

test("private decision diagnostics emit only the fixed Staging allowlist and correlate by decisionId", () => {
  const lines = [];
  const context = { enabled: true, privateStagingEnabled: true, wakeSource: "cron", scriptVersion: "version-8453", sink: (line) => lines.push(line) };
  const common = { roomCode: "pu99v", decisionId, actionRevision: "playing|response|actor|revision", botSeat: 2, hero: "cao-cao", role: "Lord" };
  emitBotDecisionDiagnostic(context, {
    event: "bot_decision_context", ...common, hp: 4, maxHp: 4, phase: "response", pendingKind: "response",
    hand: [{ cardId: "dodge-only-private-bot-card", canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♥", rank: "6", token: "must-not-escape" }],
    equipment: [], activeSkills: ["Entourage"],
    response: { continuationKind: "attack", requirement: "dodge", requiredCount: 1, attackOrigin: "card", sourceSeat: 0, targetSeat: 2, attackCardKind: "Attack", attackCardSuit: "♦", attackCardRank: "4" },
    hiddenOpponentHand: ["never-log"], sessionToken: "never-log-token",
  });
  emitBotDecisionDiagnostic(context, {
    event: "bot_decision_evaluation", ...common, phase: "response", pendingKind: "response", decisionPath: "bot_step.response",
    options: [{ providerId: "card", satisfies: "dodge", activation: "implicit", selection: { min: 1, max: 1, eligibleCardIds: ["dodge-only-private-bot-card"] } }],
    selectedAction: "respond", cause: "single_physical_dodge_supported", authHeader: "never-log-token",
  });

  assert.equal(lines.length, 2);
  const contextEvent = JSON.parse(lines[0]);
  const evaluation = JSON.parse(lines[1]);
  assert.equal(contextEvent.schemaVersion, 1);
  assert.equal(contextEvent.component, "bot_scheduler");
  assert.equal(contextEvent.scriptVersion, "version-8453");
  assert.equal(Number.isNaN(Date.parse(contextEvent.eventTimeUtc)), false);
  assert.equal(contextEvent.roomCode, "PU99V");
  assert.equal(contextEvent.hand.length, 1);
  assert.equal(contextEvent.hand[0].suit, "♥");
  assert.equal(evaluation.decisionId, contextEvent.decisionId);
  assert.equal(evaluation.options[0].selection.eligibleCardIds.length, 1);
  assert.equal(JSON.stringify(lines).includes("never-log"), false);
});

test("private decision diagnostics fail closed when the Staging gate is off or a log sink throws", () => {
  const lines = [];
  const event = {
    event: "bot_decision_context", roomCode: "PU99V", decisionId, actionRevision: "rev", botSeat: 1,
    hero: "cao-cao", role: "Lord", hp: 4, maxHp: 4, phase: "response", pendingKind: "response",
    hand: [{ cardId: "private-test-card", canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♠", rank: "A" }],
    equipment: [], activeSkills: [],
  };
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: false, sink: (line) => lines.push(line) }, event);
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: true, sink: () => { throw new Error("logger failure"); } }, event);
  assert.equal(lines.length, 0);
});

test("safe dispatch failure diagnostics distinguish canonical 5xx without logging private decision state", () => {
  const lines = [];
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: false, wakeSource: "queue", sink: (line) => lines.push(line) }, {
    event: "bot_dispatch_failure", roomCode: "PU99V", decisionId,
    phase: "response", pendingKind: "shared_response_window", decisionPath: "bot_step.response",
    selectedAction: "decline_response", cause: "dispatch_threw", httpStatus: 500,
    hand: ["private-card"], role: "Lord", token: "private-token",
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.event, "bot_dispatch_failure");
  assert.equal(event.httpStatus, 500);
  assert.equal(event.selectedAction, "decline_response");
  assert.equal(event.pendingKind, "shared_response_window");
  assert.equal(event.hand, undefined);
  assert.equal(event.role, undefined);
  assert.equal(event.token, undefined);
  assert.equal(JSON.stringify(event).includes("private"), false);
});

test("Queue runtime failures emit a typed privacy-safe lifecycle diagnostic", () => {
  const lines = [];
  emitBotDiagnostic({ enabled: true, wakeSource: "queue", sink: (line) => lines.push(line) }, {
    event: "bot_progress_failure", roomCode: "c4474", stage: "canonical_commit", code: "canonical_rejected",
    token: "must-not-log", hand: ["private-card"], role: "Lord",
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.roomCode, "C4474");
  assert.equal(event.stage, "canonical_commit");
  assert.equal(event.errorCode, "canonical_rejected");
  assert.equal(event.token, undefined);
  assert.equal(event.hand, undefined);
  assert.equal(event.role, undefined);
});

test("P04 runtime timing diagnostics are bounded, deduplicated, and privacy allowlisted", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "queue", ticketId: "76c12153-d347-41f5-b9b6-67c841d1d35a",
    generation: 7, sink: (line) => lines.push(line) };
  const base = { event: "bot_runtime_timing", roomCode: "ABCDE", decisionId,
    stage: "hero_auth_cache", elapsedMs: 0, atMs: 1_800_000_000_000, readCount: 0, cacheHit: true,
    token: "must-not-log", hand: ["private"], role: "Lord", rawSql: "select secret" };
  emitBotDiagnostic(context, base);
  emitBotDiagnostic(context, base);
  assert.equal(lines.length, 1, "one ticket cannot emit the same stage twice");
  const parsed = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(parsed).sort(), [
    "atMs", "attempt", "cacheHit", "component", "decisionId", "elapsedMs", "event", "generation",
    "level", "readCount", "roomCode", "stage", "ticketId", "version", "wakeSource",
  ].sort());
  assert.equal(parsed.cacheHit, true);
  assert.equal(parsed.readCount, 0);
  assert.equal(parsed.generation, 7);
  assert.equal(JSON.stringify(parsed).includes("must-not-log"), false);
  assert.equal(JSON.stringify(parsed).includes("select secret"), false);

  for (let index = 0; index < 30; index += 1) {
    emitBotDiagnostic(context, { ...base, stage: "dispatch_start", ticketId: crypto.randomUUID(), elapsedMs: index });
  }
  assert.equal(lines.length, 24, "timing output is capped at 24 events per queue diagnostic context");
});

test("D84 Hero lifecycle, consumption, successor, and DO timing stages remain sanitized", () => {
  const lines = [];
  const context = { enabled: true, wakeSource: "postwrite", roomId: "0a0a0a0a-1111-4111-8111-111111111111",
    sink: (line) => lines.push(line) };
  for (const [index, stage] of ["hero_selection_started", "hero_human_commit", "work_consumed", "successor_schedule", "do_completion"].entries()) {
    emitBotDiagnostic(context, { event: "bot_runtime_timing", roomCode: "ABCDE", decisionId: crypto.randomUUID(),
      stage, elapsedMs: index + 1, atMs: 1_800_000_000_000 + index, heroSelection: true,
      privateValue: "must-not-log", token: "must-not-log" });
  }
  assert.equal(lines.length, 5);
  const events = lines.map((line) => JSON.parse(line));
  assert.deepEqual(events.map((event) => event.stage),
    ["hero_selection_started", "hero_human_commit", "work_consumed", "successor_schedule", "do_completion"]);
  assert.ok(events.every((event) => event.roomId === context.roomId && event.heroSelection === true));
  assert.equal(JSON.stringify(events).includes("must-not-log"), false);
});

test("runtime timing diagnostics use Wrangler's searchable console.log channel", () => {
  const originalLog = console.log;
  const originalInfo = console.info;
  const lines = [];
  console.log = (line) => lines.push(line);
  console.info = () => assert.fail("runtime timing must use the console.log search channel");
  try {
    emitBotDiagnostic({ enabled: true, wakeSource: "queue" }, {
      event: "bot_runtime_timing", roomCode: "ABCDE", decisionId,
      stage: "hero_decision", elapsedMs: 12, atMs: 1_800_000_000_000,
    });
  } finally {
    console.log = originalLog;
    console.info = originalInfo;
  }
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).stage, "hero_decision");
});

test("oversized or malformed private hand capture emits an explicit incomplete marker", () => {
  const lines = [];
  const hand = Array.from({ length: 109 }, (_, index) => ({ cardId: `private-card-${index}`, canonicalKind: "Dodge", canonicalName: "Dodge", suit: "♠", rank: "A" }));
  emitBotDecisionDiagnostic({ enabled: true, privateStagingEnabled: true, scriptVersion: "version-8453", sink: (line) => lines.push(line) }, {
    event: "bot_decision_context", roomCode: "PU99V", decisionId, actionRevision: "rev", botSeat: 1,
    hero: "cao-cao", role: "Lord", hp: 4, maxHp: 4, phase: "response", pendingKind: "response", hand, equipment: [], activeSkills: [],
  });
  assert.equal(lines.length, 1);
  const event = JSON.parse(lines[0]);
  assert.equal(event.event, "diagnostic_incomplete");
  assert.equal(event.expectedHandCount, 109);
  assert.equal(event.loggedHandCount, 0);
  assert.equal(event.hand, undefined);
});
