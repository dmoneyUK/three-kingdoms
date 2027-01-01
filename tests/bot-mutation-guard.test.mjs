import assert from "node:assert/strict";
import test from "node:test";
import { botMutationGuardedDatabase, createBotD1AccessStats, withBotD1AccessStats, withBotMutationGuard } from "../worker/bot-mutation-guard.ts";

function fixture({ now = () => Date.now(), onWrite = () => {}, uuid = (() => {
  let sequence = 0;
  return () => `mutation-${++sequence}`;
})() } = {}) {
  let writes = 0;
  const database = {
    prepare(sql) {
      return {
        bind() {
          return {
            async run() {
              writes += /^\s*(?:UPDATE|INSERT|DELETE)/i.test(sql) ? 1 : 0;
              await onWrite();
              return { meta: { changes: 1 } };
            },
            async first() { return null; },
          };
        },
      };
    },
  };
  const calls = { writes: () => writes, prepare: 0, finish: 0 };
  const recovery = {
    async prepareMutation(_identity, mutationId, expiresAt) {
      calls.prepare += 1;
      (calls.prepared ??= []).push({ mutationId, expiresAt });
    },
    async finishMutation(_identity, mutationId) {
      calls.finish += 1;
      (calls.finished ??= []).push(mutationId);
    },
  };
  return { database: botMutationGuardedDatabase(database), calls, recovery, now, uuid };
}

test("P03 nested canonical writes in one room share one durable mutation intent", async () => {
  const { database, calls, recovery } = fixture();
  const room = { roomId: "room-1", roomCode: "ABCDE" };
  await withBotMutationGuard(room, recovery, async () => {
    await database.prepare("UPDATE players SET hero = ?").bind().run();
    await withBotMutationGuard(room, recovery, async () => {
      await database.prepare("UPDATE rooms SET status = ?").bind().run();
    });
  });
  assert.equal(calls.writes(), 2);
  assert.equal(calls.prepare, 1);
  assert.equal(calls.finish, 1);
});

test("P03 a nested guard for a different room does not reuse the active room's intent", async () => {
  const { database, calls, recovery } = fixture();
  await withBotMutationGuard({ roomId: "room-1", roomCode: "ABCDE" }, recovery, async () => {
    await withBotMutationGuard({ roomId: "room-2", roomCode: "FGHIJ" }, recovery, async () => {
      await database.prepare("UPDATE players SET hero = ?").bind().run();
    });
  });
  assert.equal(calls.prepare, 1, "the single write belongs only to the inner room guard");
  assert.equal(calls.finish, 1);
  assert.equal(calls.writes(), 1);
});

test("D99 concurrent writes share the in-flight durable intent acquisition", async () => {
  let now = 1_000;
  const { database, calls, recovery, uuid } = fixture({ now: () => now });
  const room = { roomId: "room-1", roomCode: "ABCDE" };
  await withBotMutationGuard(room, recovery, async () => {
    await Promise.all([
      database.prepare("UPDATE players SET hero = ?").bind().run(),
      database.prepare("UPDATE rooms SET status = ?").bind().run(),
    ]);
  }, { now: () => now, uuid });
  assert.equal(calls.writes(), 2);
  assert.equal(calls.prepare, 1);
  assert.equal(calls.finish, 1);
  assert.equal(new Set(calls.prepared.map(({ mutationId }) => mutationId)).size, 1);
});

test("D99 a write renews the intent at the one-second boundary and finishes both intents", async () => {
  let now = 1_000;
  const { database, calls, recovery, uuid } = fixture({
    now: () => now,
    onWrite: async () => { if (calls.writes() === 1) now = 10_000; },
  });
  const room = { roomId: "room-1", roomCode: "ABCDE" };
  await withBotMutationGuard(room, recovery, async () => {
    await database.prepare("UPDATE players SET hero = ?").bind().run();
    await database.prepare("UPDATE rooms SET status = ?").bind().run();
  }, { now: () => now, uuid });
  assert.equal(calls.writes(), 2);
  assert.equal(calls.prepare, 2);
  assert.equal(calls.finish, 2);
  assert.deepEqual(calls.finished, calls.prepared.map(({ mutationId }) => mutationId));
  assert.notEqual(calls.prepared[0].mutationId, calls.prepared[1].mutationId);
  assert.ok(calls.prepared[1].expiresAt > calls.prepared[0].expiresAt);
});

