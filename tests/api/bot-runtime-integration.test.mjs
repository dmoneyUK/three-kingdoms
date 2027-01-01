import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { afterEach, test } from "node:test";
import { classifyNormalAutomaticDrawObligation } from "../../app/api/rooms/canonical/obligations.ts";
import { FOUR_BOT_SMOKE_HANDS_BY_SEAT, runFourBotHeadless } from "./four-bot-headless-integration.mjs";
import { advanceBotProgressTracker, createBotProgressTracker } from "../bot-headless-observer.mjs";
import { advanceNegationWindow, baseUrl, card, query, request, requestForViewer, quote, roomCardCount, seedPlayingGame, sql, state } from "./harness.mjs";

const ACTIVE_RUNTIME_STATES = new Set(["scheduled", "issued", "running", "retry_scheduled"]);
const roomsCreatedInTest = [];
let queuePaused = false;
const localCompletionRooms = [];

function normalDrawClassificationFixture({ phase = "draw", actorKind = "human", actorSeat = 2, testRoom = actorKind === "test" } = {}) {
  const roomUuid = "11111111-1111-4111-8111-111111111111";
  const hostId = "22222222-2222-4222-8222-222222222222";
  const actorId = actorSeat === 0 ? hostId : "44444444-4444-4444-8444-444444444444";
  const sharedTokenHash = "a".repeat(64);
  const players = Array.from({ length: 4 }, (_, seat) => {
    const isHost = seat === 0;
    const id = isHost ? hostId : seat === actorSeat ? actorId : `33333333-3333-4333-8333-${String(seat).padStart(12, "0")}`;
    const generatedTestPlayer = testRoom && !isHost;
    return {
      id, room_id: roomUuid, name: generatedTestPlayer ? `Test Player ${seat + 1}` : `Player ${seat + 1}`,
      token_hash: sharedTokenHash, seat, role: ["Lord", "Loyalist", "Rebel", "Renegade"][seat], ready: 1,
      hero: ["cao-cao", "lu-xun", "xu-chu", "gongsun-zan"][seat], hp: 4, max_hp: 4,
      hero_options_json: "[]", hand_json: "[]", judgement_json: "[]", equipment_json: "{}", alive: 1,
      is_test_player: generatedTestPlayer ? 1 : 0,
      controller_type: generatedTestPlayer ? "test" : isHost || actorKind === "human" ? "human" : "bot",
      controller_request_id: null, connected_at: 1,
    };
  });
  const control = {
    room_uuid: roomUuid, protocol: 1, lifecycle: "active", scheduler_initialized: 1,
    scheduling_revision: 9, projection_revision: 9, reserved_high: 0, sealed_through: 0, acked_through: 0,
  };
  const room = {
    id: roomUuid, code: "ABCDE", host_player_id: hostId, status: "playing", max_players: 6, created_at: 1,
    turn_seat: actorSeat, turn_epoch: 7, turn_start_public_sequence: 1, phase,
    deck_json: "[]", discard_json: "[]", log_json: "[]", pending_json: null,
    shared_response_commit_id: null, skill_state_json: "{}", causal_envelope_json: null,
    test_room: testRoom ? 1 : 0, test_hand_preset_json: null, test_hand_config_revision: 0, write_protocol: 1,
  };
  const actor = players.find((player) => player.seat === actorSeat);
  const snapshot = {
    protocol: { kind: "protected", control }, room, players, submissions: [], work: [], scheduler: null, scratchCount: 0,
  };
  return {
    snapshot,
    currentAction: { actorId: actor.id, kind: "turn", actionRevision: "rev:draw:7", legalActions: ["draw"] },
    playingStateIssue: null,
    judgementZoneValid: true,
    delayedJudgementPresent: false,
    hiddenCheckpointPresent: false,
    hiddenWindowPresent: false,
    heldStatePresent: false,
    unresolvedContinuation: false,
    unresolvedUpstreamWrite: false,
    effectiveDrawPhaseOptions: [],
  };
}

test("FND-CONT-01A classifies the current legal protected human Draw with the exact checkpoint identity", async () => {
  const candidate = normalDrawClassificationFixture();
  const obligation = await classifyNormalAutomaticDrawObligation(candidate);
  assert.deepEqual(obligation, {
    kind: "server_immediate",
    operation: "normal_automatic_draw",
    roomUuid: "11111111-1111-4111-8111-111111111111",
    turnEpoch: 7,
    turnSeat: 2,
    actorId: "44444444-4444-4444-8444-444444444444",
    actionRevision: "rev:draw:7",
    phase: "draw",
    observedS: 9,
    checkpointRef: "9035921b2398e98f3e2c7f6a3b3bd24a7984aad83b8b14f054f08169cea84df7",
  });
});

test("FND-CONT-01A accepts only the four exact Draw phases and authorized ordinary Test actors", async (t) => {
  for (const phase of ["draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw"]) {
    await t.test(phase, async () => {
      const candidate = normalDrawClassificationFixture({ phase });
      const obligation = await classifyNormalAutomaticDrawObligation(candidate);
      const expectedRef = createHash("sha256").update(JSON.stringify([
        "normal_automatic_draw", "11111111-1111-4111-8111-111111111111", 7, 2,
        "44444444-4444-4444-8444-444444444444", "rev:draw:7", phase,
      ])).digest("hex");
      assert.equal(obligation?.phase, phase);
      assert.equal(obligation?.checkpointRef, expectedRef);
      assert.equal(obligation?.observedS, 9);
    });
  }
  for (const actorSeat of [0, 2]) {
    await t.test(`host-controlled Test Mode seat ${actorSeat}`, async () => {
      const candidate = normalDrawClassificationFixture({ phase: "draw", actorSeat, actorKind: actorSeat === 0 ? "human" : "test", testRoom: true });
      const obligation = await classifyNormalAutomaticDrawObligation(candidate);
      assert.equal(obligation?.kind, "server_immediate");
      assert.equal(obligation?.actorId, candidate.currentAction.actorId);
      assert.equal(obligation?.turnSeat, actorSeat);
    });
  }
});

test("FND-CONT-01A fails closed on malformed canonical snapshot containers", async () => {
  const missingProtocol = normalDrawClassificationFixture();
  delete missingProtocol.snapshot.protocol;
  assert.equal(await classifyNormalAutomaticDrawObligation(missingProtocol), null);

  const missingDependencies = normalDrawClassificationFixture();
  delete missingDependencies.snapshot.submissions;
  assert.equal(await classifyNormalAutomaticDrawObligation(missingDependencies), null);
});

test("FND-CONT-01A rejects stale, optional, malformed, and Bot-owned Draw candidates", async (t) => {
  const cases = [
    ["control UUID mismatch", (candidate) => { candidate.snapshot.protocol.control.room_uuid = "99999999-9999-4999-8999-999999999999"; }],
    ["room protocol mismatch", (candidate) => { candidate.snapshot.room.write_protocol = 0; }],
    ["inactive control lifecycle", (candidate) => { candidate.snapshot.protocol.control.lifecycle = "retired"; }],
    ["uninitialized scheduler latch", (candidate) => { candidate.snapshot.protocol.control.scheduler_initialized = 0; }],
    ["unsealed registered permit", (candidate) => { candidate.snapshot.protocol.control.reserved_high = 1; }],
    ["unacknowledged committed permit", (candidate) => { candidate.snapshot.protocol.control.reserved_high = 1; candidate.snapshot.protocol.control.sealed_through = 1; }],
    ["unsupported Draw-like phase", (candidate) => { candidate.snapshot.room.phase = "draw-resolving"; }],
    ["non-null pending state", (candidate) => { candidate.snapshot.room.pending_json = "{}"; }],
    ["committed shared response id", (candidate) => { candidate.snapshot.room.shared_response_commit_id = "window"; }],
    ["causal continuation envelope", (candidate) => { candidate.snapshot.room.causal_envelope_json = "{}"; }],
    ["pending window submission", (candidate) => { candidate.snapshot.submissions.push({ room_id: candidate.snapshot.room.id }); }],
    ["transaction scratch residue", (candidate) => { candidate.snapshot.scratchCount = 1; }],
    ["unresolved Bot Work", (candidate) => { candidate.snapshot.work.push({ room_id: candidate.snapshot.room.id, status: "pending" }); }],
    ["active room lease", (candidate) => { candidate.snapshot.scheduler = { room_id: candidate.snapshot.room.id, lease_token: "lease", lease_until: 1_001 }; }],
    ["expired but unreconciled room lease", (candidate) => { candidate.snapshot.scheduler = { room_id: candidate.snapshot.room.id, lease_token: "lease", lease_until: 999 }; }],
    ["invalid playing state", (candidate) => { candidate.playingStateIssue = "invalid_playing_state"; }],
    ["invalid judgement zone", (candidate) => { candidate.judgementZoneValid = false; }],
    ["delayed judgement due", (candidate) => { candidate.delayedJudgementPresent = true; }],
    ["hidden checkpoint", (candidate) => { candidate.hiddenCheckpointPresent = true; }],
    ["hidden response window", (candidate) => { candidate.hiddenWindowPresent = true; }],
    ["held state", (candidate) => { candidate.heldStatePresent = true; }],
    ["unresolved continuation", (candidate) => { candidate.unresolvedContinuation = true; }],
    ["unresolved upstream write", (candidate) => { candidate.unresolvedUpstreamWrite = true; }],
    ["optional Draw-phase choice", (candidate) => { candidate.effectiveDrawPhaseOptions = [{ kind: "draw_phase_choice" }]; }],
    ["missing legal Draw", (candidate) => { candidate.currentAction.legalActions = ["play_card"]; }],
    ["non-turn decision", (candidate) => { candidate.currentAction.kind = "response"; }],
    ["wrong current action owner", (candidate) => { candidate.currentAction.actorId = "22222222-2222-4222-8222-222222222222"; }],
    ["dead current actor", (candidate) => { candidate.snapshot.players[2].alive = 0; }],
    ["genuine Bot remains Bot-owned", (candidate) => { candidate.snapshot.players[2].controller_type = "bot"; }],
  ];
  for (const [name, mutate] of cases) {
    await t.test(name, async () => {
      const candidate = normalDrawClassificationFixture();
      mutate(candidate);
      assert.equal(await classifyNormalAutomaticDrawObligation(candidate), null);
    });
  }
  await t.test("generated Test actor requires the ordinary host-controlled roster", async () => {
    const candidate = normalDrawClassificationFixture({ actorKind: "test" });
    candidate.snapshot.players[1].token_hash = "b".repeat(64);
    assert.equal(await classifyNormalAutomaticDrawObligation(candidate), null);
  });
});

test("FND-CONT-01A fences observed scheduling revision separately from checkpoint identity", async () => {
  const candidate = normalDrawClassificationFixture();
  const initial = await classifyNormalAutomaticDrawObligation(candidate);
  assert.equal(initial?.observedS, 9);
  candidate.snapshot.protocol.control.scheduling_revision = 10;
  const refreshed = await classifyNormalAutomaticDrawObligation(candidate);
  assert.equal(refreshed?.observedS, 10);
  assert.equal(refreshed?.checkpointRef, initial?.checkpointRef);
});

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
  for (const room of localCompletionRooms.splice(0)) {
    // These are isolated, locally seeded Normal Mode fixtures. Finish them
    // after assertions so later tests do not consume the product's real
    // active-Bot-room admission limit. This is test teardown only; gameplay
    // assertions above always use the canonical Worker routes.
    sql(`UPDATE rooms SET status='finished' WHERE id=${quote(room.roomId)} AND code=${quote(room.code)}
      AND status IN ('heroes','playing')`);
    for (const op of ["resume-before-complete", "resume-turn-boundary-mutation-pause", "hold-room"]) {
      try {
        await fetch(`${baseUrl}/__test/bot-runtime-control`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ op, roomId: room.roomId, roomCode: room.code }),
          signal: AbortSignal.timeout(2_000),
        });
      } catch { /* local fixture teardown is best-effort after assertion failures */ }
    }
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

async function canonicalTestCall(action, values = {}) {
  const response = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, ...values }),
  });
  return { status: response.status, data: await response.json() };
}

async function canonicalPermitCall(action, room, values = {}) {
  const response = await fetch(`${baseUrl}/__test/canonical-permit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, roomId: room.roomId, roomCode: room.code, ...values }),
  });
  const text = await response.text();
  try { return { status: response.status, data: JSON.parse(text) }; }
  catch { return { status: response.status, data: { nonJson: text.slice(0, 200) } }; }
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

async function createMixedTurnBoundaryRoom(label, { deck, players, turnSeat = 0 } = {}) {
  const configuredPlayers = players ?? [
    { name: `${label} human Lord`, role: "Lord", hero: "cao-cao", hand: [] },
    { name: `${label} loyalist Bot`, role: "Loyalist", hero: "lu-xun", hand: [] },
    { name: `${label} rebel Bot`, role: "Rebel", hero: "xu-chu", hand: [] },
    { name: `${label} renegade Bot`, role: "Renegade", hero: "gongsun-zan", hand: [] },
  ];
  const fixture = await seedPlayingGame({
    players: configuredPlayers,
    turnSeat,
    phase: "play",
    ...(deck ? { deck } : {}),
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  const expectedAlive = configuredPlayers.filter((player) => player.alive !== false && (player.hp ?? 1) > 0).length;
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), expectedAlive);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='human' AND is_test_player=0 AND seat=0`)), 1);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3`)), 3);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the genuine mixed room is complete before scheduler work exists");
  return { room, humanId: fixture.fixture.players[0].id };
}

test("FND-CONT-01B1 protected phase resume uses the durable v3 transport and retires after ACK", {
  timeout: 120_000,
  skip: process.env.GAME_TEST_BOT_DECK_SEED !== "fnd-02d2a-14" && "requires the existing legal Lu Xun deal seed",
}, async () => {
  const post = async (path, body, expected) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    assert.ok(response.status === expected && data, "the legal protected fixture request succeeds");
    assert.ok(!JSON.stringify(data).includes('"canonicalResume"'), "private continuation stays server-side");
    return data;
  };
  const act = (action, values) => post("/api/rooms", { action, ...values }, 200);
  const read = (id) => JSON.parse(query(`SELECT json_object('phase',phase,'pending',pending_json,
    'deck',deck_json,'discard',discard_json) FROM rooms WHERE id=${quote(id)}`));
  const players = (id) => query(`SELECT json_object('id',id,'seat',seat,'role',role,'hand',hand_json,
    'equipment',equipment_json,'judgement',judgement_json,'options',hero_options_json,'hero',hero)
    FROM players WHERE room_id=${quote(id)} ORDER BY seat`).split("\n").map((row) => JSON.parse(row));
  const control = (id) => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
    FROM canonical_room_control WHERE room_uuid=${quote(id)}`));
  const physical = (room, roster) => [
    ...JSON.parse(room.deck ?? "[]"), ...JSON.parse(room.discard ?? "[]"),
    ...roster.flatMap((player) => [...JSON.parse(player.hand ?? "[]"),
      ...Object.values(JSON.parse(player.equipment ?? "{}")).filter(Boolean), ...JSON.parse(player.judgement ?? "[]")]),
  ].map((card) => card.id).sort();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let fixture;
  for (let attempt = 0; attempt < 24 && !fixture; attempt++) {
    const lobby = await post("/__test/canonical", { action: "create-protected-lobby", hostName: "Transport host" }, 201);
    const auth = { code: lobby.room.code, token: lobby.token };
    const id = query(`SELECT id FROM rooms WHERE code=${quote(auth.code)}`);
    await act("add_test_players", { ...auth, count: 3 });
    await act("enable_test_room", auth);
    await act("configure_test_hands", { ...auth, presetId: "custom", expectedRevision: 0,
      handsBySeat: { 0: ["ZhugeCrossbow", "BlueSteelSword", "YinYangSwords", "FrostSword"] } });
    await act("start", auth);
    if (players(id).find((player) => player.seat === 0)?.role === "Lord") fixture = { auth, id };
  }
  assert.ok(fixture, "a fresh lawful preset seat receives Lord");
  const { auth, id } = fixture;
  const selected = new Set();
  for (let index = 0; index < 4; index++) {
    const actor = players(id).filter((player) => player.hero === null)
      .sort((a, b) => Number(b.role === "Lord") - Number(a.role === "Lord") || a.seat - b.seat)[0];
    assert.ok(actor, "a current legal hero selector exists");
    const options = JSON.parse(actor.options);
    const heroId = actor.role === "Lord" ? "lu-xun" : options.map((option) => option.id).find((hero) => !selected.has(hero));
    assert.ok(heroId && !selected.has(heroId) && options.some((option) => option.id === heroId), "legal unique hero");
    await act("choose_hero", { ...auth, heroId });
    selected.add(heroId);
  }
  await act("draw", auth);
  const initial = read(id);
  const roster = players(id);
  const ids = physical(initial, roster);
  assert.ok(ids.length === 108 && new Set(ids).size === 108, "the legal deal contains all unique physical cards");
  const hand = JSON.parse(roster[0].hand);
  const armor = hand.find((card) => card.kind === "EightTrigrams");
  assert.ok(hand.length === 6 && armor, "the legal fixture contains the final armor");
  for (const card of [...hand.filter((item) => item.id !== armor.id), armor]) await act("play_card", { ...auth, cardId: card.id });
  const suspended = read(id);
  assert.ok(suspended.phase === "response" && JSON.parse(suspended.pending)?.event === "hand_lost", "W05 suspends the paid trigger");
  const before = control(id);
  await act("trigger", { ...auth, providerId: "lu_xun_second_wind" });
  let after;
  let final;
  for (let attempt = 0; attempt < 150; attempt++) {
    after = control(id);
    final = read(id);
    if (final.phase === "play" && final.pending === null && after.acked === after.reserved && after.s === before.s + 2) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(final.phase === "play" && final.pending === null, "the real Queue continuation restores play without a client nudge");
  assert.ok(after.s === before.s + 2 && after.p === before.p + 2 && after.reserved === before.reserved + 2
    && after.sealed === after.reserved && after.acked === after.reserved, "the two canonical stages commit and ACK once");
  assert.ok(same(physical(final, players(id)), ids), "physical cards remain conserved");
  assert.ok(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(id)}`)) === 0
    && Number(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(id)}`)) === 0,
  "server continuation creates no Bot Work or lease");
});

test("FND-BASE-01C initializes canonical permit state through the existing DO and confirms the D1 latch", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C local host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };

  const initialized = await canonicalPermitCall("init", room);
  assert.equal(initialized.status, 200, JSON.stringify(initialized.data));
  assert.equal(initialized.data.state, "ready", JSON.stringify(initialized.data));
  assert.equal(initialized.data.allocatedHigh, 0);
  assert.equal(initialized.data.coveredThrough, 0);
  assert.equal(initialized.data.confirmedAckThrough, 0);
  assert.equal(initialized.data.alarmAt, null, "a ready empty lobby has no unnecessary DO wake");

  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.status, 200, JSON.stringify(snapshot.data));
  assert.equal(snapshot.data.schedulerInitialized, 1, "D1 latch is confirmed only after DO state and alarm persistence");

  const repeated = await canonicalPermitCall("init", room);
  assert.equal(repeated.status, 200, JSON.stringify(repeated.data));
  assert.equal(repeated.data.state, "ready");
  assert.equal(repeated.data.allocatedHigh, 0, "initialization retry does not allocate or reinitialize the DO");
});

test("FND-BASE-01C allocates and registers the next immutable permit before returning it", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C allocate host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };
  const initialized = await canonicalPermitCall("init", room);
  assert.equal(initialized.status, 200, JSON.stringify(initialized.data));

  const allocated = await canonicalPermitCall("allocate", room, {
    operation: { kind: "w19_ready", actorId: created.data.hostId, token: created.data.token, ready: true },
  });
  assert.equal(allocated.status, 200, JSON.stringify(allocated.data));
  assert.equal(allocated.data.kind, "registered", JSON.stringify(allocated.data));
  assert.equal(allocated.data.permit.sequence, 1);
  assert.match(allocated.data.permit.mutationId, /^1:[0-9a-f]{32}$/);
  assert.match(allocated.data.permit.intentDigest, /^[0-9a-f]{64}$/);

  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.status, 200, JSON.stringify(snapshot.data));
  assert.equal(snapshot.data.schedulerInitialized, 1);
  assert.equal(snapshot.data.reservedHigh, 1, "D1 registration is confirmed before the immutable tuple is returned");
});

test("FND-BASE-01C applies an allocated permit through the canonical executor", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C execute host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };
  const initialized = await canonicalPermitCall("init", room);
  assert.equal(initialized.status, 200, JSON.stringify(initialized.data));
  const allocated = await canonicalPermitCall("allocate", room, {
    operation: { kind: "w19_ready", actorId: created.data.hostId, token: created.data.token, ready: true },
  });
  assert.equal(allocated.status, 200, JSON.stringify(allocated.data));

  const applied = await canonicalTestCall("execute-registered", {
    roomUuid: room.roomId, code: room.code, token: created.data.token, actorId: created.data.hostId,
    kind: "w19_ready", ready: true, sequence: allocated.data.permit.sequence,
    mutationId: allocated.data.permit.mutationId, intentDigest: allocated.data.permit.intentDigest,
  });
  assert.equal(applied.status, 200, JSON.stringify(applied.data));
  assert.equal(applied.data.kind, "committed", JSON.stringify(applied.data));
  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.data.schedulingRevision, 2);
  assert.equal(snapshot.data.projectionRevision, 2);
  assert.equal(snapshot.data.reservedHigh, 1);
  assert.equal(snapshot.data.ackedThrough, 0, "canonical commit remains available until DO coverage and ACK");
});

