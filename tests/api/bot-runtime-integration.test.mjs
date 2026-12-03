import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { runFourBotHeadless } from "./four-bot-headless-integration.mjs";
import { baseUrl, card, query, request, quote } from "./harness.mjs";

const ACTIVE_RUNTIME_STATES = new Set(["scheduled", "issued", "running", "retry_scheduled"]);
const roomsCreatedInTest = [];

afterEach(async () => {
  for (const room of roomsCreatedInTest.splice(0)) await runtimeControl("hold-room", room);
});

async function observer(code, token) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const params = new URLSearchParams({ code, token, botRuntimeObserver: "1" });
    const response = await fetch(`${baseUrl}/api/rooms?${params}`, { signal: controller.signal });
    const data = await response.json();
    return { status: response.status, data };
  } finally {
    clearTimeout(timeout);
  }
}

async function localRuntimeStatus(roomId, roomCode) {
  const params = new URLSearchParams({ roomId, roomCode });
  const response = await fetch(`${baseUrl}/__test/bot-runtime-status?${params}`);
  return { status: response.status, data: await response.json() };
}

async function createAllBotTestRoom(label) {
  const created = await request("create", { name: `${label} controller` });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { code: created.data.room.code, token: created.data.token };
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(room.code)}`);
  const enabled = await request("enable_all_bot_test_mode", room);
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  assert.equal(enabled.data.room.players.length, 0, "the authenticated observer does not occupy a player seat");
  for (let index = 0; index < 4; index += 1) {
    const added = await request("add_bot", { ...room, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const fixture = { ...room, roomId };
  roomsCreatedInTest.push(fixture);
  return fixture;
}

async function createSeededRuntimeRoom(label, { runtimeTest = {}, players, deck, discard } = {}) {
  const response = await fetch(`${baseUrl}/__test/seed-playing-game`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ botRuntime: true, runtimeTest, ...(players ? { players } : {}), ...(deck ? { deck } : {}), ...(discard ? { discard } : {}) }),
    signal: AbortSignal.timeout(10_000),
  });
  const fixture = await response.json();
  assert.equal(response.status, 200, `${label} fixture: ${JSON.stringify(fixture)}`);
  assert.equal(typeof fixture.token, "string");
  assert.equal(typeof fixture.testControllerId, "string");
  const room = { ...fixture, roomId: fixture.roomId, code: fixture.code };
  roomsCreatedInTest.push(room);
  return room;
}

async function runtimeControl(op, room = null, extra = {}) {
  const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...(room ? { roomId: room.roomId, roomCode: room.code } : {}), ...extra }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await response.json();
  assert.equal(response.status, 200, `${op}: ${JSON.stringify(data)}`);
  return data;
}

async function waitForRuntime(room, predicate, label, timeoutMs = 9_000) {
  const deadline = Date.now() + timeoutMs;
  let latest;
  while (Date.now() < deadline) {
    const result = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(result.status, 200, `${label}: ${JSON.stringify(result.data)}`);
    latest = result.data;
    if (predicate(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(`${label} did not complete within ${timeoutMs}ms: ${JSON.stringify(latest)}`);
}

async function capturedTicket(room, afterGeneration = 0) {
  const deadline = Date.now() + 2_000;
  let latest;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "captured-ticket", roomId: room.roomId, roomCode: room.code }),
    });
    latest = await response.json();
    if (response.ok && latest.ticket.generation > afterGeneration) return latest.ticket;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Local Queue did not capture a ticket: ${JSON.stringify(latest)}`);
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function assertSanitizedObserver(view) {
  assert.deepEqual(Object.keys(view).sort(), [
    "canonicalDueAt", "currentActionKind", "eligibleBot", "heroComplete", "phase", "publicEpoch",
    "revisionCorrelation", "roomId", "runtime", "seatCount", "selectedHeroCount", "status", "work",
  ].sort());
  assert.deepEqual(Object.keys(view.runtime).sort(), [
    "attempt", "dueAt", "durable", "generation", "lastError", "state", "ticketId", "transportAttempts", "watchdogAt",
  ].sort());
  assert.deepEqual(Object.keys(view.work).sort(), ["attempts", "claimedCount", "leaseUntil", "matchesCurrentAction", "nextDueAt", "pendingCount"].sort());
  assert.equal(typeof view.work.matchesCurrentAction, "boolean");
  const serialized = JSON.stringify(view);
  assert.doesNotMatch(serialized, /hand|role|token|pending_json|private/i);
}

