import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { FOUR_BOT_SMOKE_HANDS_BY_SEAT, runFourBotHeadless } from "./four-bot-headless-integration.mjs";
import { advanceBotProgressTracker, createBotProgressTracker } from "../bot-headless-observer.mjs";
import { baseUrl, card, query, request, requestForViewer, quote, roomCardCount, seedPlayingGame, sql, state } from "./harness.mjs";

const ACTIVE_RUNTIME_STATES = new Set(["scheduled", "issued", "running", "retry_scheduled"]);
const roomsCreatedInTest = [];
let queuePaused = false;

afterEach(async () => {
  for (const room of roomsCreatedInTest.splice(0)) {
    if (room.token && room.code && room.roomId) {
      const cleanupDeadline = Date.now() + 10_000;
      let stopped;
      do {
        stopped = await request("stop_all_bot_test", { code: room.code, token: room.token, roomId: room.roomId });
        if (stopped.status === 200 && ["closed", "already_terminal"].includes(stopped.data?.closure)
          && stopped.data?.runtimeIdle === true && stopped.data?.pendingWorkCount === 0
          && stopped.data?.claimedWorkCount === 0 && stopped.data?.leaseActive === false
          && stopped.data?.alarmCleared === true) break;
        if (stopped.status !== 202 || stopped.data?.closure !== "pending") {
          assert.fail(`Test Mode lifecycle cleanup failed: ${JSON.stringify(stopped.data)}`);
        }
        if (Date.now() < cleanupDeadline) await new Promise((resolve) => setTimeout(resolve, 50));
      } while (Date.now() < cleanupDeadline);
      assert.equal(stopped.status, 200, `Test Mode lifecycle did not close before cleanup deadline: ${JSON.stringify(stopped.data)}`);
    }
    await runtimeControl("hold-room", room);
  }
  await resumeQueue();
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

async function localLifecycleStatus(room) {
  return await runtimeControl("lifecycle-status", room);
}

async function waitForLifecycleClosed(room, timeoutMs = 6_000) {
  const deadline = Date.now() + timeoutMs;
  let latest;
  while (Date.now() < deadline) {
    latest = await localLifecycleStatus(room);
    if (latest.lifecycle?.closure === "closed" && latest.alarmAt === null) return latest;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.fail(`the automatic Durable Object Alarm did not close the Test Mode room: ${JSON.stringify(latest)}`);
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

async function createSeededRuntimeRoom(label, { runtimeTest = {}, players, deck, discard, turnSeat } = {}) {
  const response = await fetch(`${baseUrl}/__test/seed-playing-game`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ botRuntime: true, runtimeTest, ...(turnSeat !== undefined ? { turnSeat } : {}),
      ...(players ? { players } : {}), ...(deck ? { deck } : {}), ...(discard ? { discard } : {}) }),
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

async function pauseQueue() {
  if (queuePaused) return;
  const result = await runtimeControl("pause-queue");
  assert.equal(result.paused, true);
  queuePaused = true;
}

async function resumeQueue() {
  if (!queuePaused) return;
  const result = await runtimeControl("resume-queue");
  assert.equal(result.paused, false);
  queuePaused = false;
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

function seededRoomProgress(room) {
  return JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
    'pendingKind',json_extract(pending_json,'$.kind')) FROM rooms WHERE id=${quote(room.roomId)}`));
}

async function waitForSeededRoom(room, predicate, label, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  let latest;
  while (Date.now() < deadline) {
    latest = seededRoomProgress(room);
    if (predicate(latest)) return latest;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`${label} did not complete within ${timeoutMs}ms: ${JSON.stringify(latest)}`);
}

function consumedBotActions(room) {
  return Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`));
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
    "allBotMode", "canonicalDueAt", "canonicalObligationKind", "currentActionKind", "eligibleBot",
    "heroComplete", "humanEligible", "phase", "publicEpoch", "revisionCorrelation", "roomId", "runtime",
    "seatCount", "selectedHeroCount", "status", "work",
  ].sort());
  assert.equal(view.allBotMode, true);
  assert.equal(view.humanEligible, false);
  assert.deepEqual(Object.keys(view.runtime).sort(), [
    "attempt", "dueAt", "durable", "generation", "lastError", "state", "ticketId", "transportAttempts", "watchdogAt",
  ].sort());
  assert.deepEqual(Object.keys(view.work).sort(), ["attempts", "claimedCount", "leaseUntil", "matchesCurrentAction", "nextDueAt", "pendingCount", "status"].sort());
  assert.equal(typeof view.work.matchesCurrentAction, "boolean");
  const serialized = JSON.stringify(view);
  assert.doesNotMatch(serialized, /"(?:hand|role|token|pending_json|private)"\s*:/i,
    "the observer must not expose private projection fields; public timer names such as discard_turn_handoff remain valid");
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

function physicalCardIds(roomId) {
  return query(`SELECT json_extract(z.card_json, '$.id') FROM (
    SELECT cards.value AS card_json FROM rooms r, json_each(r.deck_json) cards WHERE r.id=${quote(roomId)}
    UNION ALL SELECT cards.value FROM rooms r, json_each(r.discard_json) cards WHERE r.id=${quote(roomId)}
    UNION ALL SELECT cards.value FROM players p, json_each(p.hand_json) cards WHERE p.room_id=${quote(roomId)}
    UNION ALL SELECT cards.value FROM players p, json_each(p.judgement_json) cards WHERE p.room_id=${quote(roomId)}
    UNION ALL SELECT cards.value FROM players p, json_each(p.equipment_json) cards WHERE p.room_id=${quote(roomId)}
  ) z ORDER BY 1`).split("\n").filter(Boolean);
}

function undealtState(roomId) {
  const room = JSON.parse(query(`SELECT json_object('turnSeat',turn_seat,'turnEpoch',turn_epoch,'pending',pending_json,
    'deck',deck_json,'discard',discard_json,'log',log_json,'skillState',skill_state_json)
    FROM rooms WHERE id=${quote(roomId)}`));
  const players = query(`SELECT json_object('id',id,'hand',hand_json,'judgement',judgement_json,'equipment',equipment_json)
    FROM players WHERE room_id=${quote(roomId)} ORDER BY seat`).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { room, players };
}

function heroRoster(roomId) {
  return query(`SELECT json_object('id',id,'seat',seat,'role',role,'hero',hero)
    FROM players WHERE room_id=${quote(roomId)} AND seat>=0 ORDER BY seat`).split("\n").filter(Boolean).map(JSON.parse);
}

async function prepareFinalBotHeroTicket(label) {
  const room = await createAllBotTestRoom(label);
  const configured = await request("configure_test_hands", { ...room, presetId: "random", expectedRevision: 0 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  const started = await request("start", room);
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.room.status, "heroes");
  let ticket = await capturedTicket(room);
  for (let selected = 1; selected <= 3; selected += 1) {
    const result = await runtimeControl("run-ticket", room, { ticket });
    assert.equal(result.claim.disposition, "granted", JSON.stringify(result));
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND seat>=0 AND hero IS NOT NULL`)), selected);
    ticket = await capturedTicket(room, ticket.generation);
  }
  assert.equal(heroRoster(room.roomId).filter((player) => player.hero).length, 3);
  return { room, ticket };
}

async function createFourHumanMatch(label) {
  const created = await request("create", { name: `${label} host` });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const code = created.data.room.code;
  const humans = [{ code, token: created.data.token }];
  for (const name of ["Alice", "Bob", "Carol"]) {
    const joined = await request("join", { code, name: `${label} ${name}` });
    assert.equal(joined.status, 201, JSON.stringify(joined.data));
    humans.push({ code, token: joined.data.token });
  }
  const started = await request("start", { code, token: created.data.token });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  for (let selected = 0; selected < 4; selected += 1) {
    let choice;
    const deadline = Date.now() + 5_000;
    while (!choice && Date.now() < deadline) {
      for (const human of humans) {
        const view = await state(code, human.token);
        assert.equal(view.status, 200, JSON.stringify(view.data));
        if (view.data.status === "heroes" && view.data.isMyAction && view.data.myHeroOptions?.length) {
          choice = { human, heroId: view.data.myHeroOptions[0].id };
          break;
        }
      }
      if (!choice) await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.ok(choice, `${label} exposes one canonical human Hero chooser for selection ${selected + 1}`);
    const chosen = await request("choose_hero", { ...choice.human, heroId: choice.heroId });
    assert.equal(chosen.status, 200, JSON.stringify({ response: chosen.data,
      room: query(`SELECT json_object('status',status,'phase',phase,'turnEpoch',turn_epoch,'pending',pending_json,
        'maxPlayers',max_players,'roomId',id) FROM rooms WHERE code=${quote(code)}`),
      roster: query(`SELECT json_object('id',id,'seat',seat,'role',role,'hero',hero,'controller',controller_type,
        'isTestPlayer',is_test_player) FROM players WHERE room_id=(SELECT id FROM rooms WHERE code=${quote(code)}) ORDER BY seat`) }));
  }
  const final = await state(code, humans[0].token);
  assert.equal(final.status, 200, JSON.stringify(final.data));
  assert.equal(final.data.status, "playing", "the unfenced human-compatible canonical path starts the match");
  assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE code=${quote(code)}`)), 1);
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  return { code, roomId };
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

test("C07/D64 local headless smoke reaches four epochs and fifteen revisions on the automatic real Queue runtime", { timeout: 20_000 }, async () => {
  const startedAt = Date.now();
  let result;
  let createdRoom = null;
  try {
    result = await runFourBotHeadless({
      profile: "local-sustained",
      deadlineMs: 10_000,
      onRoomCreated: ({ roomId }) => {
        const code = query(`SELECT code FROM rooms WHERE id=${quote(roomId)}`);
        createdRoom = { code, roomId };
        roomsCreatedInTest.push({ code, roomId });
      },
    });
  } catch (error) {
    const room = roomsCreatedInTest.at(-1);
    const workRows = room ? query(`SELECT group_concat(status || ':' || coalesce(error_code,'') || ':' || attempts, ',') FROM bot_work WHERE room_id=${quote(room.roomId)}`) : "unavailable";
    const runtime = room ? (await localRuntimeStatus(room.roomId, room.code)).data : null;
    throw new Error(`${error instanceof Error ? error.message : "smoke failed"}\nlocalWork=${workRows}; localRuntime=${JSON.stringify(runtime)}`);
  }
  assert.equal(result.heroComplete, true);
  assert.equal(result.status, "playing");
  assert.equal(result.roomId, createdRoom.roomId, "the observer identity is preserved for exact post-run cleanup");
  assert.equal(result.closure, "closed", "local sustained smoke verifies its room was automatically closed");
  assert.ok(result.turnEpochs >= 4);
  assert.ok(result.committedRevisions >= 15);
  console.log(JSON.stringify({ case: "D64-local-headless-smoke", elapsedMs: Date.now() - startedAt,
    turnEpochs: result.turnEpochs, committedRevisions: result.committedRevisions }));
});

test("C01 a persisted defeat handoff advances one epoch and performs the successor Bot action automatically", { timeout: 12_000 }, async () => {
  const room = await createSeededRuntimeRoom("C01 defeat handoff", {
    runtimeTest: { checkpoint: "defeat_handoff", testDeliveryBudget: 2 },
    turnSeat: 1,
    players: [
      { name: "Lord", role: "Lord", hero: "guan-yu" },
      { name: "Defeated Loyalist", role: "Loyalist", hero: "simayi", alive: false, hp: 0, maxHp: 4 },
      { name: "Next Rebel", role: "Rebel", hero: "zhao-yun" },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun" },
    ],
  });
  const before = seededRoomProgress(room);
  assert.deepEqual(before, { status: "playing", phase: "resolving", turnSeat: 1, turnEpoch: 0, pendingKind: "defeat_handoff" });
  const after = await waitForSeededRoom(room,
    (state) => state.turnEpoch === 1 && consumedBotActions(room) >= 1,
    "C01 canonical defeat recovery and the next genuine Bot action");
  assert.equal(after.turnSeat, 2);
  assert.equal(after.turnEpoch, before.turnEpoch + 1, "the checkpoint creates exactly one genuine turn epoch");
  assert.equal(consumedBotActions(room), 1, "one successor action is committed by the real Bot runtime");
  assert.equal(after.pendingKind, null, "the internal defeat checkpoint has been consumed");
  assert.equal(query(`SELECT alive FROM players WHERE room_id=${quote(room.roomId)} AND seat=1`), "0",
    "the already committed defeat remains settled exactly once");
});

test("C02 Peach recovery resumes its canonical phase once without replaying HP or card effects", { timeout: 10_000 }, async () => {
  const peach = card("Peach", "c02-already-committed-peach");
  const room = await createSeededRuntimeRoom("C02 Peach recovery", {
    runtimeTest: { checkpoint: "peach_recovery", testDeliveryBudget: 1 },
    players: [
      { name: "Recovering Lord", role: "Lord", hero: "cao-cao", hp: 3, maxHp: 5 },
      { name: "Loyalist", role: "Loyalist", hero: "simayi" },
      { name: "Rebel", role: "Rebel", hero: "zhao-yun" },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun" },
    ],
    discard: [peach],
  });
  const completed = await waitForSeededRoom(room,
    (state) => state.phase === "play" && state.pendingKind === null,
    "C02 Peach checkpoint resume");
  assert.equal(completed.turnEpoch, 0, "a phase resume does not create an extra turn start");
  assert.equal(query(`SELECT hp FROM players WHERE room_id=${quote(room.roomId)} AND seat=0`), "3",
    "the already-committed recovery is not applied to HP a second time");
  assert.equal(physicalCardCount(room.roomId, peach.id), 1, "the committed Peach remains in exactly one physical zone");
  assert.equal(query(`SELECT COUNT(*) FROM rooms, json_each(rooms.discard_json) WHERE rooms.id=${quote(room.roomId)} AND json_extract(json_each.value,'$.id')=${quote(peach.id)}`), "1");
});

test("C03 a persisted turn-end checkpoint advances one canonical boundary and schedules its successor", { timeout: 12_000 }, async () => {
  const room = await createSeededRuntimeRoom("C03 turn end", {
    runtimeTest: { checkpoint: "turn_end", testDeliveryBudget: 2 },
  });
  const before = seededRoomProgress(room);
  const after = await waitForSeededRoom(room,
    (state) => state.turnEpoch === before.turnEpoch + 1 && consumedBotActions(room) >= 1,
    "C03 canonical turn-end resume and successor action");
  assert.equal(after.turnSeat, 1);
  assert.equal(after.turnEpoch, 1, "the turn-end checkpoint settles one turn boundary only");
  assert.equal(consumedBotActions(room), 1);
});

test("C04 unknown resolving ownership produces a typed runtime failure visible to the observer within ten seconds", { timeout: 12_000 }, async () => {
  const startedAt = Date.now();
  const room = await createSeededRuntimeRoom("C04 unknown resolving", {
    runtimeTest: { checkpoint: "unknown_resolving", testDeliveryBudget: 1 },
  });
  const failed = await waitForRuntime(room, (state) => state.state === "failed", "C04 invariant failure", 8_000);
  assert.equal(failed.lastError?.code, "unknown_resolving_checkpoint", JSON.stringify(failed));
  const observed = await observer(room.code, room.token);
  assert.equal(observed.status, 200, JSON.stringify(observed.data));
  assert.equal(observed.data.canonicalObligationKind, "unknown_resolving_checkpoint",
    "the actual observer reports the canonical invariant that caused runtime failure");
  const result = advanceBotProgressTracker(createBotProgressTracker(startedAt),
    { ...observed.data, allBotMode: true }, Date.now());
  assert.equal(result.failure.code, "runtime_failed");
  assert.ok(Date.now() - startedAt < 10_000, "the actual observer surfaces the typed runtime invariant inside D76's grace");
});

test("C05 canonical discard hold remains scheduled at its persisted deadline", { timeout: 8_000 }, async () => {
  const room = await createSeededRuntimeRoom("C05 timer hold", {
    runtimeTest: { timerHandoffMs: 5_000, testDeliveryBudget: 1 },
    discard: [card("Dodge", "c05-prior-discard")],
  });
  const deadline = Number(query(`SELECT json_extract(pending_json,'$.deadline') FROM rooms WHERE id=${quote(room.roomId)}`));
  const scheduled = await waitForRuntime(room, (state) => state.state === "scheduled", "C05 canonical timer hold", 2_000);
  assert.equal(scheduled.dueAt, deadline, "a future public handoff is scheduled at its stored canonical due time");
  const before = seededRoomProgress(room);
  const view = await observer(room.code, room.token);
  assert.equal(view.status, 200, JSON.stringify(view.data));
  assertSanitizedObserver(view.data);
  assert.deepEqual(seededRoomProgress(room), before, "read-only observation does not settle or rewrite the held timer");
});

test("C05 mixed normal room remains idle while its canonical Hero decision belongs to the human", { timeout: 15_000 }, async () => {
  const created = await request("create", { name: "C05 mixed human host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const code = created.data.room.code;
  const hostId = created.data.room.meId;
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  for (let index = 0; index < 3; index += 1) {
    const added = await request("add_bot", { code, token: created.data.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const started = await request("start", { code, token: created.data.token });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const deadline = Date.now() + 10_000;
  let state = started.data.room;
  while (Date.now() < deadline && state.status === "heroes" && state.currentAction?.actorId !== hostId) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const response = await fetch(`${baseUrl}/api/rooms?${new URLSearchParams({ code, token: created.data.token })}`);
    assert.equal(response.status, 200);
    state = await response.json();
  }
  assert.equal(state.status, "heroes");
  assert.equal(state.currentAction?.actorId, hostId, "the current legal Hero chooser is the seated human");
  let runtime;
  try {
    runtime = await waitForRuntime({ roomId, code }, (value) => value.state === "idle", "C05 mixed human wait idle", 8_000);
  } catch (error) {
    const latest = (await localRuntimeStatus(roomId, code)).data;
    const work = query(`SELECT group_concat(status || ':' || coalesce(error_code,'') || ':' || attempts, ',') FROM bot_work WHERE room_id=${quote(roomId)}`);
    const progress = seededRoomProgress({ roomId });
    const current = await fetch(`${baseUrl}/api/rooms?${new URLSearchParams({ code, token: created.data.token })}`);
    const currentData = await current.json();
    const view = { status: currentData.status, phase: currentData.phase ?? null,
      currentActionKind: currentData.currentAction?.kind ?? null,
      currentActionIsHost: currentData.currentAction?.actorId === hostId };
    throw new Error(`${error instanceof Error ? error.message : "C05 runtime did not idle"}\nlocalWork=${work}; localProgress=${JSON.stringify(progress)}; localRuntime=${JSON.stringify(latest)}; observer=${JSON.stringify(view)}`);
  }
  assert.equal(runtime.state, "idle", JSON.stringify(runtime));
  assert.ok(!runtime.lastError, JSON.stringify(runtime));
});

test("B3 ZY02 a genuine Bot Fanjian waits for the real human target and resumes the same turn", { timeout: 30_000 }, async () => {
  const hostDraws = [card("Attack", "b3-human-target-draw-1", "♣"), card("Dodge", "b3-human-target-draw-2", "♦")];
  const sourceDraws = [card("Dodge", "b3-human-target-source-first", "♥"),
    card("Dodge", "b3-human-target-source-second", "♠"), card("Dodge", "b3-human-target-source-third", "♦")];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Lord", role: "Lord", hero: "cao-cao", hp: 5, maxHp: 5 },
      { name: "Zhou Yu Bot", role: "Rebel", hero: "zhou-yu" },
      { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", hp: 0, maxHp: 4, alive: false },
      { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", hp: 0, maxHp: 4, alive: false },
    ],
    turnSeat: 0,
    phase: "draw",
    deck: [...hostDraws, ...sourceDraws],
  });
  const room = { code: fixture.code, token: fixture.members[0].token };
  const roomId = fixture.fixture.roomId;
  const hostId = fixture.fixture.players[0].id;
  const sourceId = fixture.fixture.players[1].id;
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id WHERE room_id=${quote(roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='human' AND seat=0`)), 1,
    "the human target has a real authenticated player seat");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='bot' AND is_test_player=0 AND seat>0`)), 3,
    "the three opposing seats are genuine Bot identities");

  // This fixture setup finishes before any action or Bot work is created. From
  // the first human draw onward, Worker, Queue and the ordinary game handler
  // own every transition.
  const humanTurn = await state(room.code, room.token);
  assert.equal(humanTurn.data.currentAction?.actorId, hostId, JSON.stringify(humanTurn.data.currentAction));
  assert.ok(humanTurn.data.currentAction?.legalActions?.includes("draw"), JSON.stringify(humanTurn.data.currentAction));
  const drew = await requestForViewer("draw", { code: room.code, token: room.token }, hostId);
  assert.equal(drew.status, 200, JSON.stringify(drew.data));
  const ended = await requestForViewer("end_turn", { code: room.code, token: room.token }, hostId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));

  const responseDeadline = Date.now() + 12_000;
  let targetView;
  while (Date.now() < responseDeadline) {
    targetView = await state(room.code, room.token);
    assert.equal(targetView.status, 200, JSON.stringify(targetView.data));
    if (targetView.data.currentAction?.kind === "trigger" && targetView.data.currentAction.actorId === hostId
      && targetView.data.currentAction.triggerOptions?.some((option) => option.effectId === "zhou_yu_fanjian_choice")) break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.equal(targetView.data.currentAction?.actorId, hostId, "the actual human target owns the mandatory skill choice");
  assert.equal(targetView.data.currentAction?.kind, "trigger");
  const choiceOption = targetView.data.currentAction.triggerOptions.find((option) => option.effectId === "zhou_yu_fanjian_choice");
  assert.equal(choiceOption.selection.type, "choice_and_target_cards");
  assert.ok(choiceOption.selection.eligibleKeys.includes("hand:0"), "the human receives an opaque source-hand key, not a card id");
  const hiddenSourceIds = sourceDraws.map(({ id }) => id);
  for (const id of hiddenSourceIds) assert.equal(JSON.stringify(targetView.data).includes(id), false, `${id} stays hidden before reveal`);
  const sourceWork = Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)} AND bot_id=${quote(sourceId)}
    AND status='consumed'`));
  assert.ok(sourceWork >= 1, "the source's turn was executed by durable Bot work");
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)} AND bot_id=${quote(hostId)}`)), 0,
    "a real human target is never represented by Bot work");
  await waitForRuntime({ roomId, code: room.code }, (runtime) => runtime.state === "idle",
    "the runtime yields while the canonical mandatory choice belongs to the human", 8_000);
  await pauseQueue();

  const submitted = await requestForViewer("trigger", { code: room.code, token: room.token,
    providerId: "zhou_yu_fanjian_choice", choice: "♥", cardKeys: ["hand:0"] }, hostId);
  assert.equal(submitted.status, 200, JSON.stringify(submitted.data));
  const after = await state(room.code, room.token);
  assert.equal(after.status, 200, JSON.stringify(after.data));
  assert.equal(after.data.pending, null, "the canonical human choice settles without leaving a response window");
  assert.equal(Number(query(`SELECT turn_seat FROM rooms WHERE id=${quote(roomId)}`)), 1,
    "the original Zhou Yu actor's turn resumes after the target choice");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(roomId)}`), "play");
  assert.equal(query(`SELECT json_extract(skill_state_json,'$.fanjianUsed') FROM rooms WHERE id=${quote(roomId)}`), "1");
  assert.equal(Number(query(`SELECT hp FROM players WHERE id=${quote(hostId)}`)), 5, "the matching suit causes no damage");
  const revealed = after.data.timeline.find((event) => event.type === "card" && event.action === "reveal"
    && hiddenSourceIds.includes(event.card?.id));
  assert.ok(revealed, "the selected card is revealed only after the real human choice commits");
  assert.equal(revealed.card.id, sourceDraws[0].id, "hand:0 transfers the first canonical draw without a client card id");
  assert.ok(after.data.myHand.some((held) => held.id === sourceDraws[0].id), "the chosen physical card transfers to the human exactly once");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(sourceId)}
    AND EXISTS (SELECT 1 FROM json_each(hand_json) WHERE json_extract(value,'$.id')=${quote(sourceDraws[0].id)})`)), 0,
    "the selected card is no longer in the source's private hand");
  assert.equal(roomCardCount(room.code, sourceDraws[0].id), 1,
    "the revealed card remains in exactly one physical zone");
});

