import assert from "node:assert/strict";
import test from "node:test";
import { baseUrl, query, quote, request, sql, state } from "./harness.mjs";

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

registerFlagsRuntimeTest("bot-demo-disabled",
  "FND-PORT-01B FLAGS DISABLED: BOT_DEMO_ENABLED=false while BOT_TEST_MODE_ENABLED=true",
  async () => {
    const lobby = await createFlagsDisabledLobby("Bot Demo Flag Guard Host");
    const before = flagsDisabledState(lobby.roomId);
    assert.equal(before.botWork, "0", "the untouched lobby has no Bot Work before the denied request");

    const denied = await request("enable_all_bot_test_mode", { code: lobby.code, token: lobby.token });
    assert.equal(denied.status, 404, protectedApiDiagnostic("All-Bot conversion with BOT_DEMO_ENABLED=false", denied));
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
