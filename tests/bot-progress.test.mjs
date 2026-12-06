import assert from "node:assert/strict";
import test from "node:test";
import { authoritativeBotActor, createBotProgressRecovery, isBotProgressTicket } from "../worker/bot-progress.ts";

const identity = { roomId: "10000000-0000-4000-8000-000000000001", roomCode: "ABCDE" };
const ticket = { version: 2, ...identity, generation: 3, ticketId: "30000000-0000-4000-8000-000000000001" };
const runToken = "40000000-0000-4000-8000-000000000001";

test("D74 queue ticket accepts only the exact versioned public identity contract", () => {
  assert.equal(isBotProgressTicket(ticket), true);
  assert.equal(isBotProgressTicket({ ...ticket, hand: ["hidden"] }), false);
  assert.equal(isBotProgressTicket({ ...ticket, version: 1 }), false);
  assert.equal(authoritativeBotActor(["bot-2", "bot-1"], "bot-2"), "bot-2");
  assert.equal(authoritativeBotActor(["bot-2", "bot-1"], "expired"), "bot-2");
  assert.equal(authoritativeBotActor([], "expired"), null);
});

test("room recovery addresses the Durable Object by immutable room UUID and validates results", async () => {
  const calls = [];
  const namespace = {
    idFromName(name) { return `id:${name}`; },
    get(id) {
      return { fetch: async (request) => {
        calls.push({ id, path: new URL(request.url).pathname, body: await request.json() });
        const path = new URL(request.url).pathname;
        if (path === "/claim") return Response.json({ disposition: "granted", runToken, watchdogAt: 2_000, durable: true });
        if (path === "/complete") return Response.json({ durable: true, status: "scheduled" });
        if (path === "/status") return Response.json({ ...identity, state: "scheduled", generation: 3, dueAt: 2_000,
          ticketId: ticket.ticketId, watchdogAt: null, attempt: 0, lastError: null, hasActionKey: true, mutationIntentCount: 0, durable: true });
        return Response.json({ prepared: true, durable: true });
      } };
    },
  };
  const recovery = createBotProgressRecovery(namespace);
  await recovery.prepareMutation(identity, "50000000-0000-4000-8000-000000000001", 1_500);
  const claimed = await recovery.claim(ticket);
  const completed = await recovery.complete(ticket, runToken, { kind: "idle", reason: "terminal" });
  const status = await recovery.status(identity);
  assert.equal(claimed.disposition, "granted");
  assert.deepEqual(completed, { durable: true, status: "scheduled" });
  assert.equal(status.state, "scheduled");
  assert.ok(calls.every(({ id }) => id === `id:${identity.roomId}`));
  assert.deepEqual(calls.map(({ path }) => path), ["/prepare-mutation", "/claim", "/complete", "/status"]);
});

test("recovery adapter rejects malformed claim and completion responses", async () => {
  const recovery = createBotProgressRecovery({
    idFromName: (name) => name,
    get: () => ({ fetch: async (request) => new URL(request.url).pathname === "/claim"
      ? Response.json({ disposition: "granted", runToken: "bad", watchdogAt: 1, durable: true })
      : Response.json({ durable: "yes", status: "mystery" }) }),
  });
  await assert.rejects(recovery.claim(ticket), /invalid_claim_result/);
  await assert.rejects(recovery.complete(ticket, runToken, { kind: "idle", reason: "terminal" }), /invalid_completion_result/);
});