test("FND-BASE-01C reconciles a committed permit into the exact sealed prefix", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C reconcile host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };
  assert.equal((await canonicalPermitCall("init", room)).status, 200);
  const operation = { kind: "w19_ready", actorId: created.data.hostId, token: created.data.token, ready: true };
  const allocated = await canonicalPermitCall("allocate", room, { operation });
  assert.equal(allocated.status, 200, JSON.stringify(allocated.data));
  const applied = await canonicalTestCall("execute-registered", { roomUuid: room.roomId, code: room.code,
    ...operation, sequence: allocated.data.permit.sequence, mutationId: allocated.data.permit.mutationId,
    intentDigest: allocated.data.permit.intentDigest });
  assert.equal(applied.data.kind, "committed", JSON.stringify(applied.data));

  const reconciled = await canonicalPermitCall("reconcile", room);
  assert.equal(reconciled.status, 200, JSON.stringify(reconciled.data));
  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.data.reservedHigh, 1);
  assert.equal(snapshot.data.sealedThrough, 1, "reconcile seals only the exact committed DO prefix");
  assert.equal(snapshot.data.ackedThrough, 0, "sealing alone does not reclaim a receipt");
});

test("FND-BASE-01C durably covers before ACK and reclaims only the confirmed prefix", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C coverage host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };
  assert.equal((await canonicalPermitCall("init", room)).status, 200);
  const operation = { kind: "w19_ready", actorId: created.data.hostId, token: created.data.token, ready: true };
  const allocated = await canonicalPermitCall("allocate", room, { operation });
  assert.equal(allocated.status, 200, JSON.stringify(allocated.data));
  const applied = await canonicalTestCall("execute-registered", { roomUuid: room.roomId, code: room.code,
    ...operation, sequence: allocated.data.permit.sequence, mutationId: allocated.data.permit.mutationId,
    intentDigest: allocated.data.permit.intentDigest });
  assert.equal(applied.data.kind, "committed", JSON.stringify(applied.data));
  assert.equal((await canonicalPermitCall("reconcile", room)).status, 200);

  const acknowledged = await canonicalPermitCall("cover-and-ack", room);
  assert.equal(acknowledged.status, 200, JSON.stringify(acknowledged.data));
  assert.equal(acknowledged.data.confirmedAckThrough, 1);
  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.data.ackedThrough, 1);
  assert.equal(snapshot.data.sealedThrough, 1);
});

test("FND-BASE-01C arbitrates one Alarm and expires an uncommitted grant without game revision", async () => {
  const created = await canonicalTestCall("bootstrap", { hostName: "BASE-01C alarm host" });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const room = { roomId: created.data.roomUuid, code: created.data.code };
  assert.equal((await canonicalPermitCall("init", room)).status, 200);
  const allocated = await canonicalPermitCall("allocate", room, {
    operation: { kind: "w19_ready", actorId: created.data.hostId, token: created.data.token, ready: true },
  });
  assert.equal(allocated.status, 200, JSON.stringify(allocated.data));

  const deliveredEarly = await canonicalPermitCall("deliver-alarm", room);
  assert.equal(deliveredEarly.status, 200, JSON.stringify(deliveredEarly.data));
  assert.equal(deliveredEarly.data.entryCount, 1, "an early Bot Alarm delivery cannot clear the live F1 watchdog");
  assert.ok(deliveredEarly.data.alarmAt > Date.now());

  const expired = await canonicalPermitCall("expire-and-deliver-alarm", room);
  assert.equal(expired.status, 200, JSON.stringify(expired.data));
  assert.equal(expired.data.entryCount, 0, "the expired grant is sealed, covered, ACKed and reclaimed");
  assert.equal(expired.data.alarmAt, null);
  const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
  assert.equal(snapshot.data.reservedHigh, 1);
  assert.equal(snapshot.data.sealedThrough, 1);
  assert.equal(snapshot.data.ackedThrough, 1);
  assert.equal(snapshot.data.schedulingRevision, 1, "revoking a never-committed grant does not fabricate a game revision");
  assert.equal(snapshot.data.projectionRevision, 1);
});

test("FND-BASE-01C never reconstructs a missing or corrupt DO owner after the D1 latch", async () => {
  for (const [hostName, operation] of [["BASE-01C missing owner", "drop-owner-state"], ["BASE-01C corrupt owner", "corrupt-owner-state"]]) {
    const created = await canonicalTestCall("bootstrap", { hostName });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const room = { roomId: created.data.roomUuid, code: created.data.code };
    assert.equal((await canonicalPermitCall("init", room)).status, 200);
    const changed = await canonicalPermitCall(operation, room);
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    const retried = await canonicalPermitCall("init", room);
    assert.equal(retried.status, 503, "D1 latch=1 with absent/corrupt DO state fails closed");
    const snapshot = await canonicalTestCall("snapshot", { roomUuid: room.roomId, code: room.code });
    assert.equal(snapshot.data.schedulerInitialized, 1);
    assert.equal(snapshot.data.reservedHigh, 0, "the failed retry does not reset or advance D1 control");
  }
});

async function runtimeControl(op, room = null, extra = {}) {
  const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...(room ? { roomId: room.roomId, roomCode: room.code } : {}), ...extra }),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); }
  catch { assert.fail(`${op} returned non-JSON ${response.status}: ${text.slice(0, 300)}`); }
  assert.equal(response.status, 200, `${op}: ${JSON.stringify(data)}`);
  return data;
}

async function wakeMixedRuntime(room) {
  const result = await runtimeControl("wake-mixed-runtime", room);
  assert.equal(result.durable, true, JSON.stringify(result));
  return result;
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

async function capturedTicket(room, afterGeneration = 0, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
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
  assert.fail(`Local Queue did not capture a ticket within ${timeoutMs}ms: ${JSON.stringify(latest)}`);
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
  let deadlineEvidence = null;
  try {
    result = await runFourBotHeadless({
      profile: "local-sustained",
      deadlineMs: 10_000,
      localC07D1AwaitEvidence: true,
      onLocalDeadline: ({ roomId, deadlineAt }) => {
        // Read only the local turn snapshot before lifecycle cleanup, never cards or audit details.
        try {
          const readStartedAt = Date.now();
          const persisted = JSON.parse(query(`SELECT json_object(
            'turnEpoch', r.turn_epoch,
            'phase', CASE WHEN r.phase IN ('heroes','draw','play','play-struck','response','discard','dying','resolving','finished')
              THEN r.phase ELSE 'other' END)
            FROM rooms AS r WHERE r.id = ${quote(roomId)}`));
          deadlineEvidence = { availability: "local_snapshot", ...persisted,
            readStartedAfterDeadlineMs: readStartedAt - deadlineAt, readFinishedAfterDeadlineMs: Date.now() - deadlineAt };
        } catch { deadlineEvidence = { availability: "unavailable" }; }
      },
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
    throw new Error(`${error instanceof Error ? error.message : "smoke failed"}\nlocalWork=${workRows}; localRuntime=${JSON.stringify(runtime)}${deadlineEvidence === null ? "" : `; localDeadlinePersisted=${JSON.stringify(deadlineEvidence)}`}`);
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
  const scheduled = await waitForRuntime(room,
    (state) => state.state === "scheduled" && state.dueAt === deadline, "C05 canonical timer hold", 2_000);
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
    'sourceId',COALESCE(json_extract(pending_json,'$.sourceId'),json_extract(pending_json,'$.continuation.sourceId')),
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

test("D99-L06 real mixed Steal Negation pass resumes target_card after the canonical timer wins", {
  timeout: 45_000,
}, async () => {
  const steal = card("Steal", "d99-l06-source-steal");
  const hiddenTargetCards = [
    card("Peach", "d99-l06-target-1", "♥"), card("Dodge", "d99-l06-target-2", "♦"),
    card("Attack", "d99-l06-target-3", "♣"),
  ];
  const publicTargetEquipment = card("EightTrigrams", "d99-l06-public-armor", "♦");
  const publicTargetJudgement = card("Overindulgence", "d99-l06-public-judgement", "♠");
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Rebel", role: "Rebel", hero: "guo-jia", hand: hiddenTargetCards,
        equipment: { armor: publicTargetEquipment }, judgement: [publicTargetJudgement] },
      { name: "Bot Lord", role: "Lord", hero: "cao-cao", hand: [card("Negation", "d99-l06-negation-1", "♠")] },
      { name: "Bot Renegade", role: "Renegade", hero: "lu-xun", hand: [card("Negation", "d99-l06-negation-2", "♦")] },
      // Use a non-conversion hero so the deterministic red Steal fixture card
      // cannot become an Attack before it opens the target-card obligation.
      { name: "Bot Loyalist", role: "Loyalist", hero: "xu-chu", hand: [steal] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [
      card("Peach", "d99-l06-safe-draw-1", "♥"), card("Dodge", "d99-l06-safe-draw-2", "♠"),
      card("Peach", "d99-l06-safe-draw-3", "♦"), card("Dodge", "d99-l06-safe-draw-4", "♣"),
      card("Peach", "d99-l06-safe-draw-5", "♣"), card("Dodge", "d99-l06-safe-draw-6", "♥"),
      card("Peach", "d99-l06-safe-draw-7", "♠"), card("Dodge", "d99-l06-safe-draw-8", "♦"),
    ],
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, lordBotId, renegadeId, sourceId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), 4);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='human' AND is_test_player=0 AND seat=0`)), 1);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3`)), 3);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the real Normal-mode fixture is complete before any scheduler work exists");

  const roomSnapshot = () => JSON.parse(query(`SELECT json_object(
    'status',status,'phase',phase,'turnSeat',turn_seat,'pendingKind',json_extract(pending_json,'$.kind'),
    'windowId',json_extract(pending_json,'$.windowId'),'deadline',json_extract(pending_json,'$.deadline'),
    'sourceId',COALESCE(json_extract(pending_json,'$.sourceId'),json_extract(pending_json,'$.continuation.sourceId')),
    'effectKind',json_extract(pending_json,'$.continuation.effect.kind'),
    'targetId',COALESCE(json_extract(pending_json,'$.targetId'),json_extract(pending_json,'$.continuation.effectTargetId'),json_extract(pending_json,'$.continuation.effect.targetId')),
    'continuationKind',json_extract(pending_json,'$.continuation.kind'),
    'actorId',json_extract(pending_json,'$.actorId')) FROM rooms WHERE id=${quote(room.roomId)}`));
  const deadline = Date.now() + 28_000;
  let window = null;
  let latest = null;
  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  while (Date.now() < deadline) {
    latest = roomSnapshot();
    if ((latest.pendingKind === "negation_window" || latest.pendingKind === "response" && latest.continuationKind === "negation") && latest.sourceId === sourceId
      && latest.effectKind === "steal" && latest.targetId === humanId) {
      window = latest;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(window, `the genuine Bot did not open Negation for its legal Steal: ${JSON.stringify(latest)}`);
  const targetProjection = await state(room.code, room.token);
  assert.equal(targetProjection.status, 200, JSON.stringify(targetProjection.data));
  assert.ok(targetProjection.data.currentAction?.legalActions?.includes("decline_response"),
    "the authenticated human target receives the canonical Negation Pass");
  if (window.windowId) assert.equal(targetProjection.data.currentAction?.negationWindowId, window.windowId);
  await runtimeControl("pause-before-complete", room, { expectedResultKind: "committed_or_stale" });
  const humanPass = await request("decline_response", { code: room.code, token: room.token,
    ...(window.windowId ? { windowId: window.windowId } : {}) });
  assert.equal(humanPass.status, 200, JSON.stringify(humanPass.data));
  if (window.windowId) {
    assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
      AND window_id=${quote(window.windowId)} AND player_id=${quote(humanId)}
      AND json_extract(submission_json,'$.kind')='pass'`)), 1,
    "the human's authenticated Pass is committed before the timer race");
  }

  // This local-only barrier observes the actual post-dispatch result after its
  // canonical Bot Work is consumed. It never fabricates Queue work or writes
  // game state. The result may propose another Bot response before the timer
  // settles the shared Negation window.
  let paused = null;
  const pauseDeadline = Math.min(Date.now() + 7_000, Number(window.deadline) + 1_000);
  while (Date.now() < pauseDeadline) {
    const status = await runtimeControl("completion-pause-status", room);
    if (status.entered) { paused = status; break; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(paused, "a real Queue Bot response reached the one-shot pre-complete barrier");
  const oldProposal = paused.summary;
  assert.equal(oldProposal.resultKind, "committed_or_stale");
  assert.equal(typeof oldProposal.completedDecisionId, "string");
  assert.ok(oldProposal.successorFence && Number.isSafeInteger(oldProposal.successorFence.mutationVersion)
    && Number.isSafeInteger(oldProposal.successorFence.generation), JSON.stringify(oldProposal));
  const oldWork = JSON.parse(query(`SELECT json_object('status',w.status,'seat',p.seat,'actorId',w.bot_id,
    'revision',w.action_revision,'decisionId',w.decision_id) FROM bot_work w JOIN players p ON p.id=w.bot_id
    WHERE w.room_id=${quote(room.roomId)} AND w.decision_id=${quote(oldProposal.completedDecisionId)}`));
  assert.equal(oldWork.status, "consumed", "the paused result follows a canonical committed/pass response");
  assert.ok([1, 2, 3].includes(oldWork.seat),
    `the old completion belongs to a real Bot responder, not the human: ${JSON.stringify({ seat: oldWork.seat, status: oldWork.status })}`);
  if (window.windowId) {
    assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
      AND window_id=${quote(window.windowId)} AND player_id=${quote(oldWork.actorId)}
      AND json_extract(submission_json,'$.kind')='pass'`)), 1,
    "the paused real Bot action is the canonical Negation Pass");
  } else {
    const nextResponse = roomSnapshot();
    assert.equal(nextResponse.pendingKind, "response", JSON.stringify(nextResponse));
    assert.equal(nextResponse.continuationKind, "negation");
    assert.ok([lordBotId, renegadeId, sourceId].includes(nextResponse.actorId),
      "the real Bot Pass hands the still-open Negation response to another Bot");
  }
  const oldRuntime = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(oldRuntime.status, 200);
  assert.equal(oldRuntime.data.state, "running");
  assert.equal(oldRuntime.data.generation, oldProposal.successorFence.generation);

  assert.equal(oldProposal.nextKind, "bot",
    `the actual Bot Pass successor in this fixture is another Bot, which is then crossed by the real timer: ${JSON.stringify(oldProposal)}`);
  const latestWindow = roomSnapshot();
  assert.ok(latestWindow.pendingKind === "negation_window"
    || latestWindow.pendingKind === "response" && latestWindow.continuationKind === "negation", JSON.stringify(latestWindow));
  if (window.windowId) assert.equal(latestWindow.windowId, window.windowId);
  const waitMs = Math.max(0, Number(latestWindow.deadline) - Date.now() + 10);
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  const priorWorkCreatedAt = Number(query(`SELECT COALESCE(MAX(created_at),0) FROM bot_work
    WHERE room_id=${quote(room.roomId)} AND bot_id=${quote(sourceId)}`));
  const timerSettlement = await request("advance_timers", { code: room.code, token: room.token });
  assert.equal(timerSettlement.status, 200, JSON.stringify(timerSettlement.data));
  const opened = roomSnapshot();
  assert.equal(opened.pendingKind, "target_card", JSON.stringify(opened));
  assert.equal(opened.sourceId, sourceId);
  assert.equal(opened.targetId, humanId);
  const targetZonesBefore = JSON.parse(query(`SELECT json_object('hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
    FROM players WHERE id=${quote(humanId)}`));
  assert.equal(JSON.parse(targetZonesBefore.hand).length, 3);
  assert.equal(Object.values(JSON.parse(targetZonesBefore.equipment)).filter(Boolean).length, 1);
  assert.equal(JSON.parse(targetZonesBefore.judgement).length, 1);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(humanId)} AND alive=1
    AND json_array_length(hand_json)=3 AND json_array_length(judgement_json)=1
    AND (SELECT COUNT(*) FROM json_each(equipment_json) WHERE value IS NOT NULL)=1`)), 1,
  "the mandatory choice exposes exactly three hand, one equipment and one judgement candidate to the canonical actor");

  // No public client GET is used after the canonical timer settlement. Resume
  // only the old held /complete; its version fence must yield one ordinary DO
  // Alarm -> Queue reconciliation for the exact target_card revision.
  await runtimeControl("resume-before-complete", room);
  const openedRevisionWorkDeadline = Date.now() + 12_000;
  let targetWork = null;
  while (Date.now() < openedRevisionWorkDeadline) {
    const workRows = query(`SELECT json_object('decisionId',w.decision_id,'revision',w.action_revision,
      'status',w.status,'seat',p.seat,'availableAt',w.available_at,'createdAt',w.created_at)
      FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=${quote(room.roomId)}
      AND w.bot_id=${quote(sourceId)} AND w.created_at > ${priorWorkCreatedAt} ORDER BY w.created_at ASC LIMIT 1`);
    targetWork = workRows ? JSON.parse(workRows) : null;
    if (targetWork) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const postRaceRuntime = await localRuntimeStatus(room.roomId, room.code);
  assert.ok(targetWork, `fresh Alarm -> Queue reconciliation creates a new exact target_card Work revision: ${JSON.stringify({
    runtime: Object.fromEntries(Object.entries(postRaceRuntime.data ?? {}).filter(([key]) =>
      ["state", "generation", "dueAt", "watchdogAt", "lastError", "hasActionKey", "mutationVersion", "mutationIntentCount"].includes(key))),
    room: { status: opened.status, phase: opened.phase, turnSeat: opened.turnSeat, pendingKind: opened.pendingKind },
    sourceWork: JSON.parse(query(`SELECT COALESCE(json_group_array(json_object('seat',p.seat,'status',w.status)),json('[]'))
      FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=${quote(room.roomId)} AND w.bot_id=${quote(sourceId)}`)),
  })}`);
  assert.equal(targetWork.seat, 3);
  assert.notEqual(targetWork.revision, oldWork.revision);
  const targetProgress = await waitForSeededRoom(room,
    (value) => value.pendingKind === null && ["draw", "play"].includes(value.phase) && value.turnSeat === 0,
    "the target_card Queue action commits once and the real turn later hands back to the human", 20_000);
  assert.equal(targetProgress.status, "playing");
  assert.ok(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}
    AND bot_id=${quote(sourceId)} AND action_revision=${quote(targetWork.revision)}
    AND status='consumed'`)), 1, "the exact target_card work is consumed once through Queue");
  const targetZonesAfter = JSON.parse(query(`SELECT json_object('hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
    FROM players WHERE id=${quote(humanId)}`));
  const targetAfterCount = JSON.parse(targetZonesAfter.hand).length
    + Object.values(JSON.parse(targetZonesAfter.equipment)).filter(Boolean).length
    + JSON.parse(targetZonesAfter.judgement).length;
  assert.equal(targetAfterCount, 4, "exactly one target card transfers from hand, equipment or judgement");
  const sourceHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(sourceId)}`));
  const allTargetCandidates = [...hiddenTargetCards, publicTargetEquipment, publicTargetJudgement];
  const acquiredTargetCards = sourceHand.filter(({ id }) => allTargetCandidates.some((candidate) => candidate.id === id));
  assert.equal(acquiredTargetCards.length, 1, "exactly one card from the private hand or public zones transfers to the Steal source");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(room.roomId)}
    AND json_extract(value,'$.id')=${quote(steal.id)}`)), 1, "the root Steal is discarded once");
  for (const physical of [steal, ...allTargetCandidates]) assert.equal(physicalCardCount(room.roomId, physical.id), 1,
    `${physical.id} remains in exactly one physical card zone`);
  assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(oldWork.decisionId)}`),
    "consumed", "the old Bot Pass Work remains immutable after successor reconciliation");

  const diagnosticsResult = await request("download_server_diagnostics", room);
  assert.equal(diagnosticsResult.status, 200, JSON.stringify(diagnosticsResult.data));
  const records = diagnosticsResult.data.records;
  const targetOpened = records.find((record) => record.event === "target_card_lifecycle"
    && record.effect === "steal" && record.stage === "opened");
  assert.ok(targetOpened, "the server trace records target_card opened separately from durable Work");
  assert.equal(targetOpened.result, "opened");
  assert.deepEqual(targetOpened.candidateCounts, { hand: 3, equipment: 1, judgement: 1 },
    "public equipment and judgement candidates are counted without exposing card identities");
  assert.equal(targetOpened.candidateCount, 5);
  const targetWorkCreated = records.find((record) => record.event === "target_card_lifecycle"
    && record.effect === "steal" && record.stage === "work_created"
    && record.operationRef === targetOpened.operationRef);
  assert.ok(targetWorkCreated, "the diagnostic records the actual persisted target-card Work separately");
  assert.equal(targetWorkCreated.result, "scheduled");
  assert.equal(targetWorkCreated.workStatus, "pending");
  assert.equal(targetWorkCreated.nextObligation, "bot");
  assert.equal(targetWorkCreated.operationRef, targetOpened.operationRef,
    "opened and persisted Work correlate by the sanitized target-card revision");
  const supersession = records.find((record) => record.event === "bot_progress_lifecycle"
    && record.completionDisposition === "superseded" && record.completionReason === "version_advanced"
    && record.snapshotMutationVersion === oldProposal.successorFence.mutationVersion);
  assert.ok(supersession, `the persisted DO completion records the pre-complete fence and timer race: ${JSON.stringify(records)}`);
  assert.equal(supersession.generation, oldProposal.successorFence.generation + 1,
    "the old ticket advances exactly one generation before fresh Queue reconciliation");
  assert.equal(supersession.expectedNextKind, oldProposal.nextKind,
    "the DO records the actual successor proposed by the consumed Bot Pass");
  assert.equal(supersession.expectedObligationKind, "bot_action",
    "the transition record keeps the typed canonical actor/revision obligation class");
  const safeDiagnostics = JSON.stringify(diagnosticsResult.data);
  for (const privateValue of [room.token, room.code, room.roomId, humanId, lordBotId, renegadeId, sourceId,
    ...allTargetCandidates.map(({ id }) => id), steal.id]) {
    assert.equal(safeDiagnostics.includes(privateValue), false, `server diagnostics exposed private value ${privateValue}`);
  }
});

test("D99-L07 real timer-only completion is superseded after authenticated timer settlement", {
  timeout: 30_000,
}, async () => {
  // The capability-gated seed hook installs the one-shot completion boundary
  // before its normal mutation-finish wake. The fixture starts with a real
  // future discard-turn timer; no ticket is fabricated or manually run.
  const priorDiscard = card("Dodge", "d99-l07-timer-handoff-discard");
  const room = await createSeededRuntimeRoom("D99-L07 timer-only successor", {
    runtimeTest: { timerHandoffMs: 8_000,
      completionPause: { expectedResultKind: "committed_or_stale", expectedNextKind: "timer" } },
    discard: [priorDiscard],
    turnSeat: 1,
  });
  localCompletionRooms.push(room);
  try {
    const canonicalTimer = JSON.parse(query(`SELECT json_object('phase',phase,'kind',json_extract(pending_json,'$.kind'),
      'deadline',json_extract(pending_json,'$.deadline'),'turnSeat',turn_seat,'epoch',turn_epoch)
      FROM rooms WHERE id=${quote(room.roomId)}`));
    assert.equal(canonicalTimer.phase, "resolving");
    assert.equal(canonicalTimer.kind, "discard_turn_handoff");
    assert.ok(Number(canonicalTimer.deadline) > Date.now());

    let paused = null;
    const barrierDeadline = Date.now() + 4_000;
    while (Date.now() < barrierDeadline) {
      const status = await runtimeControl("completion-pause-status", room);
      if (status.entered) { paused = status; break; }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(paused, "the actual Worker produced the canonical timer successor and paused before /complete");
    assert.equal(paused.summary.resultKind, "committed_or_stale");
    assert.equal(paused.summary.nextKind, "timer");
    assert.equal(paused.summary.timerKind, "discard_turn_handoff");
    assert.equal(paused.summary.successorObligationKind, "timer");
    assert.ok(typeof paused.summary.timerIdentity === "string" && paused.summary.timerIdentity.length > 0);
    assert.equal(paused.summary.dueAt, Number(canonicalTimer.deadline));
    assert.ok(Number.isSafeInteger(paused.summary.successorFence?.mutationVersion));
    assert.ok(Number.isSafeInteger(paused.summary.successorFence?.generation));

    const heldRuntime = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(heldRuntime.status, 200);
    assert.equal(heldRuntime.data.state, "running");
    assert.equal(heldRuntime.data.generation, paused.summary.successorFence.generation);
    const waitMs = Math.max(0, Number(canonicalTimer.deadline) - Date.now() + 5);
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));

    // This is the ordinary authenticated game timer action. Its canonical
    // write completes the durable mutation intent before the paused old
    // successor reaches Durable Object /complete.
    const timerSettledAt = Date.now();
    const timerSettlement = await request("advance_timers", room);
    assert.equal(timerSettlement.status, 200, JSON.stringify(timerSettlement.data));
    const settled = JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'pending',pending_json,
      'turnSeat',turn_seat,'epoch',turn_epoch) FROM rooms WHERE id=${quote(room.roomId)}`));
    assert.equal(settled.status, "playing");
    assert.equal(settled.phase, "draw");
    assert.equal(settled.pending, null, "the canonical turn-start checkpoint settles exactly once");
    const afterTimerMutation = await localRuntimeStatus(room.roomId, room.code);
    assert.ok(afterTimerMutation.data.mutationVersion > paused.summary.successorFence.mutationVersion,
      "the authenticated timer mutation advances the DO fence while the old timer result is still held");

    await runtimeControl("resume-before-complete", room);
    const freshDeadline = Date.now() + 8_000;
    let freshRuntime = null;
    while (Date.now() < freshDeadline) {
      freshRuntime = await localRuntimeStatus(room.roomId, room.code);
      if (freshRuntime.data.generation > paused.summary.successorFence.generation
        && ["scheduled", "issued", "running", "idle"].includes(freshRuntime.data.state)) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(freshRuntime.data.generation > paused.summary.successorFence.generation,
      `the old timer completion is retired by exactly a fresh generation: ${JSON.stringify(freshRuntime.data)}`);
    assert.notEqual(freshRuntime.data.state, "failed", JSON.stringify(freshRuntime.data));
    assert.equal(freshRuntime.data.lastError, null, "canonical supersession is not reported as an invalid completion");

    // Read-only SQLite/DO observations do not wake the game. Let the ordinary
    // Alarm -> Queue path assign the current real Bot obligation without
    // polling the public room endpoint.
    const turnDeadline = Date.now() + 8_000;
    let progressed = null;
    while (Date.now() < turnDeadline) {
      progressed = JSON.parse(query(`SELECT json_object('phase',phase,'turnSeat',turn_seat,'epoch',turn_epoch,
        'pendingKind',json_extract(pending_json,'$.kind')) FROM rooms WHERE id=${quote(room.roomId)}`));
      if (Number(progressed.epoch) >= 1 && progressed.pendingKind !== "discard_turn_handoff") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(Number(progressed.epoch) >= 1, `the timer and turn boundary advance once through canonical code: ${JSON.stringify(progressed)}`);
    assert.notEqual(progressed.pendingKind, "discard_turn_handoff");
    const nextBotId = query(`SELECT id FROM players WHERE room_id=${quote(room.roomId)} AND seat=1`);
    const workDeadline = Date.now() + 6_000;
    let nextBotWorkCount = 0;
    while (Date.now() < workDeadline) {
      nextBotWorkCount = Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}
        AND bot_id=${quote(nextBotId)} AND created_at >= ${timerSettledAt}
        AND status IN ('pending','claimed','consumed')`));
      if (nextBotWorkCount > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(nextBotWorkCount >= 1,
      "the ordinary Alarm -> Queue path creates and consumes real Work for the next Bot obligation");
    const diagnostics = await request("download_server_diagnostics", room);
    assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
    const supersession = diagnostics.data.records.find((record) => record.event === "bot_progress_lifecycle"
      && record.completionDisposition === "superseded" && record.completionReason === "version_advanced"
      && record.expectedNextKind === "timer"
      && record.snapshotMutationVersion === paused.summary.successorFence.mutationVersion);
    assert.ok(supersession, "the authenticated export records the old timer proposal and durable supersession");
    assert.equal(supersession.generation, paused.summary.successorFence.generation + 1);
    assert.equal(supersession.expectedTimerDueAt, Number(canonicalTimer.deadline));
    assert.equal(supersession.observedTimerDueAt, null);
    assert.equal(supersession.observedTimerPresent, false, "the persisted probe records that the old timer is absent after settlement");
    assert.equal(supersession.observedTimerKind, null);
    assert.equal(supersession.expectedObligationKind, "timer");
    assert.equal(supersession.timerIdentityMatches, false,
      "the persisted diagnostic distinguishes a missing old handoff from a same-deadline different checkpoint");
    for (const privateValue of [room.token, room.code, room.roomId, priorDiscard.id]) {
      assert.equal(JSON.stringify(diagnostics.data).includes(privateValue), false,
        `timer-only completion diagnostics exclude private or identifying value ${privateValue}`);
    }
  } finally {
    await runtimeControl("resume-before-complete", room);
  }
});

test("D99-L11 a superseded Negation successor also recovers Burning Bridges target_card", {
  timeout: 40_000,
}, async () => {
  const root = card("Dismantle", "d99-l11-burning-bridges-root");
  const targetHand = [card("Peach", "d99-l11-hidden-1", "♥"), card("Dodge", "d99-l11-hidden-2", "♦"),
    card("Attack", "d99-l11-hidden-3", "♣")];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Rebel", role: "Rebel", hero: "guo-jia", hand: targetHand },
      { name: "Bot Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Bot Renegade", role: "Renegade", hero: "lu-xun", hand: [] },
      { name: "Bot Loyalist", role: "Loyalist", hero: "xu-chu", hand: [root] },
    ],
    turnSeat: 0,
    phase: "play",
    // Bots 1 and 2 must not acquire alternate targetable cards before the
    // source takes its turn; with an empty deck, the seeded human is the only
    // legal Burning Bridges target and the interleaving stays deterministic.
    deck: [],
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, , , sourceId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), 4);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the genuine mixed room is fully seeded before its first scheduler wake");

  const snapshot = () => JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,
    'pendingKind',json_extract(pending_json,'$.kind'),'windowId',json_extract(pending_json,'$.windowId'),
    'deadline',json_extract(pending_json,'$.deadline'),
    'sourceId',COALESCE(json_extract(pending_json,'$.sourceId'),json_extract(pending_json,'$.continuation.sourceId')),
    'targetId',COALESCE(json_extract(pending_json,'$.targetId'),json_extract(pending_json,'$.continuation.effectTargetId'),
      json_extract(pending_json,'$.continuation.effect.targetId')),
    'effect',json_extract(pending_json,'$.continuation.effect.kind')) FROM rooms WHERE id=${quote(room.roomId)}`));
  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  const windowDeadline = Date.now() + 25_000;
  let window = null;
  let latest = null;
  while (Date.now() < windowDeadline) {
    latest = snapshot();
    if ((latest.pendingKind === "negation_window" || latest.pendingKind === "response")
      && latest.sourceId === sourceId && latest.targetId === humanId && latest.effect === "dismantle") {
      window = latest;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(window, `the real Bot opens Burning Bridges against the human: ${JSON.stringify({
    latest, sourceHand: query(`SELECT hand_json FROM players WHERE id=${quote(sourceId)}`),
    runtime: (await localRuntimeStatus(room.roomId, room.code)).data,
    work: query(`SELECT json_group_array(json_object('seat',players.seat,'revision',action_revision,'status',status))
      FROM bot_work JOIN players ON players.id=bot_work.bot_id WHERE bot_work.room_id=${quote(room.roomId)}`),
    recentLog: JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).slice(-8),
  })}`);
  const humanView = await state(room.code, room.token);
  assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
  assert.ok(humanView.data.currentAction?.legalActions?.includes("decline_response"));

  await runtimeControl("pause-before-complete", room, { expectedResultKind: "committed_or_stale" });
  const humanPass = await request("decline_response", { code: room.code, token: room.token,
    ...(window.windowId ? { windowId: window.windowId } : {}) });
  assert.equal(humanPass.status, 200, JSON.stringify(humanPass.data));
  let paused = null;
  const pauseDeadline = Math.min(Date.now() + 7_000, Number(window.deadline) + 1_000);
  while (Date.now() < pauseDeadline) {
    const status = await runtimeControl("completion-pause-status", room);
    if (status.entered) { paused = status.summary; break; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(paused, "a real Bot response reaches the post-commit completion barrier");
  assert.equal(paused.resultKind, "committed_or_stale");
  assert.equal(paused.nextKind, "bot");
  const oldWork = JSON.parse(query(`SELECT json_object('status',status,'decisionId',decision_id,'revision',action_revision)
    FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(paused.completedDecisionId)}`));
  assert.equal(oldWork.status, "consumed", "the held successor follows a committed Bot response, not an uncommitted proposal");

  const stillOpen = snapshot();
  const remaining = Math.max(0, Number(stillOpen.deadline) - Date.now() + 10);
  if (remaining) await new Promise((resolve) => setTimeout(resolve, remaining));
  const timerSettledAt = Date.now();
  const settled = await request("advance_timers", room);
  assert.equal(settled.status, 200, JSON.stringify(settled.data));
  const opened = snapshot();
  assert.equal(opened.pendingKind, "target_card", JSON.stringify(opened));
  assert.equal(opened.sourceId, sourceId);
  assert.equal(opened.targetId, humanId);
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(humanId)}`)), 3);

  await runtimeControl("resume-before-complete", room);
  const workDeadline = Date.now() + 10_000;
  let newWork = null;
  while (Date.now() < workDeadline) {
    const row = query(`SELECT json_object('status',status,'decisionId',decision_id,'revision',action_revision)
      FROM bot_work WHERE room_id=${quote(room.roomId)} AND bot_id=${quote(sourceId)}
        AND created_at >= ${timerSettledAt} AND decision_id != ${quote(paused.completedDecisionId)}
      ORDER BY created_at DESC LIMIT 1`);
    newWork = row ? JSON.parse(row) : null;
    if (newWork) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(newWork, "the ordinary DO Alarm and Queue create exact current-revision Bot Work");
  assert.notEqual(newWork.revision, oldWork.revision);
  const finished = await waitForSeededRoom(room,
    (value) => value.status === "playing" && value.phase === "play" && value.turnSeat === 3 && value.pendingKind === null,
    "the mandatory Burning Bridges choice settles and the source Bot resumes its turn", 15_000);
  assert.equal(finished.pendingKind, null);
  assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(oldWork.decisionId)}`),
    "consumed", "the original Negation response remains immutable");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(room.roomId)}
    AND json_extract(value,'$.id')=${quote(root.id)}`)), 1, "the paid Burning Bridges card is discarded once");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(room.roomId)}
    AND json_extract(value,'$.id') IN (${targetHand.map(({ id }) => quote(id)).join(",")})`)), 1,
  "the canonical target_card choice discards one and only one protected hand card");
  for (const physical of [root, ...targetHand]) assert.equal(physicalCardCount(room.roomId, physical.id), 1,
    `${physical.id} remains in exactly one physical zone`);

  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  assert.ok(diagnostics.data.records.some((record) => record.event === "bot_progress_lifecycle"
    && record.completionDisposition === "superseded" && record.completionReason === "version_advanced"
    && record.expectedNextKind === "bot"), "the authenticated diagnostics preserve the old result and recovery disposition");
  const serialized = JSON.stringify(diagnostics.data);
  for (const privateValue of [room.token, room.code, room.roomId, humanId, sourceId, root.id,
    ...targetHand.map(({ id }) => id)]) {
    assert.equal(serialized.includes(privateValue), false, `diagnostics do not expose ${privateValue}`);
  }
});

