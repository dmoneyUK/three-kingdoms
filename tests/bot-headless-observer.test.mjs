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
  assert.equal(advanceBotProgressTracker(previous, { ...held, status: "finished" }, 180_000).failure.code,
    "smoke_ended_before_checkpoints", "an early terminal room ends the bounded smoke with a typed failure");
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

test("legitimate eligible-human waits remain idle while terminal rooms fail before checkpoints", () => {
  const previous = createBotProgressTracker(0);
  const human = observation({ eligibleBot: false, humanEligible: true, canonicalDueAt: null,
    runtime: { state: "idle", generation: 0, dueAt: null, watchdogAt: null, durable: true },
  });
  assert.equal(advanceBotProgressTracker(previous, human, 180_000).failure, null);
  const terminal = observation({ status: "finished", eligibleBot: false, canonicalDueAt: 1_000,
    runtime: { state: "failed", generation: 1, dueAt: 1_000, durable: true },
  });
  assert.equal(advanceBotProgressTracker(previous, terminal, 180_000).failure.code, "smoke_ended_before_checkpoints");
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

test("four-Bot mode fails after one unchanged ten-second no-action/no-wake grace", () => {
  const stalled = observation({ allBotMode: true, eligibleBot: false, humanEligible: false,
    canonicalDueAt: null, canonicalObligationKind: null,
    runtime: { state: "idle", generation: 4, dueAt: null, watchdogAt: null, durable: true },
    work: { pendingCount: 0, claimedCount: 0, matchesCurrentAction: false },
  });
  const first = advanceBotProgressTracker(createBotProgressTracker(0), stalled, 0);
  assert.equal(first.failure, null);
  const before = advanceBotProgressTracker(first.tracker, stalled, 9_999);
  assert.equal(before.failure, null);
  const due = advanceBotProgressTracker(before.tracker, stalled, 10_000);
  assert.equal(due.failure.code, "all_bot_no_action_or_wake");
  assert.equal(due.failure.trace.lastProgressAgeMs, 10_000);
});

test("generation churn does not restart the all-Bot no-owner grace, while mixed human waits need real eligibility", () => {
  const stalled = observation({ allBotMode: true, eligibleBot: false, humanEligible: false,
    runtime: { state: "scheduled", generation: 4, dueAt: null, watchdogAt: null, durable: true },
    canonicalDueAt: null, canonicalObligationKind: null,
  });
  const first = advanceBotProgressTracker(createBotProgressTracker(0), stalled, 0);
  const churned = advanceBotProgressTracker(first.tracker, { ...stalled,
    runtime: { ...stalled.runtime, generation: 5 } }, 9_999);
  assert.equal(churned.failure, null);
  const expired = advanceBotProgressTracker(churned.tracker, { ...stalled,
    runtime: { ...stalled.runtime, generation: 6 } }, 10_000);
  assert.equal(expired.failure.code, "all_bot_no_action_or_wake");

  const actualHuman = observation({ allBotMode: false, eligibleBot: false, humanEligible: true,
    runtime: { state: "idle", generation: 0, dueAt: null, watchdogAt: null, durable: true },
    canonicalDueAt: null, canonicalObligationKind: null,
  });
  assert.equal(advanceBotProgressTracker(createBotProgressTracker(0), actualHuman, 180_000).failure, null);
  const ownerlessMixed = advanceBotProgressTracker(createBotProgressTracker(0),
    { ...actualHuman, humanEligible: false }, 1);
  assert.equal(ownerlessMixed.failure.code, "no_authoritative_owner");
});

test("terminal room ends smoke immediately unless all genuine checkpoints already passed", () => {
  const early = advanceBotProgressTracker(createBotProgressTracker(0), observation({
    status: "finished", allBotMode: true, eligibleBot: false, humanEligible: false,
  }), 1);
  assert.equal(early.failure.code, "smoke_ended_before_checkpoints");

  let complete = createBotProgressTracker(0);
  for (let index = 1; index <= 15; index += 1) {
    complete = advanceBotProgressTracker(complete, observation({ publicEpoch: Math.max(4, index),
      revisionCorrelation: `finished-revision-${index}` }), index).tracker;
  }
  const terminalAfterSuccess = advanceBotProgressTracker(complete, observation({ status: "finished",
    publicEpoch: 4, revisionCorrelation: "finished-revision-15" }), 20);
  assert.equal(terminalAfterSuccess.failure, null);
  assert.equal(terminalAfterSuccess.success, true);
});

test("overall smoke deadline is typed and carries bounded sanitized final progress evidence", () => {
  const first = advanceBotProgressTracker(createBotProgressTracker(0), observation(), 0);
  const latest = observation({ revisionCorrelation: "revision-slow", publicEpoch: 3,
    eligibleBot: false, allBotMode: true, canonicalObligationKind: "turn_end_checkpoint", canonicalDueAt: 200_000,
    humanEligible: false,
    runtime: { state: "scheduled", generation: 11, dueAt: 200_000, watchdogAt: 260_000,
      ticketId: "opaque-ticket", attempt: 2, lastError: { stage: "dispatch", code: "retryable" } },
    work: { status: "pending", pendingCount: 1, claimedCount: 0, matchesCurrentAction: false,
      nextDueAt: 200_000, leaseUntil: null, attempts: 2 },
  });
  const progressing = advanceBotProgressTracker(first.tracker, latest, 130_000);
  assert.equal(progressing.failure, null, "continuous committed progress must not be mislabeled as no-owner stall");
  const timeout = advanceBotProgressTracker(progressing.tracker, { ...latest, overallTimeout: true }, 180_000);
  assert.equal(timeout.failure.code, "smoke_deadline");
  assert.equal(timeout.failure.trace.lastProgressAt, 130_000);
  assert.equal(timeout.failure.trace.lastProgressAgeMs, 50_000);
  assert.equal(timeout.failure.trace.firstPlayingEpoch, 2);
  assert.equal(timeout.failure.trace.lastPlayingEpoch, 3);
  assert.equal(timeout.failure.trace.observedRevisionCount, 2);
  assert.equal(timeout.failure.trace.canonicalObligationKind, "turn_end_checkpoint");
  assert.equal(timeout.failure.trace.runtime.generation, 11);
  assert.equal(timeout.failure.trace.work.status, "pending");
  assert.ok(timeout.failure.trace.transitions.length <= 12);
});

test("overall deadline trace remains bounded and excludes private or raw persisted data", () => {
  const result = advanceBotProgressTracker(createBotProgressTracker(0), observation({
    overallTimeout: true, allBotMode: true, privateHand: ["private-card"], role: "Rebel",
    token: "controller-secret", pending_json: "raw-checkpoint",
    runtime: { state: "failed", lastError: { stage: "dispatch", code: "dispatch_failed", detail: "private-card" } },
  }), 180_000);
  assert.equal(result.failure.code, "smoke_deadline");
  const serialized = JSON.stringify(result.failure.trace);
  assert.doesNotMatch(serialized, /private-card|Rebel|controller-secret|pending_json|raw-checkpoint/i);
  assert.ok(result.failure.trace.transitions.length <= 12);
  assert.ok(result.failure.trace.observedEpochs.length <= 16);
});

test("failure trace is bounded and excludes private hands, roles and tokens", () => {
  const result = advanceBotProgressTracker(createBotProgressTracker(0), observation({
    privateHand: ["secret"], role: "Rebel", token: "secret-token", runtime: { state: "failed", lastError: { stage: "complete", code: "invalid_completion" } },
  }), 10);
  const trace = JSON.stringify(result.failure.trace);
  assert.match(trace, /10000000-0000-4000-8000-000000000001/);
  assert.doesNotMatch(trace, /privateHand|secret|Rebel|role|token/i);
});
