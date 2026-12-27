import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { baseUrl, card, query, quote, request, seedPlayingGame, state } from "./harness.mjs";
import { CARD_DEFINITIONS } from "../../game/cards.ts";
import { canRespondWithNegation } from "../../game/responses.ts";
import { HOSTED_BOT_SMOKE_FIRST_HEROES } from "../../game/bot-smoke-fixture.ts";
import { STANDARD_108_DECK } from "../../game/standard-deck.ts";

const SCENARIO_DEADLINE_MS = 10_000;
const roomsCreatedInTest = [];
let queuePaused = false;

afterEach(async () => {
  for (const room of roomsCreatedInTest.splice(0)) await runtimeControl("hold-room", room);
  if (queuePaused) await resumeQueue();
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

async function runtimeControl(op, room = null, extra = {}) {
  const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, ...(room ? { roomId: room.roomId, roomCode: room.code } : {}), ...extra }),
    signal: AbortSignal.timeout(SCENARIO_DEADLINE_MS),
  });
  const text = await response.text();
  assert.equal(response.status, 200, `${op}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function pauseQueue() {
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

async function capturedTicket(room, afterGeneration = 0) {
  const deadline = Date.now() + 2_000;
  let latest;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/__test/bot-runtime-control`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ op: "captured-ticket", roomId: room.roomId, roomCode: room.code }),
      signal: AbortSignal.timeout(SCENARIO_DEADLINE_MS),
    });
    latest = await response.json();
    if (response.ok && Number.isSafeInteger(latest.ticket?.generation) && latest.ticket.generation > afterGeneration) {
      return latest.ticket;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`Local Queue did not capture a newer ticket: ${JSON.stringify({
    latest,
    room: safeRuntimeFailureContext(room.roomId),
    pending: pendingState(room),
    work: workRows(room.roomId),
  })}`);
}

function pendingState(room) {
  const encoded = query(`SELECT pending_json FROM rooms WHERE id=${quote(room.roomId)}`);
  return encoded ? JSON.parse(encoded) : null;
}

function pendingBotId(room) {
  return query(`SELECT bot_id FROM bot_work WHERE room_id=${quote(room.roomId)} AND status IN ('pending','claimed')
    ORDER BY available_at DESC, created_at DESC LIMIT 1`);
}

async function runCapturedTicket(room, ticket) {
  const result = await runtimeControl("run-ticket", room, { ticket });
  assert.equal(result.claim.disposition, "granted", JSON.stringify(result));
  assert.equal(result.completion?.durable, true, JSON.stringify(result));
  return result;
}

async function driveCapturedUntil(room, predicate, label, maxDeliveries = 16, afterGeneration = 0) {
  let generation = afterGeneration;
  const executed = [];
  for (let delivery = 0; delivery < maxDeliveries; delivery += 1) {
    if (predicate()) return executed;
    const ticket = await capturedTicket(room, generation);
    generation = ticket.generation;
    const entry = { ticket, pending: pendingState(room), botId: pendingBotId(room) };
    entry.result = await runCapturedTicket(room, ticket);
    assert.equal(entry.result.result.kind, "committed_or_stale", `${label}: ${JSON.stringify(entry.result)}`);
    executed.push(entry);
  }
  assert.ok(predicate(), `${label} did not settle through the durable Queue path: ${JSON.stringify({
    pending: pendingState(room), work: workRows(room.roomId), state: safeRuntimeFailureContext(room.roomId),
  })}`);
  return executed;
}

async function replayCapturedTicketWithoutMutation(room, ticket, label, settledSnapshot) {
  const replay = await runtimeControl("run-ticket", room, { ticket });
  assert.ok(["covered", "stale"].includes(replay.claim.disposition), `${label} replay must be fenced: ${JSON.stringify(replay)}`);
  assert.equal(canonicalRuntimeSnapshot(room), settledSnapshot, `${label} replay cannot repeat a canonical game mutation`);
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
  const players = query(`SELECT json_group_array(json_object('seat',seat,'role',role,'hero',hero,'hp',hp,'alive',alive,'hand',json(hand_json))) FROM
    (SELECT seat,role,hero,hp,alive,hand_json FROM players WHERE room_id=${quote(roomId)} ORDER BY seat)`);
  const discard = query(`SELECT discard_json FROM rooms WHERE id=${quote(roomId)}`);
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
  return { room: room ? JSON.parse(room) : null, players: players ? JSON.parse(players) : [], discard: discard ? JSON.parse(discard) : [], workRows: Number(count ?? 0), recentWork: recent ? JSON.parse(recent) : [], workTrace: work ? JSON.parse(work) : [] };
}

function playerCards(roomId, playerId, field) {
  const encoded = query(`SELECT ${field} FROM players WHERE room_id=${quote(roomId)} AND id=${quote(playerId)}`);
  return JSON.parse(encoded || (field === "equipment_json" ? "{}" : "[]"));
}

function playerSnapshot(roomId, playerId) {
  const encoded = query(`SELECT json_object('hero',hero,'role',role,'alive',alive,'hand',hand_json,'equipment',equipment_json)
    FROM players WHERE room_id=${quote(roomId)} AND id=${quote(playerId)}`);
  if (!encoded) return null;
  const player = JSON.parse(encoded);
  return { ...player, alive: player.alive === 1, hand: JSON.parse(player.hand), equipment: JSON.parse(player.equipment) };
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
  const pendingJson = query(`SELECT pending_json FROM rooms WHERE id=${quote(roomId)}`);
  const pending = pendingJson ? JSON.parse(pendingJson) : null;
  const pendingCards = new Map();
  const visitPending = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visitPending(item);
      return;
    }
    for (const field of ["heldCards", "revealed", "cards"]) {
      if (Array.isArray(value[field])) {
        for (const candidate of value[field]) {
          if (candidate && typeof candidate.id === "string" && typeof candidate.kind === "string") {
            pendingCards.set(candidate.id, candidate);
          }
        }
      }
    }
    for (const [field, child] of Object.entries(value)) {
      if (!["heldCards", "revealed", "cards"].includes(field)) visitPending(child);
    }
  };
  visitPending(pending);
  return [...room, ...players].filter((candidate) => candidate?.id === id).length + Number(pendingCards.has(id));
}

