import assert from "node:assert/strict";
import test from "node:test";
import { BotProgressAlarm } from "../worker/bot-progress-do.ts";
import { canonicalPendingTimerDescriptor } from "../worker/bot-obligation.ts";
import { canonicalRoomStamp, canonicalTimerCheckpointRef } from "../worker/bot-obligation-proof.ts";
import { withBotMutationGuard, botMutationGuardedDatabase } from "../worker/bot-mutation-guard.ts";

const roomId = "10000000-0000-4000-8000-000000000001";
const actorA = "20000000-0000-4000-8000-000000000001";
const actorB = "20000000-0000-4000-8000-000000000002";
const roomCode = "ABCDE";
const storageKey = "bot-progress.runtime.v2";
const id = (n) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rejectedSend = (message = "Queue rejected") => Object.assign(new Error(message), { code: "QUEUE_SEND_REJECTED" });
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

function setup({ start = 1_000, roomStatus = "playing", pending = null, send, issueDiagnosticsEnabled = "true",
  testLifecycleRoom = false, roomLeaseUntil = 0 } = {}) {
  let now = start;
  let nextId = 10;
  let alarmAt = null;
  let storageWrites = 0;
  let roomMissing = false;
  let databaseReadFailure = false;
  let recoveryLease = { room_lease_until: roomLeaseUntil, work_lease_until: 0 };
  const values = new Map();
  const sent = [];
  const work = new Map();
  let beforeProbe = null;
  let runtimeRef = null;
  let failNextStatePut = false;
  const room = { id: roomId, code: roomCode, status: roomStatus, phase: "play", turn_epoch: 1, turn_seat: 0, pending_json: pending,
    ...(testLifecycleRoom ? { host_player_id: actorA, log_json: null, test_room: 1 } : {}) };
  const lifecyclePlayers = testLifecycleRoom ? [
    { id: actorA, seat: -1, controller_type: "test", is_test_player: 1 },
    ...Array.from({ length: 4 }, (_, seat) => ({ id: id(100 + seat), seat, controller_type: "bot", is_test_player: 0 })),
  ] : [];
  const storage = {
    async get(key) { return values.get(key); },
    async put(key, value) {
      storageWrites += 1;
      if (key === storageKey && failNextStatePut) { failNextStatePut = false; throw new Error("injected_state_persist_failure"); }
      values.set(key, structuredClone(value));
    },
    async delete(key) { storageWrites += 1; return values.delete(key); },
    async setAlarm(value) { storageWrites += 1; alarmAt = value; },
    async deleteAlarm() { storageWrites += 1; alarmAt = null; },
    async getAlarm() { return alarmAt; },
  };
  const DB = {
    prepare(sql) {
      let params = [];
      return {
        bind(...values_) { params = values_; return this; },
        async first() {
          if (databaseReadFailure) throw new Error("injected_d1_unavailable");
          if (/FROM rooms WHERE id = \?/.test(sql)) {
            const result = !roomMissing && room.id === params[0] ? structuredClone(room) : null;
            if (beforeProbe) { const hook = beforeProbe; beforeProbe = null; await hook(runtimeRef); }
            return result;
          }
          if (/SELECT\s+SUM\(CASE WHEN status = 'pending' THEN 1 ELSE 0 END\)/.test(sql)) {
            const rows = [...work.values()].filter((row) => row.room_id === params[0]);
            const claimed = rows.filter((row) => row.status === "claimed");
            const workLeaseUntil = claimed.map((row) => row.lease_until).filter(Number.isSafeInteger);
            return { pending_count: rows.filter((row) => row.status === "pending").length,
              claimed_count: claimed.length, max_work_lease_until: workLeaseUntil.length ? Math.max(...workLeaseUntil) : null,
              claimed_without_lease: claimed.some((row) => row.lease_until === null) ? 1 : 0 };
          }
          if (/SELECT lease_token, lease_until FROM bot_room_scheduler/.test(sql)) {
            return { lease_token: null, lease_until: recoveryLease.room_lease_until };
          }
          if (/SELECT 1 AS present FROM game_audit WHERE room_id = \? AND event_key = \?/.test(sql)) return null;
          if (/SELECT\s+\(SELECT lease_until FROM bot_room_scheduler/.test(sql)) return structuredClone(recoveryLease);
          if (/SELECT COUNT\(\*\) AS count FROM bot_work/.test(sql)) {
            return { count: [...work.values()].filter((row) => row.room_id === params[0] && ["pending", "claimed"].includes(row.status)).length };
          }
          if (/FROM bot_work WHERE decision_id = \? AND room_id = \?/.test(sql)) {
            const row = work.get(params[0]);
            return row?.room_id === params[1] ? structuredClone(row) : null;
          }
          if (/FROM bot_work WHERE room_id = \? AND bot_id = \? AND action_revision = \?/.test(sql)) {
            const row = [...work.values()].find((candidate) => candidate.room_id === params[0]
              && candidate.bot_id === params[1] && candidate.action_revision === params[2]);
            return row ? structuredClone(row) : null;
          }
          if (/SELECT lease_until FROM bot_room_scheduler/.test(sql)) return { lease_until: 0 };
          return null;
        },
        async all() {
          if (/FROM players WHERE room_id = \? ORDER BY seat, id/.test(sql)) return { results: structuredClone(lifecyclePlayers) };
          return { results: [] };
        },
      };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) {
        const row = await statement.first();
        results.push({ results: row === null || row === undefined ? [] : [row] });
      }
      return results;
    },
  };
  const queue = {
    async send(ticket) {
      sent.push(structuredClone(ticket));
      if (send) await send(ticket, sent.length);
    },
  };
  const state = { storage };
  const createDurable = () => new BotProgressAlarm(state, { DB, BOT_CONTINUATIONS: queue, BOT_ISSUE_DIAGNOSTICS_ENABLED: issueDiagnosticsEnabled }, {
    now: () => now,
    uuid: () => id(nextId++),
  });
  let durable = createDurable();
  const request = async (path, body = {}) => durable.fetch(new Request(`https://do.invalid${path}`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ roomId, roomCode, ...body }),
  }));
  const issue = async () => {
    const mutationId = id(nextId++);
    const prepared = await request("/prepare-mutation", { mutationId, expiresAt: now + 10_000 });
    assert.equal(prepared.status, 200);
    const finished = await request("/finish-mutation", { mutationId });
    assert.equal(finished.status, 200);
    await durable.alarm();
    assert.equal(sent.length > 0, true, "a due DO alarm must publish its single ticket");
    return sent.at(-1);
  };
  const claim = async (ticket) => {
    const response = await request("/claim", ticket);
    return { response, body: await response.json() };
  };
  const observationFor = async (ticket, result, fenceOverride) => {
    let obligation = result.successorObservation?.obligation;
    if (!obligation) {
      if (result.kind === "committed_or_stale") {
        if (result.next.kind === "bot") obligation = { kind: "bot_action", actorId: result.next.actionKey.actorId,
          actionRevision: result.next.actionKey.revision, pacingKind: "card" };
        else if (result.next.kind === "reconcile") obligation = { kind: "bot_action", actorId: actorA,
          actionRevision: "test-reconcile-revision", pacingKind: "card" };
        else if (result.next.kind === "timer" && result.next.timerKind === "immediate_checkpoint") {
          obligation = { kind: "immediate_checkpoint", checkpointKind: "turn_end_checkpoint",
            checkpointRef: result.next.checkpointIdentity };
        } else if (result.next.kind === "timer") {
          const parsed = canonicalPendingTimerDescriptor(room.pending_json);
          const timerKind = parsed?.timerKind ?? result.next.timerKind ?? "response";
          const checkpointRef = result.next.timerIdentity ?? (parsed?.timerKind === timerKind
            ? parsed.identity ?? await canonicalTimerCheckpointRef(room.pending_json ?? "null", timerKind)
            : await canonicalTimerCheckpointRef(room.pending_json ?? "null", timerKind));
          obligation = { kind: "timer", timerKind, checkpointRef,
            dueAt: parsed?.timerKind === timerKind ? parsed.dueAt : result.next.dueAt };
        } else if (result.next.reason === "human") obligation = { kind: "human_action", actorId: actorA,
          actionRevision: "test-human-revision" };
        else obligation = { kind: "terminal" };
      } else if (result.kind === "idle") {
        obligation = result.reason === "human" ? { kind: "human_action", actorId: actorA, actionRevision: "test-human-revision" }
          : result.reason === "terminal" ? { kind: "terminal" } : { kind: "missing" };
      } else if (result.kind === "failed" && result.stage === "reconcile") obligation = { kind: "invalid", code: result.code };
      else if (result.kind === "deferred") {
        const parsed = canonicalPendingTimerDescriptor(room.pending_json);
        obligation = parsed ? { kind: "timer", timerKind: parsed.timerKind,
          checkpointRef: parsed.identity ?? await canonicalTimerCheckpointRef(room.pending_json ?? "null", parsed.timerKind),
          dueAt: parsed.dueAt } : { kind: "bot_action", actorId: actorA,
          actionRevision: "test-deferred-revision", pacingKind: "card" };
      }
    }
    const status = await (await request("/status")).json();
    const successorFence = fenceOverride ?? result.successorObservation?.successorFence
      ?? result.successorFence ?? { mutationVersion: status.mutationVersion, generation: ticket.generation };
    return { successorFence, obligation, roomStamp: await canonicalRoomStamp(room) };
  };
  const complete = async (ticket, runToken, result, { legacyUnfenced = false, omitObligation = false } = {}) => {
    let proposal = result;
    const snapshotDerived = result.kind === "committed_or_stale" || result.kind === "idle"
      || result.kind === "deferred" || result.kind === "failed" && result.stage === "reconcile";
    if (!legacyUnfenced && snapshotDerived && !result.successorObservation && !omitObligation) {
      const successorObservation = await observationFor(ticket, result);
      proposal = { ...result, successorObservation };
      if (result.kind === "committed_or_stale" && result.next.kind === "timer"
        && result.next.timerKind !== "immediate_checkpoint" && result.next.timerIdentity === undefined
        && successorObservation.obligation.kind === "timer"
        && successorObservation.obligation.timerKind === result.next.timerKind) {
        proposal.next = { ...result.next, timerIdentity: successorObservation.obligation.checkpointRef };
      }
    }
    const response = await request("/complete", { ...ticket, runToken, result: proposal });
    const body = await response.json();
    return { response, body };
  };
  const seedWork = (row) => work.set(row.decision_id, { attempts: 0, lease_until: null, ...row });
  const runtime = {
    get durable() { return durable; }, reload() { durable = createDurable(); }, request, issue, claim, complete, room, work, seedWork, values, sent,
    get now() { return now; }, setNow(value) { now = value; },
    get alarmAt() { return alarmAt; },
    setAlarmAt(value) { alarmAt = value; },
    get storageWrites() { return storageWrites; },
    id: () => id(nextId++),
    setBeforeProbe(hook) { beforeProbe = hook; },
    setRoomMissing(value = true) { roomMissing = value; },
    setDatabaseReadFailure(value = true) { databaseReadFailure = value; },
    setRecoveryLease(value) { recoveryLease = structuredClone(value); },
    observe: (ticket, result, fenceOverride) => observationFor(ticket, result, fenceOverride),
    failNextStatePut() { failNextStatePut = true; },
  };
  runtimeRef = runtime;
  return runtime;
}

function nextBot(runtime, { actor = actorA, revision = "rev-2", dueAt = runtime.now + 500 } = {}) {
  const decisionId = runtime.id();
  runtime.seedWork({ decision_id: decisionId, room_id: roomId, bot_id: actor, action_revision: revision,
    status: "pending", available_at: dueAt, lease_until: null });
  return { kind: "bot", actionKey: { roomId, actorId: actor, revision }, decisionId, dueAt };
}

async function claimedTicket(runtime) {
  const ticket = await runtime.issue();
  const claim = await runtime.claim(ticket);
  assert.equal(claim.response.status, 200);
  assert.equal(claim.body.disposition, "granted");
  return { ticket, runToken: claim.body.runToken };
}

test("R01 authenticated mutation leaves a durable first-Bot ticket and its successor", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const completedId = runtime.id();
  runtime.seedWork({ decision_id: completedId, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "consumed", available_at: runtime.now });
  const next = nextBot(runtime);
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId: completedId, next });
  assert.equal(result.body.durable, true);
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.alarmAt, next.dueAt);
  assert.equal(runtime.values.get(storageKey).actionKey.actorId, actorA);
});

test("R02 malformed identity and ticket inputs cannot create an alarm", async () => {
  const runtime = setup();
  const badIdentity = await runtime.durable.fetch(new Request("https://do.invalid/prepare-mutation", {
    method: "POST", body: JSON.stringify({ roomId: "not-a-room", roomCode, mutationId: id(1), expiresAt: runtime.now + 1_000 }),
  }));
  const badTicket = await runtime.request("/claim", { version: 1, roomId, roomCode, generation: 1, ticketId: id(2) });
  assert.equal(badIdentity.status, 400);
  assert.equal((await badTicket.json()).durable, false);
  assert.equal(runtime.values.has(storageKey), false);
  assert.equal(runtime.alarmAt, null);
});

test("R03 a no-Bot room can remain idle without a Durable Object dependency", async () => {
  const runtime = setup({ roomStatus: "lobby" });
  const observed = await runtime.request("/status");
  assert.equal(observed.status, 200);
  assert.equal((await observed.json()).state, "idle");
  assert.equal(runtime.values.has(storageKey), false);
  assert.equal(runtime.sent.length, 0);
});

test("R04 early tickets retain the canonical due time without incrementing attempts", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const deferred = await runtime.complete(ticket, runToken, { kind: "deferred", reason: "early", until: runtime.now + 4_000 });
  assert.equal(deferred.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).attempt, 0);
  assert.equal(runtime.alarmAt, runtime.now + 4_000);
  runtime.setNow(runtime.now + 1_000);
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 1, "early wake must not send another ticket");
});

test("R05 duplicate active claims grant one run token only", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  const first = await runtime.claim(ticket);
  const duplicate = await runtime.claim(ticket);
  assert.equal(first.body.disposition, "granted");
  assert.equal(duplicate.body.disposition, "covered");
  assert.equal(duplicate.body.durable, true);
  assert.equal(runtime.values.get(storageKey).runToken, first.body.runToken);
});

test("R06 stale completion cannot replace a newer generation's running ticket", async () => {
  const runtime = setup();
  const oldTicket = await runtime.issue();
  const oldClaim = await runtime.claim(oldTicket);
  runtime.setNow(runtime.now + 60_001);
  await runtime.durable.alarm();
  await runtime.durable.alarm();
  const nextTicket = runtime.sent.at(-1);
  assert.ok(nextTicket.generation > oldTicket.generation);
  const nextClaim = await runtime.claim(nextTicket);
  assert.equal(nextClaim.body.disposition, "granted");
  const stale = await runtime.complete(oldTicket, oldClaim.body.runToken, { kind: "idle", reason: "human" });
  assert.equal(stale.body.durable, true);
  const state = runtime.values.get(storageKey);
  assert.equal(state.ticketId, nextTicket.ticketId);
  assert.equal(state.runToken, nextClaim.body.runToken);
  assert.equal(state.state, "running");
});

