import assert from "node:assert/strict";
import test from "node:test";
import { query, quote, request, state } from "./harness.mjs";

async function create(mode) {
  const result = await request("create", { name: `${mode} controller` });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  const room = { code: result.data.room.code, token: result.data.token, room: result.data.room };
  if (mode === "all-bot") {
    const enabled = await request("enable_all_bot_test_mode", room);
    assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
    room.room = enabled.data.room;
  }
  return room;
}

test("Test Mode controller is non-seated and admits four genuine Bots while Normal Mode stays at three", async () => {
  const unauthenticatedFlag = await request("create", { name: "ignored test flag", testMode: "all-bot" });
  assert.equal(unauthenticatedFlag.status, 201);
  assert.equal(unauthenticatedFlag.data.room.isTestController, false, "the create body cannot grant Test Mode without authenticated conversion");
  assert.equal(unauthenticatedFlag.data.room.players.length, 1);
  const unauthorizedEnable = await request("enable_all_bot_test_mode", { code: unauthenticatedFlag.data.room.code, token: "not-the-host-token" });
  assert.equal(unauthorizedEnable.status, 403, "Test Mode conversion requires the authenticated room Host");

  const normal = await create("normal");
  for (let index = 0; index < 3; index += 1) {
    const added = await request("add_bot", { code: normal.code, token: normal.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const normalFourth = await request("add_bot", { code: normal.code, token: normal.token, requestId: crypto.randomUUID() });
  assert.equal(normalFourth.status, 409, "Normal Mode keeps the three-Bot admission limit");

  const allBot = await create("all-bot");
  assert.equal(allBot.room.isTestController, true);
  assert.equal(allBot.room.players.length, 0, "the controller cannot occupy a player seat");
  assert.equal(allBot.room.players.some((player) => player.id === allBot.room.meId), false);
  for (let index = 0; index < 4; index += 1) {
    const added = await request("add_bot", { code: allBot.code, token: allBot.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const fifth = await request("add_bot", { code: allBot.code, token: allBot.token, requestId: crypto.randomUUID() });
  assert.equal(fifth.status, 409, "Test Mode rejects a fifth Bot seat");
  const roster = await state(allBot.code, allBot.token);
  assert.equal(roster.status, 200);
  assert.equal(roster.data.players.length, 4);
  assert.ok(roster.data.players.every((player) => player.isBot && !player.isTestPlayer));
  assert.equal(roster.data.myHand.length, 0, "controller receives no private hand");
});

test("all-Bot Test Mode uses canonical start and keeps Bot privacy in the observer projection", async () => {
  const game = await create("all-bot");
  for (let index = 0; index < 4; index += 1) {
    const added = await request("add_bot", { code: game.code, token: game.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const configured = await request("configure_test_hands", { code: game.code, token: game.token, presetId: "random", expectedRevision: 0 });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
  const started = await request("start", { code: game.code, token: game.token });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  assert.equal(started.data.room.status, "heroes");
  assert.equal(started.data.room.players.length, 4);
  assert.equal(started.data.room.isTestController, true);
  assert.equal(started.data.room.myHand.length, 0);
  assert.ok(started.data.room.players.every((player) => player.isBot && !player.isTestPlayer && player.handCards.length === 0));
  const reread = await state(game.code, game.token);
  assert.equal(reread.status, 200);
  assert.equal(reread.data.meId, game.room.meId, "the observer identity is stable across rereads");
  assert.equal(reread.data.players.some((player) => player.id === reread.data.meId), false, "observer is never a seated player");
});

test("J04 only an authenticated all-Bot Test Mode smoke start can store the server-owned fixture marker", async () => {
  const normal = await create("normal");
  for (let index = 0; index < 3; index += 1) {
    const added = await request("add_bot", { code: normal.code, token: normal.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const ordinarySmoke = await request("start", { code: normal.code, token: normal.token, smokeLifecycle: true });
  assert.equal(ordinarySmoke.status, 403, "a normal human plus three Bots cannot request the hosted fixture");
  const ordinaryCallerMarker = await request("start", { code: normal.code, token: normal.token, serverSmokeFixture: "hosted-v1" });
  assert.equal(ordinaryCallerMarker.status, 400, "the caller cannot set the internal marker directly");
  assert.equal(query(`SELECT json_extract(test_hand_preset_json,'$.serverSmokeFixture') FROM rooms WHERE code=${quote(normal.code)}`), "");
  assert.equal((await state(normal.code, normal.token)).data.status, "lobby");

  const allBot = await create("all-bot");
  for (let index = 0; index < 4; index += 1) {
    const added = await request("add_bot", { code: allBot.code, token: allBot.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, JSON.stringify(added.data));
  }
  const unauthenticated = await request("start", { code: allBot.code, token: "not-the-controller", smokeLifecycle: true });
  assert.equal(unauthenticated.status, 403, "an unauthenticated controller cannot arm the room-specific fixture");
  const callerMarker = await request("start", { code: allBot.code, token: allBot.token, serverSmokeFixture: "hosted-v1" });
  assert.equal(callerMarker.status, 400, "a genuine Bot controller still cannot submit the server-owned marker");
  const randomPreset = await request("start", { code: allBot.code, token: allBot.token, smokeLifecycle: true });
  assert.equal(randomPreset.status, 409, "ordinary randomized Test Mode cannot silently become deterministic Hosted Smoke");
  assert.equal(query(`SELECT json_extract(test_hand_preset_json,'$.serverSmokeFixture') FROM rooms WHERE code=${quote(allBot.code)}`), "");
  assert.equal((await state(allBot.code, allBot.token)).data.status, "lobby");

  const testPlayers = await create("normal");
  const addedTestPlayers = await request("add_test_players", { code: testPlayers.code, token: testPlayers.token, count: 3 });
  assert.equal(addedTestPlayers.status, 200, JSON.stringify(addedTestPlayers.data));
  const enabled = await request("enable_test_room", testPlayers);
  assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
  const fixedPreset = await request("configure_test_hands", { code: testPlayers.code, token: testPlayers.token,
    presetId: "custom", handsBySeat: {
      0: ["Attack", "Attack", "Dodge", "Dodge"], 1: ["Attack", "Attack", "Dodge", "Dodge"],
      2: ["Attack", "Attack", "Dodge", "Dodge"], 3: ["Attack", "Attack", "Dodge", "Dodge"],
    }, expectedRevision: 0 });
  assert.equal(fixedPreset.status, 200, JSON.stringify(fixedPreset.data));
  const testPlayerSmoke = await request("start", { code: testPlayers.code, token: testPlayers.token, smokeLifecycle: true });
  assert.equal(testPlayerSmoke.status, 403, "a seated host and host-controlled Test Players cannot arm the all-Bot fixture");
  assert.equal(query(`SELECT json_extract(test_hand_preset_json,'$.serverSmokeFixture') FROM rooms WHERE code=${quote(testPlayers.code)}`), "");
  assert.equal((await state(testPlayers.code, testPlayers.token)).data.status, "lobby");
});