test("D99-L12 a superseded Harvest response resumes its mandatory Bot choice", {
  timeout: 45_000,
}, async () => {
  const rootHarvest = card("BumperHarvest", "d99-l12-harvest-root");
  const safeDraws = Array.from({ length: 8 }, (_, index) => card(index % 2 ? "Peach" : "Dodge", `d99-l12-safe-${index}`));
  const revealed = [card("Dodge", "d99-l12-pool-1", "♠"), card("Peach", "d99-l12-pool-2", "♥"),
    card("Attack", "d99-l12-pool-3", "♦"), card("Peach", "d99-l12-pool-4", "♣")];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Rebel", role: "Rebel", hero: "guo-jia", hand: [] },
      { name: "Bot Lu Xun", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Bot Zhao Yun", role: "Renegade", hero: "zhao-yun", hand: [] },
      { name: "Bot Cao Cao", role: "Lord", hero: "cao-cao", hand: [rootHarvest] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [...safeDraws, ...revealed],
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, , , sourceId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), 4);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the mixed Harvest room is fully seeded before scheduler work starts");

  const canonical = () => {
    const row = query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'pending',pending_json) FROM rooms WHERE id=${quote(room.roomId)}`);
    const roomState = JSON.parse(row);
    return { ...roomState, pending: roomState.pending ? JSON.parse(roomState.pending) : null };
  };
  const waitFor = async (predicate, label, timeoutMs = 18_000) => {
    const deadline = Date.now() + timeoutMs;
    let latest;
    while (Date.now() < deadline) {
      latest = canonical();
      if (predicate(latest, latest.pending)) return latest;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(`${label}; canonical=${JSON.stringify(latest)}; runtime=${JSON.stringify((await localRuntimeStatus(room.roomId, room.code)).data)}`);
  };
  const waitForHarvestWindow = (actorId, label) => waitFor((_state, pending) => pending?.kind === "negation_window"
    && pending.continuation?.effect?.kind === "harvest_target"
    && pending.continuation?.effect?.pending?.actorId === actorId
    && pending.continuation?.effect?.pending?.sourceId === sourceId, label);
  const passHumanHarvestWindow = async (actorId, label, raceTimer = true) => {
    const windowState = await waitForHarvestWindow(actorId, label);
    const humanView = await state(room.code, room.token);
    assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
    assert.ok(humanView.data.currentAction?.legalActions?.includes("decline_response"),
      `the authenticated human has the canonical pass for ${label}`);
    const windowId = humanView.data.currentAction.negationWindowId;
    const post = async (action) => {
      const result = await request(action, { code: room.code, token: room.token, windowId });
      assert.ok([200, 409].includes(result.status), JSON.stringify(result.data));
      return result;
    };
    const replies = raceTimer
      ? await Promise.all([post("decline_response"), post("advance_timers"), post("start_response_timer")])
      : [await post("decline_response")];
    assert.ok(replies.some((reply) => reply.status === 200), `${label}: at least one authenticated settlement request committed`);
    return windowState;
  };

  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  await waitForHarvestWindow(sourceId, "the real Lord Bot opens its first Harvest participant window");
  await runtimeControl("pause-before-complete", room, { expectedResultKind: "committed_or_stale" });
  await passHumanHarvestWindow(sourceId, "Bot source's first Harvest choice", false);

  let paused = null;
  const pauseDeadline = Date.now() + 8_000;
  while (Date.now() < pauseDeadline) {
    const status = await runtimeControl("completion-pause-status", room);
    if (status.entered) { paused = status.summary; break; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(paused, "the actual Bot Harvest choice reaches the post-commit barrier before its successor completion");
  assert.equal(paused.resultKind, "committed_or_stale");
  assert.ok(["bot", "human", "timer"].includes(paused.nextKind), JSON.stringify(paused));
  assert.ok(Number.isSafeInteger(paused.successorFence?.mutationVersion));
  const oldWork = JSON.parse(query(`SELECT json_object('decisionId',w.decision_id,'status',w.status,'seat',p.seat,
      'revision',w.action_revision) FROM bot_work w JOIN players p ON p.id=w.bot_id
      WHERE w.room_id=${quote(room.roomId)} AND w.decision_id=${quote(paused.completedDecisionId)}`));
  assert.equal(oldWork.status, "consumed");
  assert.equal(oldWork.seat, 3, "the held completion is a genuine Bot response in the Harvest continuation");

  // Let the actual Negation deadline settle while the old Bot result remains
  // held. The canonical game now has a legal Harvest choice, so the old
  // response-completion proposal cannot silently replace that obligation.
  const beforeTimer = canonical();
  assert.equal(beforeTimer.pending?.kind, "negation_window", JSON.stringify(beforeTimer.pending));
  const waitMs = Math.max(0, Number(beforeTimer.pending.deadline) - Date.now() + 10);
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
  const timerSettledAt = Date.now();
  const timerSettlement = await request("advance_timers", room);
  assert.equal(timerSettlement.status, 200, JSON.stringify(timerSettlement.data));
  const harvestChoice = await waitFor((_state, pending) => pending?.kind === "harvest" && pending.actorId === sourceId,
    "the actual Negation timer opens the source Bot's mandatory Harvest choice");
  const poolIds = harvestChoice.pending.availableIds ?? [];
  assert.ok(poolIds.length >= 2, "the canonical Harvest pool remains available after timer settlement");
  await runtimeControl("resume-before-complete", room);

  const runtimeDeadline = Date.now() + 8_000;
  let runtime = null;
  while (Date.now() < runtimeDeadline) {
    runtime = await localRuntimeStatus(room.roomId, room.code);
    if (runtime.data.generation > paused.successorFence.generation
      && ["scheduled", "issued", "running", "idle"].includes(runtime.data.state)) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(runtime.data.generation > paused.successorFence.generation, JSON.stringify(runtime.data));
  assert.notEqual(runtime.data.state, "failed", JSON.stringify(runtime.data));

  const botWorkDeadline = Date.now() + 8_000;
  let botWork = null;
  while (Date.now() < botWorkDeadline) {
    const row = query(`SELECT json_object('decisionId',w.decision_id,'status',w.status,'revision',w.action_revision,
        'seat',p.seat) FROM bot_work w JOIN players p ON p.id=w.bot_id
        WHERE w.room_id=${quote(room.roomId)} AND w.bot_id=${quote(sourceId)} AND w.created_at >= ${timerSettledAt}
          AND w.decision_id != ${quote(oldWork.decisionId)}
        ORDER BY w.created_at DESC LIMIT 1`);
    botWork = row ? JSON.parse(row) : null;
    if (botWork?.status === "consumed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(botWork, `the current Harvest choice receives exact Bot Work: ${JSON.stringify(harvestChoice.pending)}`);
  assert.equal(botWork.status, "consumed", JSON.stringify(botWork));
  assert.equal(botWork.seat, 3);
  assert.notEqual(botWork.revision, oldWork.revision);
  assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(oldWork.decisionId)}`),
    "consumed", "the original Bot Harvest Work stays immutable after reconciliation");
  const sourceHand = JSON.parse(query(`SELECT hand_json FROM players WHERE id=${quote(sourceId)}`));
  const chosenPoolCards = sourceHand.filter(({ id }) => poolIds.includes(id));
  assert.equal(chosenPoolCards.length, 1,
    "the exact fresh Harvest Work takes one revealed physical card for its Bot actor");
  const pendingAfterBotPick = canonical().pending;
  const harvestEffectPending = pendingAfterBotPick?.kind === "negation_window"
    ? pendingAfterBotPick.continuation?.effect?.pending : pendingAfterBotPick;
  assert.equal(harvestEffectPending?.heldCards?.filter(({ id }) => id === rootHarvest.id).length, 1,
    "the paid Harvest root remains in the canonical held-card continuation until all participants settle");
  assert.equal(physicalCardCount(room.roomId, rootHarvest.id), 0,
    "the held root is not duplicated in deck, discard, hand, equipment, or judgement zones");
  const harvestPool = new Set(poolIds);
  for (const physical of [...safeDraws, ...revealed]) {
    const physicalZones = physicalCardCount(room.roomId, physical.id);
    assert.ok(physicalZones <= 1, `${physical.id} is never duplicated across physical card zones`);
    if (!harvestPool.has(physical.id)) assert.equal(physicalZones, 1,
      `${physical.id} remains exactly once in an authoritative physical zone`);
    if (physical.id === chosenPoolCards[0]?.id) assert.equal(physicalZones, 1,
      "the selected revealed card is present exactly once in a physical zone");
  }

  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  assert.ok(diagnostics.data.records.some((record) => record.event === "bot_progress_lifecycle"
    && record.completionDisposition === "superseded" && record.completionReason === "version_advanced"
    && record.expectedNextKind === paused.nextKind), "the server export records the exact old successor and fresh canonical reconciliation");
  const serialized = JSON.stringify(diagnostics.data);
  for (const privateValue of [room.token, room.code, room.roomId, humanId, sourceId,
    ...safeDraws.map(({ id }) => id), ...revealed.map(({ id }) => id)]) {
    assert.equal(serialized.includes(privateValue), false, `Harvest diagnostics do not expose ${privateValue}`);
  }
});

