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

const PROFILE = Object.freeze({ local: "local-sustained", hosted: "hosted-integration", fullMatch: "full-match-ad-hoc" });

function hostedObservation(overrides = {}) {
  return observation({
    allBotMode: true,
    humanEligible: false,
    heroComplete: true,
    status: "playing",
    phase: "play",
    eligibleBot: true,
    canonicalObligationKind: "bot_action",
    canonicalDueAt: null,
    runtime: { state: "scheduled", generation: 1, durable: true, dueAt: 30_000, watchdogAt: null, ticketId: "test-ticket", attempt: 0 },
    work: { status: "pending", pendingCount: 1, claimedCount: 0, matchesCurrentAction: true, nextDueAt: 30_000, leaseUntil: null, attempts: 0 },
    ...overrides,
  });
}

function runObservations(profile, samples, startedAt = 0, setupAndStartAt = null) {
  let tracker = createBotProgressTracker(startedAt, profile, { setupAndStartAt });
  let result = null;
  for (const { at, view } of samples) {
    result = advanceBotProgressTracker(tracker, view, at);
    tracker = result.tracker;
  }
  return result;
}

function hostedPrefix({ firstPlayingEpoch = 1, revisionCount = 15, firstRevision = "hosted-revision-1", startAt = 0 } = {}) {
  const samples = [{ at: startAt, view: hostedObservation({ status: "heroes", phase: "heroes", publicEpoch: 0,
    revisionCorrelation: "hero-selection", eligibleBot: false, humanEligible: true, allBotMode: false }) }];
  let at = startAt + 100;
  let revision = 1;
  samples.push({ at, view: hostedObservation({ publicEpoch: firstPlayingEpoch, revisionCorrelation: firstRevision }) });
  revision += 1;
  while (revision <= revisionCount) {
    at += 100;
    samples.push({ at, view: hostedObservation({ publicEpoch: firstPlayingEpoch,
      revisionCorrelation: `hosted-revision-${revision}` }) });
    revision += 1;
  }
  return samples;
}

function hostedReadySamples() {
  const samples = hostedPrefix({ revisionCount: 15 });
  const prior = samples.at(-1).view.revisionCorrelation;
  samples.push({ at: samples.at(-1).at + 100, view: hostedObservation({ publicEpoch: 2,
    phase: "draw", revisionCorrelation: "hosted-revision-16" }) });
  samples.push({ at: samples.at(-1).at + 100, view: hostedObservation({ publicEpoch: 2,
    phase: "play", revisionCorrelation: "hosted-revision-17" }) });
  return { samples, prior };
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

test("H01 four selected heroes and active play do not pass without a real playing-epoch handoff", () => {
  const samples = [0, 1, 2].map((publicEpoch) => ({ at: publicEpoch * 100,
    view: hostedObservation({ status: "heroes", phase: "heroes", publicEpoch,
      revisionCorrelation: `hero-${publicEpoch}`, eligibleBot: false, humanEligible: true, allBotMode: false }) }));
  for (let index = 1; index <= 15; index += 1) samples.push({ at: 500 + index * 100,
    view: hostedObservation({ publicEpoch: 3, revisionCorrelation: `playing-${index}` }) });
  const result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.tracker.heroComplete, true);
  assert.equal(result.tracker.playingSeen, true);
  assert.equal(result.tracker.handoffEpoch, null);
  assert.equal(result.success, false, "lobby/hero epochs and a live play phase cannot substitute for turn handoff");
});

test("H02 epoch zero is only the first playing baseline and nonplaying epochs never prove handoff", () => {
  const samples = [{ at: 0, view: hostedObservation({ publicEpoch: 0, revisionCorrelation: "baseline-0" }) }];
  for (const publicEpoch of [1, 2, 3]) samples.push({ at: publicEpoch * 100,
    view: hostedObservation({ status: "heroes", phase: "heroes", publicEpoch,
      revisionCorrelation: `nonplaying-${publicEpoch}`, eligibleBot: false, humanEligible: true, allBotMode: false }) });
  for (let index = 1; index <= 15; index += 1) samples.push({ at: 500 + index * 100,
    view: hostedObservation({ publicEpoch: 0, revisionCorrelation: `baseline-revision-${index}` }) });
  const result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.tracker.firstPlayingEpoch, 0);
  assert.equal(result.tracker.handoffEpoch, null);
  assert.equal(result.success, false);
});

