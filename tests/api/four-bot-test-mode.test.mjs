import assert from "node:assert/strict";
import test from "node:test";
import { request, state } from "./harness.mjs";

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
