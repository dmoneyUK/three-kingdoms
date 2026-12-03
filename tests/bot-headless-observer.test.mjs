import assert from "node:assert/strict";
import test from "node:test";
import { advanceBotProgressTracker, createBotProgressTracker } from "./bot-headless-observer.mjs";

function observation(overrides = {}) {
  return {
    roomId: "10000000-0000-4000-8000-000000000001",
    status: "playing",
    phase: "play",
    currentActionKind: "play_card",
    revisionCorrelation: "revision-a",
    publicEpoch: 2,
    heroComplete: true,
    eligibleBot: true,
    runtime: { state: "scheduled", generation: 4, dueAt: 20_000, ticketId: "opaque-ticket", watchdogAt: null, attempt: 0, lastError: null },
    work: { pendingCount: 1, claimedCount: 0, matchesCurrentAction: true, nextDueAt: 20_000, leaseUntil: null, attempts: 0 },
    ...overrides,
  };
}

test("observer progress changes only when a canonical revision or public turn epoch changes", () => {
  const first = advanceBotProgressTracker(createBotProgressTracker(1_000), observation(), 1_100);
  assert.equal(first.lastProgressAt, 1_100);
  const heartbeat = advanceBotProgressTracker(first.tracker, observation({ botStatus: "thinking", logTail: ["heartbeat"] }), 5_000);
  assert.equal(heartbeat.progressed, false);
  assert.equal(heartbeat.lastProgressAt, 1_100);
  const commit = advanceBotProgressTracker(heartbeat.tracker, observation({ revisionCorrelation: "revision-b" }), 6_000);
  assert.equal(commit.progressed, true);
  assert.equal(commit.lastProgressAt, 6_000);
});

test("explicit failed state or eligible Bot with no durable wake fails immediately", () => {
  const previous = createBotProgressTracker(0);
  const failed = advanceBotProgressTracker(previous, observation({ runtime: { state: "failed", lastError: { stage: "dispatch", code: "dispatch_failed" } } }), 1);
  assert.equal(failed.failure.code, "runtime_failed");
  const orphan = advanceBotProgressTracker(previous, observation({ runtime: { state: "idle" }, work: { pendingCount: 0, claimedCount: 0 } }), 1);
  assert.equal(orphan.failure.code, "eligible_bot_without_durable_wake");
});

test("due grace is strict at ten seconds and fails immediately after the grace", () => {
  const previous = { ...createBotProgressTracker(0), progressKey: "revision-a|2", lastProgressAt: 0 };
  const due = observation({ runtime: { state: "scheduled", dueAt: 10_000, watchdogAt: null }, work: { pendingCount: 1, claimedCount: 0, matchesCurrentAction: true, nextDueAt: 10_000 } });
  assert.equal(advanceBotProgressTracker(previous, due, 20_000).failure, null);
  assert.equal(advanceBotProgressTracker(previous, due, 20_001).failure.code, "eligible_bot_past_due");
});

test("pending work from an older action cannot make the current Bot look overdue", () => {
  const previous = { ...createBotProgressTracker(0), progressKey: "revision-a|2", lastProgressAt: 17_000 };
  const current = observation({
    runtime: { state: "issued", dueAt: 17_000, watchdogAt: 40_000 },
    work: { pendingCount: 2, claimedCount: 0, matchesCurrentAction: false, nextDueAt: 10_000, leaseUntil: null, attempts: 0 },
  });
  assert.equal(advanceBotProgressTracker(previous, current, 20_001).failure, null);
  const overdue = advanceBotProgressTracker(previous, current, 27_001);
  assert.equal(overdue.failure.code, "eligible_bot_past_due");
  assert.equal(overdue.failure.trace.expectedDueAt, 17_000,
    "the failure trace must report the current durable runtime deadline, not an unrelated old work row");
});

test("unrelated pending rows do not satisfy an eligible Bot with no durable wake", () => {
  const staleRowsOnly = observation({
    runtime: { state: "idle", dueAt: null, watchdogAt: null },
    work: { pendingCount: 2, claimedCount: 0, matchesCurrentAction: false, nextDueAt: 10_000, leaseUntil: null, attempts: 0 },
  });
  const result = advanceBotProgressTracker(createBotProgressTracker(0), staleRowsOnly, 1);
  assert.equal(result.failure.code, "eligible_bot_without_durable_wake");
  assert.equal(result.failure.trace.expectedDueAt, null);
});

