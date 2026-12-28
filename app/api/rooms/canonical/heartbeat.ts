import type { CanonicalControlRow, CanonicalPlayerRow, CanonicalRoomRow, CanonicalSnapshot, CanonicalStatement } from "./contracts";
import { readCanonicalSnapshot } from "./room-snapshot";

const ROOM_COLUMNS = [
  "id", "code", "host_player_id", "status", "max_players", "created_at", "last_activity_at", "turn_seat", "turn_epoch",
  "turn_start_public_sequence", "phase", "deck_json", "discard_json", "log_json", "pending_json",
  "shared_response_commit_id", "skill_state_json", "causal_envelope_json", "test_room",
  "test_hand_preset_json", "test_hand_config_revision", "write_protocol",
] as const;

const PLAYER_COLUMNS = [
  "id", "room_id", "name", "token_hash", "seat", "role", "ready", "hero", "hp", "max_hp",
  "hero_options_json", "hand_json", "judgement_json", "equipment_json", "alive", "is_test_player",
  "controller_type", "controller_request_id", "connected_at",
] as const;

const CONTROL_COLUMNS = [
  "room_uuid", "protocol", "lifecycle", "scheduler_initialized", "scheduling_revision", "projection_revision",
  "reserved_high", "sealed_through", "acked_through",
] as const;

const roomValues = (room: CanonicalRoomRow) => [
  room.id, room.code, room.host_player_id, room.status, room.max_players, room.created_at, room.last_activity_at, room.turn_seat,
  room.turn_epoch, room.turn_start_public_sequence, room.phase, room.deck_json, room.discard_json,
  room.log_json, room.pending_json, room.shared_response_commit_id, room.skill_state_json,
  room.causal_envelope_json, room.test_room, room.test_hand_preset_json, room.test_hand_config_revision,
  room.write_protocol,
] as const;

const playerValues = (player: CanonicalPlayerRow) => [
  player.id, player.room_id, player.name, player.token_hash, player.seat, player.role, player.ready, player.hero,
  player.hp, player.max_hp, player.hero_options_json, player.hand_json, player.judgement_json,
  player.equipment_json, player.alive, player.is_test_player, player.controller_type,
  player.controller_request_id, player.connected_at,
] as const;

const controlValues = (control: CanonicalControlRow) => [
  control.room_uuid, control.protocol, control.lifecycle, control.scheduler_initialized, control.scheduling_revision,
  control.projection_revision, control.reserved_high, control.sealed_through, control.acked_through,
] as const;

export function shouldRefreshCanonicalHeartbeat(connectedAt: number, now: number): boolean {
  return Number.isSafeInteger(connectedAt) && Number.isSafeInteger(now) && now >= 0
    && connectedAt < now - 60_000;
}

const statement = (sql: string, values: readonly (string | number | null)[] = []): CanonicalStatement => ({ sql, values });

function exactRowPredicate(alias: string, columns: readonly string[], first: number): string {
  const current = columns.map((column) => `${alias}.${column}`).join(", ");
  const expected = columns.map((_, index) => `?${first + index}`).join(", ");
  return `NOT EXISTS(SELECT ${current} EXCEPT SELECT ${expected})`;
}

function exactRosterPredicate(alias: string, columns: readonly string[], jsonParameter: number): string {
  const current = columns.map((column) => `${alias}.${column}`).join(", ");
  const expected = columns.map((_, index) => `json_extract(expected_player.value, '$[${index}]')`).join(", ");
  // players.id is unique; paired with the explicit row count, this one-way set check proves exact roster equality.
  return `AND NOT EXISTS(SELECT ${current} FROM players ${alias} WHERE ${alias}.room_id = r.id
    EXCEPT SELECT ${expected} FROM json_each(?${jsonParameter}) AS expected_player)`;
}

function coveredController(snapshot: CanonicalSnapshot, tokenHash: string): boolean {
  const sessions = snapshot.players.filter((player) => player.token_hash === tokenHash);
  const host = snapshot.players.find((player) => player.id === snapshot.room.host_player_id);
  const controllerOnly = Boolean(snapshot.room.test_room && host && host.seat < 0
    && host.controller_type === "test" && host.is_test_player === 1);
  const isTestController = sessions.some((player) => player.id === snapshot.room.host_player_id)
    && (sessions.length > 1 || controllerOnly);
  return isTestController && sessions.length === snapshot.players.length;
}

function sameExceptConnection(left: CanonicalPlayerRow, right: CanonicalPlayerRow): boolean {
  return JSON.stringify({ ...left, connected_at: 0 }) === JSON.stringify({ ...right, connected_at: 0 });
}

