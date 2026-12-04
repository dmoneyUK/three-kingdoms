import assert from "node:assert/strict";
import test from "node:test";
import {
  InMemoryBotContinuationTransport,
  BOT_PACING_RANGES_MS,
  botContinuationKey,
  createBotContinuationEvent,
  persistAndPublishBotContinuation,
  queueDelaySeconds,
  sampleBotDelayMs,
} from "../worker/bot-continuation-transport.ts";
import { orderedEligibleBotResponseActorIds } from "../game/bot-response-actors.ts";

const event = (overrides = {}) => createBotContinuationEvent({
  roomId: "room-1",
  roomCode: "ABCDE",
  botId: "bot-1",
  actionRevision: "playing|response|epoch-4",
  decisionId: "decision-1",
  availableAt: 10_000,
  pacingKind: "response",
  ...overrides,
});

function fakeDb(initial = null) {
  const rows = new Map();
  if (initial) rows.set(`${initial.bot_id}:${initial.action_revision}`, { ...initial });
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return {
        bind(...values) {
          statements.push({ sql, values });
          return {
            async run() {
              if (sql.includes("INSERT OR IGNORE INTO bot_work")) {
                const [decisionId, roomId, botId, actionRevision, availableAt] = values;
                const key = `${botId}:${actionRevision}`;
                if (rows.has(key)) return { meta: { changes: 0 } };
                rows.set(key, { decision_id: decisionId, room_id: roomId, bot_id: botId, action_revision: actionRevision, status: "pending", available_at: availableAt });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
            async first() {
              if (!sql.includes("FROM bot_work")) return null;
              const [, botId, actionRevision] = values;
              return rows.get(`${botId}:${actionRevision}`) ?? null;
            },
          };
        },
      };
    },
    rows,
  };
}

test("D62 pacing is sampled once and Queue delay is whole seconds", () => {
  assert.equal(sampleBotDelayMs("draw", () => 0), 1_000, "sub-second draw pacing rounds up instead of becoming an immediate wake");
  assert.deepEqual(BOT_PACING_RANGES_MS.hero_selection, [1_000, 1_000]);
  assert.equal(sampleBotDelayMs("hero_selection", () => 0), 1_000);
  assert.equal(sampleBotDelayMs("hero_selection", () => 0.5), 1_000);
  assert.equal(sampleBotDelayMs("hero_selection", () => 0.999999), 1_000);
  assert.deepEqual(Object.fromEntries(Object.entries(BOT_PACING_RANGES_MS).filter(([kind]) => kind !== "hero_selection")), {
    draw: [300, 800], response: [800, 2_000], card: [1_500, 3_500], skill: [1_500, 4_000],
    peach_rescue: [1_000, 3_000], discard: [1_000, 2_500], end_turn: [800, 1_800],
  }, "all non-hero pacing remains unchanged");
  assert.equal(queueDelaySeconds(10_001, 10_000), 1);
  assert.equal(queueDelaySeconds(10_000, 10_000), 0);
});

test("in-memory transport coalesces duplicate delivery and acknowledges only explicitly", async () => {
  const transport = new InMemoryBotContinuationTransport();
  await transport.publish(event());
  await transport.publish(event({ decisionId: "different-duplicate" }));
  assert.equal(transport.pending().length, 1);
  assert.equal(transport.receiveDue(9_999).length, 0);
  const due = transport.receiveDue(10_000);
  assert.equal(due.length, 1);
  assert.equal(due[0].decisionId, "decision-1", "the durable first decision ID fences duplicate messages");
  assert.equal(transport.acknowledge(due[0]), true);
  assert.equal(transport.pending().length, 0);
  assert.equal(botContinuationKey(due[0]), "room-1:bot-1:playing|response|epoch-4");
});

test("D1 handoff is durable before publish and a publish interruption leaves one retryable row", async () => {
  const db = fakeDb();
  const failing = new InMemoryBotContinuationTransport(() => true);
  await assert.rejects(() => persistAndPublishBotContinuation(db, event(), failing), /bot_continuation_publish_failed/);
  const durable = [...db.rows.values()];
  assert.equal(durable.length, 1);
  assert.equal(durable[0].status, "pending");
  assert.equal(durable[0].available_at, 10_000);

  const transport = new InMemoryBotContinuationTransport();
  const retried = await persistAndPublishBotContinuation(db, event({ decisionId: "resampled-must-not-win", availableAt: 99_000 }), transport);
  assert.equal(retried.status, "published");
  assert.equal(retried.inserted, false);
  assert.equal(retried.event?.decisionId, "decision-1");
  assert.equal(retried.event?.availableAt, 10_000, "retry reuses persisted due time rather than resampling");
});

test("settled Bot work is never republished after a duplicate committed delivery", async () => {
  const db = fakeDb({ decision_id: "decision-1", bot_id: "bot-1", action_revision: "playing|response|epoch-4", status: "consumed", available_at: 10_000 });
  const transport = new InMemoryBotContinuationTransport();
  const result = await persistAndPublishBotContinuation(db, event(), transport);
  assert.deepEqual(result, { status: "already_settled", event: null, inserted: false });
  assert.equal(transport.pending().length, 0);
});

test("multi-actor response candidates follow authoritative priority, not players table order", () => {
  const pending = { kind: "shared_response_window", eligiblePlayerIds: ["bot-2", "bot-1"], priorityPlayerIds: ["bot-2", "bot-1"] };
  const players = [
    { id: "bot-1", alive: true, controller_type: "bot", is_test_player: 0 },
    { id: "bot-2", alive: true, controller_type: "bot", is_test_player: 0 },
  ];
  assert.deepEqual(orderedEligibleBotResponseActorIds(pending, players), ["bot-2", "bot-1"]);
  assert.deepEqual(orderedEligibleBotResponseActorIds(pending, players, new Set(["bot-2"])), ["bot-1"]);
  assert.deepEqual(orderedEligibleBotResponseActorIds({
    kind: "negation_window",
    seatOrderPlayerIds: ["bot-1", "bot-2"],
  }, [...players].reverse()), ["bot-1", "bot-2"]);
});
