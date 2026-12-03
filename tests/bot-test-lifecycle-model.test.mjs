import assert from "node:assert/strict";
import test from "node:test";
import {
  BOT_TEST_SMOKE_FALLBACK_MS,
  BOT_TEST_STOP_MAX_AGE_MS,
  BOT_TEST_STOP_MAX_ATTEMPTS,
  armBotTestSmokeLifecycle,
  botTestLifecycleCleanupDeadline,
  initialBotTestLifecycle,
  isAuthorizedAllBotTestRoster,
  lifecycleAlarmPurpose,
  lifecycleClosureOutcome,
  lifecycleReadbackVerified,
  mayScheduleBotTestWork,
  normalizeBotTestLifecycle,
  planBotTestLifecycleDrain,
  requestBotTestLifecycleStop,
} from "../worker/bot-test-lifecycle.ts";

const controller = { id: "host", seat: -1, controller_type: "test", is_test_player: 1 };
const fourBots = Array.from({ length: 4 }, (_, seat) => ({ id: `bot-${seat}`, seat, controller_type: "bot", is_test_player: 0 }));
const testRoom = { host_player_id: "host", status: "lobby", test_room: 1 };

test("L01 an authenticated Test Mode room can arm one fixed fallback deadline", () => {
  const armed = armBotTestSmokeLifecycle(initialBotTestLifecycle(), 1_000);
  assert.equal(armed.smokeExpiresAt, 1_000 + BOT_TEST_SMOKE_FALLBACK_MS);
  assert.equal(armBotTestSmokeLifecycle(armed, 2_000), armed, "duplicate start never extends the original expiry");
});

test("L02 the canonical all-Bot controller and roster fail closed on identity or mixed players", () => {
  assert.equal(isAuthorizedAllBotTestRoster(testRoom, [controller, ...fourBots]), true);
  assert.equal(isAuthorizedAllBotTestRoster(testRoom, [...fourBots]), false, "a missing non-seated controller is rejected");
  assert.equal(isAuthorizedAllBotTestRoster(testRoom, [controller, ...fourBots,
    { id: "human", seat: 4, controller_type: "human", is_test_player: 0 }]), false);
});

test("L03 only an incomplete authorized Test Mode lobby may close with fewer than four bots", () => {
  assert.equal(isAuthorizedAllBotTestRoster(testRoom, [controller]), true);
  assert.equal(isAuthorizedAllBotTestRoster({ ...testRoom, test_room: 0 }, [controller]), false);
  assert.equal(isAuthorizedAllBotTestRoster({ ...testRoom, status: "heroes" }, [controller, ...fourBots.slice(0, 3)]), false);
});

test("L04 duplicate stop requests preserve their first durable timestamp", () => {
  const first = requestBotTestLifecycleStop(initialBotTestLifecycle(), 500);
  assert.equal(requestBotTestLifecycleStop(first, 900), first);
  assert.equal(first.stopRequestedAt, 500);
});

test("L05 a persisted stop latch blocks every future work schedule", () => {
  const stopped = requestBotTestLifecycleStop(initialBotTestLifecycle(), 100);
  assert.equal(mayScheduleBotTestWork(stopped), false);
  assert.equal(mayScheduleBotTestWork(undefined), true, "legacy rooms without an opt-in lifecycle keep their runtime behavior");
});

test("L06 the drain waits for active intents, leases, and an unfenced running writer", () => {
  const lifecycle = requestBotTestLifecycleStop(initialBotTestLifecycle(), 1_000);
  assert.deepEqual(planBotTestLifecycleDrain({ now: 2_000, lifecycle, runtimeState: "idle", runtimeWatchdogAt: null,
    activeMutationExpiries: [4_000], roomLeaseUntil: 0, maxWorkLeaseUntil: null, claimedWithoutLease: false }),
  { kind: "wait", wakeAt: 4_000, reason: "intent" });
  assert.deepEqual(planBotTestLifecycleDrain({ now: 2_000, lifecycle, runtimeState: "running", runtimeWatchdogAt: 8_000,
    activeMutationExpiries: [], roomLeaseUntil: 5_000, maxWorkLeaseUntil: null, claimedWithoutLease: false }),
  { kind: "wait", wakeAt: 5_000, reason: "lease" });
  assert.equal(planBotTestLifecycleDrain({ now: 2_000, lifecycle, runtimeState: "running", runtimeWatchdogAt: null,
    activeMutationExpiries: [], roomLeaseUntil: 0, maxWorkLeaseUntil: null, claimedWithoutLease: true }).kind, "failed");
});