test("D95 mixed human and genuine Bots automatically settle Lü Bu Dismantle target_card without client polling", {
  timeout: 40_000,
  skip: process.env.GAME_TEST_BOT_FAST_PACING === "true"
    ? "runs in the dedicated real-pacing API subprofile so the transient target_card checkpoint remains observable"
    : false,
}, async () => {
  const dismantle = card("Dismantle", "d95-mixed-lubu-dismantle");
  const hiddenTargetCards = [
    card("Peach", "d95-target-hidden-1", "♥"),
    card("Peach", "d95-target-hidden-2", "♦"),
    card("Peach", "d95-target-hidden-3", "♣"),
    card("Peach", "d95-target-hidden-4", "♠"),
  ];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Rebel", role: "Rebel", hero: "diao-chan", hand: [] },
      { name: "Cao Cao Lord Bot", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Lü Bu Loyalist Bot", role: "Loyalist", hero: "lü-bu", hand: [dismantle] },
      { name: "Guo Jia Renegade Bot", role: "Renegade", hero: "guo-jia", hand: hiddenTargetCards },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [
      card("Dodge", "d95-safe-draw-lord-1", "♠"), card("Peach", "d95-safe-draw-lord-2", "♣"),
      card("Peach", "d95-safe-draw-lubu-1", "♠"), card("Peach", "d95-safe-draw-lubu-2", "♣"),
      card("Dodge", "d95-safe-draw-guojia-1", "♣"), card("Peach", "d95-safe-draw-guojia-2", "♠"),
    ],
  });
  const room = { code: fixture.code, token: fixture.members[0].token };
  const roomId = fixture.fixture.roomId;
  const [humanId, lordId, sourceId, targetId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id WHERE room_id=${quote(roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='human' AND seat=0`)), 1,
    "the host is one real authenticated player seat");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='bot' AND is_test_player=0 AND seat>0`)), 3,
    "the other seats are three genuine Bot identities in a Normal game");
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`)), 0,
    "fixture identity setup finishes before any durable Bot work exists");

  const humanTurn = await state(room.code, room.token);
  assert.equal(humanTurn.status, 200, JSON.stringify(humanTurn.data));
  assert.equal(humanTurn.data.currentAction?.actorId, humanId);
  assert.equal(humanTurn.data.currentAction?.legalActions?.includes("end_turn"), true);
  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  const humanEndTurnTrigger = await state(room.code, room.token);
  assert.equal(humanEndTurnTrigger.status, 200, JSON.stringify(humanEndTurnTrigger.data));
  assert.equal(humanEndTurnTrigger.data.currentAction?.actorId, humanId);
  assert.equal(humanEndTurnTrigger.data.currentAction?.kind, "trigger");
  assert.deepEqual(humanEndTurnTrigger.data.currentAction.triggerOptions?.map(({ effectId }) => effectId),
    ["diao_chan_beauty_outshining_moon"], "the real human Diao Chan owns only her canonical optional end-turn trigger");
  const declinedTrigger = await requestForViewer("decline_trigger", room, humanId);
  assert.equal(declinedTrigger.status, 200, JSON.stringify(declinedTrigger.data));

  let runtimeSampleAt = 0;
  let lastRuntimeSample = null;
  const diagnosticSnapshot = async () => {
    const roomState = JSON.parse(query(`SELECT json_object(
      'status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'pendingKind',json_extract(pending_json,'$.kind'),
      'pendingActorId',json_extract(pending_json,'$.actorId'),
      'pendingTargetId',json_extract(pending_json,'$.targetId'),
      'continuationSourceId',json_extract(pending_json,'$.continuation.sourceId'),
      'effectKind',json_extract(pending_json,'$.continuation.effect.kind'),
      'effectTargetId',json_extract(pending_json,'$.continuation.effect.targetId'))
      FROM rooms WHERE id=${quote(roomId)}`));
    const work = JSON.parse(query(`SELECT COALESCE(json_group_array(json_object(
      'seat',p.seat,'status',w.status,'revision',w.action_revision,'availableAt',w.available_at,
      'attempts',w.attempts,'errorCode',w.error_code,'leaseUntil',w.lease_until)),json('[]'))
      FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=${quote(roomId)} ORDER BY w.created_at`));
    const scheduler = JSON.parse(query(`SELECT json_object('leaseUntil',lease_until,'actionsReserved',actions_reserved)
      FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`) || "null");
    if (Date.now() >= runtimeSampleAt) {
      const progress = await localRuntimeStatus(roomId, room.code);
      lastRuntimeSample = progress.status === 200 ? Object.fromEntries(Object.entries(progress.data)
        .filter(([key]) => !["roomId", "roomCode"].includes(key))) : { status: progress.status };
      runtimeSampleAt = Date.now() + 250;
    }
    return { room: roomState, work, scheduler, runtime: lastRuntimeSample };
  };

  const deadline = Date.now() + 35_000;
  let humanPassedNegation = false;
  let targetCardObserved = false;
  let targetCardRevision = null;
  let latest = await diagnosticSnapshot();
  while (Date.now() < deadline) {
    latest = await diagnosticSnapshot();
    if (latest.room.pendingKind === "negation_window"
      && latest.room.continuationSourceId === sourceId
      && latest.room.effectKind === "dismantle"
      && latest.room.effectTargetId === targetId) {
      const observedWindow = JSON.parse(query(`SELECT json_object(
        'phase',phase,'kind',json_extract(pending_json,'$.kind'),'windowId',json_extract(pending_json,'$.windowId'),
        'deadline',json_extract(pending_json,'$.deadline'),'sourceId',json_extract(pending_json,'$.continuation.sourceId'),
        'effectKind',json_extract(pending_json,'$.continuation.effect.kind'),
        'targetId',json_extract(pending_json,'$.continuation.effect.targetId'),
        'participantIds',json_extract(pending_json,'$.seatOrderPlayerIds'))
        FROM rooms WHERE id=${quote(roomId)}`));
      if (observedWindow.phase === "response" && observedWindow.kind === "negation_window"
        && observedWindow.sourceId === sourceId && observedWindow.effectKind === "dismantle"
        && observedWindow.targetId === targetId && Array.isArray(observedWindow.participantIds)
        && observedWindow.participantIds.includes(humanId)) {
        const responseView = await state(room.code, room.token);
        assert.equal(responseView.status, 200, JSON.stringify(responseView.data));
        // A Bot can commit the next canonical transition while this GET is in
        // flight. Only inspect or answer the exact window from the current D1
        // revision; a stale view is retried by the outer integration loop.
        if (responseView.data.currentAction?.kind !== "response"
          || responseView.data.currentAction?.negationWindowId !== observedWindow.windowId) continue;
        const currentWindowId = query(`SELECT json_extract(pending_json,'$.windowId') FROM rooms WHERE id=${quote(roomId)}`);
        if (currentWindowId !== observedWindow.windowId) continue;
        const humanSubmission = query(`SELECT submission_json FROM negation_window_submissions
          WHERE room_id=${quote(roomId)} AND window_id=${quote(observedWindow.windowId)} AND player_id=${quote(humanId)}`);
        if (humanSubmission) continue;
        const negationEligibility = JSON.parse(query(`SELECT json_object('alive',alive,'seat',seat,'hp',hp)
          FROM players WHERE id=${quote(humanId)}`));
        assert.ok(responseView.data.currentAction?.legalActions?.includes("decline_response"),
          `the authenticated living window participant receives the canonical Negation Pass even with no eligible Negation card: ${JSON.stringify({
            currentAction: responseView.data.currentAction,
            human: negationEligibility,
            window: observedWindow,
          })}`);
        assert.deepEqual(responseView.data.currentAction?.options ?? [], [],
          "the human has no Negation provider in this deterministic fixture");
        const passed = await request("decline_response", { ...room, windowId: observedWindow.windowId,
          context: { actionRevision: responseView.data.actionRevision, meId: responseView.data.meId,
            phase: responseView.data.phase, pendingKind: responseView.data.pending?.kind ?? null,
            actorId: responseView.data.actionPlayerId, windowId: observedWindow.windowId } });
        if (passed.status === 200) humanPassedNegation = true;
        else if (passed.status !== 409) assert.equal(passed.status, 200, JSON.stringify(passed.data));
      }
    }

    if (latest.room.pendingKind === "target_card" && latest.room.pendingActorId === sourceId) {
      if (!targetCardObserved) {
        await pauseQueue();
        targetCardObserved = true;
        assert.equal(queuePaused, true, "the target-card checkpoint is held only by the existing local Queue transport for deterministic inspection");
        const projection = await state(room.code, room.token);
        assert.equal(projection.status, 200, JSON.stringify(projection.data));
        targetCardRevision = projection.data.actionRevision ?? null;
        assert.equal(projection.data.currentAction?.actorId, sourceId,
          "the canonical target-card obligation belongs to Lü Bu, not the human host");
        assert.equal(projection.data.isMyAction, false, "the human host cannot choose on the Bot's behalf");
        assert.equal(latest.room.pendingTargetId, targetId, JSON.stringify(latest));
        const targetZones = query(`SELECT json_object('handCount',json_array_length(hand_json),
          'judgementCount',json_array_length(judgement_json),'equipment',equipment_json)
          FROM players WHERE id=${quote(targetId)}`);
        assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(targetId)}
          AND json_array_length(hand_json)=4 AND json_array_length(judgement_json)=0
          AND NOT EXISTS (SELECT 1 FROM json_each(players.equipment_json) AS equipment WHERE equipment.value IS NOT NULL)`)), 1,
        `the mandatory choice is over exactly four hidden hand cards and no public-zone cards: ${targetZones}`);
        for (const held of hiddenTargetCards) {
          assert.equal(JSON.stringify(projection.data).includes(held.id), false,
            "the human observer never receives the Bot target's hidden card identities");
        }
        const pendingTargetWork = JSON.parse(query(`SELECT COALESCE(json_group_array(json_object(
          'seat',p.seat,'status',w.status,'revision',w.action_revision,
          'createdAt',w.created_at,'availableAt',w.available_at)),json('[]'))
          FROM bot_work w JOIN players p ON p.id=w.bot_id
          WHERE w.room_id=${quote(roomId)} AND w.action_revision=${quote(targetCardRevision)}`));
        assert.equal(pendingTargetWork.length, 1, "the exact target_card revision has one durable successor before Queue delivery");
        assert.equal(pendingTargetWork[0].seat, 2);
        assert.equal(pendingTargetWork[0].status, "pending");
        const targetCardPacingMs = pendingTargetWork[0].availableAt - pendingTargetWork[0].createdAt;
        assert.ok(targetCardPacingMs >= 1_000 && targetCardPacingMs <= 4_000,
          `the genuine target-card decision retains normal sampled pacing; observed ${targetCardPacingMs}ms`);
        const durableRuntime = await localRuntimeStatus(roomId, room.code);
        assert.equal(durableRuntime.status, 200);
        assert.equal(durableRuntime.data.durable, true);
        assert.ok(["scheduled", "issued", "running", "retry_scheduled"].includes(durableRuntime.data.state),
          `the DO owns a durable successor at target_card: ${JSON.stringify({ state: durableRuntime.data.state,
            generation: durableRuntime.data.generation, dueAt: durableRuntime.data.dueAt })}`);
        await resumeQueue();
      }
    }

    const chosenCardDiscarded = Number(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json)
      WHERE rooms.id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(hiddenTargetCards[0].id)}`)) === 1;
    if (humanPassedNegation && chosenCardDiscarded && latest.room.status === "playing"
      && latest.room.turnSeat === 0 && latest.room.pendingKind === null) break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }

  latest = await diagnosticSnapshot();
  const failureEvidence = JSON.stringify({ humanPassedNegation, targetCardObserved, targetCardRevision, latest });
  assert.equal(humanPassedNegation, true, `the human Negation opportunity was not canonically passed: ${failureEvidence}`);
  assert.equal(targetCardObserved, true, `Lü Bu did not expose the required canonical target_card state: ${failureEvidence}`);
  assert.equal(latest.room.status, "playing", failureEvidence);
  assert.equal(latest.room.pendingKind, null, `Dismantle remained pending after the Queue continuation: ${failureEvidence}`);
  assert.equal(latest.room.turnSeat, 0, `the Bots did not hand the game back to the human: ${failureEvidence}`);
  assert.ok(Number(latest.room.turnEpoch) >= 2, `the ordinary turn epoch did not advance: ${failureEvidence}`);
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(lordId)}`), "bot");
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(sourceId)}`), "bot");
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(targetId)}`), "bot");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)} AND status='failed'`), "0",
    `the real Queue path must not leave failed Bot work: ${failureEvidence}`);
  const targetChoiceWork = latest.work.find(({ revision }) => revision === targetCardRevision);
  assert.ok(targetChoiceWork, `the target_card revision has one durable Bot Work row: ${failureEvidence}`);
  assert.equal(targetChoiceWork.seat, 2, "the exact target_card revision remains owned by Lü Bu at seat 2");
  assert.equal(targetChoiceWork.status, "consumed", `the durable target_card successor was consumed once: ${failureEvidence}`);
  assert.equal(latest.work.filter(({ revision }) => revision === targetCardRevision).length, 1,
    "the exact target_card revision is durably represented once");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)} AND bot_id=${quote(sourceId)} AND status='consumed'`) !== "0", true,
    "Lü Bu's target-card work and subsequent action were consumed by the real Queue");
  assert.equal(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json) WHERE rooms.id=${quote(roomId)}
    AND json_extract(value,'$.id')=${quote(dismantle.id)}`), "1", "the canonical Dismantle is paid exactly once");
  assert.equal(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json) WHERE rooms.id=${quote(roomId)}
    AND json_extract(value,'$.id')=${quote(hiddenTargetCards[0].id)}`), "1",
  "the Bot automatically selects the first opaque hand:N key through canonical settlement");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE id=${quote(targetId)}
    AND json_array_length(hand_json)=3 AND json_array_length(judgement_json)=0
    AND NOT EXISTS (SELECT 1 FROM json_each(players.equipment_json) AS equipment WHERE equipment.value IS NOT NULL)`), "1",
  "the target retains the other three private hand cards");
  for (const physical of [dismantle, ...hiddenTargetCards]) assert.equal(roomCardCount(room.code, physical.id), 1,
    `${physical.id} remains in exactly one physical zone`);
  const finalView = await state(room.code, room.token);
  assert.equal(finalView.status, 200, JSON.stringify(finalView.data));
  const remainingTargetHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(targetId)}`));
  for (const held of remainingTargetHand) assert.equal(JSON.stringify(finalView.data).includes(held.id), false,
    "cards still in the Bot target's private hand remain hidden after subsequent turns");
});

