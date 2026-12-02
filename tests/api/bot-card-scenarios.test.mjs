import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { baseUrl, card, query, quote } from "./harness.mjs";
import { CARD_DEFINITIONS } from "../../game/cards.ts";
import { STANDARD_108_DECK } from "../../game/standard-deck.ts";

const SCENARIO_DEADLINE_MS = 10_000;
const roomsCreatedInTest = [];

afterEach(async () => {
  for (const room of roomsCreatedInTest.splice(0)) await runtimeControl("hold-room", room);
});

async function createRuntimeFixture({ players, deck, runtimeTest, turnSeat = 0, phase = "play" }) {
  const response = await fetch(`${baseUrl}/__test/seed-playing-game`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ botRuntime: true, players, deck, turnSeat, phase, ...(runtimeTest ? { runtimeTest } : {}) }),
    signal: AbortSignal.timeout(SCENARIO_DEADLINE_MS),
  });
  const fixture = await response.json();
  assert.equal(response.status, 200, JSON.stringify(fixture));
  assert.equal(typeof fixture.token, "string", "the non-seated Test Mode controller receives its authenticated token");
  assert.equal(typeof fixture.testControllerId, "string");
  const bots = query(`SELECT id FROM players WHERE room_id=${quote(fixture.roomId)} AND controller_type='bot' ORDER BY seat`)
    .split("\n").filter(Boolean);
  assert.equal(bots.length, 4, "fixture must contain four genuine Bot identities");
  const room = { ...fixture, botIds: bots };
  roomsCreatedInTest.push(room);
  return room;
}

async function runtimeControl(op, room) {
  const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, roomId: room.roomId, roomCode: room.code }),
    signal: AbortSignal.timeout(SCENARIO_DEADLINE_MS),
  });
  assert.equal(response.status, 200, `${op}: ${await response.text()}`);
}

async function observe(room, startedAt) {
  const params = new URLSearchParams({ code: room.code, token: room.token, botRuntimeObserver: "1" });
  const response = await fetch(`${baseUrl}/api/rooms?${params}`, { signal: AbortSignal.timeout(SCENARIO_DEADLINE_MS) });
  return { response, elapsedMs: Date.now() - startedAt, view: await response.json() };
}

async function waitFor(room, startedAt, predicate, label, onMatch, timeoutMs = SCENARIO_DEADLINE_MS) {
  const deadline = startedAt + timeoutMs;
  let latest;
  while (Date.now() < deadline) {
    latest = await observe(room, startedAt);
    assert.equal(latest.response.status, 200, `${label} observer failed: ${JSON.stringify(latest.view)}`);
    if (latest.view.runtime?.state === "failed") assert.fail(`${label} runtime failed: ${JSON.stringify({
      error: latest.view.runtime.lastError,
      observer: {
        phase: latest.view.phase,
        currentActionKind: latest.view.currentActionKind,
        eligibleBot: latest.view.eligibleBot,
        canonicalDueAt: latest.view.canonicalDueAt,
        runtime: latest.view.runtime,
        work: latest.view.work,
      },
      state: safeRuntimeFailureContext(room.roomId),
    })}`);
    if (predicate(latest.view)) {
      await onMatch?.();
      return latest.view;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert.fail(`${label} did not reach its canonical endpoint within ${timeoutMs}ms: ${JSON.stringify({
    observer: latest?.view ?? null,
    canonical: safeRuntimeFailureContext(room.roomId),
  })}`);
}

function workRows(roomId) {
  return query(`SELECT json_group_array(json_object('botId',bot_id,'status',status,'errorCode',error_code,'attempts',attempts,'revision',substr(action_revision,1,12))) FROM bot_work WHERE room_id=${quote(roomId)}`)
    .split("\n").filter(Boolean).flatMap((value) => JSON.parse(value));
}

function safeRuntimeFailureContext(roomId) {
  const room = query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'turnEpoch',turn_epoch,'pendingKind',json_extract(pending_json,'$.kind')) FROM rooms WHERE id=${quote(roomId)}`);
  const count = query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`);
  const recent = query(`SELECT json_group_array(json_object('seat',seat,'status',status,'errorCode',error_code,'attempts',attempts,'revision',revision)) FROM (
    SELECT players.seat AS seat, bot_work.status AS status, bot_work.error_code AS error_code,
      bot_work.attempts AS attempts, substr(bot_work.action_revision,1,12) AS revision
    FROM bot_work JOIN players ON players.id=bot_work.bot_id WHERE bot_work.room_id=${quote(roomId)}
    ORDER BY bot_work.updated_at DESC LIMIT 8)`);
  const work = query(`SELECT json_group_array(json_object('seat',seat,'status',status,'attempts',attempts,'revision',revision)) FROM (
    SELECT players.seat AS seat, bot_work.status AS status, bot_work.attempts AS attempts,
      substr(bot_work.action_revision,1,20) AS revision
    FROM bot_work JOIN players ON players.id=bot_work.bot_id WHERE bot_work.room_id=${quote(roomId)}
    ORDER BY bot_work.updated_at DESC LIMIT 16)`);
  return { room: room ? JSON.parse(room) : null, workRows: Number(count ?? 0), recentWork: recent ? JSON.parse(recent) : [], workTrace: work ? JSON.parse(work) : [] };
}