function publicPressureEvents(room) {
  const encoded = query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`);
  const entries = JSON.parse(encoded || "[]");
  return entries.flatMap((entry) => {
    if (typeof entry !== "string") return [];
    const prefix = entry.startsWith("@card:") ? 6 : entry.startsWith("@event:") || entry.startsWith("@cards:") ? 7 : 0;
    if (!prefix) return [];
    try {
      const event = JSON.parse(entry.slice(prefix));
      return event?.botTargetPressure ? [event] : [];
    } catch { return []; }
  });
}

function pressureCountFor(room, targetId) {
  return publicPressureEvents(room).filter(({ botTargetPressure }) => botTargetPressure.targetIds.includes(targetId)).length;
}

function canonicalRuntimeSnapshot(room) {
  return JSON.stringify({
    room: query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat,'pending',pending_json,
      'deck',deck_json,'discard',discard_json,'log',log_json) FROM rooms WHERE id=${quote(room.roomId)}`),
    players: query(`SELECT json_group_array(json_object('id',id,'hand',hand_json,'judgement',judgement_json,'equipment',equipment_json))
      FROM (SELECT id,hand_json,judgement_json,equipment_json FROM players WHERE room_id=${quote(room.roomId)} ORDER BY seat)`),
    consumed: query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`),
  });
}

function standardPlayPlayers(actorCard, overrides = {}) {
  return [
    { name: "Bot Lord", role: "Lord", hero: "cao-cao", hand: [actorCard], ...(overrides.actor ?? {}) },
    { name: "Bot Loyalist", role: "Loyalist", hero: "simayi", hand: [], ...(overrides.target ?? {}) },
    { name: "Bot Rebel", role: "Rebel", hero: "zhao-yun", hand: [], ...(overrides.otherA ?? {}) },
    { name: "Bot Renegade", role: "Renegade", hero: "xiahou-dun", hand: [], ...(overrides.otherB ?? {}) },
  ];
}

function zhenJiAttackPlayers(attack, zhenJiHand) {
  return [
    { name: "Lord Attack Bot", role: "Lord", hero: "cao-cao", hand: [attack] },
    { name: "Zhen Ji Rebel Bot", role: "Rebel", hero: "zhen-ji", hp: 3, maxHp: 3, hand: zhenJiHand },
    { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", hp: 0, alive: false, hand: [] },
    { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", hp: 0, alive: false, hand: [] },
  ];
}

async function openZhenJiAttackResponse(room, sourceId, targetId, expectedCount = 1) {
  const attackTicket = await capturedTicket(room);
  const attack = await runCapturedTicket(room, attackTicket);
  assert.equal(attack.result.kind, "committed_or_stale", JSON.stringify(attack));
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === sourceId && status === "consumed"),
    "the genuine source Bot owns and commits the opening Play Phase decision");
  const pending = pendingState(room);
  assert.equal(pending?.kind, "response", JSON.stringify(pending));
  assert.equal(pending.actorId, targetId, "the targeted Zhen Ji Bot owns the Dodge response");
  assert.equal(pending.requirement.kind, "dodge");
  assert.equal(pending.requirement.count, expectedCount, "the canonical Attack response count is preserved");
  const responseTicket = await capturedTicket(room, attackTicket.generation);
  return { attackTicket, responseTicket };
}

test("AIP-D90 ST01 genuine Queue ranks a public 1-HP target before prior pressure for converted Attack", { timeout: 30_000 }, async () => {
  await pauseQueue();
  const openingDismantle = card("Dismantle", "d90-st01-opening-dismantle");
  const discardedPeach = card("Peach", "d90-st01-dismantled-card");
  const responseDodge = card("Dodge", "d90-st01-response-dodge");
  const vulnerableWeapon = card("GreenDragonBlade", "d90-st01-vulnerable-weapon");
  const convertedDodge = card("Dodge", "d90-st01-converted-dodge");
  const hiddenPeach = card("Peach", "d90-st01-private-peach");
  const room = await createRuntimeFixture({
    players: [
      { name: "Zhao Yun Lord", role: "Lord", hero: "zhao-yun", hand: [openingDismantle, convertedDodge] },
      { name: "Vulnerable Loyalist", role: "Loyalist", hero: "simayi", hp: 1, maxHp: 4, hand: [discardedPeach, responseDodge], equipment: { weapon: vulnerableWeapon } },
      { name: "Fresh Rebel", role: "Rebel", hero: "sun-quan", hand: [hiddenPeach] },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun", hand: [] },
    ], runtimeTest: { testDeliveryBudget: 16 },
  });
  const vulnerable = room.botIds[1];
  const openingTicket = await capturedTicket(room);
  const openingDecision = await runCapturedTicket(room, openingTicket);
  assert.equal(openingDecision.result.kind, "committed_or_stale", JSON.stringify(openingDecision));
  let toTargetCard;
  try {
    toTargetCard = await driveCapturedUntil(room, () => pendingState(room)?.kind === "target_card",
      "D90 opening Dismantle creates canonical target_card", 8, openingTicket.generation);
  } catch (error) {
    assert.fail(`${error instanceof Error ? error.message : String(error)}; pending=${JSON.stringify(pendingState(room))}; work=${JSON.stringify(workRows(room.roomId))}; room=${query(`SELECT json_object('status',status,'phase',phase,'turnSeat',turn_seat) FROM rooms WHERE id=${quote(room.roomId)}`)}`);
  }
  assert.equal(pendingState(room)?.targetId, vulnerable, "public weapon threat selects the vulnerable target first");
  assert.equal(pressureCountFor(room, vulnerable), 1, "the committed Dismantle establishes confirmed public pressure");
  const targetCardTicket = await capturedTicket(room, toTargetCard.at(-1)?.ticket.generation ?? openingTicket.generation);
  const targetCardChoice = await runCapturedTicket(room, targetCardTicket);
  assert.equal(targetCardChoice.result.kind, "committed_or_stale", JSON.stringify(targetCardChoice));
  assert.equal(playerCards(room.roomId, vulnerable, "hand_json").some(({ id }) => id === responseDodge.id), true,
    "canonical target_card removes the known first card and leaves the response Dodge");
  assert.equal(playerCards(room.roomId, vulnerable, "equipment_json").weapon.id, vulnerableWeapon.id,
    "the public threat remains visible after target_card and before the Attack choice");

  const convertedTicket = await capturedTicket(room, targetCardTicket.generation);
  const converted = await runCapturedTicket(room, convertedTicket);
  assert.equal(converted.result.kind, "committed_or_stale", JSON.stringify(converted));
  const convertedResponse = pendingState(room);
  assert.equal(convertedResponse?.kind, "response");
  assert.equal(convertedResponse?.actorId, vulnerable,
    "a Dodge converted by Zhao Yun is ranked by its effective Attack kind, before pressure");
  assert.equal(convertedResponse?.requirement?.kind, "dodge");
  assert.equal(convertedResponse?.continuation?.sourceId, room.botIds[0]);
  assert.ok(roomCards(room.roomId, "discard_json").some(({ id }) => id === convertedDodge.id),
    "the real canonical Attack conversion spends a physical Dodge");
  assert.equal(pressureCountFor(room, vulnerable), 2, "the converted Attack adds one voluntary target marker");

  const convertedResponseTicket = await capturedTicket(room, convertedTicket.generation);
  await runCapturedTicket(room, convertedResponseTicket);
  assert.equal(playerHp(room.roomId, vulnerable), 1);
  assert.equal(pressureCountFor(room, vulnerable), 2, "the second forced Dodge response does not add a marker");
  for (const physical of [openingDismantle, discardedPeach, responseDodge, vulnerableWeapon, convertedDodge, hiddenPeach]) {
    assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
  }
  const publicView = await state(room.code, room.token);
  assert.equal(publicView.status, 200);
  assert.equal(JSON.stringify(publicView.data).includes("botTargetPressure"), false);
  assert.equal(JSON.stringify(publicView.data).includes(hiddenPeach.id), false, "non-seated Test Mode controller cannot read an opponent hand identity");
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, openingTicket, "D90 ST01 original Dismantle", settled);
  assert.equal(pressureCountFor(room, vulnerable), 2, "a replay does not duplicate a committed target marker");
});

test("AIP-D93 ST04 genuine runtime keeps the public 1-HP Attack target under hidden role and hand swaps", { timeout: 45_000 }, async () => {
  await pauseQueue();
  for (const swapIndex of [0, 1]) {
    const attack = card("Attack", `d93-st04-lord-attack-${swapIndex}`);
    const hiddenA = card("Dismantle", `d93-st04-hidden-a-${swapIndex}`);
    const hiddenB = card("Duel", `d93-st04-hidden-b-${swapIndex}`);
    const roles = swapIndex === 0
      ? { seatOne: "Loyalist", seatThree: "Rebel", seatTwo: "Renegade" }
      : { seatOne: "Rebel", seatThree: "Loyalist", seatTwo: "Renegade" };
    const hands = swapIndex === 0
      ? { seatOne: hiddenA, seatThree: hiddenB }
      : { seatOne: hiddenB, seatThree: hiddenA };
    const room = await createRuntimeFixture({
      players: [
        { name: "Lord seat", role: "Lord", hero: "cao-cao", hand: [attack] },
        { name: "Seat one", role: roles.seatOne, hero: "simayi", hp: 1, maxHp: 4, hand: [hands.seatOne] },
        { name: "Seat two", role: roles.seatTwo, hero: "xiahou-dun", hp: 3, maxHp: 4, hand: [] },
        { name: "Seat three", role: roles.seatThree, hero: "zhao-yun", hp: 3, maxHp: 4, hand: [hands.seatThree] },
      ],
      runtimeTest: { testDeliveryBudget: 2 },
    });
    const lordId = room.botIds[0];
    const vulnerableId = room.botIds[1];
    const otherLegalTargetId = room.botIds[3];
    assert.equal(query(`SELECT role FROM players WHERE id=${quote(lordId)}`), "Lord");
    assert.equal(query(`SELECT controller_type FROM players WHERE id=${quote(lordId)}`), "bot");
    assert.equal(playerHp(room.roomId, vulnerableId), 1);
    assert.equal(playerHp(room.roomId, otherLegalTargetId), 3);

    const ticket = await capturedTicket(room);
    const action = await runCapturedTicket(room, ticket);
    assert.equal(action.result.kind, "committed_or_stale", JSON.stringify(action));
    const pending = pendingState(room);
    assert.equal(pending?.kind, "response", "the canonical Attack opens its real response window");
    assert.equal(pending?.actorId, vulnerableId,
      "the public 1-HP player remains the chosen target after hidden roles and hand identities are swapped");
    assert.equal(pending?.requirement?.kind, "dodge");
    assert.equal(pending?.continuation?.sourceId, lordId, "the response belongs to the genuine Lord Bot's Attack");
    assert.equal(playerHp(room.roomId, vulnerableId), 1, "targeting does not bypass the responder's canonical choice");
    assert.equal(playerCards(room.roomId, lordId, "hand_json").some(({ id }) => id === attack.id), false);
    assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === attack.id).length, 1);
    for (const physical of [attack, hiddenA, hiddenB]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);

    const publicView = await state(room.code, room.token);
    assert.equal(publicView.status, 200);
    const publicJson = JSON.stringify(publicView.data);
    for (const privateId of [hiddenA.id, hiddenB.id]) {
      assert.equal(publicJson.includes(privateId), false, "the nonseated test controller cannot see either opponent hand identity");
    }
    for (const hiddenRole of ["Loyalist", "Rebel", "Renegade"]) {
      assert.equal(publicJson.includes(hiddenRole), false, `the public/test-controller projection excludes hidden role ${hiddenRole}`);
    }
    assert.equal(publicJson.includes("botTargetPressure"), false, "internal tactical evidence is not projected");

    const settled = canonicalRuntimeSnapshot(room);
    await replayCapturedTicketWithoutMutation(room, ticket, `D93 ST04 paired hidden-data fixture ${swapIndex}`, settled);
  }
});

test("AIP-D90 ST02 genuine Queue prefers public weapon threat for Dismantle and Steal", { timeout: 40_000 }, async () => {
  await pauseQueue();
  for (const removalKind of ["Dismantle", "Steal"]) {
    const attack = card("Attack", `d90-st02-${removalKind}-opening-attack`);
    const removal = card(removalKind, `d90-st02-${removalKind}-root`);
    const vulnerableDodge = card("Dodge", `d90-st02-${removalKind}-vulnerable-dodge`);
    const vulnerableWeapon = card("GreenDragonBlade", `d90-st02-${removalKind}-high-threat`);
    const lowThreatCard = card("Peach", `d90-st02-${removalKind}-private-low-threat`);
    const room = await createRuntimeFixture({ players: [
      { name: "Lord source", role: "Lord", hero: "cao-cao", hand: [attack, removal] },
      { name: "Vulnerable high-threat target", role: "Loyalist", hero: "simayi", hp: 1, maxHp: 4, hand: [vulnerableDodge], equipment: { weapon: vulnerableWeapon } },
      { name: "Rebel", role: "Rebel", hero: "sun-quan", hand: [] },
      { name: "Fresh no-weapon target", role: "Renegade", hero: "xiahou-dun", hand: [lowThreatCard] },
    ], runtimeTest: { testDeliveryBudget: 16 } });
    const vulnerable = room.botIds[1];
    const openingTicket = await capturedTicket(room);
    await runCapturedTicket(room, openingTicket);
    assert.equal(pendingState(room)?.actorId, vulnerable, `${removalKind} scenario first commits a real Attack on the 1-HP target`);
    assert.equal(pressureCountFor(room, vulnerable), 1);
    const responseTicket = await capturedTicket(room, openingTicket.generation);
    await runCapturedTicket(room, responseTicket);
    assert.equal(playerHp(room.roomId, vulnerable), 1);
    assert.equal(pressureCountFor(room, vulnerable), 1, "the forced Dodge is not counted as a target choice");

    const playedRemoval = await driveCapturedUntil(room, () => pendingState(room)?.kind === "target_card",
      `D90 canonical ${removalKind} opens target_card`, 8, responseTicket.generation);
    const targetPending = pendingState(room);
    assert.equal(targetPending?.targetId, vulnerable,
      `${removalKind} chooses the high-range public weapon target despite its recent Attack pressure`);
    assert.equal(countPhysicalCard(room.roomId, removal.id), 1, `${removalKind} physical cost remains canonical`);
    assert.equal(pressureCountFor(room, vulnerable), 2, `${removalKind} adds one committed voluntary marker`);
    const targetCardTicket = await capturedTicket(room, playedRemoval.at(-1)?.ticket.generation ?? responseTicket.generation);
    const targetCardChoice = await runCapturedTicket(room, targetCardTicket);
    assert.equal(targetCardChoice.result.kind, "committed_or_stale", JSON.stringify(targetCardChoice));

    assert.equal(countPhysicalCard(room.roomId, vulnerableWeapon.id), 1, "the removed physical weapon stays in exactly one zone");
    assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
    assert.equal(countPhysicalCard(room.roomId, vulnerableDodge.id), 1);
    assert.equal(countPhysicalCard(room.roomId, removal.id), 1);
    assert.equal(playerCards(room.roomId, room.botIds[3], "hand_json").some(({ id }) => id === lowThreatCard.id), true,
      "the fresh target's hidden hand card remains untouched");
    assert.equal(pressureCountFor(room, vulnerable), 2, "target_card resolution does not duplicate the source action marker");
    const publicView = await state(room.code, room.token);
    assert.equal(JSON.stringify(publicView.data).includes("botTargetPressure"), false);
    assert.equal(JSON.stringify(publicView.data).includes(lowThreatCard.id), false, "opponent hand identities remain private");
    const settled = canonicalRuntimeSnapshot(room);
    await replayCapturedTicketWithoutMutation(room, openingTicket, `D90 ${removalKind} original Attack`, settled);
  }
});

test("AIP-D90 ST02 genuine Queue ranks Borrowed Sword victims and preserves forced-response pressure", { timeout: 45_000 }, async () => {
  await pauseQueue();
  const openingAttack = card("Attack", "d90-st02-borrowed-opening");
  const borrowedSword = card("BorrowedSword", "d90-st02-borrowed-root");
  const openingDodge = card("Dodge", "d90-st02-borrowed-opening-dodge");
  const forcedDodge = card("Dodge", "d90-st02-borrowed-forced-dodge");
  const holderAttack = card("Attack", "d90-st02-borrowed-holder-attack");
  const targetPrivateCard = card("Peach", "d90-st02-borrowed-private-card");
  const holderWeapon = card("GreenDragonBlade", "d90-st02-borrowed-range-three");
  const room = await createRuntimeFixture({ players: [
    { name: "Lord source", role: "Lord", hero: "cao-cao", hand: [openingAttack, borrowedSword] },
    { name: "Vulnerable Loyalist", role: "Loyalist", hero: "simayi", hp: 1, maxHp: 4, hand: [openingDodge, forcedDodge] },
    { name: "Weapon holder", role: "Rebel", hero: "guan-yu", hand: [holderAttack], equipment: { weapon: holderWeapon } },
    { name: "Fresh Renegade", role: "Renegade", hero: "xiahou-dun", hand: [targetPrivateCard] },
  ], runtimeTest: { testDeliveryBudget: 20 } });
  const vulnerable = room.botIds[1];
  const holder = room.botIds[2];
  const openingTicket = await capturedTicket(room);
  await runCapturedTicket(room, openingTicket);
  assert.equal(pendingState(room)?.actorId, vulnerable, "the source first records pressure on the public 1-HP target");
  const openingResponse = await capturedTicket(room, openingTicket.generation);
  await runCapturedTicket(room, openingResponse);
  assert.equal(playerHp(room.roomId, vulnerable), 1);
  assert.equal(pressureCountFor(room, vulnerable), 1, "the initial Attack response is forced and contributes no second marker");

  const toBorrowedTargetChoice = await driveCapturedUntil(room, () => pendingState(room)?.kind === "borrowed_sword"
    && pendingState(room)?.stage === "choose_target", "D90 Borrowed Sword canonical victim choice", 8, openingResponse.generation);
  const choiceTicket = await capturedTicket(room, toBorrowedTargetChoice.at(-1)?.ticket.generation ?? openingResponse.generation);
  await runCapturedTicket(room, choiceTicket);
  const forcedAttack = pendingState(room);
  assert.equal(forcedAttack?.kind, "response");
  assert.equal(forcedAttack?.actorId, holder, "the canonical holder receives the forced Attack decision");
  assert.equal(forcedAttack?.requirement?.kind, "attack");
  assert.equal(forcedAttack?.continuation?.kind, "borrowed_sword_attack");
  assert.equal(forcedAttack?.continuation?.targetId, vulnerable,
    "the source chooses the vulnerable eligible victim despite prior pressure");
  assert.equal(pressureCountFor(room, vulnerable), 2, "the source's voluntary Borrowed Sword victim choice adds one marker");

  const holderTicket = await capturedTicket(room, choiceTicket.generation);
  await runCapturedTicket(room, holderTicket);
  const targetResponse = pendingState(room);
  assert.equal(targetResponse?.kind, "response");
  assert.equal(targetResponse?.actorId, vulnerable);
  assert.equal(targetResponse?.requirement?.kind, "dodge");
  assert.equal(targetResponse?.continuation?.origin, "borrowed_sword");
  assert.equal(targetResponse?.continuation?.targetId, vulnerable, "forced holder Attack keeps the source's canonical target");
  assert.equal(pressureCountFor(room, vulnerable), 2, "the forced holder Attack is not recorded as another voluntary target choice");
  const forcedDodgeTicket = await capturedTicket(room, holderTicket.generation);
  await runCapturedTicket(room, forcedDodgeTicket);
  assert.equal(playerHp(room.roomId, vulnerable), 1);
  assert.equal(pressureCountFor(room, vulnerable), 2, "the forced Dodge response adds no marker");
  for (const physical of [openingAttack, borrowedSword, openingDodge, forcedDodge, holderAttack, holderWeapon]) {
    assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.kind} remains in one canonical physical zone`);
  }
  const publicView = await state(room.code, room.token);
  assert.equal(JSON.stringify(publicView.data).includes("botTargetPressure"), false);
  assert.equal(JSON.stringify(publicView.data).includes(targetPrivateCard.id), false, "a non-seated controller cannot read opponent hand identities");
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, choiceTicket, "D90 Borrowed Sword original target choice", settled);

  const noTargetSword = card("BorrowedSword", "d90-st02-borrowed-no-target-root");
  const outOfRangeHorse = card("DefensiveHorse", "d90-st02-borrowed-no-target-horse");
  const rangeOneWeapon = card("ZhugeCrossbow", "d90-st02-borrowed-no-target-weapon");
  const noTargetRoom = await createRuntimeFixture({ players: [
    { name: "Lord source", role: "Lord", hero: "cao-cao", hand: [noTargetSword], equipment: { defensiveHorse: outOfRangeHorse } },
    { name: "Eliminated", role: "Loyalist", hero: "simayi", hp: 0, alive: false, hand: [] },
    { name: "Only weapon holder", role: "Rebel", hero: "guan-yu", hand: [], equipment: { weapon: rangeOneWeapon } },
    { name: "Eliminated", role: "Renegade", hero: "xiahou-dun", hp: 0, alive: false, hand: [] },
  ], runtimeTest: { testDeliveryBudget: 4 } });
  const noTargetTicket = await capturedTicket(noTargetRoom);
  await runCapturedTicket(noTargetRoom, noTargetTicket);
  await driveCapturedUntil(noTargetRoom, () => pendingState(noTargetRoom) === null
    && playerCards(noTargetRoom.roomId, noTargetRoom.botIds[0], "hand_json").some(({ id }) => id === rangeOneWeapon.id),
  "D90 Borrowed Sword no-target fallback passes canonical Negation and transfers weapon", 4, noTargetTicket.generation);
  assert.equal(pendingState(noTargetRoom), null, "no legal forced Attack target ends through the canonical fallback without an invented continuation");
  assert.equal(playerCards(noTargetRoom.roomId, noTargetRoom.botIds[0], "hand_json").some(({ id }) => id === rangeOneWeapon.id), true,
    "the source receives the holder's weapon through the real fallback");
  assert.equal(playerCards(noTargetRoom.roomId, noTargetRoom.botIds[2], "equipment_json").weapon, undefined);
  for (const physical of [noTargetSword, outOfRangeHorse, rangeOneWeapon]) assert.equal(countPhysicalCard(noTargetRoom.roomId, physical.id), 1);
});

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