function exactSnapshotAfterHeartbeat(original: CanonicalSnapshot, current: CanonicalSnapshot, tokenHash: string, now: number): boolean {
  const controlBefore = original.protocol.kind === "protected" ? original.protocol.control : null;
  const controlNow = current.protocol.kind === "protected" ? current.protocol.control : null;
  if (!controlBefore || !controlNow || JSON.stringify(original.room) !== JSON.stringify(current.room)
    || JSON.stringify(controlBefore) !== JSON.stringify(controlNow) || current.scratchCount !== 0
    || current.players.length !== original.players.length || current.work.length !== original.work.length
    || current.scheduler?.room_id !== original.scheduler?.room_id
    || original.work.some((row, index) => JSON.stringify(row) !== JSON.stringify(current.work[index]))
    || JSON.stringify(original.scheduler) !== JSON.stringify(current.scheduler)) return false;
  const skip = coveredController(original, tokenHash);
  return original.players.every((before) => {
    const after = current.players.find((player) => player.id === before.id);
    if (!after || !sameExceptConnection(before, after)) return false;
    if (before.token_hash !== tokenHash) return after.connected_at === before.connected_at;
    if (!skip && shouldRefreshCanonicalHeartbeat(before.connected_at, now)) return after.connected_at >= now;
    return after.connected_at >= before.connected_at;
  });
}