function playerCards(roomId, playerId, field) {
  const encoded = query(`SELECT ${field} FROM players WHERE room_id=${quote(roomId)} AND id=${quote(playerId)}`);
  return JSON.parse(encoded || (field === "equipment_json" ? "{}" : "[]"));
}

function playerHp(roomId, playerId) {
  return Number(query(`SELECT hp FROM players WHERE room_id=${quote(roomId)} AND id=${quote(playerId)}`));
}

function roomCards(roomId, field) {
  const encoded = query(`SELECT ${field} FROM rooms WHERE id=${quote(roomId)}`);
  return JSON.parse(encoded || "[]");
}

function countPhysicalCard(roomId, id) {
  const room = ["deck_json", "discard_json"].flatMap((field) => roomCards(roomId, field));
  const players = query(`SELECT json_object('hand',hand_json,'judgement',judgement_json,'equipment',equipment_json) FROM players WHERE room_id=${quote(roomId)}`)
    .split("\n").filter(Boolean).flatMap((value) => {
      const row = JSON.parse(value);
      return [...JSON.parse(row.hand || "[]"), ...JSON.parse(row.judgement || "[]"), ...Object.values(JSON.parse(row.equipment || "{}"))];
    });
  return [...room, ...players].filter((candidate) => candidate?.id === id).length;
}

function standardPlayPlayers(actorCard, overrides = {}) {
  return [
    { name: "Bot Lord", role: "Lord", hero: "cao-cao", hand: [actorCard], ...(overrides.actor ?? {}) },
    { name: "Bot Loyalist", role: "Loyalist", hero: "simayi", hand: [], ...(overrides.target ?? {}) },
    { name: "Bot Rebel", role: "Rebel", hero: "zhao-yun", hand: [], ...(overrides.otherA ?? {}) },
    { name: "Bot Renegade", role: "Renegade", hero: "xiahou-dun", hand: [], ...(overrides.otherB ?? {}) },
  ];
}

async function waitForCardMatrix(room, startedAt, predicate, label) {
  await waitFor(room, startedAt, predicate, label);
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, label + " must finish within ten seconds");
  assert.ok(workRows(room.roomId).some((row) => row.status === "consumed"), label + " needs a canonical Bot action");
}

async function waitForPlayedCard(room, startedAt, actorId, cardId, predicate, label, onMatch) {
  await waitFor(room, startedAt, (view) => {
    if (predicate(view)) return true;
    const actorCommitted = workRows(room.roomId).some((row) => row.botId === actorId && row.status === "consumed");
    const cardStillHeld = playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === cardId);
    if (actorCommitted && cardStillHeld) {
      assert.fail(label + " was not chosen from the actor's legal hand after its first canonical decision");
    }
    return false;
  }, label, onMatch);
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, label + " must finish within ten seconds");
}