test("D95 screenshot repro: Lord Bot automatically settles Burning Bridges target_card against the human", {
  timeout: 40_000,
  skip: process.env.GAME_TEST_BOT_FAST_PACING === "true"
    ? "runs in the dedicated real-pacing API subprofile so the transient target_card checkpoint remains observable"
    : false,
}, async () => {
  const burningBridges = card("Dismantle", "d95-human-target-burning-bridges");
  const targetCards = [
    card("Peach", "d95-human-target-1", "♥"), card("Peach", "d95-human-target-2", "♦"),
    card("Peach", "d95-human-target-3", "♣"), card("Peach", "d95-human-target-4", "♠"),
  ];
  const fixture = await seedPlayingGame({
    players: [
      { name: "BOT 2", role: "Loyalist", hero: "zhao-yun", hand: [] },
      { name: "sv", role: "Rebel", hero: "lü-bu", hand: targetCards },
      { name: "BOT 3", role: "Lord", hero: "cao-cao", hand: [burningBridges] },
      { name: "BOT 4", role: "Renegade", hero: "guan-yu", hand: [] },
    ],
    turnSeat: 1,
    phase: "play",
    deck: [card("Dodge", "d95-human-target-safe-1"), card("Peach", "d95-human-target-safe-2", "♥")],
  });
  const room = { code: fixture.code, token: fixture.members[1].token };
  const roomId = fixture.fixture.roomId;
  const [bot2Id, humanId, sourceId, bot4Id] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id WHERE room_id=${quote(roomId)} AND seat!=1`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='human' AND seat=1`)), 1,
    "the targeted player is the one authenticated human seat");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='bot' AND is_test_player=0`)), 3,
    "the remaining seats are genuine Bot identities in a Normal game");
  assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(humanId)}`), "human");
  assert.equal(query(`SELECT controller_type FROM players WHERE id IN (${quote(bot2Id)},${quote(sourceId)},${quote(bot4Id)}) AND controller_type='human'`), "");

  const initial = await state(room.code, room.token);
  assert.equal(initial.status, 200, JSON.stringify(initial.data));
  assert.equal(initial.data.currentAction?.actorId, humanId, "the authenticated Rebel starts the real turn");
  assert.equal(initial.data.currentAction?.legalActions?.includes("end_turn"), true);
  const endedHumanTurn = await requestForViewer("end_turn", room, humanId);
  assert.equal(endedHumanTurn.status, 200, JSON.stringify(endedHumanTurn.data));

  const deadline = Date.now() + 30_000;
  let humanPassedNegation = false;
  let targetCardRevision = null;
  let targetCardObserved = false;
  let latest = null;
  const snapshot = () => JSON.parse(query(`SELECT json_object(
    'status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
    'pendingKind',json_extract(pending_json,'$.kind'),'pendingActorId',json_extract(pending_json,'$.actorId'),
    'pendingTargetId',json_extract(pending_json,'$.targetId'),
    'sourceId',json_extract(pending_json,'$.continuation.sourceId'),
    'effectKind',json_extract(pending_json,'$.continuation.effect.kind'),
    'effectTargetId',json_extract(pending_json,'$.continuation.effect.targetId')) FROM rooms WHERE id=${quote(roomId)}`));

  while (Date.now() < deadline) {
    latest = snapshot();
    if (latest.pendingKind === "negation_window" && latest.sourceId === sourceId
      && latest.effectKind === "dismantle" && latest.effectTargetId === humanId) {
      const responseView = await state(room.code, room.token);
      assert.equal(responseView.status, 200, JSON.stringify(responseView.data));
      if (responseView.data.currentAction?.kind === "response"
        && responseView.data.currentAction?.legalActions?.includes("decline_response")) {
        const passed = await request("decline_response", {
          ...room,
          windowId: responseView.data.currentAction.negationWindowId,
        });
        if (passed.status === 200) humanPassedNegation = true;
        else if (passed.status !== 409) assert.equal(passed.status, 200, JSON.stringify(passed.data));
      }
    }

    if (latest.pendingKind === "target_card" && latest.pendingActorId === sourceId) {
      targetCardObserved = true;
      const actionView = await state(room.code, room.token);
      assert.equal(actionView.status, 200, JSON.stringify(actionView.data));
      targetCardRevision = actionView.data.actionRevision ?? null;
      assert.equal(actionView.data.currentAction?.kind, "target_card");
      assert.equal(actionView.data.currentAction?.actorId, sourceId,
        "the canonical mandatory choice belongs to BOT 3, not the human target");
      assert.equal(latest.pendingTargetId, humanId,
        "the exact screenshot sequence targets the authenticated human");
      assert.equal(actionView.data.isMyAction, false, "the human target cannot choose on the Bot's behalf");
      assert.equal(actionView.data.myHand?.length, 4, "the human can still see their own private hand during the Bot choice");
      const targetPending = JSON.parse(query(`SELECT json_object(
        'cardKind',json_extract(pending_json,'$.cardKind'),
        'heldCardIds',json_extract(pending_json,'$.heldCards'),
        'sourceId',json_extract(pending_json,'$.sourceId'),
        'targetId',json_extract(pending_json,'$.targetId')) FROM rooms WHERE id=${quote(roomId)}`));
      assert.equal(targetPending.cardKind, "Dismantle", JSON.stringify(targetPending));
      assert.ok(targetPending.heldCardIds.some(({ id }) => id === burningBridges.id),
        `the target_card obligation must durably carry its paid physical Burning Bridges card: ${JSON.stringify(targetPending)}`);

      await pauseQueue();
      const work = JSON.parse(query(`SELECT COALESCE(json_group_array(json_object(
        'seat',p.seat,'status',w.status,'revision',w.action_revision,
        'createdAt',w.created_at,'availableAt',w.available_at)),json('[]'))
        FROM bot_work w JOIN players p ON p.id=w.bot_id
        WHERE w.room_id=${quote(roomId)} AND w.action_revision=${quote(targetCardRevision)}`));
      assert.equal(work.length, 1, "the target_card revision has exactly one durable successor");
      assert.equal(work[0].seat, 2, "BOT 3 owns the durable target-card work");
      assert.equal(work[0].status, "pending");
      assert.ok(work[0].availableAt - work[0].createdAt >= 1_000
        && work[0].availableAt - work[0].createdAt <= 4_000,
      `normal Bot pacing is retained: ${JSON.stringify(work[0])}`);
      const runtime = await localRuntimeStatus(roomId, room.code);
      assert.equal(runtime.status, 200);
      assert.equal(runtime.data.durable, true);
      assert.ok(ACTIVE_RUNTIME_STATES.has(runtime.data.state), JSON.stringify(runtime.data));
      await resumeQueue();
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }

  assert.equal(targetCardObserved, true, `the real Bot action never opened target_card: ${JSON.stringify(latest)}`);
  assert.equal(humanPassedNegation, true, "the only human passed the canonical Negation window before target_card");
  assert.ok(targetCardRevision, "the target-card action has an exact revision");

  const settleDeadline = Date.now() + 8_000;
  let settled = null;
  while (Date.now() < settleDeadline) {
    settled = snapshot();
    const handCount = Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(humanId)}`));
    if (settled.status === "playing" && settled.phase === "play" && settled.turnSeat === 2
      && settled.pendingKind === null && handCount === 3) {
      await pauseQueue();
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(settled.status, "playing", JSON.stringify(settled));
  assert.equal(settled.phase, "play", JSON.stringify(settled));
  assert.equal(settled.turnSeat, 2, "the target-card choice settles into BOT 3's ordinary play turn");
  assert.equal(settled.pendingKind, null, `the mandatory human-target choice must settle: ${JSON.stringify(settled)}`);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(humanId)}`)), 3,
    "the Bot removed exactly one card from the human's hand");
  const burningBridgesDiscardCount = Number(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json)
    WHERE rooms.id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`));
  assert.equal(burningBridgesDiscardCount, 1, `the real Burning Bridges card is paid exactly once: ${JSON.stringify({
    totalPhysicalCopies: roomCardCount(room.code, burningBridges.id),
    sourceHandCopies: query(`SELECT COUNT(*) FROM players,json_each(hand_json) WHERE players.id=${quote(sourceId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`),
    holderSeats: query(`SELECT group_concat(players.seat) FROM players,json_each(hand_json) WHERE players.room_id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`),
    equipmentCopies: query(`SELECT COUNT(*) FROM players,json_each(equipment_json) WHERE players.room_id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`),
    judgementCopies: query(`SELECT COUNT(*) FROM players,json_each(judgement_json) WHERE players.room_id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`),
    deckCopies: query(`SELECT COUNT(*) FROM rooms,json_each(deck_json) WHERE rooms.id=${quote(roomId)} AND json_extract(value,'$.id')=${quote(burningBridges.id)}`),
    discardCopies: burningBridgesDiscardCount,
    causalEnvelopeContainsCard: query(`SELECT CASE WHEN causal_envelope_json LIKE '%${burningBridges.id}%' THEN 1 ELSE 0 END FROM rooms WHERE id=${quote(roomId)}`),
    turn: settled.turnSeat,
    phase: settled.phase,
  })}`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json)
    WHERE rooms.id=${quote(roomId)} AND json_extract(value,'$.id') IN (${targetCards.map((targetCard) => quote(targetCard.id)).join(",")})`)), 1,
  "exactly one of the human's four hand cards is discarded by Burning Bridges");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}
    AND action_revision=${quote(targetCardRevision)} AND status='consumed'`), "1",
  "the durable target-card successor is consumed exactly once");
  for (const physical of [burningBridges, ...targetCards]) assert.equal(roomCardCount(room.code, physical.id), 1,
    `${physical.id} remains in exactly one physical zone`);

  await resumeQueue();
  const handoffDeadline = Date.now() + 8_000;
  let handedToNextBot = null;
  while (Date.now() < handoffDeadline) {
    handedToNextBot = snapshot();
    if (handedToNextBot.status === "playing" && handedToNextBot.phase === "play"
      && handedToNextBot.turnSeat === 3 && handedToNextBot.pendingKind === null) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(handedToNextBot.status, "playing", JSON.stringify(handedToNextBot));
  assert.equal(handedToNextBot.phase, "play", JSON.stringify(handedToNextBot));
  assert.equal(handedToNextBot.turnSeat, 3, "BOT 4 automatically receives the next turn");
  assert.equal(handedToNextBot.pendingKind, null, JSON.stringify(handedToNextBot));
});

test("D98 real mixed game advances Harvest after concurrent human timer races", {
  timeout: 60_000,
}, async () => {
  const sourceCard = card("BumperHarvest", "d98-source-harvest");
  const safeDraws = [
    card("Dodge", "d98-private-draw-1", "♠"), card("Peach", "d98-private-draw-2", "♣"),
    card("Dodge", "d98-private-draw-3", "♦"), card("Peach", "d98-private-draw-4", "♥"),
    card("Dodge", "d98-private-draw-5", "♣"), card("Peach", "d98-private-draw-6", "♠"),
  ];
  const revealed = [
    card("Dodge", "d98-harvest-pool-1", "♠"), card("Peach", "d98-harvest-pool-2", "♥"),
    card("Negation", "d98-harvest-pool-3", "♦"), card("Peach", "d98-harvest-pool-4", "♣"),
  ];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Zhang Liao", role: "Rebel", hero: "zhang-liao", hand: [] },
      { name: "Bot Lu Xun", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Bot Zhao Yun", role: "Renegade", hero: "zhao-yun", hand: [] },
      { name: "Bot Cao Cao", role: "Lord", hero: "cao-cao", hand: [sourceCard] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [...safeDraws, ...revealed],
  });
  const roomId = fixture.fixture.roomId;
  const [humanId, botOneId, botTwoId, sourceId] = fixture.fixture.players.map(({ id }) => id);
  const room = { code: fixture.code, token: fixture.members[0].token, roomId };
  try {
    sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
      WHERE room_id=${quote(roomId)} AND seat BETWEEN 1 AND 3`);
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}
      AND controller_type='human' AND seat=0`)), 1);
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}
      AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3`)), 3);
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`)), 0,
      "the real Normal-mode fixture is complete before any runtime work starts");

    const initial = await state(room.code, room.token);
    assert.equal(initial.data.currentAction?.actorId, humanId);
    assert.equal(initial.data.currentAction?.legalActions?.includes("end_turn"), true);
    const ended = await requestForViewer("end_turn", room, humanId);
    assert.equal(ended.status, 200, JSON.stringify(ended.data));
    const readCanonical = () => JSON.parse(query(`SELECT json_object(
      'status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'pending',pending_json) FROM rooms WHERE id=${quote(roomId)}`));
    const waitFor = async (predicate, label, timeoutMs = 42_000) => {
      const deadline = Date.now() + timeoutMs;
      let latest;
      while (Date.now() < deadline) {
        latest = readCanonical();
        const pending = latest.pending ? JSON.parse(latest.pending) : null;
        if (predicate(latest, pending)) return { latest, pending };
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const runtime = (await localRuntimeStatus(roomId, room.code)).data;
      const work = query(`SELECT group_concat(status || ':' || coalesce(error_code,'') || ':' || attempts, ',')
        FROM bot_work WHERE room_id=${quote(roomId)}`);
      assert.fail(`${label} timed out; canonical=${JSON.stringify(latest)}; runtime=${JSON.stringify(runtime)}; work=${work}`);
    };

    const post = async (action, extra = {}) => {
      const response = await fetch(`${baseUrl}/api/rooms`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, code: room.code, token: room.token, ...extra }),
      });
      return { status: response.status, data: await response.json() };
    };
    const waitForHarvestNegation = (actorId, label) => waitFor((_room, pending) => pending?.kind === "negation_window"
      && pending.continuation?.effect?.kind === "harvest_target"
      && pending.continuation?.effect?.pending?.actorId === actorId
      && pending.continuation?.effect?.pending?.sourceId === sourceId, label, 22_000);
    const passHumanHarvestNegation = async (actorId, label, raceTimers = false, failHarvestQueueAtSeat = null,
      failHarvestDispatchAtSeat = null) => {
      await waitForHarvestNegation(actorId, label);
      if (failHarvestQueueAtSeat !== null) {
        await runtimeControl("fail-next-queue-send", { roomId, code: room.code },
          { effect: "bumper_harvest", actorSeat: failHarvestQueueAtSeat });
      }
      if (failHarvestDispatchAtSeat !== null) {
        await runtimeControl("fail-next-harvest-dispatch", { roomId, code: room.code },
          { effect: "bumper_harvest", actorSeat: failHarvestDispatchAtSeat });
      }
      const humanWindow = await state(room.code, room.token);
      const windowId = humanWindow.data.currentAction?.negationWindowId;
      assert.equal(typeof windowId, "string", JSON.stringify(humanWindow.data.currentAction));
      assert.equal(humanWindow.data.currentAction?.legalActions?.includes("decline_response"), true,
        `the authenticated human has a legal Negation pass before actor seat ${actorId === sourceId ? 3 : actorId === humanId ? 0 : actorId === botOneId ? 1 : 2}`);
      const context = {
        actionRevision: humanWindow.data.actionRevision,
        meId: humanId,
        phase: humanWindow.data.phase,
        pendingKind: humanWindow.data.pending?.kind ?? null,
        actorId: humanWindow.data.actionPlayerId,
        windowId,
      };
      const passed = raceTimers
        ? await Promise.all([
          post("decline_response", { windowId, context }),
          post("advance_timers"),
          post("start_response_timer"),
        ])
        : [await post("decline_response", { windowId, context })];
      for (const response of passed) assert.ok([200, 409].includes(response.status), JSON.stringify(response.data));
    };

    await passHumanHarvestNegation(sourceId, "Human's legal Negation pass for Bot Cao Cao's first Harvest choice");
    await passHumanHarvestNegation(humanId, "Human's legal Negation pass for the Human's own Harvest choice");

    const humanChoice = await waitFor((_room, pending) => pending?.kind === "harvest" && pending.actorId === humanId,
      "the same human receives the next canonical Harvest choice");
    const humanChoicesBefore = humanChoice.pending.choices ?? [];
    const publicPool = humanChoice.pending.availableIds ?? [];
    assert.ok(publicPool.length > 0);
    assert.equal(humanChoicesBefore.some((choice) => choice.playerId === humanId), false);
    const selected = await request("choose_harvest", { code: room.code, token: room.token, cardId: publicPool[0] });
    assert.equal(selected.status, 200, JSON.stringify(selected.data));

    // Reproduce the reported race at the exact handoff after the human picks:
    // a valid pass and two timer endpoints may arrive together as Bot Lu Xun's
    // separate Harvest Negation window is being settled. Inject a Queue-send
    // failure in this Harvest continuation and a separate dispatch failure
    // when Lu Xun's mandatory card choice reaches the canonical dispatcher.
    await passHumanHarvestNegation(botOneId, "Human's legal Negation pass racing Bot Lu Xun's response timer", true, 1, 1);
    const botChoice = await waitFor((_room, pending) => pending?.kind === "harvest" && pending.actorId === botOneId,
      "Bot Lu Xun owns the third participant's real Harvest choice", 12_000);
    assert.equal(botChoice.latest.phase, "response");
    const downloadResponse = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "download_server_diagnostics", code: room.code, token: room.token }),
    });
    if (downloadResponse.status !== 200) assert.fail(`server diagnostics download: ${await downloadResponse.text()}`);
    const serverLog = await downloadResponse.json();
    assert.equal(serverLog.schemaVersion, 2);
    assert.equal(serverLog.captureEnabled, true);
    assert.equal(serverLog.currentState.canonical.readStatus, "ok");
    assert.equal(serverLog.currentState.canonical.obligation, "bot_action");
    assert.equal(serverLog.currentState.canonical.actorSeat, 1);
    assert.equal(serverLog.currentState.canonical.effect, "bumper_harvest");
    assert.equal(serverLog.currentState.exactActionWork.readStatus, "ok");
    assert.equal(serverLog.currentState.exactActionWork.exists, true);
    assert.ok(["pending", "claimed"].includes(serverLog.currentState.exactActionWork.status));
    assert.equal(typeof serverLog.currentState.exactActionWork.leaseActive, "boolean");
    assert.equal(serverLog.currentState.runtime.readStatus, "ok");
    assert.equal(serverLog.currentState.roomLease.readStatus, "ok");
    assert.equal(serverLog.currentState.capture.enabled, true);
    assert.equal(serverLog.recordsReadStatus, "ok");
    const serializedDiagnostics = JSON.stringify(serverLog);
    for (const privateValue of [room.token, room.code, roomId, humanId, botOneId, botTwoId, sourceId,
      ...safeDraws.map(({ id }) => id)]) assert.equal(serializedDiagnostics.includes(privateValue), false,
      `server diagnostics leaked ${privateValue}`);
    const unauthenticated = await post("download_server_diagnostics", { token: "" });
    assert.equal(unauthenticated.status, 403);
    const foreignRoom = await request("create", { name: "unrelated diagnostics viewer" });
    assert.equal(foreignRoom.status, 201);
    const crossRoom = await post("download_server_diagnostics", { token: foreignRoom.data.token });
    assert.equal(crossRoom.status, 403, "a valid session from another room cannot read this game's server diagnostics");

    await runtimeControl("drop-next-harvest-commit-ack", { roomId, code: room.code },
      { effect: "bumper_harvest", actorSeat: 2 });
    await passHumanHarvestNegation(botTwoId, "Human's legal Negation pass before Bot Zhao Yun's final Harvest choice");
    const finalBotChoice = await waitFor((_room, pending) => pending?.kind === "harvest" && pending.actorId === botTwoId,
      "Bot Zhao Yun owns the fourth participant's real Harvest choice", 12_000);

    const observedChoices = new Map();
    const recordChoices = () => {
      const pendingJson = query(`SELECT pending_json FROM rooms WHERE id=${quote(roomId)}`);
      const pending = pendingJson ? JSON.parse(pendingJson) : null;
      for (const choice of pending?.choices ?? []) observedChoices.set(choice.playerId, choice.cardId);
    };
    const completion = await waitFor((canonical, pending) => {
      recordChoices();
      if (pending?.kind === "harvest") for (const choice of pending.choices ?? []) observedChoices.set(choice.playerId, choice.cardId);
      return canonical.status === "playing" && canonical.phase === "play" && canonical.turnSeat === 3 && pending === null
        && canonical.turnEpoch === finalBotChoice.latest.turnEpoch;
    }, "automatic Harvest settlement and resumption of Cao Cao's existing turn", 15_000);
    assert.equal(completion.latest.turnEpoch, finalBotChoice.latest.turnEpoch);
    const completedDiagnosticsResponse = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "download_server_diagnostics", code: room.code, token: room.token }),
    });
    assert.equal(completedDiagnosticsResponse.status, 200);
    const completedDiagnostics = await completedDiagnosticsResponse.json();
    const openedHarvestChoices = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.stage === "harvest_choice_opened");
    assert.deepEqual(openedHarvestChoices.map(({ actorSeat }) => actorSeat), [3, 0, 1, 2],
      "the server download retains a separate opening for all four consecutive participants in order");
    const botOneStages = new Set(completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.actorSeat === 1).map(({ stage }) => stage));
    for (const stage of ["work_created", "work_claimed", "dispatch_started", "canonical_response",
      "dispatch_completed", "work_consumed", "cas_committed", "successor_scheduled"]) {
      assert.equal(botOneStages.has(stage), true, `the downloadable Bot 1 lifecycle contains ${stage}`);
    }
    const harvestQueueFailures = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.stage === "queue_send_failed" && record.result === "retry");
    assert.equal(harvestQueueFailures.length, 1,
      `the server download retains exactly one injected Harvest Queue failure: ${JSON.stringify(harvestQueueFailures)}`);
    const failedOperation = harvestQueueFailures[0];
    assert.equal(failedOperation.actorSeat, 1, "the injected failure targets the reported Lu Xun seat");
    const automaticRetryPublishes = completedDiagnostics.records.filter((record) => record.effect === "bumper_harvest"
      && record.operationRef === failedOperation.operationRef && record.actorSeat === failedOperation.actorSeat
      && record.generation === failedOperation.generation && record.stage === "queue_published"
      && record.attempt >= 2);
    assert.equal(automaticRetryPublishes.length, 1,
      "the same Harvest Bot obligation was republished once by its automatic alarm retry");
    const recoveredWork = completedDiagnostics.records.filter((record) => record.effect === "bumper_harvest"
      && record.operationRef === failedOperation.operationRef && record.actorSeat === failedOperation.actorSeat
      && record.stage === "work_consumed");
    assert.equal(recoveredWork.length, 1,
      "the transport- and dispatch-retried Harvest obligation was consumed exactly once through the canonical Worker action");
    const dispatchFailures = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.actorSeat === 1 && record.stage === "dispatch_completed"
      && record.dispatchOutcome === "failed" && record.blockedReason === "dispatch_error");
    assert.equal(dispatchFailures.length, 1,
      `the existing Worker dispatch path records exactly one injected Lu Xun Harvest failure: ${JSON.stringify(dispatchFailures)}`);
    assert.equal(dispatchFailures[0].participantIndex, 3,
      "the injected dispatch failure belongs to Lu Xun's third participant position in the Harvest choice order");
    assert.ok(dispatchFailures[0].candidateCount > 0,
      "the failed dispatch had a nonempty canonical Harvest candidate pool");
    const recoveredDispatch = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.operationRef === dispatchFailures[0].operationRef
      && record.actorSeat === 1 && record.stage === "dispatch_completed" && record.dispatchOutcome === "committed");
    assert.equal(recoveredDispatch.length, 1,
      "after the dispatch error, the same mandatory choice is dispatched once and committed canonically");
    const recoveredDispatchWork = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.operationRef === dispatchFailures[0].operationRef
      && record.actorSeat === 1 && record.stage === "work_consumed");
    assert.equal(recoveredDispatchWork.length, 1,
      "the retried mandatory Harvest work is consumed exactly once after dispatch failure");
    const droppedCommitAck = completedDiagnostics.records.find((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.actorSeat === 2 && record.stage === "dispatch_completed"
      && record.dispatchOutcome === "failed" && record.blockedReason === "dispatch_error");
    assert.ok(droppedCommitAck, "the second injected boundary loses the Bot's result after the real canonical choice commits");
    const committedBeforeDroppedAck = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.operationRef === droppedCommitAck.operationRef
      && record.stage === "canonical_response" && record.dispatchOutcome === "committed"
      && record.canonicalAction === "choose_harvest" && record.canonicalProofPresent === true);
    assert.equal(committedBeforeDroppedAck.length, 1,
      "the server trace proves the canonical card choice committed before its dispatch acknowledgement was lost");
    const staleAfterDroppedAck = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.operationRef === droppedCommitAck.operationRef
      && record.stage === "cas_rejected" && record.result === "stale" && record.workStatus === "stale");
    assert.equal(staleAfterDroppedAck.length, 1,
      "a fresh canonical actor/revision check stales the old leased work instead of replaying the committed Harvest choice");
    const consumedAfterDroppedAck = completedDiagnostics.records.filter((record) => record.schemaVersion === 2
      && record.effect === "bumper_harvest" && record.operationRef === droppedCommitAck.operationRef
      && record.stage === "work_consumed");
    assert.equal(consumedAfterDroppedAck.length, 0, "lost-ack work is not falsely reported consumed or executed twice");
    const dispatchRetryElapsedMs = Date.parse(recoveredDispatch[0].eventTimeUtc)
      - Date.parse(dispatchFailures[0].eventTimeUtc);
    assert.ok(Number.isFinite(dispatchRetryElapsedMs) && dispatchRetryElapsedMs >= 0);
    const retryElapsedMs = Date.parse(automaticRetryPublishes[0].eventTimeUtc)
      - Date.parse(failedOperation.eventTimeUtc);
    assert.ok(Number.isFinite(retryElapsedMs) && retryElapsedMs >= 0);
    console.log(JSON.stringify({ case: "D98-mixed-harvest-concurrent-fault-recovery", failedActorSeat: failedOperation.actorSeat,
      queueRetryElapsedMs: retryElapsedMs, dispatchRetryElapsedMs, sameQueueGeneration: true,
      queueConsumedOnce: true, dispatchConsumedOnce: true }));
    const finalView = await state(room.code, room.token);
    assert.equal(finalView.status, 200);
    const chosen = finalView.data.timeline?.find((event) => event.publicBumperHarvestSettlement)?.publicBumperHarvestSettlement?.participants;
    assert.ok(chosen, "the completed real game records a canonical public Harvest settlement");
    assert.equal(chosen.length, 4);
    assert.equal(observedChoices.size >= 4, true,
      `all four players chose exactly once before completion; observed=${JSON.stringify([...observedChoices.keys()].map((id) => id === humanId ? 0 : id === sourceId ? 3 : id === botOneId ? 1 : id === botTwoId ? 2 : -1))}`);
    assert.equal(new Set([...observedChoices.values()]).size, observedChoices.size,
      "one public Harvest card cannot be granted to two participants");
    for (const physical of [sourceCard, ...safeDraws, ...revealed]) assert.equal(roomCardCount(room.code, physical.id), 1,
      `${physical.id} remains in exactly one canonical physical card zone`);
    const botHandIds = JSON.parse(query(`SELECT json_group_array(json_extract(card.value, '$.id'))
      FROM players CROSS JOIN json_each(players.hand_json) AS card
      WHERE room_id=${quote(roomId)} AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3`));
    const stillPrivateDraws = safeDraws.filter(({ id }) => botHandIds.includes(id));
    for (const privateCard of stillPrivateDraws) assert.equal(JSON.stringify(finalView.data).includes(privateCard.id), false,
      "the authenticated human's final projection still hides cards that remain only in Bot hands");
  } finally {
    await runtimeControl("pause-queue");
  }
});

