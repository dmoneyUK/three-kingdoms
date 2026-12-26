import assert from "node:assert/strict";
import test from "node:test";
import { baseUrl, query, quote } from "./harness.mjs";

const localProtectedGet = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

async function post(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
  });
  return { status: response.status, data: await response.json() };
}

function readState(roomId) {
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

localProtectedGet("protected ordinary lobby GET uses the authorized viewer without mutations", async () => {
  const created = await post("/__test/canonical", { action: "create-protected-lobby", hostName: "Protected Read Host" });
  assert.equal(created.status, 201);
  const { token, room } = created.data;
  const ready = await post("/api/rooms", { action: "set_ready", code: room.code, token, ready: true });
  assert.equal(ready.status, 200);
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(room.code)} AND write_protocol=1`);
  assert.ok(roomId);
  const before = readState(roomId);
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
  url.searchParams.set("token", "invalid-local-credential");
  const denied = await fetch(url, { redirect: "error" });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await denied.json(), { error: "A valid room member session is required." });
  assert.deepEqual(readState(roomId), before);
});
