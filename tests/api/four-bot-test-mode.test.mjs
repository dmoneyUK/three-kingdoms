import assert from "node:assert/strict";
import test from "node:test";
import { baseUrl, query, quote, request, sql, state } from "./harness.mjs";
import { buildCanonicalHeartbeatStatements, shouldRefreshCanonicalHeartbeat } from "../../app/api/rooms/canonical/heartbeat.ts";

// Protected lobby cases need the real local D1, Durable Object, and Queue profile.
const registerProtectedRuntimeTest = process.env.GAME_TEST_PROFILE === "bot-runtime" ? test : () => {};

function protectedApiDiagnostic(label, response) {
  return `${label}: HTTP ${Number.isInteger(response?.status) ? response.status : "unavailable"}`;
}

function protectedCanonicalDiagnostic(roomId) {
  const control = query(`SELECT scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`);
  const permits = query(`SELECT group_concat(sequence || ':' || operation_kind || ':' || state || ':' || coalesce(reason, '-'), ',') FROM canonical_write_permit WHERE room_uuid=${quote(roomId)}`);
  const seats = query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(roomId)}`);
  return `canonical=${control}; permits=${permits}; playerRows=${seats}`;
}

async function requestOnce(action, values = {}) {
  const response = await fetch(`${baseUrl}/api/rooms`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ...values }),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { /* Keep diagnostics limited to the HTTP status. */ }
  }
  return { status: response.status, data };
}

async function canonicalPermitTestCall(action, lobby) {
  const response = await fetch(`${baseUrl}/__test/canonical-permit`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, roomId: lobby.roomId, roomCode: lobby.code }),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

const activeFlagsVariant = process.env.GAME_TEST_BOT_FLAGS_VARIANT;
const registerFlagsRuntimeTest = (variant, name, callback) => {
  if (process.env.GAME_TEST_PROFILE === "bot-runtime" && activeFlagsVariant === variant) test(name, callback);
};

function tableRowsJson(table, where) {
  const columns = query(`SELECT name FROM pragma_table_info(${quote(table)})`).split("\n").filter(Boolean);
  assert.ok(columns.length > 0, "the local test database exposes the expected table");
  const pairs = columns.flatMap((column) => [
    `'${column.replaceAll("'", "''")}'`,
    `"${column.replaceAll('"', '""')}"`,
  ]);
  const identifier = `"${table.replaceAll('"', '""')}"`;
  return query(`SELECT COALESCE(json_group_array(json_object(${pairs.join(",")})), '[]') FROM ${identifier} WHERE ${where}`);
}

function tableRowsJsonOmitting(table, where, omittedColumns) {
  const columns = query(`SELECT name FROM pragma_table_info(${quote(table)})`).split("\n").filter((column) => column && !omittedColumns.includes(column));
  assert.ok(columns.length > 0, "the local test database exposes the expected table projection");
  const pairs = columns.flatMap((column) => [
    `'${column.replaceAll("'", "''")}'`,
    `"${column.replaceAll('"', '""')}"`,
  ]);
  const identifier = `"${table.replaceAll('"', '""')}"`;
  return query(`SELECT COALESCE(json_group_array(json_object(${pairs.join(",")})), '[]') FROM ${identifier} WHERE ${where}`);
}

async function createFlagsDisabledLobby(name) {
  const created = await request("create", { name });
  assert.equal(created.status, 201, protectedApiDiagnostic("flags-disabled lobby fixture", created));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(created.data.room.code)}`);
  assert.ok(roomId, "the public Worker create response corresponds to a persisted room");
  return { code: created.data.room.code, token: created.data.token, roomId };
}

function flagsDisabledState(roomId) {
  return {
    rooms: tableRowsJson("rooms", `id=${quote(roomId)}`),
    players: tableRowsJson("players", `room_id=${quote(roomId)}`),
    controls: tableRowsJson("canonical_room_control", `room_uuid=${quote(roomId)}`),
    permits: tableRowsJson("canonical_write_permit", `room_uuid=${quote(roomId)}`),
    botWork: query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(roomId)}`),
    scheduler: query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(roomId)}`),
  };
}

async function createProtectedLobby(name) {
  const response = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: name }),
  });
  const data = await response.json();
  assert.equal(response.status, 201, protectedApiDiagnostic("protected Test Mode fixture", response));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(data.room.code)}`);
  return { code: data.room.code, roomId, hostId: data.room.meId, token: data.token,
    maxPlayers: Number(query(`SELECT max_players FROM rooms WHERE id=${quote(roomId)}`)) };
}

async function createStaleProtectedLobby(name, ageMs = 120_000) {
  const now = Date.now() - ageMs;
  const created = await fetch(`${baseUrl}/__test/canonical`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "create-protected-lobby", hostName: name, now }),
  });
  const data = await created.json();
  assert.equal(created.status, 201, protectedApiDiagnostic("stale protected heartbeat fixture", created));
  const roomId = query(`SELECT id FROM rooms WHERE code=${quote(data.room.code)}`);
  assert.ok(roomId, "the stale protected fixture is created through the existing Worker route");
  return { code: data.room.code, roomId, hostId: data.room.meId, token: data.token };
}

function heartbeatSnapshotWithPlayers(count) {
  const roomId = "heartbeat-room";
  const room = {
    id: roomId, code: "HRTB", host_player_id: "heartbeat-player-0", status: "waiting", max_players: 6,
    created_at: 1, turn_seat: null, turn_epoch: 0, turn_start_public_sequence: null, phase: null,
    deck_json: null, discard_json: null, log_json: null, pending_json: null, shared_response_commit_id: null,
    skill_state_json: null, causal_envelope_json: null, test_room: 1, test_hand_preset_json: null,
    test_hand_config_revision: 0, write_protocol: 1,
  };
  const control = {
    room_uuid: roomId, protocol: 1, lifecycle: "active", scheduler_initialized: 1, scheduling_revision: 0,
    projection_revision: 0, reserved_high: 0, sealed_through: 0, acked_through: 0,
  };
  const players = Array.from({ length: count }, (_, seat) => ({
    id: `heartbeat-player-${seat}`, room_id: roomId, name: `Player ${seat}`, token_hash: "a".repeat(64),
    seat, role: null, ready: 0, hero: null, hp: null, max_hp: null, hero_options_json: null, hand_json: null,
    judgement_json: null, equipment_json: null, alive: 1, is_test_player: seat > 0 ? 1 : 0,
    controller_type: seat > 0 ? "test" : "human", controller_request_id: null, connected_at: 1,
  }));
  return { protocol: { kind: "protected", control }, room, players, submissions: [], work: [], scheduler: null, scratchCount: 0 };
}

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: keeps every six-seat heartbeat statement under Cloudflare D1's 100-bound limit", () => {
  const statements = buildCanonicalHeartbeatStatements(heartbeatSnapshotWithPlayers(6), "a".repeat(64), 200_000);
  const boundCounts = statements.map(({ values }) => values.length);
  assert.equal(boundCounts.length, 7, "the fixed scope-3 batch keeps its seven ordered statements");
  assert.equal(boundCounts[0], 34, "the initial exact-roster scope binds one serialized roster snapshot");
  assert.equal(boundCounts[3], 34, "the post-witness exact-roster check binds one serialized roster snapshot");
  const overLimit = boundCounts.map((count, index) => ({ index, count })).filter(({ count }) => count > 100);
  assert.deepEqual(overLimit, [], `every generated heartbeat query must bind at most 100 parameters; counts=${boundCounts.join(",")}`);
});