test("B4 the mixed Bot offer pool preserves prior safe Heroes and adds Zhen Ji only after skill proof", () => {
  const routeSource = readFileSync(new URL("../../app/api/rooms/route.ts", import.meta.url), "utf8");
  const pool = routeSource.match(/const BOT_DEMO_SAFE_GENERAL_IDS = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(pool, "the server-owned mixed Bot safe offer pool remains explicit");
  const actual = [...pool[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  const expected = ["xiahou-dun", "guo-jia", "guan-yu", "zhang-fei", "zhao-yun", "ma-chao", "gan-ning",
    "huang-gai", "sun-shangxiang", "hua-tuo", "lü-bu", "huaxiong", "gongsun-zan", "pan-feng", "huang-yueying", "lu-xun", "xu-chu", "lü-meng", "zhou-yu", "zhen-ji"];
  assert.equal(actual.length, new Set(actual).size, "the safe pool contains no duplicate offers");
  assert.deepEqual([...actual].sort(), [...expected].sort(), "all prior safe Heroes remain and the B3/B4 proofs add only their verified heroes");
  assert.match(routeSource, /botDemoSafeGenerals\.slice\(botDemoGeneralCursor, botDemoGeneralCursor \+ count\)/,
    "Bot offers are allocated from disjoint slices of the safe pool");
  assert.match(routeSource, /botDemoGeneralCursor \+= count;/, "each reserved offer advances the shared allocation cursor");
  assert.match(routeSource, /botDemoReservedGeneralIds\.add\(option\.id\)/, "reserved Bot candidates cannot be offered again to later seats");
  assert.match(routeSource, /shuffledGenerals\.filter\(\(hero\) => !botDemoReservedGeneralIds\.has\(hero\.id\)\)/,
    "human candidate generation excludes the Bot-reserved offer IDs");
  assert.deepEqual(HOSTED_BOT_SMOKE_FIRST_HEROES, ["gongsun-zan", "zhao-yun", "zhang-fei", "xiahou-dun"],
    "the deterministic D83 Hosted roster remains unchanged");
});

test("B4 ZJ01 a genuine Zhen Ji Bot uses one exact black non-Dodge card as Dodge and resumes the source turn", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "b4-zj01-source-attack", "♥");
  const blackAttack = card("Attack", "b4-zj01-black-non-dodge", "♣");
  const room = await createRuntimeFixture({ players: zhenJiAttackPlayers(attack, [blackAttack]) });
  const sourceId = room.botIds[0];
  const zhenJiId = room.botIds[1];
  const { responseTicket } = await openZhenJiAttackResponse(room, sourceId, zhenJiId);
  const responseActorView = await state(room.code, room.token);
  assert.equal(responseActorView.status, 200);
  assert.equal(JSON.stringify(responseActorView.data).includes(blackAttack.id), false,
    "the non-seated controller cannot inspect the Bot's private black card before it is played");

  const response = await runCapturedTicket(room, responseTicket);
  assert.equal(response.result.kind, "committed_or_stale", JSON.stringify(response));
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === zhenJiId && status === "consumed"));
  assert.equal(playerHp(room.roomId, zhenJiId), 3, "a satisfied single Dodge prevents Attack damage");
  assert.equal(playerCards(room.roomId, zhenJiId, "hand_json").some(({ id }) => id === blackAttack.id), false);
  assert.ok(roomCards(room.roomId, "discard_json").some(({ id }) => id === blackAttack.id),
    "the selected physical black Attack is consumed exactly once");
  assert.ok(JSON.stringify(roomCards(room.roomId, "log_json")).includes("zhen_ji_black_card_dodge"),
    "the committed public response names the canonical Empress Dowager provider");
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, blackAttack.id), 1);
  assert.equal(pendingState(room), null, "the Attack settles and returns to the original Lord turn");
  assert.equal(safeRuntimeFailureContext(room.roomId).room.turnSeat, 0);
  assert.match(safeRuntimeFailureContext(room.roomId).room.phase, /^play/, "the source Play Phase resumes after its committed Attack");
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, responseTicket, "B4 ZJ01 black-card Dodge", settled);
  await assertDurableSuccessor(room, "B4 ZJ01 source-turn resumption");
});

test("B4 ZJ01 a red-only Zhen Ji hand has no conversion and the Bot takes the canonical Attack", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "b4-zj01-red-only-source", "♥");
  const redStratagem = card("Dismantle", "b4-zj01-red-only-card", "♥");
  const room = await createRuntimeFixture({ players: zhenJiAttackPlayers(attack, [redStratagem]) });
  const sourceId = room.botIds[0];
  const zhenJiId = room.botIds[1];
  const { responseTicket } = await openZhenJiAttackResponse(room, sourceId, zhenJiId);

  const response = await runCapturedTicket(room, responseTicket);
  assert.equal(response.result.kind, "committed_or_stale", JSON.stringify(response));
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === zhenJiId && status === "consumed"));
  assert.equal(playerHp(room.roomId, zhenJiId), 2, "without a legal Dodge the canonical response declines and damage resolves");
  assert.equal(playerCards(room.roomId, zhenJiId, "hand_json").some(({ id }) => id === redStratagem.id), true,
    "a red non-Dodge card cannot be converted or consumed");
  assert.equal(roomCards(room.roomId, "discard_json").some(({ id }) => id === redStratagem.id), false);
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, redStratagem.id), 1);
  assert.equal(pendingState(room), null);
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, responseTicket, "B4 ZJ01 red-only decline", settled);
});

test("B4 ZJ01 ordinary physical Dodge remains valid for Zhen Ji", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "b4-zj01-physical-source", "♥");
  const dodge = card("Dodge", "b4-zj01-physical-dodge", "♦");
  const room = await createRuntimeFixture({ players: zhenJiAttackPlayers(attack, [dodge]) });
  const sourceId = room.botIds[0];
  const zhenJiId = room.botIds[1];
  const { responseTicket } = await openZhenJiAttackResponse(room, sourceId, zhenJiId);

  const response = await runCapturedTicket(room, responseTicket);
  assert.equal(response.result.kind, "committed_or_stale", JSON.stringify(response));
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === zhenJiId && status === "consumed"));
  assert.equal(playerHp(room.roomId, zhenJiId), 3);
  assert.equal(playerCards(room.roomId, zhenJiId, "hand_json").some(({ id }) => id === dodge.id), false);
  assert.ok(roomCards(room.roomId, "discard_json").some(({ id }) => id === dodge.id));
  assert.equal(countPhysicalCard(room.roomId, dodge.id), 1);
  assert.equal(pendingState(room), null);
  await assertDurableSuccessor(room, "B4 ZJ01 ordinary physical Dodge");
});

test("B4 ZJ01 a black conversion satisfies only one of Lü Bu's two required Dodges", { timeout: 25_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "b4-zj01-lu-bu-attack", "♠");
  const blackAttack = card("Attack", "b4-zj01-lu-bu-black", "♣");
  const room = await createRuntimeFixture({ turnSeat: 1, players: [
    { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
    { name: "Lü Bu Loyalist Bot", role: "Loyalist", hero: "lü-bu", hand: [attack] },
    { name: "Zhen Ji Rebel Bot", role: "Rebel", hero: "zhen-ji", hp: 3, maxHp: 3, hand: [blackAttack] },
    { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", hp: 0, alive: false, hand: [] },
  ] });
  const sourceId = room.botIds[1];
  const zhenJiId = room.botIds[2];
  const { attackTicket, responseTicket } = await openZhenJiAttackResponse(room, sourceId, zhenJiId, 2);

  await runCapturedTicket(room, responseTicket);
  const remaining = pendingState(room);
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === zhenJiId && status === "consumed"));
  assert.equal(remaining?.kind, "response", "the same target still owes the second Dodge");
  assert.equal(remaining.actorId, zhenJiId);
  assert.equal(remaining.requirement.count, 1, "one black card does not satisfy Lü Bu's two-card Dodge requirement");
  assert.equal(playerHp(room.roomId, zhenJiId), 3, "the first canonical response does not apply damage early");
  assert.equal(playerCards(room.roomId, zhenJiId, "hand_json").some(({ id }) => id === blackAttack.id), false);
  assert.equal(countPhysicalCard(room.roomId, blackAttack.id), 1);

  const secondTicket = await capturedTicket(room, responseTicket.generation);
  await runCapturedTicket(room, secondTicket);
  assert.equal(playerHp(room.roomId, zhenJiId), 2, "the remaining unanswered Dodge applies exactly one Attack damage");
  assert.equal(pendingState(room), null);
  assert.equal(workRows(room.roomId).filter(({ botId, status }) => botId === zhenJiId && status === "consumed").length, 2,
    "the target makes two distinct canonical response decisions");
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, blackAttack.id), 1);
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, responseTicket, "B4 ZJ01 multi-Dodge first response", settled);
  await assertDurableSuccessor(room, "B4 ZJ01 Lü Bu response settlement");
  assert.equal(workRows(room.roomId).some(({ botId, status }) => botId === sourceId && status === "consumed"), true,
    "the original Lü Bu turn resumes after the response window settles");
  assert.notEqual(attackTicket.generation, responseTicket.generation);
});

