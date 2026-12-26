import assert from "node:assert/strict";
import test from "node:test";
import { botMutationGuardedDatabase, withBotMutationGuard } from "../worker/bot-mutation-guard.ts";
import { createRoomReadDispatch } from "../app/api/rooms/room-read-dispatch.ts";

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

function roomReadFixture(result, current = { roomUuid: "uuid-1", protocol: 0 }) {
  const calls = [];
  const queries = [];
  const primitives = { pure: () => null };
  const selector = () => null;
  const context = { schemaCapability: "protocol_aware" };
  const scope = { code: "ABCDE", expectedRoomId: null, credentialHash: "hash", requestedViewerId: null,
    variant: { schemaCapability: "protocol_aware" } };
  const dispatch = createRoomReadDispatch(primitives, async (read, bound, ctx) => {
    calls.push("project");
    assert.equal(read, result);
    assert.equal(bound, selector);
    assert.equal(ctx, context);
    return "projected";
  }, (status) => ({ status }),
    () => ({
      prepare(sql) {
        calls.push("revalidate");
        return {
          bind(...values) {
            queries.push({ sql, values });
            return {
              async first() {
                if (current instanceof Error) throw current;
                return current ? { room_uuid: current.roomUuid, write_protocol: current.protocol, control_room_uuid: current.control ?? null } : null;
              },
            };
          },
        };
      },
    }),
    async function guardLegacy(read, bound, ctx) {
      calls.push("guard");
      assert.equal(read, result);
      assert.equal(bound, selector);
      assert.equal(ctx, context);
      return "legacy";
    });
  const deps = {
    createSelector(value) {
      calls.push("bind");
      assert.equal(value, primitives);
      return selector;
    },
    scope,
    async read(input) {
      calls.push("read");
      if (scope.requestedViewerId === null) {
        assert.deepEqual(input, { ...scope, selection: "implicit", selectActionOwner: selector });
      } else {
        assert.deepEqual(input, { ...scope, selection: "explicit" });
        assert.equal(Object.hasOwn(input, "selectActionOwner"), false);
      }
      if (result instanceof Error) throw result;
      return result;
    },
    context,
  };
  return { calls, queries, dispatch, deps };
}

test("READ-01B terminal results and read errors never enter projection or legacy guard", async () => {
  for (const [result, status] of [
    [{ kind: "missing" }, 404],
    [{ kind: "denied" }, 403],
    [{ kind: "unavailable", reason: "retry_exhausted" }, 503],
    [new Error("private detail"), 503],
  ]) {
    const { calls, dispatch, deps } = roomReadFixture(result);
    assert.deepEqual(await dispatch(deps), { status });
    assert.deepEqual(calls, ["bind", "read"]);
  }
});

test("READ-01B resolved and deferred protected reads project once before any legacy guard", async () => {
  for (const selection of ["resolved", "deferred_auto"]) {
    const { calls, dispatch, deps } = roomReadFixture({ kind: "protected", selection });
    assert.equal(await dispatch(deps), "projected");
    assert.deepEqual(calls, ["bind", "read", "project"]);
  }
});

test("READ-01B explicit empty viewer remains explicit", async () => {
  const { calls, dispatch, deps } = roomReadFixture({ kind: "denied" });
  deps.scope.requestedViewerId = "";
  assert.deepEqual(await dispatch(deps), { status: 403 });
  assert.deepEqual(calls, ["bind", "read"]);
});

test("READ-01B legacy guard requires the same UUID and protocol after revalidation", async () => {
  const result = { kind: "legacy", roomUuid: "uuid-1", protocol: 0 };
  for (const [current, expected, guarded] of [
    [{ roomUuid: "uuid-1", protocol: 0 }, "legacy", true],
    [null, { status: 404 }, false],
    [{ roomUuid: "uuid-2", protocol: 0 }, { status: 404 }, false],
    [{ roomUuid: "uuid-1", protocol: 1 }, { status: 503 }, false],
    [new Error("private detail"), { status: 503 }, false],
  ]) {
    const { calls, dispatch, deps } = roomReadFixture(result, current);
    assert.deepEqual(await dispatch(deps), expected);
    assert.deepEqual(calls, ["bind", "read", "revalidate", ...(guarded ? ["guard"] : [])]);
  }
});

test("READ-01B pre-schema legacy revalidation uses only the trusted capability", async () => {
  const result = { kind: "legacy", roomUuid: "uuid-1", protocol: 0 };
  const { calls, queries, dispatch, deps } = roomReadFixture(result);
  deps.context.schemaCapability = "legacy_only";
  deps.scope.variant.schemaCapability = "legacy_only";
  assert.equal(await dispatch(deps), "legacy");
  assert.deepEqual(calls, ["bind", "read", "revalidate", "guard"]);
  assert.deepEqual(queries, [{ sql: "SELECT id AS room_uuid FROM rooms WHERE id = ? AND code = ?", values: ["uuid-1", "ABCDE"] }]);

  const mismatch = roomReadFixture(result);
  mismatch.deps.scope.variant.schemaCapability = "legacy_only";
  assert.deepEqual(await mismatch.dispatch(mismatch.deps), { status: 503 });
  assert.deepEqual(mismatch.calls, []);

  const missing = roomReadFixture(result, null);
  missing.deps.context.schemaCapability = "legacy_only";
  missing.deps.scope.variant.schemaCapability = "legacy_only";
  assert.deepEqual(await missing.dispatch(missing.deps), { status: 404 });
  assert.deepEqual(missing.calls, ["bind", "read", "revalidate"]);

  const failed = roomReadFixture(result, new Error("schema unavailable"));
  assert.deepEqual(await failed.dispatch(failed.deps), { status: 503 });
  assert.match(failed.queries[0].sql, /write_protocol[\s\S]*canonical_room_control/);
  assert.equal(failed.queries.length, 1, "a protocol-aware failure cannot downgrade");

  const controlled = roomReadFixture(result, { roomUuid: "uuid-1", protocol: 0, control: "uuid-1" });
  assert.deepEqual(await controlled.dispatch(controlled.deps), { status: 503 });
  assert.deepEqual(controlled.calls, ["bind", "read", "revalidate"]);
});

test("READ-01B live dispatch retains only the existing legacy continuation", async () => {
  const { calls, dispatch } = roomReadFixture(null);
  assert.equal(await dispatch({ legacy: async () => "existing" }), "existing");
  assert.deepEqual(calls, []);
});