registerFlagsRuntimeTest("bot-demo-disabled",
  "FND-PORT-01B FLAGS DISABLED: BOT_DEMO_ENABLED=false while BOT_TEST_MODE_ENABLED=true",
  async () => {
    const lobby = await createFlagsDisabledLobby("Bot Demo Flag Guard Host");
    const before = flagsDisabledState(lobby.roomId);
    assert.equal(before.botWork, "0", "the untouched lobby has no Bot Work before the denied request");

    const denied = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
    assert.equal(denied.status, 404, protectedApiDiagnostic("All-Bot conversion with BOT_DEMO_ENABLED=false", denied));
    const addDenied = await request("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
    assert.equal(addDenied.status, 404, protectedApiDiagnostic("Bot addition with BOT_DEMO_ENABLED=false", addDenied));
    const removeDenied = await request("remove_bot", { code: lobby.code, token: lobby.token, botId: crypto.randomUUID() });
    assert.equal(removeDenied.status, 404, protectedApiDiagnostic("Bot removal with BOT_DEMO_ENABLED=false", removeDenied));
    const after = flagsDisabledState(lobby.roomId);
    assert.ok(JSON.stringify(after) === JSON.stringify(before),
      "the disabled demo flag leaves room, player, canonical-control, permit, Work and scheduler state unchanged; values omitted");
    assert.equal(after.botWork, "0", "a flags-disabled request cannot schedule Bot Work");
  });

registerFlagsRuntimeTest("bot-test-mode-disabled",
  "FND-PORT-01B FLAGS DISABLED: BOT_TEST_MODE_ENABLED=false while BOT_DEMO_ENABLED=true",
  async () => {
    const lobby = await createFlagsDisabledLobby("Bot Test Mode Flag Guard Host");
    const before = flagsDisabledState(lobby.roomId);
    assert.equal(before.botWork, "0", "the untouched lobby has no Bot Work before the denied request");

    const denied = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
    assert.equal(denied.status, 404, protectedApiDiagnostic("All-Bot conversion with BOT_TEST_MODE_ENABLED=false", denied));
    const after = flagsDisabledState(lobby.roomId);
    assert.ok(JSON.stringify(after) === JSON.stringify(before),
      "the disabled Test Mode flag leaves room, player, canonical-control, permit, Work and scheduler state unchanged; values omitted");
    assert.equal(after.botWork, "0", "a flags-disabled request cannot schedule Bot Work");

    const normalLobby = await createFlagsDisabledLobby("Ordinary Bot Demo Without Test Mode");
    const ordinaryBot = await request("add_bot", { code: normalLobby.code, token: normalLobby.token, requestId: crypto.randomUUID() });
    assert.equal(ordinaryBot.status, 201, protectedApiDiagnostic("ordinary Bot addition while only Test Mode is disabled", ordinaryBot));
  });

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: converts only the authenticated sole host into a non-seated All-Bot controller", async () => {
  const lobby = await createProtectedLobby("Protected All-Bot Host");
  const denied = await request("enable_all_bot_test_mode", { code: lobby.code, token: "invalid-host-token" });
  assert.equal(denied.status, 403, "a non-host cannot convert a protected lobby");
  assert.equal(query(`SELECT test_room FROM rooms WHERE id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(lobby.hostId)}`), "0:0:1:0:human");

  const enabled = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("authenticated All-Bot conversion", enabled));
  const host = query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(lobby.hostId)}`);
  assert.equal(host, "-1:1:0:1:test", "the host remains a controller but leaves the seated roster");
  assert.equal(query(`SELECT test_room || ':' || json_extract(test_hand_preset_json, '$.id') || ':' || test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "1:random:0");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "2:2:1:1:1");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(enabled.data.room.isTestController, true);
  assert.equal(enabled.data.room.players.length, 0, "the negative host seat is not projected as a participant");
  assert.equal(enabled.data.room.meId, lobby.hostId);
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: rolls back the entire All-Bot conversion when its P0 player write fails", async () => {
  const lobby = await createProtectedLobby("Protected All-Bot Rollback Host");
  const originalRoom = query(`SELECT test_room || ':' || COALESCE(test_hand_preset_json, 'null') || ':' || test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`);
  const originalHost = query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE id=${quote(lobby.hostId)}`);
  const originalControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const trigger = `fnd_port_01b_fail_controller_${lobby.hostId.replaceAll("-", "")}`;
  sql(`CREATE TRIGGER ${trigger} BEFORE UPDATE OF seat ON players WHEN OLD.id=${quote(lobby.hostId)}
    BEGIN SELECT RAISE(ABORT, 'fnd_port_01b_forced_p0_failure'); END`);
  try {
    const failed = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
    assert.equal(failed.status, 503, protectedApiDiagnostic("forced All-Bot P0 failure", failed));
    assert.equal(query(`SELECT test_room || ':' || COALESCE(test_hand_preset_json, 'null') || ':' || test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), originalRoom,
      "the R1 room update rolls back with the forced P0 controller write failure");
    assert.equal(query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE id=${quote(lobby.hostId)}`), originalHost,
      "the failed P0 step leaves the host's player identity unchanged");
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), "1");
    const failedControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
    const [beforeS, beforeP, beforeReserved, beforeSealed, beforeAcked] = originalControl.split(":");
    const [afterS, afterP, afterReserved, afterSealed, afterAcked] = failedControl.split(":");
    assert.equal(afterS, beforeS, "failed conversion does not advance the scheduling revision");
    assert.equal(afterP, beforeP, "failed conversion does not advance the projection revision");
    assert.equal(afterReserved, String(Number(beforeReserved) + 1), "the durable DO permit reservation remains accounted for");
    assert.equal(afterSealed, beforeSealed, "the aborted D1 transaction is not sealed as committed");
    assert.equal(afterAcked, beforeAcked, "the failed permit is not acknowledged");
    assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)} AND state IN ('committed','no_effect')`), "0");
    assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
    assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${trigger}`);
  }
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: adds the requested Test seats atomically to the authenticated host lobby", async () => {
  const lobby = await createProtectedLobby("Protected Test Host");
  const added = await request("add_test_players", { code: lobby.code, token: lobby.token });
  assert.equal(added.status, 200, `${protectedApiDiagnostic("protected Test seat insertion", added)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT group_concat(name || ':' || seat, ',') FROM (SELECT name, seat FROM players WHERE room_id=${quote(lobby.roomId)} ORDER BY seat)`),
    "Protected Test Host:0,Test Player 2:1,Test Player 3:2,Test Player 4:3");
  assert.equal(query(`SELECT COUNT(*) FROM players p JOIN rooms r ON r.id=p.room_id WHERE p.room_id=${quote(lobby.roomId)}
    AND p.is_test_player=1 AND p.controller_type='test' AND p.ready=1 AND p.token_hash=(SELECT token_hash FROM players WHERE id=r.host_player_id)`), "3");
  assert.equal(query(`SELECT test_room FROM rooms WHERE id=${quote(lobby.roomId)}`), "0", "adding Test seats does not enable Test Mode");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "2:2:1:1:1");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the exact committed Test-seat write is acknowledged and leaves no pending permit");
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: treats N=0 as a guarded no-effect and enforces the actual six-seat capacity", async () => {
  const lobby = await createProtectedLobby("Protected Capacity Host");
  assert.equal(lobby.maxPlayers, 6);
  const originalRows = query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`);
  const originalControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);

  const denied = await request("add_test_players", { code: lobby.code, token: "invalid-host-token", count: 1 });
  assert.equal(denied.status, 403, "a non-host cannot reserve Test seats");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), originalRows);

  const none = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 0 });
  assert.equal(none.status, 200, protectedApiDiagnostic("zero-seat protected no-effect", none));
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), originalRows,
    "N=0 does not create a dummy player row");
  const afterNoEffect = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const [beforeS, beforeP] = originalControl.split(":");
  const [afterS, afterP, afterReserved, afterSealed, afterAcked] = afterNoEffect.split(":");
  assert.equal(afterS, beforeS, "a no-effect Test-seat request does not advance game scheduling revision");
  assert.equal(afterP, beforeP, "a no-effect Test-seat request does not advance game projection revision");
  assert.equal(afterReserved, afterSealed);
  assert.equal(afterSealed, afterAcked, "the no-effect permit is covered and acknowledged");

  const beforeOverCapacity = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const tooMany = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 6 });
  assert.equal(tooMany.status, 409, "six requested Test seats exceed the five remaining seats in this six-seat lobby");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), originalRows);
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeOverCapacity,
    "a request rejected by actual room capacity has no canonical write effect");
  const malformedCount = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 7 });
  assert.equal(malformedCount.status, 400, "the fixed operation accepts a requested count only in the 0–6 range");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), originalRows);
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeOverCapacity);

  const five = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 5 });
  assert.equal(five.status, 200, `${protectedApiDiagnostic("five available protected Test seats", five)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat >= 0`), "6");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND is_test_player=1 AND controller_type='test' AND token_hash=(SELECT token_hash FROM players WHERE id=${quote(lobby.hostId)})`), "5");

  const fullControl = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const oneMore = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 1 });
  assert.equal(oneMore.status, 409, "an additional Test seat cannot exceed the actual room capacity");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), "6");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), fullControl);
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: serializes concurrent Test-seat reservations without duplicate or over-capacity seats", async () => {
  const lobby = await createProtectedLobby("Protected Concurrent Host");
  const requests = await Promise.all([
    request("add_test_players", { code: lobby.code, token: lobby.token, count: 5 }),
    request("add_test_players", { code: lobby.code, token: lobby.token, count: 4 }),
  ]);
  assert.deepEqual(requests.map(({ status }) => status).sort(), [200, 409],
    "only one reservation based on the original one-host snapshot can commit");
  const seated = query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat >= 0`);
  assert.equal(seated, requests[0].status === 200 ? "6" : "5");
  assert.equal(query(`SELECT COUNT(*) FROM (SELECT seat FROM players WHERE room_id=${quote(lobby.roomId)} AND seat >= 0 GROUP BY seat HAVING COUNT(*) > 1)`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND is_test_player=1 AND controller_type='test'`), requests[0].status === 200 ? "5" : "4");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: enables Test Mode only for the authenticated host and exact host-controlled roster", async () => {
  const lobby = await createProtectedLobby("Protected Test Mode Host");
  const added = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 5 });
  assert.equal(added.status, 200, protectedApiDiagnostic("protected Test seat setup", added));

  const denied = await request("enable_test_room", { code: lobby.code, token: "not-the-host-token" });
  assert.equal(denied.status, 403, "a non-host cannot enable protected Test Mode");
  assert.equal(query(`SELECT test_room FROM rooms WHERE id=${quote(lobby.roomId)}`), "0");

  const enabled = await request("enable_test_room", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, `${protectedApiDiagnostic("authenticated protected Test Mode enable", enabled)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT test_room || ':' || json_extract(test_hand_preset_json, '$.id') || ':' || test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "1:random:0");
  assert.equal(query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(lobby.hostId)}`), "0:0:1:0:human");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat >= 0 AND is_test_player=1 AND controller_type='test' AND token_hash=(SELECT token_hash FROM players WHERE id=${quote(lobby.hostId)})`), "5");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat >= 0`), String(lobby.maxPlayers));
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "3:3:2:2:2");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: configures host-controlled Test hands with revision CAS, including same-preset saves", async () => {
  const lobby = await createProtectedLobby("Protected Preset Host");
  const added = await request("add_test_players", { code: lobby.code, token: lobby.token, count: 3 });
  assert.equal(added.status, 200, protectedApiDiagnostic("protected preset seat setup", added));
  const enabled = await request("enable_test_room", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("protected preset Test Mode setup", enabled));

  const first = await request("configure_test_hands", {
    code: lobby.code, token: lobby.token, presetId: "duel_chain", expectedRevision: 0,
  });
  assert.equal(first.status, 200, `${protectedApiDiagnostic("first protected preset save", first)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  const firstPreset = query(`SELECT test_hand_preset_json FROM rooms WHERE id=${quote(lobby.roomId)}`);
  assert.equal(JSON.parse(firstPreset).id, "duel_chain");
  assert.equal(query(`SELECT test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "1");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "4:4:3:3:3");

  const samePreset = await request("configure_test_hands", {
    code: lobby.code, token: lobby.token, presetId: "duel_chain", expectedRevision: 1,
  });
  assert.equal(samePreset.status, 200, `${protectedApiDiagnostic("same-value protected preset save", samePreset)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT test_hand_preset_json FROM rooms WHERE id=${quote(lobby.roomId)}`), firstPreset,
    "saving the identical preset still advances its CAS revision without changing its value");
  assert.equal(query(`SELECT test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "2");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "5:5:4:4:4");

  const stale = await request("configure_test_hands", {
    code: lobby.code, token: lobby.token, presetId: "random", expectedRevision: 1,
  });
  assert.equal(stale.status, 409, protectedApiDiagnostic("stale protected preset save", stale));
  assert.equal(stale.data.stale, true);
  assert.equal(query(`SELECT test_hand_preset_json FROM rooms WHERE id=${quote(lobby.roomId)}`), firstPreset);
  assert.equal(query(`SELECT test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "2",
    "a stale preset submission cannot overwrite the current revision");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01B PROTECTED: retains preset configuration for the non-seated All-Bot Test controller", async () => {
  const lobby = await createProtectedLobby("Protected All-Bot Preset Host");
  const enabled = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("protected All-Bot preset setup", enabled));

  const configured = await request("configure_test_hands", {
    code: lobby.code, token: lobby.token, presetId: "random", expectedRevision: 0,
  });
  assert.equal(configured.status, 200, `${protectedApiDiagnostic("protected All-Bot preset save", configured)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT test_room || ':' || json_extract(test_hand_preset_json, '$.id') || ':' || test_hand_config_revision FROM rooms WHERE id=${quote(lobby.roomId)}`), "1:random:1");
  assert.equal(query(`SELECT seat || ':' || ready || ':' || alive || ':' || is_test_player || ':' || controller_type FROM players WHERE id=${quote(lobby.hostId)}`), "-1:1:0:1:test");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "3:3:2:2:2");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: adds one genuine Bot through the canonical permit and acknowledged lobby write", {
  timeout: 30_000,
}, async () => {
  const lobby = await createProtectedLobby("Protected Bot Seat Host");
  const requestId = crypto.randomUUID();
  const added = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId });

  assert.equal(added.status, 201, `${protectedApiDiagnostic("protected genuine Bot insertion", added)}; error=${added.data?.error ?? "unavailable"}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), "2",
    "one authenticated lobby action adds exactly one physical participant row");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}
    AND controller_request_id=${quote(requestId)} AND controller_type='bot' AND is_test_player=0
    AND seat=1 AND name='BOT 2' AND ready=0 AND token_hash LIKE 'bot:no-login:%' AND connected_at>=0`), "1",
  "the seat is a server-generated genuine Bot with no-login credentials");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0",
    "adding a lobby Bot does not create gameplay work");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0",
    "adding a lobby Bot does not create a gameplay lease");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`),
    "2:2:1:1:1", "the exact player write advances S/P once and reaches the durable lobby ACK");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the committed insertion leaves no unacknowledged canonical permit");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the committed insertion leaves no transaction scratch rows");
  assert.equal(added.data.room.players.length, 2, "the confirmed room projection includes the genuine Bot");

  const beforeReplay = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const replay = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId });
  assert.equal(replay.status, 200, protectedApiDiagnostic("protected genuine Bot request replay", replay));
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)}`), "1",
    "a same-request replay returns the existing Bot without inserting a second seat");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeReplay,
    "a same-request replay does not reserve or commit another canonical operation");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: applies the shared twelve-add hourly limit before the thirteenth protected Bot", {
  skip: process.env.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT === "true",
  timeout: 30_000,
}, async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const lobbies = [];
  for (let index = 0; index < 13; index += 1) {
    lobbies.push(await createProtectedLobby(`Protected Rate Limit Host ${index + 1}`));
  }
  const requestIds = lobbies.map(() => crypto.randomUUID());
  const responses = await Promise.all(lobbies.map((lobby, index) => requestOnce("add_bot", {
    code: lobby.code, token: lobby.token, requestId: requestIds[index],
  })));
  assert.equal(responses.filter((response) => response.status === 201).length, 12,
    "the existing global limiter admits exactly twelve protected Bot additions");
  assert.equal(responses.filter((response) => response.status === 429).length, 1,
    "the thirteenth protected Bot addition receives the existing rate-limit response");
  const roomIds = lobbies.map((lobby) => quote(lobby.roomId)).join(",");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id IN (${roomIds}) AND controller_type='bot' AND is_test_player=0`), "12",
    "the rate-limited operation creates no extra Bot seat");
  const hourBucket = Math.floor(Date.now() / 3_600_000);
  assert.equal(query(`SELECT bot_add_count FROM bot_demo_rate_limits WHERE hour_bucket=${hourBucket}`), "12",
    "protected additions share the existing global hourly counter");

  const firstLobby = lobbies[0];
  const beforeReplay = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(firstLobby.roomId)}`);
  const replay = await requestOnce("add_bot", { code: firstLobby.code, token: firstLobby.token, requestId: requestIds[0] });
  assert.equal(replay.status, 200, "an exact current Bot request replays before consuming the hourly slot");
  assert.equal(query(`SELECT bot_add_count FROM bot_demo_rate_limits WHERE hour_bucket=${hourBucket}`), "12",
    "replaying an existing protected Bot does not charge quota again");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(firstLobby.roomId)}`), beforeReplay,
    "the replay does not allocate another canonical permit");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: honors the authorized local hourly-limit opt-out", {
  skip: process.env.GAME_TEST_BOT_DEMO_DISABLE_HOURLY_ADD_LIMIT !== "true",
}, async () => {
  sql("DELETE FROM bot_demo_rate_limits");
  const lobby = await createProtectedLobby("Protected Rate Opt-Out Host");
  const added = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
  assert.equal(added.status, 201, protectedApiDiagnostic("protected Bot insertion with the authorized local opt-out", added));
  assert.equal(query("SELECT COUNT(*) FROM bot_demo_rate_limits"), "0",
    "the existing authorized local opt-out neither reserves nor creates quota rows");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_type='bot' AND is_test_player=0`), "1");
  assert.equal(query(`SELECT reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "1:1:1");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: preserves the ordinary three-Bot cap and rejects a non-host", async () => {
  const lobby = await createProtectedLobby("Protected Ordinary Bot Cap Host");
  const beforeUnauthorized = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const unauthorized = await requestOnce("add_bot", { code: lobby.code, token: "not-the-host-token", requestId: crypto.randomUUID() });
  assert.equal(unauthorized.status, 403, "a non-host cannot add a protected lobby Bot");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeUnauthorized,
    "the unauthorized request allocates no permit or lobby mutation");

  for (let index = 0; index < 3; index += 1) {
    const added = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
    assert.equal(added.status, 201, protectedApiDiagnostic("ordinary protected Bot seat within the three-Bot cap", added));
  }
  const beforeFourth = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const fourth = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
  assert.equal(fourth.status, 409, "an ordinary protected lobby cannot exceed three Bot seats");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_type='bot' AND is_test_player=0`), "3");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeFourth,
    "the rejected fourth Bot does not allocate a permit or advance the lobby");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: rejects Bot seats in a host-controlled Test Player mode", async () => {
  const lobby = await createProtectedLobby("Protected Host-Controlled Test Mode Host");
  const testSeats = await requestOnce("add_test_players", { code: lobby.code, token: lobby.token, count: 3 });
  assert.equal(testSeats.status, 200, protectedApiDiagnostic("protected host-controlled Test Player setup", testSeats));
  const enabled = await requestOnce("enable_test_room", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("protected host-controlled Test Mode setup", enabled));
  const before = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const denied = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
  assert.equal(denied.status, 409, "Bots cannot be mixed into a host-controlled Test Player lobby");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_type='bot' AND is_test_player=0`), "0");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), before,
    "the rejected mode combination creates no Bot permit or player write");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: refuses to remove a Bot owned by another protected room", async () => {
  const lobby = await createProtectedLobby("Protected Foreign Bot Target Host");
  const foreignLobby = await createProtectedLobby("Protected Foreign Bot Owner");
  const foreignAdd = await requestOnce("add_bot", { code: foreignLobby.code, token: foreignLobby.token, requestId: crypto.randomUUID() });
  assert.equal(foreignAdd.status, 201, protectedApiDiagnostic("foreign protected Bot fixture", foreignAdd));
  const foreignBotId = query(`SELECT id FROM players WHERE room_id=${quote(foreignLobby.roomId)} AND controller_type='bot' AND is_test_player=0`);
  const lobbyBefore = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const foreignBefore = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(foreignLobby.roomId)}`);
  const denied = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId: foreignBotId });
  assert.equal(denied.status, 409, "a host cannot remove a Bot from a different room");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(foreignLobby.roomId)} AND id=${quote(foreignBotId)} AND controller_type='bot' AND is_test_player=0`), "1");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), lobbyBefore);
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(foreignLobby.roomId)}`), foreignBefore);
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: serializes concurrent ordinary Bot additions without duplicate seats", { timeout: 30_000 }, async () => {
  const lobby = await createProtectedLobby("Protected Concurrent Bot Add Host");
  const responses = await Promise.all([
    requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() }),
    requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() }),
  ]);
  const accepted = responses.filter((response) => response.status === 201).length;
  assert.ok(accepted >= 1, "at least one current protected add commits");
  assert.ok(responses.every((response) => response.status === 201 || response.status === 409 || response.status === 503),
    "a losing stale-snapshot add is rejected or fails closed");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_type='bot' AND is_test_player=0`), String(accepted),
    "each accepted concurrent request owns exactly one Bot row");
  assert.equal(query(`SELECT COUNT(*) FROM (SELECT seat FROM players WHERE room_id=${quote(lobby.roomId)} AND seat>=0 GROUP BY seat HAVING COUNT(*)>1)`), "0",
    "concurrent adds never duplicate a physical seat");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: removes the selected genuine Bot through the canonical permit and acknowledged lobby write", async () => {
  const lobby = await createProtectedLobby("Protected Bot Removal Host");
  const requestId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const added = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId });
  assert.equal(added.status, 201, protectedApiDiagnostic("protected Bot removal fixture", added));
  const botId = query(`SELECT id FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)}`);
  assert.ok(botId, "the added Bot has a real server generated row in the protected lobby");
  const beforeRemove = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const emptyId = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId: "" });
  assert.equal(emptyId.status, 409, "an empty string retains the legacy unavailable-target status");
  const hostTarget = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId: lobby.hostId });
  assert.equal(hostTarget.status, 409, "the authenticated human host is not a removable Bot");
  const missingTarget = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId: crypto.randomUUID() });
  assert.equal(missingTarget.status, 409, "a missing same-room Bot is not treated as an idempotent removal");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(botId)}`), "1");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeRemove,
    "the empty target does not reserve or commit a canonical operation");

  const removed = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId });

  assert.equal(removed.status, 200, `${protectedApiDiagnostic("protected Bot removal", removed)}; ${protectedCanonicalDiagnostic(lobby.roomId)}`);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(botId)}`), "0",
    "the selected Bot row is removed");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), "1",
    "the original human host row is retained");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), "3:3:2:2:2",
    `the removal advances S/P once and is acknowledged; pre-remove=${beforeRemove}`);
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");

  const connectedAt = Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`));
  const repeated = await requestOnce("heartbeat", { code: lobby.code, token: lobby.token });
  assert.equal(repeated.status, 200, "an immediate heartbeat retry remains a safe no-op");
  assert.equal(Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`)), connectedAt,
    "the 60 second throttle prevents a second presence write");
  const unauthorized = await requestOnce("heartbeat", { code: lobby.code, token: "not-the-current-session" });
  assert.equal(unauthorized.status, 403, "a missing current session cannot heartbeat");
  assert.equal(Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`)), connectedAt,
    "an unauthorized heartbeat changes no presence timestamp");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: adds and removes genuine Bot seats through an All-Bot Test controller", { timeout: 30_000 }, async () => {
  const lobby = await createProtectedLobby("Protected All-Bot Seat Host");
  const enabled = await requestOnce("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("protected All-Bot controller setup", enabled));
  const requestIds = Array.from({ length: 4 }, () => crypto.randomUUID());
  const added = [];
  for (const requestId of requestIds) {
    const result = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId });
    assert.equal(result.status, 201, protectedApiDiagnostic("protected All-Bot Bot insertion", result));
    added.push(query(`SELECT id FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)}`));
  }
  assert.ok(added.every(Boolean), "all four server generated Bot seat rows are present");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat>=0
    AND controller_type='bot' AND is_test_player=0 AND token_hash LIKE 'bot:no-login:%'`), "4",
    "the protected All-Bot controller adds four genuine, non-test Bot seats");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(lobby.hostId)}
    AND seat=-1 AND controller_type='test' AND is_test_player=1`), "1",
    "the controller remains outside the player seats");
  const beforeFifth = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const fifth = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
  assert.equal(fifth.status, 409, "the protected All-Bot room refuses a fifth seat");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat>=0 AND controller_type='bot' AND is_test_player=0`), "4");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), beforeFifth,
    "the denied fifth Bot does not reserve or commit a canonical mutation");

  const removed = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId: added[0] });
  assert.equal(removed.status, 200, protectedApiDiagnostic("protected All-Bot Bot removal", removed));
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(added[0])}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND seat>=0 AND controller_type='bot' AND is_test_player=0`), "3");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: rolls back failed genuine Bot insertion and removal batches", { timeout: 30_000 }, async () => {
  const lobby = await createProtectedLobby("Protected Bot Rollback Host");
  const controlBeforeAdd = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const initialControl = controlBeforeAdd.split(":").map(Number);
  const addTrigger = "fnd_port01c_abort_bot_insert";
  sql(`CREATE TRIGGER ${addTrigger} BEFORE INSERT ON players WHEN NEW.room_id=${quote(lobby.roomId)} AND NEW.controller_type='bot'
    BEGIN SELECT RAISE(ABORT, 'fnd_port01c_injected_bot_insert_failure'); END`);
  try {
    const failedAdd = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId: crypto.randomUUID() });
    assert.equal(failedAdd.status, 503, protectedApiDiagnostic("injected protected Bot insertion failure", failedAdd));
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_type='bot'`), "0",
      "the failed insertion batch leaves no genuine Bot seat");
    const afterFailedAdd = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`).split(":").map(Number);
    assert.deepEqual([afterFailedAdd[0], afterFailedAdd[1], afterFailedAdd[3], afterFailedAdd[4]],
      [initialControl[0], initialControl[1], initialControl[3], initialControl[4]],
    "the failed insertion batch changes no S/P state and does not acknowledge an uncommitted write");
    assert.equal(afterFailedAdd[2], initialControl[2] + 1, "the one allocated but uncommitted sequence remains recoverable");
    assert.equal(query(`SELECT sequence || ':' || operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "1:f1.w02.add_bot:registered",
      "the failed D1 effect remains an explicit registered recovery obligation, never a false committed receipt");
    assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${addTrigger}`);
  }

  const recoveredFailedAdd = await canonicalPermitTestCall("expire-and-deliver-alarm", lobby);
  assert.equal(recoveredFailedAdd.status, 200, "the existing DO Alarm safely expires the failed registered insertion");
  assert.equal(recoveredFailedAdd.data?.entryCount, 0, "the expired failed insertion is sealed, ACKed, and reclaimed");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`),
    `${initialControl[0]}:${initialControl[1]}:1:1:1`, "the failed operation recovers through the durable prefix without fabricating a game revision");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the expired failed insertion leaves no outstanding D1 permit");

  const requestId = crypto.randomUUID();
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)}`), "0",
    "the recovered operation starts with a fresh client request identity");
  const added = await requestOnce("add_bot", { code: lobby.code, token: lobby.token, requestId });
  const recoveredBotCount = query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)} AND controller_type='bot' AND is_test_player=0`);
  assert.equal(recoveredBotCount, "1", `the next authorized operation recovers the prior reserved sequence and inserts one Bot (HTTP ${added.status})`);
  assert.equal(added.status, 201, protectedApiDiagnostic("protected Bot removal rollback fixture", added));
  const afterRecoveredAdd = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`).split(":").map(Number);
  assert.equal(afterRecoveredAdd[0], initialControl[0] + 1, "recovery commits the next exact game revision once");
  assert.equal(afterRecoveredAdd[1], initialControl[1] + 1, "recovery commits the next exact projection revision once");
  assert.equal(afterRecoveredAdd[2], afterRecoveredAdd[3]);
  assert.equal(afterRecoveredAdd[3], afterRecoveredAdd[4], "the recovered lobby write reaches its exact durable ACK");
  const botId = query(`SELECT id FROM players WHERE room_id=${quote(lobby.roomId)} AND controller_request_id=${quote(requestId)}`);
  const controlBeforeRemove = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const beforeFailedRemove = controlBeforeRemove.split(":").map(Number);
  const removeTrigger = "fnd_port01c_abort_bot_delete";
  sql(`CREATE TRIGGER ${removeTrigger} BEFORE DELETE ON players WHEN OLD.id=${quote(botId)}
    BEGIN SELECT RAISE(ABORT, 'fnd_port01c_injected_bot_delete_failure'); END`);
  try {
    const failedRemove = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId });
    assert.equal(failedRemove.status, 503, protectedApiDiagnostic("injected protected Bot removal failure", failedRemove));
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(botId)} AND controller_type='bot' AND is_test_player=0`), "1",
      "the failed removal batch retains its exact genuine Bot seat");
    const afterFailedRemove = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`).split(":").map(Number);
    assert.deepEqual([afterFailedRemove[0], afterFailedRemove[1], afterFailedRemove[3], afterFailedRemove[4]],
      [beforeFailedRemove[0], beforeFailedRemove[1], beforeFailedRemove[3], beforeFailedRemove[4]],
    "the failed removal batch changes no S/P state and does not acknowledge an uncommitted write");
    assert.equal(afterFailedRemove[2], beforeFailedRemove[2] + 1, "the single failed removal sequence remains available for bounded reconciliation");
    assert.equal(query(`SELECT sequence || ':' || operation_kind || ':' || state FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`),
      `${beforeFailedRemove[2] + 1}:f1.w02.remove_bot:registered`, "the failed removal retains its explicit registered recovery obligation");
    assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  } finally {
    sql(`DROP TRIGGER IF EXISTS ${removeTrigger}`);
  }
  const recoveredFailedRemove = await canonicalPermitTestCall("expire-and-deliver-alarm", lobby);
  assert.equal(recoveredFailedRemove.status, 200, "the existing DO Alarm safely expires the failed registered removal");
  assert.equal(recoveredFailedRemove.data?.entryCount, 0, "the expired failed removal is sealed, ACKed, and reclaimed");
  const afterFailedRemoveRecovery = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`).split(":").map(Number);
  assert.deepEqual(afterFailedRemoveRecovery, [beforeFailedRemove[0], beforeFailedRemove[1], beforeFailedRemove[2] + 1,
    beforeFailedRemove[2] + 1, beforeFailedRemove[2] + 1], "failed removal recovers as an acknowledged no-effect permit without deleting the Bot");
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(botId)} AND controller_type='bot' AND is_test_player=0`), "1",
    "expiring the failed removal does not alter the Bot seat");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0");

  const retryRemove = await requestOnce("remove_bot", { code: lobby.code, token: lobby.token, botId });
  assert.equal(retryRemove.status, 200, protectedApiDiagnostic("protected Bot removal after bounded failure recovery", retryRemove));
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)} AND id=${quote(botId)}`), "0",
    "a later canonical operation reconciles the failed attempt and removes the Bot once");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`),
    `${beforeFailedRemove[0] + 1}:${beforeFailedRemove[1] + 1}:${beforeFailedRemove[2] + 2}:${beforeFailedRemove[2] + 2}:${beforeFailedRemove[2] + 2}`,
    "the retried removal commits and reaches its exact subsequent lobby ACK");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: applies the exact controller-session coverage rule to protected heartbeats", { timeout: 30_000 }, async () => {
  const testRoster = await createStaleProtectedLobby("Protected Test Roster Heartbeat Host");
  const testSeats = await request("add_test_players", { code: testRoster.code, token: testRoster.token });
  assert.equal(testSeats.status, 200, `${protectedApiDiagnostic("protected host-controlled Test roster", testSeats)}; error=${testSeats.data?.error ?? "unavailable"}; ${protectedCanonicalDiagnostic(testRoster.roomId)}`);
  assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(testRoster.roomId)} AND token_hash=(SELECT token_hash FROM players WHERE id=${quote(testRoster.hostId)})`), "4",
    "the authorized Test controller session covers the complete roster");
  const staleHost = Number(query(`SELECT connected_at FROM players WHERE id=${quote(testRoster.hostId)} AND room_id=${quote(testRoster.roomId)}`));
  assert.ok(staleHost < Date.now() - 60_000, "the host row remains stale after the legal Test-seat operation");
  const testRoomBefore = query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(testRoster.roomId)}`);
  const testPlayersBefore = tableRowsJsonOmitting("players", `room_id=${quote(testRoster.roomId)}`, ["connected_at"]);
  const testPresenceBefore = query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
    FROM players WHERE room_id=${quote(testRoster.roomId)} AND token_hash=(SELECT token_hash FROM players WHERE id=${quote(testRoster.hostId)})`);
  const testControlBefore = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(testRoster.roomId)}`);
  const coveredHeartbeat = await requestOnce("heartbeat", { code: testRoster.code, token: testRoster.token });
  assert.equal(coveredHeartbeat.status, 200, protectedApiDiagnostic("fully covered Test controller heartbeat", coveredHeartbeat));
  assert.equal(Number(query(`SELECT connected_at FROM players WHERE id=${quote(testRoster.hostId)} AND room_id=${quote(testRoster.roomId)}`)), staleHost,
    "a controller whose authenticated session covers every seat does not update presence rows");
  assert.equal(query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
    FROM players WHERE room_id=${quote(testRoster.roomId)} AND token_hash=(SELECT token_hash FROM players WHERE id=${quote(testRoster.hostId)})`), testPresenceBefore,
    "no matching Test-controller session row is refreshed when the session covers the full roster");
  assert.equal(query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(testRoster.roomId)}`), testRoomBefore);
  assert.ok(tableRowsJsonOmitting("players", `room_id=${quote(testRoster.roomId)}`, ["connected_at"]) === testPlayersBefore,
    "Test controller player identity remains unchanged; values withheld");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(testRoster.roomId)}`), testControlBefore);

  const allBot = await createStaleProtectedLobby("Protected All-Bot Heartbeat Host");
  const enabled = await requestOnce("enable_all_bot_test_mode", { code: allBot.code, token: allBot.token });
  assert.equal(enabled.status, 200, protectedApiDiagnostic("All-Bot heartbeat setup", enabled));
  const added = await requestOnce("add_bot", { code: allBot.code, token: allBot.token, requestId: crypto.randomUUID() });
  assert.equal(added.status, 201, protectedApiDiagnostic("All-Bot heartbeat Bot setup", added));
  const allBotHostBefore = Number(query(`SELECT connected_at FROM players WHERE id=${quote(allBot.hostId)} AND room_id=${quote(allBot.roomId)}`));
  assert.ok(allBotHostBefore < Date.now() - 60_000, "All-Bot conversion preserves the stale controller timestamp");
  const allBotPlayersBefore = tableRowsJsonOmitting("players", `room_id=${quote(allBot.roomId)}`, ["connected_at"]);
  const allBotBotPresenceBefore = query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
    FROM players WHERE room_id=${quote(allBot.roomId)} AND controller_type='bot'`);
  const allBotControlBefore = query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(allBot.roomId)}`);
  const allBotHeartbeat = await requestOnce("heartbeat", { code: allBot.code, token: allBot.token });
  assert.equal(allBotHeartbeat.status, 200, protectedApiDiagnostic("non-roster All-Bot controller heartbeat", allBotHeartbeat));
  assert.ok(Number(query(`SELECT connected_at FROM players WHERE id=${quote(allBot.hostId)} AND room_id=${quote(allBot.roomId)}`)) >= Date.now() - 5_000,
    "a non-seated All-Bot controller is refreshed because its session does not cover the genuine Bot roster");
  assert.ok(tableRowsJsonOmitting("players", `room_id=${quote(allBot.roomId)}`, ["connected_at"]) === allBotPlayersBefore,
    "All-Bot player identity remains unchanged; values withheld");
  assert.equal(query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
    FROM players WHERE room_id=${quote(allBot.roomId)} AND controller_type='bot'`), allBotBotPresenceBefore,
    "the non-roster All-Bot controller heartbeat does not refresh Bot seats");
  assert.equal(query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(allBot.roomId)}`), allBotControlBefore);
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(allBot.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(allBot.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(allBot.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(allBot.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: heartbeats the current protected session using only the existing scope-3 presence write", async () => {
  const boundaryNow = 1_000_000;
  assert.equal(shouldRefreshCanonicalHeartbeat(boundaryNow - 59_999, boundaryNow), false,
    "a 59,999 ms old presence is still inside the throttle window");
  assert.equal(shouldRefreshCanonicalHeartbeat(boundaryNow - 60_000, boundaryNow), false,
    "the exact 60,000 ms boundary is not eligible because the production predicate is strict");
  assert.equal(shouldRefreshCanonicalHeartbeat(boundaryNow - 60_001, boundaryNow), true,
    "a 60,001 ms old presence is eligible");
  const lobby = await createStaleProtectedLobby("Protected Heartbeat Host");
  const originalRoom = query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(lobby.roomId)}`);
  const originalRoster = tableRowsJsonOmitting("players", `room_id=${quote(lobby.roomId)}`, ["connected_at"]);
  const beforeConnectedAt = Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`));
  assert.ok(beforeConnectedAt < Date.now() - 60_000, "the existing local fixture creates an actually stale authorized session");
  const originalControl = query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);

  const heartbeat = await requestOnce("heartbeat", { code: lobby.code, token: lobby.token });

  const heartbeatWitness = `connectedAtAdvanced=${Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`)) >= Date.now() - 5_000}; scratch=${query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`)}; control=${query(`SELECT scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`)}`;
  assert.equal(heartbeat.status, 200, `${protectedApiDiagnostic("protected scope-3 heartbeat", heartbeat)}; ${heartbeatWitness}`);
  assert.ok(Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`)) >= Date.now() - 5_000,
    "an eligible current session receives the server sampled presence timestamp");
  assert.equal(query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(lobby.roomId)}`), originalRoom,
    "the heartbeat leaves room identity and activity unchanged");
  assert.ok(tableRowsJsonOmitting("players", `room_id=${quote(lobby.roomId)}`, ["connected_at"]) === originalRoster,
    "the heartbeat changes no player field except connected_at; values withheld");
  assert.equal(query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), originalControl,
    "the scope-3 presence write leaves S/P and canonical control unchanged");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the q0 scope marker is removed at the end of the batch");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0",
    "the presence heartbeat does not allocate a game permit");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: executes current scope-3 heartbeats with four-seat and maximum six-seat rosters", { timeout: 60_000 }, async () => {
  for (const rosterSize of [4, 6]) {
    const lobby = await createStaleProtectedLobby(`Protected ${rosterSize}-Seat Heartbeat Host`);
    const added = await request("add_test_players", { code: lobby.code, token: lobby.token, count: rosterSize - 1 });
    assert.equal(added.status, 200, protectedApiDiagnostic(`protected ${rosterSize}-seat heartbeat roster`, added));
    assert.equal(query(`SELECT COUNT(*) FROM players WHERE room_id=${quote(lobby.roomId)}`), String(rosterSize),
      `the real protected Worker fixture has exactly ${rosterSize} authorized seats`);

    const presenceBefore = query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
      FROM players WHERE room_id=${quote(lobby.roomId)}`);
    const controlBefore = query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
    const heartbeat = await requestOnce("heartbeat", { code: lobby.code, token: lobby.token });
    assert.equal(heartbeat.status, 200, protectedApiDiagnostic(`protected ${rosterSize}-seat scope-3 heartbeat`, heartbeat));
    assert.equal(query(`SELECT COUNT(*) || ':' || MIN(connected_at) || ':' || MAX(connected_at) || ':' || SUM(connected_at)
      FROM players WHERE room_id=${quote(lobby.roomId)}`), presenceBefore,
    `the fully covered controller heartbeat leaves all ${rosterSize} presence rows unchanged`);
    assert.equal(query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through
      FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), controlBefore,
    `the ${rosterSize}-seat heartbeat leaves canonical control unchanged`);
    assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0",
      `the ${rosterSize}-seat heartbeat leaves no scope marker`);
    assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0",
      `the ${rosterSize}-seat heartbeat uses no game permit`);
  }
});

registerProtectedRuntimeTest("FND-PORT-01C PROTECTED: concurrent current heartbeats never rewind presence or alter gameplay state", { timeout: 30_000 }, async () => {
  const lobby = await createStaleProtectedLobby("Concurrent Protected Heartbeat Host");
  const roomBefore = query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(lobby.roomId)}`);
  const playersBefore = tableRowsJsonOmitting("players", `room_id=${quote(lobby.roomId)}`, ["connected_at"]);
  const controlBefore = query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`);
  const windowsBefore = query(`SELECT (SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(lobby.roomId)}) || ':' ||
    (SELECT COUNT(*) FROM shared_response_window_submissions WHERE room_id=${quote(lobby.roomId)})`);
  const beforeConnectedAt = Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`));
  assert.ok(beforeConnectedAt < Date.now() - 60_000, "the concurrent fixture begins stale");

  const responses = await Promise.all(Array.from({ length: 8 }, () => requestOnce("heartbeat", { code: lobby.code, token: lobby.token })));
  assert.ok(responses.some((response) => response.status === 200), "at least one current heartbeat is confirmed");
  assert.ok(responses.every((response) => response.status === 200 || response.status === 409 || response.status === 503),
    "a losing stale pre-read may return only the existing conflict or retryable outcome");
  assert.ok(Number(query(`SELECT connected_at FROM players WHERE id=${quote(lobby.hostId)} AND room_id=${quote(lobby.roomId)}`)) >= beforeConnectedAt,
    "a concurrent stale snapshot cannot rewind the committed presence timestamp");
  assert.equal(query(`SELECT id || ':' || code || ':' || status || ':' || COALESCE(last_activity_at, -1) || ':' || write_protocol FROM rooms WHERE id=${quote(lobby.roomId)}`), roomBefore);
  assert.ok(tableRowsJsonOmitting("players", `room_id=${quote(lobby.roomId)}`, ["connected_at"]) === playersBefore,
    "concurrent heartbeats do not change player data other than presence time; values withheld");
  assert.equal(query(`SELECT protocol || ':' || lifecycle || ':' || scheduler_initialized || ':' || scheduling_revision || ':' || projection_revision || ':' || reserved_high || ':' || sealed_through || ':' || acked_through FROM canonical_room_control WHERE room_uuid=${quote(lobby.roomId)}`), controlBefore);
  assert.equal(query(`SELECT (SELECT COUNT(*) FROM negation_window_submissions WHERE room_id=${quote(lobby.roomId)}) || ':' ||
    (SELECT COUNT(*) FROM shared_response_window_submissions WHERE room_id=${quote(lobby.roomId)})`), windowsBefore);
  assert.equal(query(`SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_work WHERE room_id=${quote(lobby.roomId)}`), "0");
  assert.equal(query(`SELECT COUNT(*) FROM bot_room_scheduler WHERE room_id=${quote(lobby.roomId)}`), "0");
});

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