function physicalCardCount(roomId, cardId) {
  const room = query(`SELECT json_object('deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(roomId)}`);
  const roomZones = room ? [JSON.parse(room).deck ?? "[]", JSON.parse(room).discard ?? "[]"].flatMap((value) => JSON.parse(value)) : [];
  const playerZones = query(`SELECT json_object('hand',hand_json,'judgement',judgement_json,'equipment',equipment_json) FROM players WHERE room_id=${quote(roomId)}`)
    .split("\n").filter(Boolean).flatMap((value) => {
      const row = JSON.parse(value);
      return [...JSON.parse(row.hand || "[]"), ...JSON.parse(row.judgement || "[]"), ...Object.values(JSON.parse(row.equipment || "{}"))];
    });
  return [...roomZones, ...playerZones].filter((candidate) => candidate?.id === cardId).length;
}

test("R01 actual local Worker start automatically delivers Queue tickets and durably schedules a Bot successor", { timeout: 25_000 }, async () => {
  const room = await createAllBotTestRoom("R01");
  await runtimeControl("limit-queue-messages", room, { steps: 1 });
  const preset = await request("configure_test_hands", { ...room, presetId: "random", expectedRevision: 0 });
  assert.equal(preset.status, 200, JSON.stringify(preset.data));
  const started = await request("start", room);
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.room.status, "heroes");
  assert.equal(started.data.room.players.length, 4);
  const startRevision = started.data.room.actionRevision;
  assert.equal(typeof startRevision, "string");
  const startingRevisionCorrelation = await sha256Hex(startRevision);

  const deadline = Date.now() + 9_500;
  let latest = await observer(room.code, room.token);
  while (latest.status === 200 && Date.now() < deadline) {
    const view = latest.data;
    assertSanitizedObserver(view);
    const progressed = view.revisionCorrelation !== startingRevisionCorrelation;
    const durable = ACTIVE_RUNTIME_STATES.has(view.runtime.state)
      && (view.runtime.durable === true || view.work.pendingCount + view.work.claimedCount > 0);
    const firstBotCommitted = view.selectedHeroCount >= 1 && progressed;
    const successorDurable = view.work.pendingCount + view.work.claimedCount > 0;
    if (firstBotCommitted && durable && successorDurable && view.runtime.state !== "running") {
      assert.equal(view.work.matchesCurrentAction, true,
        "the authenticated observer must find the durable work row for the exact next eligible Bot and action revision");
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
    latest = await observer(room.code, room.token);
  }
  assert.equal(latest.status, 200, JSON.stringify(latest.data));
  assertSanitizedObserver(latest.data);
  assert.ok(ACTIVE_RUNTIME_STATES.has(latest.data.runtime.state), JSON.stringify(latest.data));
  assert.equal(latest.data.runtime.durable, true, "the next Queue/alarm obligation is durably represented by the Durable Object");
  assert.ok(latest.data.runtime.generation >= 1, JSON.stringify(latest.data.runtime));
  assert.ok(latest.data.work.pendingCount + latest.data.work.claimedCount > 0,
    "the completed first real Bot action left its canonical next work row durable");
  assert.ok(latest.data.selectedHeroCount >= 1, "the real canonical Hero-selection action was committed by the Worker");
  assert.notEqual(latest.data.status, "lobby");
  console.log(JSON.stringify({ case: "R01", elapsedMs: Date.now() - (deadline - 9_500), phase: latest.data.phase,
    runtimeState: latest.data.runtime.state, generation: latest.data.runtime.generation,
    pendingWork: latest.data.work.pendingCount, claimedWork: latest.data.work.claimedCount }));
});