test("H03 a later epoch with no changed revision or only one successor revision does not pass", () => {
  const samples = hostedPrefix({ revisionCount: 15 });
  const lastRevision = samples.at(-1).view.revisionCorrelation;
  samples.push({ at: samples.at(-1).at + 100, view: hostedObservation({ publicEpoch: 2,
    phase: "draw", revisionCorrelation: lastRevision }) });
  let result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.tracker.handoffEpoch, 2);
  assert.equal(result.tracker.successorRevisions?.size ?? 0, 0, "the epoch-only transition cannot count an unchanged revision");
  assert.equal(result.success, false);

  samples.push({ at: samples.at(-1).at + 100, view: hostedObservation({ publicEpoch: 2,
    phase: "play", revisionCorrelation: "only-successor-revision" }) });
  result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.tracker.successorRevisions?.size, 1);
  assert.equal(result.success, false, "one changed successor revision is insufficient");
  samples.push({ at: samples.at(-1).at + 100, view: hostedObservation({ publicEpoch: 1,
    phase: "play", revisionCorrelation: "backwards-epoch-revision" }) });
  result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.tracker.lastPlayingEpoch, 2, "a backwards playing epoch cannot replace the monotonic high-water mark");
  assert.equal(result.tracker.successorRevisions.size, 1, "a backwards epoch cannot add successor proof");
  assert.equal(result.success, false);
});

test("H04 a real later epoch with draw-to-play revision changes and 15 observed revisions passes immediately", () => {
  const { samples } = hostedReadySamples();
  const timedSamples = samples.map((sample, index) => ({ ...sample,
    view: { ...sample.view, observerRequestDurationMs: index + 10 } }));
  const result = runObservations(PROFILE.hosted, timedSamples, 0, 50);
  assert.equal(result.success, true);
  assert.equal(result.failure, null);
  assert.equal(result.tracker.firstPlayingEpoch, 1);
  assert.equal(result.tracker.handoffEpoch, 2);
  assert.equal(result.tracker.successorRevisions.size, 2);
  assert.equal(result.tracker.successorPlayObserved, true);
  assert.ok(result.tracker.revisions.size >= 15);
  assert.equal(result.tracker.profile, PROFILE.hosted);
  assert.equal(result.phaseTiming.setupAndStartMs, 50);
  assert.equal(result.phaseTiming.postSetupStartToPlayingMs, 50,
    "post-setup start-to-playing subtracts setup on the same startedAt clock origin");
  assert.equal(result.phaseTiming.firstPlayingMs, 100);
  assert.equal(result.phaseTiming.firstHandoffMs, samples.at(-2).at);
  assert.equal(result.phaseTiming.successorProofMs, samples.at(-1).at);
  assert.equal(result.phaseTiming.observerRequestCount, samples.length);
  assert.equal(result.phaseTiming.observerRequestWallMs.samples, samples.length);
  assert.equal(result.phaseTiming.observerRequestWallMs.min, 10);
  assert.equal(result.phaseTiming.observerRequestWallMs.max, samples.length + 9);
  assert.equal(result.phaseTiming.observerRequestWallMs.p95Ms, samples.length + 9);
});

test("D83 start request and observer timing are reported separately as wall time", () => {
  const tracker = createBotProgressTracker(1_000, PROFILE.hosted, { setupAndStartAt: 1_050, startRequestWallMs: 23 });
  assert.deepEqual({ setupAndStartMs: tracker.setupAndStartMs, startRequestWallMs: tracker.startRequestWallMs },
    { setupAndStartMs: 50, startRequestWallMs: 23 });
  const result = advanceBotProgressTracker(tracker, hostedObservation({ observerRequestDurationMs: 7 }), 1_100);
  assert.equal(result.phaseTiming.startRequestWallMs, 23);
  assert.equal(result.phaseTiming.observerRequestCount, 1);
  assert.deepEqual(result.phaseTiming.observerRequestWallMs, {
    samples: 1, min: 7, median: 7, p50Ms: 7, p95Ms: 7, p99Ms: 7, max: 7,
  });
  assert.equal(result.phaseTiming.firstPlayingMs, 100);
  assert.equal(result.phaseTiming.postSetupStartToPlayingMs, 50,
    "the start-response-to-first-Playing duration is separated from setup using the shared monotonic origin");
});