test("C08 legal Bot responders own a Negation window instead of leaving it to the deadline timer", { timeout: 10_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("C08 negation responder owner", {
      runtimeTest: { checkpoint: "negation_window", testDeliveryBudget: 1 },
      players: [
        { name: "Lord", role: "Lord", hero: "guan-yu" },
        { name: "Loyalist", role: "Loyalist", hero: "simayi" },
        { name: "Rebel", role: "Rebel", hero: "zhao-yun" },
        { name: "Renegade", role: "Renegade", hero: "xiahou-dun" },
      ],
    });
    const view = await observer(room.code, room.token);
    assert.equal(view.status, 200, JSON.stringify(view.data));
    assertSanitizedObserver(view.data);
    assert.equal(view.data.phase, "response");
    assert.equal(view.data.canonicalObligationKind, "bot_action",
      "the next legal Bot response/pass owns the window while the durable deadline remains a fallback");
    assert.equal(view.data.canonicalDueAt, null,
      "a response deadline must not replace the immediate eligible Bot action");
    assert.equal(view.data.eligibleBot, true);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("C09 the real Queue executes a Bot response from its canonical window projection", { timeout: 10_000 }, async () => {
  const room = await createSeededRuntimeRoom("C09 automatic negation response", {
    runtimeTest: { checkpoint: "negation_window" },
    players: [
      { name: "Lord", role: "Lord", hero: "guan-yu" },
      { name: "Loyalist", role: "Loyalist", hero: "simayi" },
      { name: "Rebel", role: "Rebel", hero: "zhao-yun" },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun" },
    ],
  });
  const deadline = Date.now() + 8_500;
  let runtime = null;
  while (Date.now() < deadline) {
    runtime = (await localRuntimeStatus(room.roomId, room.code)).data;
    if (consumedBotActions(room) > 0 || runtime.state === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const consumed = consumedBotActions(room);
  assert.ok(consumed > 0, `the automatic Queue did not commit the legal Bot response: ${JSON.stringify({ runtime, work: query(`SELECT group_concat(status || ':' || coalesce(error_code,'') || ':' || attempts, ',') FROM bot_work WHERE room_id=${quote(room.roomId)}`) })}`);
  assert.notEqual(runtime?.state, "failed", JSON.stringify(runtime));
});

test("C06 observer GET and duplicate Queue delivery settle a Peach recovery exactly once", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const peach = card("Peach", "c06-duplicate-recovery-peach");
    const room = await createSeededRuntimeRoom("C06 duplicate delivery", {
      runtimeTest: { checkpoint: "peach_recovery", testDeliveryBudget: 1 },
      players: [
        { name: "Recovering Lord", role: "Lord", hero: "cao-cao", hp: 3, maxHp: 5 },
        { name: "Loyalist", role: "Loyalist", hero: "simayi" },
        { name: "Rebel", role: "Rebel", hero: "zhao-yun" },
        { name: "Renegade", role: "Renegade", hero: "xiahou-dun" },
      ],
      discard: [peach],
    });
    const checkpoint = query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`);
    const beforeEpoch = seededRoomProgress(room).turnEpoch;
    const ticket = await capturedTicket(room);
    for (let index = 0; index < 3; index += 1) {
      const view = await observer(room.code, room.token);
      assert.equal(view.status, 200, JSON.stringify(view.data));
      assertSanitizedObserver(view.data);
      assert.equal(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`), checkpoint,
        "observer reads alone never advance a private recovery checkpoint");
    }
    const first = await runtimeControl("run-ticket", room, { ticket });
    assert.equal(first.claim.disposition, "granted");
    assert.equal(seededRoomProgress(room).pendingKind, null);
    const afterFirst = (await observer(room.code, room.token)).data;
    const duplicate = await runtimeControl("run-ticket", room, { ticket });
    assert.ok(["covered", "stale"].includes(duplicate.claim.disposition), JSON.stringify(duplicate));
    const afterDuplicate = (await observer(room.code, room.token)).data;
    assert.equal(afterDuplicate.revisionCorrelation, afterFirst.revisionCorrelation,
      "duplicate delivery cannot create a second canonical public revision");
    assert.equal(seededRoomProgress(room).turnEpoch, beforeEpoch);
    assert.equal(query(`SELECT hp FROM players WHERE room_id=${quote(room.roomId)} AND seat=0`), "3");
    assert.equal(physicalCardCount(room.roomId, peach.id), 1);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("P02 a mixed human-plus-three-Bot lobby waits for the human Hero choice, then resumes automatically", { timeout: 20_000 }, async () => {
  const created = await request("create", { name: "P02 mixed hero controller" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { code: created.data.room.code, token: created.data.token };
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(room.code)}`);
  for (let index = 0; index < 3; index += 1) {
    const added = await request("add_bot", { ...room, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const started = await request("start", room);
  assert.equal(started.status, 200, JSON.stringify(started.data));

  const deadline = Date.now() + 10_000;
  let humanHero = null;
  let humanEligibleAt = null;
  while (Date.now() < deadline && !humanHero) {
    const view = await state(room.code, room.token);
    assert.equal(view.status, 200, JSON.stringify(view.data));
    if (view.data.status === "heroes" && view.data.isMyAction && view.data.myHeroOptions?.length) {
      humanEligibleAt = Date.now();
      const waiting = await waitForRuntime({ roomId, code: room.code }, (runtime) => runtime.state === "idle",
        "P02 runtime yields the canonical hero choice to the human", 3_000);
      assert.equal(waiting.state, "idle");
      const beforeRevision = view.data.actionRevision;
      const beforeHuman = view.data.players.find((player) => player.id === view.data.meId);
      assert.equal(beforeHuman.generalReady, false, "the server has not auto-selected for the human");
      await new Promise((resolve) => setTimeout(resolve, 150));
      const stillWaiting = await state(room.code, room.token);
      assert.equal(stillWaiting.data.status, "heroes");
      assert.equal(stillWaiting.data.isMyAction, true);
      assert.equal(stillWaiting.data.actionRevision, beforeRevision, "observer reads and Bot wakeups do not consume a human choice");
      const candidates = view.data.myHeroOptions.slice(0, 2).map((hero) => hero.id);
      const invalidHero = await request("choose_hero", { ...room, heroId: "not-an-offered-hero" });
      assert.equal(invalidHero.status, 400, "the shared canonical Hero helper rejects a candidate outside the actor's offered set");
      assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND id=${quote(view.data.meId)} AND hero IS NOT NULL`)), 0,
        "an invalid human choice changes no player row");
      const choiceAt = Date.now();
      const concurrentChoices = await Promise.all(candidates.map((heroId) => request("choose_hero", { ...room, heroId })));
      const acceptedChoices = concurrentChoices.flatMap((result, index) => result.status === 200 ? [candidates[index]] : []);
      assert.equal(acceptedChoices.length, 1, `the canonical Human CAS accepts exactly one concurrent offered choice: ${JSON.stringify(concurrentChoices.map(({ status }) => status))}`);
      assert.equal(concurrentChoices.filter(({ status }) => status === 409).length, 1,
        "the losing concurrent human choice is stale and cannot commit a second Hero");
      humanHero = acceptedChoices[0];
      assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND id=${quote(view.data.meId)} AND hero IS NOT NULL`)), 1);

      let completed = false;
      while (Date.now() < deadline) {
        const current = await state(room.code, room.token);
        assert.equal(current.status, 200, JSON.stringify(current.data));
        if (current.data.status === "playing" && current.data.players.every((player) => player.generalReady)) {
          const me = current.data.players.find((player) => player.id === current.data.meId);
          assert.equal(me.hero, humanHero, "the actual human selection remains the committed canonical Hero");
          const resumedBotChoices = Number(query(`SELECT COUNT(*) FROM bot_work w JOIN players p ON p.id=w.bot_id
            WHERE w.room_id=${quote(roomId)} AND p.controller_type='bot' AND w.created_at >= ${choiceAt}`));
          assert.ok(resumedBotChoices >= 1, "at least one Bot decision is durably scheduled after the human's genuine choice");
          const humanId = view.data.meId;
          const botHeroTimings = query(`SELECT json_object('seat',p.seat,'status',w.status,'createdAt',w.created_at,'committedAt',w.updated_at)
            FROM players p JOIN bot_work w ON w.room_id=p.room_id AND w.bot_id=p.id AND w.status='consumed'
            WHERE p.room_id=${quote(roomId)} AND p.controller_type='bot'
              AND w.decision_id=(SELECT committed_work.decision_id FROM bot_work committed_work
                WHERE committed_work.room_id=p.room_id AND committed_work.bot_id=p.id AND committed_work.status='consumed'
                ORDER BY committed_work.created_at DESC LIMIT 1)
            ORDER BY p.seat`).split("\n").filter(Boolean).map((line) => JSON.parse(line));
          assert.equal(botHeroTimings.length, 3, "each of the three real Bots has a consumed canonical Hero decision");
          assert.ok(botHeroTimings.every((entry) => entry.status === "consumed" && entry.committedAt >= entry.createdAt),
            `all three Bot Hero choices were committed through the runtime: ${JSON.stringify(botHeroTimings)}`);
          assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)} AND bot_id=${quote(humanId)}`)), 0,
            "a human Hero choice never creates or consumes Bot work");
          console.log(JSON.stringify({ case: "F02-mixed-normal-pace", roomId, humanWaitMs: choiceAt - humanEligibleAt,
            botHeroEligibilityToCommitMs: botHeroTimings.map((entry) => ({ seat: entry.seat,
              elapsedMs: entry.committedAt - entry.createdAt })), humanChoice: "real-api-immediate", bots: botHeroTimings.length }));
          completed = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const failureEvidence = completed ? null : {
        room: (await state(room.code, room.token)).data,
        runtime: (await localRuntimeStatus(roomId, room.code)).data,
        selections: query(`SELECT json_group_array(json_object('seat',seat,'controller',controller_type,'hero',hero)) FROM players WHERE room_id=${quote(roomId)}`),
        work: query(`SELECT json_group_array(json_object('seat',p.seat,'status',w.status,'error',w.error_code,'createdAt',w.created_at,'availableAt',w.available_at))
          FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=${quote(roomId)}`),
      };
      assert.equal(completed, true, `the ordinary Bot Scheduler resumes after the human choice: ${JSON.stringify(failureEvidence)}`);
    } else {
      assert.equal(view.data.status === "heroes" || view.data.status === "playing", true,
        `the mixed room entered an unexpected state: ${view.data.status}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  assert.ok(humanHero, "the canonical selection order must reach the seated human before any Bot can finish the roster");
});

test("F01 a JSON-shaped forged Bot Hero principal cannot enter the canonical fast path", { timeout: 10_000 }, async () => {
  const room = await createAllBotTestRoom("F01 forged principal");
  const result = await runtimeControl("forged-hero-principal", room, { botId: query(`SELECT id FROM players WHERE room_id=${quote(room.roomId)} AND controller_type='bot' ORDER BY seat LIMIT 1`) });
  assert.equal(result.result.kind, "failed");
  assert.equal(result.result.errorCode, "dispatch_rejected");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND hero IS NOT NULL`)), 0,
    "a serialized object has no in-process principal capability and cannot write a Hero");
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "forged input cannot reserve runtime work or Bot budget");
});

