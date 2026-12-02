import assert from "node:assert/strict";
import test from "node:test";
import { runBoundedPostWriteBotScheduler } from "../worker/postwrite-bot-scheduler.ts";

function outcome(steps, consumed = steps) {
  return {
    roomsConsidered: steps ? 1 : 0,
    roomsLocked: steps ? 1 : 0,
    steps,
    consumed,
    unsupported: 0,
    stale: 0,
    failed: 0,
    retries: 0,
  };
}

test("post-write wake continues consecutive Bot revisions through a fixed pass cap", async () => {
  const calls = [];
  const dispatched = [];
  const scheduler = async (_db, options) => {
    calls.push(options);
    for (let index = 0; index < options.maxStepsPerWakeup; index++) dispatched.push(`decision-${dispatched.length + 1}`);
    return outcome(options.maxStepsPerWakeup);
  };

  const result = await runBoundedPostWriteBotScheduler({}, "AIP01", { wakeSource: "postwrite" }, scheduler);

  assert.deepEqual(calls, [
    { roomCode: "AIP01", maxStepsPerWakeup: 4 },
    { roomCode: "AIP01", maxStepsPerWakeup: 4 },
    { roomCode: "AIP01", maxStepsPerWakeup: 4 },
  ]);
  assert.deepEqual(dispatched, [
    "decision-1", "decision-2", "decision-3", "decision-4",
    "decision-5", "decision-6", "decision-7", "decision-8",
    "decision-9", "decision-10", "decision-11", "decision-12",
  ]);
  assert.equal(result.steps, 12);
  assert.equal(result.consumed, 12);
});

test("a zero-step pass stops without adding another room wake", async () => {
  const calls = [];
  const committed = [];
  let nextDecision = 1;
  const scheduler = async (_db, options) => {
    calls.push(options);
    const decision = nextDecision <= 3 ? `decision-${nextDecision++}` : null;
    if (decision) committed.push(decision);
    return outcome(decision ? 1 : 0);
  };

  const first = await runBoundedPostWriteBotScheduler({}, "AIP01", { wakeSource: "postwrite" }, scheduler);
  assert.equal(first.steps, 3);
  assert.equal(calls.length, 3, "the fixed pass cap is reached without an unbounded loop");
  const second = await runBoundedPostWriteBotScheduler({}, "AIP01", { wakeSource: "postwrite" }, scheduler);
  assert.equal(second.steps, 0);
  assert.equal(calls.length, 4, "a zero-step room wake stops immediately");
  assert.ok(calls.every(({ roomCode, maxStepsPerWakeup }) => roomCode === "AIP01" && maxStepsPerWakeup === 4));
  assert.deepEqual(committed, ["decision-1", "decision-2", "decision-3"],
    "only durable room-scoped Bot decisions are dispatched");
});