test("L07 closed and failed lifecycle states cannot rearm", () => {
  const closed = { ...initialBotTestLifecycle(), closure: "closed", stopRequestedAt: 10 };
  assert.equal(lifecycleAlarmPurpose(closed, 20), "terminal");
  assert.equal(planBotTestLifecycleDrain({ now: 20, lifecycle: closed, runtimeState: "idle", runtimeWatchdogAt: null,
    activeMutationExpiries: [], roomLeaseUntil: 0, maxWorkLeaseUntil: null, claimedWithoutLease: false }).kind, "closed");
  assert.equal(mayScheduleBotTestWork(closed), false);
});

test("L08 legacy v2 Durable Object records normalize to an inert lifecycle", () => {
  assert.deepEqual(normalizeBotTestLifecycle(undefined), initialBotTestLifecycle());
  assert.deepEqual(normalizeBotTestLifecycle({ closure: "malformed", attempt: 999, smokeExpiresAt: "later" }), initialBotTestLifecycle());
});

test("L09 a lifecycle marker distinguishes recovered cancellation from terminal readback", () => {
  assert.equal(lifecycleClosureOutcome("finished", true), "closed");
  assert.equal(lifecycleClosureOutcome("finished", false), "already_terminal");
  assert.equal(lifecycleClosureOutcome("playing", true), "pending");
});

test("L10 natural victory remains terminal without a cancellation marker", () => {
  assert.equal(lifecycleClosureOutcome("finished", false), "already_terminal");
  assert.equal(lifecycleClosureOutcome("finished", true), "closed");
});

test("L11 the fixed deadline is the earliest independent lifecycle obligation", () => {
  const lifecycle = armBotTestSmokeLifecycle(initialBotTestLifecycle(), 1_000);
  assert.equal(lifecycleAlarmPurpose(lifecycle, lifecycle.smokeExpiresAt - 1), "runtime");
  assert.equal(lifecycleAlarmPurpose(lifecycle, lifecycle.smokeExpiresAt), "expire");
});

test("L12 closed readback requires zero work, zero lease, idle runtime, and no alarm", () => {
  const complete = { lifecycleClosure: "closed", roomStatus: "finished", pendingWorkCount: 0,
    claimedWorkCount: 0, leaseActive: false, runtimeIdle: true, alarmActive: false };
  assert.equal(lifecycleReadbackVerified(complete), true);
  for (const change of [{ pendingWorkCount: 1 }, { claimedWorkCount: 1 }, { leaseActive: true },
    { runtimeIdle: false }, { alarmActive: true }]) {
    assert.equal(lifecycleReadbackVerified({ ...complete, ...change }), false);
  }
});

test("L13 closure attempts and total stop age have independent hard bounds", () => {
  const lifecycle = { ...requestBotTestLifecycleStop(initialBotTestLifecycle(), 1_000), attempt: BOT_TEST_STOP_MAX_ATTEMPTS };
  const gate = { now: 2_000, lifecycle, runtimeState: "idle", runtimeWatchdogAt: null,
    activeMutationExpiries: [], roomLeaseUntil: 0, maxWorkLeaseUntil: null, claimedWithoutLease: false };
  assert.equal(planBotTestLifecycleDrain(gate).kind, "failed");
  assert.equal(planBotTestLifecycleDrain({ ...gate, lifecycle: { ...lifecycle, attempt: 0 }, now: 1_000 + BOT_TEST_STOP_MAX_AGE_MS }).kind, "failed");
});

test("L14 cleanup stays inside both the 20-second retry cap and the smoke fallback deadline", () => {
  assert.equal(botTestLifecycleCleanupDeadline(10_000, 12_000), 32_000);
  assert.equal(botTestLifecycleCleanupDeadline(10_000, 205_000), 220_000);
});

test("L15 normal human-plus-three rosters do not qualify for the All-Bot lifecycle", () => {
  const normal = { host_player_id: "human", status: "playing", test_room: 0 };
  const roster = [{ id: "human", seat: 0, controller_type: "human", is_test_player: 0 }, ...fourBots.slice(0, 3)];
  assert.equal(isAuthorizedAllBotTestRoster(normal, roster), false);
});