test("R07 later obligations cannot postpone an earlier durable alarm", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const later = nextBot(runtime, { dueAt: runtime.now + 8_000 });
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: later });
  assert.equal(result.body.durable, true);
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 3_000 });
  assert.equal(runtime.alarmAt, runtime.now + 3_000, "the earliest intent deadline owns the next alarm");
});

test("R08 a successful Queue send retains the same issued ticket and watchdog", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  assert.deepEqual(runtime.sent[0], ticket);
  const stored = runtime.values.get(storageKey);
  assert.equal(stored.state, "issued");
  assert.equal(stored.ticketId, ticket.ticketId);
  assert.equal(runtime.alarmAt, stored.watchdogAt);
  assert.equal(stored.lastSendOutcome, "accepted");
  assert.equal(stored.issuedAt, runtime.now);
  assert.equal(stored.lastPublishAcceptedAt, runtime.now);
  assert.equal(stored.finalClaimDeadline, null);
});

test("R09 a rejected Queue send preserves its ticket for bounded watchdog retry", async () => {
  let rejectFirst = true;
  const runtime = setup({ send: async () => { if (rejectFirst) { rejectFirst = false; throw rejectedSend("queue send rejected"); } } });
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  await runtime.request("/finish-mutation", { mutationId });
  const firstAlarm = runtime.durable.alarm();
  await firstAlarm;
  const first = runtime.values.get(storageKey);
  assert.equal(first.state, "issued");
  assert.equal(first.transportAttempts, 1);
  assert.equal(runtime.alarmAt, runtime.now + 2_000);
  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 2);
  assert.equal(runtime.sent[0].ticketId, runtime.sent[1].ticketId);
  assert.equal(runtime.values.get(storageKey).state, "issued");
});

test("D100-A mutation completion and expiry never accelerate an issued ticket", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  const first = runtime.values.get(storageKey);
  const originalWatchdog = first.watchdogAt;
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 5_000 });
  await runtime.request("/finish-mutation", { mutationId });
  assert.equal(runtime.values.get(storageKey).watchdogAt, originalWatchdog);
  assert.equal(runtime.alarmAt, originalWatchdog);
  assert.equal(runtime.values.get(storageKey).transportAttempts, 1);

  const expiringMutation = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId: expiringMutation, expiresAt: runtime.now + 5_000 });
  runtime.setNow(runtime.now + 5_000);
  await runtime.durable.alarm();
  const afterExpiry = runtime.values.get(storageKey);
  assert.equal(afterExpiry.state, "issued");
  assert.equal(afterExpiry.ticketId, ticket.ticketId);
  assert.equal(afterExpiry.transportAttempts, 1, "an intent expiry wake does not spend a Queue send attempt");
  assert.equal(afterExpiry.watchdogAt, originalWatchdog);
  assert.equal(runtime.sent.length, 1);
});

test("D100-A third accepted publish keeps one ticket claimable for the final 60-second grace", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  for (let send = 2; send <= 3; send += 1) {
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
    assert.equal(runtime.sent.length, send);
  }
  const waiting = runtime.values.get(storageKey);
  assert.equal(waiting.state, "issued");
  assert.equal(waiting.ticketId, ticket.ticketId);
  assert.equal(waiting.transportAttempts, 3);
  assert.equal(waiting.finalClaimDeadline, runtime.now + 60_000);
  assert.equal(runtime.alarmAt, waiting.finalClaimDeadline);
  const eventRecords = runtime.values.get("bot-progress.issue-diagnostics.v1")?.records.map(({ record }) => record) ?? [];
  assert.ok(eventRecords.some((record) => record.stage === "queue_published" && record.sendOutcome === "accepted"
    && record.sendAttemptOrdinal === 3 && record.sendAttemptPossibleAt === waiting.sendAttemptPossibleAt
    && record.sendReceiptCurrentAttempt === true));
  assert.ok(eventRecords.some((record) => record.stage === "final_claim_grace" && record.critical === true));
  assert.equal(JSON.stringify(eventRecords).includes(roomId), false, "persisted delivery diagnostics contain no raw room UUID");
  assert.equal(JSON.stringify(eventRecords).includes(ticket.ticketId), false, "persisted delivery diagnostics contain no raw ticket UUID");

  runtime.setNow(waiting.finalClaimDeadline - 1);
  const lateClaim = await runtime.claim(ticket);
  assert.equal(lateClaim.body.disposition, "granted", "the exact current ticket remains claimable throughout final grace");
  const running = runtime.values.get(storageKey);
  assert.equal(running.state, "running");
  assert.equal(running.issuedAt, null);
  assert.equal(running.finalClaimDeadline, null);
});

test("D100-A three unknown sends time out as queue_claim and keep a critical diagnostic", async () => {
  const runtime = setup({ send: async () => { throw new Error("ambiguous send outcome"); } });
  const ticket = await runtime.issue();
  for (let send = 2; send <= 3; send += 1) {
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
    assert.equal(runtime.sent.length, send);
  }
  const waiting = runtime.values.get(storageKey);
  assert.equal(waiting.state, "issued");
  assert.equal(waiting.lastSendOutcome, "unknown");
  assert.equal(waiting.lastPublishAcceptedAt, null);
  assert.equal(waiting.finalClaimDeadline, runtime.now + 60_000);
  runtime.setNow(waiting.finalClaimDeadline);
  await runtime.durable.alarm();
  const failed = runtime.values.get(storageKey);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.lastError, { stage: "queue_claim", code: "claim_timeout" });
  assert.equal(failed.ticketId, null);
  const eventRecords = runtime.values.get("bot-progress.issue-diagnostics.v1")?.records.map(({ record }) => record) ?? [];
  assert.ok(eventRecords.some((record) => record.errorCode === "claim_timeout" && record.critical === true));
  assert.equal(failed.generation, ticket.generation);
});

test("D100-A a later send rejection preserves an earlier accepted publish grace", async () => {
  let sends = 0;
  const runtime = setup({ send: async () => { sends += 1; if (sends > 1) throw rejectedSend(); } });
  const ticket = await runtime.issue();
  const acceptedAt = runtime.values.get(storageKey).lastPublishAcceptedAt;
  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  const waiting = runtime.values.get(storageKey);
  assert.equal(waiting.state, "issued");
  assert.equal(waiting.ticketId, ticket.ticketId);
  assert.equal(waiting.lastSendOutcome, "rejected");
  assert.equal(waiting.lastPublishAcceptedAt, acceptedAt);
  assert.equal(waiting.finalClaimDeadline, acceptedAt + 60_000);
  runtime.setNow(waiting.finalClaimDeadline - 1);
  assert.equal((await runtime.claim(ticket)).body.disposition, "granted");
});

test("D100-A a late older send receipt cannot replace the newer attempt outcome or watchdog", async () => {
  const firstReceipt = deferred();
  const firstSendStarted = deferred();
  const runtime = setup({ send: async (_ticket, ordinal) => {
    if (ordinal === 1) { firstSendStarted.resolve(); return firstReceipt.promise; }
    throw rejectedSend();
  } });
  const firstAlarm = runtime.issue();
  await firstSendStarted.promise;
  assert.equal(runtime.sent.length, 1);
  const firstAttempt = runtime.values.get(storageKey);
  assert.equal(firstAttempt.sendAttemptOrdinal, 1);
  assert.equal(firstAttempt.sendAttemptPossibleAt, runtime.now);

  runtime.setNow(firstAttempt.watchdogAt);
  await runtime.durable.alarm();
  const newerAttempt = runtime.values.get(storageKey);
  assert.equal(newerAttempt.sendAttemptOrdinal, 2);
  assert.equal(newerAttempt.lastSendOutcome, "rejected");
  const newerWatchdog = newerAttempt.watchdogAt;
  const newerPossibleAt = newerAttempt.sendAttemptPossibleAt;

  firstReceipt.resolve();
  await firstAlarm;
  const afterLateReceipt = runtime.values.get(storageKey);
  assert.equal(afterLateReceipt.sendAttemptOrdinal, 2);
  assert.equal(afterLateReceipt.sendAttemptPossibleAt, newerPossibleAt);
  assert.equal(afterLateReceipt.lastSendOutcome, "rejected");
  assert.deepEqual(afterLateReceipt.lastError, { stage: "queue_send", code: "queue_send_failed" });
  assert.equal(afterLateReceipt.watchdogAt, newerWatchdog);
  assert.equal(runtime.alarmAt, newerWatchdog);
});

test("D100-A a late older rejection cannot replace a newer accepted receipt", async () => {
  const firstReceipt = deferred();
  const firstSendStarted = deferred();
  const runtime = setup({ send: async (_ticket, ordinal) => {
    if (ordinal === 1) { firstSendStarted.resolve(); return firstReceipt.promise; }
  } });
  const firstAlarm = runtime.issue();
  await firstSendStarted.promise;
  const issued = runtime.values.get(storageKey);
  runtime.setNow(issued.watchdogAt);
  await runtime.durable.alarm();
  const newer = runtime.values.get(storageKey);
  assert.equal(newer.sendAttemptOrdinal, 2);
  assert.equal(newer.lastSendOutcome, "accepted");
  const newerWatchdog = newer.watchdogAt;

  firstReceipt.reject(rejectedSend("late attempt one rejection"));
  await firstAlarm;
  const afterLateReceipt = runtime.values.get(storageKey);
  assert.equal(afterLateReceipt.sendAttemptOrdinal, 2);
  assert.equal(afterLateReceipt.lastSendOutcome, "accepted");
  assert.equal(afterLateReceipt.watchdogAt, newerWatchdog);
  assert.equal(runtime.alarmAt, newerWatchdog);
  assert.equal(afterLateReceipt.lastError, null);
});

test("D100-A attempt one remains claimable after attempts two and three reject across reload", async () => {
  for (const lateOutcome of ["accepted", "unknown"]) {
    const firstReceipt = deferred();
    const firstSendStarted = deferred();
    const runtime = setup({ send: async (_ticket, ordinal) => {
      if (ordinal === 1) { firstSendStarted.resolve(); return firstReceipt.promise; }
      throw rejectedSend(`attempt ${ordinal} definitely rejected`);
    } });
    const firstAlarm = runtime.issue();
    await firstSendStarted.promise;
    const ticket = runtime.sent[0];
    let issued = runtime.values.get(storageKey);
    assert.equal(issued.sendAttempts?.[0]?.status, "pending");

    runtime.setNow(issued.watchdogAt);
    await runtime.durable.alarm();
    issued = runtime.values.get(storageKey);
    assert.equal(issued.sendAttemptOrdinal, 2);
    assert.equal(issued.sendAttempts?.[0]?.status, "pending");
    assert.equal(issued.sendAttempts?.[1]?.status, "rejected");

    runtime.reload();
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
    issued = runtime.values.get(storageKey);
    assert.equal(issued.sendAttemptOrdinal, 3);
    assert.equal(issued.sendAttempts?.[0]?.status, "pending", "the unresolved first send survives durable reload");
    assert.equal(issued.sendAttempts?.[1]?.status, "rejected");
    assert.equal(issued.sendAttempts?.[2]?.status, "rejected");
    assert.equal(issued.state, "issued");
    assert.equal(issued.ticketId, ticket.ticketId);
    assert.equal(runtime.sent.length, 3, "the final grace does not send a fourth message");
    assert.ok(issued.finalClaimDeadline > runtime.now, "an unresolved send starts a bounded final grace at the third rejection");

    runtime.setNow(runtime.now + 1_000);
    if (lateOutcome === "accepted") firstReceipt.resolve();
    else firstReceipt.reject(new Error("late attempt one result was ambiguous"));
    await firstAlarm;
    issued = runtime.values.get(storageKey);
    assert.equal(issued.state, "issued");
    assert.equal(issued.ticketId, ticket.ticketId);
    assert.equal(issued.sendAttemptOrdinal, 3, "an older receipt never replaces the current ordinal");
    assert.equal(issued.sendAttempts?.[0]?.status, lateOutcome);
    assert.equal(issued.lastSendOutcome, "rejected", "an older receipt never replaces the current disposition");
    assert.ok(issued.finalClaimDeadline >= runtime.now + 60_000,
      "late possible completion moves grace to at least sixty seconds after its completion");
    assert.equal(runtime.sent.length, 3);
    runtime.setNow(issued.finalClaimDeadline - 1);
    assert.equal((await runtime.claim(ticket)).body.disposition, "granted",
      "the exact same ticket remains claimable after a delayed accepted/ambiguous receipt");
  }
});

test("D100-A three definite rejections terminate without a delivery grace", async () => {
  const runtime = setup({ send: async (_ticket, ordinal) => { throw rejectedSend(`attempt ${ordinal} rejected`); } });
  await runtime.issue();
  for (let ordinal = 2; ordinal <= 3; ordinal += 1) {
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
  }
  const failed = runtime.values.get(storageKey);
  assert.equal(runtime.sent.length, 3);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.lastError, { stage: "queue_send", code: "transport_exhausted" });
  assert.equal(failed.finalClaimDeadline, null);
});

test("D100-A a forever-pending old send cannot rearm the persisted final-claim grace", async () => {
  const firstReceipt = deferred();
  const firstSendStarted = deferred();
  const runtime = setup({ send: async (_ticket, ordinal) => {
    if (ordinal === 1) { firstSendStarted.resolve(); return firstReceipt.promise; }
    throw rejectedSend(`attempt ${ordinal} rejected`);
  } });
  const firstPublish = runtime.issue();
  await firstSendStarted.promise;
  const ticket = runtime.sent[0];

  for (let ordinal = 2; ordinal <= 3; ordinal += 1) {
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
    assert.equal(runtime.sent.length, ordinal);
  }

  const armed = runtime.values.get(storageKey);
  assert.equal(armed.state, "issued");
  assert.equal(armed.ticketId, ticket.ticketId);
  assert.equal(armed.sendAttempts?.[0]?.status, "pending");
  assert.deepEqual(armed.sendAttempts?.slice(1).map(({ status }) => status), ["rejected", "rejected"]);
  assert.equal(armed.transportAttempts, 3);
  const finalDeadline = armed.finalClaimDeadline;
  assert.ok(Number.isSafeInteger(finalDeadline) && finalDeadline > runtime.now);

  for (let reread = 0; reread < 3; reread += 1) {
    runtime.reload();
    runtime.setNow(finalDeadline - 1);
    await runtime.durable.alarm();
    const waiting = runtime.values.get(storageKey);
    assert.equal(waiting.state, "issued");
    assert.equal(waiting.ticketId, ticket.ticketId);
    assert.equal(waiting.finalClaimDeadline, finalDeadline,
      "a durable reload and early alarm cannot extend the one armed grace");
    assert.equal(runtime.alarmAt, finalDeadline);
    assert.equal(runtime.sent.length, 3, "final grace never sends a fourth Queue message");
  }

  runtime.setNow(finalDeadline);
  await runtime.durable.alarm();
  const failed = runtime.values.get(storageKey);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.lastError, { stage: "queue_claim", code: "claim_timeout" });
  assert.equal(failed.ticketId, null);
  assert.equal(failed.watchdogAt, null);
  assert.equal(runtime.alarmAt, null);
  assert.equal(runtime.sent.length, 3);

  firstReceipt.resolve();
  await firstPublish;
  assert.equal(runtime.values.get(storageKey).state, "failed",
    "a Queue promise that resolves after terminal timeout cannot resurrect the retired ticket");
});