test("D64 local headless smoke reaches four turn epochs and fifteen revisions on the real Queue runtime", { timeout: 20_000 }, async () => {
  const startedAt = Date.now();
  const result = await runFourBotHeadless({
    deadlineMs: 10_000,
    onRoomCreated: ({ code, token }) => {
      const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
      roomsCreatedInTest.push({ code, token, roomId });
    },
  });
  assert.equal(result.heroComplete, true);
  assert.equal(result.status, "playing");
  assert.ok(result.turnEpochs >= 4);
  assert.ok(result.committedRevisions >= 15);
  console.log(JSON.stringify({ case: "D64-local-headless-smoke", elapsedMs: Date.now() - startedAt,
    turnEpochs: result.turnEpochs, committedRevisions: result.committedRevisions }));
});

test("authenticated observer counts only genuine Bot seats and completes all four Hero selections", { timeout: 40_000 }, async () => {
  const room = await createAllBotTestRoom("observer-hero-count");
  const configured = await request("configure_test_hands", { ...room, presetId: "random", expectedRevision: 0 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  const started = await request("start", room);
  assert.equal(started.status, 200, JSON.stringify(started.data));

  const beganAt = Date.now();
  const deadline = beganAt + 30_000;
  let latest = await observer(room.code, room.token);
  while (latest.status === 200 && Date.now() < deadline) {
    assertSanitizedObserver(latest.data);
    assert.equal(latest.data.seatCount, 4, "the authenticated non-seated controller is not a Bot seat");
    assert.ok(latest.data.selectedHeroCount >= 0 && latest.data.selectedHeroCount <= 4);
    if (latest.data.heroComplete) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
    latest = await observer(room.code, room.token);
  }
  assert.equal(latest.status, 200, JSON.stringify(latest.data));
  assert.equal(latest.data.selectedHeroCount, 4, "the canonical Worker must select one Hero for each genuine Bot seat");
  assert.equal(latest.data.heroComplete, true, "the non-seated Test Mode controller cannot prevent Hero completion");
  console.log(JSON.stringify({ case: "observer-hero-count", elapsedMs: Date.now() - beganAt,
    seatCount: latest.data.seatCount, selectedHeroCount: latest.data.selectedHeroCount }));
});

test("R05 actual SQLite DO grants one active claim and covers the duplicate ticket", { timeout: 10_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("R05");
    const ticket = await capturedTicket(room);
    const first = await runtimeControl("claim", room, { ticket });
    const duplicate = await runtimeControl("claim", room, { ticket });
    assert.equal(first.disposition, "granted");
    assert.equal(duplicate.disposition, "covered");
    assert.equal(duplicate.durable, true);
    assert.equal(typeof first.runToken, "string");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts > 0`), "0",
      "duplicate active claims must not start a canonical action");
    assert.equal((await localRuntimeStatus(room.roomId, room.code)).data.state, "running");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R09 real DO Queue-send rejection retains one ticket and the automatic watchdog retry succeeds", { timeout: 12_000 }, async () => {
  const room = await createSeededRuntimeRoom("R09", { runtimeTest: { queueSendFailures: 1 } });
  const failedSend = await waitForRuntime(room, (state) => state.lastError?.code === "queue_send_failed", "R09 retained send failure", 1_500);
  assert.equal(failedSend.state, "issued");
  assert.equal(failedSend.transportAttempts, 1);
  assert.ok(failedSend.ticketId);
  const deadline = Date.now() + 8_000;
  let recovered;
  let committedActions = 0;
  while (Date.now() < deadline) {
    const status = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(status.status, 200, `R09 automatic Queue retry: ${JSON.stringify(status.data)}`);
    recovered = status.data;
    committedActions = Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`));
    if (committedActions > 0) break;
    assert.notEqual(recovered.lastError?.code, "transport_exhausted", JSON.stringify(recovered));
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.notEqual(recovered.lastError?.code, "transport_exhausted");
  assert.ok(committedActions > 0, `the retry must commit a canonical Bot action before passing: ${JSON.stringify(recovered)}`);
});