test("future canonical holds are not reported as stalls before their deadline", () => {
  const previous = createBotProgressTracker(0);
  const held = observation({ eligibleBot: false, canonicalDueAt: 120_000,
    runtime: { state: "scheduled", generation: 5, dueAt: 120_000, watchdogAt: 180_000, durable: true } });
  assert.equal(advanceBotProgressTracker(previous, held, 90_000).failure, null,
    "a proven durable wake for a future canonical timer is a legitimate long hold");
  assert.equal(advanceBotProgressTracker(previous, { ...held, status: "finished" }, 180_000).failure, null,
    "terminal rooms never fail as timer stalls");
});

test("tracker preserves the original start across three observations and emits finite elapsedMs", () => {
  const startedAt = 1_000;
  const first = advanceBotProgressTracker(createBotProgressTracker(startedAt), observation(), 1_100);
  const second = advanceBotProgressTracker(first.tracker, observation(), 1_700);
  const failed = advanceBotProgressTracker(second.tracker, observation({
    runtime: { state: "failed", lastError: { stage: "dispatch", code: "dispatch_failed" } },
  }), 2_500);
  assert.equal(failed.failure.code, "runtime_failed");
  assert.equal(failed.failure.trace.elapsedMs, 1_500);
  assert.equal(Number.isFinite(failed.failure.trace.elapsedMs), true);
});

test("timer-only canonical checkpoint has no false positive before a durable future wake", () => {
  const previous = createBotProgressTracker(0);
  const timer = observation({ eligibleBot: false, canonicalDueAt: 120_000,
    runtime: { state: "scheduled", generation: 7, dueAt: 120_000, watchdogAt: 180_000, durable: true },
    work: { pendingCount: 1, claimedCount: 0, matchesCurrentAction: false, nextDueAt: 5_000, leaseUntil: null, attempts: 0 },
  });
  const result = advanceBotProgressTracker(previous, timer, 119_999);
  assert.equal(result.failure, null);
  assert.equal(result.success, false);
});

test("timer-only checkpoint fails fast when its canonical wake has no durable obligation", () => {
  const startedAt = 1_000;
  const tracker = createBotProgressTracker(startedAt);
  const lostWake = observation({ eligibleBot: false, canonicalDueAt: 60_000,
    runtime: { state: "idle", generation: 8, dueAt: 2_000, watchdogAt: null, durable: true },
    work: { pendingCount: 2, claimedCount: 0, matchesCurrentAction: false, nextDueAt: 3_000, leaseUntil: null, attempts: 0 },
  });
  const first = advanceBotProgressTracker(tracker, lostWake, 2_000);
  assert.equal(first.failure, null, "allow a bounded observer consistency grace");
  const result = advanceBotProgressTracker(first.tracker, lostWake, 12_001);
  assert.equal(result.failure.code, "timer_without_durable_wake");
  assert.equal(result.failure.trace.expectedDueAt, 60_000,
    "stale Bot work and an idle runtime deadline must not replace the canonical timer due");
});

test("timer checkpoint at its canonical due time remains within the delivery grace", () => {
  const dueAt = 20_000;
  const timerDue = observation({ eligibleBot: false, canonicalDueAt: dueAt,
    runtime: { state: "scheduled", generation: 9, dueAt, watchdogAt: dueAt + 60_000, durable: true },
  });
  const result = advanceBotProgressTracker(createBotProgressTracker(dueAt - 100), timerDue, dueAt);
  assert.equal(result.failure, null);
});