test("H05 runtime failure, ownerless stall and overdue obligation beat nominal hosted success", () => {
  const { samples } = hostedReadySamples();
  const ready = runObservations(PROFILE.hosted, samples).tracker;
  const nominal = hostedObservation({ publicEpoch: 2, revisionCorrelation: "hosted-revision-17" });

  const runtimeFailure = advanceBotProgressTracker(ready, hostedObservation({ ...nominal,
    runtime: { state: "failed", durable: false, lastError: { stage: "dispatch", code: "dispatch_failed" } } }), 2_000);
  assert.equal(runtimeFailure.failure.code, "runtime_failed");
  assert.equal(runtimeFailure.success, false);

  const ownerless = hostedObservation({ ...nominal, eligibleBot: false, humanEligible: false,
    canonicalObligationKind: null, canonicalDueAt: null,
    runtime: { state: "idle", generation: 1, durable: true, dueAt: null, watchdogAt: null },
    work: { status: null, pendingCount: 0, claimedCount: 0, matchesCurrentAction: false },
  });
  const ownerlessTracker = { ...ready, noActionKey: "hosted-revision-17|2", noActionSince: 0 };
  const stalled = advanceBotProgressTracker(ownerlessTracker, ownerless, 10_000);
  assert.equal(stalled.failure.code, "all_bot_no_action_or_wake");
  assert.equal(stalled.success, false);

  const dueAt = 1_000;
  const overdue = advanceBotProgressTracker(ready, hostedObservation({ ...nominal, canonicalDueAt: dueAt,
    runtime: { state: "scheduled", generation: 2, durable: true, dueAt, watchdogAt: null },
  }), dueAt + 10_001);
  assert.equal(overdue.failure.code, "eligible_bot_past_due");
  assert.equal(overdue.success, false);

  const terminalAfterFullProof = advanceBotProgressTracker(ready, hostedObservation({ status: "finished",
    eligibleBot: false, canonicalDueAt: null, canonicalObligationKind: null,
    runtime: { state: "idle", generation: 3, durable: false, dueAt: null, watchdogAt: null },
    work: { status: null, pendingCount: 0, claimedCount: 0, matchesCurrentAction: false },
  }), 2_100);
  assert.equal(terminalAfterFullProof.failure, null);
  assert.equal(terminalAfterFullProof.success, true, "a genuine terminal is accepted only after an earlier full hosted proof");
});

test("H06 durable future holds and authoritative revision progress are not classified as stalls", () => {
  const first = advanceBotProgressTracker(createBotProgressTracker(0, PROFILE.hosted), hostedObservation({
    eligibleBot: false, canonicalObligationKind: "discard_turn_handoff", canonicalDueAt: 50_000,
    runtime: { state: "scheduled", generation: 4, durable: true, dueAt: 50_000, watchdogAt: 110_000 },
    work: { status: null, pendingCount: 0, claimedCount: 0, matchesCurrentAction: false },
  }), 10_000);
  assert.equal(first.failure, null);
  const progressed = advanceBotProgressTracker(first.tracker, hostedObservation({
    eligibleBot: false, canonicalObligationKind: "discard_turn_handoff", canonicalDueAt: 60_000,
    revisionCorrelation: "timer-transition-revision", runtime: { state: "scheduled", generation: 5,
      durable: true, dueAt: 60_000, watchdogAt: 120_000 },
    work: { status: null, pendingCount: 0, claimedCount: 0, matchesCurrentAction: false },
  }), 20_000);
  assert.equal(progressed.progressed, true);
  assert.equal(progressed.failure, null);
});

test("H07 local sustained profile keeps the four-epoch and fifteen-revision gate; full match stays separate", async () => {
  let local = createBotProgressTracker(0);
  assert.equal(local.profile ?? PROFILE.local, PROFILE.local, "existing callers default to the local sustained profile");
  let result = null;
  for (let index = 1; index <= 15; index += 1) {
    result = advanceBotProgressTracker(local, hostedObservation({ publicEpoch: (index - 1) % 4,
      revisionCorrelation: `local-revision-${index}` }), index * 100);
    local = result.tracker;
  }
  assert.equal(local.epochs.size, 4);
  assert.equal(local.revisions.size, 15);
  assert.equal(result.success, true);

  let fullMatch = createBotProgressTracker(0, PROFILE.fullMatch);
  for (let index = 1; index <= 15; index += 1) {
    result = advanceBotProgressTracker(fullMatch, hostedObservation({ publicEpoch: (index - 1) % 4,
      revisionCorrelation: `full-match-revision-${index}` }), index * 100);
    fullMatch = result.tracker;
  }
  assert.equal(result.success, false, "the ad hoc full match cannot use either shortened smoke checkpoint");
});