async function assertDurableSuccessor(room, label) {
  const deadline = Date.now() + 750;
  let latest;
  while (Date.now() < deadline) {
    const count = query("SELECT COUNT(*) FROM bot_work WHERE room_id=" + quote(room.roomId) + " AND status IN ('pending','claimed')");
    const state = query("SELECT status FROM rooms WHERE id=" + quote(room.roomId));
    if (Number(count) > 0 || state === "finished") return;
    latest = await observe(room, Date.now());
    if (latest.response.status === 200 && latest.view.runtime?.durable === true
      && ["scheduled", "issued", "running", "retry_scheduled"].includes(latest.view.runtime.state)) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(label + " must leave a durable successor or a proven terminal room: "
    + JSON.stringify({ observer: latest?.view ?? null, pendingWork: query("SELECT COUNT(*) FROM bot_work WHERE room_id="
      + quote(room.roomId) + " AND status IN ('pending','claimed')") }));
}

const standardEquipmentKinds = Object.values(CARD_DEFINITIONS)
  .filter((definition) => definition.product === "standard" && definition.equipmentSlot
    && STANDARD_108_DECK.some((cardSpec) => cardSpec.kind === definition.kind))
  .map(({ kind }) => kind);

for (const kind of standardEquipmentKinds) {
  test("Bot runtime equipment matrix: " + kind + " fills its canonical slot and leaves the next action durable", { timeout: 15_000 }, async () => {
    const equipment = card(kind, "matrix-" + kind);
    const slot = CARD_DEFINITIONS[kind].equipmentSlot;
    const room = await createRuntimeFixture({ players: standardPlayPlayers(equipment), runtimeTest: { testDeliveryBudget: 1 } });
    const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], equipment.id,
    () => playerCards(room.roomId, room.botIds[0], "equipment_json")[slot]?.id === equipment.id,
      kind + " equipment");
    assert.equal(countPhysicalCard(room.roomId, equipment.id), 1, kind + " remains in exactly one canonical zone");
    await assertDurableSuccessor(room, kind);
  });
}

test("DrawTwo MCN6U resolves two physical top cards once and the same Bot executes its next legal action", { timeout: 15_000 }, async () => {
  const drawTwo = card("DrawTwo", "MCN6U");
  const firstDraw = card("Dodge", "mcn6u-top-1", "♥");
  const secondDraw = card("Peach", "mcn6u-top-2", "♦");
  const room = await createRuntimeFixture({
    players: [
      { name: "Draw Bot", role: "Rebel", hero: "xiahou-dun", hp: 3, maxHp: 4, hand: [drawTwo] },
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
      { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
    ],
    deck: [firstDraw, secondDraw, card("Dodge", "mcn6u-bottom-1", "♣"), card("Dodge", "mcn6u-bottom-2", "♠")],
    runtimeTest: { testDeliveryBudget: 8 },
  });
  const startedAt = Date.now();
  const endpoint = await waitFor(room, startedAt, () => {
    const laterPlayActions = workRows(room.roomId).filter((row) => row.botId === room.botIds[0]
      && row.status === "consumed" && row.revision.startsWith("playing|play"));
    return roomCards(room.roomId, "discard_json").some(({ id }) => id === secondDraw.id)
      && laterPlayActions.length >= 2;
  }, "DrawTwo successor");
  assert.ok(["playing", "finished"].includes(endpoint.status));
  assert.ok(query(`SELECT discard_json FROM rooms WHERE id=${quote(room.roomId)}`).includes(drawTwo.id), "the DrawTwo physical card is discarded");
  assert.equal(countPhysicalCard(room.roomId, drawTwo.id), 1);
  assert.equal(countPhysicalCard(room.roomId, firstDraw.id), 1);
  assert.equal(countPhysicalCard(room.roomId, secondDraw.id), 1);
  assert.equal(playerHp(room.roomId, room.botIds[0]), 4, "the real policy's Peach restores the wounded Bot by one HP");
  const consumed = workRows(room.roomId).filter((row) => row.status === "consumed");
  const actorPlayActions = consumed.filter((row) => row.botId === room.botIds[0] && row.revision.startsWith("playing|play"));
  assert.ok(actorPlayActions.length >= 2, "the DrawTwo actor must execute a later canonical Play Phase action");
  assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === secondDraw.id).length, 1,
    "the real policy uses the healing Peach once after DrawTwo");
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, "the focused scenario must finish within ten seconds");
});