test("B4 ZJ02 real turn-start Luoshen takes black-black, stops on red, and resumes one ordinary draw", { timeout: 30_000 }, async () => {
  await pauseQueue();
  const blackOne = card("Dismantle", "b4-zj02-black-one", "♠");
  const blackTwo = card("Attack", "b4-zj02-black-two", "♣");
  const redStop = card("Attack", "b4-zj02-red-stop", "♥");
  const drawOne = card("Dodge", "b4-zj02-draw-one", "♦");
  const drawTwo = card("Peach", "b4-zj02-draw-two", "♥");
  const room = await createRuntimeFixture({
    turnSeat: 0,
    phase: "resolving",
    runtimeTest: { checkpoint: "turn_end", testDeliveryBudget: 12 },
    players: [
      { name: "Prior Lord Bot", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Zhen Ji Loyalist Bot", role: "Loyalist", hero: "zhen-ji", hand: [] },
      { name: "Rebel Bot", role: "Rebel", hero: "zhao-yun", hand: [] },
      { name: "Renegade Bot", role: "Renegade", hero: "simayi", hand: [] },
    ],
    deck: [blackOne, blackTwo, redStop, drawOne, drawTwo],
  });
  const zhenJiId = room.botIds[1];
  const lordId = room.botIds[0];
  const lordHpBefore = playerHp(room.roomId, lordId);
  const checkpointTicket = await capturedTicket(room);
  await runCapturedTicket(room, checkpointTicket);
  const start = pendingState(room);
  assert.equal(start?.kind, "trigger", "the canonical turn-start opens an optional Zhen Ji trigger");
  assert.equal(start.event, "turn_start");
  assert.equal(start.actorId, zhenJiId, "the real Zhen Ji Bot owns Luoshen and may decline it");
  assert.match(start.reason, /or decline/i, "the canonical optional trigger retains its legal decline path");

  const judgements = await driveCapturedUntil(room, () => {
    const current = safeRuntimeFailureContext(room.roomId).room;
    const hand = playerCards(room.roomId, zhenJiId, "hand_json");
    const discard = roomCards(room.roomId, "discard_json");
    return current.turnSeat === 1 && current.phase === "draw" && current.pendingKind === null
      && hand.some(({ id }) => id === blackOne.id) && hand.some(({ id }) => id === blackTwo.id)
      && discard.some(({ id }) => id === redStop.id);
  }, "ZJ02 Luoshen ends on the first red card before ordinary draw", 8, checkpointTicket.generation);
  const atDraw = safeRuntimeFailureContext(room.roomId).room;
  assert.equal(atDraw.turnEpoch, 1, "the canonical turn-start is advanced exactly once");
  assert.equal(atDraw.phase, "draw");
  assert.equal(playerHp(room.roomId, lordId), lordHpBefore, "the beneficial Luoshen trigger does not harm the living Lord");
  assert.equal(judgements.length, 3, "the real Bot activates exactly three consecutive canonical Luoshen judgements");
  const luoshenRepeatOwners = judgements.map(({ pending, botId, ticket }) => ({
    pendingKind: pending?.kind ?? null,
    pendingEvent: pending?.event ?? null,
    pendingActorSeat: room.botIds.indexOf(pending?.actorId),
    preexistingWorkBotSeat: room.botIds.indexOf(botId),
    generation: ticket.generation,
  }));
  assert.ok(judgements.every(({ pending }) => pending?.kind === "trigger" && pending.event === "turn_start"
    && pending.actorId === zhenJiId),
  `each repeat is decided by the same genuine Zhen Ji Bot: ${JSON.stringify(luoshenRepeatOwners)}`);
  assert.equal(workRows(room.roomId).filter(({ botId, status }) => botId === zhenJiId && status === "consumed").length, 3,
    "the real Zhen Ji actor owns and consumes one distinct Bot Work item for each Luoshen decision");
  assert.equal(playerCards(room.roomId, zhenJiId, "hand_json").some(({ id }) => id === drawOne.id || id === drawTwo.id), false,
    "the red result settles before ordinary draw begins");
  const revealed = roomCards(room.roomId, "log_json").flatMap((entry) => {
    if (typeof entry !== "string" || !entry.startsWith("@card:")) return [];
    try { return [JSON.parse(entry.slice(6))]; } catch { return []; }
  }).filter(({ action, card: revealedCard }) => action === "reveal"
    && [blackOne.id, blackTwo.id, redStop.id].includes(revealedCard?.id));
  assert.deepEqual(revealed.map(({ card: revealedCard }) => revealedCard.id), [blackOne.id, blackTwo.id, redStop.id],
    "the finite known deck is judged once in order with no extra reveal or repeated unchanged revision");
  for (const physical of [blackOne, blackTwo, redStop, drawOne, drawTwo]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);

  const drawTicket = await capturedTicket(room, judgements.at(-1)?.ticket.generation ?? checkpointTicket.generation);
  await runCapturedTicket(room, drawTicket);
  assert.ok(workRows(room.roomId).some(({ botId, status }) => botId === zhenJiId && status === "consumed"),
    "the same genuine turn owner performs the ordinary draw");
  const afterDraw = safeRuntimeFailureContext(room.roomId).room;
  assert.equal(afterDraw.turnSeat, 1);
  assert.equal(afterDraw.turnEpoch, 1);
  assert.equal(afterDraw.phase, "play", "the ordinary draw phase completes once and resumes the Play Phase");
  assert.equal(afterDraw.pendingKind, null);
  const finalHand = playerCards(room.roomId, zhenJiId, "hand_json");
  for (const drawn of [blackOne, blackTwo, drawOne, drawTwo]) assert.ok(finalHand.some(({ id }) => id === drawn.id), `${drawn.id} is held exactly by the acting Hero`);
  await assertControllerCannotReadCards(room, [drawOne, drawTwo], "Luoshen ordinary Draw Phase");
  assert.ok(roomCards(room.roomId, "discard_json").some(({ id }) => id === redStop.id));
  for (const physical of [blackOne, blackTwo, redStop, drawOne, drawTwo]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
  await replayCapturedTicketWithoutMutation(room, judgements[0].ticket, "B4 ZJ02 first Luoshen activation", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "B4 ZJ02 ordinary draw successor");
});

test("LX01 genuine Bots cannot use Steal or Overindulgence against Lu Xun", { timeout: 20_000 }, async () => {
  await pauseQueue();
  for (const kind of ["Steal", "Overindulgence"]) {
    const blockedCard = card(kind, `lx01-blocked-${kind.toLowerCase()}`);
    const luCard = card("Peach", `lx01-lu-hand-${kind.toLowerCase()}`);
    const room = await createRuntimeFixture({ players: [
      { name: "Lord Bot", role: "Lord", hero: "cao-cao", hand: [blockedCard] },
      { name: "Lu Xun Rebel Bot", role: "Rebel", hero: "lu-xun", hand: [luCard] },
      { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", hp: 0, alive: false, hand: [] },
      { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", hp: 0, alive: false, hand: [] },
    ] });
    const actorId = room.botIds[0];
    const luId = room.botIds[1];
    const ticket = await capturedTicket(room);
    const decision = await runCapturedTicket(room, ticket);
    assert.equal(decision.result.kind, "committed_or_stale", JSON.stringify(decision));
    assert.equal(playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === blockedCard.id), true,
      `the canonical Bot decision must retain a Modesty-blocked ${kind}`);
    assert.equal(playerCards(room.roomId, luId, "hand_json").some(({ id }) => id === luCard.id), true,
      `Lu Xun's private card remains untouched by ${kind}`);
    assert.equal(playerCards(room.roomId, luId, "judgement_json").some(({ id }) => id === blockedCard.id), false,
      `Modesty prevents ${kind} from opening an illegal placement`);
    assert.notEqual(pendingState(room)?.kind, "target_card", `${kind} cannot open an illegal target-card continuation`);
    assert.equal(countPhysicalCard(room.roomId, blockedCard.id), 1);
    assert.equal(countPhysicalCard(room.roomId, luCard.id), 1);
    const observer = await state(room.code, room.token);
    assert.equal(observer.status, 200);
    assert.equal(JSON.stringify(observer.data).includes(luCard.id), false, "a non-seated controller cannot read Lu Xun's hand identity");
  }
});

test("LX01 genuine Bots select only an equivalent legal non-Lu Xun target", { timeout: 25_000 }, async () => {
  await pauseQueue();
  for (const kind of ["Steal", "Overindulgence"]) {
    const actionCard = card(kind, `lx01-allowed-${kind.toLowerCase()}`);
    const luCard = card("Peach", `lx01-allowed-lu-card-${kind.toLowerCase()}`);
    const otherCard = card("Dodge", `lx01-allowed-other-card-${kind.toLowerCase()}`);
    const room = await createRuntimeFixture({ players: [
      { name: "Lord Bot", role: "Lord", hero: "cao-cao", hand: [actionCard] },
      { name: "Lu Xun Rebel Bot", role: "Rebel", hero: "lu-xun", hand: [luCard] },
      { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", hp: 0, alive: false, hand: [] },
      { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [otherCard] },
    ] });
    const actorId = room.botIds[0];
    const luId = room.botIds[1];
    const otherId = room.botIds[3];
    const initialTicket = await capturedTicket(room);
    const initialDecision = await runCapturedTicket(room, initialTicket);
    assert.equal(initialDecision.result.kind, "committed_or_stale", JSON.stringify(initialDecision));
    assert.equal(playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === actionCard.id), false,
      `${kind} should be selected against its canonical non-Lu Xun alternative: ${JSON.stringify({
        actor: playerSnapshot(room.roomId, actorId), luXun: playerSnapshot(room.roomId, luId), other: playerSnapshot(room.roomId, otherId),
        pending: pendingState(room), work: workRows(room.roomId), discard: roomCards(room.roomId, "discard_json"),
      })}`);
    const firstPending = pendingState(room);
    const selectedTargetId = firstPending?.targetId
      ?? firstPending?.continuation?.effect?.targetId
      ?? firstPending?.continuation?.effect?.pending?.targetId
      ?? null;
    const selectedAllowedTarget = kind === "Steal"
      ? playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === otherCard.id) || selectedTargetId === otherId
      : playerCards(room.roomId, otherId, "judgement_json").some(({ id }) => id === actionCard.id) || selectedTargetId === otherId;
    assert.equal(selectedAllowedTarget, true, `${kind} must select the legal Renegade target and never Lu Xun: ${JSON.stringify({
      selectedTargetId, expectedOtherId: otherId, pending: firstPending, actor: playerSnapshot(room.roomId, actorId),
      luXun: playerSnapshot(room.roomId, luId), other: playerSnapshot(room.roomId, otherId),
    })}`);
    assert.equal(playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === actionCard.id), false,
      "the selected action crossed the canonical play handler");
    assert.equal(playerCards(room.roomId, luId, "hand_json").some(({ id }) => id === luCard.id), true,
      `${kind} must not select Lu Xun when another equivalent legal target exists`);
    assert.equal(countPhysicalCard(room.roomId, actionCard.id), 1);
    if (kind === "Overindulgence") {
      assert.equal(playerCards(room.roomId, luId, "judgement_json").some(({ id }) => id === actionCard.id), false);
    }
    for (const physical of [actionCard, luCard, otherCard]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
    const publicState = await state(room.code, room.token);
    assert.equal(JSON.stringify(publicState.data).includes(luCard.id), false, "target card identities remain private after canonical resolution");
  }
});

test("LX01 Huang Yueying Wizardry cannot bypass Lu Xun Modesty", { timeout: 15_000 }, async () => {
  const steal = card("Steal", "lx01-wizardry-steal");
  const hiddenLuCard = card("Dodge", "lx01-wizardry-lu-card");
  await pauseQueue();
  const room = await createRuntimeFixture({ players: [
    { name: "Huang Yueying Rebel Bot", role: "Rebel", hero: "huang-yueying", hand: [steal] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [hiddenLuCard] },
    { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", hp: 0, alive: false, hand: [] },
    { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", hp: 0, alive: false, hand: [] },
  ] });
  const ticket = await capturedTicket(room);
  const decision = await runCapturedTicket(room, ticket);
  assert.equal(decision.result.kind, "committed_or_stale", JSON.stringify(decision));
  assert.equal(playerCards(room.roomId, room.botIds[0], "hand_json").some(({ id }) => id === steal.id), true);
  assert.equal(playerCards(room.roomId, room.botIds[1], "hand_json").some(({ id }) => id === hiddenLuCard.id), true);
  assert.notEqual(pendingState(room)?.kind, "target_card", "Wizardry does not create a Modesty-prohibited Steal continuation");
  assert.equal(JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).some((entry) => entry.includes("Cultivation")), false,
    "a blocked Steal never opens Huang Yueying's Stratagem-used trigger");
  assert.equal(countPhysicalCard(room.roomId, steal.id), 1);
  assert.equal(countPhysicalCard(room.roomId, hiddenLuCard.id), 1);
});

test("LX01 genuine Bots may Attack and Dismantle Lu Xun", { timeout: 25_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "lx01-allowed-attack");
  const attackRoom = await createRuntimeFixture({ players: [
    { name: "Rebel Bot", role: "Rebel", hero: "guan-yu", hand: [attack] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [] },
    { name: "Loyalist Bot", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ] });
  const luHp = playerHp(attackRoom.roomId, attackRoom.botIds[1]);
  await driveCapturedUntil(attackRoom, () => playerHp(attackRoom.roomId, attackRoom.botIds[1]) < luHp,
    "LX01 canonical Attack against Lu Xun");
  assert.equal(countPhysicalCard(attackRoom.roomId, attack.id), 1);

  const dismantle = card("Dismantle", "lx01-allowed-dismantle");
  const targetCards = [card("Peach", "lx01-dismantle-peach"), card("Dodge", "lx01-dismantle-dodge")];
  const dismantleRoom = await createRuntimeFixture({ players: [
    { name: "Rebel Bot", role: "Rebel", hero: "guan-yu", hand: [dismantle] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: targetCards },
    { name: "Loyalist Bot", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ] });
  const luId = dismantleRoom.botIds[1];
  await driveCapturedUntil(dismantleRoom, () => playerCards(dismantleRoom.roomId, luId, "hand_json").length === 1
    && roomCards(dismantleRoom.roomId, "discard_json").some(({ id }) => id === dismantle.id),
  "LX01 canonical Dismantle against Lu Xun");
  assert.equal(playerCards(dismantleRoom.roomId, luId, "hand_json").filter(({ id }) => targetCards.some((cardValue) => cardValue.id === id)).length, 1);
  for (const physical of [dismantle, ...targetCards]) assert.equal(countPhysicalCard(dismantleRoom.roomId, physical.id), 1);
});

test("LX02 genuine Bot Dodge opens Lu Xun's private Second Wind and safely resumes Attack", { timeout: 20_000 }, async () => {
  const attack = card("Attack", "lx02-attack");
  const dodge = card("Dodge", "lx02-last-dodge", "♥");
  const knownDraw = card("Peach", "lx02-known-private-draw", "♦");
  const filler = card("Dodge", "lx02-filler", "♠");
  await pauseQueue();
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel Attacker Bot", role: "Rebel", hero: "sun-quan", hand: [attack] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [dodge] },
    { name: "Loyalist Bot", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], deck: [knownDraw, filler], runtimeTest: { testDeliveryBudget: 16 } });
  const attackerId = room.botIds[0];
  const luId = room.botIds[1];
  const initialHp = playerHp(room.roomId, luId);
  const attackTicket = await capturedTicket(room);
  const attackResult = await runCapturedTicket(room, attackTicket);
  assert.equal(attackResult.result.kind, "committed_or_stale", JSON.stringify(attackResult));
  const attackResponse = pendingState(room);
  assert.equal(attackResponse?.kind, "response");
  assert.equal(attackResponse?.actorId, luId);
  assert.equal(attackResponse?.continuation?.kind, "attack");
  const beforeDodgeView = await state(room.code, room.token);
  assert.equal(JSON.stringify(beforeDodgeView.data).includes(dodge.id), false, "a non-seated view cannot inspect Lu Xun's unplayed Dodge");
  assert.equal(JSON.stringify(beforeDodgeView.data).includes(knownDraw.id), false, "the top deck card remains private");

  const responseTicket = await capturedTicket(room, attackTicket.generation);
  assert.equal(pendingBotId(room), luId, "the actual response Work is owned by Lu Xun, not the attacker");
  const responseResult = await runCapturedTicket(room, responseTicket);
  assert.equal(responseResult.result.kind, "committed_or_stale", JSON.stringify(responseResult));
  const handLoss = pendingState(room);
  assert.equal(handLoss?.kind, "trigger");
  assert.equal(handLoss?.event, "hand_lost");
  assert.equal(handLoss?.actorId, luId, "the hand-loss trigger belongs to the player who spent Dodge");
  assert.equal(handLoss?.continuation?.kind, "hand_loss_event");
  assert.equal(handLoss?.continuation?.playerId, luId, "the trigger continuation identifies Lu Xun, not the attacker or observer");
  assert.deepEqual(handLoss.continuation.lostCards.map(({ id }) => id), [dodge.id]);

  const controllerView = await state(room.code, room.token);
  const unapprovedViewerView = await state(room.code, room.token, false, attackerId);
  assert.equal(controllerView.status, 200);
  assert.deepEqual(controllerView.data.currentAction?.triggerOptions ?? [], [], "non-actor projections do not expose Second Wind providers");
  assert.equal(JSON.stringify(controllerView.data).includes(knownDraw.id), false, "the known draw remains private before resolution");
  assert.equal(unapprovedViewerView.status, 403, "a testViewerId cannot impersonate a Bot seat");
  assert.equal(JSON.stringify(unapprovedViewerView.data).includes(knownDraw.id), false);

  const consumedBeforeTrigger = Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`));
  const triggerTicket = await capturedTicket(room, responseTicket.generation);
  assert.equal(pendingBotId(room), luId, "the trigger decision receives its own durable Work revision for Lu Xun");
  const triggerResult = await runCapturedTicket(room, triggerTicket);
  assert.equal(triggerResult.result.kind, "committed_or_stale", JSON.stringify(triggerResult));
  const consumedAfterTrigger = Number(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND status='consumed'`));
  assert.equal(consumedAfterTrigger, consumedBeforeTrigger + 1, "exactly one new Work revision resolves Second Wind");
  assert.deepEqual(playerCards(room.roomId, luId, "hand_json").map(({ id }) => id), [knownDraw.id]);
  assert.equal(playerHp(room.roomId, luId), initialHp, "the canonical Dodge prevents extra Attack damage");
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(room.roomId)}`), "play-struck",
    "the original turn resumes in the legal post-Attack phase after its one Attack was used");
  assert.equal(query(`SELECT turn_seat FROM rooms WHERE id=${quote(room.roomId)}`), "0", "the interrupted Attack resumes the original turn owner");
  assert.equal(pendingState(room), null, "the Attack response and optional continuation settle exactly once");
  assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === attack.id).length, 1);
  assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === dodge.id).length, 1);
  for (const physical of [attack, dodge, knownDraw, filler]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
  const log = JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`));
  assert.equal(log.filter((entry) => entry.includes("blocks the Attack")).length, 1, "the original combat settles once");
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, responseTicket, "LX02 Dodge response", settled);
  await replayCapturedTicketWithoutMutation(room, triggerTicket, "LX02 Second Wind", settled);
  await assertDurableSuccessor(room, "LX02 resumed Attack turn");
});