test("R11 claimed ticket with expired D1 lease recovers without a canonical commit", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("R11", { runtimeTest: { schedulerLeaseOffsetMs: -500 } });
    const oldTicket = await capturedTicket(room);
    const before = await observer(room.code, room.token);
    const claim = await runtimeControl("claim", room, { ticket: oldTicket });
    assert.equal(claim.disposition, "granted");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`), "0",
      "a crash after claim has not committed a D1 Bot action");
    const expired = await runtimeControl("expire-watchdog", room);
    assert.equal(expired.synthetic, true, "watchdog advancement is a labelled local synthetic alarm delivery");
    const recoveredTicket = await capturedTicket(room, oldTicket.generation);
    assert.ok(recoveredTicket.generation > oldTicket.generation);
    await runtimeControl("resume-queue");
    const delivered = await runtimeControl("run-ticket", room, { ticket: recoveredTicket });
    assert.equal(delivered.claim.disposition, "granted");
    assert.ok(["committed_or_stale", "deferred"].includes(delivered.result.kind));
    assert.notEqual((await observer(room.code, room.token)).data.revisionCorrelation, before.data.revisionCorrelation);
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts > 1`), "0");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R12 canonical commit before DO completion recovers without replaying a physical card", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const root = card("DrawTwo", "r12-drawtwo-root");
    const firstDraw = card("Dodge", "r12-draw-1", "♥");
    const secondDraw = card("Peach", "r12-draw-2", "♦");
    const room = await createSeededRuntimeRoom("R12", { players: [
        { name: "Draw Bot", role: "Rebel", hero: "xiahou-dun", hp: 3, maxHp: 4, hand: [root] },
        { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
        { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
        { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
      ], deck: [firstDraw, secondDraw, card("Dodge", "r12-bottom-1", "♣"), card("Dodge", "r12-bottom-2", "♠")] });
    const ticket = await capturedTicket(room);
    const lost = await runtimeControl("run-ticket", room, { ticket, dropComplete: true });
    assert.equal(lost.syntheticBoundary, "canonical_commit_before_do_complete");
    assert.equal(physicalCardCount(room.roomId, root.id), 1);
    assert.equal(physicalCardCount(room.roomId, firstDraw.id), 1);
    assert.equal(physicalCardCount(room.roomId, secondDraw.id), 1);
    assert.equal((await localRuntimeStatus(room.roomId, room.code)).data.state, "running");
    await runtimeControl("resume-queue");
    const expired = await runtimeControl("expire-watchdog", room);
    assert.equal(expired.synthetic, true);
    const successorDeadline = Date.now() + 8_000;
    while (Date.now() < successorDeadline
      && Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`)) < 2) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.ok(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`)) >= 2,
      "the recovered ticket executes a successor after the pre-completion crash");
    assert.equal(physicalCardCount(room.roomId, root.id), 1);
    assert.equal(physicalCardCount(room.roomId, firstDraw.id), 1);
    assert.equal(physicalCardCount(room.roomId, secondDraw.id), 1);
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts > 1`), "0");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R14 actual D1 room-lease contention defers to the lease expiry without an action attempt", { timeout: 10_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("R14", { runtimeTest: { schedulerLeaseOffsetMs: 650 } });
    const leaseUntil = Number(query(`SELECT lease_until FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`));
    const ticket = await capturedTicket(room);
    const attempted = await runtimeControl("run-ticket", room, { ticket });
    assert.equal(attempted.result.kind, "deferred");
    assert.equal(attempted.result.reason, "room_lease");
    const status = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(status.data.state, "scheduled");
    assert.equal(status.data.dueAt, leaseUntil);
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts > 0`), "0");
    await runtimeControl("resume-queue");
    await new Promise((resolve) => setTimeout(resolve, 700));
    assert.ok(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`)) >= 1);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R16 a late writer carrying an expired run fence is rejected by the canonical route", { timeout: 10_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("R16");
    const ticket = await capturedTicket(room);
    const completed = await runtimeControl("run-ticket", room, { ticket });
    assert.equal(completed.claim.disposition, "granted");
    const pending = JSON.parse(query(`SELECT json_object('decisionId',decision_id,'botId',bot_id,'revision',action_revision,'status',status,'attempts',attempts) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='pending' ORDER BY created_at DESC LIMIT 1`));
    assert.equal(pending.status, "pending");
    const fence = { runToken: completed.claim.runToken, roomLeaseToken: crypto.randomUUID(), workLeaseToken: crypto.randomUUID() };
    const response = await fetch(`${baseUrl}/__test/run-bot-step`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: room.code, botId: pending.botId, actionRevision: pending.revision,
        decisionId: pending.decisionId, runtimeFence: fence }),
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 409, await response.text());
    assert.equal(query(`SELECT attempts FROM bot_work WHERE decision_id=${quote(pending.decisionId)}`), "0");
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(pending.decisionId)}`), "pending");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R21 timer-only handoff advances from its actual DO alarm and R27 observer reads do not mutate it", { timeout: 10_000 }, async () => {
  const room = await createSeededRuntimeRoom("R21-R27", {
    runtimeTest: { timerHandoffMs: 3_000 }, discard: [card("Dodge", "r21-prior-discard", "♠")],
  });
  const before = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'turnEpoch',turn_epoch) FROM rooms WHERE id=${quote(room.roomId)}`));
  const scheduled = await waitForRuntime(room, (state) => state.state === "scheduled", "R21 timer checkpoint", 1_500);
  assert.ok(scheduled.dueAt >= Date.now());
  const observed = [];
  for (let index = 0; index < 3; index += 1) {
    const view = await observer(room.code, room.token);
    assert.equal(view.status, 200, JSON.stringify(view.data));
    assertSanitizedObserver(view.data);
    observed.push(JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'turnEpoch',turn_epoch) FROM rooms WHERE id=${quote(room.roomId)}`)));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(Date.now() < scheduled.dueAt, "read-only samples complete before the actual timer alarm");
  assert.deepEqual(observed, [before, before, before], "observer reads alone leave canonical revision checkpoint unchanged");
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline && Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)) <= before.turnEpoch) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const finalEpoch = Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`));
  assert.ok(finalEpoch > before.turnEpoch,
    `the canonical timer checkpoint advances automatically without observer-triggered mutation (epoch ${before.turnEpoch}->${finalEpoch}, runtime ${JSON.stringify(await localRuntimeStatus(room.roomId, room.code))}, room ${query(`SELECT json_object('phase',phase,'pending',pending_json,'status',status) FROM rooms WHERE id=${quote(room.roomId)}`)})`);
});

test("R24 mutation intent racing a real canonical commit survives completion and is then reconciled", { timeout: 10_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("R24");
    const ticket = await capturedTicket(room);
    const result = await runtimeControl("run-ticket", room, { ticket, raceMutation: true });
    assert.equal(result.claim.disposition, "granted");
    assert.equal(result.completion.durable, true);
    assert.ok(result.mutationId);
    const during = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(during.data.mutationIntentCount, 1);
    assert.equal(during.data.durable, true);
    await runtimeControl("finish-mutation", room, { mutationId: result.mutationId });
    await runtimeControl("resume-queue");
    await waitForRuntime(room, (state) => state.generation > ticket.generation && ["issued", "running", "scheduled", "idle"].includes(state.state),
      "R24 preserved successor obligation", 8_000);
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(result.result.next.decisionId)}`), "1",
      "the canonical successor decision remains represented in D1");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R02 unauthenticated and invalid start requests leave the real Durable Object idle", { timeout: 10_000 }, async () => {
  const room = await createAllBotTestRoom("R02");
  const before = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(before.status, 200, JSON.stringify(before.data));
  assert.equal(before.data.state, "idle");
  assert.equal(before.data.generation, 0);

  const denied = await request("start", { code: room.code, token: "invalid-controller-token" });
  assert.equal(denied.status, 403, JSON.stringify(denied.data));
  const invalid = await request("invalid_test_action", { code: room.code, token: room.token });
  assert.equal(invalid.status, 400, JSON.stringify(invalid.data));
  const after = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(after.status, 200, JSON.stringify(after.data));
  assert.equal(after.data.state, "idle");
  assert.equal(after.data.generation, 0);
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "lobby");
});

test("R03 a normal no-Bot room remains independent of Bot runtime state", { timeout: 10_000 }, async () => {
  const created = await request("create", { name: "R03 normal controller" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const code = created.data.room.code;
  const token = created.data.token;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  const read = await observer(code, token);
  assert.equal(read.status, 403, "the Bot runtime observer is reserved for an authenticated all-Bot Test Mode controller");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='bot'`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`), "0");
  const state = await request("start", { code, token });
  assert.notEqual(state.status, 200, "a normal room without a full player roster cannot start from this setup");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(roomId)}`), "lobby");
});