test("Burning Bridges resolves target_card, removes one intended physical card and automatically continues", { timeout: 15_000 }, async () => {
  const dismantle = card("Dismantle", "burning-bridges-root");
  const targetCard = card("Dodge", "burning-bridges-target", "♥");
  const room = await createRuntimeFixture({
    players: [
      { name: "Rebel Bot", role: "Rebel", hero: "guan-yu", hand: [dismantle] },
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [targetCard] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
      { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
    ],
    runtimeTest: { testDeliveryBudget: 8 },
  });
  const startedAt = Date.now();
  await waitFor(room, startedAt, () => {
    const targetHand = playerCards(room.roomId, room.botIds[1], "hand_json");
    return !targetHand.some(({ id }) => id === targetCard.id)
      && countPhysicalCard(room.roomId, targetCard.id) === 1
      && query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`) === "playing"
      && query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`) === "";
  }, "Burning Bridges target_card successor");
  const discard = roomCards(room.roomId, "discard_json");
  assert.equal(discard.filter(({ id }) => id === targetCard.id).length, 1);
  assert.equal(discard.filter(({ id }) => id === dismantle.id).length, 1);
  assert.equal(countPhysicalCard(room.roomId, targetCard.id), 1, "the selected physical card exists in exactly one canonical zone");
  assert.equal(countPhysicalCard(room.roomId, dismantle.id), 1);
  assert.equal(query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`), "", "target_card must not remain stuck");
  const consumed = workRows(room.roomId).filter((row) => row.status === "consumed");
  assert.ok(consumed.length >= 3, `the target-card choice and at least one successor action must execute: ${JSON.stringify(consumed)}`);
  assert.ok(consumed.some((row) => row.botId === room.botIds[0]), "the initiating Bot's turn continuation must execute");
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, "the focused scenario must finish within ten seconds");
});

test("R20 real multi-actor response handoff settles Cao Cao Entourage passes at the shared revision", { timeout: 15_000 }, async () => {
  const attack = card("Attack", "entourage-shared-pass", "♠");
  const room = await createRuntimeFixture({
    players: [
      { name: "Rebel Attacker", role: "Rebel", hero: "sun-quan", hand: [attack] },
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Wei Helper A", role: "Loyalist", hero: "simayi", hand: [] },
      { name: "Wei Helper B", role: "Renegade", hero: "guo-jia", hand: [] },
    ],
    runtimeTest: { testDeliveryBudget: 8 },
  });
  const lordId = room.botIds[1];
  const initialLordHp = playerHp(room.roomId, lordId);
  const startedAt = Date.now();
  await waitFor(room, startedAt, () => playerHp(room.roomId, lordId) < initialLordHp
    && query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`) === "",
  "Entourage multi-Bot decline");
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "playing");
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1, "the original physical Attack remains in exactly one canonical zone");
  const consumed = workRows(room.roomId).filter((row) => row.status === "consumed");
  for (const responderId of room.botIds.slice(1)) {
    assert.ok(consumed.some((row) => row.botId === responderId && row.revision.startsWith("playing|resp")),
      "Cao Cao and both eligible Wei helpers must commit their real response decisions");
  }
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, "multi-actor response settlement must finish within ten seconds");
});

test("R28 real Queue continuation executes more than twelve deterministic legal Bot actions without ending the match", { timeout: 15_000 }, async () => {
  const deck = Array.from({ length: 12 }, (_, index) => card("Dodge", `r28-dodge-${index + 1}`, index % 2 ? "♣" : "♠"));
  const room = await createRuntimeFixture({
    runtimeTest: { testDeliveryBudget: 14 },
    players: [
      { name: "Bot One", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Bot Two", role: "Loyalist", hero: "cao-cao", hand: [] },
      { name: "Bot Three", role: "Rebel", hero: "cao-cao", hand: [] },
      { name: "Bot Four", role: "Renegade", hero: "cao-cao", hand: [] },
    ],
    deck,
  });
  const startedAt = Date.now();
  await waitFor(room, startedAt, () => workRows(room.roomId).filter((row) => row.status === "consumed").length > 12,
    "R28 short action chain");
  const consumed = workRows(room.roomId).filter((row) => row.status === "consumed");
  assert.ok(consumed.length > 12, `expected more than twelve actual canonical actions, got ${consumed.length}`);
  assert.equal(query(`SELECT status FROM rooms WHERE id=${quote(room.roomId)}`), "playing", "the scenario stops before a match result");
  assert.ok(consumed.every((row) => row.attempts === 1), "each action key executes once");
  assert.ok(Date.now() - startedAt < SCENARIO_DEADLINE_MS, "virtual fast pacing keeps the local scenario under ten seconds");
});

test("Bot runtime Dodge response uses one legal physical card after a genuine Attack", { timeout: 15_000 }, async () => {
  const attack = card("Attack", "matrix-dodge-attack");
  const dodge = card("Dodge", "matrix-dodge-response", "♥");
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel", role: "Rebel", hero: "sun-quan", hand: [attack] },
    { name: "Lord", role: "Lord", hero: "cao-cao", hand: [dodge] },
    { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], runtimeTest: { testDeliveryBudget: 4 } });
  const lord = room.botIds[1];
  const hp = playerHp(room.roomId, lord);
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], attack.id,
    () => !playerCards(room.roomId, lord, "hand_json").some(({ id }) => id === dodge.id)
      && roomCards(room.roomId, "discard_json").some(({ id }) => id === dodge.id), "Bot Dodge response");
  assert.equal(playerHp(room.roomId, lord), hp, "the canonical Dodge prevents Attack damage");
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, dodge.id), 1);
  await assertDurableSuccessor(room, "Dodge response");
});