test("D99-L13 one real canonical Bot commit survives a post-consumption successor-read failure", {
  timeout: 45_000,
}, async () => {
  const deck = Array.from({ length: 24 }, (_, index) =>
    card(index % 2 ? "Dodge" : "Peach", "d99-l13-deck-" + (index + 1), index % 2 ? "♠" : "♥"));
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Loyalist Bot", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Rebel Bot", role: "Rebel", hero: "xu-chu", hand: [] },
      { name: "Renegade Bot", role: "Renegade", hero: "gongsun-zan", hand: [] },
    ],
    turnSeat: 0,
    phase: "play",
    deck,
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, firstBotId] = fixture.fixture.players.map(({ id }) => id);
  sql("UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id WHERE room_id="
    + quote(room.roomId) + " AND seat BETWEEN 1 AND 3");
  assert.equal(Number(query("SELECT COUNT(*) FROM players WHERE room_id=" + quote(room.roomId)
    + " AND controller_type='human' AND is_test_player=0 AND seat=0")), 1);
  assert.equal(Number(query("SELECT COUNT(*) FROM players WHERE room_id=" + quote(room.roomId)
    + " AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3")), 3);
  assert.equal(query("SELECT json_array_length(hand_json) FROM players WHERE id=" + quote(firstBotId)), "0");
  assert.equal(Number(query("SELECT COUNT(*) FROM bot_work WHERE room_id=" + quote(room.roomId))), 0,
    "the mixed fixture starts with no fabricated Bot Work");
  const physicalCardsBefore = physicalCardIds(room.roomId).sort();

  await runtimeControl("fail-next-successor-read-after-commit", room);
  const endTurn = await request("end_turn", room);
  assert.equal(endTurn.status, 200, JSON.stringify(endTurn.data));

  const firstCommitDeadline = Date.now() + 10_000;
  let firstWork = null;
  while (Date.now() < firstCommitDeadline) {
    const row = query("SELECT json_object('decisionId',w.decision_id,'actorId',w.bot_id,"
      + "'revision',w.action_revision,'status',w.status,'seat',p.seat) "
      + "FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=" + quote(room.roomId)
      + " AND w.status='consumed' ORDER BY w.rowid ASC LIMIT 1");
    firstWork = row ? JSON.parse(row) : null;
    if (firstWork) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(firstWork, "the real Queue commits one Bot action before the injected successor read failure");
  assert.equal(firstWork.actorId, firstBotId);
  assert.equal(firstWork.seat, 1);
  assert.equal(firstWork.status, "consumed");

  const handoff = await waitForSeededRoom(room,
    (value) => value.status === "playing" && value.turnSeat === 0 && value.phase.startsWith("draw") && value.pendingKind === null,
    "the Queue/DO successor retries and all three Bots hand the turn back to the human", 28_000);
  assert.equal(handoff.turnSeat, 0);
  const firstWorkRows = Number(query("SELECT COUNT(*) FROM bot_work WHERE room_id=" + quote(room.roomId)
    + " AND decision_id=" + quote(firstWork.decisionId) + " AND bot_id=" + quote(firstBotId)
    + " AND action_revision=" + quote(firstWork.revision) + " AND status='consumed'"));
  assert.equal(firstWorkRows, 1, "the canonical action's exact consumed Work identity occurs once");
  const nextConsumed = query("SELECT json_object('revision',action_revision,'status',status) FROM bot_work WHERE room_id="
    + quote(room.roomId) + " AND bot_id=" + quote(firstBotId) + " AND status='consumed' AND action_revision != "
    + quote(firstWork.revision) + " ORDER BY rowid ASC LIMIT 1");
  assert.ok(nextConsumed, "a fresh exact Work revision for the same real Bot is consumed through Queue");
  assert.deepEqual(physicalCardIds(room.roomId).sort(), physicalCardsBefore,
    "the canonical draw/play sequence neither loses nor duplicates a physical card");

  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  const recoveries = diagnostics.data.records.filter((record) => record.event === "bot_progress_lifecycle"
    && record.completionReason === "prior_work_terminal");
  assert.ok(recoveries.length >= 1, "server diagnostics record typed successor-only recovery after terminal Work");
  assert.ok(recoveries.some((record) => record.completionDisposition === "recheck"
    && record.result === "scheduled" && record.alarmAt !== null));
  assert.equal(diagnostics.data.records.some((record) => record.event === "bot_progress_lifecycle"
    && record.errorCode === "invalid_completion"), false, "the completed Bot action is not rejected as an invalid action retry");
  const serialized = JSON.stringify(diagnostics.data);
  for (const privateValue of [room.token, room.code, room.roomId, humanId, firstBotId,
    ...deck.map(({ id }) => id)]) {
    assert.equal(serialized.includes(privateValue), false, "server diagnostics do not expose " + privateValue);
  }
});

test("D99-L14 the real Queue retries a fenced missing-Work insert and exhausts without reserving or mutating", {
  timeout: 55_000,
}, async () => {
  const safeDeck = (prefix) => Array.from({ length: 24 }, (_, index) =>
    card(index % 2 ? "Dodge" : "Peach", `${prefix}-${index + 1}`, index % 2 ? "♠" : "♥"));
  const transient = await createMixedTurnBoundaryRoom("D99-L14 transient protected insert",
    { deck: safeDeck("d99-l14-transient") });
  await runtimeControl("fail-protected-work-insert", transient.room, { count: 1 });
  const initialReserved = Number(query(`SELECT COALESCE((SELECT actions_reserved FROM bot_room_scheduler
    WHERE room_id=${quote(transient.room.roomId)}),0)`));
  const ended = await requestForViewer("end_turn", transient.room, transient.humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));

  const firstWorkDeadline = Date.now() + 18_000;
  let firstWork = null;
  while (Date.now() < firstWorkDeadline) {
    const row = query(`SELECT json_object('decisionId',decision_id,'actorId',bot_id,'revision',action_revision,'status',status)
      FROM bot_work WHERE room_id=${quote(transient.room.roomId)} ORDER BY rowid LIMIT 1`);
    firstWork = row ? JSON.parse(row) : null;
    if (firstWork?.status === "consumed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(firstWork?.status === "consumed", "a later genuine Queue grant obtains a fresh lease, inserts and consumes Work");
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(transient.room.roomId)}
    AND decision_id=${quote(firstWork.decisionId)} AND bot_id=${quote(firstWork.actorId)}
    AND action_revision=${quote(firstWork.revision)} AND status='consumed'`)), 1,
  "the recovered canonical Work identity is inserted and consumed once");
  assert.ok(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(transient.room.roomId)}`))
    > initialReserved, "the fresh valid lease reserves budget only when it inserts real Work");
  const transientHandoff = await waitForSeededRoom(transient.room,
    (value) => value.status === "playing" && value.turnSeat === 0 && value.phase.startsWith("draw") && value.pendingKind === null,
    "the three real Bots complete their ordinary turns and return to the human", 25_000);
  assert.equal(transientHandoff.turnSeat, 0);

  const transientDiagnostics = await request("download_server_diagnostics", transient.room);
  assert.equal(transientDiagnostics.status, 200, JSON.stringify(transientDiagnostics.data));
  const transientRecords = transientDiagnostics.data.records.filter((record) => record.event === "bot_progress_lifecycle");
  assert.ok(transientRecords.some((record) => record.errorCode === "work_missing" && record.result === "retry"
    && record.runtimeState === "retry_scheduled" && record.attempt === 1),
  "the protected insert rejection is recorded as one bounded typed retry");
  assert.ok(transientRecords.filter((record) => record.stage === "alarm_fired").length >= 2,
    "the persisted trace proves separate real Durable Object Alarm deliveries");
  assert.ok(transientRecords.filter((record) => record.stage === "queue_claimed").length >= 2,
    "the persisted trace proves separate real Queue grants, including the successful fresh lease");

  const exhausted = await createMixedTurnBoundaryRoom("D99-L14 bounded protected insert",
    { deck: safeDeck("d99-l14-bounded") });
  await runtimeControl("fail-protected-work-insert", exhausted.room, { count: 3 });
  const exhaustedTurn = await requestForViewer("end_turn", exhausted.room, exhausted.humanId);
  assert.equal(exhaustedTurn.status, 200, JSON.stringify(exhaustedTurn.data));
  const canonicalAfterTurn = JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,
    'turnEpoch',turn_epoch,'pendingKind',json_extract(pending_json,'$.kind')) FROM rooms WHERE id=${quote(exhausted.room.roomId)}`));
  const failedRuntime = await waitForRuntime(exhausted.room,
    (value) => value.state === "failed" && value.lastError?.code === "work_missing",
    "three unchanged protected insert failures reach the existing bounded terminal state", 26_000);
  assert.equal(failedRuntime.attempt, 3);
  assert.equal(failedRuntime.durable, true);
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(exhausted.room.roomId)}`), "0",
    "rejected protected inserts cannot leave phantom Work");
  assert.equal(Number(query(`SELECT actions_reserved FROM bot_room_scheduler WHERE room_id=${quote(exhausted.room.roomId)}`)), 0,
    "no protected insert failure reserves Bot action budget");
  assert.deepEqual(seededRoomProgress(exhausted.room), canonicalAfterTurn,
    "all retry failures leave canonical game state at the same obligation after the human turn boundary");
  const exhaustedDiagnostics = await request("download_server_diagnostics", exhausted.room);
  assert.equal(exhaustedDiagnostics.status, 200, JSON.stringify(exhaustedDiagnostics.data));
  const exhaustedRecords = exhaustedDiagnostics.data.records.filter((record) => record.event === "bot_progress_lifecycle");
  const retries = exhaustedRecords.filter((record) => record.errorCode === "work_missing");
  assert.equal(retries.length, 3, `all three bounded failure attempts remain diagnosable: ${JSON.stringify(exhaustedRecords)}`);
  assert.deepEqual(retries.map(({ attempt }) => attempt).sort(), [1, 2, 3]);
  const grants = exhaustedRecords.filter((record) => record.stage === "queue_claimed");
  const alarms = exhaustedRecords.filter((record) => record.stage === "alarm_fired");
  assert.equal(grants.length, 3, "exactly three genuine Queue tickets were granted");
  assert.equal(new Set(grants.map(({ generation }) => generation)).size, 3);
  assert.equal(alarms.length, 3, "exactly three real Alarm deliveries drove the bounded retry chain");
  assert.equal(new Set(alarms.map(({ generation }) => generation)).size, 3);
  assert.equal(exhaustedDiagnostics.data.currentState.runtime.state, "failed");
  assert.equal(exhaustedDiagnostics.data.currentState.runtime.alarmPresent, false);
  assert.equal(exhaustedDiagnostics.data.currentState.runtime.alarmAt, null,
    "the final durable diagnostic confirms the exhausted retry has no hot Alarm");
});

test("D99.6 R3a initial consumed Work returns its exact proof and fails closed without replay", {
  timeout: 22_000,
}, async () => {
  const room = await createSeededRuntimeRoom("D99.6 R3a initial consumed Work", {
    runtimeTest: { testDeliveryBudget: 1 },
    turnSeat: 0,
  });
  const ticket = await capturedTicket(room);
  await pauseQueue();
  const requestedDecisionId = crypto.randomUUID();
  const roomBefore = seededRoomProgress(room);
  const cardsBefore = physicalCardIds(room.roomId);
  const execution = await runtimeControl("run-ticket", room, { ticket, initialConsumedDecisionId: requestedDecisionId });
  assert.equal(execution.claim.disposition, "granted", JSON.stringify(execution));
  assert.equal(execution.result.kind, "failed");
  assert.equal(execution.result.stage, "reconcile");
  assert.equal(execution.result.code, "same_key_still_eligible");
  assert.equal(typeof execution.result.decisionId, "string",
    "the initial consumed-Work branch carries its exact typed proof reference to the DO");
  const decisionId = execution.result.decisionId;
  assert.ok(execution.result.successorObservation, "the canonical fenced observation accompanies the consumed proof");
  const obligation = execution.result.successorObservation.obligation;
  assert.equal(obligation.kind, "bot_action");
  const consumedWork = JSON.parse(query(`SELECT json_object('decisionId',decision_id,'actorId',bot_id,
    'revision',action_revision,'status',status,'attempts',attempts,'budgetReserved',budget_reserved,
    'leaseToken',lease_token,'leaseUntil',lease_until) FROM bot_work WHERE decision_id=${quote(decisionId)}`));
  assert.equal(consumedWork.decisionId, decisionId);
  assert.equal(consumedWork.actorId, obligation.actorId, "the test seed uses the actual canonical actor");
  assert.equal(consumedWork.revision, obligation.actionRevision, "the test seed uses the actual canonical revision");
  assert.deepEqual({ status: consumedWork.status, attempts: consumedWork.attempts, budgetReserved: consumedWork.budgetReserved,
    leaseToken: consumedWork.leaseToken, leaseUntil: consumedWork.leaseUntil },
  { status: "consumed", attempts: 1, budgetReserved: 1, leaseToken: null, leaseUntil: null },
  "the consumed row remains immutable and is not claimed or replayed");
  assert.deepEqual(seededRoomProgress(room), roomBefore, "the consumed-key failure does not mutate canonical game state");
  assert.deepEqual(physicalCardIds(room.roomId), cardsBefore, "the failed decision does not replay or move a card");

  const durable = await waitForRuntime(room, (runtime) => runtime.state === "failed"
    && runtime.lastError?.code === "same_key_still_eligible", "exact consumed-Work proof is durably classified");
  assert.equal(durable.lastError.stage, "reconcile");
  const lifecycle = await localLifecycleStatus(room);
  assert.equal(lifecycle.alarmAt, null, "a terminal invariant failure leaves no retry Alarm");
  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  assert.ok(diagnostics.data.records.some((record) => record.event === "bot_progress_lifecycle"
    && record.completionDisposition === "rejected" && record.completionReason === "same_key_still_eligible"
    && record.result === "failed"), "the durable diagnostic preserves the specific consumed-Work invariant reason");
});

test("D99-L08 a genuinely negated Steal never opens a target_card obligation", {
  timeout: 35_000,
}, async () => {
  const rootSteal = card("Steal", "d99-l08-negated-root");
  const humanNegation = card("Negation", "d99-l08-human-negation", "♣");
  const humanCards = [card("Peach", "d99-l08-human-hidden-1", "♥"),
    card("Dodge", "d99-l08-human-hidden-2", "♦"), card("Attack", "d99-l08-human-hidden-3", "♠")];
  const safeDeck = Array.from({ length: 24 }, (_, index) => card(index % 2 ? "Peach" : "Dodge", `d99-l08-safe-${index}`));
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Lord", role: "Lord", hero: "cao-cao", hand: [humanNegation, ...humanCards] },
      { name: "Bot Loyalist", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Bot Renegade", role: "Renegade", hero: "guo-jia", hand: [] },
      { name: "Bot Rebel", role: "Rebel", hero: "xu-chu", hand: [rootSteal] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: safeDeck,
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, , , sourceId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), 4);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND controller_type='bot'
    AND is_test_player=0 AND seat BETWEEN 1 AND 3`)), 3);
  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));

  const readPending = () => JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,
    'pendingKind',json_extract(pending_json,'$.kind'),'sourceId',COALESCE(json_extract(pending_json,'$.sourceId'),
      json_extract(pending_json,'$.continuation.sourceId')),'targetId',COALESCE(json_extract(pending_json,'$.targetId'),
      json_extract(pending_json,'$.continuation.effectTargetId'),json_extract(pending_json,'$.continuation.effect.targetId')),
      'effect',json_extract(pending_json,'$.continuation.effect.kind'),'deadline',json_extract(pending_json,'$.deadline'))
      FROM rooms WHERE id=${quote(room.roomId)}`));
  const openDeadline = Date.now() + 25_000;
  let opened = null;
  let latest = null;
  while (Date.now() < openDeadline) {
    latest = readPending();
    if (latest.pendingKind === "negation_window" && latest.sourceId === sourceId
      && latest.effect === "steal" && latest.targetId === humanId) { opened = latest; break; }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(opened, `the genuine Rebel Bot opened a legal Steal Negation window: ${JSON.stringify(latest)}`);
  const humanView = await state(room.code, room.token);
  assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
  assert.ok(humanView.data.currentAction?.legalActions?.includes("respond"), "the human Lord has an actual Negation response");
  assert.ok(humanView.data.currentAction?.options?.some((option) => option.providerId === "negation_card"),
    "canonical CurrentAction offers the human's physical Negation card");
  const negated = await request("respond", { code: room.code, token: room.token,
    providerId: "negation_card", cardId: humanNegation.id });
  assert.equal(negated.status, 200, JSON.stringify(negated.data));

  // Bots submit their real shared-window passes. The ordinary authenticated
  // timer endpoint settles the window; no direct D1 game-state writes follow
  // the Bot scheduler's first action.
  const finishDeadline = Date.now() + 20_000;
  let after = null;
  while (Date.now() < finishDeadline) {
    after = readPending();
    if (after.pendingKind !== "negation_window" && after.pendingKind !== "response") break;
    if (Number(after.deadline) > 0 && Number(after.deadline) <= Date.now()) {
      const advanced = await request("advance_timers", room);
      assert.equal(advanced.status, 200, JSON.stringify(advanced.data));
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  after = readPending();
  assert.notEqual(after.pendingKind, "target_card", "the canceled root never creates the mandatory follow-up choice");
  assert.equal(Number(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(humanId)}`)), 3,
    "the human's three protected cards remain untouched after the Negation is paid");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(sourceId)}
    AND EXISTS (SELECT 1 FROM json_each(hand_json) WHERE json_extract(value,'$.id') IN
      (${humanCards.map(({ id }) => quote(id)).join(",")}))`)), 0,
  "a genuinely negated Steal does not transfer any target card");
  assert.equal(Number(query(`SELECT COUNT(*) FROM rooms,json_each(discard_json) WHERE rooms.id=${quote(room.roomId)}
    AND json_extract(value,'$.id')=${quote(rootSteal.id)}`)), 1, "the canceled root card enters discard exactly once");
  for (const physical of [rootSteal, humanNegation, ...humanCards, ...safeDeck]) {
    assert.equal(physicalCardCount(room.roomId, physical.id), 1, `${physical.id} remains in exactly one physical zone`);
  }
  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  assert.equal(diagnostics.data.records.some((record) => record.event === "target_card_lifecycle"
    && record.effect === "steal" && record.stage === "opened"), false,
  "the authoritative server log has no target_card-opened record for the negated root");
  for (const privateValue of [room.token, room.code, room.roomId, humanId, sourceId,
    humanNegation.id, ...humanCards.map(({ id }) => id)]) {
    assert.equal(JSON.stringify(diagnostics.data).includes(privateValue), false,
      `the authenticated server diagnostics do not expose ${privateValue}`);
  }
});