test("F04 interruption after the final Hero CAS recovers match initialization without another Hero commit", { timeout: 25_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createAllBotTestRoom("F04 last-hero recovery");
    const configured = await request("configure_test_hands", { ...room, presetId: "random", expectedRevision: 0 });
    assert.equal(configured.status, 200, JSON.stringify(configured.data));
    const started = await request("start", room);
    assert.equal(started.status, 200, JSON.stringify(started.data));

    let ticket = await capturedTicket(room);
    for (let selection = 1; selection <= 3; selection += 1) {
      const result = await runtimeControl("run-ticket", room, { ticket });
      assert.equal(result.claim.disposition, "granted", JSON.stringify(result));
      assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND seat>=0 AND hero IS NOT NULL`)), selection);
      ticket = await capturedTicket(room, ticket.generation);
    }

    const armed = await runtimeControl("interrupt-final-hero-before-begin-match", room);
    assert.equal(armed.armed, true);
    const interruptedTicket = ticket;
    const interrupted = await runtimeControl("run-ticket", room, { ticket: interruptedTicket });
    assert.equal(interrupted.claim.disposition, "granted", JSON.stringify(interrupted));
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "heroes",
      "the injected boundary leaves the last Hero durably selected while initial deal is still uncommitted");
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND seat>=0 AND hero IS NOT NULL`)), 4);
    assert.equal(Number(query(`SELECT COUNT(DISTINCT hero) FROM players WHERE room_id=${quote(room.roomId)} AND seat>=0 AND hero IS NOT NULL`)), 4,
      "the failed attempt does not select a second copy of a Hero");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 0,
      "the initial deal and turn do not partially commit before the recovery ticket");

    const recoveryTicket = await capturedTicket(room, interruptedTicket.generation);
    const recovered = await runtimeControl("run-ticket", room, { ticket: recoveryTicket });
    assert.equal(recovered.claim.disposition, "granted", JSON.stringify(recovered));
    const recoveredRoomStatus = query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`);
    assert.equal(recoveredRoomStatus, "playing", JSON.stringify({ recovered, runtime: (await localRuntimeStatus(room.roomId, room.code)).data,
      room: query(`SELECT json_object('status',status,'turnEpoch',turn_epoch,'phase',phase) FROM rooms WHERE id=${quote(room.roomId)}`),
      work: query(`SELECT json_group_array(json_object('status',status,'error',error_code,'attempts',attempts,'availableAt',available_at)) FROM bot_work WHERE room_id=${quote(room.roomId)}`) }));
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1,
      "the initial deal transition commits exactly once");
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND seat>=0 AND hero IS NOT NULL`)), 4);
    const replay = await runtimeControl("run-ticket", room, { ticket: interruptedTicket });
    assert.ok(["covered", "stale"].includes(replay.claim.disposition), JSON.stringify(replay));
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1,
      "replaying the interrupted ticket cannot deal or advance the initial turn twice");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("P03 concurrent duplicate Queue tickets cannot select two Heroes for one canonical revision", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createAllBotTestRoom("P03 concurrent hero selection");
    const configured = await request("configure_test_hands", { ...room, presetId: "random", expectedRevision: 0 });
    assert.equal(configured.status, 200, JSON.stringify(configured.data));
    const started = await request("start", room);
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const ticket = await capturedTicket(room);
    const [first, duplicate] = await Promise.all([
      runtimeControl("run-ticket", room, { ticket }),
      runtimeControl("run-ticket", room, { ticket }),
    ]);
    const results = [first, duplicate];
    assert.equal(results.filter((entry) => entry.claim.disposition === "granted").length, 1,
      "the Durable Object grants only one concurrent owner of the hero decision ticket");
    assert.ok(results.some((entry) => ["covered", "stale"].includes(entry.claim.disposition)), JSON.stringify(results));
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND hero IS NOT NULL`)), 1,
      "only the canonical current Bot has selected a Hero");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`)), 1,
      `duplicate Queue delivery cannot commit a second Hero action: ${JSON.stringify({ results,
        heroes: query(`SELECT json_group_array(json_object('seat',seat,'hero',hero)) FROM players WHERE room_id=${quote(room.roomId)}`),
        work: query(`SELECT json_group_array(json_object('status',status,'error',error_code,'attempts',attempts,'revision',action_revision,'budget',budget_reserved)) FROM bot_work WHERE room_id=${quote(room.roomId)}`) })}`);
    const before = query(`SELECT json_object('heroes',(SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND hero IS NOT NULL),
      'consumed',(SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'))`);
    const replay = await runtimeControl("run-ticket", room, { ticket });
    assert.ok(["covered", "stale"].includes(replay.claim.disposition), JSON.stringify(replay));
    assert.equal(query(`SELECT json_object('heroes',(SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND hero IS NOT NULL),
      'consumed',(SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'))`), before,
    "a later stale replay has no canonical side effect");
  } finally {
    await runtimeControl("resume-queue");
  }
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
    const stopping = await request("stop_all_bot_test", { code: room.code, token: room.token, roomId: room.roomId });
    assert.equal(stopping.status, 202, JSON.stringify(stopping.data));
    const completed = await runtimeControl("complete-held", room, { ticket, runToken: first.runToken });
    assert.equal(completed.completion.durable, true);
    const closed = await request("stop_all_bot_test", { code: room.code, token: room.token, roomId: room.roomId });
    assert.equal(closed.status, 200, JSON.stringify(closed.data));
    assert.equal(closed.data.closure, "closed");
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