test("D100-A late third-send accepted or ambiguous receipt extends an armed final grace", async () => {
  for (const lateOutcome of ["accepted", "unknown"]) {
    const thirdReceipt = deferred();
    const thirdSendStarted = deferred();
    const runtime = setup({ send: async (_ticket, ordinal) => {
      if (ordinal === 3) {
        thirdSendStarted.resolve();
        return thirdReceipt.promise;
      }
    } });
    await runtime.issue();
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
    runtime.setNow(runtime.alarmAt);
    const thirdSend = runtime.durable.alarm();
    await thirdSendStarted.promise;
    const ticket = runtime.sent.at(-1);
    const thirdWatchdog = runtime.values.get(storageKey).watchdogAt;

    runtime.setNow(thirdWatchdog);
    await runtime.durable.alarm();
    const armed = runtime.values.get(storageKey);
    const previouslyArmedDeadline = armed.finalClaimDeadline;
    assert.equal(armed.state, "issued");
    assert.equal(armed.ticketId, ticket.ticketId);
    assert.equal(armed.sendAttemptOrdinal, 3);
    assert.equal(runtime.sent.length, 3, "arming final grace never publishes a fourth send");

    runtime.setNow(previouslyArmedDeadline - 9_000);
    const mutationId = runtime.id();
    const intentExpiry = previouslyArmedDeadline + 1_000;
    const prepared = await runtime.request("/prepare-mutation", { mutationId, expiresAt: intentExpiry });
    assert.equal(prepared.status, 200, "the in-flight ticket retains a valid mutation wake");

    runtime.setNow(previouslyArmedDeadline - 1);
    if (lateOutcome === "accepted") thirdReceipt.resolve();
    else thirdReceipt.reject(new Error("third send result is ambiguous"));
    await thirdSend;

    const completedAt = runtime.now;
    const afterReceipt = runtime.values.get(storageKey);
    const extendedDeadline = Math.max(previouslyArmedDeadline, completedAt + 60_000);
    assert.equal(afterReceipt.sendAttempts?.[2]?.status, lateOutcome);
    assert.equal(afterReceipt.sendAttempts?.[2]?.completedAt, completedAt);
    assert.equal(afterReceipt.lastSendOutcome, lateOutcome,
      "the accepted or ambiguous current receipt remains the current disposition");
    assert.equal(afterReceipt.finalClaimDeadline, extendedDeadline,
      "a newly completed possible publish grants a full bounded grace from completion");
    assert.equal(afterReceipt.watchdogAt, extendedDeadline,
      "the new deadline retains any later valid mutation expiry");
    assert.equal(runtime.alarmAt, intentExpiry,
      "the independent mutation-intent wake remains scheduled before the extended deadline");
    assert.equal(runtime.sent.length, 3);

    runtime.setNow(previouslyArmedDeadline + 1);
    const deferredClaim = await runtime.claim(ticket);
    assert.equal(deferredClaim.body.disposition, "deferred");
    assert.equal(deferredClaim.body.dueAt, intentExpiry);
    assert.equal(runtime.values.get(storageKey).finalClaimDeadline, extendedDeadline,
      "the formerly armed deadline cannot terminate while the new grace is valid");

    runtime.setNow(intentExpiry);
    await runtime.durable.alarm();
    assert.equal(runtime.values.get(storageKey).finalClaimDeadline, extendedDeadline);
    assert.equal(runtime.sent.length, 3, "the intent expiry wake does not republish the ticket");
    runtime.setNow(intentExpiry + 1);
    const granted = await runtime.claim(ticket);
    assert.equal(granted.body.disposition, "granted",
      "the same ticket remains claimable past the old deadline inside the extended grace");
    assert.equal(runtime.values.get(storageKey).state, "running");
    assert.equal(runtime.sent.length, 3);
  }
});

test("D100-A a slow ambiguous old send moves final grace to its completion time without a fourth send", async () => {
  const firstReceipt = deferred();
  const firstSendStarted = deferred();
  const runtime = setup({ send: async (_ticket, ordinal) => {
    if (ordinal === 1) { firstSendStarted.resolve(); return firstReceipt.promise; }
  } });
  const firstAlarm = runtime.issue();
  await firstSendStarted.promise;
  const ticket = runtime.sent[0];
  runtime.setNow(runtime.values.get(storageKey).watchdogAt);
  await runtime.durable.alarm();
  runtime.setNow(runtime.values.get(storageKey).watchdogAt);
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 3);
  let issued = runtime.values.get(storageKey);
  assert.equal(issued.sendAttemptOrdinal, 3);
  assert.equal(issued.lastSendOutcome, "accepted");
  const initialFinalDeadline = issued.finalClaimDeadline;

  runtime.setNow(initialFinalDeadline + 1);
  firstReceipt.reject(new Error("ambiguous first publish completed late"));
  await firstAlarm;
  const lateReceiptAt = runtime.now;
  issued = runtime.values.get(storageKey);
  assert.equal(issued.sendAttemptOrdinal, 3, "old receipt does not replace the latest send ordinal");
  assert.equal(issued.lastSendOutcome, "accepted", "old ambiguous receipt does not replace the latest outcome");
  assert.equal(issued.watchdogAt, lateReceiptAt + 60_000,
    "an older possible receipt advances only the still-issued ticket's bounded final grace");
  assert.equal(issued.lastPossiblePublishAt, lateReceiptAt, "ambiguous completion time is retained monotonically");

  await runtime.durable.alarm();
  const waiting = runtime.values.get(storageKey);
  assert.equal(waiting.state, "issued", "final claim grace cannot terminate before the latest possible completion time");
  assert.equal(waiting.ticketId, ticket.ticketId);
  assert.equal(waiting.transportAttempts, 3);
  assert.equal(waiting.finalClaimDeadline, lateReceiptAt + 60_000);
  assert.equal(waiting.watchdogAt, waiting.finalClaimDeadline);
  assert.equal(runtime.sent.length, 3, "the bounded final grace never sends a fourth Queue message");
});

test("D100-A legacy issued records retain their ticket and get one conservative final grace", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  const legacy = runtime.values.get(storageKey);
  legacy.transportAttempts = 3;
  delete legacy.sendAttemptOrdinal;
  delete legacy.sendAttemptPossibleAt;
  delete legacy.lastSendOutcome;
  delete legacy.lastPossiblePublishAt;
  delete legacy.lastPublishAcceptedAt;
  delete legacy.finalClaimDeadline;
  legacy.watchdogAt = runtime.now;
  runtime.values.set(storageKey, legacy);

  await runtime.durable.alarm();
  const normalized = runtime.values.get(storageKey);
  assert.equal(normalized.state, "issued");
  assert.equal(normalized.ticketId, ticket.ticketId);
  assert.equal(normalized.transportAttempts, 3);
  assert.equal(normalized.sendAttemptOrdinal, 3);
  assert.equal(normalized.lastSendOutcome, "unknown");
  assert.equal(normalized.finalClaimDeadline, runtime.now + 60_000);
  assert.equal(runtime.sent.length, 1, "legacy normalization does not publish a fourth message");
});

test("R10 accepted send with lost response reuses one idempotent ticket", async () => {
  let sends = 0;
  const runtime = setup({ send: async () => { sends += 1; if (sends === 1) throw new Error("accepted but response was lost"); } });
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  await runtime.request("/finish-mutation", { mutationId });
  await runtime.durable.alarm();
  const ticketId = runtime.sent[0].ticketId;
  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  assert.equal(runtime.sent[0].ticketId, ticketId);
  assert.equal(runtime.sent[1].ticketId, ticketId);
  const first = await runtime.claim(runtime.sent[0]);
  const duplicate = await runtime.claim(runtime.sent[1]);
  assert.equal(first.body.disposition, "granted");
  assert.equal(duplicate.body.disposition, "covered");
});

test("R11 crash after claim is recovered only after both D1 leases expire", async () => {
  const runtime = setup();
  const { ticket } = await claimedTicket(runtime);
  runtime.setNow(runtime.now + 60_001);
  await runtime.durable.alarm();
  await runtime.durable.alarm();
  const stored = runtime.values.get(storageKey);
  assert.equal(stored.state, "issued");
  assert.ok(stored.generation > ticket.generation);
  assert.equal(runtime.sent.length, 2);
});

test("R12 crash after canonical commit does not reuse a consumed work key", async () => {
  const runtime = setup();
  const { ticket } = await claimedTicket(runtime);
  const committedId = runtime.id();
  runtime.seedWork({ decision_id: committedId, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "consumed", available_at: runtime.now });
  runtime.room.pending_json = null;
  runtime.setNow(runtime.now + 60_001);
  await runtime.durable.alarm();
  await runtime.durable.alarm();
  const stored = runtime.values.get(storageKey);
  assert.equal(stored.state, "issued");
  assert.notEqual(stored.ticketId, ticket.ticketId);
  assert.equal(runtime.work.get(committedId).status, "consumed");
});

test("R13 persisted completion makes a redelivered old ticket safe to acknowledge", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const done = runtime.id();
  runtime.seedWork({ decision_id: done, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "consumed", available_at: runtime.now });
  const next = nextBot(runtime);
  await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId: done, next });
  const redelivery = await runtime.claim(ticket);
  assert.equal(redelivery.body.disposition, "covered");
  assert.equal(redelivery.body.durable, true);
});

test("R14 room lease contention schedules at the actual lease expiry", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const until = runtime.now + 18_000;
  await runtime.complete(ticket, runToken, { kind: "deferred", reason: "room_lease", until });
  assert.equal(runtime.values.get(storageKey).state, "scheduled");
  assert.equal(runtime.alarmAt, until);
  assert.equal(runtime.values.get(storageKey).attempt, 0);
});

test("R15 work lease contention does not consume a dispatch attempt", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const until = runtime.now + 21_000;
  await runtime.complete(ticket, runToken, { kind: "deferred", reason: "work_lease", until });
  assert.equal(runtime.values.get(storageKey).attempt, 0);
  assert.equal(runtime.alarmAt, until);
});

test("D101-A valid room/work lease deferrals at a human boundary do not spend idle-conflict recovery", async () => {
  for (const reason of ["room_lease", "work_lease"]) {
    const runtime = setup();
    const { ticket, runToken } = await claimedTicket(runtime);
    const until = runtime.now + 12_000;
    const deferred = { kind: "deferred", reason, until };
    const observation = await runtime.observe(ticket, deferred);
    const result = await runtime.complete(ticket, runToken, {
      ...deferred,
      successorObservation: { ...observation, obligation: {
        kind: "human_action", actorId: actorA, actionRevision: "human-boundary-rev",
      } },
    });
    assert.equal(result.body.durable, true, `${reason}: ${JSON.stringify(result.body)}`);
    assert.equal(result.body.status, "scheduled");
    const state = runtime.values.get(storageKey);
    assert.equal(state.attempt, 0);
    assert.deepEqual(state.successorRecovery, { consecutive: 0, recheckUsed: false });
    assert.equal(runtime.alarmAt, until);
  }
});

test("R16 an expired run token cannot claim a fresh run or erase its successor", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  const expiredClaim = await runtime.claim(ticket);
  runtime.setNow(runtime.now + 60_001);
  await runtime.durable.alarm();
  await runtime.durable.alarm();
  const successor = runtime.sent.at(-1);
  const oldCompletion = await runtime.complete(ticket, expiredClaim.body.runToken, { kind: "idle", reason: "terminal" });
  assert.equal(oldCompletion.body.durable, true);
  assert.equal(runtime.values.get(storageKey).ticketId, successor.ticketId);
  assert.equal(runtime.values.get(storageKey).state, "issued");
});

test("R17 first and second actual failures use the persisted one-second and five-second retry times", async () => {
  const runtime = setup();
  const first = await claimedTicket(runtime);
  const decisionId = runtime.id();
  const row = { decision_id: decisionId, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "pending", attempts: 1, available_at: runtime.now + 1_000 };
  runtime.seedWork(row);
  const firstFailure = await runtime.complete(first.ticket, first.runToken, {
    kind: "retryable_error", stage: "dispatch", code: "dispatch_failed", decisionId, retryAt: row.available_at,
  });
  assert.equal(firstFailure.body.status, "retry_scheduled");
  assert.equal(runtime.alarmAt, row.available_at);
  runtime.setNow(row.available_at);
  await runtime.durable.alarm();
  const second = await runtime.claim(runtime.sent.at(-1));
  assert.equal(second.body.disposition, "granted");
  row.attempts = 2;
  row.available_at = runtime.now + 5_000;
  runtime.work.set(decisionId, { ...row });
  const secondFailure = await runtime.complete(runtime.sent.at(-1), second.body.runToken, {
    kind: "retryable_error", stage: "dispatch", code: "dispatch_failed", decisionId, retryAt: row.available_at,
  });
  assert.equal(secondFailure.body.status, "retry_scheduled");
  assert.equal(runtime.alarmAt, row.available_at);
});

test("R18 third actual failure is explicit FAILED with no further alarm", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  runtime.values.get(storageKey).attempt = 2;
  const decisionId = runtime.id();
  runtime.seedWork({ decision_id: decisionId, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "failed", attempts: 3, available_at: runtime.now });
  const failure = await runtime.complete(ticket, runToken, { kind: "failed", stage: "dispatch", code: "dispatch_failed", decisionId });
  assert.equal(failure.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "dispatch_failed");
  assert.equal(runtime.alarmAt, null);
});

test("D99.5 R1 terminal prior Work is proof for successor-only recovery, never an action retry", async () => {
  for (const status of ["consumed", "stale", "waiting_for_human"]) {
    const runtime = setup();
    const { ticket, runToken } = await claimedTicket(runtime);
    const decisionId = runtime.id();
    const row = { decision_id: decisionId, room_id: roomId, bot_id: actorA, action_revision: "prior-" + status,
      status, attempts: 1, available_at: runtime.now };
    runtime.seedWork(row);
    runtime.values.get(storageKey).actionKey = { roomId, actorId: actorA, revision: row.action_revision, decisionId, dueAt: runtime.now };

    const recovered = await runtime.complete(ticket, runToken, { kind: "retryable_error", stage: "reconcile",
      code: "d1_unavailable", retryAt: runtime.now + 1_000, decisionId, completedDecisionId: decisionId });
    assert.equal(recovered.body.status, "scheduled", status + ": " + JSON.stringify(recovered.body));
    assert.equal(runtime.values.get(storageKey).actionKey, null, status + ": old action identity is retired");
    assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "prior_work_terminal");
    assert.equal(runtime.alarmAt, runtime.now + 1_000);
    assert.deepEqual(runtime.work.get(decisionId), { lease_until: null, ...row }, status + ": predecessor Work is immutable");

    const writesBeforeDuplicate = runtime.storageWrites;
    const duplicate = await runtime.complete(ticket, runToken, { kind: "retryable_error", stage: "reconcile",
      code: "d1_unavailable", retryAt: runtime.now + 1_000, decisionId, completedDecisionId: decisionId });
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(runtime.storageWrites, writesBeforeDuplicate, status + ": duplicate completion cannot create a second wake");
    assert.equal(runtime.alarmAt, runtime.now + 1_000);
  }
});