test("D99-L09 a real authenticated turn-boundary write crossing mutation expiry renews and retains Bot coverage", {
  timeout: 40_000,
}, async () => {
  const { room, humanId } = await createMixedTurnBoundaryRoom("D99-L09 expiry barrier");
  await pauseQueue();
  await runtimeControl("limit-queue-messages", room, { steps: 1 });
  await runtimeControl("pause-after-turn-boundary-commit", room);
  const before = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(before.status, 200, JSON.stringify(before.data));

  let endTurn;
  try {
    // This is a real authenticated action. The local-only D1 wrapper pauses
    // after commitTurnBoundary's canonical SQL has committed, while the
    // Worker request still owns its normal mutation intent.
    endTurn = requestForViewer("end_turn", room, humanId);
    const enteredDeadline = Date.now() + 5_000;
    let paused = null;
    while (Date.now() < enteredDeadline) {
      const status = await runtimeControl("turn-boundary-mutation-pause-status", room);
      if (status.entered) { paused = status; break; }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(paused, "the real Worker reached the post-commit, pre-return D1 barrier");
    const during = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(during.status, 200, JSON.stringify(during.data));
    assert.equal(during.data.mutationIntentCount, 1, "the request has a durable intent while its write result is held");
    const checkpoint = JSON.parse(query(`SELECT json_object('phase',phase,'pendingKind',json_extract(pending_json,'$.kind'))
      FROM rooms WHERE id=${quote(room.roomId)}`));
    assert.equal(checkpoint.phase, "resolving");
    assert.equal(checkpoint.pendingKind, "turn_end_checkpoint", "the held statement is the actual canonical boundary commit");

    const durableBeforeExpiry = await runtimeControl("lifecycle-status", room);
    assert.equal(durableBeforeExpiry.pendingIntentCount, 1);
    assert.ok(Number.isSafeInteger(durableBeforeExpiry.alarmAt), JSON.stringify(durableBeforeExpiry));
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, durableBeforeExpiry.alarmAt - Date.now()) + 100));

    const expiryDeadline = Date.now() + 2_000;
    let expired = null;
    while (Date.now() < expiryDeadline) {
      const status = await localRuntimeStatus(room.roomId, room.code);
      const lifecycle = await runtimeControl("lifecycle-status", room);
      if (status.data.mutationIntentCount === 0 && status.data.mutationVersion > during.data.mutationVersion
        && lifecycle.pendingIntentCount === 0) {
        expired = { status: status.data, lifecycle };
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.ok(expired, "the normal DO Alarm expired the original intent with a monotonic fence increment");
    assert.notEqual(expired.status.state, "failed", "intent expiry cannot discard an admissible runtime obligation");

    await runtimeControl("resume-turn-boundary-mutation-pause", room);
    const response = await endTurn;
    assert.equal(response.status, 200, JSON.stringify(response.data));
    const canonical = JSON.parse(query(`SELECT json_object('status',r.status,'phase',r.phase,'turnSeat',r.turn_seat,
      'controller',p.controller_type,'alive',p.alive) FROM rooms r JOIN players p ON p.room_id=r.id AND p.seat=r.turn_seat
      WHERE r.id=${quote(room.roomId)}`));
    assert.equal(canonical.status, "playing");
    assert.equal(canonical.controller, "bot", JSON.stringify(canonical));
    assert.equal(canonical.alive, 1);
    const recovered = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
    assert.equal(recovered.data.mutationIntentCount, 0, "all request-owned intents are finalized");
    assert.ok(["scheduled", "issued", "running"].includes(recovered.data.state), JSON.stringify(recovered.data));
    const covered = await runtimeControl("lifecycle-status", room);
    assert.ok(Number.isSafeInteger(covered.alarmAt), "the late authenticated request leaves a durable DO wake");
  } finally {
    await fetch(`${baseUrl}/__test/bot-runtime-control`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "resume-turn-boundary-mutation-pause", roomId: room.roomId, roomCode: room.code }),
      signal: AbortSignal.timeout(2_000) }).catch(() => undefined);
    if (endTurn) await Promise.race([endTurn.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  }
});