test("LX02 Lu Xun with two cards does not trigger Second Wind after Dodge", { timeout: 15_000 }, async () => {
  const attack = card("Attack", "lx02-two-card-attack");
  const dodge = card("Dodge", "lx02-two-card-dodge", "♥");
  const remaining = card("Peach", "lx02-two-card-remaining", "♦");
  const knownDraw = card("Dodge", "lx02-two-card-unchanged-top", "♠");
  await pauseQueue();
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel Attacker Bot", role: "Rebel", hero: "sun-quan", hand: [attack] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [dodge, remaining] },
    { name: "Loyalist Bot", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], deck: [knownDraw], runtimeTest: { testDeliveryBudget: 12 } });
  const luId = room.botIds[1];
  const attackTicket = await capturedTicket(room);
  await runCapturedTicket(room, attackTicket);
  const responseTicket = await capturedTicket(room, attackTicket.generation);
  assert.equal(pendingBotId(room), luId);
  await runCapturedTicket(room, responseTicket);
  assert.notEqual(pendingState(room)?.kind, "trigger", "retaining one card prevents a hand_lost trigger");
  assert.deepEqual(playerCards(room.roomId, luId, "hand_json").map(({ id }) => id), [remaining.id]);
  assert.equal(query(`SELECT instr(deck_json, ${quote(knownDraw.id)}) > 0 FROM rooms WHERE id=${quote(room.roomId)}`), "1",
    "Second Wind does not consume the next private draw while a card remains in hand");
  assert.equal(JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).some((entry) => entry.includes("Second Wind")), false);
  assert.equal(countPhysicalCard(room.roomId, attack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, dodge.id), 1);
  assert.equal(countPhysicalCard(room.roomId, remaining.id), 1);
  assert.equal(countPhysicalCard(room.roomId, knownDraw.id), 1);
  await assertDurableSuccessor(room, "LX02 two-card response");
});

test("LX03 Bot Dismantle passes a legal Negation, opens Second Wind for Lu Xun and resumes", { timeout: 20_000 }, async () => {
  const dismantle = card("Dismantle", "lx03-last-card-dismantle");
  const removed = card("Peach", "lx03-last-lu-card", "♦");
  const negation = card("Negation", "lx03-legal-negation", "♣");
  const knownDraw = card("Dodge", "lx03-known-private-draw", "♥");
  const filler = card("Peach", "lx03-filler", "♠");
  await pauseQueue();
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel Dismantle Bot", role: "Rebel", hero: "guan-yu", hand: [dismantle] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [removed] },
    { name: "Loyalist Negation Bot", role: "Loyalist", hero: "simayi", hand: [negation] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ], deck: [knownDraw, filler], runtimeTest: { testDeliveryBudget: 20 } });
  const sourceId = room.botIds[0];
  const luId = room.botIds[1];
  const negationBotId = room.botIds[2];
  const negationBot = playerSnapshot(room.roomId, negationBotId);
  assert.equal(canRespondWithNegation({ hand: negationBot.hand, equipment: Object.values(negationBot.equipment),
    hero: negationBot.hero, role: negationBot.role, playerId: negationBotId },
  { kind: "negate", sourceId, targetId: luId }), true, "the eligible Bot's physical Negation is genuinely offered by canonical rules");

  const toTrigger = await driveCapturedUntil(room, () => pendingState(room)?.kind === "trigger"
    && pendingState(room)?.event === "hand_lost", "LX03 last-card Dismantle through Negation/pass", 12);
  assert.ok(toTrigger.some(({ pending, botId }) => pending?.kind === "negation_window" && botId === negationBotId),
  `the genuine Negation-capable Bot owns and passes its canonical response decision: ${JSON.stringify(toTrigger.map(({ pending, botId, ticket }) => ({
    kind: pending?.kind ?? null, actorId: pending?.actorId ?? null, continuation: pending?.continuation?.kind ?? null, botId,
    generation: ticket.generation,
  })))}`);
  const handLoss = pendingState(room);
  assert.equal(handLoss.actorId, luId, "Dismantle's hand_lost event belongs to Lu Xun");
  assert.equal(handLoss.continuation.playerId, luId);
  assert.deepEqual(handLoss.continuation.lostCards.map(({ id }) => id), [removed.id]);
  assert.equal(playerCards(room.roomId, negationBotId, "hand_json").some(({ id }) => id === negation.id), true,
    "passing the optional Negation does not consume it");
  assert.equal(playerCards(room.roomId, luId, "hand_json").length, 0);
  assert.equal(countPhysicalCard(room.roomId, removed.id), 1);

  const triggerTicket = await capturedTicket(room, toTrigger.at(-1)?.ticket.generation ?? 0);
  assert.equal(pendingBotId(room), luId);
  const triggerResult = await runCapturedTicket(room, triggerTicket);
  assert.equal(triggerResult.result.kind, "committed_or_stale", JSON.stringify(triggerResult));
  assert.deepEqual(playerCards(room.roomId, luId, "hand_json").map(({ id }) => id), [knownDraw.id]);
  assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === removed.id).length, 1);
  assert.equal(roomCards(room.roomId, "discard_json").filter(({ id }) => id === dismantle.id).length, 1);
  assert.equal(query(`SELECT phase FROM rooms WHERE id=${quote(room.roomId)}`), "play");
  assert.equal(query(`SELECT turn_seat FROM rooms WHERE id=${quote(room.roomId)}`), "0");
  assert.equal(pendingState(room), null, "the original Dismantle turn continuation resumes after Second Wind");
  for (const physical of [dismantle, removed, negation, knownDraw, filler]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
  const targetCardTicket = toTrigger.find(({ pending }) => pending?.kind === "target_card")?.ticket;
  assert.ok(targetCardTicket, "the canonical opaque target_card choice was delivered through Queue");
  const settled = canonicalRuntimeSnapshot(room);
  await replayCapturedTicketWithoutMutation(room, targetCardTicket, "LX03 target_card", settled);
  await replayCapturedTicketWithoutMutation(room, triggerTicket, "LX03 Second Wind", settled);
  await assertDurableSuccessor(room, "LX03 resumed Dismantle turn");
});

test("LX03 Dismantle from an empty Lu Xun hand does not invent a hand-loss trigger", { timeout: 15_000 }, async () => {
  const dismantle = card("Dismantle", "lx03-empty-hand-dismantle");
  const equipment = card("ZhugeCrossbow", "lx03-empty-hand-equipment", "♣");
  await pauseQueue();
  const room = await createRuntimeFixture({ players: [
    { name: "Rebel Dismantle Bot", role: "Rebel", hero: "guan-yu", hand: [dismantle] },
    { name: "Lu Xun Lord Bot", role: "Lord", hero: "lu-xun", hand: [], equipment: { weapon: equipment } },
    { name: "Loyalist Bot", role: "Loyalist", hero: "simayi", hand: [] },
    { name: "Renegade Bot", role: "Renegade", hero: "xiahou-dun", hand: [] },
  ] });
  const luId = room.botIds[1];
  const executed = await driveCapturedUntil(room, () => !playerCards(room.roomId, luId, "equipment_json").weapon
    && roomCards(room.roomId, "discard_json").some(({ id }) => id === equipment.id)
    && pendingState(room) === null, "LX03 empty-hand Dismantle", 10);
  assert.equal(executed.some(({ pending }) => pending?.kind === "trigger" && pending.event === "hand_lost"), false,
    "an initially empty hand cannot synthesize a hand-loss event");
  assert.equal(JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).some((entry) => entry.includes("Second Wind")), false);
  assert.equal(playerCards(room.roomId, luId, "hand_json").length, 0);
  for (const physical of [dismantle, equipment]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1);
  await assertDurableSuccessor(room, "LX03 empty-hand continuation");
});