test("D99.5 R1 requires exact terminal Work proof or matching current action identity", async () => {
  const explicitProof = setup();
  const { ticket, runToken } = await claimedTicket(explicitProof);
  const consumedId = explicitProof.id();
  explicitProof.seedWork({ decision_id: consumedId, room_id: roomId, bot_id: actorA,
    action_revision: "explicit-prior", status: "consumed", available_at: explicitProof.now });
  const accepted = await explicitProof.complete(ticket, runToken, { kind: "retryable_error", stage: "reconcile",
    code: "d1_unavailable", retryAt: explicitProof.now + 1_000, completedDecisionId: consumedId });
  assert.equal(accepted.body.status, "scheduled", "explicit proof permits recovery when no action key remains");

  const mismatchedExplicitProof = setup();
  const mismatchedExplicitGrant = await claimedTicket(mismatchedExplicitProof);
  const unrelatedConsumedId = mismatchedExplicitProof.id();
  mismatchedExplicitProof.seedWork({ decision_id: unrelatedConsumedId, room_id: roomId, bot_id: actorA,
    action_revision: "completed-revision", status: "consumed", available_at: mismatchedExplicitProof.now });
  mismatchedExplicitProof.values.get(storageKey).actionKey = { roomId, actorId: actorA, revision: "different-revision",
    decisionId: unrelatedConsumedId, dueAt: mismatchedExplicitProof.now };
  const mismatchedExplicitResult = await mismatchedExplicitProof.complete(mismatchedExplicitGrant.ticket,
    mismatchedExplicitGrant.runToken, { kind: "retryable_error", stage: "reconcile", code: "d1_unavailable",
      retryAt: mismatchedExplicitProof.now + 1_000, completedDecisionId: unrelatedConsumedId });
  assert.equal(mismatchedExplicitResult.body.status, "failed",
    "explicit terminal proof must still match the active action key actor, revision and decision");
  assert.equal(mismatchedExplicitProof.alarmAt, null);

  const uncorrelated = setup();
  const other = await claimedTicket(uncorrelated);
  const terminalId = uncorrelated.id();
  uncorrelated.seedWork({ decision_id: terminalId, room_id: roomId, bot_id: actorA,
    action_revision: "terminal-but-unrelated", status: "consumed", available_at: uncorrelated.now });
  const rejected = await uncorrelated.complete(other.ticket, other.runToken, { kind: "retryable_error",
    stage: "reconcile", code: "d1_unavailable", retryAt: uncorrelated.now + 1_000, decisionId: terminalId });
  assert.equal(rejected.body.status, "failed", "an unrelated historical row cannot wake the room");
  assert.equal(uncorrelated.values.get(storageKey).lastError.code, "invalid_completion");
  assert.equal(uncorrelated.alarmAt, null);

  const mismatched = setup();
  const mismatch = await claimedTicket(mismatched);
  const mismatchId = mismatched.id();
  mismatched.seedWork({ decision_id: mismatchId, room_id: roomId, bot_id: actorA,
    action_revision: "actual-revision", status: "stale", available_at: mismatched.now });
  mismatched.values.get(storageKey).actionKey = { roomId, actorId: actorA, revision: "other-revision",
    decisionId: mismatchId, dueAt: mismatched.now };
  const mismatchResult = await mismatched.complete(mismatch.ticket, mismatch.runToken, { kind: "retryable_error",
    stage: "reconcile", code: "d1_unavailable", retryAt: mismatched.now + 1_000, decisionId: mismatchId });
  assert.equal(mismatchResult.body.status, "failed", "the room action key must match exact actor and revision");

  for (const status of ["failed", "unsupported"]) {
    const failedProof = setup();
    const failedGrant = await claimedTicket(failedProof);
    const failedId = failedProof.id();
    failedProof.seedWork({ decision_id: failedId, room_id: roomId, bot_id: actorA,
      action_revision: "failed-prior-" + status, status, attempts: 3, available_at: failedProof.now });
    const failedResult = await failedProof.complete(failedGrant.ticket, failedGrant.runToken, { kind: "retryable_error",
      stage: "reconcile", code: "d1_unavailable", retryAt: failedProof.now + 1_000, completedDecisionId: failedId });
    assert.equal(failedResult.body.status, "failed", status + " Work is never valid completion proof");
  }

  const otherRoomProof = setup();
  const otherRoomGrant = await claimedTicket(otherRoomProof);
  const foreignId = otherRoomProof.id();
  otherRoomProof.seedWork({ decision_id: foreignId, room_id: "10000000-0000-4000-8000-000000000099", bot_id: actorA,
    action_revision: "foreign-prior", status: "consumed", available_at: otherRoomProof.now });
  const foreignResult = await otherRoomProof.complete(otherRoomGrant.ticket, otherRoomGrant.runToken, {
    kind: "retryable_error", stage: "reconcile", code: "d1_unavailable", retryAt: otherRoomProof.now + 1_000,
    completedDecisionId: foreignId,
  });
  assert.equal(foreignResult.body.status, "failed", "a terminal Work row from another room cannot authorize a recovery wake");
});

test("R19 Queue transport exhaustion records a typed failure and stops retrying", async () => {
  const runtime = setup({ send: async () => { throw rejectedSend("queue unavailable"); } });
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  await runtime.request("/finish-mutation", { mutationId });
  await runtime.durable.alarm();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    runtime.setNow(runtime.alarmAt);
    await runtime.durable.alarm();
  }
  const failed = runtime.values.get(storageKey);
  assert.equal(failed.state, "failed");
  assert.deepEqual(failed.lastError, { stage: "queue_send", code: "transport_exhausted" });
  assert.equal(runtime.alarmAt, null);
});

test("R20 a response handoff can schedule a different actor at the same revision", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const done = runtime.id();
  runtime.seedWork({ decision_id: done, room_id: roomId, bot_id: actorA, action_revision: "response-rev", status: "consumed", available_at: runtime.now });
  const next = nextBot(runtime, { actor: actorB, revision: "response-rev", dueAt: runtime.now + 500 });
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId: done, next });
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).actionKey.actorId, actorB);
  assert.equal(runtime.values.get(storageKey).actionKey.revision, "response-rev");
});

test("R21 timer-only canonical checkpoint schedules exactly the stored deadline", async () => {
  const deadline = 8_000;
  const runtime = setup({ pending: JSON.stringify({ kind: "response", deadline }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: { kind: "timer", timerKind: "response", dueAt: deadline } });
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.alarmAt, deadline);
});

test("D98 diagnostics read retains legacy records and runtime state without changing Durable Object storage", async () => {
  const start = Date.now();
  const runtime = setup({ start });
  const legacyRecord = {
    component: "bot_game_issue", schemaVersion: 1, event: "target_card_lifecycle",
    eventTimeUtc: new Date(start - 100).toISOString(), scriptVersion: "staging-v1",
    gameRef: "a".repeat(32), operationRef: "b".repeat(32), stage: "opened",
    effect: "burning_bridges", actorSeat: 3, targetSeat: 0, token: "must-not-survive",
  };
  const harvestRecord = {
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: new Date(start - 50).toISOString(), scriptVersion: "staging-v2",
    gameRef: "c".repeat(32), operationRef: "d".repeat(32), eventKey: "e".repeat(32),
    effect: "bumper_harvest", stage: "harvest_choice_opened", actorSeat: 1, sourceSeat: 3,
    token: "must-not-survive",
  };
  runtime.values.set("bot-progress.issue-diagnostics.v1", {
    version: 1, nextSequence: 3, droppedRecords: 0,
    records: [{ sequence: 1, record: legacyRecord }, { sequence: 2, record: harvestRecord }],
  });
  runtime.values.set(storageKey, {
    roomId, roomCode, version: 2, state: "scheduled", generation: 7, dueAt: start + 1_000,
    ticketId: id(40), runToken: null, watchdogAt: null, attempt: 0, transportAttempts: 0,
    lastError: null, actionKey: { roomId, actorId: actorA, revision: "private-revision", decisionId: id(41), dueAt: start + 1_000 },
    mutationVersion: 0, mutationIntents: {}, completedTicketId: null, completedRunToken: null,
  });
  runtime.setAlarmAt(start + 1_000);
  const writesBeforeRead = runtime.storageWrites;

  const response = await runtime.request("/diagnostics/read");
  assert.equal(response.status, 200);
  const snapshot = await response.json();
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.captureEnabled, true);
  assert.equal(snapshot.recordsReadStatus, "ok");
  assert.deepEqual(snapshot.records.map(({ schemaVersion }) => schemaVersion), [1, 2], "legacy and Harvest records remain downloadable");
  assert.equal(snapshot.runtimeSnapshot.state, "scheduled");
  assert.equal(snapshot.runtimeSnapshot.generation, 7);
  assert.equal(snapshot.runtimeSnapshot.alarmAt, start + 1_000);
  assert.equal(runtime.storageWrites, writesBeforeRead, "on-demand diagnostics reads never mutate DO storage or alarms");
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("must-not-survive"), false);
  assert.equal(serialized.includes("private-revision"), false);
  assert.equal(serialized.includes(roomId), false);
});

test("D98 Durable Object retains each sequential Harvest actor and deduplicates only the exact event key", async () => {
  const runtime = setup({ start: Date.now() });
  const opening = (actorSeat, participantIndex, eventKey) => ({
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: new Date(runtime.now).toISOString(), scriptVersion: "local-test",
    gameRef: "a".repeat(32), operationRef: "b".repeat(32), eventKey,
    effect: "bumper_harvest", stage: "harvest_choice_opened", actorSeat, sourceSeat: 3,
    participantIndex, participantCount: 4, availableCount: 3,
  });
  const openings = [opening(3, 1, "1".repeat(32)), opening(0, 2, "2".repeat(32)), opening(1, 3, "3".repeat(32))];
  for (const record of [...openings, openings[2]]) {
    const response = await runtime.request("/diagnostics/append", { record });
    assert.equal(response.status, 200);
  }
  const read = await runtime.request("/diagnostics/read");
  assert.equal(read.status, 200);
  const snapshot = await read.json();
  assert.equal(snapshot.recordCount, 3);
  assert.deepEqual(snapshot.records.map(({ actorSeat, participantIndex }) => [actorSeat, participantIndex]), [[3, 1], [0, 2], [1, 3]]);
});

test("D98 diagnostics feature flag blocks new capture while leaving an explicit read status", async () => {
  const runtime = setup({ start: Date.now(), issueDiagnosticsEnabled: "false" });
  const response = await runtime.request("/diagnostics/append", { record: {
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: new Date(runtime.now).toISOString(), scriptVersion: "local-test",
    gameRef: "a".repeat(32), operationRef: "b".repeat(32), eventKey: "c".repeat(32),
    effect: "bumper_harvest", stage: "harvest_choice_opened", actorSeat: 1, sourceSeat: 3,
    participantIndex: 3, participantCount: 4, availableCount: 2,
  } });
  assert.equal(response.status, 404);
  const read = await runtime.request("/diagnostics/read");
  assert.equal(read.status, 200);
  const snapshot = await read.json();
  assert.equal(snapshot.captureEnabled, false);
  assert.equal(snapshot.recordsReadStatus, "ok");
  assert.equal(snapshot.recordCount, 0);
});

test("D98 diagnostics ring enforces the 512 record cap and seven day retention", async () => {
  const start = Date.now();
  const runtime = setup({ start });
  const record = (index, atMs = runtime.now) => ({
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: new Date(atMs).toISOString(), scriptVersion: "local-test",
    gameRef: "a".repeat(32), operationRef: index.toString(16).padStart(32, "0"),
    eventKey: index.toString(16).padStart(32, "0"), effect: "bot_progress", stage: "work_created",
  });
  for (let index = 1; index <= 514; index += 1) {
    const response = await runtime.request("/diagnostics/append", { record: record(index) });
    assert.equal(response.status, 200);
  }
  const capped = await runtime.request("/diagnostics/read");
  assert.equal(capped.status, 200);
  const cappedSnapshot = await capped.json();
  assert.equal(cappedSnapshot.recordCount, 512);
  assert.equal(cappedSnapshot.droppedRecords, 2);

  runtime.setNow(start + 7 * 24 * 60 * 60_000 + 1);
  const fresh = await runtime.request("/diagnostics/append", { record: record(515) });
  assert.equal(fresh.status, 200);
  const retained = await runtime.request("/diagnostics/read");
  assert.equal(retained.status, 200);
  const retainedSnapshot = await retained.json();
  assert.equal(retainedSnapshot.recordCount, 1);
  assert.equal(retainedSnapshot.droppedRecords, 514);
  assert.equal(retainedSnapshot.records[0].eventKey, record(515).eventKey);
});

test("D99 critical completion evidence survives routine diagnostic ring turnover", async () => {
  const runtime = setup({ start: Date.now() });
  const record = (index, critical = false) => ({
    component: "bot_game_issue", schemaVersion: 2, event: "bot_progress_lifecycle",
    eventTimeUtc: new Date(runtime.now).toISOString(), scriptVersion: "local-test",
    gameRef: "a".repeat(32), operationRef: index.toString(16).padStart(32, "0"),
    eventKey: index.toString(16).padStart(32, "0"), effect: "bot_progress", stage: "work_created", ...(critical ? { critical: true } : {}),
  });
  for (let index = 1; index <= 512; index += 1) await runtime.request("/diagnostics/append", { record: record(index) });
  const critical = { ...record(10_000, true), operationRef: "f".repeat(32), eventKey: "e".repeat(32),
    completionDisposition: "rejected", expectedNextKind: "timer", completionReason: "timer_changed",
    snapshotMutationVersion: 1, completionMutationVersion: 2, finalMutationVersion: 2,
    expectedTimerDueAt: 8_000, observedTimerDueAt: 9_000, intentCount: 0, reconcileCount: 1 };
  await runtime.request("/diagnostics/append", { record: critical });
  for (let index = 10_001; index <= 10_512; index += 1) await runtime.request("/diagnostics/append", { record: record(index) });
  const snapshot = await (await runtime.request("/diagnostics/read")).json();
  assert.equal(snapshot.criticalRecordCount, 1);
  assert.equal(snapshot.records.length, 512, "critical evidence remains inside the single total ring bound");
  const retained = snapshot.records.find((item) => item.eventKey === "e".repeat(32));
  assert.equal(retained?.completionReason, "timer_changed");
  assert.equal(retained?.critical, true);
  assert.equal(snapshot.droppedRecords > 0, true);
});

test("R22 a validated human wait with no pending Bot work becomes idle", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: { kind: "idle", reason: "human" } });
  assert.equal(result.body.status, "idle");
  assert.equal(runtime.alarmAt, null);
});

test("R23 terminal canonical state has no alarm", async () => {
  const runtime = setup({ roomStatus: "finished" });
  const { ticket, runToken } = await claimedTicket(runtime);
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } });
  assert.equal(result.body.status, "idle");
  assert.equal(runtime.alarmAt, null);
});