test("D99-L10 a real post-commit finish ACK loss is covered by a fresh mutation wake", {
  timeout: 25_000,
}, async () => {
  const { room, humanId } = await createMixedTurnBoundaryRoom("D99-L10 lost finish ACK");
  await pauseQueue();
  await runtimeControl("limit-queue-messages", room, { steps: 1 });
  const before = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(before.status, 200, JSON.stringify(before.data));
  await runtimeControl("fail-next-mutation-finish-ack-after-commit", room);

  const ended = await requestForViewer("end_turn", room, humanId);
  assert.equal(ended.status, 200, JSON.stringify(ended.data));
  const canonical = JSON.parse(query(`SELECT json_object('status',r.status,'phase',r.phase,'turnSeat',r.turn_seat,
    'controller',p.controller_type,'alive',p.alive) FROM rooms r JOIN players p ON p.room_id=r.id AND p.seat=r.turn_seat
    WHERE r.id=${quote(room.roomId)}`));
  assert.equal(canonical.status, "playing");
  assert.equal(canonical.controller, "bot", JSON.stringify(canonical));
  assert.equal(canonical.alive, 1);
  const recovered = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  assert.equal(recovered.data.mutationIntentCount, 0, "the lost-ACK original and replacement intents are both retired");
  assert.ok(recovered.data.mutationVersion >= before.data.mutationVersion + 4,
    "prepare+commit and replacement prepare+commit are all durably reflected after the simulated lost ACK");
  assert.ok(["scheduled", "issued", "running"].includes(recovered.data.state), JSON.stringify(recovered.data));
  const covered = await runtimeControl("lifecycle-status", room);
  assert.ok(Number.isSafeInteger(covered.alarmAt), "the real DO keeps a durable wake after the committed finish response is lost");
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`)), 0,
    "the queue is held locally so no gameplay action is replayed or conflated with finish-ACK recovery");
});

test("D100-C real mixed Worker/D1/DO/Queue recovers the exact delayed Borrowed Sword choice", {
  timeout: 120_000,
}, async () => {
  await pauseQueue();

  const readPending = (room) => {
    const value = query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`);
    return value ? JSON.parse(value) : null;
  };
  const readPosition = (room) => JSON.parse(query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,
    'pendingJson',pending_json) FROM rooms WHERE id=${quote(room.roomId)}`));
  const replaySnapshot = (room) => [
    query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,
      'pending',pending_json,'discard',discard_json,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`),
    query(`SELECT json_object('seat',seat,'alive',alive,'hand',hand_json,'equipment',equipment_json,'judgement',judgement_json)
      FROM players WHERE room_id=${quote(room.roomId)} ORDER BY seat`),
    query(`SELECT json_object('decision',decision_id,'status',status,'revision',action_revision)
      FROM bot_work WHERE room_id=${quote(room.roomId)} ORDER BY created_at,decision_id`),
  ].join("\n");

  async function runScenario({ label, seatTwoAlive, humanHasHorse, holderHasAttack, sourceRole, humanRole,
    humanNegationResolution = "pass", exerciseDelayedQueueClaim = false }) {
    const borrowedSword = card("BorrowedSword", `${label}-root`);
    const humanNegation = card("Negation", `${label}-human-negation`, "♣");
    const holderWeapon = card("ZhugeCrossbow", `${label}-holder-weapon`, "♦");
    const seatTwoHorse = card("DefensiveHorse", `${label}-seat-two-horse`, "♥");
    const humanHorse = card("DefensiveHorse", `${label}-human-horse`, "♠");
    const sourceHorse = card("DefensiveHorse", `${label}-source-horse`, "♣");
    const holderAttack = card("Attack", `${label}-holder-attack`, "♠");
    const safeDraws = Array.from({ length: 12 }, (_, index) => card("Dodge", `${label}-safe-draw-${index + 1}`));
    const { room, humanId } = await createMixedTurnBoundaryRoom(`D100 ${label}`, {
      turnSeat: 0,
      deck: safeDraws,
      players: [
        { name: `D100 ${label} human`, role: humanRole, hero: humanRole === "Lord" ? "cao-cao" : "lu-xun", hand: [humanNegation],
          ...(humanHasHorse ? { equipment: { defensiveHorse: humanHorse } } : {}) },
        { name: `D100 ${label} Bot source`, role: sourceRole, hero: sourceRole === "Lord" ? "cao-cao" : "lu-xun", hand: [borrowedSword],
          equipment: { defensiveHorse: sourceHorse } },
        { name: `D100 ${label} seat two`, role: "Renegade", hero: "xu-chu", hand: [], alive: seatTwoAlive,
          hp: seatTwoAlive ? 4 : 0, maxHp: 4, ...(seatTwoAlive ? { equipment: { defensiveHorse: seatTwoHorse } } : {}) },
        { name: `D100 ${label} Rebel holder`, role: "Rebel", hero: "simayi", hand: holderHasAttack ? [holderAttack] : [],
          equipment: { weapon: holderWeapon } },
      ],
    });
    const sourceId = query(`SELECT id FROM players WHERE room_id=${quote(room.roomId)} AND seat=1`);
    const seatTwoId = query(`SELECT id FROM players WHERE room_id=${quote(room.roomId)} AND seat=2`);
    const holderId = query(`SELECT id FROM players WHERE room_id=${quote(room.roomId)} AND seat=3`);
    const originalAction = await state(room.code, room.token);
    assert.equal(originalAction.data.currentAction?.actorId, humanId, `${label}: the human owns the initial normal turn`);
    const ended = await requestForViewer("end_turn", room, humanId);
    assert.equal(ended.status, 200, `${label}: ${JSON.stringify(ended.data)}`);

    let generation = 0;
    let humanResolution = null;
    let sawBorrowedSwordNegation = false;
    let borrowedSwordCheckpoint = null;
    const progression = [];
    const negationDeadline = Date.now() + 45_000;
    while (Date.now() < negationDeadline) {
      const pending = readPending(room);
      const view = await state(room.code, room.token);
      assert.equal(view.status, 200, `${label}: ${JSON.stringify(view.data)}`);
      const position = readPosition(room);
      progression.push({ phase: position.phase, turnSeat: position.turnSeat,
        pendingKind: pending?.kind ?? null, pendingStage: pending?.stage ?? null,
        pendingActorId: pending?.actorId ?? null, borrowedSwordView: view.data.pendingBorrowedSword ?? null,
        pendingNegation: view.data.pendingNegation ?? null,
        negationWindowId: pending?.windowId ?? null, currentActorId: view.data.currentAction?.actorId ?? null,
        currentAction: view.data.currentAction?.legalActions ?? [], humanResolution });
      if (progression.length > 40) progression.shift();
      const actualBorrowedWindow = pending?.kind === "negation_window"
        && pending.continuation?.effect?.kind === "borrowed_sword";
      if (actualBorrowedWindow) sawBorrowedSwordNegation = true;
      const borrowedNegationStillActive = sawBorrowedSwordNegation && Boolean(view.data.pendingNegation);
      const forcedTargetChoice = view.data.pendingBorrowedSword?.stage === "choose_target";
      if (forcedTargetChoice) {
        borrowedSwordCheckpoint = { phase: position.phase, turnSeat: position.turnSeat,
          actorId: view.data.pendingBorrowedSword.actorId, holderId: view.data.pendingBorrowedSword.holderId,
          actionRevision: view.data.actionRevision };
        break;
      }
      if ((actualBorrowedWindow || borrowedNegationStillActive) && humanResolution === null) {
        if (humanNegationResolution === "pass"
          && (!pending?.windowId || view.data.currentAction?.negationWindowId === pending.windowId)
          && view.data.currentAction?.legalActions?.includes("decline_response")) {
          const passed = await requestForViewer("decline_response", room, humanId);
          assert.equal(passed.status, 200, `${label}: the real human Negation Pass must commit: ${JSON.stringify(passed.data)}`);
          humanResolution = "pass";
          continue;
        }
        if (humanNegationResolution === "expire" && pending?.kind === "negation_window") {
          const expiryDelay = Math.max(0, pending.deadline - Date.now() + 10);
          if (expiryDelay > 0) await new Promise((resolve) => setTimeout(resolve, expiryDelay));
          const expired = await request("advance_timers", room);
          assert.equal(expired.status, 200, `${label}: canonical timer expiry closes the human Negation window: ${JSON.stringify(expired.data)}`);
          humanResolution = "expire";
          continue;
        }
      }
      let ticket;
      try { ticket = await capturedTicket(room, generation, 12_000); }
      catch {
        const runtime = await localRuntimeStatus(room.roomId, room.code);
        assert.fail(`${label}: no actual Queue ticket while driving the canonical fixture; generation=${generation}; `
          + `room=${JSON.stringify(seededRoomProgress(room))}; pending=${JSON.stringify(readPending(room))}; `
          + `runtime=${JSON.stringify(runtime.data)}; view=${JSON.stringify(view.data.currentAction)}; progression=${JSON.stringify(progression)}`);
      }
      generation = ticket.generation;
      progression.push({ deliveredGeneration: ticket.generation, phase: readPosition(room).phase,
        pending: readPending(room)?.kind ?? null });
      if (progression.length > 40) progression.splice(0, progression.length - 40);
      const delivery = await runtimeControl("deliver-captured-ticket", room);
      assert.equal(delivery.delivered, true, `${label}: the real local Queue consumer receives its held ticket`);
      assert.equal(delivery.acknowledged, true, `${label}: durable real-Worker processing is acknowledged: ${JSON.stringify(delivery)}`);
    }
    assert.equal(humanResolution, humanNegationResolution,
      `${label}: the Borrowed Sword Negation window must resolve through the specified human/timer path`);
    assert.ok(borrowedSwordCheckpoint, `${label}: the real post-Negation continuation must reach the source Bot's mandatory target stage`);
    assert.equal(borrowedSwordCheckpoint.phase, "response");
    assert.equal(borrowedSwordCheckpoint.turnSeat, 1);
    assert.equal(borrowedSwordCheckpoint.actorId, sourceId);
    assert.equal(borrowedSwordCheckpoint.holderId, holderId);

    const exactTargetWorkRows = () => query(`SELECT json_object('decisionId',decision_id,'status',status,'revision',action_revision)
      FROM bot_work WHERE room_id=${quote(room.roomId)} AND bot_id=${quote(sourceId)}
        AND action_revision=${quote(borrowedSwordCheckpoint.actionRevision)}
      ORDER BY created_at DESC LIMIT 2`).split("\n").filter(Boolean).map((line) => JSON.parse(line));
    const targetWorkDeadline = Date.now() + 30_000;
    let targetWork = null;
    let targetTicket = null;
    let targetTransitionBefore = null;
    while (Date.now() < targetWorkDeadline) {
      const exactRows = exactTargetWorkRows();
      const active = exactRows.filter(({ status }) => status === "pending" || status === "claimed");
      if (active.length) {
        assert.equal(active.length, 1, `${label}: the exact mandatory target decision has one active canonical Work row`);
        targetWork = active[0];
        break;
      }
      const consumed = exactRows.find(({ status }) => status === "consumed");
      if (consumed) {
        targetWork = consumed;
        break;
      }

      // A deadline may expose the next canonical stage while an earlier Bot
      // decision still owns the current Queue ticket. Drive only that real
      // ticket until the exact target-revision Work is materialized.
      const predecessor = await capturedTicket(room, generation, 12_000);
      generation = predecessor.generation;
      targetTicket = predecessor;
      targetTransitionBefore = replaySnapshot(room);
      const advanced = await runtimeControl("deliver-captured-ticket", room);
      assert.equal(advanced.delivered, true, `${label}: the real Worker receives the pending predecessor ticket`);
      assert.equal(advanced.acknowledged, true, `${label}: the predecessor reaches durable canonical completion`);
    }
    assert.ok(targetWork, `${label}: the canonical target-revision Work must be created or consumed before timeout`);
    if (targetWork.status !== "consumed") {
      targetWork = exactTargetWorkRows().find(({ decisionId }) => decisionId === targetWork.decisionId) ?? targetWork;
      targetTicket = await capturedTicket(room, generation, 12_000);
      generation = targetTicket.generation;
    }
    let issueRef = null;
    if (exerciseDelayedQueueClaim) {
      assert.equal(targetWork.status, "pending");
      const firstIssue = await localRuntimeStatus(room.roomId, room.code);
      assert.equal(firstIssue.status, 200, JSON.stringify(firstIssue.data));
      assert.equal(firstIssue.data.state, "issued");
      assert.equal(firstIssue.data.generation, targetTicket.generation);
      assert.equal(firstIssue.data.ticketId, targetTicket.ticketId);
      assert.ok(firstIssue.data.watchdogAt > Date.now(), `${label}: the first accepted send owns a future claim watchdog`);
      assert.equal(firstIssue.data.transportAttempts, 1);
      const finishMutation = await runtimeControl("finish-issued-mutation", room);
      assert.equal(finishMutation.before.state, "issued");
      assert.equal(finishMutation.after.state, "issued");
      assert.equal(finishMutation.after.generation, targetTicket.generation);
      assert.equal(finishMutation.after.ticketId, targetTicket.ticketId);
      assert.equal(finishMutation.after.watchdogAt, firstIssue.data.watchdogAt,
        `${label}: finishing a real DO mutation cannot accelerate the issued-ticket watchdog`);
      assert.equal(finishMutation.after.transportAttempts, 1,
        `${label}: a mutation completion does not spend a Queue transport attempt`);
      for (const expectedAttempts of [2, 3]) {
        const expired = await runtimeControl("expire-watchdog", room);
        assert.equal(expired.delivered, true,
          `${label}: a local synthetic alarm delivers the real DO watchdog before attempt ${expectedAttempts}`);
        const retried = await waitForRuntime(room, (runtime) => runtime.state === "issued"
          && runtime.generation === targetTicket.generation && runtime.transportAttempts === expectedAttempts,
        `${label}: delayed Queue delivery reaches bounded same-ticket attempt ${expectedAttempts}`, 8_000);
        assert.equal(retried.ticketId, targetTicket.ticketId, `${label}: retry retains the same v2 ticket`);
      }
      const finalWake = await runtimeControl("expire-watchdog", room);
      assert.equal(finalWake.delivered, true, `${label}: the real DO arms the finite final claim grace`);
      const beforeClaim = await localRuntimeStatus(room.roomId, room.code);
      assert.equal(beforeClaim.data.state, "issued");
      assert.equal(beforeClaim.data.transportAttempts, 3);
      assert.equal(beforeClaim.data.ticketId, targetTicket.ticketId);

      const diagnosticsBeforeClaim = await runtimeControl("read-issue-diagnostics", room);
      assert.equal(diagnosticsBeforeClaim.captureEnabled, true);
      issueRef = diagnosticsBeforeClaim.runtimeSnapshot.ticketRef;
      assert.equal(typeof issueRef, "string");
      const relevant = diagnosticsBeforeClaim.records.filter((record) => record.ticketRef === issueRef
        && record.generation === targetTicket.generation);
      const stages = new Set(relevant.map((record) => record.stage));
      assert.ok(stages.has("queue_published"), `${label}: persisted send acceptance is distinguished from receipt`);
      assert.ok(stages.has("queue_received"), `${label}: the held local broker ticket has a real consumer receipt`);
      assert.ok(stages.has("queue_acknowledged"), `${label}: the held ticket records the actual ACK request`);
      assert.ok(relevant.filter((record) => record.stage === "queue_published").length >= 3,
        `${label}: the real DO publishes the same ticket three times without consuming it`);
      const finalGraceEvent = relevant.find((record) => record.stage === "final_claim_grace");
      assert.ok(finalGraceEvent, `${label}: the accepted but unclaimed ticket has bounded final grace`);
      assert.ok(Number.isSafeInteger(finalGraceEvent.finalClaimDeadline)
        && finalGraceEvent.finalClaimDeadline > Date.now(),
      `${label}: the finite final grace has a persisted terminal deadline`);
      for (const [secretKind, secret] of Object.entries({ roomId: room.roomId, token: room.token,
        ticketId: targetTicket.ticketId, playerId: sourceId, cardId: humanNegation.id })) {
        assert.equal(JSON.stringify(diagnosticsBeforeClaim).includes(secret), false,
          `${label}: stored diagnostics must not expose ${secretKind}`);
      }
      const opaqueFields = /^(?:gameRef|operationRef|eventKey|revisionRef|interactionRef|decisionRef|ticketRef|priorObligationRef|nextObligationRef)$/;
      const containsRoomCode = (value, field = "") => {
        if (Array.isArray(value)) return value.some(child => containsRoomCode(child));
        if (value && typeof value === "object") return Object.entries(value)
          .some(([key, child]) => key.includes(room.code) || containsRoomCode(child, key));
        // Digests and numeric timestamps can coincidentally contain the five-character code.
        if (typeof value === "string") return !(opaqueFields.test(field) && /^[0-9a-f]{32}$/.test(value)) && value.includes(room.code);
        return typeof value === "number" && String(value) === room.code;
      };
      const gameRef = createHash("sha256").update(`wtk-game\0${room.roomId.toLowerCase()}`).digest("hex").slice(0, 32);
      assert.equal(diagnosticsBeforeClaim.records.every(record => record.gameRef === gameRef), true,
        `${label}: diagnostic game references are the exact opaque room digest`);
      assert.equal(containsRoomCode(diagnosticsBeforeClaim), false,
        `${label}: stored diagnostics must not expose the room code as plaintext`);

      const dueDelay = Math.max(0, (beforeClaim.data.dueAt ?? 0) - Date.now());
      if (dueDelay > 0) await new Promise((resolve) => setTimeout(resolve, dueDelay + 25));
      const beforeSelection = replaySnapshot(room);
      const committed = await runtimeControl("deliver-captured-ticket", room);
      assert.equal(committed.delivered, true, `${label}: release uses the actual Worker Queue consumer`);
      assert.equal(committed.acknowledged, true, `${label}: exact delayed ticket is granted and canonically completed`);
      assert.notEqual(replaySnapshot(room), beforeSelection, `${label}: the exact ticket commits a real canonical game transition`);
    } else {
      const targetDeadline = Date.now() + 8_000;
      let targetConsumed = targetWork.status === "consumed";
      if (targetConsumed && targetTransitionBefore !== null) {
        assert.notEqual(replaySnapshot(room), targetTransitionBefore,
          `${label}: the exact mandatory-choice Work committed during predecessor progression`);
      }
      while (Date.now() < targetDeadline) {
        if (targetConsumed) break;
        const beforeTicket = replaySnapshot(room);
        const delivered = await runtimeControl("deliver-captured-ticket", room);
        assert.equal(delivered.delivered, true, `${label}: the real Queue consumer receives its held Bot ticket`);
        assert.equal(delivered.acknowledged, true, `${label}: the real Worker durably acknowledges the Bot ticket`);
        const exactConsumed = Number(query(`SELECT COUNT(*) FROM bot_work WHERE decision_id=${quote(targetWork.decisionId)} AND status='consumed'`));
        if (exactConsumed === 1) {
          assert.notEqual(replaySnapshot(room), beforeTicket,
            `${label}: the exact mandatory-choice Work commits one canonical transition`);
          targetConsumed = true;
          break;
        }
        targetTicket = await capturedTicket(room, targetTicket.generation, 12_000);
      }
      assert.equal(targetConsumed, true,
        `${label}: delayed predecessor Work must hand off to the exact current mandatory-choice Work`);
    }

    const selectedOrSettledDeadline = Date.now() + 8_000;
    let outcomePending = null;
    while (Date.now() < selectedOrSettledDeadline) {
      const current = readPosition(room);
      outcomePending = current.pendingJson ? JSON.parse(current.pendingJson) : null;
      if (outcomePending?.kind === "response" && outcomePending.continuation?.kind === "borrowed_sword_attack") break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const exactWorkConsumed = Number(query(`SELECT COUNT(*) FROM bot_work WHERE decision_id=${quote(targetWork.decisionId)} AND status='consumed'`));
    assert.equal(exactWorkConsumed, 1, `${label}: exactly one current source Work decision is consumed; target=${JSON.stringify(targetWork)}; ticket=${JSON.stringify(targetTicket)}; runtime=${JSON.stringify((await localRuntimeStatus(room.roomId, room.code)).data)}`);
    assert.equal(outcomePending?.kind, "response",
      `${label}: the canonical mandatory target action must reach the holder response; room=${JSON.stringify(readPosition(room))}; pending=${JSON.stringify(outcomePending)}`);
    assert.equal(outcomePending.continuation?.kind, "borrowed_sword_attack");
    assert.equal(outcomePending.actorId, holderId, `${label}: the weapon holder owns the next forced response`);
    if (sourceRole === "Loyalist") {
      assert.equal(outcomePending.continuation.targetId, humanId,
        `${label}: stable mandatory fallback may choose the only legal target even when role policy rejects attacking the Lord`);
    }
    assert.equal(outcomePending.continuation.origin, "borrowed_sword");
    if (seatTwoAlive) {
      assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(seatTwoId)} AND alive=1`)), 1,
        `${label}: seat two remains alive but is outside the holder's canonical Attack range`);
    } else {
      assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(seatTwoId)} AND alive=0`)), 1);
      assert.equal(outcomePending.continuation.targetId, humanId,
        `${label}: the defeated seat is excluded and the canonical handler selects the surviving legal target`);
    }

    const settledSnapshot = replaySnapshot(room);
    const replay = await runtimeControl("replay-captured-ticket", room, { ticket: targetTicket });
    assert.equal(replay.delivered, true);
    assert.equal(replay.acknowledged, true, `${label}: the duplicate queue message is durably acknowledged as stale/covered`);
    assert.equal(replaySnapshot(room), settledSnapshot, `${label}: replay cannot commit the Borrowed Sword choice twice`);
    if (issueRef !== null) {
      const afterReplayDiagnostics = await runtimeControl("read-issue-diagnostics", room);
      assert.ok(afterReplayDiagnostics.records.some((record) => record.ticketRef === issueRef
        && record.generation === targetTicket.generation
        && ["queue_claim_stale", "queue_claim_covered"].includes(record.stage)),
      `${label}: exact-ticket replay is diagnosed as stale/covered`);
    }
    assert.equal(physicalCardCount(room.roomId, holderWeapon.id), 1,
      `${label}: the held Weapon remains in exactly one zone during replay`);

    {
      const holderTicket = await capturedTicket(room, targetTicket.generation, 12_000);
      const holderWork = query(`SELECT decision_id FROM bot_work WHERE room_id=${quote(room.roomId)}
        AND bot_id=${quote(holderId)} AND status='pending' ORDER BY created_at DESC LIMIT 1`);
      assert.ok(holderWork, `${label}: the forced holder response is durable Bot Work`);
      const declined = await runtimeControl("deliver-captured-ticket", room);
      assert.equal(declined.acknowledged, true, `${label}: holder response uses normal Worker/D1/Queue handling`);
      if (holderHasAttack) {
        const responseDeadline = Date.now() + 8_000;
        let humanDeclinedHolderAttack = false;
        while (Date.now() < responseDeadline) {
          const view = await state(room.code, room.token);
          const pending = readPending(room);
          if (pending?.kind === "response" && pending.continuation?.origin === "borrowed_sword"
            && view.data.currentAction?.actorId === humanId) {
            assert.ok(view.data.currentAction.legalActions.includes("decline_response"),
              `${label}: the human gets the canonical response to the holder's real Attack`);
            const response = await requestForViewer("decline_response", room, humanId);
            assert.equal(response.status, 200, `${label}: human declines the holder's Attack through the canonical handler`);
            humanDeclinedHolderAttack = true;
            break;
          }
          if (!pending && readPosition(room).turnSeat === 1) break;
          let ticket;
          try { ticket = await capturedTicket(room, generation, 8_000); }
          catch {
            const runtime = await localRuntimeStatus(room.roomId, room.code);
            assert.fail(`${label}: no forced Attack response or successor Queue ticket; pending=${JSON.stringify(pending)}; `
              + `position=${JSON.stringify(readPosition(room))}; action=${JSON.stringify(view.data.currentAction)}; runtime=${JSON.stringify(runtime.data)}`);
          }
          generation = ticket.generation;
          const delivered = await runtimeControl("deliver-captured-ticket", room);
          assert.equal(delivered.acknowledged, true, `${label}: the real Queue drives the forced holder Attack continuation`);
        }
        assert.equal(humanDeclinedHolderAttack, true,
          `${label}: a holder's real Attack reaches the human and is resolved exactly once`);
      }
      const sourceTurnDeadline = Date.now() + 12_000;
      let sourceTurnResumed = false;
      while (Date.now() < sourceTurnDeadline) {
        const current = readPosition(room);
        if (current.turnSeat === 1 && current.phase === "play" && current.pendingJson === null) {
          sourceTurnResumed = true;
          break;
        }
        const view = await state(room.code, room.token);
        const pending = readPending(room);
        const legalActions = view.data.currentAction?.legalActions ?? [];
        if (view.data.currentAction?.actorId === humanId && pending?.kind === "trigger"
          && legalActions.includes("decline_trigger")) {
          const response = await requestForViewer("decline_trigger", room, humanId);
          assert.equal(response.status, 200, `${label}: optional human trigger declines through its canonical handler`);
          continue;
        }
        if (view.data.currentAction?.actorId === humanId && pending?.kind === "response"
          && pending.continuation?.origin === "borrowed_sword" && legalActions.includes("decline_response")) {
          const response = await requestForViewer("decline_response", room, humanId);
          assert.equal(response.status, 200, `${label}: human declines the forced Attack response canonically`);
          continue;
        }
        let ticket;
        try { ticket = await capturedTicket(room, generation, 8_000); }
        catch {
          const runtime = await localRuntimeStatus(room.roomId, room.code);
          assert.fail(`${label}: source handoff stalled; position=${JSON.stringify(current)}; pending=${JSON.stringify(pending)}; `
            + `action=${JSON.stringify(view.data.currentAction)}; runtime=${JSON.stringify(runtime.data)}`);
        }
        generation = ticket.generation;
        const delivered = await runtimeControl("deliver-captured-ticket", room);
        assert.equal(delivered.acknowledged, true, `${label}: source handoff uses genuine successor Queue Work`);
      }
      assert.equal(sourceTurnResumed, true,
        `${label}: source turn resumes after holder Attack or decline; position=${JSON.stringify(readPosition(room))}`);
      const sourceReceivedWeapon = Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(sourceId)} AND EXISTS (
        SELECT 1 FROM json_each(hand_json) WHERE json_extract(value,'$.id')=${quote(holderWeapon.id)})`));
      const holderRetainedWeapon = Number(query(`SELECT COUNT(*) FROM players WHERE id=${quote(holderId)} AND EXISTS (
        SELECT 1 FROM json_each(equipment_json) WHERE json_extract(value,'$.id')=${quote(holderWeapon.id)})`));
      assert.equal(sourceReceivedWeapon, holderHasAttack ? 0 : 1,
        `${label}: the original Weapon transfers to the source only when the holder declines Attack`);
      assert.equal(holderRetainedWeapon, holderHasAttack ? 1 : 0,
        `${label}: the holder keeps the original Weapon only after playing Attack`);
      assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE decision_id=${quote(holderWork)} AND status='consumed'`)), 1);
      assert.ok(holderTicket.generation > targetTicket.generation);
    }

    for (const physical of [borrowedSword, humanNegation, holderWeapon, holderAttack, seatTwoHorse, humanHorse, sourceHorse, ...safeDraws]) {
      if (physical.id === seatTwoHorse.id && !seatTwoAlive || physical.id === humanHorse.id && !humanHasHorse) continue;
      if (physical.id === holderAttack.id && !holderHasAttack) continue;
      assert.equal(physicalCardCount(room.roomId, physical.id), 1, `${label}: ${physical.id} remains in exactly one physical zone`);
    }
    return { room, generation };
  }

  const living = await runScenario({ label: "living target", seatTwoAlive: true, humanHasHorse: false,
    holderHasAttack: true, sourceRole: "Loyalist", humanRole: "Lord", exerciseDelayedQueueClaim: true });
  const finished = await runScenario({ label: "seat two defeated", seatTwoAlive: false, humanHasHorse: false, holderHasAttack: false,
    sourceRole: "Loyalist", humanRole: "Lord", humanNegationResolution: "expire" });

  async function handoffFromSource({ room, generation }, label, nextSeat) {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const current = seededRoomProgress(room);
      if (current.turnSeat !== 1 && current.phase === "play" && current.pendingKind === null) {
        assert.equal(current.turnSeat, nextSeat, `${label}: the real source turn hands off to the next living seat`);
        return;
      }
      const ticket = await capturedTicket(room, generation, 12_000);
      generation = ticket.generation;
      const delivered = await runtimeControl("deliver-captured-ticket", room);
      assert.equal(delivered.acknowledged, true, `${label}: real successor Work reaches the next turn boundary`);
    }
    assert.fail(`${label}: the source did not hand off its normal turn`);
  }
  await handoffFromSource(living, "D100 living target", 2);
  await handoffFromSource(finished, "D100 no-target fallback", 3);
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
    // Classify a failing substring check without disclosing the matching value or arbitrary keys.
    const classifyPrivacyMatch = (privateValue) => {
      const fields = new Set([
        "generatedAt", "eventTimeUtc", "scriptVersion", "gameRef", "operationRef", "eventKey",
        "revisionRef", "interactionRef", "decisionRef", "ticketRef", "dueAt", "alarmAt", "watchdogAt",
        "issuedAt", "choiceDeadlineAt", "completeAt", "lastPublishAcceptedAt", "lastPossiblePublishAt",
        "finalClaimDeadline", "expectedTimerDueAt", "observedTimerDueAt", "roomCode", "roomId", "token",
        "playerId", "cardId", "hand", "role", "source", "scope", "stage", "effect", "status",
        "canonical", "runtime", "exactActionWork", "roomLease", "capture", "records", "currentState",
      ]);
      const matches = new Map();
      let visited = 0;
      let truncated = false;
      const record = (section, field, type, match) => {
        const key = `${section}/${field}/${type}/${match}`;
        if (matches.has(key)) matches.get(key).count++;
        else if (matches.size < 24) matches.set(key, { section, field, type, match, count: 1 });
        else truncated = true;
      };
      const visit = (value, section, field, depth) => {
        if (++visited > 100_000 || depth > 32) { truncated = true; return; }
        if (Array.isArray(value)) {
          for (const item of value) visit(item, section, field, depth + 1);
        } else if (value && typeof value === "object") {
          for (const [key, item] of Object.entries(value)) {
            const childSection = depth === 0 ? key === "records" ? "records" : key === "currentState" ? "currentState" : "envelope" : section;
            const childField = fields.has(key) ? key : "other_field";
            if (JSON.stringify(key).includes(privateValue)) {
              record(childSection, childField, "key", key === privateValue ? "exact" : "substring");
            }
            visit(item, childSection, childField, depth + 1);
          }
        } else if (JSON.stringify(value).includes(privateValue)) {
          record(section, field, value === null ? "null" : typeof value,
            String(value) === privateValue ? "exact" : "substring");
        }
      };
      if (!privateValue) return { matches: [], truncated: false };
      visit(serverLog, "envelope", "other_field", 0);
      return { matches: [...matches.values()], truncated };
    };
    const privateValues = [
      ["viewer_token", room.token], ["room_code", room.code], ["room_id", roomId],
      ["player_id", humanId], ["player_id", botOneId], ["player_id", botTwoId], ["player_id", sourceId],
      ...safeDraws.map(({ id }) => ["card_id", id]),
    ];
    for (const [kind, privateValue] of privateValues) {
      const present = serializedDiagnostics.includes(privateValue);
      assert.equal(present, false, present
        ? `server diagnostics privacy match ${JSON.stringify({ kind, ...classifyPrivacyMatch(privateValue) })}`
        : "server diagnostics privacy");
    }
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
    if (latest.data.heroComplete && latest.data.status === "playing") break;
    await new Promise((resolve) => setTimeout(resolve, 250));
    latest = await observer(room.code, room.token);
  }
  assert.equal(latest.status, 200, JSON.stringify(latest.data));
  assert.equal(latest.data.selectedHeroCount, 4, "the canonical Worker must select one Hero for each genuine Bot seat");
  assert.equal(latest.data.heroComplete, true, "the non-seated Test Mode controller cannot prevent Hero completion");
  assert.equal(latest.data.status, "playing", "the canonical Worker finishes the initial deal after the fourth genuine Bot Hero choice");
  const selectedHeroes = heroRoster(room.roomId).map((player) => player.hero);
  assert.equal(selectedHeroes.length, 4, "the four genuine Bot seats remain the only selected Heroes");
  assert.ok(selectedHeroes.every(Boolean), "each genuine Bot has one committed Hero");
  assert.equal(new Set(selectedHeroes).size, 4, "concurrent real Bot choices never select a duplicate Hero");
  assert.equal(Number(query(`SELECT turn_epoch FROM rooms WHERE id=${quote(room.roomId)}`)), 1,
    "all-Bot initial dealing enters exactly the first actual turn epoch");
  const dealtCardIds = physicalCardIds(room.roomId);
  assert.equal(dealtCardIds.length, 108, "the all-Bot initial deal conserves the complete physical deck");
  assert.equal(new Set(dealtCardIds).size, 108, "the all-Bot initial deal never duplicates a physical card");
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
    const consumedDeadline = Date.now() + 5_000;
    while (Date.now() < consumedDeadline && consumedBotActions(room) < 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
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
    const terminalResult = result.result.kind === "committed_or_stale" ? result.result.next : result.result;
    assert.deepEqual(terminalResult, { kind: "idle", reason: "terminal" },
      "the resumed execution rereads the closed room and returns terminal idle without a D1 retry");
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
    assert.equal(interrupted.result.kind, "retryable_error", JSON.stringify(interrupted));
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
    assert.equal(oldOwner.result.kind, "committed_or_stale", JSON.stringify(oldOwner.result));
    assert.equal(oldOwner.result.next.kind, "bot", "the pending canonical Work remains a durable successor after the expired takeover lease");
    assert.equal(consumedBotActions(room), 0, "the fenced old owner does not dispatch the canonical action");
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
    assert.equal(oldOwner.result.kind, "committed_or_stale", JSON.stringify(oldOwner.result));
    assert.equal(oldOwner.result.next.kind, "reconcile",
      "the committed final Hero choice leaves one durable reconcile after the old owner loses its lease");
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

test("D99-L01 a Lightning Negation timer supersedes a held Bot Pass and restores the exact play obligation", {
  timeout: 45_000,
}, async () => {
  const sourceLightning = card("Lightning", "d99-l01-seat3-lightning", "♠");
  const humanLightning = card("Lightning", "d99-l01-seat0-lightning", "♠");
  const safeJudgement = { ...card("Attack", "d99-l01-safe-judgement", "♣"), rank: "9" };
  const botDraws = [card("Peach", "d99-l01-bot1-draw-1", "♥"), card("Dodge", "d99-l01-bot1-draw-2", "♠"),
    card("Peach", "d99-l01-bot2-draw-1", "♦"), card("Dodge", "d99-l01-bot2-draw-2", "♣")];
  const sourceDraws = [card("Peach", "d99-l01-source-draw-1", "♥"), card("Dodge", "d99-l01-source-draw-2", "♦")];
  const deck = [...botDraws, safeJudgement, ...sourceDraws,
    ...Array.from({ length: 8 }, (_, index) => card(index % 2 ? "Peach" : "Dodge", `d99-l01-spare-${index}`))];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Guo Jia", role: "Rebel", hero: "guo-jia", hand: [], judgement: [humanLightning] },
      { name: "Bot Lu Xun", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Bot Cao Cao", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Bot Gongsun Zan", role: "Renegade", hero: "gongsun-zan", hand: [], judgement: [sourceLightning] },
    ],
    turnSeat: 0,
    phase: "play",
    deck,
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, , , sourceId] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);
  const allPhysicalCards = physicalCardIds(room.roomId);
  assert.equal(allPhysicalCards.length, new Set(allPhysicalCards).size, "the deterministic mixed fixture starts with unique physical cards");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1 AND seat BETWEEN 0 AND 3`)), 4);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='human' AND is_test_player=0 AND seat=0`)), 1);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)}
    AND controller_type='bot' AND is_test_player=0 AND seat BETWEEN 1 AND 3`)), 3);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the real mixed game is seeded before any Bot scheduler work exists");

  const canonical = () => JSON.parse(query(`SELECT json_object('status',r.status,'phase',r.phase,'turnSeat',r.turn_seat,
    'turnEpoch',r.turn_epoch,'pending',r.pending_json,'deck',r.deck_json,'discard',r.discard_json,'log',r.log_json,
    'sourceHand',source.hand_json,'sourceJudgement',source.judgement_json,'seat0Judgement',human.judgement_json,
    'seat1Judgement',seat1.judgement_json)
    FROM rooms r JOIN players source ON source.room_id=r.id AND source.seat=3
    JOIN players human ON human.room_id=r.id AND human.seat=0
    JOIN players seat1 ON seat1.room_id=r.id AND seat1.seat=1 WHERE r.id=${quote(room.roomId)}`));
  await runtimeControl("pause-before-complete", room, {
    expectedResultKind: "committed_or_stale", expectedAction: "negation_pass",
  });
  const endTurn = await requestForViewer("end_turn", room, humanId);
  assert.equal(endTurn.status, 200, JSON.stringify(endTurn.data));

  const windowDeadline = Date.now() + 25_000;
  let current = null;
  while (Date.now() < windowDeadline) {
    current = canonical();
    const pending = current.pending ? JSON.parse(current.pending) : null;
    if (current.phase === "response" && pending?.kind === "negation_window"
      && pending.continuation?.effect?.kind === "judgement"
      && pending.continuation.effect.cardId === sourceLightning.id) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  current = canonical();
  const opened = current.pending ? JSON.parse(current.pending) : null;
  assert.equal(opened?.kind, "negation_window", `the genuine Bot draw enters Lightning Negation: ${JSON.stringify(opened)}`);
  assert.equal(opened.continuation.effect.cardId, sourceLightning.id);
  assert.equal(opened.startSeat, 3);

  const pauseDeadline = Date.now() + 8_000;
  let paused = null;
  while (Date.now() < pauseDeadline) {
    const status = await runtimeControl("completion-pause-status", room);
    if (status.entered) { paused = status.summary; break; }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(paused, `the actual Queue Bot Pass pauses after its canonical commit and consumed Work: ${JSON.stringify({
    room: canonical(), runtime: (await localRuntimeStatus(room.roomId, room.code)).data,
    works: query(`SELECT json_group_array(json_object('seat',players.seat,'decision',decision_id,'revision',action_revision,'status',status))
      FROM bot_work JOIN players ON players.id=bot_work.bot_id WHERE bot_work.room_id=${quote(room.roomId)}`),
    submissions: query(`SELECT json_group_array(json_object('seat',players.seat,'choice',submission_json))
      FROM negation_window_submissions JOIN players ON players.id=negation_window_submissions.player_id
      WHERE negation_window_submissions.room_id=${quote(room.roomId)} AND window_id=${quote(opened.windowId)}`),
  })}`);
  assert.equal(paused.resultKind, "committed_or_stale");
  assert.equal(paused.successorObservationPresent, true, JSON.stringify(paused));
  assert.ok(["bot", "human", "timer"].includes(paused.nextKind), JSON.stringify(paused));
  assert.ok(paused.successorFence && Number.isSafeInteger(paused.successorFence.mutationVersion)
    && Number.isSafeInteger(paused.successorFence.generation), JSON.stringify(paused));
  const oldWork = JSON.parse(query(`SELECT json_object('decisionId',decision_id,'status',status,'seat',players.seat,
    'actorId',bot_id,'revision',action_revision) FROM bot_work JOIN players ON players.id=bot_work.bot_id
    WHERE bot_work.room_id=${quote(room.roomId)} AND decision_id=${quote(paused.completedDecisionId)}`));
  assert.equal(oldWork.status, "consumed");
  assert.equal(oldWork.seat, 3, "the held old proposal belongs to Gongsun Zan's real Negation Pass");
  assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
    AND window_id=${quote(opened.windowId)} AND player_id=${quote(sourceId)}
    AND json_extract(submission_json,'$.kind')='pass'`)), 1, "the Bot's actual canonical action is Pass");

  const humanView = await state(room.code, room.token);
  assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
  assert.ok(humanView.data.currentAction?.legalActions?.includes("decline_response"),
    "the authenticated human receives the canonical Lightning Negation Pass");
  assert.equal(humanView.data.currentAction.negationWindowId, opened.windowId);
  const privateProjection = JSON.stringify(humanView.data);
  for (const privateCard of [...botDraws, ...sourceDraws]) {
    assert.equal(privateProjection.includes(privateCard.id), false, "the human projection does not expose private Bot draw identities");
  }
  const humanPass = await request("decline_response", { code: room.code, token: room.token, windowId: opened.windowId });
  assert.equal(humanPass.status, 200, JSON.stringify(humanPass.data));
  assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
    AND window_id=${quote(opened.windowId)} AND player_id=${quote(humanId)}
    AND json_extract(submission_json,'$.kind')='pass'`)), 1, "the authenticated human Pass is recorded once");
  assert.equal(JSON.parse(canonical().pending).kind, "negation_window",
    "unsubmitted genuine Bot seats keep the shared Negation window open past the human Pass");

  current = canonical();
  const oldWindow = JSON.parse(current.pending);
  assert.equal(oldWindow.windowId, opened.windowId);
  const timerWait = Math.max(0, Number(oldWindow.deadline) - Date.now() + 10);
  if (timerWait) await new Promise((resolve) => setTimeout(resolve, timerWait));
  const timerSettledAt = Date.now();
  const timerResult = await request("advance_timers", room);
  assert.equal(timerResult.status, 200, JSON.stringify(timerResult.data));

  // From this point onward only SQLite/DO read-only test observations are
  // used until the held completion is released; no public client poll wakes the game.
  current = canonical();
  assert.equal(current.phase, "play", JSON.stringify({ phase: current.phase, pending: current.pending }));
  assert.equal(current.turnSeat, 3);
  assert.equal(current.pending, null);
  assert.deepEqual(JSON.parse(current.sourceJudgement), []);
  assert.deepEqual(JSON.parse(current.seat0Judgement), [humanLightning]);
  assert.deepEqual(JSON.parse(current.seat1Judgement), [sourceLightning],
    "the harmless Lightning miss transfers exactly once to the next eligible Judgement Zone");
  assert.equal(JSON.parse(current.sourceHand).length, 2, "the Bot receives exactly its two ordinary draw cards");
  for (const draw of sourceDraws) assert.equal(JSON.parse(current.sourceHand).filter(({ id }) => id === draw.id).length, 1);
  const timelineRecords = JSON.parse(current.log).flatMap((entry) => {
    try {
      if (entry.startsWith("@event:")) return [JSON.parse(entry.slice(7))];
      if (entry.startsWith("@card:")) return [JSON.parse(entry.slice(6))];
      if (entry.startsWith("@history:")) return [JSON.parse(entry.slice(9))];
    } catch { /* Invalid legacy history rows are ignored by the game timeline too. */ }
    return [];
  });
  assert.equal(timelineRecords.filter((entry) => entry.card?.id === safeJudgement.id && entry.action === "reveal").length, 1,
    "the fixed harmless judgement card is revealed exactly once");
  assert.equal(timelineRecords.filter((entry) => entry.publicZoneTransition?.physicalCardId === sourceLightning.id
    && entry.publicZoneTransition.to?.zone === "JUDGEMENT" && entry.publicZoneTransition.to?.ownerId === fixture.fixture.players[1].id).length, 1,
  "the original Lightning has one proven transfer to the next eligible seat");
  assert.equal(physicalCardCount(room.roomId, sourceLightning.id), 1);
  assert.equal(physicalCardCount(room.roomId, humanLightning.id), 1);
  const timerRuntime = await localRuntimeStatus(room.roomId, room.code);
  assert.equal(timerRuntime.status, 200);
  assert.ok(timerRuntime.data.mutationVersion > paused.successorFence.mutationVersion,
    "authenticated Lightning settlement finishes a durable mutation after the old proposal snapshot");
  assert.equal(timerRuntime.data.mutationIntentCount, 0, "the timer intent is completed before the old /complete resumes");

  await runtimeControl("resume-before-complete", room);
  const freshRuntimeDeadline = Date.now() + 8_000;
  let freshRuntime = null;
  while (Date.now() < freshRuntimeDeadline) {
    freshRuntime = await localRuntimeStatus(room.roomId, room.code);
    if (freshRuntime.data.generation > paused.successorFence.generation
      && ["scheduled", "issued", "running", "idle"].includes(freshRuntime.data.state)) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(freshRuntime.data.generation > paused.successorFence.generation, JSON.stringify(freshRuntime.data));
  assert.notEqual(freshRuntime.data.state, "failed", "the old Bot Pass successor is reconciled, not rejected as invalid_completion");
  assert.equal(freshRuntime.data.lastError, null);

  const nextWorkDeadline = Date.now() + 12_000;
  let freshWork = null;
  while (Date.now() < nextWorkDeadline) {
    const row = query(`SELECT json_object('decisionId',decision_id,'revision',action_revision,'status',status,
        'seat',players.seat,'createdAt',created_at) FROM bot_work JOIN players ON players.id=bot_work.bot_id
      WHERE bot_work.room_id=${quote(room.roomId)} AND bot_work.bot_id=${quote(sourceId)} AND created_at >= ${timerSettledAt}
      ORDER BY created_at ASC LIMIT 1`);
    freshWork = row ? JSON.parse(row) : null;
    if (freshWork?.status === "consumed") break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(freshWork, `the normal DO Alarm -> Queue path creates exact post-Lightning Bot Work: ${JSON.stringify(freshWork)}`);
  assert.equal(freshWork.seat, 3);
  assert.notEqual(freshWork.revision, oldWork.revision);
  assert.equal(freshWork.status, "consumed", JSON.stringify(freshWork));
  const humanHandoff = await waitForSeededRoom(room,
    (value) => value.status === "playing" && value.turnSeat === 0 && value.phase.startsWith("draw") && value.pendingKind === null,
    "the Bot legally finishes its turn and hands play back to the human", 18_000);
  assert.equal(humanHandoff.turnSeat, 0);
  assert.equal(humanHandoff.pendingKind, null);
  assert.deepEqual(physicalCardIds(room.roomId), allPhysicalCards, "all seeded physical cards remain conserved exactly once");
  assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(oldWork.decisionId)}`),
    "consumed", "the committed Negation Pass is immutable and never replayed");

  const diagnostics = await request("download_server_diagnostics", room);
  assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
  const supersession = diagnostics.data.records.find((record) => record.event === "bot_progress_lifecycle"
    && record.completionDisposition === "superseded" && record.completionReason === "version_advanced"
    && record.snapshotMutationVersion === paused.successorFence.mutationVersion
    && record.expectedNextKind === paused.nextKind);
  assert.ok(supersession, `the durable DO trace records the old proposal and actual reconciliation: ${JSON.stringify(diagnostics.data.records)}`);
  assert.equal(supersession.completionMutationVersion, timerRuntime.data.mutationVersion,
    "the durable completion diagnostic reflects the timer mutation that won before /complete entry");
  const serializedDiagnostics = JSON.stringify(diagnostics.data);
  for (const privateValue of [room.token, room.code, room.roomId, humanId, sourceId,
    ...botDraws.map(({ id }) => id), ...sourceDraws.map(({ id }) => id), safeJudgement.id]) {
    assert.equal(serializedDiagnostics.includes(privateValue), false, `server diagnostics exclude private/identifying value ${privateValue}`);
  }
});

