import assert from "node:assert/strict";
import test from "node:test";
import { BOT_PROGRESS_PROFILES } from "./bot-headless-observer.mjs";
import { runFourBotHeadless } from "./api/four-bot-headless-integration.mjs";

const roomId = "11111111-1111-4111-8111-111111111111";

function createdRoomReplies({ failFirstBot = false, failStart = false, cleanupResponses = [] } = {}) {
  const calls = [];
  let addedBots = 0;
  let cleanupAttempts = 0;
  const postRequest = async (action, body = {}) => {
    calls.push({ action, body });
    if (action === "create") return { status: 201, data: { token: "secret-test-token", room: { code: "ABCDE" } } };
    if (action === "enable_all_bot_test_mode") return { status: 200,
      data: { roomId, room: { isTestController: true, players: [] } } };
    if (action === "add_bot") {
      if (failFirstBot) return { status: 500, data: { error: "fixture failure" } };
      addedBots += 1;
      return addedBots <= 4 ? { status: 201, data: {} } : { status: 409, data: {} };
    }
    if (action === "configure_test_hands") return { status: 200, data: {} };
    if (action === "start" && failStart) return { status: 500, data: { error: "fixture failure" } };
    if (action === "start") throw new Error("This harness contract test must fail before any gameplay observation.");
    if (action === "stop_all_bot_test") {
      cleanupAttempts += 1;
      const response = cleanupResponses[cleanupAttempts - 1] ?? {
        status: 200,
        data: { roomId, closure: "closed", runtimeIdle: true, pendingWorkCount: 0,
          claimedWorkCount: 0, leaseActive: false, alarmCleared: true },
      };
      return response;
    }
    throw new Error(`Unexpected harness request: ${action}`);
  };
  return { calls, postRequest, get cleanupAttempts() { return cleanupAttempts; } };
}

test("L14 setup failure after enable still closes the exact authorized room", async () => {
  const harness = createdRoomReplies({ failFirstBot: true });
  await assert.rejects(runFourBotHeadless({ profile: BOT_PROGRESS_PROFILES.LOCAL_SUSTAINED,
    deadlineMs: 1_000, postRequest: harness.postRequest }), /Bot 1 admission failed/);
  const cleanup = harness.calls.at(-1);
  assert.equal(cleanup.action, "stop_all_bot_test");
  assert.deepEqual(cleanup.body, { code: "ABCDE", token: "secret-test-token", roomId });
  assert.equal(harness.cleanupAttempts, 1);
});

test("L13 bounded cleanup retry failures remain explicit and retain the primary smoke failure", async () => {
  const harness = createdRoomReplies({ failStart: true, cleanupResponses: [
    { status: 202, data: { roomId, closure: "pending", runtimeIdle: false, pendingWorkCount: 0,
      claimedWorkCount: 0, leaseActive: false } },
    { status: 503, data: { roomId, closure: "failed", runtimeIdle: false, pendingWorkCount: 0,
      claimedWorkCount: 0, leaseActive: true } },
  ] });
  const logged = [];
  const originalError = console.error;
  console.error = (...values) => logged.push(values.join(" "));
  try {
    await assert.rejects(runFourBotHeadless({ profile: BOT_PROGRESS_PROFILES.HOSTED_INTEGRATION,
      deadlineMs: 1_000, postRequest: harness.postRequest }), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.match(error.message, /canonical all-Bot start failed/);
      assert.match(error.message, /Test Mode room closure failed/);
      return true;
    });
  } finally {
    console.error = originalError;
  }
  assert.equal(harness.cleanupAttempts, 2, "pending close is retried once, then explicit failure is surfaced");
  assert.equal(harness.calls.at(-1).body.roomId, roomId);
  const cleanupLog = logged.map((line) => JSON.parse(line)).find((entry) => entry.event === "bot_smoke_cleanup");
  assert.deepEqual(cleanupLog?.closureEvidence, {
    roomId, closure: "failed", httpStatus: 503, transportTimedOut: false, runtimeIdle: false, pendingWorkCount: 0,
    claimedWorkCount: 0, leaseActive: true, alarmCleared: null,
  }, "the failure log reports only actual closure fields and preserves unavailable Alarm proof as null");
  assert.equal(JSON.stringify(cleanupLog).includes("secret-test-token"), false);
});