test("T16 closed-room late writer cannot recreate Bot Work after an authorized lifecycle close", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("T16 late writer after close");
    const ticket = await capturedTicket(room);
    const before = JSON.parse(query(`SELECT json_object('phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'log',log_json,'pending',pending_json) FROM rooms WHERE id=${quote(room.roomId)}`));
    const auditBefore = Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}`));
    const result = await runtimeControl("run-ticket", room, {
      ticket, closeRoomBeforeWorkInsert: true, controllerToken: room.token,
    });

    assert.equal(result.claim.disposition, "granted");
    assert.deepEqual(result.result, { kind: "idle", reason: "terminal" },
      "the resumed execution rereads the closed room and returns terminal idle");
    assert.equal(result.completion.durable, true);
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`), "0");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`), "0",
      "the old execution cannot recreate any work row after the stop transaction");
    const after = JSON.parse(query(`SELECT json_object('phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'log',log_json,'pending',pending_json) FROM rooms WHERE id=${quote(room.roomId)}`));
    assert.equal(after.turnEpoch, before.turnEpoch, "no game revision/epoch is added after closure");
    assert.equal(after.log, before.log);
    assert.equal(after.pending, before.pending);
    assert.equal(Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key='all-bot-test-lifecycle-stop-v1'`)), 1, "closure writes exactly one lifecycle audit marker");
    assert.equal(Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key!='all-bot-test-lifecycle-stop-v1'`)), auditBefore, "the old writer adds no game audit event");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), 0,
      "closed-room late work does not reserve an action budget");
    const lifecycle = await localLifecycleStatus(room);
    assert.equal(lifecycle.lifecycle.closure, "closed");
    assert.equal(lifecycle.alarmAt, null, "the closed room has no Durable Object Alarm");
    assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}
      AND lease_token IS NOT NULL AND lease_until > ${Date.now()}`), "0", "no active room lease remains");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("T17 expired owner cannot insert, reserve, or claim after takeover; the successor acts once", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("T17 lease takeover");
    const ticket = await capturedTicket(room);
    const reservedBefore = Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`));
    const oldOwner = await runtimeControl("run-ticket", room, { ticket, takeoverBeforeWorkInsert: true });
    assert.equal(oldOwner.claim.disposition, "granted");
    assert.deepEqual(oldOwner.result.kind, "deferred");
    assert.equal(oldOwner.result.reason, "room_lease");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`), "0",
      "the expired owner cannot insert work after the new room lease is installed");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore,
      "the expired owner cannot reserve the Bot action budget");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts > 0`), "0",
      "the expired owner cannot claim an action");
    assert.ok(Number(query(`SELECT lease_until FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)) > Date.now(),
      "the simulated successor owns the short D1 lease until its expiry");

    const successorTicket = await capturedTicket(room, ticket.generation);
    const successor = await runtimeControl("run-ticket", room, { ticket: successorTicket });
    assert.equal(successor.claim.disposition, "granted");
    assert.ok(["committed_or_stale", "deferred"].includes(successor.result.kind), JSON.stringify(successor));
    assert.equal(consumedBotActions(room), 1, "the valid successor owner commits exactly one canonical Bot action");
    assert.equal(query(`SELECT MAX(attempts) FROM bot_work WHERE room_id=${quote(room.roomId)}`), "1");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore + 1);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q01 a failed reservation statement rolls back the Work claim and successor reserves exactly once", { timeout: 16_000 }, async () => {
  await runtimeControl("pause-queue");
  const trigger = `aip_d85_q01_${crypto.randomUUID().replaceAll("-", "")}`;
  try {
    const room = await createSeededRuntimeRoom("Q01 atomic reservation rollback");
    const firstTicket = await capturedTicket(room);
    const interrupted = await runtimeControl("run-ticket", room, { ticket: firstTicket, interruptBeforeWorkClaim: true });
    assert.equal(interrupted.claim.disposition, "granted");
    assert.equal(interrupted.result.kind, "retryable_error");
    const workId = query(`SELECT decision_id FROM bot_work WHERE room_id=${quote(room.roomId)} ORDER BY created_at LIMIT 1`);
    const retryTicket = await capturedTicket(room, firstTicket.generation);
    const reservedBefore = Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`));
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE decision_id=${quote(workId)}`), '{"status":"pending","budgetReserved":0,"attempts":0}');

    sql(`CREATE TRIGGER ${trigger} BEFORE UPDATE OF actions_reserved ON bot_room_scheduler
      WHEN OLD.room_id=${quote(room.roomId)} AND NEW.actions_reserved=OLD.actions_reserved+1
      BEGIN SELECT RAISE(ABORT, 'aip_d85_q01_reservation_statement_failed'); END`);
    const rejected = await runtimeControl("run-ticket", room, { ticket: retryTicket });
    assert.equal(rejected.claim.disposition, "granted");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore,
      "D1 batch rollback leaves the budget unchanged when its reservation statement fails");
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE decision_id=${quote(workId)}`), '{"status":"pending","budgetReserved":0,"attempts":0}',
    "the first batch statement cannot leave a claimed or marked Work row after the second fails");

    sql(`DROP TRIGGER ${trigger}`);
    const nextTicket = await capturedTicket(room, retryTicket.generation);
    const successor = await runtimeControl("run-ticket", room, { ticket: nextTicket });
    assert.equal(successor.claim.disposition, "granted");
    assert.ok(["committed_or_stale", "deferred"].includes(successor.result.kind), JSON.stringify(successor));
    assert.equal(consumedBotActions(room), 1, "the valid retry runs the canonical Bot action once");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore + 1);
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE decision_id=${quote(workId)}`), '{"status":"consumed","budgetReserved":1,"attempts":1}');
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${trigger}`);
    await runtimeControl("resume-queue");
  }
});