test("D102 A1 observed human wait wins over a structural response deadline and diagnostics are observational", async () => {
  const run = async (capture, deadline) => {
    const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline }),
      issueDiagnosticsEnabled: capture ? "true" : "false" });
    const { ticket, runToken } = await claimedTicket(runtime);
    const result = { kind: "idle", reason: "human" };
    const observation = await runtime.observe(ticket, result);
    assert.equal(observation.obligation.kind, "human_action");
    assert.ok(canonicalPendingTimerDescriptor(runtime.room.pending_json), "the fixture also carries a structural deadline");
    const completed = await runtime.complete(ticket, runToken, { ...result, successorObservation: observation });
    const snapshot = await (await runtime.request("/diagnostics/read")).json();
    return { runtime, completed, snapshot };
  };

  for (const deadline of [9_000, 0]) {
    const captured = await run(true, deadline);
    const silent = await run(false, deadline);
    const event = captured.snapshot.records.find((record) => record.stage === "successor_scheduled");
    assert.equal(captured.completed.body.status, "idle");
    assert.equal(event?.coverage, "human_wait");
    assert.equal(event?.expectedNextKind, "human");
    assert.equal(event?.expectedObligationKind, "human_action");
    assert.equal(event?.observedTimerKind, undefined, "a displayed response deadline alone is not an autonomous timer");
    assert.equal(event?.expectedTimerKind, undefined);
    assert.deepEqual(captured.runtime.values.get(storageKey), silent.runtime.values.get(storageKey));
    assert.equal(captured.runtime.alarmAt, silent.runtime.alarmAt);
    assert.deepEqual(captured.runtime.sent, silent.runtime.sent);
  }
});

test("D102 A1 room-stamp supersession keeps idle-human coverage at reconciliation", async () => {
  const run = async (capture) => {
    const runtime = setup({ start: 1_000, issueDiagnosticsEnabled: capture ? "true" : "false" });
    const { ticket, runToken } = await claimedTicket(runtime);
    const completedDecisionId = runtime.id();
    runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
      action_revision: "completed-human-window", status: "consumed", available_at: runtime.now });
    const proposal = { kind: "committed_or_stale", completedDecisionId,
      next: { kind: "idle", reason: "human" } };
    const observation = await runtime.observe(ticket, proposal);
    assert.equal(observation.obligation.kind, "human_action");
    const observedRoomStamp = observation.roomStamp;

    runtime.room.turn_epoch += 1;
    assert.notEqual(await canonicalRoomStamp(runtime.room), observedRoomStamp, "the authoritative room stamp advances");
    const completed = await runtime.complete(ticket, runToken, { ...proposal, successorObservation: observation });
    const snapshot = await (await runtime.request("/diagnostics/read")).json();
    return { runtime, ticket, completed, snapshot };
  };

  const captured = await run(true);
  const silent = await run(false);
  const state = captured.runtime.values.get(storageKey);
  const event = captured.snapshot.records.find((record) => record.stage === "successor_scheduled");
  assert.equal(captured.completed.response.status, 200);
  assert.equal(captured.completed.body.status, "scheduled");
  assert.equal(captured.completed.body.completionDisposition, "reconciled");
  assert.equal(state.state, "scheduled");
  assert.equal(state.generation, captured.ticket.generation + 1);
  assert.equal(state.successorRecovery.lastReason, "room_stamp_changed");
  assert.equal(state.successorRecovery.recheckUsed, true);
  assert.equal(captured.runtime.alarmAt, state.dueAt);
  assert.equal(state.dueAt >= captured.runtime.now, true);
  assert.equal(captured.runtime.sent.length, 1, "the existing scheduled reconciliation does not publish early");
  assert.equal(event?.completionDisposition, "recheck");
  assert.equal(event?.completionReason, "room_stamp_changed");
  assert.equal(event?.roomStampMatched, false);
  assert.equal(event?.expectedObligationKind, "human_action", "the stale observation remains labeled as observed evidence");
  assert.equal(event?.coverage, "reconciliation_scheduled");
  assert.notEqual(event?.coverage, "human_wait");
  assert.notEqual(event?.coverage, "terminal");
  assert.equal(event?.critical, true);
  assert.deepEqual(captured.runtime.values.get(storageKey), silent.runtime.values.get(storageKey));
  assert.equal(captured.runtime.alarmAt, silent.runtime.alarmAt);
  assert.deepEqual(captured.runtime.sent, silent.runtime.sent);
});

test("D102 A1 draining completion keeps stale idle-human proof at critical coverage", async () => {
  const run = async (capture) => {
    const runtime = setup({ start: 1_000, issueDiagnosticsEnabled: capture ? "true" : "false",
      testLifecycleRoom: true, roomLeaseUntil: 6_000 });
    const { ticket, runToken } = await claimedTicket(runtime);
    const completedDecisionId = runtime.id();
    runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
      action_revision: "completed-human-window", status: "consumed", available_at: runtime.now });
    const proposal = { kind: "committed_or_stale", completedDecisionId,
      next: { kind: "idle", reason: "human" } };
    const observation = await runtime.observe(ticket, proposal);
    assert.equal(observation.obligation.kind, "human_action");
    const observedRoomStamp = observation.roomStamp;

    const current = structuredClone(runtime.values.get(storageKey));
    current.lifecycle = { ...current.lifecycle, closure: "draining", stopRequestedAt: runtime.now };
    runtime.values.set(storageKey, current);
    runtime.room.turn_epoch += 1;
    assert.notEqual(await canonicalRoomStamp(runtime.room), observedRoomStamp, "the room stamp changes after observation");

    const completed = await runtime.complete(ticket, runToken, { ...proposal, successorObservation: observation });
    const snapshot = await (await runtime.request("/diagnostics/read")).json();
    return { runtime, ticket, completed, snapshot };
  };

  const captured = await run(true);
  const silent = await run(false);
  const state = captured.runtime.values.get(storageKey);
  const event = captured.snapshot.records.find((record) => record.stage === "successor_scheduled");
  assert.equal(captured.completed.response.status, 200);
  assert.equal(captured.completed.body.status, "idle");
  assert.equal(captured.completed.body.completionDisposition, "applied");
  assert.equal(state.lifecycle.closure, "draining");
  assert.equal(state.state, "idle");
  assert.equal(state.generation, captured.ticket.generation + 1);
  assert.equal(state.dueAt, 6_000, "the existing drain waits for the active room lease");
  assert.equal(captured.runtime.alarmAt, 6_000);
  assert.equal(event?.completionDisposition, "applied", "diagnostic correction leaves lifecycle completion disposition unchanged");
  assert.equal(event?.roomStampMatched, false);
  assert.equal(event?.coverage, "work_missing");
  assert.equal(event?.critical, true, "unproved idle in the draining path is conservatively critical");
  assert.notEqual(event?.coverage, "human_wait");
  assert.notEqual(event?.coverage, "terminal");
  assert.deepEqual(captured.runtime.values.get(storageKey), silent.runtime.values.get(storageKey));
  assert.equal(captured.runtime.alarmAt, silent.runtime.alarmAt);
  assert.deepEqual(captured.runtime.sent, silent.runtime.sent);
});

test("D102 A1 idle proposals with autonomous or unproven obligations are critical work-missing diagnostics", async () => {
  const obligations = [
    { kind: "bot_action", actorId: actorA, actionRevision: "observed-bot-revision", pacingKind: "card" },
    { kind: "timer", timerKind: "negation_window", checkpointRef: "window-1", dueAt: 9_000 },
    { kind: "immediate_checkpoint", checkpointKind: "turn_end_checkpoint", checkpointRef: "checkpoint-1" },
    { kind: "invalid", code: "invalid_completion" },
  ];
  for (const obligation of obligations) {
    const run = async (capture) => {
      const runtime = setup({ start: 1_000, issueDiagnosticsEnabled: capture ? "true" : "false" });
      const { ticket, runToken } = await claimedTicket(runtime);
      const result = { kind: "idle", reason: "human" };
      const base = await runtime.observe(ticket, result);
      const completed = await runtime.complete(ticket, runToken, { ...result,
        successorObservation: { ...base, obligation } });
      const snapshot = await (await runtime.request("/diagnostics/read")).json();
      return { runtime, completed, snapshot };
    };
    const captured = await run(true);
    const silent = await run(false);
    const event = captured.snapshot.records.find((record) => record.stage === "successor_scheduled");
    assert.equal(captured.completed.body.status, "scheduled");
    assert.equal(event?.coverage, "work_missing", `${obligation.kind} cannot be reported as a healthy idle terminal`);
    assert.equal(event?.expectedNextKind, "human", "the proposed label remains distinct from the observed descriptor");
    assert.equal(event?.expectedObligationKind, obligation.kind);
    assert.equal(event?.critical, true);
    assert.equal(event?.completionReason, "idle_conflict");
    assert.deepEqual(captured.runtime.values.get(storageKey), silent.runtime.values.get(storageKey));
    assert.equal(captured.runtime.alarmAt, silent.runtime.alarmAt);
    assert.deepEqual(captured.runtime.sent, silent.runtime.sent);
  }
});

test("D102 A1 terminal and typed server timer coverage uses the observed obligation", async () => {
  const finished = setup({ start: 1_000, roomStatus: "finished" });
  finished.room.phase = "finished";
  const finishedGrant = await claimedTicket(finished);
  const finishedResult = { kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } };
  const finishedObservation = await finished.observe(finishedGrant.ticket, finishedResult);
  const finishedCompletion = await finished.complete(finishedGrant.ticket, finishedGrant.runToken,
    { ...finishedResult, successorObservation: finishedObservation });
  assert.equal(finishedCompletion.body.status, "idle");
  const finishedDiagnostics = await (await finished.request("/diagnostics/read")).json();
  const finishedEvent = finishedDiagnostics.records.find((record) => record.stage === "successor_scheduled");
  assert.equal(finishedEvent?.coverage, "terminal");
  assert.equal(finishedEvent?.expectedObligationKind, "terminal");

  const missing = setup({ start: 1_000 });
  const missingGrant = await claimedTicket(missing);
  const missingStatus = await (await missing.request("/status")).json();
  missing.setRoomMissing();
  const missingCompletion = await missing.complete(missingGrant.ticket, missingGrant.runToken, {
    kind: "idle", reason: "missing",
    successorObservation: { successorFence: { mutationVersion: missingStatus.mutationVersion,
      generation: missingGrant.ticket.generation }, obligation: { kind: "missing" }, roomStamp: null },
  });
  assert.equal(missingCompletion.body.status, "idle");
  const missingDiagnostics = await (await missing.request("/diagnostics/read")).json();
  const missingEvent = missingDiagnostics.records.find((record) => record.stage === "successor_scheduled");
  assert.equal(missingEvent?.coverage, "terminal");
  assert.equal(missingEvent?.expectedObligationKind, "missing");

  for (const timerKind of ["shared_response_window", "negation_window"]) {
    const deadline = 9_000;
    const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: timerKind, windowId: `${timerKind}-window`, deadline }) });
    const grant = await claimedTicket(runtime);
    const descriptor = canonicalPendingTimerDescriptor(runtime.room.pending_json);
    assert.ok(descriptor);
    const result = { kind: "committed_or_stale", next: { kind: "timer", timerKind,
      timerIdentity: descriptor.identity, dueAt: descriptor.dueAt } };
    const observation = await runtime.observe(grant.ticket, result);
    assert.equal(observation.obligation.kind, "timer");
    const completed = await runtime.complete(grant.ticket, grant.runToken, { ...result, successorObservation: observation });
    assert.equal(completed.body.status, "scheduled");
    const diagnostics = await (await runtime.request("/diagnostics/read")).json();
    const event = diagnostics.records.find((record) => record.stage === "successor_scheduled");
    assert.equal(event?.coverage, "timer");
    assert.equal(event?.expectedObligationKind, "timer");
    assert.equal(event?.expectedTimerKind, timerKind);
    assert.equal(event?.observedTimerKind, timerKind);
    assert.equal(event?.timerIdentityMatches, true);
  }
});

test("D102 A1 same-due different-window recheck retains typed timer evidence", async () => {
  const deadline = 9_000;
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "negation_window", windowId: "window-old", deadline }) });
  const grant = await claimedTicket(runtime);
  const result = { kind: "committed_or_stale", next: { kind: "timer", timerKind: "negation_window",
    timerIdentity: "window-old", dueAt: deadline } };
  const observation = await runtime.observe(grant.ticket, result);
  runtime.room.pending_json = JSON.stringify({ kind: "negation_window", windowId: "window-new", deadline });
  const completed = await runtime.complete(grant.ticket, grant.runToken, { ...result, successorObservation: observation });
  assert.equal(completed.body.status, "scheduled");
  const diagnostics = await (await runtime.request("/diagnostics/read")).json();
  const event = diagnostics.records.find((record) => record.stage === "successor_scheduled");
  assert.equal(event?.completionDisposition, "recheck");
  assert.equal(event?.completionReason, "room_stamp_changed");
  assert.equal(event?.coverage, "reconciliation_scheduled");
  assert.equal(event?.expectedObligationKind, "timer");
  assert.equal(event?.expectedTimerKind, "negation_window");
  assert.equal(event?.observedTimerKind, "negation_window");
  assert.equal(event?.timerIdentityMatches, false);
});

test("D102 A1 active Bot, retry, failure, and supersession keep their distinct completion labels", async () => {
  const botRuntime = setup({ start: 1_000 });
  const botGrant = await claimedTicket(botRuntime);
  const botNext = nextBot(botRuntime, { actor: actorB, revision: "bot-successor", dueAt: 5_000 });
  const botResult = { kind: "committed_or_stale", next: botNext };
  const botObservation = await botRuntime.observe(botGrant.ticket, botResult);
  await botRuntime.complete(botGrant.ticket, botGrant.runToken, { ...botResult, successorObservation: botObservation });
  const botEvent = (await (await botRuntime.request("/diagnostics/read")).json()).records
    .find((record) => record.stage === "successor_scheduled");
  assert.equal(botEvent?.coverage, "bot_work");
  assert.equal(botEvent?.completionDisposition, "applied");
  assert.equal(botEvent?.expectedNextKind, "bot");
  assert.equal(botEvent?.expectedObligationKind, "bot_action");

  const retryRuntime = setup({ start: 1_000 });
  const retryGrant = await claimedTicket(retryRuntime);
  const retry = await retryRuntime.complete(retryGrant.ticket, retryGrant.runToken, {
    kind: "retryable_error", stage: "dispatch", code: "dispatch_failed", retryAt: 2_000,
  });
  assert.equal(retry.body.status, "retry_scheduled");
  const retryEvent = (await (await retryRuntime.request("/diagnostics/read")).json()).records
    .find((record) => record.stage === "successor_scheduled");
  assert.equal(retryEvent?.coverage, "retry");
  assert.equal(retryEvent?.result, "retry");
  assert.equal(retryEvent?.expectedObligationKind, null);

  const failureRuntime = setup({ start: 1_000 });
  const failureGrant = await claimedTicket(failureRuntime);
  const failure = await failureRuntime.complete(failureGrant.ticket, failureGrant.runToken, {
    kind: "failed", stage: "dispatch", code: "dispatch_failed",
  });
  assert.equal(failure.body.status, "failed");
  const failureEvent = (await (await failureRuntime.request("/diagnostics/read")).json()).records
    .find((record) => record.stage === "terminal_failure");
  assert.equal(failureEvent?.coverage, "genuine_failed");
  assert.equal(failureEvent?.completionDisposition, "rejected");
  assert.equal(failureEvent?.obligation, "invalid");
});