test("D101-A retires an obsolete Bot Work before accepting a human post-Judgment wait", { timeout: 35_000 }, async () => {
  await runtimeControl("pause-queue");
  const lightning = card("Lightning", "d101-a-human-lightning", "♠");
  const revealed = { ...card("Dodge", "d101-a-lightning-judgement", "♦"), rank: "8" };
  try {
    const { room, humanId } = await createMixedTurnBoundaryRoom("D101-A stale work before human wait", {
      turnSeat: 1,
      players: [
        { name: "Human Guo Jia", role: "Rebel", hero: "guo-jia", hand: [], judgement: [lightning] },
        { name: "Bot Cao Cao", role: "Lord", hero: "cao-cao", hand: [] },
        { name: "Defeated Loyalist", role: "Loyalist", hero: "xu-chu", hp: 0, maxHp: 4, alive: false },
        { name: "Defeated Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false },
      ],
      deck: [revealed, card("Peach", "d101-a-human-draw-a", "♥"), card("Dodge", "d101-a-human-draw-b", "♣"),
        ...Array.from({ length: 8 }, (_, index) => card(index % 2 ? "Peach" : "Dodge", `d101-a-spare-${index}`))],
    });
    assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)} AND alive=1`)), 2);

    await wakeMixedRuntime(room);
    const firstTicket = await capturedTicket(room);
    const interrupted = await runtimeControl("run-ticket", room, { ticket: firstTicket, expireWorkLeaseAfterCanonicalCommit: true });
    assert.equal(interrupted.claim.disposition, "granted");
    assert.equal(interrupted.result.kind, "deferred", JSON.stringify(interrupted));
    const orphan = JSON.parse(query(`SELECT json_object('decisionId',w.decision_id,'botId',w.bot_id,
      'revision',w.action_revision,'status',w.status,'attempts',w.attempts,'seat',p.seat,'leaseUntil',w.lease_until)
      FROM bot_work w JOIN players p ON p.id=w.bot_id WHERE w.room_id=${quote(room.roomId)} ORDER BY w.created_at LIMIT 1`));
    assert.deepEqual({ status: orphan.status, attempts: orphan.attempts, seat: orphan.seat },
      { status: "claimed", attempts: 1, seat: 1 }, "the real Queue driver claimed the exact Work before its canonical action");
    assert.ok(orphan.leaseUntil <= Date.now(), "the deterministic fault expires the post-commit Work lease");

    const afterBotTurn = await state(room.code, room.token);
    assert.equal(afterBotTurn.status, 200, JSON.stringify(afterBotTurn.data));
    assert.equal(afterBotTurn.data.turnSeat, 0, JSON.stringify({
      phase: afterBotTurn.data.phase, turnSeat: afterBotTurn.data.turnSeat,
      action: afterBotTurn.data.currentAction, runtime: (await localRuntimeStatus(room.roomId, room.code)).data,
    }));
    assert.match(afterBotTurn.data.phase, /^draw/);
    const humanDraw = await request("draw", { code: room.code, token: room.token });
    assert.equal(humanDraw.status, 200, JSON.stringify(humanDraw.data));
    const negation = await state(room.code, room.token);
    assert.equal(negation.data.currentAction?.kind, "response", JSON.stringify(negation.data.currentAction));
    assert.equal(typeof negation.data.currentAction?.negationWindowId, "string");
    await advanceNegationWindow(room.code, room.token, negation.data.currentAction.negationWindowId);
    const humanView = await state(room.code, room.token);
    assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
    assert.equal(humanView.data.currentAction?.kind, "trigger", JSON.stringify(humanView.data.currentAction));
    assert.equal(humanView.data.currentAction?.triggerEvent, "judgement_effective");
    assert.equal(humanView.data.currentAction?.actorId, humanId);

    const latestTicket = await capturedTicket(room, firstTicket.generation);
    const foreignRoomLeaseUntil = Date.now() + 750;
    sql(`UPDATE bot_room_scheduler SET lease_token='fixture-active-other-owner', lease_until=${foreignRoomLeaseUntil},
      updated_at=${Date.now()} WHERE room_id=${quote(room.roomId)}`);
    const roomLeaseDeferral = await runtimeControl("run-ticket", room, { ticket: latestTicket });
    assert.equal(roomLeaseDeferral.claim.disposition, "granted");
    assert.equal(roomLeaseDeferral.result.kind, "deferred", JSON.stringify(roomLeaseDeferral.result));
    assert.equal(roomLeaseDeferral.result.reason, "room_lease", JSON.stringify(roomLeaseDeferral.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "claimed",
      "a valid lease held by another room worker leaves the exact Work row untouched");

    sql(`UPDATE bot_room_scheduler SET lease_until=${Date.now() - 1}, updated_at=${Date.now()}
      WHERE room_id=${quote(room.roomId)} AND lease_token='fixture-active-other-owner' AND lease_until=${foreignRoomLeaseUntil}`);
    await wakeMixedRuntime(room);
    const workLeaseTicket = await capturedTicket(room, latestTicket.generation);
    const activeLeaseUntil = Date.now() + 750;
    sql(`UPDATE bot_work SET lease_until=${activeLeaseUntil}, updated_at=${Date.now()}
      WHERE decision_id=${quote(orphan.decisionId)} AND room_id=${quote(room.roomId)} AND status='claimed'
        AND lease_until<=${Date.now()}`);
    assert.equal(Number(query(`SELECT lease_until>${Date.now()} FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`)), 1,
      "the control fixture makes the exact abandoned claim live without changing its canonical game action");
    const activeClaim = await runtimeControl("run-ticket", room, { ticket: workLeaseTicket });
    assert.equal(activeClaim.claim.disposition, "granted");
    assert.equal(activeClaim.result.kind, "deferred", JSON.stringify(activeClaim.result));
    assert.equal(activeClaim.result.reason, "work_lease", JSON.stringify(activeClaim.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "claimed",
      "a stale-work sweep must not rewrite a still-live claim");

    sql(`UPDATE bot_work SET lease_until=NULL, updated_at=${Date.now()}
      WHERE decision_id=${quote(orphan.decisionId)} AND room_id=${quote(room.roomId)} AND status='claimed'
        AND lease_until=${activeLeaseUntil}`);
    const nullLeaseTicket = await capturedTicket(room, workLeaseTicket.generation);
    const nullLease = await runtimeControl("run-ticket", room, { ticket: nullLeaseTicket });
    assert.equal(nullLease.result.kind, "deferred", JSON.stringify(nullLease.result));
    assert.equal(nullLease.result.reason, "work_lease", JSON.stringify(nullLease.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "claimed",
      "a NULL lease is unknown ownership and is preserved rather than assumed expired");

    sql(`UPDATE bot_work SET lease_until=${Date.now() - 1}, updated_at=${Date.now()}
      WHERE decision_id=${quote(orphan.decisionId)} AND room_id=${quote(room.roomId)} AND status='claimed'
        AND lease_until IS NULL`);
    await wakeMixedRuntime(room);
    const expiredClaimTicket = await capturedTicket(room, nullLeaseTicket.generation);
    const leaseRace = await runtimeControl("run-ticket", room,
      { ticket: expiredClaimTicket, changeLeaseDuringTransitionCleanup: true });
    assert.equal(leaseRace.result.kind, "deferred", JSON.stringify(leaseRace.result));
    assert.equal(leaseRace.result.reason, "room_lease", JSON.stringify(leaseRace.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "claimed",
      "a room-lease change during cleanup prevents the stale Work CAS");
    sql(`UPDATE bot_room_scheduler SET lease_until=${Date.now() - 1}, updated_at=${Date.now()}
      WHERE room_id=${quote(room.roomId)} AND lease_token='fixture-late-room-owner'`);
    await wakeMixedRuntime(room);
    const dependencyTicket = await capturedTicket(room, expiredClaimTicket.generation);
    const playerDependencyRace = await runtimeControl("run-ticket", room,
      { ticket: dependencyTicket, makeBotEligibleDuringTransitionCleanup: true });
    assert.equal(playerDependencyRace.result.kind, "committed_or_stale", JSON.stringify(playerDependencyRace.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "claimed",
      "a changed Player controller with unchanged Room stamp cannot stale-delete the old candidate");
    const newHumanBotWork = JSON.parse(query(`SELECT json_object('decisionId',decision_id,'status',status,'revision',action_revision)
      FROM bot_work WHERE room_id=${quote(room.roomId)} AND bot_id=${quote(humanId)} AND status='pending'
      ORDER BY created_at DESC LIMIT 1`));
    assert.equal(newHumanBotWork.status, "pending", "the newly eligible current Bot Work survives same-stamp Player change");
    assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(humanId)}`), "bot");
    sql(`UPDATE players SET controller_type='human' WHERE room_id=${quote(room.roomId)} AND id=${quote(humanId)}
      AND controller_type='bot'`);
    sql(`DELETE FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(newHumanBotWork.decisionId)} AND status='pending'`);
    const finalWake = await wakeMixedRuntime(room);
    let finalTicket;
    try {
      finalTicket = await capturedTicket(room, dependencyTicket.generation);
    } catch (error) {
      if (error?.code !== "ERR_ASSERTION") throw new Error("D101-A final ticket capture request failed");
      const oneOf = (value, allowed) => allowed.includes(value) ? value : "other";
      const integer = (value) => Number.isSafeInteger(value) ? value : null;
      const flag = (value) => typeof value === "boolean" ? value : null;
      const states = ["idle", "scheduled", "issued", "running", "retry_scheduled", "failed"];
      const stages = ["prepare", "claim", "reconcile", "dispatch", "canonical_commit", "alarm_set", "queue_send", "queue_claim", "complete", "d1_read"];
      const codes = ["mutation_prepare_failed", "mutation_expired", "room_missing", "room_identity_mismatch", "d1_unavailable",
        "work_missing", "same_key_still_eligible", "dispatch_failed", "canonical_rejected", "queue_send_failed",
        "transport_exhausted", "claim_timeout", "lease_fence_rejected", "invalid_completion", "unknown_resolving_checkpoint",
        "unowned_active_state", "canonical_checkpoint_no_progress", "canonical_timer_no_progress", "successor_reconcile_exhausted"];
      const times = (value) => value === null ? "none" : Number.isSafeInteger(value)
        ? value <= Date.now() ? "due" : "future" : "unavailable";
      const diagnostic = {
        dependency: {
          claim: oneOf(playerDependencyRace.claim?.disposition, ["granted", "deferred", "stale", "covered", "retry"]),
          result: oneOf(playerDependencyRace.result?.kind, ["committed_or_stale", "deferred", "retryable_error", "idle", "failed"]),
          next: oneOf(playerDependencyRace.result?.next?.kind, ["bot", "timer", "reconcile", "idle"]),
          reason: oneOf(playerDependencyRace.result?.reason, ["early", "hold", "room_lease", "work_lease", "active_intent", "human", "terminal", "missing"]),
          stage: oneOf(playerDependencyRace.result?.stage, stages), code: oneOf(playerDependencyRace.result?.code, codes),
          completion: oneOf(playerDependencyRace.completion?.status, states),
          disposition: oneOf(playerDependencyRace.completion?.completionDisposition, ["applied", "reconciled", "rejected", "stale", "duplicate"]),
          completionDurable: flag(playerDependencyRace.completion?.durable),
        },
        wake: { durable: flag(finalWake.durable), state: oneOf(finalWake.state, states), generation: integer(finalWake.generation) },
        previousGeneration: integer(dependencyTicket.generation),
      };
      // These reads are diagnostic only and occur after the original capture deadline.
      try {
        const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "captured-ticket", roomId: room.roomId, roomCode: room.code }),
          signal: AbortSignal.timeout(2_000),
        });
        const ticket = response.ok ? (await response.json()).ticket : null;
        diagnostic.capture = { available: Boolean(ticket), generation: integer(ticket?.generation) };
      } catch { diagnostic.capture = "unavailable"; }
      try {
        const params = new URLSearchParams({ roomId: room.roomId, roomCode: room.code });
        const response = await fetch(`${baseUrl}/__test/bot-runtime-status?${params}`, { signal: AbortSignal.timeout(2_000) });
        const status = response.ok ? await response.json() : null;
        diagnostic.runtime = status ? {
          state: oneOf(status.state, states), generation: integer(status.generation), durable: flag(status.durable),
          due: times(status.dueAt), watchdog: times(status.watchdogAt), attempt: integer(status.attempt),
          transportAttempts: integer(status.transportAttempts), mutationIntentCount: integer(status.mutationIntentCount),
          errorStage: status.lastError ? oneOf(status.lastError.stage, stages) : "none",
          errorCode: status.lastError ? oneOf(status.lastError.code, codes) : "none",
        } : "unavailable";
      } catch { diagnostic.runtime = "unavailable"; }
      try {
        const work = JSON.parse(query(`SELECT json_object('status',status,'leaseUntil',lease_until,
          'attempts',attempts) FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(orphan.decisionId)}`));
        const counts = JSON.parse(query(`SELECT json_object('pending',COUNT(CASE WHEN status='pending' THEN 1 END),
          'claimed',COUNT(CASE WHEN status='claimed' THEN 1 END)) FROM bot_work WHERE room_id=${quote(room.roomId)}`));
        diagnostic.work = { status: oneOf(work.status, ["pending", "claimed", "consumed", "waiting_for_human", "unsupported", "stale", "failed"]),
          leasePresent: work.leaseUntil !== null, leaseTime: times(work.leaseUntil), attempts: integer(work.attempts),
          pending: integer(counts.pending), claimed: integer(counts.claimed) };
      } catch { diagnostic.work = "unavailable"; }
      assert.fail(`Local Queue did not capture a ticket within 2000ms after the dependency race: ${JSON.stringify(diagnostic)}`);
    }
    const reconciled = await runtimeControl("run-ticket", room, { ticket: finalTicket });
    assert.equal(reconciled.claim.disposition, "granted");
    assert.equal(reconciled.result.kind, "idle", JSON.stringify(reconciled.result));
    assert.equal(reconciled.result.reason, "human");
    assert.equal(reconciled.completion.status, "idle", JSON.stringify(reconciled));
    assert.equal(query(`SELECT status FROM bot_work WHERE decision_id=${quote(orphan.decisionId)}`), "stale");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`)), 0);
    const runtime = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(runtime.data.state, "idle", JSON.stringify(runtime.data));
    const lifecycle = await runtimeControl("lifecycle-status", room);
    assert.equal(lifecycle.alarmAt, null, "a genuine human trigger wait does not retain an unnecessary Bot alarm");
    const stillHuman = await state(room.code, room.token);
    assert.equal(stillHuman.data.currentAction?.triggerEvent, "judgement_effective",
      "Bot reconciliation leaves the canonical human trigger untouched");
    const diagnostics = await request("download_server_diagnostics", room);
    assert.equal(diagnostics.status, 200, JSON.stringify(diagnostics.data));
    const reconciledWork = diagnostics.data.records.find((record) => record.stage === "transition_work_reconciled"
      && record.transitionWorkReason === "stale_work_retired");
    assert.ok(reconciledWork, JSON.stringify(diagnostics.data.records));
    assert.equal(reconciledWork.transitionClaimedCount, 1);
    assert.equal(reconciledWork.transitionExpiredClaimedCount, 1);
    assert.equal(reconciledWork.transitionRetiredCount, 1);
    const deferralReasons = diagnostics.data.records.filter((record) => record.stage === "transition_work_reconciled"
      && record.result === "deferred").map((record) => record.transitionWorkReason);
    assert.ok(deferralReasons.includes("room_lease_active"), JSON.stringify(diagnostics.data.records));
    assert.ok(deferralReasons.includes("work_lease_active"), JSON.stringify(diagnostics.data.records));
    assert.equal(diagnostics.data.records.some((record) => record.completionReason === "idle_conflict"), false,
      "corrected reconciliation avoids spending the bounded idle-conflict recheck budget");
    assert.notEqual(runtime.data.state, "failed", JSON.stringify(runtime.data));
  } finally {
    await runtimeControl("resume-queue");
  }
});

test("D101-B a genuine mixed-game Bot obtains Guo Jia's effective Judgment and resumes once", { timeout: 35_000 }, async () => {
  const lightning = card("Lightning", "d101-b-bot-lightning", "♠");
  const finalJudgement = { ...card("Dodge", "d101-b-bot-final-judgement", "♦"), rank: "8" };
  const drawCards = [card("Dodge", "d101-b-bot-draw-a", "♣"), card("Peach", "d101-b-bot-draw-b", "♥")];
  const fixture = await seedPlayingGame({
    players: [
      { name: "Bot Guo Jia", role: "Rebel", hero: "guo-jia", hand: [], judgement: [lightning] },
      { name: "Human Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Bot Loyalist", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Bot Renegade", role: "Renegade", hero: "gongsun-zan", hand: [] },
    ],
    turnSeat: 0,
    phase: "draw",
    deck: [finalJudgement, ...drawCards, ...Array.from({ length: 8 }, (_, index) => card(index % 2 ? "Dodge" : "Peach", `d101-b-bot-spare-${index}`))],
  });
  const [botId, humanId] = fixture.fixture.players.map(({ id }) => id);
  const room = { code: fixture.code, token: fixture.members[1].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat IN (0,2,3)`);
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)
    } AND controller_type='human' AND is_test_player=0`)), 1,
  "the fixture has one authenticated human and three genuine Normal Mode Bot seats");
  assert.equal(Number(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(room.roomId)
    } AND controller_type='bot' AND is_test_player=0`)), 3);
  assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}`)), 0,
    "the deterministic game state is complete before Worker scheduling starts");
  const cardIdsBefore = physicalCardIds(room.roomId);
  assert.equal(cardIdsBefore.length, new Set(cardIdsBefore).size);

  await wakeMixedRuntime(room);
  const windowDeadline = Date.now() + 8_000;
  let judgementWindow = null;
  while (Date.now() < windowDeadline) {
    const pendingJson = query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`);
    const pending = pendingJson ? JSON.parse(pendingJson) : null;
    if (pending?.kind === "negation_window" && pending.continuation?.effect?.kind === "judgement"
      && pending.continuation.effect.cardId === lightning.id) {
      judgementWindow = pending;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.ok(judgementWindow, "the real Bot turn opens the canonical Lightning Negation window");
  const humanWindow = await state(room.code, room.token);
  assert.equal(humanWindow.status, 200, JSON.stringify(humanWindow.data));
  assert.equal(humanWindow.data.currentAction?.negationWindowId, judgementWindow.windowId);
  assert.ok(humanWindow.data.currentAction?.legalActions?.includes("decline_response"),
    "the human resolves the ordinary legal Negation Pass before Bot judgement continues");
  const humanPass = await requestForViewer("decline_response", room, humanId);
  assert.equal(humanPass.status, 200, JSON.stringify(humanPass.data));

  const settledDeadline = Date.now() + 22_000;
  let completed = null;
  while (Date.now() < settledDeadline) {
    completed = JSON.parse(query(`SELECT json_object('status',r.status,'phase',r.phase,'turnSeat',r.turn_seat,
      'pending',r.pending_json,'botHand',bot.hand_json,'humanJudgement',human.judgement_json,
      'discard',r.discard_json,'log',r.log_json)
      FROM rooms r JOIN players bot ON bot.room_id=r.id AND bot.id=${quote(botId)}
      JOIN players human ON human.room_id=r.id AND human.id=${quote(humanId)} WHERE r.id=${quote(room.roomId)}`));
    const currentPending = completed.pending ? JSON.parse(completed.pending) : null;
    if (completed.status === "playing" && completed.turnSeat === 1 && completed.phase.startsWith("draw")
      && currentPending === null) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(completed && completed.status === "playing" && completed.turnSeat === 1
    && completed.phase.startsWith("draw") && completed.pending === null,
  `the genuine Bot finishes only its turn and hands control to the human: ${JSON.stringify(completed)}`);
  const botHand = JSON.parse(completed.botHand);
  assert.equal(botHand.filter(({ id }) => id === finalJudgement.id).length, 1,
    "the canonical Bot trigger obtains the effective physical Judgment card once");
  for (const draw of drawCards) assert.equal(botHand.filter(({ id }) => id === draw.id).length, 1,
    "the resumed Lightning miss performs the normal two-card draw once");
  const humanJudgement = JSON.parse(completed.humanJudgement);
  assert.equal(humanJudgement.filter(({ id }) => id === lightning.id).length, 1,
    "the missed Lightning transfers to the next eligible Judgement Zone once");
  assert.equal(physicalCardCount(room.roomId, finalJudgement.id), 1);
  assert.equal(physicalCardCount(room.roomId, lightning.id), 1);
  assert.deepEqual(physicalCardIds(room.roomId), cardIdsBefore,
    "the Bot checkpoint and resumed effect preserve the complete physical-card set");
  assert.ok(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)}
    AND bot_id=${quote(botId)} AND status='consumed'`)) >= 2,
  "the real Queue runtime consumed Bot decisions for the canonical turn and trigger");

  const timelineRecords = JSON.parse(completed.log).flatMap((entry) => {
    try {
      if (entry.startsWith("@event:")) return [JSON.parse(entry.slice(7))];
      if (entry.startsWith("@card:")) return [JSON.parse(entry.slice(6))];
      if (entry.startsWith("@history:")) return [JSON.parse(entry.slice(9))];
    } catch { /* Malformed legacy events are ignored by the game timeline. */ }
    return [];
  });
  assert.equal(timelineRecords.filter((entry) => entry.privateHandTransfer?.cardId === finalJudgement.id).length, 1,
    "the private hand arrival is committed once alongside the Bot's obtain choice");
  const humanView = await state(room.code, room.token);
  assert.equal(humanView.status, 200, JSON.stringify(humanView.data));
  assert.equal(humanView.data.currentAction?.actorId, humanId,
    "the public game view identifies the human's next legal turn owner");
  assert.equal(humanView.data.myHand.some(({ id }) => finalJudgement.id === id
    || drawCards.some((draw) => draw.id === id)), false,
  "the Bot's private Judgment gain and ordinary draw are not exposed in the human hand");
  assert.equal(humanView.data.timeline.some((event) => event.privateHandTransfer), false,
    "the human projection omits the Bot's private hand-arrival receipt");
});

test("D101-A preserves current Bot Work when a Negation submission changes under the same Room stamp", { timeout: 35_000 }, async () => {
  await pauseQueue();
  const steal = card("Steal", "d101-a-submission-race-steal");
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Rebel", role: "Rebel", hero: "guo-jia", hand: [steal] },
      { name: "Bot Lord", role: "Lord", hero: "cao-cao", hand: [card("Negation", "d101-a-submission-negation-1")] },
      { name: "Bot Renegade", role: "Renegade", hero: "lu-xun", hand: [card("Negation", "d101-a-submission-negation-2", "♦")] },
      { name: "Bot Loyalist", role: "Loyalist", hero: "xu-chu", hand: [card("Negation", "d101-a-submission-negation-3", "♣")] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [card("Peach", "d101-a-submission-deck-1", "♥"), card("Dodge", "d101-a-submission-deck-2", "♣")],
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  const [humanId, ...botIds] = fixture.fixture.players.map(({ id }) => id);
  sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
    WHERE room_id=${quote(room.roomId)} AND seat BETWEEN 1 AND 3`);

  const opened = await request("play_card", { code: room.code, token: room.token, cardId: steal.id, targetId: botIds[0] });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const pending = JSON.parse(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`));
  assert.equal(pending.kind, "negation_window", JSON.stringify(pending));
  assert.equal(pending.continuation?.effect?.kind, "steal");
  assert.equal(pending.continuation?.sourceId, humanId);
  assert.ok(pending.seatOrderPlayerIds.includes(humanId));
  const ticket = await capturedTicket(room);

  const botResponders = pending.seatOrderPlayerIds.filter((playerId) => botIds.includes(playerId));
  assert.equal(botResponders.length, 3, JSON.stringify(pending.seatOrderPlayerIds));
  const passCreatedAt = Date.now();
  for (const playerId of botResponders) {
    sql(`INSERT OR IGNORE INTO negation_window_submissions (room_id,window_id,player_id,submission_json,created_at)
      VALUES (${quote(room.roomId)},${quote(pending.windowId)},${quote(playerId)},'{"kind":"pass"}',${passCreatedAt})`);
  }
  const humanWait = await state(room.code, room.token);
  assert.equal(humanWait.status, 200, JSON.stringify(humanWait.data));
  assert.equal(humanWait.data.currentAction?.kind, "response", JSON.stringify(humanWait.data.currentAction));
  const humanSnapshot = await runtimeControl("read-transition-snapshot", room);
  assert.deepEqual(humanSnapshot.eligibleBotIds, []);
  assert.equal(humanSnapshot.responseWindowOpen, true);
  assert.ok(["human_action", "timer"].includes(humanSnapshot.obligationKind), JSON.stringify(humanSnapshot));

  const workOwnerId = botResponders[0];
  const exactPass = query(`SELECT submission_json FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
    AND window_id=${quote(pending.windowId)} AND player_id=${quote(workOwnerId)}`);
  assert.equal(exactPass, '{"kind":"pass"}');
  sql(`DELETE FROM negation_window_submissions WHERE room_id=${quote(room.roomId)} AND window_id=${quote(pending.windowId)}
    AND player_id=${quote(workOwnerId)} AND submission_json=${quote(exactPass)}`);
  const newlyEligible = await runtimeControl("read-transition-snapshot", room);
  assert.ok(newlyEligible.eligibleBotIds.includes(workOwnerId), JSON.stringify(newlyEligible));
  const botActionRevision = newlyEligible.actionRevision;
  sql(`INSERT INTO negation_window_submissions (room_id,window_id,player_id,submission_json,created_at)
    VALUES (${quote(room.roomId)},${quote(pending.windowId)},${quote(workOwnerId)},${quote(exactPass)},${passCreatedAt})`);
  const humanWaitAgain = await runtimeControl("read-transition-snapshot", room);
  assert.deepEqual(humanWaitAgain.eligibleBotIds, []);
  assert.equal(humanWaitAgain.actionRevision, humanSnapshot.actionRevision);
  assert.equal(humanWaitAgain.roomStamp, humanSnapshot.roomStamp,
    "the submission dependency changes while the canonical Room row stamp stays fixed");

  const workDecisionId = crypto.randomUUID();
  const workCreatedAt = Date.now();
  sql(`INSERT INTO bot_work (decision_id,room_id,bot_id,action_revision,status,attempts,available_at,lease_token,lease_until,
      budget_reserved,error_code,created_at,updated_at)
    VALUES (${quote(workDecisionId)},${quote(room.roomId)},${quote(workOwnerId)},${quote(botActionRevision)},
      'pending',0,${workCreatedAt},NULL,NULL,0,NULL,${workCreatedAt},${workCreatedAt})`);
  const roomStampFields = query(`SELECT json_array(status,phase,turn_epoch,turn_seat,pending_json) FROM rooms WHERE id=${quote(room.roomId)}`);
  const roomStamp = humanSnapshot.roomStamp;
  const reconciled = await runtimeControl("run-ticket", room, {
    ticket, deleteBotSubmissionDuringTransitionCleanup: true, submissionPlayerId: workOwnerId,
  });
  assert.equal(reconciled.result.kind, "committed_or_stale", JSON.stringify(reconciled.result));
  const afterRace = await runtimeControl("read-transition-snapshot", room);
  assert.equal(afterRace.roomStamp, roomStamp, "the public Room stamp remains unchanged across the submission race");
  assert.ok(afterRace.eligibleBotIds.includes(workOwnerId), JSON.stringify(afterRace));
  assert.equal(afterRace.actionRevision, botActionRevision);
  assert.equal(query(`SELECT json_array(status,phase,turn_epoch,turn_seat,pending_json) FROM rooms WHERE id=${quote(room.roomId)}`),
    roomStampFields, "the controlled Player/Submission transition leaves the canonical Room row unchanged");
  assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(workDecisionId)}`),
    "pending", "the matching Work row is preserved when its Bot becomes eligible again");
  assert.equal(Number(query(`SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(room.roomId)}
    AND window_id=${quote(pending.windowId)} AND player_id=${quote(workOwnerId)}`)), 0,
    "the pre-cleanup race removes exactly the Bot response that had made it ineligible");
});