test("Q02 takeover between work read and claim fences the old owner and lets the new owner act once", { timeout: 16_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("Q02 claim takeover");
    const ticket = await capturedTicket(room);
    const reservedBefore = Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`));
    const oldOwner = await runtimeControl("run-ticket", room, { ticket, takeoverBeforeWorkClaim: true });
    assert.equal(oldOwner.claim.disposition, "granted");
    assert.equal(oldOwner.result.kind, "deferred", JSON.stringify(oldOwner.result));
    assert.equal(oldOwner.result.reason, "room_lease");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore);
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE room_id=${quote(room.roomId)}`), '{"status":"pending","budgetReserved":0,"attempts":0}',
    "the old lease cannot reserve budget, mark, or claim the pending work");

    const successorTicket = await capturedTicket(room, ticket.generation);
    const successor = await runtimeControl("run-ticket", room, { ticket: successorTicket });
    assert.equal(successor.claim.disposition, "granted");
    assert.ok(["committed_or_stale", "deferred"].includes(successor.result.kind), JSON.stringify(successor));
    assert.equal(consumedBotActions(room), 1);
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore + 1);
    assert.equal(query(`SELECT MAX(attempts) FROM bot_work WHERE room_id=${quote(room.roomId)}`), "1");
    const replay = await runtimeControl("run-ticket", room, { ticket });
    assert.ok(["covered", "stale"].includes(replay.claim.disposition), JSON.stringify(replay));
    assert.equal(consumedBotActions(room), 1, "duplicate delivery cannot execute the canonical action twice");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBefore + 1);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q03 cap denies unreserved work but permits a retry with its existing reservation", { timeout: 18_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const deniedRoom = await createSeededRuntimeRoom("Q03 cap unreserved");
    const deniedFirst = await capturedTicket(deniedRoom);
    const deniedInterrupted = await runtimeControl("run-ticket", deniedRoom,
      { ticket: deniedFirst, interruptBeforeWorkClaim: true });
    assert.equal(deniedInterrupted.claim.disposition, "granted");
    const deniedWorkId = query(`SELECT decision_id FROM bot_work WHERE room_id=${quote(deniedRoom.roomId)} ORDER BY created_at LIMIT 1`);
    const deniedTicket = await capturedTicket(deniedRoom, deniedFirst.generation);
    sql(`UPDATE bot_room_scheduler SET actions_reserved=400 WHERE room_id=${quote(deniedRoom.roomId)}`);
    const denied = await runtimeControl("run-ticket", deniedRoom, { ticket: deniedTicket });
    assert.equal(denied.result.kind, "failed", JSON.stringify(denied.result));
    assert.equal(denied.result.stage, "claim");
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE decision_id=${quote(deniedWorkId)}`), '{"status":"pending","budgetReserved":0,"attempts":0}');
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(deniedRoom.roomId)}`)), 400);
    assert.equal(consumedBotActions(deniedRoom), 0);

    const retryRoom = await createSeededRuntimeRoom("Q03 cap reserved retry");
    const retryFirst = await capturedTicket(retryRoom);
    const retryInterrupted = await runtimeControl("run-ticket", retryRoom,
      { ticket: retryFirst, interruptBeforeWorkClaim: true });
    assert.equal(retryInterrupted.claim.disposition, "granted");
    const retryWorkId = query(`SELECT decision_id FROM bot_work WHERE room_id=${quote(retryRoom.roomId)} ORDER BY created_at LIMIT 1`);
    const retryTicket = await capturedTicket(retryRoom, retryFirst.generation);
    const expiredAt = Date.now() - 1;
    sql(`UPDATE bot_work SET status='claimed', budget_reserved=1, attempts=1,
      lease_token='q03-expired-work-lease', lease_until=${expiredAt}, updated_at=${Date.now()}
      WHERE room_id=${quote(retryRoom.roomId)}`);
    sql(`UPDATE bot_room_scheduler SET actions_reserved=400 WHERE room_id=${quote(retryRoom.roomId)}`);
    const retried = await runtimeControl("run-ticket", retryRoom, { ticket: retryTicket });
    assert.equal(retried.claim.disposition, "granted");
    assert.ok(["committed_or_stale", "deferred"].includes(retried.result.kind), JSON.stringify(retried.result));
    assert.equal(consumedBotActions(retryRoom), 1, "the already-reserved retry completes at the cap");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(retryRoom.roomId)}`)), 400,
      "the retry consumes no additional budget reservation");
    assert.equal(query(`SELECT json_object('status',status,'budgetReserved',budget_reserved,'attempts',attempts)
      FROM bot_work WHERE decision_id=${quote(retryWorkId)}`), '{"status":"consumed","budgetReserved":1,"attempts":2}');
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q04 Test Mode close before claim leaves no live work, reserved budget, or game-state mutation", { timeout: 16_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("Q04 close before claim");
    const ticket = await capturedTicket(room);
    const before = undealtState(room.roomId);
    const nonLifecycleAuditBefore = Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key!='all-bot-test-lifecycle-stop-v1'`));
    const result = await runtimeControl("run-ticket", room, {
      ticket, closeRoomBeforeWorkClaim: true, controllerToken: room.token,
    });
    assert.equal(result.claim.disposition, "granted");
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`), "0");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), 0);
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND attempts>0`)), 0);
    assert.deepEqual(undealtState(room.roomId), before, "late claim cannot mutate the canonical game or physical card zones");
    assert.equal(Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key!='all-bot-test-lifecycle-stop-v1'`)), nonLifecycleAuditBefore,
    "closure adds no gameplay audit event from the old owner");
    const lifecycle = await localLifecycleStatus(room);
    assert.equal(lifecycle.lifecycle.closure, "closed");
    assert.equal(lifecycle.alarmAt, null);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q05 old final-Hero owner cannot deal after takeover; successor initializes the unchanged four-Hero roster once", { timeout: 22_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const { room, ticket } = await prepareFinalBotHeroTicket("Q05 final Hero takeover");
    const before = undealtState(room.roomId);
    const auditBefore = Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}`));
    const oldOwner = await runtimeControl("run-ticket", room, { ticket, lateTakeoverBeforeInitialDeal: true });
    assert.equal(oldOwner.claim.disposition, "granted");
    assert.equal(oldOwner.result.kind, "deferred", JSON.stringify(oldOwner.result));
    assert.equal(oldOwner.result.reason, "room_lease");
    assert.equal(Object.hasOwn(oldOwner.result, "commitProof"), false,
      "the zero-row initial-deal CAS cannot fabricate a canonical commit proof");
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "heroes");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 0);
    assert.deepEqual(undealtState(room.roomId), before, "old owner writes no deal, turn, log, hand, equipment, or card zone");
    assert.equal(Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}`)), auditBefore,
      "old owner writes no game audit event after losing the lease");
    const selectedHeroes = heroRoster(room.roomId).map((player) => player.hero);
    assert.equal(selectedHeroes.length, 4);
    assert.ok(selectedHeroes.every(Boolean));
    assert.equal(new Set(selectedHeroes).size, 4);

    const successorTicket = await capturedTicket(room, ticket.generation);
    const successor = await runtimeControl("run-ticket", room, { ticket: successorTicket });
    assert.equal(successor.claim.disposition, "granted");
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "playing");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1);
    assert.deepEqual(heroRoster(room.roomId).map((player) => player.hero), selectedHeroes,
      "the successor recovers the already-completed roster without selecting again");
    const cards = physicalCardIds(room.roomId);
    assert.equal(cards.length, 108);
    assert.equal(new Set(cards).size, 108, "the single canonical deal conserves all 108 unique physical cards");
    const replay = await runtimeControl("run-ticket", room, { ticket });
    assert.ok(["covered", "stale"].includes(replay.claim.disposition), JSON.stringify(replay));
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1);
    assert.equal(new Set(physicalCardIds(room.roomId)).size, 108);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q06 authorized Test Mode closure after the final Hero prevents a late initial deal", { timeout: 22_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const { room, ticket } = await prepareFinalBotHeroTicket("Q06 close before initial deal");
    const before = undealtState(room.roomId);
    const reservedBeforeClose = Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`));
    const nonLifecycleAuditBefore = Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key!='all-bot-test-lifecycle-stop-v1'`));
    const closedOwner = await runtimeControl("run-ticket", room, {
      ticket, closeRoomBeforeInitialDeal: true, controllerToken: room.token,
    });
    assert.equal(closedOwner.claim.disposition, "granted");
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 0);
    assert.deepEqual(undealtState(room.roomId), before, "closed room receives no initial deal or physical card movement");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`), "0");
    assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)), reservedBeforeClose + 1,
      "only the final Bot Hero action's reservation predates closure; closing cannot reserve an initial-deal action");
    assert.equal(Number(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)}
      AND event_key!='all-bot-test-lifecycle-stop-v1'`)), nonLifecycleAuditBefore);
    const lifecycle = await localLifecycleStatus(room);
    assert.equal(lifecycle.lifecycle.closure, "closed");
    assert.equal(lifecycle.alarmAt, null);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("Q07 concurrent initialization commits one deal and the unfenced human path remains canonical", { timeout: 45_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const { room, ticket } = await prepareFinalBotHeroTicket("Q07 initial-deal race");
    const raced = await runtimeControl("run-ticket", room, { ticket, raceInitialDealAttempts: true });
    assert.equal(raced.claim.disposition, "granted");
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "playing");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1,
      "competing canonical initial-deal CAS attempts produce one epoch transition");
    assert.equal(heroRoster(room.roomId).filter((player) => player.hero).length, 4);
    const cards = physicalCardIds(room.roomId);
    assert.equal(cards.length, 108);
    assert.equal(new Set(cards).size, 108, "the winning deal contains each of the 108 physical cards once");

    const humanRoom = await createFourHumanMatch("Q07 human canonical initialization");
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(humanRoom.roomId)}
      AND controller_type='human' AND hero IS NOT NULL`), "4");
    assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(humanRoom.roomId)}`)), 1,
      "human final selection still uses the canonical no-runtime-fence initial-deal path");
    const humanCards = physicalCardIds(humanRoom.roomId);
    assert.equal(humanCards.length, 108);
    assert.equal(new Set(humanCards).size, 108);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("R21 timer-only handoff advances from its actual DO alarm and R27 observer reads do not mutate it", { timeout: 15_000 }, async () => {
  const room = await createSeededRuntimeRoom("R21-R27", {
    runtimeTest: { timerHandoffMs: 8_000 }, discard: [card("Dodge", "r21-prior-discard", "♠")],
  });
  const before = JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,'turnEpoch',turn_epoch) FROM rooms WHERE id=${quote(room.roomId)}`));
  const canonicalDeadline = Number(query(`SELECT json_extract(pending_json,'$.deadline') FROM rooms WHERE id=${quote(room.roomId)}`));
  const scheduled = await waitForRuntime(room,
    (state) => state.state === "scheduled" && state.dueAt === canonicalDeadline,
    "R21 canonical timer checkpoint", 1_500);
  assert.ok(canonicalDeadline >= Date.now(), "the fixture's actual persisted handoff deadline is still in the future");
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
  const deadline = scheduled.dueAt + 4_000;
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