test("D102 A1 recovery diagnostics are bounded, truthful, and do not alter lifecycle effects", async () => {
  const run = async (capture, scenario) => {
    const runtime = setup({ start: 1_000, issueDiagnosticsEnabled: capture ? "true" : "false" });
    await claimedTicket(runtime);
    const state = runtime.values.get(storageKey);
    const watchdogAt = state.watchdogAt;
    if (scenario === "missing") runtime.setRoomMissing();
    if (scenario === "finished") { runtime.room.status = "finished"; runtime.room.phase = "finished"; }
    if (scenario === "lease_active") runtime.setRecoveryLease({ room_lease_until: watchdogAt + 500, work_lease_until: 0 });
    if (scenario === "lease_expired") runtime.setRecoveryLease({ room_lease_until: watchdogAt - 1, work_lease_until: 0 });
    if (scenario === "database_error") runtime.setDatabaseReadFailure();
    if (scenario === "ambiguous") runtime.setBeforeProbe((target) => {
      const concurrent = target.values.get(storageKey);
      target.values.set(storageKey, { ...concurrent, state: "issued", generation: concurrent.generation + 1,
        dueAt: target.now, ticketId: target.id(), runToken: null, watchdogAt: target.now + 1_000, actionKey: null });
    });
    runtime.reload();
    runtime.setNow(watchdogAt);
    await runtime.durable.alarm();
    const diagnostics = await (await runtime.request("/diagnostics/read")).json();
    const completion = diagnostics.records.find((record) => record.stage === "recovery_completed");
    return { runtime, completion };
  };
  const expected = {
    missing: ["terminal", "idle", undefined],
    finished: ["terminal", "scheduled", false],
    lease_active: ["retry", "running", true],
    lease_expired: ["reconciliation_scheduled", "scheduled", false],
    database_error: ["retry", "running", undefined],
    ambiguous: ["unverified", "issued", false],
  };
  for (const [scenario, [coverage, state, leaseValid]] of Object.entries(expected)) {
    const captured = await run(true, scenario);
    const silent = await run(false, scenario);
    assert.equal(captured.completion?.coverage, coverage, scenario);
    assert.equal(captured.runtime.values.get(storageKey).state, state, scenario);
    assert.equal(captured.completion?.leaseValid, leaseValid, scenario);
    assert.deepEqual(captured.runtime.values.get(storageKey), silent.runtime.values.get(storageKey), scenario);
    assert.equal(captured.runtime.alarmAt, silent.runtime.alarmAt, scenario);
    assert.deepEqual(captured.runtime.sent, silent.runtime.sent, scenario);
    if (scenario === "database_error") assert.equal(captured.completion?.errorCode, "d1_unavailable");
    if (scenario === "missing") assert.equal(captured.completion?.obligation, "terminal");
  }
});

test("R24 mutation racing completion remains a durable successor", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: nextBot(runtime) });
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).mutationIntents[mutationId].expiresAt, runtime.now + 10_000);
  assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, 0, "an active intent does not spend the supersession budget");
  assert.equal(runtime.alarmAt, runtime.now + 10_000);
});

test("R25 interrupted authenticated mutation expires into a recoverable ticket", async () => {
  const runtime = setup();
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 2_000 });
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 0, "active mutation intent blocks a conflicting Bot execution");
  runtime.setNow(runtime.now + 2_000);
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 1, "expired intent is reconciled by its durable alarm");
});

test("R26 immutable room identity rejects a reused room code", async () => {
  const runtime = setup();
  await runtime.issue();
  const response = await runtime.durable.fetch(new Request("https://do.invalid/status", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ roomId, roomCode: "ZZZZZ" }),
  }));
  assert.equal(response.status, 409);
  assert.equal(runtime.values.get(storageKey).roomCode, roomCode);
});

test("R27 status observation does not alter revision, work or timer state", async () => {
  const runtime = setup({ pending: JSON.stringify({ kind: "response", deadline: 7_000 }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  await runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: { kind: "timer", timerKind: "response", dueAt: 7_000 } });
  const before = structuredClone(runtime.values.get(storageKey));
  const alarmBefore = runtime.alarmAt;
  for (let sample = 0; sample < 20; sample += 1) {
    const response = await runtime.request("/status");
    assert.equal(response.status, 200);
    await response.json();
  }
  assert.deepEqual(runtime.values.get(storageKey), before);
  assert.equal(runtime.alarmAt, alarmBefore);
});

test("R28 model path supports more than twelve consecutive ticket handoffs", async () => {
  const runtime = setup();
  let previousDecision = null;
  for (let step = 0; step < 13; step += 1) {
    const ticket = await runtime.issue();
    const claim = await runtime.claim(ticket);
    assert.equal(claim.body.disposition, "granted");
    if (previousDecision) runtime.work.get(previousDecision).status = "consumed";
    const completed = runtime.id();
    runtime.seedWork({ decision_id: completed, room_id: roomId, bot_id: actorA, action_revision: `rev-${step}`, status: "consumed", available_at: runtime.now });
    const next = nextBot(runtime, { revision: `rev-${step + 1}`, dueAt: runtime.now + 50 });
    const result = await runtime.complete(ticket, claim.body.runToken, { kind: "committed_or_stale", completedDecisionId: completed, next });
    assert.equal(result.body.status, "scheduled");
    previousDecision = next.decisionId;
    runtime.setNow(next.dueAt);
  }
  assert.equal(runtime.values.get(storageKey).generation, 14);
});

test("R29 a consumed action key that remains eligible fails loudly", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const done = runtime.id();
  runtime.seedWork({ decision_id: done, room_id: roomId, bot_id: actorA, action_revision: "rev-1", status: "consumed", available_at: runtime.now });
  const repeated = nextBot(runtime, { revision: "rev-2", dueAt: runtime.now + 100 });
  runtime.work.get(repeated.decisionId).status = "consumed";
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId: done, next: repeated });
  assert.equal(result.body.status, "scheduled", "the first same-fence contradiction gets one bounded fresh reconciliation");
  assert.equal(runtime.values.get(storageKey).successorRecovery.recheckUsed, true);
  await runtime.durable.alarm();
  const retryTicket = runtime.sent.at(-1);
  const retryClaim = await runtime.claim(retryTicket);
  const repeatedResult = await runtime.complete(retryTicket, retryClaim.body.runToken,
    { kind: "committed_or_stale", next: repeated });
  assert.equal(repeatedResult.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "same_key_still_eligible");
  assert.equal(runtime.alarmAt, null);
});

test("R30 status and Queue ticket contain no player-private data", async () => {
  const runtime = setup();
  const ticket = await runtime.issue();
  const response = await runtime.request("/status");
  const status = await response.json();
  assert.deepEqual(Object.keys(ticket).sort(), ["generation", "roomCode", "roomId", "ticketId", "version"]);
  assert.deepEqual(Object.keys(status).sort(), ["attempt", "durable", "dueAt", "generation", "hasActionKey", "lastError", "mutationIntentCount", "mutationVersion", "roomCode", "roomId", "state", "ticketId", "transportAttempts", "watchdogAt"].sort());
  assert.doesNotMatch(JSON.stringify({ ticket, status }), /hand|role|token|private|cardId/i);
});

test("D99 old fenced timer proposal after a completed canonical mutation schedules one fresh generation", async () => {
  const oldDeadline = 8_000;
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: oldDeadline }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const completedDecisionId = runtime.id();
  runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
    action_revision: "decline-revision", status: "consumed", available_at: runtime.now });
  const status = await runtime.request("/status");
  const beforeMutation = await status.json();
  const obsoleteTimerResult = { kind: "committed_or_stale", completedDecisionId,
    successorFence: { mutationVersion: beforeMutation.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: oldDeadline } };

  // This is a legal canonical transition after the Bot result was computed:
  // bracket the room mutation with the same durable intent protocol as an API
  // action, then let /complete observe the already-advanced canonical timer.
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  runtime.room.pending_json = JSON.stringify({ kind: "response", deadline: oldDeadline + 1_000 });
  await runtime.request("/finish-mutation", { mutationId });

  const completed = await runtime.complete(ticket, runToken, obsoleteTimerResult, { legacyUnfenced: false });
  assert.equal(completed.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).generation, ticket.generation + 1);
  assert.equal(runtime.values.get(storageKey).completedTicketId, ticket.ticketId);
  assert.equal(runtime.alarmAt, runtime.now, "the fresh observation uses the ordinary immediate DO alarm");
  await runtime.durable.alarm();
  assert.equal(runtime.sent.length, 2, "a replacement ticket is published through the existing DO Queue path");
  const diagnostics = await runtime.request("/diagnostics/read");
  const snapshot = await diagnostics.json();
  const completion = snapshot.records.find((record) => record.completionReason === "version_advanced");
  assert.equal(completion?.completionDisposition, "superseded");
  assert.equal(completion?.expectedTimerDueAt, oldDeadline);
  assert.equal(completion?.observedTimerDueAt, oldDeadline + 1_000);
  assert.equal(completion?.expectedObligationKind, "timer");
  assert.equal(completion?.coverage, "reconciliation_scheduled");
  assert.equal(completion?.snapshotMutationVersion, beforeMutation.mutationVersion);
  assert.equal(completion?.finalMutationVersion, beforeMutation.mutationVersion + 2);
  assert.equal(completion?.critical, true);
});

test("D99 an unchanged fenced canonical timer keeps its exact deadline without a redundant generation", async () => {
  const deadline = 8_000;
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const completedDecisionId = runtime.id();
  runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
    action_revision: "unchanged-timer-decision", status: "consumed", available_at: runtime.now });
  const status = await (await runtime.request("/status")).json();
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId,
    successorFence: { mutationVersion: status.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: deadline } });

  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).generation, ticket.generation);
  assert.equal(runtime.values.get(storageKey).dueAt, deadline);
  assert.equal(runtime.alarmAt, deadline);
  assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, 0);
});

test("D99 a stale timer fence rebases once to the canonical human, Bot, changed timer, or terminal state", async () => {
  const transitions = [
    { name: "human", apply(room) { room.phase = "play"; room.pending_json = null; },
      complete: () => ({ kind: "committed_or_stale", next: { kind: "idle", reason: "human" } }),
      assert(runtime) { assert.equal(runtime.values.get(storageKey).state, "idle"); assert.equal(runtime.alarmAt, null); } },
    { name: "bot", apply(room) { room.phase = "response"; room.pending_json = JSON.stringify({ kind: "target_card", actorId: actorA }); },
      complete: (runtime) => ({ kind: "committed_or_stale", next: nextBot(runtime, { revision: "fresh-target-card", dueAt: runtime.now + 100 }) }),
      assert(runtime) { assert.equal(runtime.values.get(storageKey).state, "scheduled"); assert.equal(runtime.alarmAt, runtime.now + 100); } },
    { name: "changed_timer", apply(room) { room.pending_json = JSON.stringify({ kind: "response", deadline: 9_000 }); },
      complete: () => ({ kind: "committed_or_stale", next: { kind: "timer", timerKind: "response", dueAt: 9_000 } }),
      assert(runtime) { assert.equal(runtime.values.get(storageKey).state, "scheduled"); assert.equal(runtime.alarmAt, 9_000); } },
    { name: "terminal", apply(room) { room.status = "finished"; room.phase = "finished"; room.pending_json = null; },
      complete: () => ({ kind: "committed_or_stale", next: { kind: "idle", reason: "terminal" } }),
      assert(runtime) { assert.equal(runtime.values.get(storageKey).state, "idle"); assert.equal(runtime.alarmAt, null); } },
  ];

  for (const transition of transitions) {
    const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
    const { ticket, runToken } = await claimedTicket(runtime);
    const completedDecisionId = runtime.id();
    runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
      action_revision: `old-timer-${transition.name}`, status: "consumed", available_at: runtime.now });
    const before = await (await runtime.request("/status")).json();
    const mutationId = runtime.id();
    await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
    transition.apply(runtime.room);
    await runtime.request("/finish-mutation", { mutationId });

    const stale = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId,
      successorFence: { mutationVersion: before.mutationVersion, generation: ticket.generation },
      next: { kind: "timer", timerKind: "response", dueAt: 8_000 } });
    assert.equal(stale.body.status, "scheduled", `${transition.name} starts one fresh canonical read`);
    assert.equal(runtime.values.get(storageKey).generation, ticket.generation + 1);
    assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "version_advanced");

    await runtime.durable.alarm();
    const freshTicket = runtime.sent.at(-1);
    const freshClaim = await runtime.claim(freshTicket);
    assert.equal(freshClaim.body.disposition, "granted");
    const freshStatus = await (await runtime.request("/status")).json();
    const fresh = await runtime.complete(freshTicket, freshClaim.body.runToken,
      transition.complete(runtime), { legacyUnfenced: false });
    assert.equal(fresh.body.durable, true, `${transition.name} canonical successor persists`);
    assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, 0,
      `${transition.name} successful fresh authority resets only the supersession chain`);
    assert.ok(freshStatus.mutationVersion >= before.mutationVersion);
    transition.assert(runtime);
  }
});

test("D99 mutation during the D1 probe supersedes the older snapshot fence", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const before = await (await runtime.request("/status")).json();
  runtime.setBeforeProbe(async (active) => {
    const mutationId = active.id();
    await active.request("/prepare-mutation", { mutationId, expiresAt: active.now + 10_000 });
    active.room.pending_json = JSON.stringify({ kind: "response", deadline: 9_000 });
    await active.request("/finish-mutation", { mutationId });
  });
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale",
    successorFence: { mutationVersion: before.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: 8_000 } });
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "version_advanced");
  assert.equal(runtime.values.get(storageKey).dueAt, runtime.now);
});

test("D99 a legacy unfenced result gets one fresh ticket, then fails closed", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  const first = await claimedTicket(runtime);
  const legacy = { kind: "committed_or_stale", next: { kind: "timer", timerKind: "response", dueAt: 8_000 } };
  const firstResult = await runtime.complete(first.ticket, first.runToken, legacy, { legacyUnfenced: true });
  assert.equal(firstResult.body.status, "scheduled", JSON.stringify(firstResult.body));
  assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "legacy_unfenced");
  assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, 1);
  await runtime.durable.alarm();
  const replacementTicket = runtime.sent.at(-1);
  const replacementClaim = await runtime.claim(replacementTicket);
  const secondResult = await runtime.complete(replacementTicket, replacementClaim.body.runToken, legacy, { legacyUnfenced: true });
  assert.equal(secondResult.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "successor_reconcile_exhausted");
  assert.equal(runtime.alarmAt, null);
});