test("D99 a known write completing beyond its intent expiry records one bounded recovery wake", async () => {
  let now = 1_000;
  const { database, calls, recovery, uuid } = fixture({
    now: () => now,
    onWrite: async () => { now = 11_001; },
  });
  const room = { roomId: "room-1", roomCode: "ABCDE" };
  await withBotMutationGuard(room, recovery, async () => {
    await database.prepare("UPDATE rooms SET status = ?").bind().run();
  }, { now: () => now, uuid });
  assert.equal(calls.writes(), 1);
  assert.equal(calls.prepare, 2, "the original intent and one recovery intent are prepared");
  assert.equal(calls.finish, 2, "both intents are durably finished");
  assert.equal(calls.prepared[0].mutationId === calls.prepared[1].mutationId, false);
});

test("D99 read-only requests do not create mutation intents", async () => {
  const { database, calls, recovery, uuid } = fixture();
  await withBotMutationGuard({ roomId: "room-1", roomCode: "ABCDE" }, recovery,
    async () => database.prepare("SELECT status FROM rooms").bind().first(), { uuid });
  assert.equal(calls.prepare, 0);
  assert.equal(calls.finish, 0);
});

function batchFixture({ fail = false } = {}) {
  const events = [];
  const statement = (sql, parameters = []) => ({
    sql,
    parameters,
    bind(...values) { return statement(sql, values); },
  });
  const database = botMutationGuardedDatabase({
    prepare(sql) { return statement(sql); },
    async batch(statements) {
      events.push({ kind: "batch", statements: statements.map(({ sql, parameters }) => ({ sql, parameters })) });
      if (fail) throw new Error("batch failed");
      return statements.map(() => ({ success: true }));
    },
  });
  const recovery = {
    async prepareMutation(_identity, mutationId) { events.push({ kind: "prepare", mutationId }); },
    async finishMutation(_identity, mutationId) { events.push({ kind: "finish", mutationId }); },
  };
  return { database, recovery, events };
}

test("D76 a mixed bound batch acquires and finishes one intent around the raw write", async () => {
  const { database, recovery, events } = batchFixture();
  const stats = createBotD1AccessStats();
  await withBotD1AccessStats(stats, () => withBotMutationGuard(
    { roomId: "room-1", roomCode: "ABCDE" }, recovery,
    () => database.batch([
      database.prepare("SELECT status FROM rooms WHERE id = ?").bind("room-1"),
      database.prepare("UPDATE rooms SET status = ?").bind("ready"),
    ]),
    { uuid: () => "batch-intent" },
  ));
  assert.deepEqual(events, [
    { kind: "prepare", mutationId: "batch-intent" },
    { kind: "batch", statements: [
      { sql: "SELECT status FROM rooms WHERE id = ?", parameters: ["room-1"] },
      { sql: "UPDATE rooms SET status = ?", parameters: ["ready"] },
    ] },
    { kind: "finish", mutationId: "batch-intent" },
  ]);
  assert.deepEqual(stats, {
    roundTrips: 1, readRoundTrips: 0, writeRoundTrips: 1, batchRoundTrips: 1,
    statements: 2, readStatements: 1, writeStatements: 1, unknownStatements: 0,
  });
});

test("D76 a failed bound batch still finishes its acquired intent", async () => {
  const { database, recovery, events } = batchFixture({ fail: true });
  await assert.rejects(withBotMutationGuard(
    { roomId: "room-1", roomCode: "ABCDE" }, recovery,
    () => database.batch([database.prepare("UPDATE rooms SET status = ?").bind("ready")]),
    { uuid: () => "batch-intent" },
  ), /batch failed/);
  assert.deepEqual(events.map(({ kind }) => kind), ["prepare", "batch", "finish"]);
  assert.equal(events[0].mutationId, events[2].mutationId);
});

test("D76 a read-only bound batch creates no mutation intent", async () => {
  const { database, recovery, events } = batchFixture();
  await withBotMutationGuard(
    { roomId: "room-1", roomCode: "ABCDE" }, recovery,
    () => database.batch([database.prepare("SELECT status FROM rooms WHERE id = ?").bind("room-1")]),
  );
  assert.deepEqual(events.map(({ kind }) => kind), ["batch"]);
});
