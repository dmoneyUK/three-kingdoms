import assert from "node:assert/strict";
import test from "node:test";
import { BotProgressAlarm } from "../worker/bot-progress-do.ts";
import {
  createBotProgressRecovery,
  createBotRoomWakeTransport,
  createBotQueueTransport,
  createRoomWakeMessage,
  authoritativeBotActor,
  isBotProgressQueueMessage,
  isBotRoomWakeMessage,
} from "../worker/bot-progress.ts";
import { createBotContinuationEvent } from "../worker/bot-continuation-transport.ts";
import { assertBotQueueAckSafe } from "../worker/bot-driver.ts";

function fakeState() {
  const values = new Map();
  let alarmAt = null;
  return {
    state: {
      storage: {
        async get(key) { return values.get(key); },
        async put(key, value) { values.set(key, value); },
        async delete(key) { return values.delete(key); },
        async setAlarm(value) { alarmAt = value; },
        async deleteAlarm() { alarmAt = null; },
      },
    },
    values,
    get alarmAt() { return alarmAt; },
  };
}

test("D69 room alarm survives a Queue interruption and publishes a redeliverable wake", async () => {
  const fake = fakeState();
  let sends = 0;
  const availableAt = Date.now() + 20_000;
  const queue = {
    async send(message) {
      sends += 1;
      if (sends === 1) throw new Error("queue temporarily unavailable");
      assert.equal(isBotRoomWakeMessage(message), true);
      assert.deepEqual(message, createRoomWakeMessage("ABCDE", availableAt));
    },
  };
  const alarm = new BotProgressAlarm(fake.state, { BOT_CONTINUATIONS: queue });
  const armed = await alarm.fetch(new Request("https://do.invalid/arm", {
    method: "POST", body: JSON.stringify({ roomCode: "ABCDE", availableAt }),
  }));
  assert.equal(armed.status, 200);
  assert.equal(fake.alarmAt, availableAt);
  await assert.rejects(() => alarm.alarm(), /temporarily unavailable/);
  assert.ok(fake.values.has("wake"), "alarm state remains after Queue publish failure");
  await alarm.alarm();
  assert.equal(fake.values.has("wake"), false, "state is deleted only after Queue acceptance");
});

test("room recovery binding is an isolated arm/clear protocol", async () => {
  const calls = [];
  const namespace = {
    idFromName(name) { return `id:${name}`; },
    get(id) {
      return { fetch: async (request) => {
        calls.push({ id, path: new URL(request.url).pathname, body: await request.json() });
        return new Response("ok", { status: 200 });
      } };
    },
  };
  const recovery = createBotProgressRecovery(namespace);
  await recovery.arm("ABCDE", 10_000);
  await recovery.clear("ABCDE");
  assert.deepEqual(calls, [
    { id: "id:ABCDE", path: "/arm", body: { roomCode: "ABCDE", availableAt: 10_000 } },
    { id: "id:ABCDE", path: "/clear", body: { roomCode: "ABCDE" } },
  ]);
});

test("Queue adapter preserves sampled due time and carries only the public event contract", async () => {
  const sent = [];
  const transport = createBotQueueTransport({
    async send(message, options) { sent.push({ message, options }); },
  }, () => 10_000);
  const event = createBotContinuationEvent({
    roomId: "room-1", roomCode: "ABCDE", botId: "bot-1", actionRevision: "r1", decisionId: "d1",
    availableAt: 12_001, pacingKind: "response",
  });
  await transport.publish(event);
  assert.equal(sent[0].options.delaySeconds, 3);
  assert.equal(isBotProgressQueueMessage(sent[0].message), true);
  assert.equal(Object.hasOwn(sent[0].message, "hand"), false);
});

test("room wake Queue adapter preserves a timer-only due time", async () => {
  const sent = [];
  const transport = createBotRoomWakeTransport({
    async send(message, options) { sent.push({ message, options }); },
  }, () => 10_000);
  await transport.publish("ABCDE", 12_001);
  assert.deepEqual(sent, [{
    message: createRoomWakeMessage("ABCDE", 12_001),
    options: { delaySeconds: 3 },
  }]);
});

test("Queue delivery actor is revalidated against the current legal responder", () => {
  assert.equal(authoritativeBotActor(["bot-2", "bot-1"], "bot-2"), "bot-2");
  assert.equal(authoritativeBotActor(["bot-2", "bot-1"], "bot-expired"), "bot-2");
  assert.equal(authoritativeBotActor([], "bot-expired"), null);
});

test("Queue consumer rejects retryable scheduler outcomes instead of acknowledging them", () => {
  assert.doesNotThrow(() => assertBotQueueAckSafe({ retries: 0 }));
  assert.throws(() => assertBotQueueAckSafe({ retries: 1 }), /bot_queue_retry_required/);
});