test("D99 a same-fence timer contradiction rechecks once and preserves its precise failure", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 9_000 }) });
  const first = await claimedTicket(runtime);
  const firstResult = await runtime.complete(first.ticket, first.runToken, { kind: "committed_or_stale",
    next: { kind: "timer", timerKind: "trigger", dueAt: 9_000 } });
  assert.equal(firstResult.body.status, "scheduled");
  await runtime.durable.alarm();
  const freshTicket = runtime.sent.at(-1);
  const freshClaim = await runtime.claim(freshTicket);
  const secondResult = await runtime.complete(freshTicket, freshClaim.body.runToken, { kind: "committed_or_stale",
    next: { kind: "timer", timerKind: "trigger", dueAt: 9_000 } });
  assert.equal(secondResult.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "canonical_timer_no_progress");
  assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "timer_changed");
  const diagnostics = await (await runtime.request("/diagnostics/read")).json();
  const failure = diagnostics.records.find((record) => record.completionReason === "timer_changed" && record.result === "failed");
  assert.equal(failure?.completionDisposition, "rejected");
  assert.equal(failure?.expectedTimerDueAt, 9_000);
  assert.equal(failure?.observedTimerDueAt, 9_000);
});

test("D99.5 R3 preserves typed timer, checkpoint, and consumed-work terminal diagnostics", async () => {
  const timerRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", windowId: "timer-identity", deadline: 9_000 }) });
  const timerGrant = await claimedTicket(timerRuntime);
  const timer = canonicalPendingTimerDescriptor(timerRuntime.room.pending_json);
  assert.ok(timer);
  const timerRef = timer.identity ?? await canonicalTimerCheckpointRef(timerRuntime.room.pending_json, timer.timerKind);
  const timerObservation = await timerRuntime.observe(timerGrant.ticket, { kind: "committed_or_stale",
    next: { kind: "timer", timerKind: timer.timerKind, timerIdentity: timerRef, dueAt: timer.dueAt } });
  const timerFailure = await timerRuntime.complete(timerGrant.ticket, timerGrant.runToken, {
    kind: "failed", stage: "reconcile", code: "canonical_timer_no_progress",
    priorCheckpoint: { kind: "timer", timerKind: timer.timerKind, checkpointRef: timerRef, dueAt: timer.dueAt },
    successorObservation: timerObservation,
  });
  assert.equal(timerFailure.body.status, "failed");
  assert.equal(timerRuntime.values.get(storageKey).lastError.code, "canonical_timer_no_progress");
  assert.equal(timerRuntime.values.get(storageKey).successorRecovery.lastReason, "timer_no_progress");
  assert.equal(timerRuntime.alarmAt, null);
  const timerDiagnostics = await (await timerRuntime.request("/diagnostics/read")).json();
  const typedTimerFailure = timerDiagnostics.records.find((record) => record.completionReason === "timer_no_progress"
    && record.result === "failed");
  assert.equal(typedTimerFailure?.completionDisposition, "rejected");
  assert.equal(typedTimerFailure?.alarmAt, null, "the persisted terminal diagnostic records that no Alarm remains");

  const checkpointRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "defeat_handoff", checkpointId: "checkpoint-1" }) });
  const checkpointGrant = await claimedTicket(checkpointRuntime);
  const checkpointStatus = await (await checkpointRuntime.request("/status")).json();
  const checkpointRef = "checkpoint-1";
  const checkpointFailure = await checkpointRuntime.complete(checkpointGrant.ticket, checkpointGrant.runToken, {
    kind: "failed", stage: "reconcile", code: "canonical_checkpoint_no_progress",
    priorCheckpoint: { kind: "immediate_checkpoint", checkpointRef },
    successorObservation: { successorFence: { mutationVersion: checkpointStatus.mutationVersion,
      generation: checkpointGrant.ticket.generation },
    obligation: { kind: "immediate_checkpoint", checkpointKind: "defeat_handoff", checkpointRef },
    roomStamp: await canonicalRoomStamp(checkpointRuntime.room) },
  });
  assert.equal(checkpointFailure.body.status, "failed");
  assert.equal(checkpointRuntime.values.get(storageKey).lastError.code, "canonical_checkpoint_no_progress");
  assert.equal(checkpointRuntime.values.get(storageKey).successorRecovery.lastReason, "checkpoint_no_progress");
  assert.equal(checkpointRuntime.alarmAt, null);

  const missingCheckpointProofRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "defeat_handoff", checkpointId: "checkpoint-1" }) });
  const missingCheckpointProofGrant = await claimedTicket(missingCheckpointProofRuntime);
  const missingCheckpointStatus = await (await missingCheckpointProofRuntime.request("/status")).json();
  const missingCheckpointProof = await missingCheckpointProofRuntime.complete(missingCheckpointProofGrant.ticket,
    missingCheckpointProofGrant.runToken, { kind: "failed", stage: "reconcile", code: "canonical_checkpoint_no_progress",
      successorObservation: { successorFence: { mutationVersion: missingCheckpointStatus.mutationVersion,
        generation: missingCheckpointProofGrant.ticket.generation },
      obligation: { kind: "invalid", code: "canonical_checkpoint_no_progress" },
      roomStamp: await canonicalRoomStamp(missingCheckpointProofRuntime.room) } });
  assert.equal(missingCheckpointProof.body.status, "failed");
  assert.equal(missingCheckpointProofRuntime.values.get(storageKey).lastError.code, "invalid_completion",
    "checkpoint no-progress requires the exact prior checkpoint descriptor");
  assert.equal(missingCheckpointProofRuntime.alarmAt, null);

  const consumedRuntime = setup();
  const consumedGrant = await claimedTicket(consumedRuntime);
  const consumedId = consumedRuntime.id();
  consumedRuntime.seedWork({ decision_id: consumedId, room_id: roomId, bot_id: actorA, action_revision: "consumed-rev",
    status: "consumed", attempts: 1, available_at: consumedRuntime.now });
  const consumedStatus = await (await consumedRuntime.request("/status")).json();
  const consumedFailure = await consumedRuntime.complete(consumedGrant.ticket, consumedGrant.runToken, {
    kind: "failed", stage: "reconcile", code: "same_key_still_eligible", decisionId: consumedId,
    successorObservation: { successorFence: { mutationVersion: consumedStatus.mutationVersion,
      generation: consumedGrant.ticket.generation },
    obligation: { kind: "bot_action", actorId: actorA, actionRevision: "consumed-rev", pacingKind: "card" },
    roomStamp: await canonicalRoomStamp(consumedRuntime.room) },
  });
  assert.equal(consumedFailure.body.status, "failed");
  assert.equal(consumedRuntime.values.get(storageKey).lastError.code, "same_key_still_eligible");
  assert.equal(consumedRuntime.values.get(storageKey).successorRecovery.lastReason, "same_key_still_eligible");
  assert.equal(consumedRuntime.alarmAt, null);

  const missingDecisionReferenceRuntime = setup();
  const missingDecisionReferenceGrant = await claimedTicket(missingDecisionReferenceRuntime);
  const missingDecisionReferenceId = missingDecisionReferenceRuntime.id();
  missingDecisionReferenceRuntime.seedWork({ decision_id: missingDecisionReferenceId, room_id: roomId, bot_id: actorA,
    action_revision: "consumed-rev", status: "consumed", attempts: 1, available_at: missingDecisionReferenceRuntime.now });
  const missingDecisionReferenceStatus = await (await missingDecisionReferenceRuntime.request("/status")).json();
  const missingDecisionReference = await missingDecisionReferenceRuntime.complete(missingDecisionReferenceGrant.ticket,
    missingDecisionReferenceGrant.runToken, {
      kind: "failed", stage: "reconcile", code: "same_key_still_eligible",
      successorObservation: { successorFence: { mutationVersion: missingDecisionReferenceStatus.mutationVersion,
        generation: missingDecisionReferenceGrant.ticket.generation },
      obligation: { kind: "bot_action", actorId: actorA, actionRevision: "consumed-rev", pacingKind: "card" },
      roomStamp: await canonicalRoomStamp(missingDecisionReferenceRuntime.room) },
    });
  assert.equal(missingDecisionReference.body.status, "failed");
  assert.equal(missingDecisionReferenceRuntime.values.get(storageKey).lastError.code, "invalid_completion",
    "a matching successor observation without the consumed Work decision reference is not proof");
  assert.equal(missingDecisionReferenceRuntime.alarmAt, null);

  const mismatchedConsumedRuntime = setup();
  const mismatchedConsumedGrant = await claimedTicket(mismatchedConsumedRuntime);
  const mismatchedConsumedId = mismatchedConsumedRuntime.id();
  mismatchedConsumedRuntime.seedWork({ decision_id: mismatchedConsumedId, room_id: roomId, bot_id: actorA,
    action_revision: "consumed-rev", status: "consumed", attempts: 1, available_at: mismatchedConsumedRuntime.now });
  const mismatchedConsumedStatus = await (await mismatchedConsumedRuntime.request("/status")).json();
  const mismatchedConsumed = await mismatchedConsumedRuntime.complete(mismatchedConsumedGrant.ticket,
    mismatchedConsumedGrant.runToken, { kind: "failed", stage: "reconcile", code: "same_key_still_eligible",
      decisionId: mismatchedConsumedId,
      successorObservation: { successorFence: { mutationVersion: mismatchedConsumedStatus.mutationVersion,
        generation: mismatchedConsumedGrant.ticket.generation },
      obligation: { kind: "bot_action", actorId: actorA, actionRevision: "different-revision", pacingKind: "card" },
      roomStamp: await canonicalRoomStamp(mismatchedConsumedRuntime.room) } });
  assert.equal(mismatchedConsumed.body.status, "failed");
  assert.equal(mismatchedConsumedRuntime.values.get(storageKey).lastError.code, "invalid_completion",
    "the terminal Work actor and exact revision must match the canonical successor obligation");
  assert.equal(mismatchedConsumedRuntime.alarmAt, null);

  const mismatchedRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", windowId: "timer-identity", deadline: 9_000 }) });
  const mismatchedGrant = await claimedTicket(mismatchedRuntime);
  const mismatchedStatus = await (await mismatchedRuntime.request("/status")).json();
  const mismatchedFailure = await mismatchedRuntime.complete(mismatchedGrant.ticket, mismatchedGrant.runToken, {
    kind: "failed", stage: "reconcile", code: "canonical_timer_no_progress",
    priorCheckpoint: { kind: "timer", timerKind: "response", checkpointRef: "different-window", dueAt: 9_000 },
    successorObservation: { successorFence: { mutationVersion: mismatchedStatus.mutationVersion,
      generation: mismatchedGrant.ticket.generation },
    obligation: { kind: "timer", timerKind: "response", checkpointRef: "timer-identity", dueAt: 9_000 },
    roomStamp: await canonicalRoomStamp(mismatchedRuntime.room) },
  });
  assert.equal(mismatchedFailure.body.status, "failed");
  assert.equal(mismatchedRuntime.values.get(storageKey).lastError.code, "invalid_completion");
  assert.equal(mismatchedRuntime.values.get(storageKey).successorRecovery.lastReason, "proof_invalid");
  assert.equal(mismatchedRuntime.alarmAt, null);

  const missingTimerProofRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", windowId: "timer-identity", deadline: 9_000 }) });
  const missingTimerProofGrant = await claimedTicket(missingTimerProofRuntime);
  const missingTimerProofStatus = await (await missingTimerProofRuntime.request("/status")).json();
  const missingTimerProof = await missingTimerProofRuntime.complete(missingTimerProofGrant.ticket, missingTimerProofGrant.runToken, {
    kind: "failed", stage: "reconcile", code: "canonical_timer_no_progress",
    successorObservation: { successorFence: { mutationVersion: missingTimerProofStatus.mutationVersion,
      generation: missingTimerProofGrant.ticket.generation },
    obligation: { kind: "invalid", code: "canonical_timer_no_progress" },
    roomStamp: await canonicalRoomStamp(missingTimerProofRuntime.room) },
  });
  assert.equal(missingTimerProof.body.status, "failed");
  assert.equal(missingTimerProofRuntime.values.get(storageKey).lastError.code, "invalid_completion",
    "timer no-progress cannot be inferred from a generic invalid classifier without the prior checkpoint descriptor");
  assert.equal(missingTimerProofRuntime.alarmAt, null);
});

test("D99.5 R2 ordinary handoff stays immediate while rejected missing-Work retries are bounded", async () => {
  const runtime = setup();
  const first = await claimedTicket(runtime);
  const ordinary = await runtime.complete(first.ticket, first.runToken, {
    kind: "committed_or_stale", next: { kind: "reconcile", dueAt: runtime.now },
  });
  assert.equal(ordinary.body.status, "scheduled", "the first no-lease successor handoff remains ordinary reconciliation");
  assert.equal(runtime.values.get(storageKey).attempt, 0);
  assert.equal(runtime.alarmAt, runtime.now);

  const changedRevisionRuntime = setup();
  const changedRevisionGrant = await claimedTicket(changedRevisionRuntime);
  const changedRevisionStatus = await (await changedRevisionRuntime.request("/status")).json();
  const changedRevision = await changedRevisionRuntime.complete(changedRevisionGrant.ticket, changedRevisionGrant.runToken, {
    kind: "committed_or_stale", next: { kind: "reconcile", dueAt: changedRevisionRuntime.now },
    successorObservation: { successorFence: { mutationVersion: changedRevisionStatus.mutationVersion,
      generation: changedRevisionGrant.ticket.generation },
    obligation: { kind: "bot_action", actorId: actorB, actionRevision: "new-canonical-revision", pacingKind: "card" },
    roomStamp: await canonicalRoomStamp(changedRevisionRuntime.room) },
  });
  assert.equal(changedRevision.body.status, "scheduled", "a changed exact actor/revision takes the normal fresh continuation path");
  assert.equal(changedRevisionRuntime.values.get(storageKey).attempt, 0, "a changed obligation does not consume the no-progress retry cap");
  assert.equal(changedRevisionRuntime.values.get(storageKey).actionKey, null);
  assert.equal(changedRevisionRuntime.alarmAt, changedRevisionRuntime.now);

  const missingEvidenceRuntime = setup();
  const missingEvidenceGrant = await claimedTicket(missingEvidenceRuntime);
  const missingEvidence = await missingEvidenceRuntime.complete(missingEvidenceGrant.ticket, missingEvidenceGrant.runToken, {
    kind: "retryable_error", stage: "reconcile", code: "work_missing", retryAt: missingEvidenceRuntime.now + 1_000,
  });
  assert.equal(missingEvidence.response.status, 400, "work_missing without the exact fenced Bot obligation is malformed");
  assert.equal(missingEvidenceRuntime.alarmAt, missingEvidenceRuntime.now + 60_000,
    "invalid evidence cannot replace the already-running ticket watchdog with a retry wake");

  const missingWorkFailure = async (ticket, runToken, delayMs) => {
    const status = await (await runtime.request("/status")).json();
    const successorObservation = {
      successorFence: { mutationVersion: status.mutationVersion, generation: ticket.generation },
      obligation: { kind: "bot_action", actorId: actorA, actionRevision: "stable-revision", pacingKind: "card" },
      roomStamp: await canonicalRoomStamp(runtime.room),
    };
    return runtime.complete(ticket, runToken, { kind: "retryable_error", stage: "reconcile", code: "work_missing",
      retryAt: runtime.now + delayMs, successorObservation });
  };

  const second = await claimedTicket(runtime);
  const transient = await missingWorkFailure(second.ticket, second.runToken, 1_000);
  assert.equal(transient.body.status, "retry_scheduled");
  assert.equal(runtime.values.get(storageKey).attempt, 1);
  assert.equal(runtime.values.get(storageKey).actionKey, null);
  assert.equal(runtime.alarmAt, runtime.now + 1_000);
  assert.equal(runtime.work.size, 0, "a missing Work retry cannot reserve budget or create a phantom action");

  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  const third = await runtime.claim(runtime.sent.at(-1));
  const repeated = await missingWorkFailure(runtime.sent.at(-1), third.body.runToken, 1_000);
  assert.equal(repeated.body.status, "retry_scheduled");
  assert.equal(runtime.values.get(storageKey).attempt, 2);
  assert.equal(runtime.alarmAt, runtime.now + 5_000, "the existing bounded second retry delay is retained");
  assert.equal(runtime.work.size, 0);

  runtime.setNow(runtime.alarmAt);
  await runtime.durable.alarm();
  const fourth = await runtime.claim(runtime.sent.at(-1));
  const exhausted = await missingWorkFailure(runtime.sent.at(-1), fourth.body.runToken, 1_000);
  assert.equal(exhausted.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "work_missing");
  assert.equal(runtime.values.get(storageKey).attempt, 3);
  assert.equal(runtime.alarmAt, null, "repeated unchanged rejection ends without a hot Queue/Alarm loop");
  assert.equal(runtime.work.size, 0, "the bounded failure does not create or reserve Work");
});