test("Bot runtime Peach response rescues its Dying character through the canonical resolver", { timeout: 15_000 }, async () => {
  const attack = card("Attack", "matrix-rescue-attack");
  const peach = card("Peach", "matrix-rescue-peach", "♦");
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel", role: "Rebel", hero: "sun-quan", hand: [attack] },
    { name: "Lord", role: "Lord", hero: "cao-cao", hp: 1, maxHp: 5, hand: [peach] },
    { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], runtimeTest: { testDeliveryBudget: 12 } });
  const lord = room.botIds[1];
  const startedAt = Date.now();
  await waitForCardMatrix(room, startedAt,
    () => playerHp(room.roomId, lord) === 1 && !playerCards(room.roomId, lord, "hand_json").some(({ id }) => id === peach.id),
    "Bot Peach rescue");
  assert.equal(query("SELECT alive FROM players WHERE room_id=" + quote(room.roomId) + " AND id=" + quote(lord)), "1");
  assert.equal(countPhysicalCard(room.roomId, peach.id), 1);
  await assertDurableSuccessor(room, "Peach rescue");
});

test("Bot runtime Steal selects a legal target card and resumes canonical play", { timeout: 15_000 }, async () => {
  const steal = card("Steal", "matrix-steal");
  const targetCard = card("Dodge", "matrix-steal-target", "♥");
  const room = await createRuntimeFixture({ players: standardPlayPlayers(steal, { target: { hand: [targetCard] } }), runtimeTest: { testDeliveryBudget: 12 } });
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], steal.id,
    () => playerCards(room.roomId, room.botIds[0], "hand_json").some(({ id }) => id === targetCard.id), "Bot Steal");
  assert.equal(playerCards(room.roomId, room.botIds[1], "hand_json").some(({ id }) => id === targetCard.id), false);
  assert.equal(countPhysicalCard(room.roomId, targetCard.id), 1);
  assert.equal(countPhysicalCard(room.roomId, steal.id), 1);
  await assertDurableSuccessor(room, "Steal");
});

test("Bot runtime Duel settles the target's canonical Attack decline and leaves a successor", { timeout: 15_000 }, async () => {
  const duel = card("Duel", "matrix-duel");
  const room = await createRuntimeFixture({ players: standardPlayPlayers(duel, {
    target: { hero: "guan-yu", hp: 4, maxHp: 4 },
    otherA: { hero: "zhang-fei", hp: 0, alive: false },
    otherB: { hero: "zhao-yun", hp: 0, alive: false },
  }), runtimeTest: { testDeliveryBudget: 8 } });
  const target = room.botIds[1];
  const hp = playerHp(room.roomId, target);
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], duel.id,
    () => playerHp(room.roomId, target) < hp
      && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "",
    "Bot Duel", async () => runtimeControl("hold-room", room));
  assert.equal(countPhysicalCard(room.roomId, duel.id), 1);
  await assertDurableSuccessor(room, "Duel");
});