test("HY01 a genuine Huang Yueying Bot resolves DrawTwo and Cultivation once through durable Queue tickets", { timeout: 20_000 }, async () => {
  const stratagem = card("DrawTwo", "hy01-draw-two");
  const cultivationDraw = card("Dodge", "hy01-cultivation-draw", "♥");
  const normalDrawOne = card("Peach", "hy01-draw-two-first", "♦");
  const normalDrawTwo = card("Dodge", "hy01-draw-two-second", "♣");
  const filler = card("Dodge", "hy01-draw-two-filler", "♠");
  await pauseQueue();
  {
    const room = await createRuntimeFixture({
      players: [
        { name: "Huang Yueying Rebel", role: "Rebel", hero: "huang-yueying", hp: 4, maxHp: 4, hand: [stratagem] },
        { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
        { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
        { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
      ],
      deck: [cultivationDraw, normalDrawOne, normalDrawTwo, filler],
      runtimeTest: { testDeliveryBudget: 16 },
    });
    const actorId = room.botIds[0];
    const initialTicket = await capturedTicket(room);
    const first = await runCapturedTicket(room, initialTicket);
    assert.equal(first.result.kind, "committed_or_stale", JSON.stringify(first));
    assert.equal(pendingState(room)?.kind, "trigger", "the canonical Stratagem-used trigger precedes its continuation");
    assert.equal(pendingState(room)?.event, "stratagem_used");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(room.roomId)} AND bot_id=${quote(actorId)} AND status='consumed'`), "1");

    const beforeReplay = canonicalRuntimeSnapshot(room);
    const replay = await runtimeControl("run-ticket", room, { ticket: initialTicket });
    assert.ok(["covered", "stale"].includes(replay.claim.disposition), JSON.stringify(replay));
    assert.equal(canonicalRuntimeSnapshot(room), beforeReplay, "replaying the original Queue ticket cannot repeat the committed Stratagem");

    let generation = initialTicket.generation;
    const expectedDraws = [cultivationDraw, normalDrawOne, normalDrawTwo];
    let settled = false;
    for (let delivery = 0; delivery < 12; delivery += 1) {
      if (expectedDraws.every(({ id }) => playerCards(room.roomId, actorId, "hand_json").some((held) => held.id === id))) {
        settled = true;
        break;
      }
      const ticket = await capturedTicket(room, generation);
      generation = ticket.generation;
      const next = await runCapturedTicket(room, ticket);
      assert.equal(next.result.kind, "committed_or_stale", JSON.stringify(next));
    }

    assert.ok(settled || expectedDraws.every(({ id }) => playerCards(room.roomId, actorId, "hand_json").some((held) => held.id === id)),
      "Cultivation draws one card and DrawTwo resumes to draw two more");
    assert.equal(query(`SELECT COUNT(*) FROM rooms,json_each(rooms.discard_json) WHERE rooms.id=${quote(room.roomId)} AND json_extract(value,'$.id')=${quote(stratagem.id)}`), "1");
    assert.equal(JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).filter((entry) => entry.includes("uses Cultivation")).length, 1);
    for (const physical of [stratagem, ...expectedDraws, filler]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains in exactly one physical zone`);
    await assertDurableSuccessor(room, "Huang Yueying DrawTwo");

    const publicState = await state(room.code, room.token);
    assert.equal(publicState.status, 200);
    const serialized = JSON.stringify(publicState.data);
    for (const hidden of expectedDraws) assert.equal(serialized.includes(hidden.id), false, `non-seated observer cannot read ${hidden.id}`);
  }
});

test("HY02 Wizardry Bot resolves a distance-two Steal through opaque target_card after a legal Negation window", { timeout: 20_000 }, async () => {
  const steal = card("Steal", "hy02-wizardry-steal");
  const targetDodge = card("Dodge", "hy02-target-hidden-dodge", "♥");
  const targetNegation = card("Negation", "hy02-target-negation", "♣");
  const cultivationDraw = card("Peach", "hy02-cultivation-draw", "♦");
  const filler = card("Dodge", "hy02-filler", "♠");
  await pauseQueue();
  {
    const room = await createRuntimeFixture({
      players: [
        { name: "Huang Yueying Loyalist", role: "Loyalist", hero: "huang-yueying", hand: [steal] },
        { name: "Lord", role: "Lord", hero: "cao-cao", hand: [targetNegation] },
        { name: "Rebel", role: "Rebel", hero: "simayi", hand: [targetDodge] },
        { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
      ],
      deck: [cultivationDraw, filler],
      runtimeTest: { testDeliveryBudget: 20 },
    });
    const actorId = room.botIds[0];
    const negationBotId = room.botIds[1];
    const targetId = room.botIds[2];
    let ticket = await capturedTicket(room);
    let generation = ticket.generation;
    let sawLegalNegation = false;
    let sawNegationBotDecision = false;
    let stoleTargetCard = false;
    const responseTrace = [];

    const play = await runCapturedTicket(room, ticket);
    assert.equal(play.result.kind, "committed_or_stale", JSON.stringify(play));
    assert.equal(pendingState(room)?.kind, "trigger", "the Bot's canonical Stratagem use opens Cultivation before Negation");

    for (let delivery = 0; delivery < 12; delivery += 1) {
      const pending = pendingState(room);
      if (pending?.kind === "target_card") {
        const publicState = await state(room.code, room.token);
        assert.equal(publicState.status, 200);
        const publicJson = JSON.stringify(publicState.data);
        assert.equal(publicState.data.currentAction.targetCardSelection, undefined,
          "the non-seated Test Mode controller cannot read the acting Bot's opaque target-card keys");
        assert.equal(publicJson.includes(targetDodge.id), false, "the public target-card projection does not disclose the hidden card identity");
        assert.equal(publicJson.includes(targetNegation.id), false, "the public target-card projection does not disclose a response card identity");
      }

      if (!sawLegalNegation) {
        if (pending?.kind === "negation_window") {
          assert.equal(pending.continuation.effectTargetId, targetId,
            "role-safe candidate selection cannot retarget the Loyalist's Steal onto the Lord");
          assert.equal(pending.continuation.effect.kind, "steal");
          const target = playerSnapshot(room.roomId, targetId);
          assert.ok(target?.alive);
          assert.ok(pending.seatOrderPlayerIds.includes(targetId), "the live Bot is in the canonical Negation response order");
          const responder = playerSnapshot(room.roomId, negationBotId);
          assert.ok(responder?.alive);
          assert.ok(pending.seatOrderPlayerIds.includes(negationBotId), "the eligible Bot is in the canonical Negation response order");
          assert.ok(responder.hand.some(({ id }) => id === targetNegation.id));
          const eligible = canRespondWithNegation({
            hand: responder.hand,
            equipment: Object.values(responder.equipment),
            hero: responder.hero,
            role: responder.role,
            playerId: negationBotId,
          }, { kind: "negate", sourceId: actorId, targetId });
          assert.equal(eligible, true, "the canonical response provider exposes this Bot's physical Negation card");
          sawLegalNegation = true;
          responseTrace.push({ pendingKind: pending.kind, windowIncludesTarget: true, scheduledBot: pendingBotId(room), negationBotId, eligible });
        }
      }

      const scheduledBot = pendingBotId(room);
      ticket = await capturedTicket(room, generation);
      generation = ticket.generation;
      const next = await runCapturedTicket(room, ticket);
      assert.equal(next.result.kind, "committed_or_stale", JSON.stringify(next));
      if (pending?.kind === "negation_window" && scheduledBot === negationBotId) {
        sawNegationBotDecision = true;
        responseTrace.push({ pendingKind: pending.kind, botDecision: next.result.kind, botId: scheduledBot });
      }
      if (playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === targetDodge.id)) {
        stoleTargetCard = true;
        break;
      }
    }

    assert.equal(sawLegalNegation, true, `the canonical response window exposes the target Bot's legal Negation: ${JSON.stringify(responseTrace)}`);
    assert.equal(sawNegationBotDecision, true, `the genuine Queue consumer processes a Bot with an authoritative Negation: ${JSON.stringify(responseTrace)}`);
    assert.equal(stoleTargetCard, true, "Wizardry permits this Stratagem at distance two and the real Bot completes target_card");
    assert.equal(playerCards(room.roomId, targetId, "hand_json").some(({ id }) => id === targetDodge.id), false);
    assert.equal(playerCards(room.roomId, negationBotId, "hand_json").some(({ id }) => id === targetNegation.id), true,
      "the non-target Bot declines the optional Negation; the card remains in its original zone until Steal resolves");
    assert.equal(countPhysicalCard(room.roomId, steal.id), 1);
    assert.equal(countPhysicalCard(room.roomId, targetDodge.id), 1);
    assert.equal(countPhysicalCard(room.roomId, targetNegation.id), 1);
    assert.equal(countPhysicalCard(room.roomId, cultivationDraw.id), 1);
    assert.equal(playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === cultivationDraw.id), true,
      "Cultivation resumes once and draws privately before the Negation/Steal continuation");
    assert.equal(JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`)).filter((entry) => entry.includes("uses Cultivation")).length, 1);
    await assertDurableSuccessor(room, "Huang Yueying distance-two Steal");
    const publicState = await state(room.code, room.token);
    const publicJson = JSON.stringify(publicState.data);
    for (const hidden of [targetDodge, targetNegation, cultivationDraw]) {
      assert.equal(publicJson.includes(hidden.id), false, `non-seated observer cannot read ${hidden.id}`);
    }
  }
});

test("HY02 an ordinary Bot cannot Steal a distance-two target", { timeout: 12_000 }, async () => {
  const steal = card("Steal", "hy02-ordinary-steal");
  const targetCard = card("Dodge", "hy02-ordinary-target", "♥");
  await pauseQueue();
  {
    const room = await createRuntimeFixture({
      players: [
        { name: "Ordinary Rebel", role: "Rebel", hero: "xiahou-dun", hand: [steal] },
        { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
        { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [targetCard] },
        { name: "Renegade", role: "Renegade", hero: "zhao-yun", hand: [] },
      ],
      runtimeTest: { testDeliveryBudget: 4 },
    });
    const actorId = room.botIds[0];
    const ticket = await capturedTicket(room);
    const result = await runCapturedTicket(room, ticket);
    assert.equal(result.result.kind, "committed_or_stale", JSON.stringify(result));
    assert.equal(workRows(room.roomId).filter((row) => row.botId === actorId && row.status === "consumed").length, 1);
    assert.equal(playerCards(room.roomId, actorId, "hand_json").some(({ id }) => id === steal.id), true,
      "the ordinary Bot's out-of-range Stratagem remains in its hand");
    assert.equal(playerCards(room.roomId, room.botIds[2], "hand_json").some(({ id }) => id === targetCard.id), true);
    assert.equal(countPhysicalCard(room.roomId, steal.id), 1);
    assert.equal(countPhysicalCard(room.roomId, targetCard.id), 1);
    assert.notEqual(pendingState(room)?.kind, "target_card");
  }
});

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
  const selected = await waitFor(room, startedAt, (view) => {
    const actorCommitted = workRows(room.roomId).some((row) => row.botId === room.botIds[0] && row.status === "consumed");
    const cardStillHeld = playerCards(room.roomId, room.botIds[0], "hand_json").some(({ id }) => id === harvest.id);
    if (actorCommitted && cardStillHeld) assert.fail("Bumper Harvest was not chosen from the actor's legal hand after its first canonical decision");
    const choicesCommitted = revealed.every(({ id }) => query("SELECT COUNT(*) FROM players WHERE room_id=" + quote(room.roomId)
      + " AND instr(hand_json, " + quote(id) + ") > 0") === "1");
    const pendingCleared = query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "";
    return choicesCommitted && (pendingCleared || view.canonicalObligationKind === "harvest_settlement"
      && Number.isSafeInteger(view.canonicalDueAt) && view.runtime?.state === "scheduled"
      && view.runtime.dueAt === view.canonicalDueAt);
  }, "Bot Bumper Harvest choices", undefined, 4_000);
  if (selected.canonicalObligationKind === "harvest_settlement") {
    await waitFor(room, selected.canonicalDueAt, () => Date.now() >= selected.canonicalDueAt
      && query("SELECT pending_json FROM rooms WHERE id=" + quote(room.roomId)) === "",
    "Bot Bumper Harvest settlement", undefined, 4_000);
  }
  await runtimeControl("hold-room", room);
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

function botRuntimeRoomState(room) {
  const encoded = query(`SELECT json_object('phase',phase,'status',status,'turnSeat',turn_seat,'turnEpoch',turn_epoch,'skillState',skill_state_json)
    FROM rooms WHERE id=${quote(room.roomId)}`);
  const value = JSON.parse(encoded);
  value.skillState = JSON.parse(value.skillState || "{}");
  return value;
}

function botRuntimeLog(room) {
  return JSON.parse(query(`SELECT log_json FROM rooms WHERE id=${quote(room.roomId)}`) || "[]");
}

async function assertControllerCannotReadCards(room, hiddenCards, label) {
  const projected = await state(room.code, room.token);
  assert.equal(projected.status, 200, `${label}: non-seated Test Mode controller can observe the public game`);
  const serialized = JSON.stringify(projected.data);
  for (const hidden of hiddenCards) assert.equal(serialized.includes(hidden.id), false, `${label}: hidden ${hidden.id} is absent from the public projection`);
}

test("B2 XU01 genuine Queue applies Bared Bodied once and scopes its bonus to Xu Zhu's turn", { timeout: 45_000 }, async () => {
  await pauseQueue();
  const xuAttack = card("Attack", "b2-xu-positive-attack");
  const lordAttack = card("Attack", "b2-xu-later-lord-attack");
  const firstXuDraw = card("Peach", "b2-xu-first-draw");
  const laterDraws = [
    card("Peach", "b2-xu-lord-draw-1"), card("Peach", "b2-xu-lord-draw-2"),
    card("Attack", "b2-xu-next-turn-attack"), card("Peach", "b2-xu-next-turn-draw"),
  ];
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hp: 5, maxHp: 5, hand: [lordAttack] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hp: 0, maxHp: 4, alive: false, hand: [] },
      { name: "Xu Zhu Rebel", role: "Rebel", hero: "xu-chu", hand: [xuAttack] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false, hand: [] },
    ],
    deck: [firstXuDraw, ...laterDraws],
    turnSeat: 2,
    phase: "draw",
    runtimeTest: { testDeliveryBudget: 64 },
  });
  const xuId = room.botIds[2];
  const lordId = room.botIds[0];

  const openingTicket = await capturedTicket(room);
  await runCapturedTicket(room, openingTicket);
  assert.equal(pendingState(room)?.kind, "trigger", "the real Draw Phase opens the optional Bared Bodied trigger");
  assert.equal(pendingState(room)?.event, "draw_phase");
  assert.equal(pendingState(room)?.actorId, xuId);

  let generation = openingTicket.generation;
  const drawSteps = await driveCapturedUntil(room, () => botRuntimeRoomState(room).phase === "play"
    && botRuntimeRoomState(room).skillState.baredBodiedActive === true
    && playerCards(room.roomId, xuId, "hand_json").some(({ id }) => id === firstXuDraw.id),
  "Xu Zhu's beneficial Bared Bodied draw", 10, generation);
  generation = drawSteps.at(-1)?.ticket.generation ?? generation;
  assert.equal(botRuntimeRoomState(room).skillState.turnPlayerId, xuId);
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Bared Bodied")).length, 1);
  assert.equal(countPhysicalCard(room.roomId, firstXuDraw.id), 1);
  await assertControllerCannotReadCards(room, [firstXuDraw], "Bared Bodied draw");

  const xuAttackSteps = await driveCapturedUntil(room, () => playerHp(room.roomId, lordId) === 3,
  "Xu Zhu's actual +1 Attack damage", 16, generation);
  generation = xuAttackSteps.at(-1)?.ticket.generation ?? generation;
  assert.equal(playerHp(room.roomId, lordId), 3, "a successful Attack deals base 1 plus Bared Bodied's 1 damage");
  assert.equal(countPhysicalCard(room.roomId, xuAttack.id), 1);
  assert.ok(xuAttackSteps.length > 0);
  await replayCapturedTicketWithoutMutation(room, xuAttackSteps.at(-1).ticket, "Bared Bodied Attack", canonicalRuntimeSnapshot(room));

  const lordAttackSteps = await driveCapturedUntil(room, () => playerHp(room.roomId, xuId) === 3,
    "later Lord Attack remains base damage", 20, generation);
  generation = lordAttackSteps.at(-1)?.ticket.generation ?? generation;
  assert.equal(playerHp(room.roomId, xuId), 3, "a later player's Attack does not inherit Xu Zhu's bonus");
  assert.equal(countPhysicalCard(room.roomId, lordAttack.id), 1);

  const xuNextTurn = await driveCapturedUntil(room, () => {
    const current = botRuntimeRoomState(room);
    return current.turnSeat === 2 && current.phase === "draw" && current.turnEpoch >= 2;
  }, "Xu Zhu's next turn begins", 24, generation);
  generation = xuNextTurn.at(-1)?.ticket.generation ?? generation;
  assert.notEqual(botRuntimeRoomState(room).skillState.baredBodiedActive, true, "the prior turn's modifier is cleared at the next turn start");

  const nextDrawOpening = await capturedTicket(room, generation);
  await runCapturedTicket(room, nextDrawOpening);
  generation = nextDrawOpening.generation;
  assert.equal(pendingState(room)?.kind, "trigger");
  assert.equal(pendingState(room)?.event, "draw_phase");
  const nextDrawSteps = await driveCapturedUntil(room, () => botRuntimeRoomState(room).phase === "play"
    && playerCards(room.roomId, xuId, "hand_json").some(({ id }) => id === laterDraws[2].id),
  "Xu Zhu declines without an Attack or Duel in hand and draws two", 10, generation);
  generation = nextDrawSteps.at(-1)?.ticket.generation ?? generation;
  assert.ok(playerCards(room.roomId, xuId, "hand_json").some(({ id }) => id === laterDraws[3].id));
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Bared Bodied")).length, 1,
    "the next-turn trigger is declined because no Attack or Duel was held at its opening");
  await assertControllerCannotReadCards(room, [laterDraws[2], laterDraws[3]], "next-turn normal draw");
  const lordHpBeforeNextXuAttack = playerHp(room.roomId, lordId);
  const nextTurnAttackSteps = await driveCapturedUntil(room, () => playerHp(room.roomId, lordId) === lordHpBeforeNextXuAttack - 1,
  "Xu Zhu's next-turn Attack receives no stale bonus", 8, generation);
  generation = nextTurnAttackSteps.at(-1)?.ticket.generation ?? generation;
  assert.equal(playerHp(room.roomId, lordId), lordHpBeforeNextXuAttack - 1, "the next-turn Attack deals only base 1 damage");
  for (const physical of [xuAttack, lordAttack, firstXuDraw, ...laterDraws]) {
    assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains in exactly one physical zone`);
  }
  await assertDurableSuccessor(room, "Xu Zhu's next-turn Attack");
});