test("overdue timer-only checkpoint fails at canonical due plus ten seconds", () => {
  const dueAt = 20_000;
  const timer = observation({ eligibleBot: false, canonicalDueAt: dueAt,
    runtime: { state: "scheduled", generation: 10, dueAt, watchdogAt: dueAt + 60_000, durable: true },
  });
  const beforeGrace = advanceBotProgressTracker(createBotProgressTracker(dueAt - 100), timer, dueAt + 9_999);
  assert.equal(beforeGrace.failure, null);
  const overdue = advanceBotProgressTracker(beforeGrace.tracker, timer, dueAt + 10_000);
  assert.equal(overdue.failure.code, "timer_past_due");
  assert.equal(overdue.failure.trace.expectedDueAt, dueAt);
});

test("timer revision progress resets the checkpoint and follows the next canonical deadline", () => {
  const dueAt = 10_000;
  const first = observation({ eligibleBot: false, canonicalDueAt: dueAt,
    runtime: { state: "scheduled", generation: 11, dueAt, watchdogAt: 70_000, durable: true },
  });
  const tracker = advanceBotProgressTracker(createBotProgressTracker(1_000), first, 9_000).tracker;
  const progressed = observation({ eligibleBot: false, canonicalDueAt: 30_000, revisionCorrelation: "revision-b", publicEpoch: 3,
    runtime: { state: "scheduled", generation: 12, dueAt: 30_000, watchdogAt: 90_000, durable: true },
  });
  const result = advanceBotProgressTracker(tracker, progressed, 20_000);
  assert.equal(result.progressed, true);
  assert.equal(result.lastProgressAt, 20_000);
  assert.equal(result.failure, null);
});

test("legitimate human waits and terminal rooms are not timer failures", () => {
  const previous = createBotProgressTracker(0);
  const human = observation({ eligibleBot: false, canonicalDueAt: null,
    runtime: { state: "idle", generation: 0, dueAt: null, watchdogAt: null, durable: true },
  });
  assert.equal(advanceBotProgressTracker(previous, human, 180_000).failure, null);
  const terminal = observation({ status: "finished", eligibleBot: false, canonicalDueAt: 1_000,
    runtime: { state: "failed", generation: 1, dueAt: 1_000, durable: true },
  });
  assert.equal(advanceBotProgressTracker(previous, terminal, 180_000).failure, null);
});

test("active lease beyond the 60 second checkpoint deadline is a smoke-budget failure", () => {
  const previous = { ...createBotProgressTracker(0), progressKey: "revision-a|2", lastProgressAt: 0 };
  const running = observation({ runtime: { state: "running", dueAt: null, watchdogAt: 60_000 }, work: { pendingCount: 0, claimedCount: 1, leaseUntil: 60_000 } });
  const result = advanceBotProgressTracker(previous, running, 60_001);
  assert.equal(result.failure.code, "checkpoint_exceeded_smoke_budget");
  assert.notEqual(result.failure.code, "permanent_stall");
});

test("successful smoke checkpoints exit early without waiting for the outer deadline", () => {
  const previous = createBotProgressTracker(0);
  let result = null;
  for (let index = 1; index <= 15; index += 1) {
    result = advanceBotProgressTracker(result?.tracker ?? previous, observation({
      status: "playing", heroComplete: true, publicEpoch: Math.max(4, index),
      revisionCorrelation: `revision-${index}`, runtime: { state: "scheduled", dueAt: index * 100, watchdogAt: null },
      work: { pendingCount: 1, claimedCount: 0, nextDueAt: index * 100 },
    }), index * 100);
  }
  assert.equal(result.success, true);
  assert.equal(result.failure, null);
});

test("observer request timeout fails immediately", () => {
  const result = advanceBotProgressTracker(createBotProgressTracker(0), observation({ requestTimedOut: true }), 50);
  assert.equal(result.failure.code, "observer_request_timeout");
});

test("failure trace is bounded and excludes private hands, roles and tokens", () => {
  const result = advanceBotProgressTracker(createBotProgressTracker(0), observation({
    privateHand: ["secret"], role: "Rebel", token: "secret-token", runtime: { state: "failed", lastError: { stage: "complete", code: "invalid_completion" } },
  }), 10);
  const trace = JSON.stringify(result.failure.trace);
  assert.match(trace, /10000000-0000-4000-8000-000000000001/);
  assert.doesNotMatch(trace, /privateHand|secret|Rebel|role|token/i);
});