test("Bot runtime Oath recovers living wounded characters once and continues", { timeout: 15_000 }, async () => {
  const oath = card("Oath", "matrix-oath");
  const room = await createRuntimeFixture({ players: standardPlayPlayers(oath, {
    actor: { hp: 3, maxHp: 4 }, target: { hp: 2, maxHp: 4 }, otherA: { hp: 1, maxHp: 4 },
  }), runtimeTest: { testDeliveryBudget: 5 } });
  const ids = room.botIds;
  const startedAt = Date.now();
  await waitForCardMatrix(room, startedAt,
    () => playerHp(room.roomId, ids[0]) === 4 && playerHp(room.roomId, ids[1]) === 3 && playerHp(room.roomId, ids[2]) === 2,
    "Bot Oath");
  assert.equal(countPhysicalCard(room.roomId, oath.id), 1);
  await assertDurableSuccessor(room, "Oath");
});

for (const scenario of [
  { name: "Bot runtime BarbarianInvasion processes ordered Bot Attack responses", kind: "BarbarianInvasion", response: "Attack" },
  { name: "Bot runtime RainingArrows processes ordered Bot Dodge responses", kind: "RainingArrows", response: "Dodge" },
]) {
  test(scenario.name, { timeout: 15_000 }, async () => {
    const action = card(scenario.kind, "matrix-" + scenario.kind);
    // Keep this card-resolution fixture free of unrelated post-damage hero
    // triggers (Sima Yi's Retaliation and Xiahou Dun's Stauchness). Those
    // triggers are tested independently and can legitimately open new windows.
    const room = await createRuntimeFixture({ players: standardPlayPlayers(action, {
      target: { hero: "guan-yu" },
      otherA: { hero: "zhang-fei", hp: 0, alive: false },
      otherB: { hero: "zhao-yun", hp: 0, alive: false },
    }), runtimeTest: { testDeliveryBudget: 8 } });
    // Keep one living target so this proves the genuine effect/response path
    // without extending into a second action or a full-game progression.
    const targets = room.botIds.slice(1, 2);
    const hp = targets.map((id) => playerHp(room.roomId, id));
    const startedAt = Date.now();
    await waitForPlayedCard(room, startedAt, room.botIds[0], action.id,
      () => targets.every((id, index) => playerHp(room.roomId, id) === hp[index] - 1)
        && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "",
      scenario.kind);
    assert.equal(countPhysicalCard(room.roomId, action.id), 1);
    for (const targetId of targets) {
      assert.ok(workRows(room.roomId).some((row) => row.botId === targetId && row.status === "consumed" && row.revision.startsWith("playing|resp")),
        scenario.kind + " response/decline is committed at the canonical response revision");
    }
    await assertDurableSuccessor(room, scenario.kind);
  });
}

test("Bot runtime Bumper Harvest resolves genuine choices for every eligible seat", { timeout: 15_000 }, async () => {
  const harvest = card("BumperHarvest", "matrix-harvest");
  const revealed = Array.from({ length: 2 }, (_, index) => card("Dodge", "matrix-harvest-" + (index + 1), index ? "♣" : "♥"));
  const room = await createRuntimeFixture({ players: standardPlayPlayers(harvest, {
    otherA: { hero: "zhang-fei", hp: 0, alive: false },
    otherB: { hero: "zhao-yun", hp: 0, alive: false },
  }), deck: revealed, runtimeTest: { testDeliveryBudget: 12 } });
  const startedAt = Date.now();
  await waitFor(room, startedAt, () => {
    const actorCommitted = workRows(room.roomId).some((row) => row.botId === room.botIds[0] && row.status === "consumed");
    const cardStillHeld = playerCards(room.roomId, room.botIds[0], "hand_json").some(({ id }) => id === harvest.id);
    if (actorCommitted && cardStillHeld) assert.fail("Bumper Harvest was not chosen from the actor's legal hand after its first canonical decision");
    return revealed.every(({ id }) => query("SELECT COUNT(*) FROM players WHERE room_id=" + quote(room.roomId)
      + " AND instr(hand_json, " + quote(id) + ") > 0") === "1")
      && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "";
  }, "Bot Bumper Harvest", async () => runtimeControl("hold-room", room), 4_000);
  for (const item of revealed) assert.equal(countPhysicalCard(room.roomId, item.id), 1);
  assert.equal(countPhysicalCard(room.roomId, harvest.id), 1);
  await assertDurableSuccessor(room, "Bumper Harvest");
});