test("D99.3 a timer identity change at the same deadline rechecks the canonical obligation", async () => {
  const deadline = 8_000;
  const runtime = setup({ start: 1_000, pending: JSON.stringify({
    kind: "negation_window", windowId: "window-old", deadline,
  }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const completedDecisionId = runtime.id();
  runtime.seedWork({ decision_id: completedDecisionId, room_id: roomId, bot_id: actorA,
    action_revision: "timer-identity-old", status: "consumed", available_at: runtime.now });
  const status = await (await runtime.request("/status")).json();
  const oldProposal = {
    kind: "committed_or_stale", completedDecisionId,
    successorFence: { mutationVersion: status.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "negation_window", timerIdentity: "window-old", dueAt: deadline },
    successorObligation: { kind: "timer", timerKind: "negation_window", identity: "window-old", dueAt: deadline },
  };
  oldProposal.successorObservation = await runtime.observe(ticket, oldProposal);
  runtime.room.pending_json = JSON.stringify({ kind: "negation_window", windowId: "window-new", deadline });
  const result = await runtime.complete(ticket, runToken, oldProposal);
  assert.equal(result.body.status, "scheduled",
    "same kind and deadline do not make a different response window the old timer's successor");
  assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "room_stamp_changed");
  assert.equal(runtime.values.get(storageKey).successorRecovery.recheckUsed, true);
  assert.equal(runtime.values.get(storageKey).generation, ticket.generation + 1);
  assert.equal(runtime.alarmAt, runtime.now, "exactly one bounded canonical reconciliation wake is armed");
});

test("D99.3 a fenced result without its canonical obligation gets one bounded fresh read", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const current = await (await runtime.request("/status")).json();
  const result = await runtime.complete(ticket, runToken, {
    kind: "committed_or_stale",
    successorFence: { mutationVersion: current.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", timerIdentity: "response", dueAt: 8_000 },
  }, { omitObligation: true });
  assert.equal(result.body.status, "scheduled");
  assert.equal(runtime.values.get(storageKey).successorRecovery.lastReason, "legacy_unfenced");
  assert.equal(runtime.values.get(storageKey).successorRecovery.recheckUsed, true);
  assert.equal(runtime.alarmAt, runtime.now);
});

test("D99 future or wrong-generation fences and malformed fences are rejected", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const status = await (await runtime.request("/status")).json();
  const proposal = { kind: "committed_or_stale", next: { kind: "timer", timerKind: "response", dueAt: 8_000 } };
  for (const [index, successorFence] of [
    { mutationVersion: status.mutationVersion + 1, generation: ticket.generation },
    { mutationVersion: status.mutationVersion, generation: ticket.generation + 1 },
  ].entries()) {
    const isolated = index === 0 ? runtime : setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
    const isolatedGrant = index === 0 ? { ticket, runToken } : await claimedTicket(isolated);
    const isolatedStatus = index === 0 ? status : await (async () => await (await isolated.request("/status")).json())();
    const invalidFence = index === 0 ? successorFence : { mutationVersion: isolatedStatus.mutationVersion, generation: isolatedGrant.ticket.generation + 1 };
    const result = await isolated.complete(isolatedGrant.ticket, isolatedGrant.runToken, { ...proposal, successorFence: invalidFence });
    assert.equal(result.body.status, "failed");
    assert.equal(isolated.values.get(storageKey).lastError.code, "invalid_completion");
  }
  const malformed = await runtime.request("/complete", { ...ticket, runToken, result: { ...proposal,
    successorFence: { mutationVersion: "bad", generation: ticket.generation } } });
  assert.equal(malformed.status, 400);
});

test("D99 invalid completed-work proof is rejected before stale-fence recovery", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  const { ticket, runToken } = await claimedTicket(runtime);
  const old = await (await runtime.request("/status")).json();
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  await runtime.request("/finish-mutation", { mutationId });
  const result = await runtime.complete(ticket, runToken, { kind: "committed_or_stale", completedDecisionId: runtime.id(),
    successorFence: { mutationVersion: old.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: 8_000 } });
  assert.equal(result.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "invalid_completion");
  assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, 0);
});

test("D99 supersession budget stops after three conflicts and resets only on valid fenced progress", async () => {
  const runtime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 8_000 }) });
  let ticket = await runtime.issue();
  let claim = await runtime.claim(ticket);
  for (let conflict = 0; conflict < 3; conflict += 1) {
    const snapshot = await (await runtime.request("/status")).json();
    const mutationId = runtime.id();
    await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
    await runtime.request("/finish-mutation", { mutationId });
    const result = await runtime.complete(ticket, claim.body.runToken, { kind: "committed_or_stale",
      successorFence: { mutationVersion: snapshot.mutationVersion, generation: ticket.generation },
      next: { kind: "timer", timerKind: "response", dueAt: 8_000 } });
    assert.equal(result.body.status, "scheduled");
    assert.equal(runtime.values.get(storageKey).successorRecovery.consecutive, conflict + 1);
    runtime.setNow(runtime.values.get(storageKey).dueAt);
    await runtime.durable.alarm();
    ticket = runtime.sent.at(-1);
    claim = await runtime.claim(ticket);
  }
  const snapshot = await (await runtime.request("/status")).json();
  const mutationId = runtime.id();
  await runtime.request("/prepare-mutation", { mutationId, expiresAt: runtime.now + 10_000 });
  await runtime.request("/finish-mutation", { mutationId });
  const capped = await runtime.complete(ticket, claim.body.runToken, { kind: "committed_or_stale",
    successorFence: { mutationVersion: snapshot.mutationVersion, generation: ticket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: 8_000 } });
  assert.equal(capped.body.status, "failed");
  assert.equal(runtime.values.get(storageKey).lastError.code, "successor_reconcile_exhausted");
  assert.equal(runtime.alarmAt, null);

  const resetRuntime = setup({ start: 1_000, pending: JSON.stringify({ kind: "response", deadline: 9_000 }) });
  const first = await claimedTicket(resetRuntime);
  await resetRuntime.complete(first.ticket, first.runToken, { kind: "committed_or_stale",
    next: { kind: "timer", timerKind: "response", dueAt: 9_000 } }, { legacyUnfenced: true });
  await resetRuntime.durable.alarm();
  const freshTicket = resetRuntime.sent.at(-1);
  const freshClaim = await resetRuntime.claim(freshTicket);
  const fresh = await (await resetRuntime.request("/status")).json();
  const valid = await resetRuntime.complete(freshTicket, freshClaim.body.runToken, { kind: "committed_or_stale",
    successorFence: { mutationVersion: fresh.mutationVersion, generation: freshTicket.generation },
    next: { kind: "timer", timerKind: "response", dueAt: 9_000 } });
  assert.equal(valid.body.status, "scheduled");
  assert.equal(resetRuntime.values.get(storageKey).successorRecovery.consecutive, 0);
  assert.equal(resetRuntime.values.get(storageKey).successorRecovery.recheckUsed, false);
});

test("D99 duplicate completion does not create a second wake or diagnostic", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  const next = nextBot(runtime);
  const proposal = { kind: "committed_or_stale", next };
  const first = await runtime.complete(ticket, runToken, proposal);
  const before = await (await runtime.request("/diagnostics/read")).json();
  const generation = runtime.values.get(storageKey).generation;
  const alarm = runtime.alarmAt;
  const duplicate = await runtime.complete(ticket, runToken, proposal);
  const after = await (await runtime.request("/diagnostics/read")).json();
  assert.equal(first.body.status, "scheduled");
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(runtime.values.get(storageKey).generation, generation);
  assert.equal(runtime.alarmAt, alarm);
  assert.equal(after.recordCount, before.recordCount);
});

function fakeGuardD1(clock, recovery, { writeRun, readFirst } = {}) {
  const committed = [];
  const database = {
    prepare(sql) {
      let parameters = [];
      const statement = {
        bind(...values) { parameters = values; return this; },
        async run() {
          committed.push({ sql, at: clock.now, parameters });
          return writeRun ? writeRun({ sql, at: clock.now, parameters, recovery, clock }) : { meta: { changes: 1 } };
        },
        async first() { return readFirst ? readFirst(sql, parameters) : null; },
        async all() { return { results: [] }; },
        async raw() { return []; },
      };
      return statement;
    },
    async batch(statements) {
      return Promise.all(statements.map(async (statement) => ({ results: (await statement.all()).results ?? [] })));
    },
    async exec(sql) { committed.push({ sql, at: clock.now }); return { count: 1 }; },
  };
  return { db: botMutationGuardedDatabase(database), committed };
}

function fakeGuardRecovery(clock, { loseFinishAckAfterCommitOnce = false } = {}) {
  const intents = new Map();
  const events = [];
  let scheduledWakes = 0;
  let lostFinishAck = false;
  return {
    intents, events,
    get scheduledWakes() { return scheduledWakes; },
    async prepareMutation(identity, mutationId, expiresAt) {
      events.push({ type: "prepare", mutationId, at: clock.now, expiresAt });
      intents.set(mutationId, expiresAt);
    },
    async finishMutation(identity, mutationId) {
      events.push({ type: "finish", mutationId, at: clock.now });
      if (intents.delete(mutationId)) {
        scheduledWakes += 1;
        events.push({ type: "wake", mutationId, at: clock.now });
        if (loseFinishAckAfterCommitOnce && !lostFinishAck) {
          lostFinishAck = true;
          throw new Error("lost_finish_ack_after_commit");
        }
      }
    },
  };
}

test("D99.3 mutation guard renews before a later write when its durable intent is near expiry", async () => {
  const clock = { now: 1_000 };
  const recovery = fakeGuardRecovery(clock);
  const { db, committed } = fakeGuardD1(clock, recovery, { writeRun: async ({ sql, at }) => {
    if (/UPDATE/.test(sql)) clock.now = at + 9_500;
    return { meta: { changes: 1 } };
  } });
  await withBotMutationGuard({ roomId, roomCode }, recovery, async () => {
    await db.prepare("UPDATE rooms SET phase = ? WHERE id = ?").bind("response", roomId).run();
    await db.prepare("INSERT INTO bot_work (room_id) VALUES (?)").bind(roomId).run();
  }, { now: () => clock.now, uuid: (() => { let n = 100; return () => id(n++); })() });
  assert.equal(committed.length, 2);
  assert.equal(recovery.events.filter(({ type }) => type === "prepare").length, 2,
    "the second write gets a renewed durable intent before it starts");
  assert.equal(recovery.events.filter(({ type }) => type === "finish").length, 2,
    "the authenticated request finishes every intent it owns");
  assert.equal(recovery.intents.size, 0);
});

test("D99.3 late authenticated commit after intent expiry records a fresh reconciliation wake", async () => {
  const clock = { now: 1_000 };
  const recovery = fakeGuardRecovery(clock);
  const { db, committed } = fakeGuardD1(clock, recovery, { writeRun: async ({ at, recovery: active, clock: fakeClock }) => {
    fakeClock.now = at + 10_001;
    for (const [mutationId, expiresAt] of active.intents) {
      if (expiresAt <= fakeClock.now) active.intents.delete(mutationId);
    }
    return { meta: { changes: 1 } };
  } });
  await withBotMutationGuard({ roomId, roomCode }, recovery, async () => {
    await db.prepare("UPDATE rooms SET phase = ? WHERE id = ?").bind("target_card", roomId).run();
  }, { now: () => clock.now, uuid: (() => { let n = 200; return () => id(n++); })() });
  assert.equal(committed.length, 1, "the authentic canonical write commits once");
  assert.deepEqual([...recovery.events.filter(({ type }) => ["prepare", "wake"].includes(type)).map(({ type }) => type)],
    ["prepare", "prepare", "wake"],
    "after the original intent expires, the request creates and finishes one fresh post-commit wake intent");
  assert.equal(recovery.intents.size, 0);
  assert.equal(recovery.scheduledWakes, 1);
});

test("D99.3 no-op reads create no mutation intent and a post-commit lost finish acknowledgement still rearms coverage", async () => {
  const readClock = { now: 1_000 };
  const readRecovery = fakeGuardRecovery(readClock);
  const readDb = fakeGuardD1(readClock, readRecovery).db;
  await withBotMutationGuard({ roomId, roomCode }, readRecovery,
    () => readDb.prepare("SELECT id FROM rooms WHERE id = ?").bind(roomId).first(),
    { now: () => readClock.now, uuid: () => id(300) });
  assert.equal(readRecovery.events.length, 0, "read-only polling does not create an intent or wake");

  const writeClock = { now: 1_000 };
  const writeRecovery = fakeGuardRecovery(writeClock, { loseFinishAckAfterCommitOnce: true });
  const writeDb = fakeGuardD1(writeClock, writeRecovery).db;
  await withBotMutationGuard({ roomId, roomCode }, writeRecovery,
    () => writeDb.prepare("UPDATE rooms SET phase = ? WHERE id = ?").bind("play", roomId).run(),
    { now: () => writeClock.now, uuid: (() => { let n = 400; return () => id(n++); })() });
  assert.equal(writeRecovery.events.filter(({ type }) => type === "wake").length, 2,
    "the first intent committed before its acknowledgement was lost; the replacement intent is then durably finished");
  assert.equal(writeRecovery.events.filter(({ type }) => type === "prepare").length, 2);
  assert.equal(writeRecovery.intents.size, 0, "neither the lost-ack original nor its replacement is left pending");
});

test("D99 failed state persistence cannot acknowledge a durable completion", async () => {
  const runtime = setup();
  const { ticket, runToken } = await claimedTicket(runtime);
  runtime.failNextStatePut();
  await assert.rejects(() => runtime.complete(ticket, runToken, { kind: "committed_or_stale", next: nextBot(runtime) }));
  assert.equal(runtime.values.get(storageKey).state, "running");
});
