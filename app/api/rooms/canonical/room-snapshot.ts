import type {
  CanonicalControlRow,
  CanonicalPlayerRow,
  CanonicalRoomRow,
  CanonicalSchedulerRow,
  CanonicalSnapshot,
  CanonicalSubmissionRow,
  CanonicalWorkRow,
} from "./contracts";
import { detectCanonicalProtocol, schemaFailureReason } from "./protocol";

const ROOM_SNAPSHOT_SQL = `SELECT r.id, r.code, r.host_player_id, r.status, r.max_players, r.created_at, r.last_activity_at,
 r.turn_seat, r.turn_epoch, r.turn_start_public_sequence, r.phase, r.deck_json, r.discard_json,
 r.log_json, r.pending_json, r.shared_response_commit_id, r.skill_state_json, r.causal_envelope_json,
 r.test_room, r.test_hand_preset_json, r.test_hand_config_revision, r.write_protocol,
 c.room_uuid, c.protocol AS control_protocol, c.lifecycle AS control_lifecycle,
 c.scheduler_initialized, c.scheduling_revision, c.projection_revision, c.reserved_high,
 c.sealed_through, c.acked_through
 FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid = r.id
 WHERE r.id = ?1 AND r.code = ?2`;

const PLAYERS_SQL = `SELECT id, room_id, name, token_hash, seat, role, ready, hero, hp, max_hp,
 hero_options_json, hand_json, judgement_json, equipment_json, alive, is_test_player,
 controller_type, controller_request_id, connected_at
 FROM players WHERE room_id = ?1 ORDER BY seat, id LIMIT 8`;

const SUBMISSIONS_SQL = `SELECT 'shared' AS table_kind, s.room_id, s.window_id, s.player_id, s.submission_json, s.created_at
 FROM shared_response_window_submissions s JOIN rooms r ON r.id = s.room_id
 WHERE r.id = ?1 AND s.window_id = json_extract(r.pending_json, '$.windowId')
 UNION ALL
 SELECT 'negation' AS table_kind, s.room_id, s.window_id, s.player_id, s.submission_json, s.created_at
 FROM negation_window_submissions s JOIN rooms r ON r.id = ?2
 WHERE s.window_id = json_extract(r.pending_json, '$.windowId')
   AND s.player_id IN (SELECT p.id FROM players p WHERE p.room_id = r.id)
 ORDER BY table_kind, room_id, player_id LIMIT 65`;

const RETIRED_NEGATION_SQL = `SELECT 'negation' AS table_kind, s.room_id, s.window_id, s.player_id,
 s.submission_json, s.created_at
 FROM negation_window_submissions s JOIN rooms r ON r.id = s.room_id
 WHERE r.id = ?1 AND r.pending_json IS NULL
 ORDER BY s.window_id, s.player_id LIMIT 7`;

const WORK_SQL = `SELECT decision_id, room_id, bot_id, action_revision, status, attempts, available_at,
 lease_token, lease_until, budget_reserved, error_code, created_at, updated_at
 FROM bot_work WHERE room_id = ?1 ORDER BY decision_id LIMIT 33`;

const SCHEDULER_SQL = `SELECT room_id, lease_token, lease_until, actions_reserved, created_at, updated_at
 FROM bot_room_scheduler WHERE room_id = ?1`;

const SCRATCH_SQL = `SELECT COUNT(*) AS count FROM canonical_tx_step WHERE room_uuid = ?1`;

function rowResult<T>(result: D1Result<T> | undefined): T[] {
  return result?.results ?? [];
}

export type CanonicalSnapshotResult =
  | { kind: "snapshot"; snapshot: CanonicalSnapshot }
  | { kind: "missing" }
  | { kind: "blocked"; reason: ReturnType<typeof schemaFailureReason> };

/** All authorization and dependency rows are read from the primary in one D1 batch snapshot. */
export async function readCanonicalSnapshot(database: D1Database, roomUuid: string, roomCode: string): Promise<CanonicalSnapshotResult> {
  try {
    const results = await database.batch([
      database.prepare(ROOM_SNAPSHOT_SQL).bind(roomUuid, roomCode),
      database.prepare(PLAYERS_SQL).bind(roomUuid),
      database.prepare(SUBMISSIONS_SQL).bind(roomUuid, roomUuid),
      database.prepare(WORK_SQL).bind(roomUuid),
      database.prepare(SCHEDULER_SQL).bind(roomUuid),
      database.prepare(SCRATCH_SQL).bind(roomUuid),
      database.prepare(RETIRED_NEGATION_SQL).bind(roomUuid),
    ]);
    const roomRows = rowResult(results[0] as D1Result<CanonicalRoomRow & {
      room_uuid: string | null;
      control_protocol: number | null;
      control_lifecycle: string | null;
      scheduler_initialized: number | null;
      scheduling_revision: number | null;
      projection_revision: number | null;
      reserved_high: number | null;
      sealed_through: number | null;
      acked_through: number | null;
    }> | undefined);
    const raw = roomRows[0];
    if (!raw) return { kind: "missing" };
    const room: CanonicalRoomRow = {
      id: raw.id, code: raw.code, host_player_id: raw.host_player_id, status: raw.status,
      max_players: raw.max_players, created_at: raw.created_at, last_activity_at: raw.last_activity_at, turn_seat: raw.turn_seat,
      turn_epoch: raw.turn_epoch, turn_start_public_sequence: raw.turn_start_public_sequence,
      phase: raw.phase, deck_json: raw.deck_json, discard_json: raw.discard_json, log_json: raw.log_json,
      pending_json: raw.pending_json, shared_response_commit_id: raw.shared_response_commit_id,
      skill_state_json: raw.skill_state_json, causal_envelope_json: raw.causal_envelope_json,
      test_room: raw.test_room, test_hand_preset_json: raw.test_hand_preset_json,
      test_hand_config_revision: raw.test_hand_config_revision, write_protocol: raw.write_protocol,
    };
    const control: CanonicalControlRow | null = raw.room_uuid === null ? null : {
      room_uuid: raw.room_uuid, protocol: raw.control_protocol!, lifecycle: raw.control_lifecycle!,
      scheduler_initialized: raw.scheduler_initialized!, scheduling_revision: raw.scheduling_revision!,
      projection_revision: raw.projection_revision!, reserved_high: raw.reserved_high!,
      sealed_through: raw.sealed_through!, acked_through: raw.acked_through!,
    };
    const protocol = detectCanonicalProtocol(room, control);
    if (protocol.kind === "blocked") return { kind: "blocked", reason: protocol.reason };

    const players = rowResult(results[1] as D1Result<CanonicalPlayerRow> | undefined);
    const submissions = rowResult(results[2] as D1Result<CanonicalSubmissionRow> | undefined);
    const work = rowResult(results[3] as D1Result<CanonicalWorkRow> | undefined);
    const scheduler = rowResult(results[4] as D1Result<CanonicalSchedulerRow> | undefined)[0] ?? null;
    const scratchCount = rowResult(results[5] as D1Result<{ count: number }> | undefined)[0]?.count;
    const retiredNegationSubmissions = rowResult(results[6] as D1Result<CanonicalSubmissionRow> | undefined);
    if (players.length > 7 || submissions.length > 64 || work.length > 32 || !Number.isSafeInteger(scratchCount)) {
      return { kind: "blocked", reason: "snapshot_invalid" };
    }
    return { kind: "snapshot", snapshot: { protocol, room, players, submissions, retiredNegationSubmissions,
      work, scheduler, scratchCount: scratchCount! } };
  } catch (error) {
    return { kind: "blocked", reason: schemaFailureReason(error) };
  }
}