export function buildCanonicalHeartbeatStatements(snapshot: CanonicalSnapshot, tokenHash: string, now: number): readonly CanonicalStatement[] {
  if (snapshot.protocol.kind !== "protected") throw new TypeError("Protected heartbeat scope required.");
  const room = snapshot.room;
  const control = snapshot.protocol.control;
  const skipPresenceWrite = coveredController(snapshot, tokenHash);
  const roomStart = 2;
  const controlStart = roomStart + ROOM_COLUMNS.length;
  const rosterCount = controlStart + CONTROL_COLUMNS.length;
  const sessionHash = rosterCount + 1;
  const playersJsonParameter = sessionHash + 1;
  const exactRoom = exactRowPredicate("r", ROOM_COLUMNS, roomStart);
  const exactControl = exactRowPredicate("c", CONTROL_COLUMNS, controlStart);
  const exactPlayers = exactRosterPredicate("p", PLAYER_COLUMNS, playersJsonParameter);
  const scopeValues: (string | number | null)[] = [room.id, ...roomValues(room), ...controlValues(control), snapshot.players.length,
    tokenHash, JSON.stringify(snapshot.players.map((player) => playerValues(player)))];
  const expectedRows = snapshot.players.map((player) => ({ ...player,
    ...(player.token_hash === tokenHash && !coveredController(snapshot, tokenHash)
      && shouldRefreshCanonicalHeartbeat(player.connected_at, now)
      ? { connected_at: now } : {}),
  }));
  const expectedUpdates = expectedRows.filter((player, index) => player.connected_at !== snapshot.players[index]?.connected_at).length;
  const postRoomStart = 2;
  const postControlStart = postRoomStart + ROOM_COLUMNS.length;
  const postPlayersJsonParameter = postControlStart + CONTROL_COLUMNS.length;
  const postRosterCount = postPlayersJsonParameter + 1;
  const postExpectedUpdates = postRosterCount + 1;
  const exactPostPlayers = exactRosterPredicate("p", PLAYER_COLUMNS, postPlayersJsonParameter);
  const postValues: (string | number | null)[] = [room.id, ...roomValues(room), ...controlValues(control),
    JSON.stringify(expectedRows.map((player) => playerValues(player))), expectedRows.length, expectedUpdates];

  return [
    statement(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
      SELECT ?1, 0, 0, 3, CASE WHEN EXISTS(SELECT 1 FROM canonical_room_control c JOIN rooms r ON r.id = c.room_uuid
        WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active'
          AND ${exactRoom} AND ${exactControl}
          AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?${rosterCount}
          AND EXISTS(SELECT 1 FROM players session WHERE session.room_id = r.id AND session.token_hash = ?${sessionHash})
          ${exactPlayers}
          AND NOT EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1)) THEN 1 ELSE 0 END`, scopeValues),
    statement(`UPDATE players SET connected_at = ?1
      WHERE room_id = ?2 AND token_hash = ?3 AND connected_at < ?4 AND ?5 = 1
        AND EXISTS(SELECT 1 FROM canonical_heartbeat_scope WHERE room_uuid = ?2)`,
    [now, room.id, tokenHash, now - 60_000, skipPresenceWrite ? 0 : 1]),
    statement(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
      VALUES(?1, 0, 1, changes(), CASE WHEN changes() = ?2 THEN 1 ELSE 0 END)`, [room.id, expectedUpdates]),
    statement(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
      SELECT ?1, 0, 2, 1, CASE WHEN EXISTS(SELECT 1 FROM rooms r JOIN canonical_room_control c ON c.room_uuid = r.id
        WHERE r.id = ?1 AND ${exactRowPredicate("r", ROOM_COLUMNS, postRoomStart)}
          AND ${exactRowPredicate("c", CONTROL_COLUMNS, postControlStart)}
          AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?${postRosterCount}
          AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0 AND step_id = 0 AND value = 3 AND ok = 1)
          AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0 AND step_id = 1 AND value = ?${postExpectedUpdates} AND ok = 1)
          ${exactPostPlayers}) THEN 1 ELSE 0 END`,
    postValues),
    statement(`SELECT
        MAX(CASE WHEN step_id = 0 AND value = 3 AND ok = 1 THEN 1 ELSE 0 END) AS scope_ok,
        MAX(CASE WHEN step_id = 1 AND value = ?2 AND ok = 1 THEN 1 ELSE 0 END) AS update_ok,
        MAX(CASE WHEN step_id = 2 AND value = 1 AND ok = 1 THEN 1 ELSE 0 END) AS post_ok,
        COUNT(*) AS step_count
      FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0`, [room.id, expectedUpdates]),
    statement("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0", [room.id]),
    statement(`SELECT c.protocol, c.lifecycle, c.scheduler_initialized, c.scheduling_revision, c.projection_revision,
        c.reserved_high, c.sealed_through, c.acked_through,
        (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = c.room_uuid) AS scratch_count
      FROM canonical_room_control c WHERE c.room_uuid = ?1`, [room.id]),
  ];
}

export type CanonicalHeartbeatResult =
  | { kind: "ok"; changedRows: number }
  | { kind: "blocked"; status: 403 | 409 | 503 };

export async function executeCanonicalHeartbeat(database: D1Database, roomUuid: string, roomCode: string,
  tokenHash: string, now: number): Promise<CanonicalHeartbeatResult> {
  if (!/^[0-9a-f]{64}$/.test(tokenHash) || !Number.isSafeInteger(now) || now < 0) {
    return { kind: "blocked", status: 403 };
  }
  const initial = await readCanonicalSnapshot(database, roomUuid, roomCode);
  if (initial.kind !== "snapshot" || initial.snapshot.protocol.kind !== "protected") {
    return { kind: "blocked", status: initial.kind === "missing" ? 403 : 503 };
  }
  const snapshot = initial.snapshot;
  const sessions = snapshot.players.filter((player) => player.token_hash === tokenHash);
  if (!sessions.length) return { kind: "blocked", status: 403 };
  const control = snapshot.protocol.control;
  const eligible = !coveredController(snapshot, tokenHash)
    ? sessions.filter((player) => shouldRefreshCanonicalHeartbeat(player.connected_at, now)).length : 0;
  try {
    const statements = buildCanonicalHeartbeatStatements(snapshot, tokenHash, now);
    const results = await database.batch(statements
      .map(({ sql, values }) => database.prepare(sql).bind(...values)));
    const proof = results[4]?.results?.[0] as { scope_ok?: number; update_ok?: number; post_ok?: number; step_count?: number } | undefined;
    const cleanup = results[5] as D1Result | undefined;
    const receipt = results.at(-1) as D1Result<CanonicalControlRow & { scratch_count: number }> | undefined;
    const row = receipt?.results?.[0];
    if (!proof || proof.scope_ok !== 1 || proof.update_ok !== 1 || proof.post_ok !== 1 || proof.step_count !== 3
      || (cleanup?.meta?.changes ?? -1) !== 3 || !row || row.protocol !== control.protocol || row.lifecycle !== control.lifecycle
      || row.scheduler_initialized !== control.scheduler_initialized || row.scheduling_revision !== control.scheduling_revision
      || row.projection_revision !== control.projection_revision || row.reserved_high !== control.reserved_high
      || row.sealed_through !== control.sealed_through || row.acked_through !== control.acked_through
      || row.scratch_count !== 0) {
      return { kind: "blocked", status: 503 };
    }
    return { kind: "ok", changedRows: eligible };
  } catch {
    const current = await readCanonicalSnapshot(database, roomUuid, roomCode);
    if (current.kind === "snapshot" && current.snapshot.protocol.kind === "protected"
      && exactSnapshotAfterHeartbeat(snapshot, current.snapshot, tokenHash, now)) {
      return { kind: "ok", changedRows: eligible };
    }
    if (current.kind === "snapshot" && (current.snapshot.room.code !== snapshot.room.code
      || current.snapshot.room.id !== snapshot.room.id
      || current.snapshot.protocol.kind === "protected" && current.snapshot.protocol.control.scheduling_revision !== control.scheduling_revision)) {
      return { kind: "blocked", status: 409 };
    }
    return { kind: "blocked", status: 503 };
  }
}