test("L01 an authenticated lifecycle smoke closes its own four-Bot room after healthy progress", { timeout: 15_000 }, async () => {
  const room = await createAllBotTestRoom("L01 lifecycle smoke");
  const configured = await request("configure_test_hands", { ...room, presetId: "custom", handsBySeat: FOUR_BOT_SMOKE_HANDS_BY_SEAT, expectedRevision: 0 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  const started = await request("start", { ...room, smokeLifecycle: true });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const progressDeadline = Date.now() + 8_000;
  while (Date.now() < progressDeadline && consumedBotActions(room) === 0) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(consumedBotActions(room) > 0, "the room must have real canonical Bot progress before stopping");
  const stopped = await request("stop_all_bot_test", { ...room, roomId: room.roomId });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
  assert.deepEqual(stopped.data, {
    roomId: room.roomId, closure: "closed", runtimeIdle: true,
    pendingWorkCount: 0, claimedWorkCount: 0, leaseActive: false, alarmCleared: true,
  });
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
  assert.equal(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)} AND event_key='all-bot-test-lifecycle-stop-v1'`), "1");
  const duplicate = await request("stop_all_bot_test", { ...room, roomId: room.roomId });
  assert.equal(duplicate.status, 200, JSON.stringify(duplicate.data));
  assert.equal(duplicate.data.closure, "closed");
  assert.equal(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)} AND event_key='all-bot-test-lifecycle-stop-v1'`), "1",
    "an idempotent repeated stop keeps exactly one non-presentation marker");
});

test("L02 invalid identity, credentials, ordinary rooms, and mixed Test Players cannot trigger close mutation", { timeout: 15_000 }, async () => {
  const room = await createAllBotTestRoom("L02 auth boundaries");
  const beforeStatus = await localRuntimeStatus(room.roomId, room.code);
  const beforeRoom = query(`SELECT json_object('status',status,'phase',phase,'epoch',turn_epoch,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`);
  const wrongToken = await request("stop_all_bot_test", { ...room, token: "invalid-controller-token", roomId: room.roomId });
  assert.equal(wrongToken.status, 403);
  const wrongCode = await request("stop_all_bot_test", { ...room, code: "ZZZZZ", roomId: room.roomId });
  assert.equal(wrongCode.status, 404);
  const wrongUuid = await request("stop_all_bot_test", { ...room, roomId: "10000000-0000-4000-8000-000000000001" });
  assert.equal(wrongUuid.status, 403);
  const afterStatus = await localRuntimeStatus(room.roomId, room.code);
  assert.deepEqual(afterStatus.data, beforeStatus.data, "unauthorized attempts leave Durable Object state unchanged");
  assert.equal(query(`SELECT json_object('status',status,'phase',phase,'epoch',turn_epoch,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`), beforeRoom);

  const ordinary = await request("create", { name: "L02 ordinary host" });
  assert.equal(ordinary.status, 201);
  const ordinaryId = query(`SELECT id FROM rooms WHERE code=${quote(ordinary.data.room.code)}`);
  const ordinaryStop = await request("stop_all_bot_test", { code: ordinary.data.room.code,
    token: ordinary.data.token, roomId: ordinaryId });
  assert.equal(ordinaryStop.status, 403);
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(ordinaryId)}`), "lobby");

  const mixed = await request("create", { name: "L02 mixed host" });
  const mixedRoom = { code: mixed.data.room.code, token: mixed.data.token };
  const mixedId = query(`SELECT id FROM rooms WHERE code=${quote(mixedRoom.code)}`);
  assert.equal((await request("add_test_players", { ...mixedRoom, count: 3 })).status, 200);
  assert.equal((await request("enable_test_room", mixedRoom)).status, 200);
  const mixedBefore = query(`SELECT json_object('status',status,'phase',phase,'epoch',turn_epoch) FROM rooms WHERE id=${quote(mixedId)}`);
  const mixedStop = await request("stop_all_bot_test", { ...mixedRoom, roomId: mixedId });
  assert.equal(mixedStop.status, 403);
  assert.equal(query(`SELECT json_object('status',status,'phase',phase,'epoch',turn_epoch) FROM rooms WHERE id=${quote(mixedId)}`), mixedBefore);
});

test("L03 an incomplete authorized Test Mode lobby closes after setup failure while a normal lobby remains open", { timeout: 12_000 }, async () => {
  const created = await request("create", { name: "L03 incomplete controller" });
  assert.equal(created.status, 201);
  const room = { code: created.data.room.code, token: created.data.token };
  const enabled = await request("enable_all_bot_test_mode", room);
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  assert.equal(enabled.data.room.players.length, 0);
  const stopped = await request("stop_all_bot_test", { ...room, roomId: enabled.data.roomId });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
  assert.equal(stopped.data.closure, "closed");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(enabled.data.roomId)}`), "finished");

  const normal = await request("create", { name: "L03 ordinary lobby" });
  const normalId = query(`SELECT id FROM rooms WHERE code=${quote(normal.data.room.code)}`);
  const refused = await request("stop_all_bot_test", { code: normal.data.room.code, token: normal.data.token, roomId: normalId });
  assert.equal(refused.status, 403);
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(normalId)}`), "lobby");
});

test("L05 a queued ticket issued before stop is stale and cannot execute afterward", { timeout: 15_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createAllBotTestRoom("L05 queued ticket stop");
    const before = await localRuntimeStatus(room.roomId, room.code);
    const started = await request("start", room);
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const ticket = await capturedTicket(room, before.data.generation);
    const stopped = await request("stop_all_bot_test", { ...room, roomId: room.roomId });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
    assert.equal(stopped.data.closure, "closed");
    const late = await runtimeControl("claim", room, { ticket });
    assert.equal(late.disposition, "stale");
    assert.equal(late.durable, true, "the Queue consumer can acknowledge the covered stale delivery");
    assert.equal(consumedBotActions(room), 0);
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("L06 a real running grant and admitted mutation intent hold closure; completion drains without a successor", { timeout: 15_000 }, async () => {
  await runtimeControl("pause-queue");
  let heldRoom;
  try {
    heldRoom = await createAllBotTestRoom("L06 active writer drain");
    const before = await localRuntimeStatus(heldRoom.roomId, heldRoom.code);
    const started = await request("start", heldRoom);
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const ticket = await capturedTicket(heldRoom, before.data.generation);
    const claim = await runtimeControl("claim", heldRoom, { ticket });
    assert.equal(claim.disposition, "granted");
    assert.equal(claim.durable, true);
    assert.equal(typeof claim.runToken, "string");
    const mutationId = crypto.randomUUID();
    await runtimeControl("prepare-test-mutation", heldRoom, { mutationId });
    const active = await localLifecycleStatus(heldRoom);
    assert.equal(active.state, "running", "the real Durable Object owns the claimed ticket");
    assert.equal(active.pendingIntentCount, 1, "a real mutation intent was admitted before the stop latch");

    const stopped = await request("stop_all_bot_test", { ...heldRoom, roomId: heldRoom.roomId });
    assert.equal(stopped.status, 202, JSON.stringify(stopped.data));
    assert.equal(stopped.data.closure, "pending");
    assert.equal(stopped.data.runtimeIdle, false);
    assert.notEqual(query(`SELECT status FROM rooms WHERE id=${quote(heldRoom.roomId)}`), "finished",
      "an admitted in-flight mutation intent must prevent premature room closure");

    const completed = await runtimeControl("complete-held", heldRoom, { ticket, runToken: claim.runToken });
    assert.equal(completed.completion.durable, true);
    assert.equal(completed.completion.status, "idle");
    await runtimeControl("finish-mutation", heldRoom, { mutationId });

    const final = await request("stop_all_bot_test", { ...heldRoom, roomId: heldRoom.roomId });
    assert.equal(final.status, 200, JSON.stringify(final.data));
    assert.equal(final.data.closure, "closed");
    assert.equal(consumedBotActions(heldRoom), 0, "the stopped decision did not commit a game action");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(heldRoom.roomId)} AND status IN ('pending','claimed')`), "0");
    assert.equal((await localLifecycleStatus(heldRoom)).lifecycle.closure, "closed");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("L08 a stop-latch interruption is recovered by the automatic Durable Object Alarm", { timeout: 12_000 }, async () => {
  const room = await createAllBotTestRoom("L08 stop latch recovery");
  await runtimeControl("lifecycle-control", room, { operation: "fault-after-stop-latch" });
  const interrupted = await request("stop_all_bot_test", { ...room, roomId: room.roomId });
  assert.equal(interrupted.status, 503, JSON.stringify(interrupted.data));
  const latched = await localLifecycleStatus(room);
  assert.equal(latched.lifecycle.closure, "draining");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "lobby",
    "the simulated interruption happened before canonical D1 close");
  const closed = await waitForLifecycleClosed(room);
  assert.equal(closed.lifecycle.closure, "closed");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
  assert.equal(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)} AND event_key='all-bot-test-lifecycle-stop-v1'`), "1");
});

test("L09 an interrupted DO persist after D1 close recovers without a duplicate history marker", { timeout: 12_000 }, async () => {
  const room = await createAllBotTestRoom("L09 post-D1 recovery");
  await runtimeControl("lifecycle-control", room, { operation: "fault-after-d1-close" });
  const interrupted = await request("stop_all_bot_test", { ...room, roomId: room.roomId });
  assert.equal(interrupted.status, 503, JSON.stringify(interrupted.data));
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished",
    "the injected process interruption occurs after the canonical D1 batch");
  assert.equal(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)} AND event_key='all-bot-test-lifecycle-stop-v1'`), "1");
  const closed = await waitForLifecycleClosed(room);
  assert.equal(closed.lifecycle.closure, "closed");
  assert.equal(closed.alarmAt, null);
  assert.equal(query(`SELECT COUNT(*) FROM game_audit WHERE room_id=${quote(room.roomId)} AND event_key='all-bot-test-lifecycle-stop-v1'`), "1");
});

test("L11 the fixed fallback Alarm closes a hosted Test Mode room after the runner stops", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createAllBotTestRoom("L11 runner-death fallback");
    const configured = await request("configure_test_hands", { ...room, presetId: "custom", handsBySeat: FOUR_BOT_SMOKE_HANDS_BY_SEAT, expectedRevision: 0 });
    assert.equal(configured.status, 200);
    const started = await request("start", { ...room, smokeLifecycle: true });
    assert.equal(started.status, 200, JSON.stringify(started.data));
    const armed = await localLifecycleStatus(room);
    assert.equal(armed.lifecycle.closure, "none");
    assert.ok(armed.lifecycle.smokeExpiresAt > Date.now());
    await runtimeControl("lifecycle-control", room, { operation: "expire-smoke-deadline" });
    const closed = await waitForLifecycleClosed(room);
    assert.equal(closed.lifecycle.closure, "closed");
    assert.equal(closed.alarmAt, null);
    assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "finished");
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("L12 closure freezes a resolving checkpoint and proves resource release without a post-close revision", { timeout: 12_000 }, async () => {
  await runtimeControl("pause-queue");
  try {
    const room = await createSeededRuntimeRoom("L12 resolving freeze", { runtimeTest: { checkpoint: "negation_window" } });
    const before = query(`SELECT json_object('phase',phase,'pending',pending_json,'epoch',turn_epoch,'log',log_json,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(room.roomId)}`);
    const cardsBefore = query(`SELECT group_concat(id || ':' || hand_json || ':' || judgement_json || ':' || equipment_json, '|') FROM (SELECT id,hand_json,judgement_json,equipment_json FROM players WHERE room_id=${quote(room.roomId)} ORDER BY seat)`);
    const stopped = await request("stop_all_bot_test", { code: room.code, token: room.token, roomId: room.roomId });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.data));
    assert.equal(stopped.data.runtimeIdle, true);
    assert.equal(stopped.data.pendingWorkCount, 0);
    assert.equal(stopped.data.claimedWorkCount, 0);
    assert.equal(stopped.data.leaseActive, false);
    const afterClose = query(`SELECT json_object('phase',phase,'pending',pending_json,'epoch',turn_epoch,'log',log_json,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(room.roomId)}`);
    const cardsAfter = query(`SELECT group_concat(id || ':' || hand_json || ':' || judgement_json || ':' || equipment_json, '|') FROM (SELECT id,hand_json,judgement_json,equipment_json FROM players WHERE room_id=${quote(room.roomId)} ORDER BY seat)`);
    assert.notEqual(JSON.parse(before).pending, null, "the fixture preserves an active resolving-response checkpoint");
    assert.equal(JSON.parse(afterClose).pending, JSON.parse(before).pending);
    assert.equal(JSON.parse(afterClose).epoch, JSON.parse(before).epoch);
    assert.equal(JSON.parse(afterClose).log, JSON.parse(before).log, "the cancellation marker is not appended to presentation history");
    assert.equal(JSON.parse(afterClose).deck, JSON.parse(before).deck);
    assert.equal(JSON.parse(afterClose).discard, JSON.parse(before).discard);
    assert.equal(cardsAfter, cardsBefore, "physical cards remain in their existing private zones");
    const closed = await localLifecycleStatus(room);
    assert.equal(closed.lifecycle.closure, "closed");
    assert.equal(closed.alarmAt, null);
    const frozen = query(`SELECT json_object('pending',pending_json,'epoch',turn_epoch,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(query(`SELECT json_object('pending',pending_json,'epoch',turn_epoch,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`), frozen,
      "a read-only post-close sample does not advance state");
    const frozenResources = query(`SELECT json_object('pending',pending_json,'epoch',turn_epoch,'log',log_json,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(room.roomId)}`);
    const staleTimers = await request("advance_timers", { code: room.code, token: room.token });
    assert.ok([200, 409].includes(staleTimers.status), JSON.stringify(staleTimers.data));
    assert.equal(query(`SELECT json_object('pending',pending_json,'epoch',turn_epoch,'log',log_json,'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(room.roomId)}`),
      frozenResources,
      "the terminal checkpoint remains inert after a stale timer request");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`), "0");
    assert.equal(Number(query(`SELECT COALESCE(MAX(lease_until),0) FROM bot_room_scheduler WHERE room_id=${quote(room.roomId)}`)) <= Date.now(), true);
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("L15 Normal Mode retains human-plus-three Bot admission and refuses Test Mode shutdown", { timeout: 12_000 }, async () => {
  const created = await request("create", { name: "L15 Normal Mode human" });
  assert.equal(created.status, 201);
  const room = { code: created.data.room.code, token: created.data.token };
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(room.code)}`);
  for (let index = 0; index < 3; index += 1) {
    const added = await request("add_bot", { ...room, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const fourth = await request("add_bot", { ...room, requestId: crypto.randomUUID() });
  assert.equal(fourth.status, 409);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)} AND controller_type='bot' AND is_test_player=0`), "3");
  const denied = await request("stop_all_bot_test", { ...room, roomId });
  assert.equal(denied.status, 403);
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(roomId)}`), "lobby");
});