test("D101-A retires obsolete Work for a genuine Bot in admitted seat four at a human turn", { timeout: 25_000 }, async () => {
  await runtimeControl("pause-queue");
  const fixture = await seedPlayingGame({
    players: [
      { name: "Human Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Bot Loyalist", role: "Loyalist", hero: "lu-xun", hand: [] },
      { name: "Human Rebel A", role: "Rebel", hero: "zhao-yun", hand: [] },
      { name: "Bot Rebel", role: "Rebel", hero: "guan-yu", hand: [] },
      { name: "Bot Renegade Seat Four", role: "Renegade", hero: "gongsun-zan", hand: [] },
      { name: "Human Rebel B", role: "Rebel", hero: "sun-quan", hand: [] },
    ],
    turnSeat: 0,
    phase: "play",
    deck: [card("Peach", "d101-a-seat-four-draw-a", "♥"), card("Dodge", "d101-a-seat-four-draw-b", "♦")],
  });
  const room = { code: fixture.code, token: fixture.members[0].token, roomId: fixture.fixture.roomId };
  localCompletionRooms.push(room);
  try {
    const [humanId, , , , highSeatBotId] = fixture.fixture.players.map(({ id }) => id);
    sql(`UPDATE players SET controller_type='bot',token_hash='bot:no-login:' || id
      WHERE room_id=${quote(room.roomId)} AND seat IN (1,3,4)`);
    const roomAdmission = JSON.parse(query(`SELECT json_object('maxPlayers',max_players,'testRoom',test_room,
      'status',status,'phase',phase,'turnSeat',turn_seat) FROM rooms WHERE id=${quote(room.roomId)}`));
    assert.deepEqual(roomAdmission, { maxPlayers: 6, testRoom: 0, status: "playing", phase: "play", turnSeat: 0 });
    assert.equal(Number(query(`SELECT seat FROM players WHERE id=${quote(highSeatBotId)} AND room_id=${quote(room.roomId)}
      AND controller_type='bot' AND is_test_player=0`)), 4, "the stale Work belongs to a genuine Normal Mode Bot at an admitted higher seat");

    const decisionId = crypto.randomUUID();
    const createdAt = Date.now();
    sql(`INSERT INTO bot_work (decision_id,room_id,bot_id,action_revision,status,attempts,available_at,lease_token,lease_until,
        budget_reserved,error_code,created_at,updated_at)
      VALUES (${quote(decisionId)},${quote(room.roomId)},${quote(highSeatBotId)},'obsolete-seat-four-revision',
        'pending',0,${createdAt},NULL,NULL,0,NULL,${createdAt},${createdAt})`);

    await wakeMixedRuntime(room);
    const ticket = await capturedTicket(room);
    const run = await runtimeControl("run-ticket", room, { ticket });
    assert.equal(run.claim.disposition, "granted", JSON.stringify(run));
    assert.ok(["idle", "committed_or_stale"].includes(run.result.kind), JSON.stringify(run.result));
    assert.equal(query(`SELECT status FROM bot_work WHERE room_id=${quote(room.roomId)} AND decision_id=${quote(decisionId)}`),
      "stale", "the real Worker reconciliation retires the obsolete higher-seat Bot Work");
    assert.equal(Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')`)), 0);
    const humanWait = await state(room.code, room.token);
    assert.equal(humanWait.status, 200, JSON.stringify(humanWait.data));
    assert.equal(humanWait.data.phase, "play");
    assert.equal(humanWait.data.turnSeat, 0);
    assert.equal(humanWait.data.currentAction?.actorId, humanId,
      "retiring the stale Work preserves the actual authenticated human turn obligation");
    assert.ok(humanWait.data.currentAction?.legalActions?.includes("play_card"));
    const runtime = await localRuntimeStatus(room.roomId, room.code);
    assert.equal(runtime.status, 200);
    assert.notEqual(runtime.data.state, "failed", JSON.stringify(runtime.data));
  } finally {
    await runtimeControl("resume-queue");
  }
});

async function protectedLobbyGetPost(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
  return { status: response.status, data: await response.json() };
}

function protectedLobbyGetReadState(roomId) {
  const id = quote(roomId);
  return [
    query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${id}`),
    query(`SELECT last_activity_at FROM rooms WHERE id=${id}`),
    query(`SELECT connected_at || ':' || ready FROM players WHERE room_id=${id} ORDER BY seat`),
    query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${id}`),
    query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${id}`),
    query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${id}`),
    query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${id}`),
  ];
}

test("protected ordinary lobby GET uses the authorized viewer without mutations", async () => {
  const created = await protectedLobbyGetPost("/__test/canonical", { action: "create-protected-lobby", hostName: "Protected Read Host" });
  assert.equal(created.status, 201);
  const { token, room } = created.data;
  const ready = await protectedLobbyGetPost("/api/rooms", { action: "set_ready", code: room.code, token, ready: true });
  assert.equal(ready.status, 200);
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(room.code)} AND write_protocol=1`);
  assert.ok(roomId);
  const before = protectedLobbyGetReadState(roomId);
  const url = new URL("/api/rooms", baseUrl);
  url.search = new URLSearchParams({ code: room.code, token, testViewerId: room.meId }).toString();
  const response = await fetch(url, { redirect: "error" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const view = await response.json();
  assert.equal(view.meId, room.meId);
  assert.equal(view.status, "lobby");
  assert.equal(view.isTestRoom, false);
  assert.equal(view.players.length, 1);
  assert.equal(view.players[0].ready, true);
  assert.equal("token_hash" in view.players[0], false);
  const negotiatedHeaders = { "X-WTK-Read-Mode": "v1" };
  const negotiated = await fetch(url, { redirect: "error", headers: negotiatedHeaders });
  assert.equal(negotiated.status, 200);
  assert.equal(negotiated.headers.get("X-WTK-Read-Mode"), "v1");
  assert.equal(negotiated.headers.get("Cache-Control"), "private, no-store");
  assert.ok(negotiated.headers.get("Vary")?.split(",").some((value) => value.trim().toLowerCase() === "x-wtk-read-mode"));
  assert.match(negotiated.headers.get("X-WTK-Room-Instance"), /^[0-9a-f]{64}$/);
  const tag = negotiated.headers.get("ETag");
  assert.match(tag, /^W\/"wtk1-[0-9a-f]{64}"$/);
  const visible = Object.fromEntries(Object.entries(view).filter(([key]) => key !== "serverNow"));
  assert.equal(isDeepStrictEqual(await negotiated.json(), visible), true, "authorized visible body matches legacy projection");
  const conditionalHeaders = { ...negotiatedHeaders, "If-None-Match": tag };
  const unchanged = await fetch(url, { redirect: "error", headers: conditionalHeaders });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get("ETag"), tag);
  assert.equal(await unchanged.text(), "");
  url.searchParams.set("token", "invalid-local-credential");
  const denied = await fetch(url, { redirect: "error", headers: conditionalHeaders });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "private, no-store");
  assert.equal(denied.headers.get("ETag"), null);
  assert.equal(denied.headers.get("X-WTK-Room-Instance"), null);
  assert.deepEqual(await denied.json(), { error: "A valid room member session is required." });
  assert.deepEqual(protectedLobbyGetReadState(roomId), before);
});