test("Bot runtime Negation cancels a targeted Dismantle through the canonical response window", { timeout: 15_000 }, async () => {
  const dismantle = card("Dismantle", "matrix-negation-root");
  const negation = card("Negation", "matrix-negation", "♣");
  const protectedCard = card("Dodge", "matrix-negation-protected", "♥");
  const room = await createRuntimeFixture({ turnSeat: 2, players: [
    { name: "Lord", role: "Lord", hero: "cao-cao", hand: [negation, protectedCard] },
    { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Rebel", role: "Rebel", hero: "sun-quan", hand: [dismantle] },
    { name: "Renegade", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], runtimeTest: { testDeliveryBudget: 10 } });
  const lord = room.botIds[0];
  const startedAt = Date.now();
  await waitForCardMatrix(room, startedAt,
    () => playerCards(room.roomId, lord, "hand_json").some(({ id }) => id === protectedCard.id)
      && !playerCards(room.roomId, lord, "hand_json").some(({ id }) => id === negation.id)
      && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "",
    "Bot Negation");
  assert.equal(countPhysicalCard(room.roomId, dismantle.id), 1);
  assert.equal(countPhysicalCard(room.roomId, negation.id), 1);
  assert.equal(countPhysicalCard(room.roomId, protectedCard.id), 1);
  await assertDurableSuccessor(room, "Negation");
});

test("Bot runtime Overindulgence places the physical delayed card in the legal target zone", { timeout: 15_000 }, async () => {
  const delayed = card("Overindulgence", "matrix-overindulgence");
  const room = await createRuntimeFixture({ players: standardPlayPlayers(delayed, {
    otherA: { alive: false, hp: 0 }, otherB: { alive: false, hp: 0 },
  }), runtimeTest: { testDeliveryBudget: 12 } });
  const target = room.botIds[1];
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], delayed.id,
    () => playerCards(room.roomId, target, "judgement_json").some(({ id }) => id === delayed.id), "Bot Overindulgence");
  assert.equal(countPhysicalCard(room.roomId, delayed.id), 1);
  await assertDurableSuccessor(room, "Overindulgence");
});

test("Bot runtime Lightning enters its own canonical Judgement Zone", { timeout: 15_000 }, async () => {
  const lightning = card("Lightning", "matrix-lightning");
  const room = await createRuntimeFixture({ players: standardPlayPlayers(lightning), runtimeTest: { testDeliveryBudget: 1 } });
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], lightning.id,
    () => playerCards(room.roomId, room.botIds[0], "judgement_json").some(({ id }) => id === lightning.id), "Bot Lightning");
  assert.equal(countPhysicalCard(room.roomId, lightning.id), 1);
  await assertDurableSuccessor(room, "Lightning");
});

test("Bot runtime Borrowed Sword forces its holder through canonical Attack targeting", { timeout: 15_000 }, async () => {
  const borrowedSword = card("BorrowedSword", "matrix-borrowed-sword");
  const weapon = card("ZhugeCrossbow", "matrix-forced-weapon");
  const attack = card("Attack", "matrix-forced-attack");
  const room = await createRuntimeFixture({ players: [
    { name: "Lord", role: "Lord", hero: "cao-cao", hand: [borrowedSword] },
    { name: "Closed Fortress", role: "Renegade", hero: "zhuge-liang", hand: [] },
    { name: "Weapon holder", role: "Loyalist", hero: "simayi", hand: [attack], equipment: { weapon } },
    { name: "Rebel target", role: "Rebel", hero: "zhao-yun", hand: [] },
  ], runtimeTest: { testDeliveryBudget: 12 } });
  const rebel = room.botIds[3];
  const initialHp = playerHp(room.roomId, rebel);
  const startedAt = Date.now();
  await waitForPlayedCard(room, startedAt, room.botIds[0], borrowedSword.id,
    () => playerHp(room.roomId, rebel) < initialHp
      && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "",
    "Bot Borrowed Sword", async () => runtimeControl("hold-room", room));
  assert.equal(countPhysicalCard(room.roomId, borrowedSword.id), 1);
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(playerCards(room.roomId, room.botIds[2], "equipment_json").weapon.id, weapon.id);
  await assertDurableSuccessor(room, "Borrowed Sword");
});
