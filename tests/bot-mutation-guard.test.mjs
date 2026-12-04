import assert from "node:assert/strict";
import test from "node:test";
import { botMutationGuardedDatabase, withBotMutationGuard } from "../worker/bot-mutation-guard.ts";

function fixture() {
  let writes = 0;
  const database = {
    prepare(sql) {
      return {
        bind() {
          return {
            async run() { writes += /^\s*(?:UPDATE|INSERT|DELETE)/i.test(sql) ? 1 : 0; return { meta: { changes: 1 } }; },
            async first() { return null; },
          };
        },
      };
    },
  };
  const calls = { writes: () => writes, prepare: 0, finish: 0 };
  const recovery = {
    async prepareMutation() { calls.prepare += 1; },
    async finishMutation() { calls.finish += 1; },
  };
  return { database: botMutationGuardedDatabase(database), calls, recovery };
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