test("B2 XU01 genuine Queue declines Bared Bodied without an existing Attack or Duel and draws normally", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const startingDodge = card("Dodge", "b2-xu-negative-starting-dodge");
  const drawnAttack = card("Attack", "b2-xu-negative-drawn-attack");
  const secondDraw = card("Peach", "b2-xu-negative-second-draw");
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Xu Zhu Loyalist", role: "Loyalist", hero: "xu-chu", hand: [startingDodge] },
      { name: "Rebel", role: "Rebel", hero: "gongsun-zan", hp: 3, maxHp: 4, hand: [] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false, hand: [] },
    ],
    deck: [drawnAttack, secondDraw, card("Dodge", "b2-xu-negative-filler")],
    turnSeat: 1,
    phase: "draw",
    runtimeTest: { testDeliveryBudget: 16 },
  });
  const xuId = room.botIds[1];
  const rebelId = room.botIds[2];
  const opening = await capturedTicket(room);
  await runCapturedTicket(room, opening);
  assert.equal(pendingState(room)?.kind, "trigger");
  assert.equal(pendingState(room)?.event, "draw_phase");
  const attackSteps = await driveCapturedUntil(room, () => playerHp(room.roomId, rebelId) === 2
    && roomCards(room.roomId, "discard_json").some(({ id }) => id === drawnAttack.id),
  "declined Bared Bodied leaves the normal Attack at base damage", 12, opening.generation);
  assert.equal(playerHp(room.roomId, rebelId), 2, "no bonus applies to an Attack drawn after the optional trigger window");
  assert.equal(botRuntimeRoomState(room).skillState.baredBodiedActive, undefined);
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Bared Bodied")).length, 0);
  assert.ok(playerCards(room.roomId, xuId, "hand_json").some(({ id }) => id === secondDraw.id), "the normal Draw Phase consumes two cards");
  assert.equal(countPhysicalCard(room.roomId, drawnAttack.id), 1);
  assert.equal(countPhysicalCard(room.roomId, secondDraw.id), 1);
  await assertControllerCannotReadCards(room, [secondDraw], "declined Bared Bodied normal draw");
  await replayCapturedTicketWithoutMutation(room, attackSteps.at(-1).ticket, "declined Bared Bodied Attack", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "declined Bared Bodied");
});

test("B2 XU01 canonical handlers let a legal Dodge prevent Bared Bodied damage", { timeout: 20_000 }, async () => {
  const xuAttack = card("Attack", "b2-xu-dodged-attack");
  const targetDodge = card("Dodge", "b2-xu-target-dodge");
  const firstXuDraw = card("Peach", "b2-xu-dodge-draw");
  const game = await seedPlayingGame({
    testController: true,
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hp: 1, maxHp: 5, hand: [targetDodge] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hp: 0, maxHp: 4, alive: false, hand: [] },
      { name: "Xu Zhu Rebel", role: "Rebel", hero: "xu-chu", hand: [xuAttack] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false, hand: [] },
    ],
    deck: [firstXuDraw, card("Peach", "b2-xu-dodge-filler")],
    turnSeat: 2,
    phase: "draw",
  });
  const xu = game.fixture.players[2];
  const lord = game.fixture.players[0];
  const draw = await request("draw", { code: game.code, token: game.members[2].token });
  assert.equal(draw.status, 200, JSON.stringify(draw.data));
  const offered = await state(game.code, game.members[2].token);
  assert.equal(offered.data.currentAction.kind, "trigger");
  assert.equal(offered.data.currentAction.actorId, xu.id);
  assert.ok(offered.data.currentAction.triggerOptions.some((option) => option.effectId === "xu_chu_bared_bodied"));
  const invoked = await request("trigger", { code: game.code, token: game.members[2].token, providerId: "xu_chu_bared_bodied" });
  assert.equal(invoked.status, 200, JSON.stringify(invoked.data));
  assert.deepEqual(JSON.parse(query(`SELECT skill_state_json FROM rooms WHERE code=${quote(game.code)}`)),
    { turnPlayerId: xu.id, baredBodiedActive: true });
  assert.equal(invoked.data.room.deckCount, 1, "Bared Bodied replaces one of the two normal draws");
  assert.equal(playerCards(game.fixture.roomId, xu.id, "hand_json").length, 2);

  const attack = await request("play_card", { code: game.code, token: game.members[2].token, cardId: xuAttack.id, targetId: lord.id });
  assert.equal(attack.status, 200, JSON.stringify(attack.data));
  const response = await state(game.code, game.members[0].token);
  assert.equal(response.data.currentAction.kind, "response");
  assert.equal(response.data.currentAction.actorId, lord.id);
  assert.equal(response.data.currentAction.requirement, "dodge");
  assert.ok(response.data.currentAction.options.some((option) => option.providerId === "card"
    && option.selection?.eligibleCardIds.includes(targetDodge.id)));
  const dodged = await request("respond", { code: game.code, token: game.members[0].token, providerId: "card", cardId: targetDodge.id });
  assert.equal(dodged.status, 200, JSON.stringify(dodged.data));
  assert.equal(dodged.data.room.players.find((player) => player.id === lord.id).hp, 1,
    "the canonical Dodge response prevents both base and Bared Bodied bonus damage");
  assert.equal(countPhysicalCard(game.fixture.roomId, xuAttack.id), 1);
  assert.equal(countPhysicalCard(game.fixture.roomId, targetDodge.id), 1);
  assert.equal(countPhysicalCard(game.fixture.roomId, firstXuDraw.id), 1);
  assert.equal(query(`SELECT json_array_length(hand_json) FROM players WHERE id=${quote(lord.id)}`), "0");
});

test("B2 XU01 genuine Queue applies Bared Bodied bonus to a successful Duel", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const xuDuel = card("Duel", "b2-xu-duel-positive");
  const firstXuDraw = card("Peach", "b2-xu-duel-draw");
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hp: 5, maxHp: 5, hand: [] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hp: 0, maxHp: 4, alive: false, hand: [] },
      { name: "Xu Zhu Rebel", role: "Rebel", hero: "xu-chu", hand: [xuDuel] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false, hand: [] },
    ],
    deck: [firstXuDraw],
    turnSeat: 2,
    phase: "draw",
    runtimeTest: { testDeliveryBudget: 16 },
  });
  const xuId = room.botIds[2];
  const lordId = room.botIds[0];
  const opening = await capturedTicket(room);
  await runCapturedTicket(room, opening);
  assert.equal(pendingState(room)?.kind, "trigger");
  assert.equal(pendingState(room)?.event, "draw_phase");
  const duelSteps = await driveCapturedUntil(room, () => playerHp(room.roomId, lordId) === 3,
    "Xu Zhu's Bared Bodied Duel deals base 1 plus 1 damage", 12, opening.generation);
  assert.equal(playerHp(room.roomId, lordId), 3);
  assert.equal(botRuntimeRoomState(room).skillState.turnPlayerId, xuId);
  assert.equal(botRuntimeRoomState(room).skillState.baredBodiedActive, true);
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Bared Bodied")).length, 1);
  assert.equal(countPhysicalCard(room.roomId, xuDuel.id), 1);
  assert.equal(countPhysicalCard(room.roomId, firstXuDraw.id), 1);
  await assertControllerCannotReadCards(room, [firstXuDraw], "Bared Bodied Duel draw");
  await replayCapturedTicketWithoutMutation(room, duelSteps.at(-1).ticket, "Bared Bodied Duel", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "Bared Bodied Duel");
});