test("H08 sanitized epoch 1 to 2 draw/play replay uses an explicit synthetic revision prefix", () => {
  // The historic artifact contains only bounded epoch/revision checkpoints,
  // not every poll. This synthetic prefix supplies the 15-revision threshold;
  // this test does not reclassify the historical Actions run as passing.
  const samples = [];
  for (let index = 1; index <= 13; index += 1) samples.push({ at: index * 100,
    view: hostedObservation({ status: "heroes", phase: "heroes", publicEpoch: 0,
      revisionCorrelation: `synthetic-prefix-${index}`, eligibleBot: false, humanEligible: true, allBotMode: false }) });
  const wake = { runtime: { state: "scheduled", generation: 1, durable: true, dueAt: 250_000,
    watchdogAt: null, ticketId: "test-ticket", attempt: 0 },
  work: { status: "pending", pendingCount: 1, claimedCount: 0, matchesCurrentAction: true,
    nextDueAt: 250_000, leaseUntil: null, attempts: 0 } };
  samples.push({ at: 160_000, view: hostedObservation({ ...wake, publicEpoch: 1, revisionCorrelation: "logged-epoch-1" }) });
  samples.push({ at: 166_901, view: hostedObservation({ ...wake, publicEpoch: 2, phase: "draw", revisionCorrelation: "logged-epoch-2-draw" }) });
  samples.push({ at: 175_647, view: hostedObservation({ ...wake, publicEpoch: 2, phase: "play", revisionCorrelation: "logged-epoch-2-play" }) });
  const result = runObservations(PROFILE.hosted, samples);
  assert.equal(result.success, true);
  assert.equal(result.tracker.firstPlayingEpoch, 1);
  assert.equal(result.tracker.handoffEpoch, 2);
  assert.equal(result.tracker.successorRevisions.size, 2);
  assert.equal(result.tracker.successorProofAt, 175_647);
});

test("H09 a final read beyond 180 seconds cannot pass, and timeout evidence stays bounded and private-safe", () => {
  const { samples } = hostedReadySamples();
  const ready = runObservations(PROFILE.hosted, samples);
  assert.equal(ready.success, true, "the hosted checkpoints can pass before the fixed deadline");
  const timeout = advanceBotProgressTracker(ready.tracker, hostedObservation({ overallTimeout: true,
    privateHand: ["hidden-card"], role: "Rebel", token: "controller-secret", pending_json: "private-json",
  }), 180_001);
  assert.equal(timeout.failure.code, "smoke_deadline");
  assert.equal(timeout.success, false);
  assert.equal(timeout.failure.trace.deadlineClassification, "budget_exceeded_with_recent_progress");
  assert.ok(timeout.failure.trace.transitions.length <= 12);
  const serialized = JSON.stringify(timeout.failure.trace);
  assert.doesNotMatch(serialized, /hidden-card|Rebel|controller-secret|private-json|pending_json/i);
});

test("transition diagnostics deduplicate identical polls without elapsed time in the identity key", () => {
  const first = advanceBotProgressTracker(createBotProgressTracker(0), hostedObservation({
    revisionCorrelation: "transition-a", publicEpoch: 1, phase: "draw",
  }), 100);
  const repeat = advanceBotProgressTracker(first.tracker, hostedObservation({
    revisionCorrelation: "transition-a", publicEpoch: 1, phase: "draw",
  }), 200);
  const third = advanceBotProgressTracker(repeat.tracker, hostedObservation({
    revisionCorrelation: "transition-a", publicEpoch: 1, phase: "draw",
  }), 300);
  assert.equal(third.tracker.transitions.length, 1);
  assert.equal(third.tracker.transitions[0].elapsedMs, 100, "the retained transition keeps its original observation timestamp");
  const next = advanceBotProgressTracker(third.tracker, hostedObservation({
    revisionCorrelation: "transition-b", publicEpoch: 1, phase: "play",
  }), 400);
  assert.equal(next.tracker.transitions.length, 2);
  assert.equal(next.tracker.transitions[1].elapsedMs, 400);
});

test("CLI selects hosted smoke explicitly and preserves default local plus full-match separation", async () => {
  const { selectBotHeadlessProfile } = await import("./bot-headless-observer.mjs");
  assert.equal(typeof selectBotHeadlessProfile, "function", "the profile selector is a deterministic pure helper");
  assert.deepEqual(selectBotHeadlessProfile([]), { profile: PROFILE.local, fullMatch: false });
  assert.deepEqual(selectBotHeadlessProfile(["--run"]), { profile: PROFILE.hosted, fullMatch: false });
  assert.deepEqual(selectBotHeadlessProfile(["--run", "--full-match"]), { profile: PROFILE.fullMatch, fullMatch: true });
  assert.deepEqual(selectBotHeadlessProfile(["--full-match"]), { profile: PROFILE.fullMatch, fullMatch: true });
});