test("B2 LM01 genuine Queue uses Composure after a turn without Attack and preserves the full hand", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const hand = [
    card("Peach", "b2-lm-composure-peach-1"), card("Peach", "b2-lm-composure-peach-2"),
    card("Dodge", "b2-lm-composure-dodge-1"), card("Dodge", "b2-lm-composure-dodge-2"),
    card("Peach", "b2-lm-composure-peach-3"), card("Dodge", "b2-lm-composure-dodge-3"),
  ];
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Lv Meng Loyalist", role: "Loyalist", hero: "lü-meng", hand },
      { name: "Rebel", role: "Rebel", hero: "gongsun-zan", hand: [] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hand: [] },
    ],
    deck: [card("Dodge", "b2-lm-composure-next-draw-1"), card("Peach", "b2-lm-composure-next-draw-2")],
    turnSeat: 1,
    phase: "play",
    runtimeTest: { testDeliveryBudget: 16 },
  });
  const actorId = room.botIds[1];
  const first = await capturedTicket(room);
  await runCapturedTicket(room, first);
  assert.equal(pendingState(room)?.kind, "trigger");
  assert.equal(pendingState(room)?.event, "discard_phase");
  assert.equal(pendingState(room)?.actorId, actorId);
  const composureTicket = await capturedTicket(room, first.generation);
  await runCapturedTicket(room, composureTicket);
  await driveCapturedUntil(room, () => botRuntimeRoomState(room).turnSeat === 2
    && botRuntimeRoomState(room).turnEpoch === 1,
  "Composure skips discard and advances the turn once", 8, composureTicket.generation);
  assert.equal(botRuntimeRoomState(room).turnSeat, 2);
  assert.equal(botRuntimeRoomState(room).turnEpoch, 1, "one Composure resolution performs exactly one turn handoff");
  assert.deepEqual(playerCards(room.roomId, actorId, "hand_json").map(({ id }) => id).sort(), hand.map(({ id }) => id).sort(),
    "the complete over-limit hand is retained");
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Composure")).length, 1);
  assert.equal(roomCards(room.roomId, "discard_json").some(({ id }) => hand.some((held) => held.id === id)), false);
  for (const physical of hand) assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains conserved`);
  await assertControllerCannotReadCards(room, hand, "Composure-preserved hand");
  await replayCapturedTicketWithoutMutation(room, composureTicket, "Composure trigger", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "Composure skip");
});

test("B2 LM01 genuine Queue does not offer Composure after a real Attack and discards the exact excess", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const attack = card("Attack", "b2-lm-attack-used");
  const filler = Array.from({ length: 5 }, (_, index) => card("Dodge", `b2-lm-attack-used-dodge-${index + 1}`));
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hp: 0, maxHp: 4, alive: false, hand: [] },
      { name: "Lv Meng Rebel", role: "Rebel", hero: "lü-meng", hand: [attack, ...filler] },
      { name: "Renegade", role: "Renegade", hero: "gongsun-zan", hp: 0, maxHp: 4, alive: false, hand: [] },
    ],
    deck: [card("Peach", "b2-lm-attack-next-draw-1"), card("Dodge", "b2-lm-attack-next-draw-2")],
    turnSeat: 2,
    phase: "play",
    runtimeTest: { testDeliveryBudget: 16 },
  });
  const actorId = room.botIds[2];
  const lordId = room.botIds[0];
  const steps = await driveCapturedUntil(room, () => botRuntimeRoomState(room).phase === "resolving"
    && pendingState(room)?.kind === "discard_turn_handoff",
  "Attack use proceeds to exact discard and its canonical public handoff", 12, 0);
  assert.equal(playerHp(room.roomId, lordId), 4, "the genuine Attack resolves before discard");
  assert.equal(playerCards(room.roomId, actorId, "hand_json").length, 4, "one excess Dodge is discarded after the Attack was consumed");
  assert.equal(botRuntimeRoomState(room).turnSeat, 0, "the next seat is recorded once without exposing it before the public handoff");
  assert.equal(botRuntimeRoomState(room).turnEpoch, 0, "the next turn cannot start before the canonical discard handoff deadline");
  assert.deepEqual(pendingState(room), {
    kind: "discard_turn_handoff", version: 1, state: "waiting", eventId: pendingState(room).eventId,
    actorId, cardCount: 1, nextTurnSeat: 0, deadline: pendingState(room).deadline,
  });
  assert.ok(pendingState(room).deadline >= Date.now(), "the genuine public discard handoff has a future canonical deadline");
  const discard = roomCards(room.roomId, "discard_json");
  assert.equal(discard.filter(({ id }) => filler.some((physical) => physical.id === id)).length, 1);
  assert.equal(botRuntimeLog(room).some((entry) => entry.includes("Composure")), false, "Attack use prevents Composure from being offered or invoked");
  assert.equal(steps.some(({ pending }) => pending?.kind === "trigger" && pending.event === "discard_phase"), false);
  for (const physical of [attack, ...filler]) assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains conserved`);
  await assertControllerCannotReadCards(room, playerCards(room.roomId, actorId, "hand_json"), "post-Attack retained hand");
  await replayCapturedTicketWithoutMutation(room, steps.at(-1).ticket, "Attack-use discard handoff", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "Attack-use discard");
});

test("B3 ZY01 genuine Queue invokes Heroic once and draws exactly three normal cards", { timeout: 20_000 }, async () => {
  await pauseQueue();
  const draws = [card("Dodge", "b3-yingzi-draw-1"), card("Peach", "b3-yingzi-draw-2"), card("Dodge", "b3-yingzi-draw-3")];
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Zhou Yu Loyalist", role: "Loyalist", hero: "zhou-yu", hand: [] },
      { name: "Rebel", role: "Rebel", hero: "gongsun-zan", alive: false, hp: 0, maxHp: 4, hand: [] },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun", alive: false, hp: 0, maxHp: 4, hand: [] },
    ],
    deck: draws,
    turnSeat: 1,
    phase: "draw",
    runtimeTest: { testDeliveryBudget: 12 },
  });
  const zhouYuId = room.botIds[1];
  const opening = await capturedTicket(room);
  await runCapturedTicket(room, opening);
  assert.equal(pendingState(room)?.kind, "trigger", "the canonical Draw Phase opens Heroic for its genuine Bot owner");
  assert.equal(pendingState(room)?.event, "draw_phase");
  assert.equal(pendingState(room)?.actorId, zhouYuId);

  const triggerTicket = await capturedTicket(room, opening.generation);
  await runCapturedTicket(room, triggerTicket);
  await driveCapturedUntil(room, () => botRuntimeRoomState(room).phase === "play"
    && draws.every(({ id }) => playerCards(room.roomId, zhouYuId, "hand_json").some((held) => held.id === id)),
  "Heroic resolves through the normal three-card Draw Phase", 8, triggerTicket.generation);

  assert.equal(roomCards(room.roomId, "deck_json").length, 0, "Heroic consumes exactly three normal deck cards");
  assert.equal(botRuntimeLog(room).filter((entry) => entry.includes("resolves an optional reaction with Heroic")).length, 1,
    "the optional trigger is recorded once");
  for (const physical of draws) assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains in one physical zone`);
  await assertControllerCannotReadCards(room, draws, "Heroic private draw");
  await replayCapturedTicketWithoutMutation(room, triggerTicket, "Heroic trigger", canonicalRuntimeSnapshot(room));
  await assertDurableSuccessor(room, "Heroic Draw Phase");
});

test("B3 ZY01 a non-Zhou Yu Bot draws the ordinary two cards without inventing Heroic", { timeout: 15_000 }, async () => {
  await pauseQueue();
  const draws = [card("Dodge", "b3-no-yingzi-draw-1"), card("Peach", "b3-no-yingzi-draw-2")];
  const room = await createRuntimeFixture({
    players: [
      { name: "Lord", role: "Lord", hero: "cao-cao", hand: [] },
      { name: "Loyalist", role: "Loyalist", hero: "simayi", hand: [] },
      { name: "Rebel", role: "Rebel", hero: "gongsun-zan", alive: false, hp: 0, maxHp: 4, hand: [] },
      { name: "Renegade", role: "Renegade", hero: "xiahou-dun", alive: false, hp: 0, maxHp: 4, hand: [] },
    ],
    deck: draws,
    turnSeat: 1,
    phase: "draw",
    runtimeTest: { testDeliveryBudget: 8 },
  });
  const actorId = room.botIds[1];
  const opening = await capturedTicket(room);
  await runCapturedTicket(room, opening);
  await driveCapturedUntil(room, () => botRuntimeRoomState(room).phase === "play",
    "a hero without Heroic uses the standard Draw Phase continuation", 4, opening.generation);
  assert.deepEqual(playerCards(room.roomId, actorId, "hand_json").map(({ id }) => id), draws.map(({ id }) => id));
  assert.equal(roomCards(room.roomId, "deck_json").length, 0, "the ordinary Draw Phase consumes exactly two cards");
  assert.equal(botRuntimeLog(room).some((entry) => entry.includes("Heroic")), false);
  for (const physical of draws) assert.equal(countPhysicalCard(room.roomId, physical.id), 1, `${physical.id} remains conserved`);
  await assertControllerCannotReadCards(room, draws, "ordinary Bot draw");
});

test("B3 ZY02 genuine Queue resolves Fanjian with opaque target choices, exact transfer, and resumed turn", { timeout: 30_000 }, async () => {
  await pauseQueue();
  for (const scenario of [
    { label: "matching", sourceSuit: "♥", expectedHp: 4 },
    { label: "mismatching", sourceSuit: "♠", expectedHp: 3 },
  ]) {
    const chosen = card("Dodge", `b3-fanjian-${scenario.label}-chosen`, scenario.sourceSuit);
    const stillHidden = card("Peach", `b3-fanjian-${scenario.label}-remaining`, "♦");
    const room = await createRuntimeFixture({
      players: [
        { name: "Eliminated Renegade", role: "Renegade", hero: "xiahou-dun", alive: false, hp: 0, maxHp: 4, hand: [] },
        { name: "Zhou Yu Lord", role: "Lord", hero: "zhou-yu", hand: [chosen, stillHidden] },
        { name: "Rebel target", role: "Rebel", hero: "gongsun-zan", hp: 4, maxHp: 4, hand: [] },
        { name: "Eliminated Loyalist", role: "Loyalist", hero: "simayi", alive: false, hp: 0, maxHp: 4, hand: [] },
      ],
      turnSeat: 1,
      phase: "play",
      runtimeTest: { testDeliveryBudget: 16 },
    });
    const zhouYuId = room.botIds[1];
    const targetId = room.botIds[2];
    const opened = await driveCapturedUntil(room, () => {
      const pending = pendingState(room);
      return pending?.kind === "trigger" && pending.event === "hero_choice" && pending.actorId === targetId;
    }, `Zhou Yu ${scenario.label} Fanjian reaches the canonical target actor`, 6, 0);
    assert.ok(opened.length > 0, "the source Zhou Yu activates Fanjian through genuine Bot Queue work");
    const sourceTicket = opened.at(-1).ticket;
    const pending = pendingState(room);
    assert.equal(pending.continuation?.kind, "hero_choice_event");
    assert.equal(pending.continuation?.sourceId, zhouYuId);
    assert.equal(pending.continuation?.targetId, targetId);
    assert.equal(botRuntimeRoomState(room).phase, "response", "the target's canonical decision suspends the source Play Phase");

    const beforeChoice = await state(room.code, room.token);
    assert.equal(beforeChoice.status, 200, JSON.stringify(beforeChoice.data));
    const beforeChoiceJson = JSON.stringify(beforeChoice.data);
    assert.equal(beforeChoiceJson.includes(chosen.id), false, "the target sees no source card identity before choosing");
    assert.equal(beforeChoiceJson.includes(stillHidden.id), false, "the remaining source card stays private");
    const targetTicket = await capturedTicket(room, sourceTicket.generation);
    const result = await runCapturedTicket(room, targetTicket);
    assert.equal(result.result.kind, "committed_or_stale", JSON.stringify(result));

    const resumed = () => {
      const current = botRuntimeRoomState(room);
      return current.status === "playing" && current.phase === "play" && current.turnSeat === 1
        && current.skillState.fanjianUsed === true && pendingState(room) === null;
    };
    await driveCapturedUntil(room, resumed, `Fanjian ${scenario.label} choice resumes the original Zhou Yu turn`, 8, targetTicket.generation);
    assert.equal(resumed(), true, "the original actor resumes its canonical turn after the target choice");
    assert.equal(playerHp(room.roomId, targetId), scenario.expectedHp, `Fanjian ${scenario.label} suit has its canonical damage result`);
    assert.ok(playerCards(room.roomId, targetId, "hand_json").some(({ id }) => id === chosen.id), "the selected hidden card transfers to its chooser");
    assert.ok(playerCards(room.roomId, zhouYuId, "hand_json").some(({ id }) => id === stillHidden.id), "only the selected card leaves Zhou Yu's hand");
    assert.equal(playerCards(room.roomId, zhouYuId, "hand_json").some(({ id }) => id === chosen.id), false);
    assert.equal(countPhysicalCard(room.roomId, chosen.id), 1);
    assert.equal(countPhysicalCard(room.roomId, stillHidden.id), 1);
    assert.equal(pendingState(room), null, "Fanjian did not open an unsupported or extra Negation response");
    const afterChoice = await state(room.code, room.token);
    assert.equal(afterChoice.status, 200, JSON.stringify(afterChoice.data));
    assert.equal(JSON.stringify(afterChoice.data).includes(stillHidden.id), false, "the unchosen source card remains private after settlement");
    await replayCapturedTicketWithoutMutation(room, targetTicket, `Fanjian ${scenario.label} target choice`, canonicalRuntimeSnapshot(room));
    await assertDurableSuccessor(room, `Fanjian ${scenario.label} target choice`);
  }
});
