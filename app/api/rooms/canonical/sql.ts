import type {
  CanonicalAckWitness,
  CanonicalBootstrapInput,
  CanonicalControlRow,
  CanonicalOperationInput,
  CanonicalPermit,
  CanonicalPlayerRow,
  CanonicalRoomRow,
  CanonicalSealEntry,
  CanonicalSnapshot,
  CanonicalStatement,
} from "./contracts";
import { CANONICAL_MAX_COUNTER, CANONICAL_MAX_OUTSTANDING } from "./contracts";
import { readPaidHandLossResume } from "./paid-checkpoint";
import { MAX_AVAILABLE_CLASSIC_PLAYERS, MAX_BOT_DEMO_ACTIVE_ROOMS, MAX_BOT_SEATS_PER_ROOM, MAX_TEST_BOT_SEATS_PER_ROOM,
  MIN_CLASSIC_PLAYERS } from "../../../../game/room-availability";
import { IMPLEMENTED_STANDARD_HEROES } from "../../../../game/heroes";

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

const ROOM_VALUES = (room: CanonicalRoomRow): readonly (string | number | null)[] => [
  room.id, room.code, room.host_player_id, room.status, room.max_players, room.created_at, room.last_activity_at, room.turn_seat,
  room.turn_epoch, room.turn_start_public_sequence, room.phase, room.deck_json, room.discard_json,
  room.log_json, room.pending_json, room.shared_response_commit_id, room.skill_state_json,
  room.causal_envelope_json, room.test_room, room.test_hand_preset_json, room.test_hand_config_revision,
  room.write_protocol,
];

const PLAYER_VALUES = (player: CanonicalPlayerRow): readonly (string | number | null)[] => [
  player.id, player.room_id, player.name, player.token_hash, player.seat, player.role, player.ready, player.hero,
  player.hp, player.max_hp, player.hero_options_json, player.hand_json, player.judgement_json,
  player.equipment_json, player.alive, player.is_test_player, player.controller_type,
  player.controller_request_id, player.connected_at,
];

const spec = (sql: string, values: readonly (string | number | null)[] = []): CanonicalStatement => ({ sql, values });
const indexedEqualities = (alias: string, columns: readonly string[], first: number) =>
  columns.map((column, index) => `${alias}.${column} IS ?${first + index}`).join(" AND ");

function genuineBotHostPredicate(roomAlias: string, actorParam: number, tokenParam: number, testRoom: number): string {
  const host = `EXISTS(SELECT 1 FROM players host WHERE host.room_id = ${roomAlias}.id
    AND host.id = ?${actorParam} AND host.token_hash = ?${tokenParam}`;
  if (testRoom === 1) return `${roomAlias}.test_room = 1 AND ${host}
    AND host.seat = -1 AND host.controller_type = 'test' AND host.is_test_player = 1)
    AND NOT EXISTS(SELECT 1 FROM players participant WHERE participant.room_id = ${roomAlias}.id
      AND participant.seat >= 0 AND (participant.controller_type IS NOT 'bot' OR participant.is_test_player IS NOT 0))
    AND (SELECT COUNT(*) FROM players participant WHERE participant.room_id = ${roomAlias}.id
      AND participant.seat >= 0) <= ${MAX_TEST_BOT_SEATS_PER_ROOM}`;
  return `${roomAlias}.test_room = 0 AND ${host}
    AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
    AND NOT EXISTS(SELECT 1 FROM players participant WHERE participant.room_id = ${roomAlias}.id
      AND participant.seat >= 0 AND participant.is_test_player = 1)`;
}

function noResponseRowsPredicate(roomAlias: string): string {
  return `NOT EXISTS(SELECT 1 FROM shared_response_window_submissions current WHERE current.room_id = ${roomAlias}.id)
    AND NOT EXISTS(SELECT 1 FROM negation_window_submissions current
      JOIN players participant ON participant.id = current.player_id WHERE participant.room_id = ${roomAlias}.id)`;
}

function guardStep(roomUuid: string, sequence: number, stepId: number, predicate: string,
  extra: readonly (string | number | null)[] = []): CanonicalStatement {
  return spec(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
    VALUES(?1, ?2, ?3, 0, CASE WHEN (${predicate}) THEN 1 ELSE 0 END)`, [roomUuid, sequence, stepId, ...extra]);
}

function guardChanges(roomUuid: string, sequence: number, stepId: number, expected: number): CanonicalStatement {
  return spec(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
    VALUES(?1, ?2, ?3, changes(), CASE WHEN changes() = ?4 THEN 1 ELSE 0 END)`, [roomUuid, sequence, stepId, expected]);
}

function initialScratchGuard(roomUuid: string, sequence: number): CanonicalStatement {
  return guardStep(roomUuid, sequence, 1,
    "NOT EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1)");
}

function exactRoomGuard(room: CanonicalRoomRow, sequence: number, stepId: number): CanonicalStatement {
  const equality = indexedEqualities("r", ROOM_COLUMNS, 4);
  return guardStep(room.id, sequence, stepId,
    `EXISTS(SELECT 1 FROM rooms r WHERE ${equality})`, ROOM_VALUES(room));
}

function playerCountGuard(snapshot: CanonicalSnapshot, sequence: number, stepId: number): CanonicalStatement {
  return guardStep(snapshot.room.id, sequence, stepId,
    "(SELECT COUNT(*) FROM players WHERE room_id = ?4) = ?5",
    [snapshot.room.id, snapshot.players.length]);
}

function exactPlayerGuard(player: CanonicalPlayerRow, sequence: number, stepId: number): CanonicalStatement {
  const equality = indexedEqualities("p", PLAYER_COLUMNS, 4);
  return guardStep(player.room_id, sequence, stepId,
    `EXISTS(SELECT 1 FROM players p WHERE ${equality})`, PLAYER_VALUES(player));
}

function scopePredicate(snapshot: CanonicalSnapshot, permit: CanonicalPermit, input: CanonicalOperationInput): CanonicalStatement {
  const roomFirst = 8;
  const roomEquality = indexedEqualities("r", ROOM_COLUMNS, roomFirst);
  const handoffStep = input.kind === "w04_transition" && Boolean(input.handoff)
    && ["discard_open", "discard_commit", "handoff_wait", "handoff_due", "handoff_advance"].includes(input.transition);
  const roomValues = handoffStep ? [] : ROOM_VALUES(snapshot.room);
  const next = roomFirst + roomValues.length;
  const extra: (string | number | null)[] = [];
  let operation = "";

  if (input.kind === "w14_idle_expiry") {
    extra.push(input.actorId, input.tokenHash, input.now - 300_000);
    operation = `r.write_protocol = 1 AND r.status IN ('lobby', 'playing') AND (r.phase IS NULL OR r.phase <> 'resolving')
      AND (CASE WHEN r.last_activity_at > 0 THEN r.last_activity_at ELSE r.created_at END) <= ?${next + 2}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.controller_type = 'bot')
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w10_judgement_step") {
    extra.push(input.actorId, input.tokenHash, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase ${input.step === "open" ? "LIKE 'draw%'" : "= 'response'"}
      AND r.pending_json IS ?${next + 2}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w10_judgement_record" || input.kind === "w10_judgement_destination"
    || input.kind === "w10_judgement_resume") {
    extra.push(input.actorId, input.expectedPendingJson);
    const token = input.kind === "w10_judgement_record" ? `AND actor.token_hash = ?${next + 2}` : "";
    if (input.kind === "w10_judgement_record") extra.push(input.tokenHash);
    const phase = input.kind === "w10_judgement_record" ? "response" : "resolving";
    const hero = input.kind === "w10_judgement_resume" && input.step === "cavalry_final" ? "ma-chao"
      : input.kind === "w10_judgement_resume" && input.step === "purpose" ? "zhen-ji" : input.kind === "w10_judgement_resume" && input.step === "ganglie_final" ? "xiahou-dun" : "guo-jia";
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = '${phase}'
      AND r.pending_json IS ?${next + 1}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.alive = 1 AND actor.seat >= 0 AND actor.hero = '${hero}' ${token}
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler l WHERE l.room_id = r.id)`;
  } else if (input.kind === "w09_private_choice") {
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND r.shared_response_commit_id IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat >= 0
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n JOIN players p ON p.id = n.player_id WHERE p.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w04_transition") {
    const actorId = next;
    const tokenHash = next + 1;
    const oldTurnSeat = next + 2;
    const oldTurnEpoch = next + 3;
    const oldPhase = next + 4;
    const oldPending = next + 5;
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.expectedPendingJson);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 6;
      const actionRevision = next + 7;
      const workLease = next + 8;
      const roomLease = next + 9;
      const now = next + 10;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken, input.runtimeFence.now);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${now})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${now})`;
    } else if (input.transition === "turn_start") {
      actorFence = `actor.controller_type IN ('human', 'test', 'bot')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END`;
    } else {
      actorFence = `actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END`;
    }
    if (input.handoff) actorFence = `((actor.controller_type = 'human' AND actor.is_test_player = 0)
      OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)
      AND r.write_protocol = 1 AND r.shared_response_commit_id IS NULL`;
    const actorSeat = input.transition === "turn_start" ? `actor.seat = ${input.turnSeat}` : `actor.seat = r.turn_seat`;
    const actorLife = input.handoff?.deadOwner === true
      ? "actor.alive = 0 AND actor.hp = 0 AND r.phase = 'resolving'"
      : "actor.alive = 1";
    operation = `r.status = 'playing' AND r.turn_seat IS ?${oldTurnSeat} AND r.turn_epoch = ?${oldTurnEpoch}
      AND r.phase IS ?${oldPhase} AND r.pending_json IS ?${oldPending}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND ${actorLife} AND actor.seat >= 0 AND ${actorSeat} AND ${actorFence})`;
  } else if (input.kind === "w11_ordinary_damage" || input.kind === "w12_dying" || input.kind === "w12_continue" || input.kind === "w06_recovery" || input.kind === "w13_turn_reaction") {
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${next + 2}
      AND r.turn_epoch = ?${next + 3} AND r.phase IS ?${next + 4} AND r.pending_json IS ?${next + 5}
      AND r.shared_response_commit_id IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat >= 0
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler l WHERE l.room_id = r.id)`;
  } else if (input.kind === "phase_resume") {
    extra.push(input.actorId, input.expectedPendingJson, input.turnEpoch, input.turnSeat);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'resolving'
      AND r.pending_json IS ?${next + 1} AND r.turn_epoch = ?${next + 2} AND r.turn_seat IS ?${next + 3}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.seat = r.turn_seat AND actor.alive = 1 AND actor.hero = 'lu-xun'
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler l WHERE l.room_id = r.id)`;
  } else if (input.kind === "w06_paid_hand_loss_restore") {
    extra.push(input.actorId, input.tokenHash, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.phase = 'response' AND r.pending_json IS ?${next + 2}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat >= 0 AND actor.hero = 'lu-xun'
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))`;
  } else if (input.kind === "w11_kirin") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0) throw new TypeError("The Kirin participants are unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = '${input.stage === "resume" ? "resolving" : "response"}'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat ${input.stage === "open" ? "<>" : "="} r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2
        AND t.step_id = ${10 + targetIndex} AND t.ok = 1)`;
  } else if (input.kind === "w11_frost") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0) throw new TypeError("The Frost Sword participants are unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = '${input.stage === "resume" ? "resolving" : "response"}'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat ${input.stage === "open" ? "<>" : "="} r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2
        AND t.step_id = ${10 + targetIndex} AND t.ok = 1)`;
  } else if (input.kind === "w05_borrowed_sword") {
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND r.shared_response_commit_id IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat >= 0
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w05_yin_yang_choice" || input.kind === "w05_deflection_choice") {
    const actorIndex = snapshot.players.findIndex(p => p.id === input.actorId);
    const sourceIndex = snapshot.players.findIndex(p => p.id === input.sourceId);
    if (actorIndex < 0 || sourceIndex < 0) throw new TypeError("The Yin-Yang participants are unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat <> r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2
        AND t.step_id = ${10 + sourceIndex} AND t.ok = 1)`;
  } else if (input.kind === "w11_green_dragon") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0) throw new TypeError("The Green Dragon participants are unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat ${input.stage === "open" || input.stage === "hit" ? "<>" : "="} r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2
        AND t.step_id = ${10 + targetIndex} AND t.ok = 1)`;
  } else if (input.kind === "w11_axe") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0) throw new TypeError("The Axe participants are unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = '${input.stage === "resume" ? "resolving" : "response"}'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat ${input.stage === "open" ? "<>" : "="} r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2
        AND t.step_id = ${10 + targetIndex} AND t.ok = 1)`;
  } else if ((input.kind === "w11_jijiang_damage" || input.kind === "w11_yin_yang_damage")) {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    if (actorIndex < 0) throw new TypeError("The damage target is unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.token_hash = ?${next + 1} AND actor.alive = 1 AND actor.seat >= 0 AND actor.seat <> r.turn_seat
        AND ((actor.controller_type = 'human' AND actor.is_test_player = 0)
          OR (r.test_room = 1 AND actor.controller_type = 'test' AND actor.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)`;
  } else if (input.kind === "w05_play") {
    const actorId = next;
    const tokenHash = next + 1;
    const turnSeat = next + 2;
    const turnEpoch = next + 3;
    const phase = next + 4;
    const observedAt = next + 5;
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Play actor is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.observedAtMs);
    const responsePending = next + 6;
    const responseMode = input.mode === "jijiang_dodge" || input.mode === "ordinary_dodge" || input.mode === "yin_yang_dodge" || input.mode === "cavalry_dodge";
    if (responseMode) extra.push(input.expectedPendingJson);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 6;
      const actionRevision = next + 7;
      const workLease = next + 8;
      const roomLease = next + 9;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${observedAt})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${observedAt})`;
    } else {
      actorFence = `actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_until > ?${observedAt})`;
    }
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${turnSeat}
      AND r.turn_epoch = ?${turnEpoch} AND r.phase IS ?${phase} AND ${responseMode ? `r.pending_json IS ?${responsePending}` : "r.pending_json IS NULL"}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.alive = 1 AND ${responseMode ? (input.mode === "ordinary_dodge" ? "actor.seat >= 0" : "actor.seat >= 0 AND actor.seat <> r.turn_seat") : `actor.seat = ?${turnSeat}`} AND ${actorFence})
      AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?1
        AND actor_snapshot.sequence = ?2 AND actor_snapshot.step_id = ${actorSnapshotStep}
        AND actor_snapshot.ok = 1)`;
  } else if (input.kind === "w05_lust") {
    const actor = snapshot.players.find(p => p.id === input.actorId);
    const first = snapshot.players.find(p => p.id === input.targetId);
    const second = snapshot.players.find(p => p.id === input.secondTargetId);
    if (!actor || !first || !second) throw new TypeError("The Lust participants are unavailable.");
    const actorStep = 10 + snapshot.players.indexOf(actor), firstStep = 10 + snapshot.players.indexOf(first);
    const secondStep = 10 + snapshot.players.indexOf(second);
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.observedAtMs, input.targetId, input.secondTargetId);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${next + 2}
      AND r.turn_epoch = ?${next + 3} AND r.phase IS ?${next + 4} AND r.pending_json IS NULL
      AND EXISTS(SELECT 1 FROM players a WHERE a.room_id = r.id AND a.id = ?${next} AND a.token_hash = ?${next + 1}
        AND a.hero = 'diao-chan' AND a.alive = 1 AND a.seat = ?${next + 2}
        AND a.controller_type IN ('human', 'test') AND a.is_test_player = CASE WHEN a.controller_type = 'test' THEN 1 ELSE 0 END)
      AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?${next + 6} AND p.alive = 1)
      AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?${next + 7} AND p.alive = 1)
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id AND s.lease_until > ?${next + 5})
      AND ${noResponseRowsPredicate("r")}
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = ${actorStep} AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = ${firstStep} AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = ${secondStep} AND s.ok = 1)`;
  } else if (input.kind === "w05_influencing_attack" || input.kind === "w05_fanjian" || input.kind === "w05_self_sacrifice" || input.kind === "w05_rende" || input.kind === "w05_prodigal_healer" || input.kind === "w05_betrothment" || input.kind === "w05_zhiheng") {
    const actorId = next;
    const tokenHash = next + 1;
    const turnSeat = next + 2;
    const turnEpoch = next + 3;
    const phase = next + 4;
    const observedAt = next + 5;
    const targetId = next + 6;
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    const target = snapshot.players.find((player) => player.id === input.targetId);
    if (!actor || !target) throw new TypeError("The canonical Influencing actor or target is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    const targetSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === target.id);
    const entourage = input.kind === "w05_influencing_attack" && input.mode === "ENTOURAGE_DODGE";
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.observedAtMs, input.targetId, ...(entourage ? [input.expectedPendingJson] : []));
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${turnSeat}
      AND r.turn_epoch = ?${turnEpoch} AND r.phase IS ?${phase} AND r.pending_json IS ${entourage ? `?${next + 7}` : "NULL"}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.alive = 1 AND ${entourage ? "actor.seat >= 0" : `actor.seat = ?${turnSeat}`}
        AND ${input.kind === "w05_zhiheng" ? "actor.hero = 'sun-quan'" : input.kind === "w05_prodigal_healer" ? "actor.hero = 'hua-tuo'" : input.kind === "w05_self_sacrifice" ? "actor.hero = 'huang-gai'" : input.kind === "w05_fanjian" ? "actor.hero = 'zhou-yu'" : input.kind === "w05_betrothment" ? "actor.hero = 'sun-shangxiang'" : input.kind === "w05_rende" ? "actor.hero = 'liu-bei'" : entourage ? "actor.hero = 'cao-cao' AND actor.role = 'Lord'" : "actor.hero = 'liu-bei' AND actor.role = 'Lord'"}
        AND actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_until > ?${observedAt}))
      AND EXISTS(SELECT 1 FROM players target WHERE target.room_id = r.id AND target.id = ?${targetId}
        AND target.alive = 1 ${input.kind === "w05_prodigal_healer" ? "AND target.hp > 0 AND target.hp < target.max_hp" : input.kind === "w05_self_sacrifice" || input.kind === "w05_zhiheng" ? `AND target.id = ?${actorId}` : `AND target.id IS NOT ?${actorId}`} ${entourage ? "AND target.seat = r.turn_seat" : ""})
      AND ${noResponseRowsPredicate("r")}
      AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?1
        AND actor_snapshot.sequence = ?2 AND actor_snapshot.step_id = ${actorSnapshotStep} AND actor_snapshot.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step target_snapshot WHERE target_snapshot.room_uuid = ?1
        AND target_snapshot.sequence = ?2 AND target_snapshot.step_id = ${targetSnapshotStep} AND target_snapshot.ok = 1)`;

  } else if (input.kind === "w05_stratagem_root") {
    const actorId = next;
    const tokenHash = next + 1;
    const turnSeat = next + 2;
    const turnEpoch = next + 3;
    const phase = next + 4;
    const observedAt = next + 5;
    const targetId = next + (input.runtimeFence ? 10 : 6);
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Stratagem actor is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.observedAtMs);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 6;
      const actionRevision = next + 7;
      const workLease = next + 8;
      const roomLease = next + 9;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${observedAt})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${observedAt})`;
    } else {
      actorFence = `actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_until > ?${observedAt})`;
    }
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${turnSeat}
      AND r.turn_epoch = ?${turnEpoch} AND r.phase IS ?${phase} AND r.pending_json IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.alive = 1 AND actor.seat = ?${turnSeat} AND ${actorFence})
      AND EXISTS(SELECT 1 FROM players target WHERE target.room_id = r.id AND target.id = ?${targetId} AND target.alive = 1)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?1
        AND actor_snapshot.sequence = ?2 AND actor_snapshot.step_id = ${actorSnapshotStep}
        AND actor_snapshot.ok = 1)`;
    extra.push(input.targetId);
  } else if (input.kind === "w09_target_hand" || input.kind === "w09_target_card") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0 || actorIndex === targetIndex) throw new TypeError("The target choice is unavailable.");
    extra.push(input.actorId, input.tokenHash, input.targetId, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 3} AND r.turn_epoch = ?${next + 4} AND r.pending_json IS ?${next + 5}
      AND json_valid(r.pending_json) AND json_extract(r.pending_json, '$.kind') = 'target_card'
      AND json_extract(r.pending_json, '$.actorId') = ?${next} AND json_extract(r.pending_json, '$.targetId') = ?${next + 2}
      AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?${next}
        AND p.token_hash = ?${next + 1} AND p.alive = 1 AND p.seat = r.turn_seat
        AND p.controller_type IN ('human', 'test') AND p.is_test_player = CASE WHEN p.controller_type = 'test' THEN 1 ELSE 0 END)
      AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?${next + 2}
        AND p.alive = 1 AND p.seat >= 0 AND p.controller_type IN ('human', 'test')
        AND p.is_test_player = CASE WHEN p.controller_type = 'test' THEN 1 ELSE 0 END)
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2 AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step t WHERE t.room_uuid = ?1 AND t.sequence = ?2 AND t.step_id = ${10 + targetIndex} AND t.ok = 1)
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w09_harvest_step") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    if (actorIndex < 0) throw new TypeError("The Harvest actor is unavailable.");
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson);
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'response'
      AND r.turn_seat IS ?${next + 2} AND r.turn_epoch = ?${next + 3} AND r.pending_json IS ?${next + 4}
      AND json_valid(r.pending_json) AND json_extract(r.pending_json, '$.kind') = 'harvest'
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${next}
        AND actor.alive = 1 AND actor.seat >= 0 AND actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        ${input.step === "choose" ? `AND actor.token_hash = ?${next + 1}` : ""})
      AND EXISTS(SELECT 1 FROM canonical_tx_step a WHERE a.room_uuid = ?1 AND a.sequence = ?2
        AND a.step_id = ${10 + actorIndex} AND a.ok = 1)
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)`;
  } else if (input.kind === "w05_stratagem_continue") {
    const actorId = next;
    const tokenHash = next + 1;
    const turnSeat = next + 2;
    const turnEpoch = next + 3;
    const phase = next + 4;
    const pending = next + 5;
    const observedAt = next + 6;
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Stratagem continuation actor is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    extra.push(input.actorId, input.tokenHash, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.expectedPendingJson, input.observedAtMs);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 7;
      const actionRevision = next + 8;
      const workLease = next + 9;
      const roomLease = next + 10;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${observedAt})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${observedAt})`;
    } else {
      actorFence = `actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_until > ?${observedAt})`;
    }
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.turn_seat IS ?${turnSeat}
      AND r.turn_epoch IS ?${turnEpoch} AND r.phase IS ?${phase} AND r.pending_json IS ?${pending}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.alive = 1 AND actor.seat = ?${turnSeat} AND ${actorFence})
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id)
      AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?1
        AND actor_snapshot.sequence = ?2 AND actor_snapshot.step_id = ${actorSnapshotStep}
        AND actor_snapshot.ok = 1)`;
  } else if (input.kind === "w01_join") {
    const playerId = next;
    const tokenHash = next + 2;
    const seat = next + 3;
    const maxClassic = next + 5;
    extra.push(input.playerId, input.playerName, input.tokenHash, input.seat, input.connectedAt, MAX_AVAILABLE_CLASSIC_PLAYERS);
    operation = `r.status = 'lobby' AND r.test_room = 0 AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND ?${seat} >= 0 AND ?${seat} < MIN(r.max_players, ?${maxClassic})
      AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) < MIN(r.max_players, ?${maxClassic})
      AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?${playerId})
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?${seat})
      AND NOT EXISTS(SELECT 1 FROM players WHERE token_hash = ?${tokenHash})`;
  } else if (input.kind === "w19_ready") {
    const actorId = next;
    const tokenHash = next + 1;
    extra.push(input.actorId, input.tokenHash);
    operation = `r.status = 'lobby' AND EXISTS(SELECT 1 FROM players actor
      WHERE actor.room_id = r.id AND actor.id = ?${actorId} AND actor.token_hash = ?${tokenHash}
      AND actor.id = (SELECT id FROM players WHERE room_id = r.id AND token_hash = ?${tokenHash} ORDER BY seat LIMIT 1))`;
  } else if (input.kind === "w02_enable_all_bot") {
    const actorId = next;
    const tokenHash = next + 1;
    extra.push(input.actorId, input.tokenHash);
    operation = `r.status = 'lobby' AND r.test_room = 0 AND r.host_player_id = ?${actorId}
      AND (SELECT COUNT(*) FROM players member WHERE member.room_id = r.id) = 1
      AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0) = 1
      AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${actorId}
        AND host.token_hash = ?${tokenHash} AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)`;
  } else if (input.kind === "w02_add_test_seats") {
    const seatBindings = input.requestedSeats.flatMap(({ id, name, seat }) => [id, name, seat]);
    const actorId = next + seatBindings.length;
    const tokenHash = actorId + 1;
    const amount = actorId + 2;
    const maxClassic = actorId + 3;
    extra.push(...seatBindings, input.actorId, input.tokenHash, input.requestedSeats.length,
      MAX_AVAILABLE_CLASSIC_PLAYERS);
    const idAndSeatVacancy = input.requestedSeats.map((_, index) => {
      const id = next + index * 3;
      const seat = id + 2;
      return `AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?${id})
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?${seat})`;
    }).join("\n");
    operation = `r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.host_player_id = ?${actorId}
      AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${actorId}
        AND host.token_hash = ?${tokenHash} AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_type = 'bot')
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
      AND (SELECT COUNT(*) FROM players WHERE room_id = r.id AND seat >= 0) + ?${amount} <= MIN(r.max_players, ?${maxClassic})
      ${idAndSeatVacancy}`;
  } else if (input.kind === "w02_add_bot") {
    const actorId = next;
    const hostTokenHash = next + 1;
    const requestId = next + 2;
    const botId = next + 3;
    const botTokenHash = next + 5;
    const seat = next + 6;
    const botSeatLimit = next + 8;
    const classicSeatLimit = next + 9;
    extra.push(input.actorId, input.hostTokenHash, input.requestId, input.botId, input.botName,
      input.botTokenHash, input.seat, input.connectedAt, MAX_TEST_BOT_SEATS_PER_ROOM, MAX_AVAILABLE_CLASSIC_PLAYERS);
    operation = `r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.host_player_id = ?${actorId} AND ${genuineBotHostPredicate("r", actorId, hostTokenHash, snapshot.room.test_room)}
      AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) < r.max_players
      AND ?${seat} >= 0 AND ?${seat} < CASE WHEN r.test_room = 1 THEN ?${botSeatLimit} ELSE MIN(r.max_players, ?${classicSeatLimit}) END
      AND (SELECT COUNT(*) FROM players WHERE room_id = r.id AND controller_type = 'bot') < CASE WHEN r.test_room = 1 THEN ${MAX_TEST_BOT_SEATS_PER_ROOM} ELSE ${MAX_BOT_SEATS_PER_ROOM} END
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?${seat})
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_request_id = ?${requestId})
      AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?${botId})
      AND NOT EXISTS(SELECT 1 FROM players WHERE token_hash = ?${botTokenHash})
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
      AND ${noResponseRowsPredicate("r")}`;
  } else if (input.kind === "w02_remove_bot") {
    const actorId = next;
    const hostTokenHash = next + 1;
    const botId = next + 2;
    extra.push(input.actorId, input.tokenHash, input.botId);
    operation = `r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.host_player_id = ?${actorId} AND ${genuineBotHostPredicate("r", actorId, hostTokenHash, snapshot.room.test_room)}
      AND EXISTS(SELECT 1 FROM players target WHERE target.id = ?${botId} AND target.room_id = r.id
        AND target.seat >= 0 AND target.controller_type = 'bot' AND target.is_test_player = 0
        AND target.token_hash = 'bot:no-login:' || target.id AND target.id <> ?${actorId})
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
      AND ${noResponseRowsPredicate("r")}
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions WHERE player_id = ?${botId})
      AND NOT EXISTS(SELECT 1 FROM negation_window_submissions WHERE player_id = ?${botId})`;
  } else if (input.kind === "w02_enable_test_room") {
    const actorId = next;
    const tokenHash = next + 1;
    const playerCount = next + 2;
    const minPlayers = next + 3;
    const maxClassic = next + 4;
    extra.push(input.actorId, input.tokenHash, snapshot.players.length, MIN_CLASSIC_PLAYERS, MAX_AVAILABLE_CLASSIC_PLAYERS);
    operation = `r.status = 'lobby' AND r.test_room = 0 AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.host_player_id = ?${actorId}
      AND (SELECT COUNT(*) FROM players member WHERE member.room_id = r.id) = ?${playerCount}
      AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0)
        BETWEEN ?${minPlayers} AND MIN(r.max_players, ?${maxClassic})
      AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${actorId}
        AND host.token_hash = ?${tokenHash} AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND NOT EXISTS(SELECT 1 FROM players member WHERE member.room_id = r.id AND (member.seat < 0
        OR (member.id = ?${actorId} AND (member.token_hash IS NOT ?${tokenHash}
          OR member.controller_type IS NOT 'human' OR member.is_test_player IS NOT 0))
        OR (member.id <> ?${actorId} AND (member.token_hash IS NOT ?${tokenHash}
          OR member.controller_type IS NOT 'test' OR member.is_test_player IS NOT 1))))
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_type = 'bot')
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)`;
  } else if (input.kind === "w03_start_heroes") {
    const actorId = next;
    const tokenHash = next + 1;
    extra.push(input.actorId, input.tokenHash);
    let activeBotRoomGuard = "";
    if (input.activeRoomCutoff !== null) {
      const cutoff = next + 2;
      extra.push(input.activeRoomCutoff);
      activeBotRoomGuard = `AND (SELECT COUNT(*) FROM rooms active_room
        WHERE active_room.status IN ('heroes', 'playing') AND active_room.test_room = 0
          AND (active_room.status = 'heroes' OR active_room.phase = 'resolving'
            OR COALESCE(active_room.last_activity_at, active_room.created_at) > ?${cutoff})
          AND EXISTS(SELECT 1 FROM players active_bot WHERE active_bot.room_id = active_room.id
            AND active_bot.controller_type = 'bot' AND active_bot.is_test_player = 0)) < ${MAX_BOT_DEMO_ACTIVE_ROOMS}`;
    }
    const host = `EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id
      AND host.id = ?${actorId} AND host.token_hash = ?${tokenHash}`;
    const ordinaryRoster = `r.test_room = 0 AND ${host} AND host.seat >= 0
      AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND NOT EXISTS(SELECT 1 FROM players member WHERE member.room_id = r.id
        AND member.seat >= 0 AND member.is_test_player = 1)`;
    const hostControlledTestRoster = `r.test_room = 1 AND ${host} AND host.seat >= 0
      AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND (SELECT COUNT(*) FROM players member WHERE member.room_id = r.id)
        = (SELECT COUNT(*) FROM players member WHERE member.room_id = r.id AND member.seat >= 0)
      AND NOT EXISTS(SELECT 1 FROM players member WHERE member.room_id = r.id AND (member.seat < 0
        OR (member.id = ?${actorId} AND (member.token_hash IS NOT ?${tokenHash}
          OR member.controller_type IS NOT 'human' OR member.is_test_player IS NOT 0))
        OR (member.id <> ?${actorId} AND (member.token_hash IS NOT ?${tokenHash}
          OR member.controller_type IS NOT 'test' OR member.is_test_player IS NOT 1))))`;
    const allBotTestRoster = `r.test_room = 1 AND ${host} AND host.seat = -1
      AND host.controller_type = 'test' AND host.is_test_player = 1)
      AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0) = ${MAX_TEST_BOT_SEATS_PER_ROOM}
      AND NOT EXISTS(SELECT 1 FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0
        AND (seated.controller_type IS NOT 'bot' OR seated.is_test_player IS NOT 0))`;
    operation = `r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0) = ${input.assignments.length}
      AND ((${ordinaryRoster}) OR (${hostControlledTestRoster}) OR (${allBotTestRoster}))
      ${activeBotRoomGuard}`;
  } else if (input.kind === "w03_choose_hero") {
    const actorId = next;
    const tokenHash = next + 1;
    const heroId = next + 2;
    extra.push(input.actorId, input.tokenHash, input.heroId);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 3;
      const actionRevision = next + 4;
      const workLease = next + 5;
      const roomLease = next + 6;
      const now = next + 7;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken, input.runtimeFence.now);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${now})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${now})`;
    } else {
      actorFence = `((actor.controller_type = 'human' AND actor.is_test_player = 0)
        OR (actor.controller_type = 'test' AND actor.is_test_player = 1))`;
    }
    operation = `r.status = 'heroes' AND r.phase IS NULL AND r.turn_seat IS NULL AND r.turn_epoch = 0
      AND r.pending_json IS NULL AND r.deck_json IS NULL AND r.discard_json IS NULL
      AND r.log_json IS NULL AND r.skill_state_json IS NULL AND r.causal_envelope_json IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.seat >= 0 AND actor.hero IS NULL
        AND json_valid(actor.hero_options_json)
        AND EXISTS(SELECT 1 FROM json_each(actor.hero_options_json) option
          WHERE json_extract(option.value, '$.id') = ?${heroId})
        AND actor.id = (SELECT current.id FROM players current WHERE current.room_id = r.id
          AND current.seat >= 0 AND current.hero IS NULL
          ORDER BY CASE WHEN current.role = 'Lord' THEN 0 ELSE 1 END, current.seat, current.id LIMIT 1)
        AND ${actorFence})
      AND NOT EXISTS(SELECT 1 FROM players selected WHERE selected.room_id = r.id AND selected.hero = ?${heroId})`;
  } else if (input.kind === "w03_initial_deal") {
    const actorId = next;
    const tokenHash = next + 1;
    extra.push(input.actorId, input.tokenHash);
    let actorFence: string;
    if (input.runtimeFence) {
      const decisionId = next + 2;
      const actionRevision = next + 3;
      const workLease = next + 4;
      const roomLease = next + 5;
      const now = next + 6;
      extra.push(input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
        input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken, input.runtimeFence.now);
      actorFence = `actor.controller_type = 'bot' AND actor.is_test_player = 0
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.decision_id = ?${decisionId}
          AND w.bot_id = actor.id AND w.action_revision = ?${actionRevision} AND w.status = 'claimed'
          AND w.budget_reserved = 1 AND w.lease_token = ?${workLease} AND w.lease_until > ?${now})
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id
          AND s.lease_token = ?${roomLease} AND s.lease_until > ?${now})`;
    } else {
      actorFence = `actor.controller_type IN ('human', 'test')
        AND actor.is_test_player = CASE WHEN actor.controller_type = 'test' THEN 1 ELSE 0 END
        AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status = 'claimed')
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id)`;
    }
    operation = `r.status = 'heroes' AND r.phase IS NULL AND r.turn_seat IS NULL AND r.turn_epoch = 0
      AND r.pending_json IS NULL AND r.deck_json IS NULL AND r.discard_json IS NULL
      AND r.log_json IS NULL AND r.skill_state_json IS NULL AND r.causal_envelope_json IS NULL
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash} AND actor.seat >= 0 AND actor.hero IS NOT NULL
        AND ${actorFence})
      AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0) = ${input.players.length}
      AND NOT EXISTS(SELECT 1 FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0
        AND (seated.role IS NULL OR seated.hero IS NULL))
      AND (SELECT COUNT(DISTINCT seated.hero) FROM players seated WHERE seated.room_id = r.id AND seated.seat >= 0) = ${input.players.length}`;
  } else if (input.kind === "w02_configure_test_hands") {
    const actorId = next;
    const tokenHash = next + 1;
    const expectedRevision = next + 2;
    extra.push(input.actorId, input.tokenHash, input.expectedRevision);
    operation = `r.status = 'lobby' AND r.test_room = 1 AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.test_hand_config_revision = ?${expectedRevision}
      AND r.test_hand_config_revision < 9007199254740991
      AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${actorId}
        AND host.token_hash = ?${tokenHash}
        AND ((host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
          OR (host.seat = -1 AND host.controller_type = 'test' AND host.is_test_player = 1)))
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)`;
  } else if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") {
    const actorId = next;
    const tokenHash = next + 1;
    const windowId = next + 2;
    const authorizedAt = next + 3;
    extra.push(input.actorId, input.tokenHash, input.windowId, input.authorizedAt);
    const pendingKind = input.kind === "w07_shared_submission" ? "shared_response_window" : "negation_window";
    const phase = input.kind === "w07_shared_submission" ? "r.phase IN ('response', 'dying')" : "r.phase = 'response'";
    const eligibleField = input.kind === "w07_shared_submission" ? "eligiblePlayerIds" : "seatOrderPlayerIds";
    operation = `r.status = 'playing' AND ${phase} AND json_valid(r.pending_json)
      AND json_extract(r.pending_json, '$.kind') = '${pendingKind}'
      AND json_extract(r.pending_json, '$.windowId') = ?${windowId}
      AND json_extract(r.pending_json, '$.settlement') IS NULL
      AND json_extract(r.pending_json, '$.deadline') > ?${authorizedAt}
      AND EXISTS(SELECT 1 FROM json_each(r.pending_json, '$.${eligibleField}') eligible WHERE eligible.value = ?${actorId})
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash}${input.kind === "w07_negation_submission" ? " AND actor.alive = 1" : ""})
      `;
  } else if (input.kind === "w08_window_claim") {
    const windowId = next;
    const now = next + 1;
    const pendingJson = next + 2;
    const phase = next + 3;
    extra.push(input.windowId, input.now, snapshot.room.pending_json, snapshot.room.phase);
    const pendingKind = snapshot.room.pending_json === null ? "" : (() => {
      try { return (JSON.parse(snapshot.room.pending_json) as Record<string, unknown>).kind; }
      catch { return ""; }
    })();
    const shared = pendingKind === "shared_response_window";
    const exactKind = shared ? "shared_response_window" : "negation_window";
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase IS ?${phase}
      AND r.pending_json IS ?${pendingJson} AND json_valid(r.pending_json)
      AND json_extract(r.pending_json, '$.kind') = '${exactKind}'
      AND json_extract(r.pending_json, '$.windowId') = ?${windowId}
      AND json_extract(r.pending_json, '$.settlement') IS NULL
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status IN ('pending', 'claimed', 'running'))
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id AND s.lease_until > ?${now})`;

  } else if (input.kind === "w09_window_settle") {
    const windowId = next;
    const claimId = next + 1;
    const now = next + 2;
    const pendingJson = next + 3;
    extra.push(input.windowId, input.claimId, input.now, snapshot.room.pending_json);
    const pendingKind = snapshot.room.pending_json === null ? "" : (() => {
      try { return (JSON.parse(snapshot.room.pending_json) as Record<string, unknown>).kind; }
      catch { return ""; }
    })();
    const exactKind = pendingKind === "shared_response_window" ? "shared_response_window" : "negation_window";
    operation = `r.status = 'playing' AND r.write_protocol = 1 AND r.phase = 'resolving'
      AND r.pending_json IS ?${pendingJson} AND json_valid(r.pending_json)
      AND json_extract(r.pending_json, '$.kind') = '${exactKind}'
      AND json_extract(r.pending_json, '$.windowId') = ?${windowId}
      AND json_extract(r.pending_json, '$.settlement.state') = 'CLAIMED'
      AND json_extract(r.pending_json, '$.settlement.claimId') = ?${claimId}
      AND json_extract(r.pending_json, '$.settlement.leaseUntil') > ?${now}
      AND NOT EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = r.id AND w.status IN ('pending', 'claimed', 'running'))
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = r.id AND s.lease_until > ?${now})`;

  } else {
    operation = "0";
  }

  const permitFirst = 3;
  const s = 6;
  const p = 7;
  const scopedRoom = handoffStep || input.kind === "w03_choose_hero" || input.kind === "w03_initial_deal"
    ? `EXISTS(SELECT 1 FROM canonical_tx_step room_scope WHERE room_scope.room_uuid = ?1
        AND room_scope.sequence = ?2 AND room_scope.step_id = 2 AND room_scope.ok = 1)`
    : (input.kind === "w11_ordinary_damage" || input.kind === "w12_dying" || input.kind === "w12_continue" || input.kind === "w06_recovery" || input.kind === "w13_turn_reaction") || (input.kind === "w11_jijiang_damage" || input.kind === "w11_yin_yang_damage") || input.kind === "w11_kirin" || input.kind === "w11_frost" || input.kind === "w11_axe" || input.kind === "w11_green_dragon" || input.kind === "w05_borrowed_sword" || input.kind === "w05_deflection_choice" || input.kind === "w05_yin_yang_choice" || input.kind === "w05_play" || input.kind === "w05_influencing_attack" || input.kind === "w05_fanjian" || input.kind === "w05_lust" || input.kind === "w05_rende" || input.kind === "w05_prodigal_healer" || input.kind === "w05_betrothment" || input.kind === "w05_zhiheng" || input.kind === "w05_self_sacrifice" || input.kind === "w05_stratagem_root" || input.kind === "w05_stratagem_continue"
      ? `EXISTS(SELECT 1 FROM canonical_tx_step room_scope WHERE room_scope.room_uuid = ?1
          AND room_scope.sequence = ?2 AND room_scope.step_id = 2 AND room_scope.ok = 1)`
    : roomEquality;
  const sql = `INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
    SELECT ?1, ?2, 0, 1, CASE WHEN EXISTS(
      SELECT 1 FROM canonical_room_control c
      JOIN rooms r ON r.id = c.room_uuid
      JOIN canonical_write_permit permit ON permit.room_uuid = c.room_uuid
      WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
        AND c.scheduling_revision = ?${s} AND c.projection_revision = ?${p}
        AND c.scheduling_revision < ${CANONICAL_MAX_COUNTER} AND c.projection_revision < ${CANONICAL_MAX_COUNTER}
        AND c.reserved_high - c.acked_through BETWEEN 0 AND ${CANONICAL_MAX_OUTSTANDING}
        AND permit.sequence = ?2 AND permit.mutation_id = ?${permitFirst}
        AND permit.intent_digest = ?${permitFirst + 1} AND permit.operation_kind = ?${permitFirst + 2}
        AND permit.state = 'registered' AND ?2 > c.sealed_through AND ?2 <= c.reserved_high
        AND r.write_protocol = 1 AND ${scopedRoom} AND (${operation})
    ) THEN 1 ELSE 0 END`;
  return spec(sql, [snapshot.room.id, permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind,
    snapshot.protocol.kind === "protected" ? snapshot.protocol.control.scheduling_revision : -1,
    snapshot.protocol.kind === "protected" ? snapshot.protocol.control.projection_revision : -1,
    ...roomValues, ...extra]);
}

function noEffectEvidencePredicate(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: CanonicalOperationInput, reason: "identical" | "conflict" | "closed"): { predicate: string; values: readonly (string | number | null)[] } {
  const room = snapshot.room;
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  if (!control) return { predicate: "0", values: [] };
  const roomFirst = 9;
  const roomEquality = indexedEqualities("r", ROOM_COLUMNS, roomFirst);
  const roomValues = ROOM_VALUES(room);
  const next = roomFirst + roomValues.length;
  const values: (string | number | null)[] = [
    permit.mutationId, permit.intentDigest, permit.operationKind,
    control.scheduling_revision, control.projection_revision, ...roomValues,
  ];
  let condition: string;
  if (input.kind === "w01_join") {
    return { predicate: "0", values: [] };
  } else if (input.kind === "w19_ready") {
    const actorId = next;
    const tokenHash = next + 1;
    const desired = next + 2;
    values.push(input.actorId, input.tokenHash, input.ready ? 1 : 0);
    condition = `r.status = 'lobby' AND EXISTS(SELECT 1 FROM players actor
      WHERE actor.room_id = r.id AND actor.id = ?${actorId} AND actor.token_hash = ?${tokenHash}
        AND actor.id = (SELECT id FROM players WHERE room_id = r.id AND token_hash = ?${tokenHash} ORDER BY seat LIMIT 1)
        AND actor.ready = ?${desired})`;
  } else if (input.kind === "w02_add_test_seats") {
    if (input.requestedSeats.length !== 0) return { predicate: "0", values: [] };
    const actorId = next;
    const tokenHash = next + 1;
    values.push(input.actorId, input.tokenHash);
    condition = `r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
      AND r.host_player_id = ?${actorId}
      AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${actorId}
        AND host.token_hash = ?${tokenHash} AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
      AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_type = 'bot')
      AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
      AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
      AND (SELECT COUNT(*) FROM players WHERE room_id = r.id AND seat >= 0) <= MIN(r.max_players, ${MAX_AVAILABLE_CLASSIC_PLAYERS})`;
  } else if (input.kind === "w02_enable_test_room" || input.kind === "w02_configure_test_hands") {
    return { predicate: "0", values: [] };
  } else if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") {
    const actorId = next;
    const tokenHash = next + 1;
    const windowId = next + 2;
    const authorizedAt = next + 3;
    const now = next + 4;
    const raw = next + 5;
    const createdAt = next + 6;
    const table = input.kind === "w07_shared_submission" ? "shared_response_window_submissions" : "negation_window_submissions";
    const pendingKind = input.kind === "w07_shared_submission" ? "shared_response_window" : "negation_window";
    const phase = input.kind === "w07_shared_submission" ? "r.phase IN ('response', 'dying')" : "r.phase = 'response'";
    const pkRoom = input.kind === "w07_shared_submission" ? " AND current.room_id = r.id" : "";
    const matchingRows = snapshot.submissions.filter((row) => row.table_kind === (input.kind === "w07_shared_submission" ? "shared" : "negation")
      && row.window_id === input.windowId && row.player_id === input.actorId);
    if (input.kind === "w07_negation_submission" && matchingRows.some((row) => row.room_id !== room.id)) {
      return { predicate: "0", values: [] };
    }
    const currentRow = matchingRows.find((row) => row.room_id === room.id);
    if ((reason === "closed") === Boolean(currentRow)) return { predicate: "0", values: [] };
    values.push(input.actorId, input.tokenHash, input.windowId, input.authorizedAt, input.now,
      currentRow?.submission_json ?? null, currentRow?.created_at ?? null);
    const eligibleField = input.kind === "w07_shared_submission" ? "eligiblePlayerIds" : "seatOrderPlayerIds";
    const actorAlive = input.kind === "w07_negation_submission" ? " AND actor.alive = 1" : "";
    const pendingAtOuterCheck = `json_extract(r.pending_json, '$.deadline') > ?${authorizedAt}`;
    const rowEvidence = reason === "closed"
      ? `json_extract(r.pending_json, '$.deadline') <= ?${now}
        AND NOT EXISTS(SELECT 1 FROM ${table} current WHERE current.window_id = ?${windowId}
          AND current.player_id = ?${actorId}${pkRoom})`
      : `EXISTS(SELECT 1 FROM ${table} current WHERE current.window_id = ?${windowId} AND current.player_id = ?${actorId}
          AND current.submission_json IS ?${raw} AND current.created_at IS ?${createdAt}
          AND current.room_id = r.id)`;
    condition = `r.status = 'playing' AND ${phase} AND json_valid(r.pending_json) AND json_extract(r.pending_json, '$.kind') = '${pendingKind}'
      AND json_extract(r.pending_json, '$.windowId') = ?${windowId} AND json_extract(r.pending_json, '$.settlement') IS NULL
      AND ${pendingAtOuterCheck}
      AND EXISTS(SELECT 1 FROM players actor WHERE actor.room_id = r.id AND actor.id = ?${actorId}
        AND actor.token_hash = ?${tokenHash}${actorAlive})
      AND EXISTS(SELECT 1 FROM json_each(r.pending_json, '$.${eligibleField}') eligible WHERE eligible.value = ?${actorId})
      AND ${rowEvidence}`;
  } else {
    return { predicate: "0", values: [] };
  }
  const predicate = `EXISTS(SELECT 1 FROM canonical_room_control c JOIN rooms r ON r.id = c.room_uuid
    JOIN canonical_write_permit p ON p.room_uuid = c.room_uuid
    WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
      AND c.scheduling_revision = ?7 AND c.projection_revision = ?8
      AND p.sequence = ?2 AND p.mutation_id = ?4 AND p.intent_digest = ?5 AND p.operation_kind = ?6
      AND p.state = 'registered' AND ?2 > c.sealed_through AND ?2 <= c.reserved_high
      AND r.write_protocol = 1 AND ${roomEquality} AND (${condition}))`;
  return { predicate, values };
}

export function bootstrapCanonicalStatements(input: CanonicalBootstrapInput): readonly CanonicalStatement[] {
  const roomUuid = input.roomUuid;
  return [
    initialScratchGuard(roomUuid, 0),
    spec(`INSERT INTO canonical_room_control(room_uuid, protocol, lifecycle, scheduler_initialized,
      scheduling_revision, projection_revision, reserved_high, sealed_through, acked_through)
      VALUES(?1, 1, 'bootstrap', 0, 0, 0, 0, 0, 0)`, [roomUuid]),
    guardChanges(roomUuid, 0, 2, 1),
    spec(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok) VALUES(?1, 0, 0, 2, 1)`, [roomUuid]),
    spec(`INSERT INTO rooms(id, code, host_player_id, status, max_players, created_at, write_protocol)
      VALUES(?1, ?2, ?3, 'lobby', ?4, ?5, 1)`, [roomUuid, input.roomCode, input.hostId, input.maxPlayers, input.now]),
    guardChanges(roomUuid, 0, 3, 1),
    spec(`INSERT INTO players(id, room_id, name, token_hash, seat, ready, alive, is_test_player,
      controller_type, connected_at)
      VALUES(?1, ?2, ?3, ?4, 0, 0, 1, 0, 'human', ?5)`, [input.hostId, roomUuid, input.hostName, input.tokenHash, input.now]),
    guardChanges(roomUuid, 0, 4, 1),
    guardStep(roomUuid, 0, 5, `EXISTS(SELECT 1 FROM rooms r JOIN players p ON p.room_id = r.id
      JOIN canonical_room_control c ON c.room_uuid = r.id
      WHERE r.id = ?1 AND r.code = ?4 AND r.write_protocol = 1 AND r.status = 'lobby'
        AND r.pending_json IS NULL AND r.turn_seat IS NULL AND r.host_player_id = ?5
        AND c.protocol = 1 AND c.lifecycle = 'bootstrap' AND c.scheduler_initialized = 0
        AND c.reserved_high = 0 AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = 1
        AND p.id = ?5 AND p.seat = 0 AND p.token_hash = ?6)`, [input.roomCode, input.hostId, input.tokenHash]),
    spec(`UPDATE canonical_room_control SET lifecycle = 'active', scheduling_revision = 1, projection_revision = 1
      WHERE room_uuid = ?1 AND lifecycle = 'bootstrap' AND scheduler_initialized = 0
        AND reserved_high = 0 AND sealed_through = 0 AND acked_through = 0
        AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?1 AND r.write_protocol = 1 AND r.status = 'lobby'
          AND r.pending_json IS NULL AND r.turn_seat IS NULL)`, [roomUuid]),
    guardChanges(roomUuid, 0, 6, 1),
    spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0", [roomUuid]),
    spec(`SELECT r.id, r.code, r.host_player_id, r.write_protocol, r.status, r.pending_json, r.turn_seat,
      p.id AS host_id, p.name AS host_name, p.token_hash AS host_token_hash, p.seat AS host_seat,
      p.ready AS host_ready, p.alive AS host_alive, p.is_test_player AS host_is_test_player,
      p.controller_type AS host_controller_type,
      c.protocol, c.lifecycle, c.scheduler_initialized, c.scheduling_revision, c.projection_revision,
      c.reserved_high, c.sealed_through, c.acked_through,
      (SELECT COUNT(*) FROM players WHERE room_id = r.id) AS player_count,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = r.id) AS scratch_count
      FROM rooms r JOIN canonical_room_control c ON c.room_uuid = r.id
      JOIN players p ON p.room_id = r.id AND p.id = r.host_player_id
      WHERE r.id = ?1 AND r.code = ?2`, [roomUuid, input.roomCode]),
  ];
}

export function initializeLocalTestLatchStatements(roomUuid: string, roomCode: string): readonly CanonicalStatement[] {
  return [
    initialScratchGuard(roomUuid, 0),
    guardStep(roomUuid, 0, 2, `EXISTS(SELECT 1 FROM canonical_room_control c JOIN rooms r ON r.id = c.room_uuid
      WHERE c.room_uuid = ?1 AND r.code = ?4 AND r.write_protocol = 1 AND r.status = 'lobby'
        AND r.pending_json IS NULL AND r.turn_seat IS NULL AND c.protocol = 1 AND c.lifecycle = 'active'
        AND c.scheduler_initialized = 0 AND c.scheduling_revision = 1 AND c.projection_revision = 1
        AND c.reserved_high = 0 AND c.sealed_through = 0 AND c.acked_through = 0
        AND NOT EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid = ?1)
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?1) = 1
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?1 AND p.id = r.host_player_id AND p.seat = 0
          AND p.controller_type = 'human' AND p.is_test_player = 0)
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = ?1))`, [roomCode]),
    spec(`UPDATE canonical_room_control SET scheduler_initialized = 1 WHERE room_uuid = ?1
      AND protocol = 1 AND lifecycle = 'active' AND scheduler_initialized = 0
      AND scheduling_revision = 1 AND projection_revision = 1 AND reserved_high = 0 AND sealed_through = 0 AND acked_through = 0
      AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?1 AND r.code = ?2 AND r.write_protocol = 1
        AND r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL)`, [roomUuid, roomCode]),
    guardChanges(roomUuid, 0, 3, 1),
    spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0", [roomUuid]),
    spec(`SELECT room_uuid, protocol, lifecycle, scheduler_initialized, scheduling_revision, projection_revision, reserved_high, sealed_through, acked_through
      FROM canonical_room_control WHERE room_uuid = ?1`, [roomUuid]),
  ];
}

export function registerCanonicalPermitStatements(permit: CanonicalPermit): readonly CanonicalStatement[] {
  return [
    initialScratchGuard(permit.roomUuid, permit.sequence),
    spec(`INSERT INTO canonical_write_permit(room_uuid, sequence, mutation_id, intent_digest, operation_kind, state)
      SELECT ?1, ?2, ?3, ?4, ?5, 'registered' FROM canonical_room_control c
      WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
        AND c.reserved_high = ?2 - 1 AND ?2 > c.sealed_through AND ?2 - c.acked_through <= ${CANONICAL_MAX_OUTSTANDING}
        AND c.reserved_high < ${CANONICAL_MAX_COUNTER}
        AND EXISTS(SELECT 1 FROM rooms WHERE id = ?1 AND write_protocol = 1)`,
    [permit.roomUuid, permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]),
    guardChanges(permit.roomUuid, permit.sequence, 2, 1),
    spec(`UPDATE canonical_room_control SET reserved_high = ?2
      WHERE room_uuid = ?1 AND protocol = 1 AND lifecycle = 'active' AND scheduler_initialized = 1
        AND reserved_high = ?2 - 1 AND ?2 > sealed_through AND ?2 - acked_through <= ${CANONICAL_MAX_OUTSTANDING}
        AND EXISTS(SELECT 1 FROM rooms WHERE id = ?1 AND write_protocol = 1)`, [permit.roomUuid, permit.sequence]),
    guardChanges(permit.roomUuid, permit.sequence, 3, 1),
    spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2", [permit.roomUuid, permit.sequence]),
    spec(`SELECT p.room_uuid, p.sequence, p.mutation_id, p.intent_digest, p.operation_kind, p.state,
      p.effect_id, p.reason, p.committed_s, p.committed_p, c.reserved_high, c.sealed_through, c.acked_through,
      c.protocol, c.lifecycle, c.scheduler_initialized, c.scheduling_revision, c.projection_revision,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = p.room_uuid) AS scratch_count
      FROM canonical_write_permit p JOIN canonical_room_control c ON c.room_uuid = p.room_uuid
      WHERE p.room_uuid = ?1 AND p.sequence = ?2`, [permit.roomUuid, permit.sequence]),
  ];
}

export function lookupCanonicalPermitSql(roomUuid: string, sequence: number): readonly CanonicalStatement[] {
  return [
    spec(`SELECT r.id, r.code, r.write_protocol, c.room_uuid, c.protocol, c.lifecycle, c.scheduler_initialized,
      c.scheduling_revision, c.projection_revision, c.reserved_high, c.sealed_through, c.acked_through
      FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid = r.id WHERE r.id = ?1`, [roomUuid]),
    spec(`SELECT room_uuid, sequence, mutation_id, intent_digest, operation_kind, state,
      effect_id, reason, committed_s, committed_p FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence = ?2`, [roomUuid, sequence]),
    spec("SELECT COUNT(*) AS count FROM canonical_tx_step WHERE room_uuid = ?1", [roomUuid]),
  ];
}

function commonMutationPrefix(snapshot: CanonicalSnapshot, permit: CanonicalPermit): CanonicalStatement[] {
  const room = snapshot.room;
  const playerStepStart = 10;
  return [
    initialScratchGuard(room.id, permit.sequence),
    exactRoomGuard(room, permit.sequence, 2),
    playerCountGuard(snapshot, permit.sequence, 3),
    ...snapshot.players.map((player, index) => exactPlayerGuard(player, permit.sequence, playerStepStart + index)),
  ];
}

function w07SubmissionSnapshotStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: Extract<CanonicalOperationInput, { kind: "w07_shared_submission" | "w07_negation_submission" }>): CanonicalStatement[] {
  const shared = input.kind === "w07_shared_submission";
  const tableKind = shared ? "shared" : "negation";
  const table = shared ? "shared_response_window_submissions" : "negation_window_submissions";
  const rows = snapshot.submissions.filter((row) => row.table_kind === tableKind && row.window_id === input.windowId
    && (!shared || row.room_id === snapshot.room.id));
  const countPredicate = shared
    ? `(SELECT COUNT(*) FROM ${table} current WHERE current.room_id = ?4 AND current.window_id = ?5) = ?6`
    : `(SELECT COUNT(*) FROM ${table} current WHERE current.window_id = ?4
        AND current.player_id IN (SELECT p.id FROM players p WHERE p.room_id = ?5)) = ?6`;
  const statements = [guardStep(snapshot.room.id, permit.sequence, 100, countPredicate,
    shared ? [snapshot.room.id, input.windowId, rows.length] : [input.windowId, snapshot.room.id, rows.length])];

  rows.forEach((row, index) => {
    const predicate = shared
      ? `EXISTS(SELECT 1 FROM ${table} current WHERE current.room_id IS ?4 AND current.window_id IS ?5
          AND current.player_id IS ?6 AND current.submission_json IS ?7 AND current.created_at IS ?8)`
      : `EXISTS(SELECT 1 FROM ${table} current WHERE current.window_id IS ?4 AND current.player_id IS ?5
          AND current.room_id IS ?6 AND current.submission_json IS ?7 AND current.created_at IS ?8)`;
    statements.push(guardStep(snapshot.room.id, permit.sequence, 101 + index, predicate,
      shared
        ? [row.room_id, row.window_id, row.player_id, row.submission_json, row.created_at]
        : [row.window_id, row.player_id, row.room_id, row.submission_json, row.created_at]));
  });
  return statements;
}

function settledWindowSubmissionSnapshotStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: Extract<CanonicalOperationInput, { kind: "w08_window_claim" | "w09_window_settle" }>): CanonicalStatement[] {
  const pending = parsePendingForCanonicalWindow(snapshot.room.pending_json);
  const shared = pending?.kind === "shared_response_window";
  const table = shared ? "shared_response_window_submissions" : "negation_window_submissions";
  const tableKind = shared ? "shared" : "negation";
  const rows = snapshot.submissions.filter((row) => row.table_kind === tableKind
    && row.room_id === snapshot.room.id && row.window_id === input.windowId);
  const statements = [guardStep(snapshot.room.id, permit.sequence, 100,
    `(SELECT COUNT(*) FROM ${table} current WHERE current.room_id = ?4 AND current.window_id = ?5) = ?6`,
    [snapshot.room.id, input.windowId, rows.length])];
  rows.forEach((row, index) => statements.push(guardStep(snapshot.room.id, permit.sequence, 101 + index,
    `EXISTS(SELECT 1 FROM ${table} current WHERE current.room_id IS ?4 AND current.window_id IS ?5
      AND current.player_id IS ?6 AND current.submission_json IS ?7 AND current.created_at IS ?8)`,
    [row.room_id, row.window_id, row.player_id, row.submission_json, row.created_at])));
  return statements;
}

function parsePendingForCanonicalWindow(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

function mutationScope(snapshot: CanonicalSnapshot, permit: CanonicalPermit, input: CanonicalOperationInput): CanonicalStatement {
  return scopePredicate(snapshot, permit, input);
}

function finishMutationStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  effectId: string): CanonicalStatement[] {
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  const expectedS = control?.scheduling_revision ?? -1;
  const expectedP = control?.projection_revision ?? -1;
  return [
    spec(`UPDATE canonical_room_control SET scheduling_revision = scheduling_revision + 1,
        projection_revision = projection_revision + 1
      WHERE room_uuid = ?1 AND protocol = 1 AND lifecycle = 'active' AND scheduler_initialized = 1
        AND scheduling_revision = ?2 AND projection_revision = ?3
        AND scheduling_revision < ${CANONICAL_MAX_COUNTER} AND projection_revision < ${CANONICAL_MAX_COUNTER}
        AND ?4 > sealed_through
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?4 AND step_id = 0 AND value = 1)
        AND EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence = ?4
          AND mutation_id = ?5 AND intent_digest = ?6 AND operation_kind = ?7 AND state = 'registered')`,
    [permit.roomUuid, expectedS, expectedP, permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]),
    guardChanges(permit.roomUuid, permit.sequence, 90, 1),
    spec(`UPDATE canonical_write_permit SET state = 'committed', effect_id = ?1,
        committed_s = (SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid = ?2),
        committed_p = (SELECT projection_revision FROM canonical_room_control WHERE room_uuid = ?2)
      WHERE room_uuid = ?2 AND sequence = ?3 AND mutation_id = ?4 AND intent_digest = ?5
        AND operation_kind = ?6 AND state = 'registered'`,
    [effectId, permit.roomUuid, permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]),
    guardChanges(permit.roomUuid, permit.sequence, 91, 1),
    spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2", [permit.roomUuid, permit.sequence]),
    spec(`SELECT p.room_uuid, p.sequence, p.mutation_id, p.intent_digest, p.operation_kind, p.state,
      p.effect_id, p.reason, p.committed_s, p.committed_p, c.scheduling_revision, c.projection_revision,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = p.room_uuid) AS scratch_count
      FROM canonical_write_permit p JOIN canonical_room_control c ON c.room_uuid = p.room_uuid
      WHERE p.room_uuid = ?1 AND p.sequence = ?2`, [permit.roomUuid, permit.sequence]),
  ];
}

function mutationEffectStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: CanonicalOperationInput, presetJson: string,
  noEffectReason?: "identical" | "conflict" | "closed"): readonly CanonicalStatement[] {
  const statements = commonMutationPrefix(snapshot, permit);
  statements.push(mutationScope(snapshot, permit, input));
  if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") {
    statements.push(...w07SubmissionSnapshotStatements(snapshot, permit, input));
  } else if (input.kind === "w08_window_claim" || input.kind === "w09_window_settle") {
    statements.push(...settledWindowSubmissionSnapshotStatements(snapshot, permit, input));
  }
  if (input.kind === "w14_idle_expiry") {
    statements.push(spec(`UPDATE rooms SET status = 'finished', phase = 'finished', pending_json = NULL, log_json = ?1
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND status = ?4 AND phase IS ?5
        AND turn_epoch = ?6 AND turn_seat IS ?7 AND pending_json IS ?8 AND log_json IS ?9
        AND last_activity_at IS ?10 AND created_at = ?11
        AND (CASE WHEN last_activity_at > 0 THEN last_activity_at ELSE created_at END) <= ?12
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?2 AND sequence = ?13 AND step_id = 0 AND ok = 1)`,
      [input.logJson, snapshot.room.id, snapshot.room.code, snapshot.room.status, snapshot.room.phase,
        snapshot.room.turn_epoch, snapshot.room.turn_seat, snapshot.room.pending_json, snapshot.room.log_json,
        snapshot.room.last_activity_at, snapshot.room.created_at, input.now - 300_000, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(spec(`INSERT INTO game_audit(room_id, event_key, event_type, actor_id, action, phase_before, phase_after,
        turn_seat_before, turn_seat_after, detail_json, created_at)
      SELECT ?1, 'idle:' || ?2, 'room_idle_expired', ?3, 'expire_inactive_room', ?4, 'finished', ?5, ?5,
        json_object('statusBefore', ?6, 'statusAfter', 'finished'), ?7
      WHERE EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?8 AND step_id = 30 AND value = 1 AND ok = 1)`,
      [snapshot.room.id, input.eventId, input.actorId, snapshot.room.phase, snapshot.room.turn_seat,
        snapshot.room.status, input.now, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 31, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 32, `EXISTS(SELECT 1 FROM rooms r JOIN game_audit a ON a.room_id = r.id
      WHERE r.id = ?1 AND r.status = 'finished' AND r.phase = 'finished' AND r.pending_json IS NULL
        AND r.log_json IS ?4 AND a.event_key = 'idle:' || ?5 AND a.event_type = 'room_idle_expired' AND a.actor_id = ?6)`,
      [input.logJson, input.eventId, input.actorId]));
  } else if (input.kind === "w03_start_heroes") {
    const assignments = input.assignments.map((assignment) => ({
      ...assignment,
      options: assignment.heroOptionIds.map((id) => {
        const hero = IMPLEMENTED_STANDARD_HEROES.find((candidate) => candidate.id === id);
        if (!hero) throw new TypeError("The canonical Hero option is unavailable.");
        return hero;
      }),
    }));
    statements.push(spec(`UPDATE rooms SET status = 'heroes', turn_seat = NULL, phase = ?1, pending_json = NULL
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND status = 'lobby'
        AND phase IS ?4 AND turn_seat IS NULL AND pending_json IS NULL
        AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = ?2 AND seated.seat >= 0) = ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?2
          AND scope.sequence = ?6 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [input.claim, snapshot.room.id, snapshot.room.code, snapshot.room.phase, assignments.length, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));

    assignments.forEach((assignment, index) => {
      const player = snapshot.players.find((candidate) => candidate.id === assignment.playerId)!;
      const optionsJson = JSON.stringify(assignment.options);
      statements.push(spec(`UPDATE players SET role = ?1, hero = NULL, hp = NULL, max_hp = NULL, hero_options_json = ?2
        WHERE id = ?3 AND room_id = ?4 AND seat = ?5 AND role IS ?6 AND hero IS ?7
          AND hp IS ?8 AND max_hp IS ?9 AND hero_options_json IS ?10
          AND EXISTS(SELECT 1 FROM rooms WHERE id = ?4 AND code = ?11 AND write_protocol = 1
            AND status = 'heroes' AND phase = ?12)
          AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?4
            AND scope.sequence = ?13 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
      [assignment.role, optionsJson, assignment.playerId, snapshot.room.id, player.seat, player.role, player.hero,
        player.hp, player.max_hp, player.hero_options_json, snapshot.room.code, input.claim, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 40 + index, 1));
    });

    const exactAssignments = assignments.map((_, index) => `AND EXISTS(SELECT 1 FROM players assigned_${index}
      WHERE assigned_${index}.room_id = ?4 AND assigned_${index}.id = ?${6 + index * 3}
        AND assigned_${index}.role IS ?${7 + index * 3} AND assigned_${index}.hero IS NULL
        AND assigned_${index}.hero_options_json IS ?${8 + index * 3})`).join("\n      ");
    const proofValues: (string | number | null)[] = [snapshot.room.id,
      snapshot.players.filter((player) => player.seat >= 0).length];
    assignments.forEach((assignment) => proofValues.push(assignment.playerId, assignment.role,
      JSON.stringify(assignment.options)));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 70,
      `(SELECT COUNT(*) FROM players seated WHERE seated.room_id = ?4 AND seated.seat >= 0) = ?5 ${exactAssignments}`,
      proofValues));

    statements.push(spec(`UPDATE rooms SET phase = NULL WHERE id = ?1 AND code = ?2 AND write_protocol = 1
      AND status = 'heroes' AND phase = ?3 AND turn_seat IS NULL AND pending_json IS NULL
      AND EXISTS(SELECT 1 FROM canonical_tx_step proof WHERE proof.room_uuid = ?1
        AND proof.sequence = ?4 AND proof.step_id = 70 AND proof.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.claim, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 71, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 72,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'heroes' AND r.phase IS NULL AND r.turn_seat IS NULL AND r.pending_json IS NULL)
        AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = ?4 AND seated.seat >= 0) = ?6`,
    [snapshot.room.id, snapshot.room.code, assignments.length]));
  } else if (input.kind === "w03_choose_hero") {
    const actor = snapshot.players.find((player) => player.id === input.actorId)!;
    const fenceValues = input.runtimeFence ? [input.runtimeFence.decisionId, input.runtimeFence.actionRevision,
      input.runtimeFence.workLeaseToken, input.runtimeFence.roomLeaseToken, input.runtimeFence.now] : [];
    const botFenceSql = input.runtimeFence ? `
        AND EXISTS(SELECT 1 FROM bot_work w WHERE w.room_id = ?3 AND w.decision_id = ?11 AND w.bot_id = ?2
          AND w.action_revision = ?12 AND w.status = 'claimed' AND w.budget_reserved = 1
          AND w.lease_token = ?13 AND w.lease_until > ?15)
        AND EXISTS(SELECT 1 FROM bot_room_scheduler s WHERE s.room_id = ?3
          AND s.lease_token = ?14 AND s.lease_until > ?15)` : "";
    statements.push(spec(`UPDATE players SET hero = ?1, hp = NULL, max_hp = NULL
      WHERE id = ?2 AND room_id = ?3 AND seat = ?4 AND role IS ?5 AND controller_type = ?6
        AND is_test_player = ?7 AND token_hash IS ?8 AND hero IS NULL AND hero_options_json IS ?9
        AND EXISTS(SELECT 1 FROM json_each(players.hero_options_json) option WHERE json_extract(option.value, '$.id') = ?1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?3
          AND scope.sequence = ?10 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND NOT EXISTS(SELECT 1 FROM players duplicate WHERE duplicate.room_id = ?3 AND duplicate.hero = ?1)
        ${botFenceSql}`,
    [input.heroId, actor.id, snapshot.room.id, actor.seat, actor.role, actor.controller_type,
      actor.is_test_player, actor.token_hash, actor.hero_options_json, permit.sequence, ...fenceValues]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM players chosen WHERE chosen.room_id = ?4 AND chosen.id = ?5
        AND chosen.hero IS ?6 AND chosen.hero_options_json IS ?7)
        AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = ?4 AND seated.seat >= 0) = ?8
        AND (SELECT COUNT(DISTINCT selected.hero) FROM players selected WHERE selected.room_id = ?4
          AND selected.seat >= 0 AND selected.hero IS NOT NULL) =
          (SELECT COUNT(*) FROM players selected WHERE selected.room_id = ?4
            AND selected.seat >= 0 AND selected.hero IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM players other WHERE other.room_id = ?4 AND other.id <> ?5
          AND other.hero IS ?6)`,
    [snapshot.room.id, actor.id, input.heroId, actor.hero_options_json,
      snapshot.players.filter((player) => player.seat >= 0).length]));
  } else if (input.kind === "w03_initial_deal") {
    const claim = spec(`UPDATE rooms SET status = 'playing', phase = ?1
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND status = 'heroes'
        AND phase IS ?4 AND turn_seat IS ?5 AND turn_epoch = ?6 AND pending_json IS ?7
        AND deck_json IS ?8 AND discard_json IS ?9 AND log_json IS ?10 AND skill_state_json IS ?11
        AND causal_envelope_json IS ?12 AND test_hand_preset_json IS ?13
        AND test_hand_config_revision = ?14
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?2
          AND scope.sequence = ?15 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [input.claim, snapshot.room.id, snapshot.room.code, input.expectedPhase, input.expectedTurnSeat,
      input.expectedTurnEpoch, input.expectedPendingJson, input.expectedDeckJson, input.expectedDiscardJson,
      input.expectedLogJson, input.expectedSkillStateJson, input.expectedCausalEnvelopeJson,
      input.expectedTestHandPresetJson, input.expectedTestHandConfigRevision, permit.sequence]);
    statements.push(claim, guardChanges(snapshot.room.id, permit.sequence, 30, 1));

    input.players.forEach((output, index) => {
      const prior = snapshot.players.find((player) => player.id === output.playerId)!;
      statements.push(spec(`UPDATE players SET hp = ?1, max_hp = ?2, hand_json = ?3,
          judgement_json = '[]', equipment_json = '{}', alive = 1
        WHERE id = ?4 AND room_id = ?5 AND name IS ?6 AND token_hash IS ?7 AND seat IS ?8
          AND role IS ?9 AND ready IS ?10 AND hero IS ?11 AND hp IS ?12 AND max_hp IS ?13
          AND hero_options_json IS ?14 AND hand_json IS ?15 AND judgement_json IS ?16
          AND equipment_json IS ?17 AND alive IS ?18 AND is_test_player IS ?19
          AND controller_type IS ?20 AND controller_request_id IS ?21 AND connected_at IS ?22
          AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?5 AND r.code = ?23
            AND r.write_protocol = 1 AND r.status = 'playing' AND r.phase = ?24)
          AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?5
            AND scope.sequence = ?25 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
      [output.hp, output.maxHp, JSON.stringify(output.hand), prior.id, snapshot.room.id, prior.name,
        prior.token_hash, prior.seat, prior.role, prior.ready, prior.hero, prior.hp, prior.max_hp,
        prior.hero_options_json, prior.hand_json, prior.judgement_json, prior.equipment_json, prior.alive,
        prior.is_test_player, prior.controller_type, prior.controller_request_id, prior.connected_at,
        snapshot.room.code, input.claim, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 40 + index, 1));
    });

    const rosterJson = JSON.stringify(input.players.map(({ playerId, seat, role, heroId }) => ({
      id: playerId, seat, role, hero: heroId,
    })));
    const proofValues: (string | number | null)[] = [snapshot.room.id, input.claim,
      input.expectedTurnEpoch, input.players.length, rosterJson, JSON.stringify(input.deck)];
    const playerPredicates = input.players.map((_, index) => {
      const first = 10 + index * 7;
      proofValues.push(input.players[index].playerId, input.players[index].seat, input.players[index].role,
        input.players[index].heroId, input.players[index].hp, input.players[index].maxHp,
        JSON.stringify(input.players[index].hand));
      return `AND EXISTS(SELECT 1 FROM players p${index} WHERE p${index}.room_id = ?4 AND p${index}.id = ?${first}
        AND p${index}.seat IS ?${first + 1} AND p${index}.role IS ?${first + 2}
        AND p${index}.hero IS ?${first + 3} AND p${index}.hp IS ?${first + 4}
        AND p${index}.max_hp IS ?${first + 5} AND p${index}.hand_json IS ?${first + 6}
        AND p${index}.judgement_json = '[]' AND p${index}.equipment_json = '{}' AND p${index}.alive = 1)`;
    }).join("\n      ");
    statements.push(guardStep(snapshot.room.id, permit.sequence, 70,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.status = 'playing' AND r.phase = ?5
        AND r.turn_epoch = ?6 AND r.turn_seat IS NULL AND r.pending_json IS NULL)
        AND (SELECT COUNT(*) FROM players seated WHERE seated.room_id = ?4 AND seated.seat >= 0) = ?7
        AND (SELECT COUNT(DISTINCT seated.hero) FROM players seated WHERE seated.room_id = ?4 AND seated.seat >= 0) = ?7
        AND NOT EXISTS(SELECT 1 FROM json_each(?8) expected
          LEFT JOIN players actual ON actual.room_id = ?4 AND actual.id = json_extract(expected.value, '$.id')
          WHERE actual.id IS NULL OR actual.seat != CAST(json_extract(expected.value, '$.seat') AS INTEGER)
            OR actual.role IS NOT json_extract(expected.value, '$.role')
            OR actual.hero IS NOT json_extract(expected.value, '$.hero'))
        ${playerPredicates}
        AND json_valid(?9) AND json_array_length(?9) +
          (SELECT COALESCE(SUM(json_array_length(p.hand_json)), 0) FROM players p WHERE p.room_id = ?4 AND p.seat >= 0) = 108
        AND (SELECT COUNT(DISTINCT card_id) FROM (
          SELECT json_extract(card.value, '$.id') AS card_id FROM json_each(?9) card
          UNION ALL SELECT json_extract(hand.value, '$.id') AS card_id FROM players p
            JOIN json_each(p.hand_json) hand WHERE p.room_id = ?4 AND p.seat >= 0)) = 108`,
    proofValues));

    statements.push(spec(`UPDATE rooms SET turn_seat = ?1, phase = ?2, pending_json = ?3,
        deck_json = ?4, discard_json = '[]', log_json = ?5, skill_state_json = ?6,
        turn_epoch = turn_epoch + 1, turn_start_public_sequence = ?7, test_hand_preset_json = NULL
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing' AND phase = ?10
        AND turn_epoch = ?11 AND turn_seat IS ?12 AND pending_json IS ?13
        AND deck_json IS ?14 AND discard_json IS ?15 AND log_json IS ?16
        AND skill_state_json IS ?17 AND causal_envelope_json IS ?18
        AND test_hand_preset_json IS ?19 AND test_hand_config_revision = ?20
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?8
          AND scope.sequence = ?21 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step roster WHERE roster.room_uuid = ?8
          AND roster.sequence = ?21 AND roster.step_id = 70 AND roster.ok = 1)
        ${input.players.map((_, index) => `AND EXISTS(SELECT 1 FROM canonical_tx_step applied_${index}
          WHERE applied_${index}.room_uuid = ?8 AND applied_${index}.sequence = ?21
            AND applied_${index}.step_id = ${40 + index} AND applied_${index}.value = 1 AND applied_${index}.ok = 1)`).join("\n        ")}`,
    [input.turnSeat, input.phase, input.pendingJson, JSON.stringify(input.deck), JSON.stringify(input.log),
      input.skillStateJson, input.turnStartPublicSequence, snapshot.room.id, snapshot.room.code, input.claim,
      input.expectedTurnEpoch, input.expectedTurnSeat, input.expectedPendingJson, input.expectedDeckJson,
      input.expectedDiscardJson, input.expectedLogJson, input.expectedSkillStateJson,
      input.expectedCausalEnvelopeJson, input.expectedTestHandPresetJson,
      input.expectedTestHandConfigRevision, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 80, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 81,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.status = 'playing'
        AND r.turn_seat IS ?6 AND r.phase IS ?7 AND r.pending_json IS ?8 AND r.deck_json IS ?9
        AND r.discard_json = '[]' AND r.log_json IS ?10 AND r.skill_state_json IS ?11
        AND r.turn_epoch = ?12 AND r.turn_start_public_sequence IS ?13 AND r.test_hand_preset_json IS NULL)
        AND EXISTS(SELECT 1 FROM canonical_tx_step proof WHERE proof.room_uuid = ?4
          AND proof.sequence = ?14 AND proof.step_id = 70 AND proof.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.turnSeat, input.phase, input.pendingJson,
      JSON.stringify(input.deck), JSON.stringify(input.log), input.skillStateJson,
      input.expectedTurnEpoch + 1, input.turnStartPublicSequence, permit.sequence]));
  } else if (input.kind === "w04_transition") {
    input.playerChanges.forEach((change, index) => {
      const prior = snapshot.players.find((player) => player.id === change.playerId);
      if (!prior) throw new TypeError("The canonical Draw Phase player is unavailable.");
      statements.push(spec(`UPDATE players SET hand_json = ?1
        WHERE id = ?2 AND room_id = ?3 AND hand_json IS ?4
          AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?3
            AND scope.sequence = ?5 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
      [change.handJson, prior.id, snapshot.room.id, prior.hand_json, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 30 + index, 1));
    });

    const roomFirst = 10;
    const roomEquality = indexedEqualities("r", ROOM_COLUMNS, roomFirst);
    const scopeRoom = roomFirst + ROOM_COLUMNS.length;
    const scopeSequence = scopeRoom + 1;
    const updateRoom = spec(`UPDATE rooms AS r SET turn_seat = ?1, phase = ?2, pending_json = ?3,
        deck_json = ?4, discard_json = ?5, log_json = ?6, skill_state_json = ?7,
        turn_epoch = turn_epoch + ?8, turn_start_public_sequence = ?9
      WHERE ${roomEquality}
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?${scopeRoom}
          AND scope.sequence = ?${scopeSequence} AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        ${input.playerChanges.map((_, index) => `AND EXISTS(SELECT 1 FROM canonical_tx_step player_${index}
          WHERE player_${index}.room_uuid = ?${scopeRoom} AND player_${index}.sequence = ?${scopeSequence}
            AND player_${index}.step_id = ${30 + index} AND player_${index}.value = 1 AND player_${index}.ok = 1)`).join("\n        ")}`,
    [input.turnSeat, input.phase, input.pendingJson, JSON.stringify(input.deck), JSON.stringify(input.discard),
      JSON.stringify(input.log), input.skillStateJson, input.turnEpochIncrement, input.turnStartPublicSequence,
      ...ROOM_VALUES(snapshot.room), snapshot.room.id, permit.sequence]);
    statements.push(updateRoom, guardChanges(snapshot.room.id, permit.sequence, 80, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 81,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.status = 'playing'
        AND r.turn_seat IS ?6 AND r.phase IS ?7 AND r.pending_json IS ?8
        AND r.deck_json IS ?9 AND r.discard_json IS ?10 AND r.log_json IS ?11
        AND r.skill_state_json IS ?12 AND r.turn_epoch = ?13
        AND r.turn_start_public_sequence IS ?14)
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?4) = ?15`,
    [snapshot.room.id, snapshot.room.code, input.turnSeat, input.phase, input.pendingJson,
      JSON.stringify(input.deck), JSON.stringify(input.discard), JSON.stringify(input.log), input.skillStateJson,
      snapshot.room.turn_epoch + input.turnEpochIncrement, input.turnStartPublicSequence, snapshot.players.length]));
  } else if (input.kind === "w10_judgement_step") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET phase = ?3, pending_json = ?4, deck_json = ?5, discard_json = ?6,
      log_json = ?7, causal_envelope_json = ?8 WHERE id = ?1 AND pending_json IS ?9
      AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
        AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [room.id, permit.sequence, input.phase, input.pendingJson, input.deckJson, input.discardJson,
      input.logJson, input.causalEnvelopeJson, input.expectedPendingJson]));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
    for (const [index, change] of input.playerChanges.entries()) {
      const player = snapshot.players.find(candidate => candidate.id === change.playerId);
      if (!player) throw new TypeError("The canonical Judgement player is unavailable.");
      const column = change.hp !== undefined ? "hp" : change.handJson !== undefined ? "hand_json" : change.equipmentJson !== undefined ? "equipment_json" : "judgement_json";
      const value = change.hp ?? change.handJson ?? change.equipmentJson ?? change.judgementJson;
      if (value === undefined || [change.hp, change.handJson, change.judgementJson, change.equipmentJson].filter(item => item !== undefined).length !== 1) throw new TypeError("Invalid Judgement player change.");
      statements.push(spec(`UPDATE players SET ${column} = ?3 WHERE room_id = ?1 AND id = ?4 AND ${column} IS ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
      [room.id, permit.sequence, value, player.id, player[column]]));
      statements.push(guardChanges(room.id, permit.sequence, 30 + index, 1));
    }
  } else if (input.kind === "w10_judgement_record") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET phase = 'resolving', pending_json = ?3
      WHERE id = ?1 AND phase = 'response' AND pending_json IS ?4
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [room.id, permit.sequence, input.checkpointJson, input.expectedPendingJson]));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
  } else if (input.kind === "w10_judgement_destination") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET pending_json = ?3, discard_json = ?4, log_json = ?5
      WHERE id = ?1 AND phase = 'resolving' AND pending_json IS ?6 AND turn_epoch = ?7 AND turn_seat IS ?8
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [room.id, permit.sequence, input.checkpointJson, input.discardJson, input.logJson,
      input.expectedPendingJson, input.turnEpoch, input.turnSeat]));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
    if (input.handJson !== null) {
      const actor = snapshot.players.find(player => player.id === input.actorId);
      if (!actor) throw new TypeError("The canonical Judgement actor is unavailable.");
      statements.push(spec(`UPDATE players SET hand_json = ?3 WHERE room_id = ?1 AND id = ?4 AND hand_json IS ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
      [room.id, permit.sequence, input.handJson, actor.id, actor.hand_json]));
      statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    }
  } else if (input.kind === "w10_judgement_resume") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET phase = ?3, pending_json = ?4, deck_json = ?5, discard_json = ?6,
      log_json = ?7, causal_envelope_json = ?8
      WHERE id = ?1 AND phase = 'resolving' AND pending_json IS ?9 AND turn_epoch = ?10 AND turn_seat IS ?11
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [room.id, permit.sequence, input.phase, input.pendingJson, input.deckJson, input.discardJson,
      input.logJson, input.causalEnvelopeJson, input.expectedPendingJson, input.turnEpoch, input.turnSeat]));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
    for (const [index, change] of input.playerChanges.entries()) {
      const player = snapshot.players.find(candidate => candidate.id === change.playerId);
      if (!player) throw new TypeError("The canonical Judgement player is unavailable.");
      const updates: string[] = [];
      const values: (string | number | null)[] = [room.id, permit.sequence, player.id];
      if (change.handJson !== undefined) updates.push(`hand_json = ?${values.push(change.handJson)}`);
      if (change.judgementJson !== undefined) updates.push(`judgement_json = ?${values.push(change.judgementJson)}`);
      if (!updates.length) throw new TypeError("The canonical Judgement player change is empty.");
      statements.push(spec(`UPDATE players SET ${updates.join(", ")} WHERE room_id = ?1 AND id = ?3
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`, values));
      statements.push(guardChanges(room.id, permit.sequence, 30 + index, 1));
    }
  } else if (input.kind === "w11_ordinary_damage" || input.kind === "w12_dying" || input.kind === "w12_continue" || input.kind === "w06_recovery" || input.kind === "w13_turn_reaction") {
    const { room } = snapshot;
    const scope = `EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1
      AND s.sequence = ?2 AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)`;
    statements.push(spec(`UPDATE rooms SET status = ?3, phase = ?4, pending_json = ?5, deck_json = ?6,
      discard_json = ?7, log_json = ?8, causal_envelope_json = ?9, skill_state_json = ?10,
      turn_seat = ?11, turn_epoch = ?12, turn_start_public_sequence = ?13
      WHERE id = ?1 AND code = ?14 AND write_protocol = 1 AND status = 'playing'
        AND phase IS ?15 AND pending_json IS ?16 AND turn_seat IS ?17 AND turn_epoch = ?18 AND ${scope}`,
    [room.id, permit.sequence, input.status, input.phase, input.pendingJson, input.deckJson, input.discardJson,
      input.logJson, input.causalEnvelopeJson, input.skillStateJson, input.turnSeat, input.turnEpoch,
      input.turnStartPublicSequence, room.code, room.phase, room.pending_json, room.turn_seat, room.turn_epoch]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (new Set(input.playerChanges.map(change => change.playerId)).size !== input.playerChanges.length)
      throw new TypeError("Duplicate canonical player change.");
    input.playerChanges.forEach((change, index) => {
      const player = snapshot.players.find(p => p.id === change.playerId);
      if (!player) throw new TypeError("The canonical player is unavailable.");
      statements.push(spec(`UPDATE players SET hp = ?3, alive = ?4, hand_json = ?5, judgement_json = ?6, equipment_json = ?7
        WHERE room_id = ?1 AND id = ?8 AND hp IS ?9 AND alive IS ?10 AND hand_json IS ?11
          AND judgement_json IS ?12 AND equipment_json IS ?13 AND ${scope}
          AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
            AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
        [room.id, permit.sequence, change.hp, change.alive, change.handJson, change.judgementJson,
          change.equipmentJson, player.id, player.hp, player.alive, player.hand_json, player.judgement_json, player.equipment_json]));
      statements.push(guardChanges(room.id, permit.sequence, 40 + index, 1));
    });
  } else if (input.kind === "phase_resume") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET phase = ?3, pending_json = NULL
      WHERE id = ?1 AND phase = 'resolving' AND pending_json IS ?4 AND turn_epoch = ?5 AND turn_seat IS ?6
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
          AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`,
    [room.id, permit.sequence, input.phase, input.expectedPendingJson, input.turnEpoch, input.turnSeat]));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
    statements.push(guardStep(room.id, permit.sequence, 81,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.phase = ?5 AND r.pending_json IS NULL
        AND r.turn_epoch = ?6 AND r.turn_seat IS ?7)`, [room.id, input.phase, input.turnEpoch, input.turnSeat]));
  } else if (input.kind === "w06_paid_hand_loss_restore") {
    const trigger = readPaidHandLossResume(snapshot.room);
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!trigger || !actor) throw new TypeError("The canonical hand-loss trigger is unavailable.");
    const { room } = snapshot;
    const pending = JSON.stringify(trigger.continuation.canonicalResume);
    const roomScope = `EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?1
      AND scope.sequence = ?2 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)`;
    if (input.handJson !== null) {
      statements.push(spec(`UPDATE players SET hand_json = ?3
        WHERE room_id = ?1 AND id = ?4 AND hand_json IS ?5 AND ${roomScope}`,
      [room.id, permit.sequence, input.handJson, actor.id, actor.hand_json]));
      statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    }
    const updates = ["phase = 'resolving'", "pending_json = ?3", "log_json = ?4"];
    const values: (string | number | null)[] = [room.id, permit.sequence, pending, input.logJson,
      input.expectedPendingJson, room.turn_epoch, room.turn_seat];
    if (input.deckJson !== room.deck_json) updates.push(`deck_json = ?${values.push(input.deckJson)}`);
    if (input.discardJson !== room.discard_json) updates.push(`discard_json = ?${values.push(input.discardJson)}`);
    statements.push(spec(`UPDATE rooms SET ${updates.join(", ")}
      WHERE id = ?1 AND phase = 'response' AND pending_json IS ?5 AND turn_epoch = ?6 AND turn_seat IS ?7
        AND ${roomScope}`, values));
    statements.push(guardChanges(room.id, permit.sequence, 80, 1));
    statements.push(guardStep(room.id, permit.sequence, 81,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?1 AND r.phase = 'resolving' AND r.pending_json IS ?4
        AND r.turn_epoch = ?5 AND r.turn_seat IS ?6 AND r.deck_json IS ?7 AND r.discard_json IS ?8 AND r.log_json IS ?9)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?1 AND p.id = ?10 AND p.hand_json IS ?11)`,
    [pending, room.turn_epoch, room.turn_seat, input.deckJson, input.discardJson, input.logJson,
      actor.id, input.handJson ?? actor.hand_json]));
  } else if (input.kind === "w11_kirin") {
    const target = snapshot.players.find(player => player.id === input.targetId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (!target) throw new TypeError("The Kirin target is unavailable.");
    const room = snapshot.room;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3, log_json = ?4,
      causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase IS ?10 AND pending_json IS ?11
      AND discard_json IS ?12 AND log_json IS ?13 AND causal_envelope_json IS ?14
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, room.phase, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (input.stage === "apply" || input.stage === "resume") {
      statements.push(spec(`UPDATE players SET equipment_json = ?1, hp = ?2 WHERE room_id = ?3 AND id = ?4
        AND equipment_json IS ?5 AND hp IS ?6
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = ${10 + targetIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
        [input.equipmentJson ?? target.equipment_json, input.hp ?? target.hp, room.id, target.id, target.equipment_json, target.hp, permit.sequence]));
      statements.push(guardChanges(room.id, permit.sequence, 40, 1));
    }
  } else if (input.kind === "w11_frost") {
    const target = snapshot.players.find(player => player.id === input.targetId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (!target) throw new TypeError("The Frost Sword target is unavailable.");
    const room = snapshot.room;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3, log_json = ?4,
      causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase IS ?10 AND pending_json IS ?11
      AND discard_json IS ?12 AND log_json IS ?13 AND causal_envelope_json IS ?14
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, room.phase, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (input.stage === "apply" || input.stage === "resume") {
      statements.push(spec(`UPDATE players SET hand_json = ?1, hp = ?2, equipment_json = ?8 WHERE room_id = ?3 AND id = ?4
        AND hand_json IS ?5 AND hp IS ?6 AND equipment_json IS ?9
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = ${10 + targetIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
        [input.handJson ?? target.hand_json, input.hp ?? target.hp, room.id, target.id, target.hand_json, target.hp, permit.sequence, input.equipmentJson ?? target.equipment_json, target.equipment_json]));
      statements.push(guardChanges(room.id, permit.sequence, 40, 1));
    }
  } else if (input.kind === "w05_borrowed_sword") {
    const room = snapshot.room;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3, log_json = ?4,
      causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase = 'response' AND pending_json IS ?10
      AND discard_json IS ?11 AND log_json IS ?12 AND causal_envelope_json IS ?13
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?14 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?14 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    const source = snapshot.players.find(p => p.seat === room.turn_seat);
    const pending = JSON.parse(input.expectedPendingJson) as { holderId?: string; continuation?: { holderId?: string } };
    const holder = snapshot.players.find(p => p.id === (pending.holderId ?? pending.continuation?.holderId));
    if (!source || !holder || source.id === holder.id) throw new TypeError("Invalid Borrowed Sword participants.");
    const sourceHandChanged = input.sourceHandJson !== JSON.stringify(JSON.parse(source.hand_json ?? "[]"));
    const equipmentChanged = input.holderEquipmentJson !== JSON.stringify(JSON.parse(holder.equipment_json ?? "{}"));
    if (sourceHandChanged !== equipmentChanged) throw new TypeError("Invalid Borrowed Sword transfer.");
    const changes = sourceHandChanged && equipmentChanged
      ? [{ player: source, column: "hand_json", value: input.sourceHandJson },
        { player: holder, column: "equipment_json", value: input.holderEquipmentJson }]
      : input.step === "attack" ? [{ player: holder, column: "hand_json", value: input.holderHandJson }] : [];
    changes.forEach(({ player, column, value }, index) => {
      const pi = snapshot.players.indexOf(player);
      const old = column === "hand_json" ? player.hand_json : player.equipment_json;
      statements.push(spec(`UPDATE players SET ${column} = ?1 WHERE room_id = ?2 AND id = ?3 AND ${column} IS ?4
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = ${10 + pi} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [value, room.id, player.id, old, permit.sequence]));
      statements.push(guardChanges(room.id, permit.sequence, 40 + index, 1));
    });
  } else if (input.kind === "w05_deflection_choice") {
    const room = snapshot.room;
    const actor = snapshot.players.find(p => p.id === input.actorId);
    const index = snapshot.players.findIndex(p => p.id === input.actorId);
    if (!actor || index < 0) throw new TypeError("The Deflection actor is unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?13, pending_json = ?1, discard_json = ?2,
      log_json = ?3, causal_envelope_json = ?4 WHERE id = ?5 AND code = ?6 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?7 AND turn_epoch = ?8 AND phase = 'response' AND pending_json IS ?9
      AND discard_json IS ?10 AND log_json IS ?11 AND causal_envelope_json IS ?12
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?5 AND s.sequence = ?14 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?5 AND s.sequence = ?14 AND s.step_id = 2 AND s.ok = 1)`,
      [input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, input.phase, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (input.choice === "redirect") {
      const column = input.costZone === "equipment" ? "equipment_json" : "hand_json";
      const value = input.costZone === "equipment" ? input.targetEquipmentJson : input.targetHandJson;
      statements.push(spec(`UPDATE players SET ${column} = ?1 WHERE room_id = ?2 AND id = ?3 AND ${column} IS ?4
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = ${10 + index} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [value, room.id, actor.id, input.costZone === "equipment" ? actor.equipment_json : actor.hand_json, permit.sequence]));
      statements.push(guardChanges(room.id, permit.sequence, 40, 1));
    }
  } else if (input.kind === "w05_yin_yang_choice") {
    const room = snapshot.room;
    const actor = snapshot.players.find(p => p.id === input.actorId);
    const source = snapshot.players.find(p => p.id === input.sourceId);
    const ai = snapshot.players.findIndex(p => p.id === input.actorId);
    const si = snapshot.players.findIndex(p => p.id === input.sourceId);
    if (!actor || !source || ai < 0 || si < 0) throw new TypeError("The Yin-Yang participants are unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?16, pending_json = ?1, deck_json = ?2, discard_json = ?3,
      log_json = ?4, causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase = 'response' AND pending_json IS ?10
      AND deck_json IS ?11 AND discard_json IS ?12 AND log_json IS ?13 AND causal_envelope_json IS ?14
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 2 AND s.ok = 1)`,
      [input.pendingJson, input.deckJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson, room.deck_json, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence, input.phase]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    const affected = input.choice === "discard" ? actor : source;
    const index = input.choice === "discard" ? ai : si;
    statements.push(spec(`UPDATE players SET hand_json = ?1 WHERE room_id = ?2 AND id = ?3 AND hand_json IS ?4
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = ${10 + index} AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [input.choice === "discard" ? input.targetHandJson : input.sourceHandJson, room.id, affected.id, affected.hand_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 40, 1));
  } else if (input.kind === "w11_green_dragon") {
    const playerId = input.stage === "apply" ? input.actorId : input.targetId;
    const targetIndex = snapshot.players.findIndex(player => player.id === playerId);
    const target = snapshot.players[targetIndex], room = snapshot.room;
    if (!target) throw new TypeError("The Green Dragon player is unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3, log_json = ?4,
      causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase IS ?10 AND pending_json IS ?11
      AND discard_json IS ?12 AND log_json IS ?13 AND causal_envelope_json IS ?14
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, room.phase, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (input.stage !== "decline") {
      statements.push(spec(`UPDATE players SET hand_json = ?1, hp = ?2 WHERE room_id = ?3 AND id = ?4
        AND hand_json IS ?5 AND hp IS ?6
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = ${10 + targetIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
        [input.handJson ?? target.hand_json, input.hp ?? target.hp, room.id, target.id, target.hand_json, target.hp, permit.sequence]));
      statements.push(guardChanges(room.id, permit.sequence, 40, 1));
    }
  } else if (input.kind === "w11_axe") {
    const target = snapshot.players.find(player => player.id === (input.stage === "apply" ? input.actorId : input.targetId));
    const targetIndex = snapshot.players.findIndex(player => player.id === (input.stage === "apply" ? input.actorId : input.targetId));
    if (!target) throw new TypeError("The Axe target is unavailable.");
    const room = snapshot.room;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3, log_json = ?4,
      causal_envelope_json = ?5 WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
      AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase IS ?10 AND pending_json IS ?11
      AND discard_json IS ?12 AND log_json IS ?13 AND causal_envelope_json IS ?14
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 0 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?6 AND s.sequence = ?15 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.pendingJson, input.discardJson, input.logJson, input.causalEnvelopeJson, room.id, room.code,
        input.expectedTurnSeat, input.expectedTurnEpoch, room.phase, input.expectedPendingJson, room.discard_json,
        room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (input.stage === "open" || input.stage === "apply" || input.stage === "resume") {
      statements.push(spec(`UPDATE players SET hand_json = ?1, hp = ?2, equipment_json = ?8 WHERE room_id = ?3 AND id = ?4
        AND hand_json IS ?5 AND hp IS ?6 AND equipment_json IS ?9
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = ${10 + targetIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?7 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
        [input.handJson ?? target.hand_json, input.hp ?? target.hp, room.id, target.id, target.hand_json, target.hp, permit.sequence, input.equipmentJson ?? target.equipment_json, target.equipment_json]));
      statements.push(guardChanges(room.id, permit.sequence, 40, 1));
    }
  } else if ((input.kind === "w11_jijiang_damage" || input.kind === "w11_yin_yang_damage")) {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const actor = snapshot.players[actorIndex];
    if (!actor) throw new TypeError("The damage target is unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = NULL, log_json = ?2, causal_envelope_json = NULL
      WHERE id = ?3 AND code = ?4 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?5 AND turn_epoch = ?6 AND phase = 'response' AND pending_json IS ?7
        AND log_json IS ?8 AND causal_envelope_json IS ?9
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?10 AND s.step_id = 0 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?10 AND s.step_id = 2 AND s.ok = 1)`,
      [input.phase, input.logJson, snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
        input.expectedPendingJson, snapshot.room.log_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(spec(`UPDATE players SET hp = ?1 WHERE room_id = ?2 AND id = ?3 AND hp IS ?4
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5
        AND s.step_id = ${10 + actorIndex} AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?2 AND s.sequence = ?5
        AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [input.hp, snapshot.room.id, actor.id, actor.hp, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
  } else if (input.kind === "w05_play") {
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Play actor is unavailable.");
    const actorIndex = snapshot.players.findIndex((player) => player.id === actor.id);
    const actorSnapshotStep = 10 + actorIndex;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, discard_json = ?3,
        log_json = ?4, skill_state_json = ?5, causal_envelope_json = ?6
      WHERE id = ?7 AND code = ?8 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?9 AND turn_epoch = ?10 AND phase IS ?11 AND pending_json IS ?12
        AND discard_json IS ?13 AND log_json IS ?14 AND skill_state_json IS ?15
        AND causal_envelope_json IS ?16
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?7
          AND scope.sequence = ?17 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?7
          AND room_snapshot.sequence = ?17 AND room_snapshot.step_id = 2
          AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?7
          AND actor_snapshot.sequence = ?17 AND actor_snapshot.step_id = ${actorSnapshotStep}
          AND actor_snapshot.ok = 1)`,
    [input.phase, input.pendingJson, input.discardJson, input.logJson, input.skillStateJson,
      input.causalEnvelopeJson, snapshot.room.id, snapshot.room.code, input.expectedTurnSeat,
      input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson,
      snapshot.room.discard_json, snapshot.room.log_json, snapshot.room.skill_state_json,
      snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.discard_json IS ?10
        AND r.log_json IS ?11 AND r.skill_state_json IS ?12 AND r.causal_envelope_json IS ?13)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?14 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.discardJson, input.logJson, input.skillStateJson,
      input.causalEnvelopeJson, permit.sequence]));

    statements.push(spec(`UPDATE players SET hand_json = ?1, equipment_json = ?2, hp = ?3
      WHERE id = ?4 AND room_id = ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?5
          AND scope.sequence = ?6 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?5
          AND actor_snapshot.sequence = ?6 AND actor_snapshot.step_id = ${actorSnapshotStep}
          AND actor_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?5
          AND room_effect.sequence = ?6 AND room_effect.step_id = 31 AND room_effect.ok = 1)`,
    [input.handJson, input.equipmentJson, input.hp, actor.id, snapshot.room.id, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 41,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.discard_json IS ?10
        AND r.log_json IS ?11 AND r.skill_state_json IS ?12 AND r.causal_envelope_json IS ?13)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?14
          AND p.hand_json IS ?15 AND p.equipment_json IS ?16 AND p.hp IS ?17)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?4
          AND room_effect.sequence = ?18 AND room_effect.step_id = 31 AND room_effect.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?18 AND changed.step_id = 40 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.discardJson, input.logJson, input.skillStateJson,
      input.causalEnvelopeJson, actor.id, input.handJson, input.equipmentJson, input.hp, permit.sequence]));
  } else if (input.kind === "w05_zhiheng") {
    const { room } = snapshot;
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const actor = snapshot.players[actorIndex];
    if (!actor || input.targetId !== actor.id) throw new TypeError("The Equilibrium actor is unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, log_json = ?3,
        skill_state_json = ?4, causal_envelope_json = ?5, deck_json = ?6, discard_json = ?7
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?10 AND turn_epoch = ?11 AND phase IS ?12 AND pending_json IS ?13
        AND log_json IS ?14 AND skill_state_json IS ?15 AND causal_envelope_json IS ?16
        AND deck_json IS ?17 AND discard_json IS ?18
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?8 AND s.sequence = ?19
          AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?8 AND s.sequence = ?19
          AND s.step_id = 2 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?8 AND s.sequence = ?19
          AND s.step_id = ${10 + actorIndex} AND s.ok = 1)`,
    [input.phase, input.pendingJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson, input.deckJson,
      input.discardJson, room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase,
      input.expectedPendingJson, room.log_json, room.skill_state_json, room.causal_envelope_json,
      room.deck_json, room.discard_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    statements.push(spec(`UPDATE players SET hand_json = ?3, equipment_json = ?4
      WHERE room_id = ?1 AND id = ?5 AND hand_json IS ?6 AND equipment_json IS ?7 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = ${10 + actorIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
    [room.id, permit.sequence, input.handJson, input.equipmentJson, actor.id, actor.hand_json, actor.equipment_json]));
    statements.push(guardChanges(room.id, permit.sequence, 32, 1));
    statements.push(guardStep(room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1 AND r.status = 'playing'
        AND r.turn_seat IS ?6 AND r.turn_epoch = ?7 AND r.phase IS ?8 AND r.pending_json IS ?9
        AND r.log_json IS ?10 AND r.skill_state_json IS ?11 AND r.causal_envelope_json IS ?12
        AND r.deck_json IS ?13 AND r.discard_json IS ?14)
       AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?15
        AND p.hand_json IS ?16 AND p.equipment_json IS ?17)
       AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4 AND s.sequence = ?18
        AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)`,
    [room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.phase, input.pendingJson,
      input.logJson, input.skillStateJson, input.causalEnvelopeJson, input.deckJson, input.discardJson,
      actor.id, input.handJson, input.equipmentJson, permit.sequence]));
  } else if (input.kind === "w05_lust") {
    const { room } = snapshot;
    const actor = snapshot.players.find(p => p.id === input.actorId);
    const indices = [input.actorId, input.targetId, input.secondTargetId].map(id => snapshot.players.findIndex(p => p.id === id));
    if (!actor || indices.some(i => i < 0)) throw new TypeError("The Lust participants are unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, log_json = ?3, skill_state_json = ?4,
        causal_envelope_json = ?5, discard_json = ?6 WHERE id = ?7 AND code = ?8 AND write_protocol = 1
      AND status = 'playing' AND turn_seat IS ?9 AND turn_epoch = ?10 AND phase IS ?11 AND pending_json IS ?12
      AND log_json IS ?13 AND skill_state_json IS ?14 AND causal_envelope_json IS ?15 AND discard_json IS ?16
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17 AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17 AND s.step_id = 2 AND s.ok = 1)
      ${indices.map(i => `AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17 AND s.step_id = ${10 + i} AND s.ok = 1)`).join(" ")}`,
    [input.phase, input.pendingJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson, input.discardJson,
      room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson,
      room.log_json, room.skill_state_json, room.causal_envelope_json, room.discard_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    statements.push(spec(`UPDATE players SET hand_json = ?1, equipment_json = ?2 WHERE room_id = ?3 AND id = ?4
      AND token_hash = ?5 AND hand_json IS ?6 AND equipment_json IS ?7 AND alive = 1
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?3 AND s.sequence = ?8 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
    [input.handJson, input.equipmentJson, room.id, actor.id, input.tokenHash, actor.hand_json, actor.equipment_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 32, 1));
    statements.push(guardStep(room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1 AND r.status = 'playing'
        AND r.turn_seat IS ?6 AND r.turn_epoch = ?7 AND r.phase = ?8 AND r.pending_json IS ?9 AND r.log_json IS ?10
        AND r.skill_state_json IS ?11 AND r.causal_envelope_json IS ?12 AND r.discard_json IS ?13)
      AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?14 AND p.hand_json IS ?15 AND p.equipment_json IS ?16)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4 AND s.sequence = ?17 AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)`,
    [room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.phase, input.pendingJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, input.discardJson, actor.id, input.handJson, input.equipmentJson, permit.sequence]));
  } else if (input.kind === "w05_prodigal_healer") {
    const { room } = snapshot;
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    const actor = snapshot.players[actorIndex], target = snapshot.players[targetIndex];
    if (!actor || !target) throw new TypeError("The Prodigal Healer participants are unavailable.");
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, log_json = ?3,
        skill_state_json = ?4, causal_envelope_json = ?5, discard_json = ?6
      WHERE id = ?7 AND code = ?8 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?9 AND turn_epoch = ?10 AND phase IS ?11 AND pending_json IS ?12
        AND log_json IS ?13 AND skill_state_json IS ?14 AND causal_envelope_json IS ?15 AND discard_json IS ?16
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17
          AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17
          AND s.step_id = 2 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17
          AND s.step_id = ${10 + actorIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?7 AND s.sequence = ?17
          AND s.step_id = ${10 + targetIndex} AND s.ok = 1)`,
    [input.phase, input.pendingJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson, input.discardJson,
      room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson,
      room.log_json, room.skill_state_json, room.causal_envelope_json, room.discard_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    statements.push(spec(`UPDATE players SET hand_json = ?3, hp = ?4 WHERE room_id = ?1 AND id = ?5
      AND hand_json IS ?6 AND hp IS ?7 AND alive = 1
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
        AND s.step_id = ${10 + actorIndex} AND s.ok = 1)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
        AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
    [room.id, permit.sequence, input.handJson, actor.id === target.id ? input.hp : actor.hp,
      actor.id, actor.hand_json, actor.hp]));
    statements.push(guardChanges(room.id, permit.sequence, 32, 1));
    if (actor.id !== target.id) {
      statements.push(spec(`UPDATE players SET hp = ?3 WHERE room_id = ?1 AND id = ?4 AND hp IS ?5 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = ${10 + targetIndex} AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)`,
      [room.id, permit.sequence, input.hp, target.id, target.hp]));
      statements.push(guardChanges(room.id, permit.sequence, 33, 1));
    }
    statements.push(guardStep(room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7 AND r.phase = ?8
        AND r.pending_json IS ?9 AND r.log_json IS ?10 AND r.skill_state_json IS ?11
        AND r.causal_envelope_json IS ?12 AND r.discard_json IS ?13)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4 AND s.sequence = ?14
        AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)
      ${actor.id === target.id ? "" : "AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4 AND s.sequence = ?14 AND s.step_id = 33 AND s.value = 1 AND s.ok = 1)"}`,
    [room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.phase, input.pendingJson,
      input.logJson, input.skillStateJson, input.causalEnvelopeJson, input.discardJson, permit.sequence]));
  } else if (input.kind === "w05_influencing_attack" || input.kind === "w05_fanjian" || input.kind === "w05_self_sacrifice" || input.kind === "w05_rende" || input.kind === "w05_betrothment") {
    const actorIndex = snapshot.players.findIndex((player) => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex((player) => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0) throw new TypeError("The canonical Influencing actor or target is unavailable.");
    const actorSnapshotStep = 10 + actorIndex;
    const targetSnapshotStep = 10 + targetIndex;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, log_json = ?3,
        skill_state_json = ?4, causal_envelope_json = ?5 ${input.kind === "w05_betrothment" ? ", discard_json = ?16" : ""}
      WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase IS ?10 AND pending_json IS ?11
        AND log_json IS ?12 AND skill_state_json IS ?13 AND causal_envelope_json IS ?14
        ${input.kind === "w05_betrothment" ? "AND discard_json IS ?17" : ""}
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?6
          AND scope.sequence = ?15 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?6
          AND room_snapshot.sequence = ?15 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?6
          AND actor_snapshot.sequence = ?15 AND actor_snapshot.step_id = ${actorSnapshotStep} AND actor_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step target_snapshot WHERE target_snapshot.room_uuid = ?6
          AND target_snapshot.sequence = ?15 AND target_snapshot.step_id = ${targetSnapshotStep} AND target_snapshot.ok = 1)`,
    [input.phase, input.pendingJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson,
      snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.expectedPhase, input.expectedPendingJson, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence,
      ...(input.kind === "w05_betrothment" ? [input.discardJson, snapshot.room.discard_json] : [])]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    if (input.kind === "w05_self_sacrifice") {
      const actor = snapshot.players[actorIndex]!;
      statements.push(spec(`UPDATE players SET hp = ?3 WHERE room_id = ?1 AND id = ?4 AND hp IS ?5 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`, [snapshot.room.id, permit.sequence, input.hp, actor.id, actor.hp]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 32, 1));
    }
    if (input.kind === "w05_rende") {
      const actor = snapshot.players[actorIndex]!, target = snapshot.players[targetIndex]!;
      statements.push(spec(`UPDATE players SET hand_json = ?3 ${input.sourceHp !== actor.hp ? ", hp = ?4" : ""}
        WHERE room_id = ?1 AND id = ?5 AND hand_json IS ?6 AND hp IS ?7 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [snapshot.room.id, permit.sequence, input.sourceHandJson, input.sourceHp, actor.id, actor.hand_json, actor.hp]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 32, 1));
      statements.push(spec(`UPDATE players SET hand_json = ?3 WHERE room_id = ?1 AND id = ?4 AND hand_json IS ?5 AND hp IS ?6 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)`,
      [snapshot.room.id, permit.sequence, input.targetHandJson, target.id, target.hand_json, target.hp]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 33, 1));
    }
    if (input.kind === "w05_betrothment") {
      const actor = snapshot.players[actorIndex]!, target = snapshot.players[targetIndex]!;
      statements.push(spec(`UPDATE players SET hand_json = ?3, hp = ?4
        WHERE room_id = ?1 AND id = ?5 AND hand_json IS ?6 AND hp IS ?7 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [snapshot.room.id, permit.sequence, input.sourceHandJson, input.sourceHp, actor.id, actor.hand_json, actor.hp]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 32, 1));
      statements.push(spec(`UPDATE players SET hp = ?3 WHERE room_id = ?1 AND id = ?4 AND hp IS ?5 AND alive = 1
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
          AND s.step_id = 32 AND s.value = 1 AND s.ok = 1)`,
      [snapshot.room.id, permit.sequence, input.targetHp, target.id, target.hp]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 33, 1));
    }
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7
        AND r.phase = ?13 AND r.pending_json IS ?8 AND r.log_json IS ?9
        AND r.skill_state_json IS ?10 AND r.causal_envelope_json IS ?11)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?12 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)
        ${input.kind === "w05_rende" ? `AND EXISTS(SELECT 1 FROM players a WHERE a.room_id = ?4 AND a.id = ?14 AND a.hand_json IS ?15 AND a.hp IS ?16)
          AND EXISTS(SELECT 1 FROM players t WHERE t.room_id = ?4 AND t.id = ?17 AND t.hand_json IS ?18 AND t.hp IS ?19)
          AND EXISTS(SELECT 1 FROM canonical_tx_step done WHERE done.room_uuid = ?4 AND done.sequence = ?12
            AND done.step_id = 33 AND done.value = 1 AND done.ok = 1)` : input.kind === "w05_betrothment" ? `
          AND EXISTS(SELECT 1 FROM players a WHERE a.room_id = ?4 AND a.id = ?14 AND a.hand_json IS ?15 AND a.hp IS ?16)
          AND EXISTS(SELECT 1 FROM players t WHERE t.room_id = ?4 AND t.id = ?17 AND t.hp IS ?18)
          AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.discard_json IS ?19)
          AND EXISTS(SELECT 1 FROM canonical_tx_step done WHERE done.room_uuid = ?4 AND done.sequence = ?12
            AND done.step_id = 33 AND done.value = 1 AND done.ok = 1)` : ""}`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.pendingJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson, permit.sequence, input.phase,
      ...(input.kind === "w05_rende" ? [input.actorId, input.sourceHandJson, input.sourceHp, input.targetId,
        input.targetHandJson, snapshot.players[targetIndex]!.hp] : input.kind === "w05_betrothment"
        ? [input.actorId, input.sourceHandJson, input.sourceHp, input.targetId, input.targetHp, input.discardJson] : [])]));

  } else if (input.kind === "w08_window_claim") {
    const pending = parsePendingForCanonicalWindow(snapshot.room.pending_json);
    const shared = pending?.kind === "shared_response_window";
    const tableKind = shared ? "shared" : "negation";
    const rows = snapshot.submissions.filter((row) => row.table_kind === tableKind
      && row.room_id === snapshot.room.id && row.window_id === input.windowId);
    const exactRowGuards = rows.map((_, index) => `AND EXISTS(SELECT 1 FROM canonical_tx_step row_${index}
        WHERE row_${index}.room_uuid = ?2 AND row_${index}.sequence = ?11
          AND row_${index}.step_id = ${101 + index} AND row_${index}.ok = 1)`).join("\n        ");
    statements.push(spec(`UPDATE rooms SET phase = 'resolving', pending_json = ?1
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?4 AND turn_epoch = ?5 AND phase IS ?6 AND pending_json IS ?7
        AND log_json IS ?8 AND skill_state_json IS ?9 AND causal_envelope_json IS ?10
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?2
          AND scope.sequence = ?11 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?2
          AND room_snapshot.sequence = ?11 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step window_rows WHERE window_rows.room_uuid = ?2
          AND window_rows.sequence = ?11 AND window_rows.step_id = 100 AND window_rows.ok = 1)
        ${exactRowGuards}`,
    [input.claimedPendingJson, snapshot.room.id, snapshot.room.code, snapshot.room.turn_seat,
      snapshot.room.turn_epoch, snapshot.room.phase, snapshot.room.pending_json, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.phase = 'resolving' AND r.pending_json IS ?6
        AND r.turn_seat IS ?7 AND r.turn_epoch = ?8)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?9 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.claimedPendingJson, snapshot.room.turn_seat,
      snapshot.room.turn_epoch, permit.sequence]));

  } else if (input.kind === "w09_window_settle" && (input.transitionKind === "shared_dying_peach" || input.transitionKind === "shared_dying_no_winner")) {
    const { room } = snapshot;
    const rows = snapshot.submissions.filter(row => row.table_kind === "shared" && row.room_id === room.id && row.window_id === input.windowId);
    const rowGuards = rows.map((_, index) => `AND EXISTS(SELECT 1 FROM canonical_tx_step row_${index}
      WHERE row_${index}.room_uuid = ?1 AND row_${index}.sequence = ?2 AND row_${index}.step_id = ${101 + index} AND row_${index}.ok = 1)`).join("\n");
    statements.push(spec(`UPDATE rooms SET phase = ?3, pending_json = ?4, deck_json = ?5, discard_json = ?6,
      log_json = ?7, skill_state_json = ?8, causal_envelope_json = ?9, shared_response_commit_id = NULL
      WHERE id = ?1 AND code = ?10 AND write_protocol = 1 AND status = 'playing' AND phase = 'resolving'
        AND pending_json IS ?11 AND turn_seat IS ?12 AND turn_epoch = ?13
        AND deck_json IS ?14 AND discard_json IS ?15 AND log_json IS ?16 AND skill_state_json IS ?17
        AND causal_envelope_json IS ?18
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = 2 AND s.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = 100 AND s.ok = 1)
        ${rowGuards}`,
    [room.id, permit.sequence, input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, room.code, room.pending_json, room.turn_seat, room.turn_epoch,
      room.deck_json, room.discard_json, room.log_json, room.skill_state_json, room.causal_envelope_json]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    if (new Set(input.playerChanges.map(c => c.playerId)).size !== input.playerChanges.length) throw new TypeError("Duplicate W09 player.");
    input.playerChanges.forEach((change, index) => {
      const player = snapshot.players.find(p => p.id === change.playerId);
      if (!player || change.hp === undefined || change.alive === undefined || change.handJson === undefined
        || change.judgementJson === undefined || change.equipmentJson === undefined) throw new TypeError("Invalid W09 dying player.");
      const snapshotStep = 10 + snapshot.players.indexOf(player);
      statements.push(spec(`UPDATE players SET hp = ?3, alive = ?4, hand_json = ?5, judgement_json = ?6, equipment_json = ?7
        WHERE room_id = ?1 AND id = ?8 AND hp IS ?9 AND alive IS ?10 AND hand_json IS ?11
          AND judgement_json IS ?12 AND equipment_json IS ?13
          AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
            AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)
          AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2
            AND s.step_id = ${snapshotStep} AND s.ok = 1)`,
      [room.id, permit.sequence, change.hp, change.alive, change.handJson, change.judgementJson, change.equipmentJson,
        player.id, player.hp, player.alive, player.hand_json, player.judgement_json, player.equipment_json]));
      statements.push(guardChanges(room.id, permit.sequence, 40 + index, 1));
    });
    statements.push(spec("DELETE FROM shared_response_window_submissions WHERE room_id IS ?1 AND window_id IS ?2", [room.id, input.windowId]));
    statements.push(guardChanges(room.id, permit.sequence, 50, rows.length));
    const values: (string | number | null)[] = [room.id, permit.sequence, input.phase, input.pendingJson, input.deckJson,
      input.discardJson, input.logJson, input.skillStateJson, input.causalEnvelopeJson, room.code, room.turn_seat, room.turn_epoch, input.windowId];
    const playerChecks = input.playerChanges.map((c, index) => {
      const first = values.length + 3;
      values.push(c.playerId, c.hp ?? null, c.alive ?? null, c.handJson ?? null, c.judgementJson ?? null, c.equipmentJson ?? null);
      return `AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?1 AND p.id IS ?${first}
        AND p.hp IS ?${first + 1} AND p.alive IS ?${first + 2} AND p.hand_json IS ?${first + 3}
        AND p.judgement_json IS ?${first + 4} AND p.equipment_json IS ?${first + 5})
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = ${40 + index} AND s.value = 1 AND s.ok = 1)`;
    }).join("\n");
    statements.push(guardStep(room.id, permit.sequence, 51, `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?1 AND r.code = ?11
      AND r.write_protocol = 1 AND r.status = 'playing' AND r.turn_seat IS ?12 AND r.turn_epoch = ?13
      AND r.phase IS ?4 AND r.pending_json IS ?5 AND r.deck_json IS ?6 AND r.discard_json IS ?7
      AND r.log_json IS ?8 AND r.skill_state_json IS ?9 AND r.causal_envelope_json IS ?10
      AND r.shared_response_commit_id IS NULL)
      AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = ?1 AND s.window_id = ?14)
      AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?1 AND s.sequence = ?2 AND s.step_id = 50 AND s.value = ?15 AND s.ok = 1)
      ${playerChecks}`, [...values.slice(2, 9), room.code, room.turn_seat, room.turn_epoch, input.windowId, rows.length, ...values.slice(13)]));
  } else if (input.kind === "w09_window_settle") {
    const pending = parsePendingForCanonicalWindow(snapshot.room.pending_json);
    const table = pending?.kind === "shared_response_window"
      ? "shared_response_window_submissions" : "negation_window_submissions";
    const tableKind = table === "shared_response_window_submissions" ? "shared" : "negation";
    const exactRows = snapshot.submissions.filter((row) => row.room_id === snapshot.room.id
      && row.window_id === input.windowId && row.table_kind === tableKind);
    const exactRowGuards = exactRows.map((_, index) => `AND EXISTS(SELECT 1 FROM canonical_tx_step row_${index}
        WHERE row_${index}.room_uuid = ?8 AND row_${index}.sequence = ?18
          AND row_${index}.step_id = ${101 + index} AND row_${index}.ok = 1)`).join("\n        ");
    const deleteStep = 31 + input.playerChanges.length;
    const postStep = deleteStep + 1;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, deck_json = ?3, discard_json = ?4,
        log_json = ?5, causal_envelope_json = ?6, skill_state_json = ?7
        ${tableKind === "shared" ? ", shared_response_commit_id = NULL" : ""}
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?10 AND turn_epoch = ?11 AND phase = 'resolving' AND pending_json IS ?12
        AND deck_json IS ?13 AND discard_json IS ?14 AND log_json IS ?15
        AND skill_state_json IS ?16 AND causal_envelope_json IS ?17
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?8
          AND scope.sequence = ?18 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?8
          AND room_snapshot.sequence = ?18 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step window_rows WHERE window_rows.room_uuid = ?8
          AND window_rows.sequence = ?18 AND window_rows.step_id = 100 AND window_rows.ok = 1)
        ${exactRowGuards}`,
    [input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson, input.causalEnvelopeJson,
      input.skillStateJson, snapshot.room.id, snapshot.room.code, snapshot.room.turn_seat, snapshot.room.turn_epoch,
      snapshot.room.pending_json, snapshot.room.deck_json, snapshot.room.discard_json, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    input.playerChanges.forEach((change, index) => {
      const player = snapshot.players.find((candidate) => candidate.id === change.playerId);
      if (!player) throw new TypeError("The canonical W09 player is unavailable.");
      const playerSnapshotStep = 10 + snapshot.players.findIndex((candidate) => candidate.id === player.id);
      const playerStep = 31 + index;
      const column = change.hp !== undefined ? "hp" : change.handJson !== undefined ? "hand_json" : "judgement_json";
      const value = change.hp ?? change.handJson ?? change.judgementJson;
      if (value === undefined || [change.hp, change.handJson, change.judgementJson].filter(item => item !== undefined).length !== 1) throw new TypeError("Invalid W09 player change.");
      statements.push(spec(`UPDATE players SET ${column} = ?1 WHERE id = ?2 AND room_id = ?3
        AND alive = 1 AND ${column} IS ?4
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_changed WHERE room_changed.room_uuid = ?3
          AND room_changed.sequence = ?5 AND room_changed.step_id = 30 AND room_changed.value = 1 AND room_changed.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step player_snapshot WHERE player_snapshot.room_uuid = ?3
          AND player_snapshot.sequence = ?5 AND player_snapshot.step_id = ${playerSnapshotStep} AND player_snapshot.ok = 1)`,
      [value, player.id, snapshot.room.id, player[column], permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, playerStep, 1));
    });
    statements.push(spec(`DELETE FROM ${table} WHERE room_id IS ?1 AND window_id IS ?2`,
      [snapshot.room.id, input.windowId]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, deleteStep, exactRows.length));
    const changedPlayerChecks = input.playerChanges.map((change, index) => {
      const playerStep = 31 + index;
      return `AND EXISTS(SELECT 1 FROM players changed_player_${index}
          WHERE changed_player_${index}.room_id = ?4 AND changed_player_${index}.id = ?${18 + index * 2}
            AND changed_player_${index}.${change.hp !== undefined ? "hp" : change.handJson !== undefined ? "hand_json" : change.equipmentJson !== undefined ? "equipment_json" : "judgement_json"} IS ?${19 + index * 2})
        AND EXISTS(SELECT 1 FROM canonical_tx_step player_changed_${index}
          WHERE player_changed_${index}.room_uuid = ?4 AND player_changed_${index}.sequence = ?16
            AND player_changed_${index}.step_id = ${playerStep} AND player_changed_${index}.value = 1 AND player_changed_${index}.ok = 1)`;
    }).join("\n        ");
    const postValues: (string | number | null)[] = [snapshot.room.id, snapshot.room.code, snapshot.room.turn_seat,
      snapshot.room.turn_epoch, input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, input.windowId, permit.sequence, exactRows.length];
    input.playerChanges.forEach((change) => postValues.push(change.playerId, change.hp ?? change.handJson ?? change.equipmentJson ?? change.judgementJson ?? null));
    statements.push(guardStep(snapshot.room.id, permit.sequence, postStep,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch IS ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11
        AND r.log_json IS ?12 AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14
        ${tableKind === "shared" ? "AND r.shared_response_commit_id IS NULL" : ""})
        AND NOT EXISTS(SELECT 1 FROM ${table} current WHERE current.room_id = ?4 AND current.window_id = ?15)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_changed WHERE room_changed.room_uuid = ?4
          AND room_changed.sequence = ?16 AND room_changed.step_id = 30 AND room_changed.value = 1 AND room_changed.ok = 1)
        ${changedPlayerChecks}
        AND EXISTS(SELECT 1 FROM canonical_tx_step rows_deleted WHERE rows_deleted.room_uuid = ?4
          AND rows_deleted.sequence = ?16 AND rows_deleted.step_id = ${deleteStep} AND rows_deleted.value = ?17 AND rows_deleted.ok = 1)`,
    postValues));

  } else if (input.kind === "w05_stratagem_root") {
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Stratagem actor is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    const retiredRows = input.retiredNegationRows;
    const retiredPredicates = retiredRows.map((_, index) => {
      const first = 6 + index * 5;
      return `AND EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id IS ?${first}
        AND n.window_id IS ?${first + 1} AND n.player_id IS ?${first + 2}
        AND n.submission_json IS ?${first + 3} AND n.created_at IS ?${first + 4}
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id IS ?${first} AND p.id IS ?${first + 2}))`;
    }).join("\n      ");
    const retiredValues: (string | number | null)[] = [snapshot.room.id, retiredRows.length];
    retiredRows.forEach((row) => retiredValues.push(row.room_id, row.window_id, row.player_id,
      row.submission_json, row.created_at));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 29,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.pending_json IS NULL)
        AND (SELECT COUNT(*) FROM negation_window_submissions n WHERE n.room_id = ?4) = ?5
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = ?4)
        ${retiredPredicates}`,
    retiredValues));
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, deck_json = ?3, discard_json = ?4,
        log_json = ?5, skill_state_json = ?6, causal_envelope_json = ?7
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?10 AND turn_epoch = ?11 AND phase IS ?12 AND pending_json IS ?13
        AND deck_json IS ?14 AND discard_json IS ?15 AND log_json IS ?16
        AND skill_state_json IS ?17 AND causal_envelope_json IS ?18
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = ?8)
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?8
          AND scope.sequence = ?19 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step retired_rows WHERE retired_rows.room_uuid = ?8
          AND retired_rows.sequence = ?19 AND retired_rows.step_id = 29 AND retired_rows.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?8
          AND room_snapshot.sequence = ?19 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?8
          AND actor_snapshot.sequence = ?19 AND actor_snapshot.step_id = ${actorSnapshotStep} AND actor_snapshot.ok = 1)`,
    [input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, snapshot.room.id, snapshot.room.code,
      input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson,
      snapshot.room.deck_json, snapshot.room.discard_json, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    retiredRows.forEach((row, index) => {
      const deleteStep = 32 + index;
      statements.push(spec(`DELETE FROM negation_window_submissions
        WHERE room_id IS ?1 AND window_id IS ?2 AND player_id IS ?3
          AND submission_json IS ?4 AND created_at IS ?5
          AND EXISTS(SELECT 1 FROM players p WHERE p.room_id IS ?1 AND p.id IS ?3)
          AND EXISTS(SELECT 1 FROM canonical_game_scope scope WHERE scope.room_uuid IS ?1 AND scope.sequence = ?6)
          AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid IS ?1
            AND changed.sequence = ?6 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)`,
      [row.room_id, row.window_id, row.player_id, row.submission_json, row.created_at, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, deleteStep, 1));
    });
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11
        AND r.log_json IS ?12 AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14
        AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id))
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?15 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, permit.sequence]));
    statements.push(spec(`UPDATE players SET hand_json = ?1, judgement_json = ?2
      WHERE id = ?3 AND room_id = ?4 AND token_hash = ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?4
          AND scope.sequence = ?6 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?4
          AND actor_snapshot.sequence = ?6 AND actor_snapshot.step_id = ${actorSnapshotStep} AND actor_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?4
          AND room_effect.sequence = ?6 AND room_effect.step_id = 31 AND room_effect.ok = 1)`,
    [input.handJson, input.judgementJson, actor.id, snapshot.room.id, input.tokenHash, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 41,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11
        AND r.log_json IS ?12 AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?15
          AND p.token_hash = ?16 AND p.hand_json IS ?17 AND p.judgement_json IS ?18)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?4
          AND room_effect.sequence = ?19 AND room_effect.step_id = 31 AND room_effect.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?19 AND changed.step_id = 40 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, actor.id, input.tokenHash,
      input.handJson, input.judgementJson, permit.sequence]));
  } else if (input.kind === "w09_target_hand" || input.kind === "w09_target_card") {
    const actorIndex = snapshot.players.findIndex(player => player.id === input.actorId);
    const targetIndex = snapshot.players.findIndex(player => player.id === input.targetId);
    if (actorIndex < 0 || targetIndex < 0 || actorIndex === targetIndex) throw new TypeError("The target choice is unavailable.");
    const actor = snapshot.players[actorIndex]!;
    const target = snapshot.players[targetIndex]!;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ${input.kind === "w09_target_card" ? "?17" : "NULL"}, deck_json = ?2, discard_json = ?3,
        log_json = ?4, skill_state_json = ?5, causal_envelope_json = NULL
      WHERE id = ?6 AND code = ?7 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?8 AND turn_epoch = ?9 AND phase = 'response' AND pending_json IS ?10
        AND deck_json IS ?11 AND discard_json IS ?12 AND log_json IS ?13
        AND skill_state_json IS ?14 AND causal_envelope_json IS ?15
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?6
          AND scope.sequence = ?16 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?6
          AND room_snapshot.sequence = ?16 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)`,
    [input.phase, input.deckJson, input.discardJson, input.logJson, input.skillStateJson, snapshot.room.id,
      snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPendingJson,
      snapshot.room.deck_json, snapshot.room.discard_json, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence,
      ...(input.kind === "w09_target_card" ? [input.pendingJson] : [])]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    if (input.kind === "w09_target_card") {
      statements.push(spec(`UPDATE players SET equipment_json = ?1, judgement_json = ?2
        WHERE id = ?3 AND room_id = ?4 AND hand_json IS ?5 AND equipment_json IS ?6 AND judgement_json IS ?7
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?8 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step player_snapshot WHERE player_snapshot.room_uuid = ?4
          AND player_snapshot.sequence = ?8 AND player_snapshot.step_id = ${10 + targetIndex} AND player_snapshot.ok = 1)`,
      [input.targetEquipmentJson, input.targetJudgementJson, target.id, snapshot.room.id,
        target.hand_json, target.equipment_json, target.judgement_json, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
      statements.push(spec(`UPDATE players SET hand_json = ?1 WHERE id = ?2 AND room_id = ?3 AND hand_json IS ?4
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?3
          AND changed.sequence = ?5 AND changed.step_id = 40 AND changed.value = 1 AND changed.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step player_snapshot WHERE player_snapshot.room_uuid = ?3
          AND player_snapshot.sequence = ?5 AND player_snapshot.step_id = ${10 + actorIndex} AND player_snapshot.ok = 1)`,
      [input.sourceHandJson, actor.id, snapshot.room.id, actor.hand_json, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 50, 1));
    } else {
      for (const [player, index, hand, step] of [
        [target, targetIndex, input.targetHandJson, 40], [actor, actorIndex, input.sourceHandJson, 50],
      ] as const) {
        statements.push(spec(`UPDATE players SET hand_json = ?1 WHERE id = ?2 AND room_id = ?3 AND hand_json IS ?4
          AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?3
            AND changed.sequence = ?5 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)
          AND EXISTS(SELECT 1 FROM canonical_tx_step player_snapshot WHERE player_snapshot.room_uuid = ?3
            AND player_snapshot.sequence = ?5 AND player_snapshot.step_id = ${10 + index} AND player_snapshot.ok = 1)`,
        [hand, player.id, snapshot.room.id, player.hand_json, permit.sequence]));
        statements.push(guardChanges(snapshot.room.id, permit.sequence, step, 1));
      }
    }
    const publicPost = input.kind === "w09_target_card";
    statements.push(guardStep(snapshot.room.id, permit.sequence, 51,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7 AND r.phase = ?8
        AND r.pending_json ${publicPost ? "IS ?21" : "IS NULL"} AND r.deck_json IS ?9 AND r.discard_json IS ?10 AND r.log_json IS ?11
        AND r.skill_state_json IS ?12 AND r.causal_envelope_json IS NULL)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?13 AND p.token_hash = ?14 AND p.hand_json IS ?15)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?16 AND p.hand_json IS ?17
          ${publicPost ? "AND p.equipment_json IS ?19 AND p.judgement_json IS ?20" : ""})
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4 AND s.sequence = ?18
          AND s.step_id = 50 AND s.value = 1 AND s.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.phase,
      input.deckJson, input.discardJson, input.logJson, input.skillStateJson, actor.id, input.tokenHash,
      input.sourceHandJson, target.id, input.targetHandJson, permit.sequence,
      ...(publicPost ? [input.targetEquipmentJson, input.targetJudgementJson, input.pendingJson] : [])]));
  } else if (input.kind === "w09_private_choice") {
    const { room } = snapshot;
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, deck_json = ?3, discard_json = ?4,
      log_json = ?5, causal_envelope_json = ?6 WHERE id = ?7 AND code = ?8 AND write_protocol = 1
      AND status = 'playing' AND turn_seat IS ?9 AND turn_epoch = ?10 AND phase = ?11
      AND pending_json IS ?12 AND deck_json IS ?13 AND discard_json IS ?14 AND log_json IS ?15
      AND causal_envelope_json IS ?16 AND EXISTS(SELECT 1 FROM canonical_tx_step s
        WHERE s.room_uuid = ?7 AND s.sequence = ?17 AND s.step_id = 0 AND s.value = 1 AND s.ok = 1)`,
    [input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson, input.causalEnvelopeJson,
      room.id, room.code, input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase,
      input.expectedPendingJson, room.deck_json, room.discard_json, room.log_json, room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(room.id, permit.sequence, 30, 1));
    input.playerChanges.forEach((change, index) => {
      const prior = snapshot.players.find(player => player.id === change.playerId);
      if (!prior) throw new TypeError("The private choice recipient is unavailable.");
      const zones = change.equipmentJson !== undefined || change.judgementJson !== undefined;
      statements.push(spec(`UPDATE players SET hand_json = ?1, hp = ?2
        ${zones ? ", equipment_json = ?8, judgement_json = ?9" : ""} WHERE id = ?3 AND room_id = ?4
        AND hand_json IS ?5 AND hp IS ?6
        ${zones ? "AND equipment_json IS ?10 AND judgement_json IS ?11" : ""}
        AND EXISTS(SELECT 1 FROM canonical_tx_step s
          WHERE s.room_uuid = ?4 AND s.sequence = ?7 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)`,
      [change.handJson, change.hp, change.playerId, room.id, prior.hand_json, prior.hp, permit.sequence,
        ...(zones ? [change.equipmentJson ?? prior.equipment_json, change.judgementJson ?? prior.judgement_json,
          prior.equipment_json, prior.judgement_json] : [])]));
      statements.push(guardChanges(room.id, permit.sequence, 40 + index, 1));
    });
    const changedPlayers = input.playerChanges.map((change, index) => ({ change, i: 15 + index * 5,
      prior: snapshot.players.find(player => player.id === change.playerId)! }));
    statements.push(guardStep(room.id, permit.sequence, 80,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.phase = ?6
        AND r.pending_json IS ?7 AND r.deck_json IS ?8 AND r.discard_json IS ?9 AND r.log_json IS ?10
        AND r.causal_envelope_json IS ?11 AND r.turn_seat IS ?12 AND r.turn_epoch = ?13)
        AND EXISTS(SELECT 1 FROM canonical_tx_step s WHERE s.room_uuid = ?4
          AND s.sequence = ?14 AND s.step_id = 30 AND s.value = 1 AND s.ok = 1)
        ${changedPlayers.map(({ i }) => `AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4
          AND p.id = ?${i} AND p.hand_json IS ?${i + 1} AND p.hp IS ?${i + 2}
          AND p.equipment_json IS ?${i + 3} AND p.judgement_json IS ?${i + 4})`).join(" ")}`,
      [room.id, room.code, input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
        input.causalEnvelopeJson, input.expectedTurnSeat, input.expectedTurnEpoch, permit.sequence,
        ...changedPlayers.flatMap(({ change, prior }) => [change.playerId, change.handJson, change.hp,
          change.equipmentJson ?? prior.equipment_json, change.judgementJson ?? prior.judgement_json])]));
  } else if (input.kind === "w09_harvest_step") {
    const actor = snapshot.players.find(player => player.id === input.actorId);
    if (!actor) throw new TypeError("The Harvest actor is unavailable.");
    const actorStep = 10 + snapshot.players.findIndex(player => player.id === actor.id);
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, deck_json = ?3, discard_json = ?4,
        log_json = ?5, skill_state_json = ?6, causal_envelope_json = ?7
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?10 AND turn_epoch = ?11 AND phase = 'response' AND pending_json IS ?12
        AND deck_json IS ?13 AND discard_json IS ?14 AND log_json IS ?15
        AND skill_state_json IS ?16 AND causal_envelope_json IS ?17
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?8
          AND scope.sequence = ?18 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?8
          AND actor_snapshot.sequence = ?18 AND actor_snapshot.step_id = ${actorStep} AND actor_snapshot.ok = 1)`,
    [input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson, input.skillStateJson,
      input.causalEnvelopeJson, snapshot.room.id, snapshot.room.code, input.expectedTurnSeat,
      input.expectedTurnEpoch, input.expectedPendingJson, snapshot.room.deck_json, snapshot.room.discard_json,
      snapshot.room.log_json, snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    if (input.step === "choose") {
      if (!input.handJson || !input.tokenHash) throw new TypeError("The Harvest hand is unavailable.");
      statements.push(spec(`UPDATE players SET hand_json = ?1 WHERE id = ?2 AND room_id = ?3
        AND token_hash = ?4 AND hand_json IS ?5
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?3
          AND changed.sequence = ?6 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?3
          AND actor_snapshot.sequence = ?6 AND actor_snapshot.step_id = ${actorStep} AND actor_snapshot.ok = 1)`,
      [input.handJson, actor.id, snapshot.room.id, input.tokenHash, actor.hand_json, permit.sequence]));
      statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
    }
    statements.push(guardStep(snapshot.room.id, permit.sequence, 41,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch = ?7 AND r.phase = ?8
        AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11 AND r.log_json IS ?12
        AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?15 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)
        ${input.step === "choose" ? `AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?16
          AND p.token_hash = ?17 AND p.hand_json IS ?18)` : ""}`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson, input.skillStateJson,
      input.causalEnvelopeJson, permit.sequence, ...(input.step === "choose" ? [actor.id, input.tokenHash, input.handJson] : [])]));
  } else if (input.kind === "w05_stratagem_continue") {
    const actor = snapshot.players.find((player) => player.id === input.actorId);
    if (!actor) throw new TypeError("The canonical Stratagem continuation actor is unavailable.");
    const actorSnapshotStep = 10 + snapshot.players.findIndex((player) => player.id === actor.id);
    statements.push(spec(`UPDATE rooms SET phase = ?1, pending_json = ?2, deck_json = ?3, discard_json = ?4,
        log_json = ?5, skill_state_json = ?6, causal_envelope_json = ?7
      WHERE id = ?8 AND code = ?9 AND write_protocol = 1 AND status = 'playing'
        AND turn_seat IS ?10 AND turn_epoch IS ?11 AND phase IS ?12 AND pending_json IS ?13
        AND deck_json IS ?14 AND discard_json IS ?15 AND log_json IS ?16
        AND skill_state_json IS ?17 AND causal_envelope_json IS ?18
        AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = ?8)
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = ?8)
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?8
          AND scope.sequence = ?19 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_snapshot WHERE room_snapshot.room_uuid = ?8
          AND room_snapshot.sequence = ?19 AND room_snapshot.step_id = 2 AND room_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?8
          AND actor_snapshot.sequence = ?19 AND actor_snapshot.step_id = ${actorSnapshotStep}
          AND actor_snapshot.ok = 1)`,
    [input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, snapshot.room.id, snapshot.room.code,
      input.expectedTurnSeat, input.expectedTurnEpoch, input.expectedPhase, input.expectedPendingJson,
      snapshot.room.deck_json, snapshot.room.discard_json, snapshot.room.log_json,
      snapshot.room.skill_state_json, snapshot.room.causal_envelope_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch IS ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11
        AND r.log_json IS ?12 AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14
        AND NOT EXISTS(SELECT 1 FROM negation_window_submissions n WHERE n.room_id = r.id)
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id = r.id))
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?15 AND changed.step_id = 30 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, permit.sequence]));
    statements.push(spec(`UPDATE players SET hand_json = ?1, judgement_json = ?2
      WHERE id = ?3 AND room_id = ?4 AND token_hash = ?5
        AND hand_json IS ?6 AND judgement_json IS ?7
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?4
          AND scope.sequence = ?8 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step actor_snapshot WHERE actor_snapshot.room_uuid = ?4
          AND actor_snapshot.sequence = ?8 AND actor_snapshot.step_id = ${actorSnapshotStep}
          AND actor_snapshot.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?4
          AND room_effect.sequence = ?8 AND room_effect.step_id = 31 AND room_effect.ok = 1)`,
    [input.handJson, input.judgementJson, actor.id, snapshot.room.id, input.tokenHash, actor.hand_json,
      actor.judgement_json, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 41,
      `EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
        AND r.status = 'playing' AND r.turn_seat IS ?6 AND r.turn_epoch IS ?7
        AND r.phase IS ?8 AND r.pending_json IS ?9 AND r.deck_json IS ?10 AND r.discard_json IS ?11
        AND r.log_json IS ?12 AND r.skill_state_json IS ?13 AND r.causal_envelope_json IS ?14)
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = ?4 AND p.id = ?15 AND p.token_hash = ?16
          AND p.hand_json IS ?17 AND p.judgement_json IS ?18)
        AND EXISTS(SELECT 1 FROM canonical_tx_step room_effect WHERE room_effect.room_uuid = ?4
          AND room_effect.sequence = ?19 AND room_effect.step_id = 31 AND room_effect.ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step changed WHERE changed.room_uuid = ?4
          AND changed.sequence = ?19 AND changed.step_id = 40 AND changed.value = 1 AND changed.ok = 1)`,
    [snapshot.room.id, snapshot.room.code, input.expectedTurnSeat, input.expectedTurnEpoch,
      input.phase, input.pendingJson, input.deckJson, input.discardJson, input.logJson,
      input.skillStateJson, input.causalEnvelopeJson, actor.id, input.tokenHash,
      input.handJson, input.judgementJson, permit.sequence]));
  } else if (input.kind === "w01_join") {
    statements.push(spec(`INSERT INTO players(id, room_id, name, token_hash, seat, connected_at)
      SELECT ?1, r.id, ?2, ?3, ?4, ?5 FROM rooms r
      WHERE r.id = ?6 AND r.code = ?7 AND r.write_protocol = 1 AND r.status = 'lobby'
        AND r.test_room = 0 AND r.pending_json IS NULL AND r.turn_seat IS NULL
        AND ?4 >= 0 AND ?4 < MIN(r.max_players, ?8)
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) < MIN(r.max_players, ?8)
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?4)
        AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?1)
        AND NOT EXISTS(SELECT 1 FROM players WHERE token_hash = ?3)`,
    [input.playerId, input.playerName, input.tokenHash, input.seat, input.connectedAt,
      snapshot.room.id, snapshot.room.code, MAX_AVAILABLE_CLASSIC_PLAYERS]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, `EXISTS(SELECT 1 FROM players p
      JOIN rooms r ON r.id = p.room_id WHERE p.id = ?5 AND p.room_id = ?4 AND p.name IS ?6
        AND p.token_hash IS ?7 AND p.seat IS ?8 AND p.connected_at IS ?9 AND p.ready = 0
        AND p.alive = 1 AND p.is_test_player = 0 AND p.controller_type = 'human'
        AND r.id = ?4 AND r.code = ?10 AND r.write_protocol = 1 AND r.status = 'lobby'
        AND r.test_room = 0 AND r.pending_json IS NULL AND r.turn_seat IS NULL
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?11)`,
    [snapshot.room.id, input.playerId, input.playerName, input.tokenHash, input.seat, input.connectedAt,
      snapshot.room.code, snapshot.players.length + 1]));
  } else if (input.kind === "w19_ready") {
    statements.push(spec(`UPDATE players SET ready = ?1 WHERE room_id = ?2 AND id = ?3 AND token_hash = ?4
      AND ready IS ?5 AND ready IS NOT ?1
      AND EXISTS(SELECT 1 FROM rooms WHERE id = ?2 AND write_protocol = 1 AND status = 'lobby')`,
    [input.ready ? 1 : 0, snapshot.room.id, input.actorId, input.tokenHash,
      snapshot.players.find((player) => player.id === input.actorId)?.ready ?? -1]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, `EXISTS(SELECT 1 FROM players p JOIN rooms r ON r.id = p.room_id
      WHERE p.room_id = ?4 AND p.id = ?5 AND p.token_hash = ?6 AND p.ready = ?7
        AND r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL)`,
    [snapshot.room.id, input.actorId, input.tokenHash, input.ready ? 1 : 0]));
  } else if (input.kind === "w02_enable_all_bot") {
    statements.push(spec(`UPDATE rooms SET test_room = 1, test_hand_preset_json = ?1, test_hand_config_revision = 0
      WHERE id = ?2 AND host_player_id = ?3 AND status = 'lobby' AND test_room = 0
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?2) = 1
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?2 AND seat >= 0) = 1`,
    [presetJson, snapshot.room.id, input.actorId]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, `EXISTS(SELECT 1 FROM rooms r
      WHERE r.id = ?4 AND r.test_room = 1 AND r.test_hand_preset_json = ?5 AND r.test_hand_config_revision = 0
        AND r.status = 'lobby' AND r.host_player_id = ?6)`, [snapshot.room.id, presetJson, input.actorId]));
    statements.push(spec(`UPDATE players SET seat = -1, ready = 1, alive = 0, is_test_player = 1, controller_type = 'test'
      WHERE id = ?1 AND room_id = ?2 AND token_hash = ?3 AND seat >= 0 AND controller_type = 'human' AND is_test_player = 0
        AND EXISTS(SELECT 1 FROM rooms WHERE id = ?2 AND test_room = 1 AND status = 'lobby')`,
    [input.actorId, snapshot.room.id, input.tokenHash]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 40, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 41, `EXISTS(SELECT 1 FROM players p JOIN rooms r ON r.id = p.room_id
      WHERE p.room_id = ?4 AND p.id = ?5 AND p.token_hash = ?6 AND p.seat = -1 AND p.ready = 1
        AND p.alive = 0 AND p.is_test_player = 1 AND p.controller_type = 'test'
        AND r.test_room = 1 AND r.status = 'lobby')`, [snapshot.room.id, input.actorId, input.tokenHash]));
  } else if (input.kind === "w02_add_test_seats") {
    const valueRows = input.requestedSeats.map((_, index) => {
      const first = index * 3 + 1;
      return `(?${first}, ?${first + 1}, ?${first + 2})`;
    }).join(", ");
    const hostId = input.requestedSeats.length * 3 + 1;
    const tokenHash = hostId + 1;
    const connectedAt = hostId + 2;
    const roomId = hostId + 3;
    const roomCode = hostId + 4;
    const maxClassic = hostId + 5;
    const expectedPlayerCount = hostId + 6;
    const seatBindings = input.requestedSeats.flatMap(({ id, name, seat }) => [id, name, seat]);
    statements.push(spec(`WITH requested(id, name, seat) AS (VALUES ${valueRows})
      INSERT INTO players(id, room_id, name, token_hash, seat, ready, connected_at, is_test_player, controller_type)
      SELECT requested.id, r.id, requested.name, ?${tokenHash}, requested.seat, 1, ?${connectedAt}, 1, 'test'
      FROM requested CROSS JOIN rooms r
      WHERE r.id = ?${roomId} AND r.code = ?${roomCode} AND r.write_protocol = 1
        AND r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
        AND r.host_player_id = ?${hostId}
        AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?${hostId}
          AND host.token_hash = ?${tokenHash} AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_type = 'bot')
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?${expectedPlayerCount}
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id AND seat >= 0) + ${input.requestedSeats.length} <= MIN(r.max_players, ?${maxClassic})
        ${input.requestedSeats.map((_, index) => {
          const first = index * 3 + 1;
          return `AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?${first})
            AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?${first + 2})`;
        }).join("\n        ")}`,
    [...seatBindings, input.actorId, input.tokenHash, input.connectedAt, snapshot.room.id, snapshot.room.code,
      MAX_AVAILABLE_CLASSIC_PLAYERS, snapshot.players.length]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, input.requestedSeats.length));
    const rowBindings: (string | number | null)[] = [snapshot.room.id, snapshot.players.length + input.requestedSeats.length];
    const exactRows = input.requestedSeats.map(({ id, name, seat }) => {
      const first = rowBindings.length + 4;
      rowBindings.push(id, name, input.tokenHash, seat, input.connectedAt);
      return `AND EXISTS(SELECT 1 FROM players p WHERE p.id = ?${first} AND p.room_id = ?4
        AND p.name IS ?${first + 1} AND p.token_hash IS ?${first + 2} AND p.seat IS ?${first + 3}
        AND p.ready = 1 AND p.alive = 1 AND p.is_test_player = 1 AND p.controller_type = 'test'
        AND p.connected_at IS ?${first + 4})`;
    }).join("\n      ");
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `(SELECT COUNT(*) FROM players WHERE room_id = ?4) = ?5 AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = ?4 AND controller_type = 'bot') ${exactRows}`,
      rowBindings));
  } else if (input.kind === "w02_add_bot") {
    statements.push(spec(`INSERT INTO players(id, room_id, name, token_hash, seat, ready, connected_at,
        is_test_player, controller_type, controller_request_id)
      SELECT ?1, r.id, ?2, ?3, ?4, 0, ?5, 0, 'bot', ?6 FROM rooms r
      WHERE r.id = ?7 AND r.code = ?8 AND r.write_protocol = 1 AND r.status = 'lobby'
        AND r.pending_json IS NULL AND r.turn_seat IS NULL AND r.host_player_id = ?9 AND r.test_room = ?11
        AND ${genuineBotHostPredicate("r", 9, 10, snapshot.room.test_room)}
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) < r.max_players
        AND ?4 < CASE WHEN r.test_room = 1 THEN ?12 ELSE MIN(r.max_players, ?13) END
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id AND controller_type = 'bot')
          < CASE WHEN r.test_room = 1 THEN ${MAX_TEST_BOT_SEATS_PER_ROOM} ELSE ${MAX_BOT_SEATS_PER_ROOM} END
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND seat = ?4)
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_request_id = ?6)
        AND NOT EXISTS(SELECT 1 FROM players WHERE id = ?1)
        AND NOT EXISTS(SELECT 1 FROM players WHERE token_hash = ?3)
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND is_test_player = 1 AND seat >= 0)
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
        AND ${noResponseRowsPredicate("r")}`,
    [input.botId, input.botName, input.botTokenHash, input.seat, input.connectedAt, input.requestId,
      snapshot.room.id, snapshot.room.code, input.actorId, input.hostTokenHash, snapshot.room.test_room,
      MAX_TEST_BOT_SEATS_PER_ROOM, MAX_AVAILABLE_CLASSIC_PLAYERS]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));

    const expectedBot: CanonicalPlayerRow = {
      id: input.botId, room_id: snapshot.room.id, name: input.botName, token_hash: input.botTokenHash,
      seat: input.seat, role: null, ready: 0, hero: null, hp: null, max_hp: null, hero_options_json: null,
      hand_json: null, judgement_json: null, equipment_json: null, alive: 1, is_test_player: 0,
      controller_type: "bot", controller_request_id: input.requestId, connected_at: input.connectedAt,
    };
    const exactBotStart = 9;
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `EXISTS(SELECT 1 FROM players created WHERE ${indexedEqualities("created", PLAYER_COLUMNS, exactBotStart)})
        AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1
          AND r.status = 'lobby' AND r.test_room = ?6 AND r.host_player_id = ?7
          AND r.pending_json IS NULL AND r.turn_seat IS NULL
          AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?8
          AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
          AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
          AND ${noResponseRowsPredicate("r")})`,
    [snapshot.room.id, snapshot.room.code, snapshot.room.test_room, input.actorId, snapshot.players.length + 1,
      ...PLAYER_VALUES(expectedBot)]));
    snapshot.players.forEach((player, index) => {
      statements.push(exactPlayerGuard(player, permit.sequence, 32 + index));
    });
  } else if (input.kind === "w02_remove_bot") {
    const target = snapshot.players.find((player) => player.id === input.botId)!;
    statements.push(spec(`DELETE FROM players WHERE id = ?1 AND room_id = ?2 AND controller_type = 'bot'
        AND is_test_player = 0 AND seat = ?6 AND token_hash = 'bot:no-login:' || ?1
        AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?2 AND r.code = ?3 AND r.write_protocol = 1
          AND r.status = 'lobby' AND r.test_room = ?7 AND r.host_player_id = ?4
          AND ${genuineBotHostPredicate("r", 4, 5, snapshot.room.test_room)}
          AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?8
          AND r.pending_json IS NULL AND r.turn_seat IS NULL
          AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
          AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
          AND ${noResponseRowsPredicate("r")})
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions WHERE player_id = ?1)
        AND NOT EXISTS(SELECT 1 FROM negation_window_submissions WHERE player_id = ?1)`,
    [input.botId, snapshot.room.id, snapshot.room.code, input.actorId, input.tokenHash, target.seat,
      snapshot.room.test_room, snapshot.players.length]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31,
      `NOT EXISTS(SELECT 1 FROM players removed WHERE removed.id = ?4 AND removed.room_id = ?5)
        AND EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?5 AND r.code = ?6 AND r.write_protocol = 1
          AND r.status = 'lobby' AND r.test_room = ?7 AND r.host_player_id = ?8
          AND r.pending_json IS NULL AND r.turn_seat IS NULL
          AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = ?9
          AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
          AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id)
          AND ${noResponseRowsPredicate("r")})
        AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions WHERE player_id = ?4)
        AND NOT EXISTS(SELECT 1 FROM negation_window_submissions WHERE player_id = ?4)`,
    [input.botId, snapshot.room.id, snapshot.room.code, snapshot.room.test_room, input.actorId, snapshot.players.length - 1]));
    snapshot.players.filter((player) => player.id !== target.id).forEach((player, index) => {
      statements.push(guardStep(snapshot.room.id, permit.sequence, 32 + index,
        `EXISTS(SELECT 1 FROM players remaining WHERE remaining.room_id = ?4
          AND ${indexedEqualities("remaining", PLAYER_COLUMNS, 5)})`,
      [snapshot.room.id, ...PLAYER_VALUES(player)]));
    });
  } else if (input.kind === "w02_enable_test_room") {
    statements.push(spec(`UPDATE rooms SET test_room = 1, test_hand_preset_json = ?1, test_hand_config_revision = 0
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND host_player_id = ?4
        AND status = 'lobby' AND test_room = 0 AND pending_json IS NULL AND turn_seat IS NULL
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?2) = ?5
        AND (SELECT COUNT(*) FROM players WHERE room_id = ?2 AND seat >= 0) = ?5
        AND ?5 BETWEEN ${MIN_CLASSIC_PLAYERS} AND MIN(max_players, ?6)
        AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = ?2 AND host.id = ?4
          AND host.token_hash = ?7 AND host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
        AND NOT EXISTS(SELECT 1 FROM players member WHERE member.room_id = ?2 AND (member.seat < 0
          OR (member.id = ?4 AND (member.token_hash IS NOT ?7
            OR member.controller_type IS NOT 'human' OR member.is_test_player IS NOT 0))
          OR (member.id <> ?4 AND (member.token_hash IS NOT ?7
            OR member.controller_type IS NOT 'test' OR member.is_test_player IS NOT 1))))
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = ?2 AND controller_type = 'bot')
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = ?2)
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = ?2)`,
    [presetJson, snapshot.room.id, snapshot.room.code, input.actorId, snapshot.players.length,
      MAX_AVAILABLE_CLASSIC_PLAYERS, input.tokenHash]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, `EXISTS(SELECT 1 FROM rooms r
      WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1 AND r.test_room = 1
        AND r.test_hand_preset_json IS ?6 AND r.test_hand_config_revision = 0
        AND r.status = 'lobby' AND r.pending_json IS NULL AND r.turn_seat IS NULL
        AND r.host_player_id = ?7
        AND (SELECT COUNT(*) FROM players WHERE room_id = r.id) = (SELECT COUNT(*) FROM players WHERE room_id = r.id AND seat >= 0)
        AND NOT EXISTS(SELECT 1 FROM players member WHERE member.room_id = r.id AND (member.seat < 0
          OR (member.id = ?7 AND (member.token_hash IS NOT ?8 OR member.controller_type IS NOT 'human' OR member.is_test_player IS NOT 0))
          OR (member.id <> ?7 AND (member.token_hash IS NOT ?8 OR member.controller_type IS NOT 'test' OR member.is_test_player IS NOT 1))))
        AND NOT EXISTS(SELECT 1 FROM players WHERE room_id = r.id AND controller_type = 'bot')
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = r.id)
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = r.id))`,
    [snapshot.room.id, snapshot.room.code, presetJson, input.actorId, input.tokenHash]));
  } else if (input.kind === "w02_configure_test_hands") {
    statements.push(spec(`UPDATE rooms SET test_hand_preset_json = ?1, test_hand_config_revision = test_hand_config_revision + 1
      WHERE id = ?2 AND code = ?3 AND write_protocol = 1 AND status = 'lobby' AND test_room = 1
        AND pending_json IS NULL AND turn_seat IS NULL AND test_hand_config_revision = ?6
        AND test_hand_config_revision < 9007199254740991
        AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = ?2 AND host.id = ?4
          AND host.token_hash = ?5
          AND ((host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
            OR (host.seat = -1 AND host.controller_type = 'test' AND host.is_test_player = 1)))
        AND EXISTS(SELECT 1 FROM canonical_tx_step scope WHERE scope.room_uuid = ?2
          AND scope.sequence = ?7 AND scope.step_id = 0 AND scope.value = 1 AND scope.ok = 1)
        AND NOT EXISTS(SELECT 1 FROM bot_work WHERE room_id = ?2)
        AND NOT EXISTS(SELECT 1 FROM bot_room_scheduler WHERE room_id = ?2)`,
    [presetJson, snapshot.room.id, snapshot.room.code, input.actorId, input.tokenHash, input.expectedRevision, permit.sequence]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 30, 1));
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, `EXISTS(SELECT 1 FROM rooms r
      WHERE r.id = ?4 AND r.code = ?5 AND r.write_protocol = 1 AND r.status = 'lobby' AND r.test_room = 1
        AND r.test_hand_preset_json IS ?6 AND r.test_hand_config_revision = ?8
        AND ?8 = ?7 + 1 AND r.pending_json IS NULL AND r.turn_seat IS NULL AND r.host_player_id = ?9
        AND EXISTS(SELECT 1 FROM players host WHERE host.room_id = r.id AND host.id = ?9 AND host.token_hash = ?10
          AND ((host.seat >= 0 AND host.controller_type = 'human' AND host.is_test_player = 0)
            OR (host.seat = -1 AND host.controller_type = 'test' AND host.is_test_player = 1))))`,
    [snapshot.room.id, snapshot.room.code, presetJson, input.expectedRevision, input.expectedRevision + 1,
      input.actorId, input.tokenHash]));
  } else if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") {
    const windowInput = input as Extract<CanonicalOperationInput, { kind: "w07_shared_submission" | "w07_negation_submission" }>;
    const table = input.kind === "w07_shared_submission" ? "shared_response_window_submissions" : "negation_window_submissions";
    const pendingKind = input.kind === "w07_shared_submission" ? "shared_response_window" : "negation_window";
    const phase = input.kind === "w07_shared_submission" ? "phase IN ('response', 'dying')" : "phase = 'response'";
    const eligibleField = input.kind === "w07_shared_submission" ? "eligiblePlayerIds" : "seatOrderPlayerIds";
    const actorAlive = input.kind === "w07_negation_submission" ? " AND p.alive = 1" : "";
    const choiceJson = JSON.stringify(windowInput.choice);
    statements.push(spec(`INSERT INTO ${table}(room_id, window_id, player_id, submission_json, created_at)
      SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS(SELECT 1 FROM rooms r WHERE r.id = ?1 AND r.write_protocol = 1 AND r.status = 'playing'
        AND ${phase} AND r.pending_json = ?6 AND json_valid(r.pending_json)
        AND json_extract(r.pending_json, '$.kind') = '${pendingKind}'
        AND json_extract(r.pending_json, '$.windowId') = ?2
        AND json_extract(r.pending_json, '$.settlement') IS NULL
        AND json_extract(r.pending_json, '$.deadline') > ?5
        AND EXISTS(SELECT 1 FROM players p WHERE p.room_id = r.id AND p.id = ?3 AND p.token_hash = ?7${actorAlive})
        AND EXISTS(SELECT 1 FROM json_each(r.pending_json, '$.${eligibleField}') e WHERE e.value = ?3))
        AND NOT EXISTS(SELECT 1 FROM ${table} old WHERE old.window_id = ?2 AND old.player_id = ?3${input.kind === "w07_shared_submission" ? " AND old.room_id = ?1" : ""})`,
    [snapshot.room.id, windowInput.windowId, windowInput.actorId, choiceJson, windowInput.now,
      snapshot.room.pending_json, windowInput.tokenHash]));
    statements.push(spec(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
      VALUES(?1, ?2, 30, changes(), CASE WHEN changes() IN (0, 1) THEN 1 ELSE 0 END)`, [snapshot.room.id, permit.sequence]));
    const evidence = noEffectReason
      ? noEffectEvidencePredicate(snapshot, permit, windowInput, noEffectReason)
      : { predicate: "0", values: [] as readonly (string | number | null)[] };
    const insertedFirst = 4 + evidence.values.length;
    const insertedRowPredicate = `EXISTS(SELECT 1 FROM ${table} inserted WHERE inserted.room_id = ?${insertedFirst}
      AND inserted.window_id = ?${insertedFirst + 1} AND inserted.player_id = ?${insertedFirst + 2}
      AND inserted.submission_json IS ?${insertedFirst + 3} AND inserted.created_at IS ?${insertedFirst + 4})`;
    const resultPredicate = `(EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2 AND step_id = 30 AND value = 1)
        AND ${insertedRowPredicate})
      OR (EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2 AND step_id = 30 AND value = 0)
        AND (${evidence.predicate}))`;
    statements.push(guardStep(snapshot.room.id, permit.sequence, 31, resultPredicate, [
      ...evidence.values, snapshot.room.id, windowInput.windowId, windowInput.actorId, choiceJson, windowInput.now,
    ]));
    const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
    statements.push(spec(`UPDATE canonical_room_control SET scheduling_revision = scheduling_revision + 1,
        projection_revision = projection_revision + 1
      WHERE room_uuid = ?1 AND protocol = 1 AND lifecycle = 'active' AND scheduler_initialized = 1
        AND scheduling_revision = ?2 AND projection_revision = ?3
        AND scheduling_revision < ${CANONICAL_MAX_COUNTER} AND projection_revision < ${CANONICAL_MAX_COUNTER}
        AND ?4 > sealed_through
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?4 AND step_id = 0 AND value = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?4 AND step_id = 30 AND value = 1)
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?4 AND step_id = 31 AND ok = 1)
        AND EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence = ?4
          AND mutation_id = ?5 AND intent_digest = ?6 AND operation_kind = ?7 AND state = 'registered')`,
    [permit.roomUuid, control?.scheduling_revision ?? -1, control?.projection_revision ?? -1,
      permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]));
    statements.push(spec(`INSERT INTO canonical_tx_step(room_uuid, sequence, step_id, value, ok)
      VALUES(?1, ?2, 90, changes(), CASE WHEN changes() = (SELECT value FROM canonical_tx_step
        WHERE room_uuid = ?1 AND sequence = ?2 AND step_id = 30) THEN 1 ELSE 0 END)`, [permit.roomUuid, permit.sequence]));
    statements.push(spec(`UPDATE canonical_write_permit SET
        state = CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid = ?2 AND sequence = ?3 AND step_id = 30) = 1
          THEN 'committed' ELSE 'no_effect' END,
        effect_id = CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid = ?2 AND sequence = ?3 AND step_id = 30) = 1
          THEN ?1 ELSE NULL END,
      reason = CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid = ?2 AND sequence = ?3 AND step_id = 30) = 0
          THEN ?7 ELSE NULL END,
        committed_s = (SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid = ?2),
        committed_p = (SELECT projection_revision FROM canonical_room_control WHERE room_uuid = ?2)
      WHERE room_uuid = ?2 AND sequence = ?3 AND mutation_id = ?4 AND intent_digest = ?5
        AND operation_kind = ?6 AND state = 'registered'
        AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid = ?2 AND sequence = ?3 AND step_id = 31 AND ok = 1)`,
      [`f1:${permit.mutationId}`, permit.roomUuid, permit.sequence, permit.mutationId, permit.intentDigest,
      permit.operationKind, noEffectReason ?? "closed"]));
    statements.push(guardChanges(snapshot.room.id, permit.sequence, 91, 1));
    statements.push(spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2", [snapshot.room.id, permit.sequence]));
    statements.push(spec(`SELECT p.room_uuid, p.sequence, p.mutation_id, p.intent_digest, p.operation_kind, p.state,
      p.effect_id, p.reason, p.committed_s, p.committed_p, c.scheduling_revision, c.projection_revision,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = p.room_uuid) AS scratch_count
      FROM canonical_write_permit p JOIN canonical_room_control c ON c.room_uuid = p.room_uuid
      WHERE p.room_uuid = ?1 AND p.sequence = ?2`, [permit.roomUuid, permit.sequence]));
    return statements;
  }
  else {
    return noEffectStatements(snapshot, permit, input, "stale" as never);
  }
  statements.push(...finishMutationStatements(snapshot, permit, `f1:${permit.mutationId}`));
  return statements;
}

function noEffectStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit, input: CanonicalOperationInput,
  reason: "identical" | "conflict" | "closed"): readonly CanonicalStatement[] {
  const statements = commonMutationPrefix(snapshot, permit);
  if (input.kind === "w07_shared_submission" || input.kind === "w07_negation_submission") {
    statements.push(...w07SubmissionSnapshotStatements(snapshot, permit, input));
  }
  const evidence = noEffectEvidencePredicate(snapshot, permit, input, reason);
  statements.push(guardStep(snapshot.room.id, permit.sequence, 80, evidence.predicate, evidence.values));
  statements.push(spec(`UPDATE canonical_write_permit SET state = 'no_effect', reason = ?1,
      committed_s = (SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid = ?2),
      committed_p = (SELECT projection_revision FROM canonical_room_control WHERE room_uuid = ?2)
    WHERE room_uuid = ?2 AND sequence = ?3 AND mutation_id = ?4 AND intent_digest = ?5
      AND operation_kind = ?6 AND state = 'registered'
      AND EXISTS(SELECT 1 FROM canonical_room_control c WHERE c.room_uuid = ?2 AND c.lifecycle = 'active'
        AND ?3 > c.sealed_through AND ?3 <= c.reserved_high)`,
  [reason, permit.roomUuid, permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]));
  statements.push(guardChanges(snapshot.room.id, permit.sequence, 81, 1));
  statements.push(spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = ?2", [snapshot.room.id, permit.sequence]));
  statements.push(spec(`SELECT p.room_uuid, p.sequence, p.mutation_id, p.intent_digest, p.operation_kind, p.state,
    p.effect_id, p.reason, p.committed_s, p.committed_p,
    (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = p.room_uuid) AS scratch_count
    FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence = ?2`, [snapshot.room.id, permit.sequence]));
  return statements;
}

export function canonicalOperationStatements(snapshot: CanonicalSnapshot, permit: CanonicalPermit,
  input: CanonicalOperationInput, presetJson: string, noEffectReason?: "identical" | "conflict" | "closed"): readonly CanonicalStatement[] {
  const control = snapshot.protocol.kind === "protected" ? snapshot.protocol.control : null;
  const counterAtLimit = !control || control.scheduling_revision >= CANONICAL_MAX_COUNTER
    || control.projection_revision >= CANONICAL_MAX_COUNTER;
  if (noEffectReason && (input.kind === "w19_ready"
    || input.kind === "w02_add_test_seats" && input.requestedSeats.length === 0 || counterAtLimit)) {
    return noEffectStatements(snapshot, permit, input, noEffectReason);
  }
  return mutationEffectStatements(snapshot, permit, input, presetJson, noEffectReason);
}

export function sealCanonicalStatements(control: CanonicalControlRow,
  entries: readonly CanonicalSealEntry[]): readonly CanonicalStatement[] {
  if (entries.length < 1 || entries.length > CANONICAL_MAX_OUTSTANDING
    || entries.some((entry, index) => entry.permit.sequence !== control.sealed_through + index + 1
      || entry.permit.roomUuid !== control.room_uuid)) {
    throw new TypeError("Canonical seal entries must be a contiguous bounded prefix for this room.");
  }
  const roomUuid = control.room_uuid;
  const from = control.sealed_through;
  const through = entries[entries.length - 1].permit.sequence;
  const statements: CanonicalStatement[] = [
    initialScratchGuard(roomUuid, 0),
    guardStep(roomUuid, 0, 2, `EXISTS(SELECT 1 FROM canonical_room_control c JOIN rooms r ON r.id = c.room_uuid
      WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
        AND r.write_protocol = 1 AND c.sealed_through = ?4 AND c.acked_through <= ?4
        AND ?5 > ?4 AND ?5 <= c.reserved_high AND ?5 - c.acked_through <= ${CANONICAL_MAX_OUTSTANDING})`, [from, through]),
  ];
  entries.forEach(({ permit, revoked }, index) => {
    const q = permit.sequence;
    const base = 10 + index * 3;
    const insertSql = `INSERT INTO canonical_write_permit(room_uuid, sequence, mutation_id, intent_digest, operation_kind, state)
      SELECT ?1, ?2, ?3, ?4, ?5, 'sealed_uncommitted' FROM canonical_room_control c
      WHERE c.room_uuid = ?1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
        AND c.sealed_through = ?6 AND c.reserved_high = ?2 - 1 AND ?2 - c.acked_through <= ${CANONICAL_MAX_OUTSTANDING}
        AND NOT EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence = ?2)`;
    statements.push(spec(insertSql, [roomUuid, q, permit.mutationId, permit.intentDigest, permit.operationKind, from]));
    statements.push(guardStep(roomUuid, 0, base, `EXISTS(SELECT 1 FROM canonical_write_permit p
      WHERE p.room_uuid = ?1 AND p.sequence = ?5 AND p.mutation_id = ?6 AND p.intent_digest = ?7
        AND p.operation_kind = ?8 AND p.state IN ('registered', 'committed', 'no_effect', 'sealed_uncommitted'))`,
    [roomUuid, q, permit.mutationId, permit.intentDigest, permit.operationKind]));
    statements.push(spec(`UPDATE canonical_room_control SET reserved_high = CASE WHEN reserved_high < ?2 THEN ?2 ELSE reserved_high END
      WHERE room_uuid = ?1 AND lifecycle = 'active' AND scheduler_initialized = 1 AND sealed_through = ?3
        AND reserved_high >= ?2 - 1 AND ?2 - acked_through <= ${CANONICAL_MAX_OUTSTANDING}`,
    [roomUuid, q, from]));
    statements.push(guardChanges(roomUuid, 0, base + 1, 1));
    statements.push(spec(`UPDATE canonical_write_permit SET state = 'sealed_uncommitted'
      WHERE room_uuid = ?1 AND sequence = ?2 AND mutation_id = ?3 AND intent_digest = ?4
        AND operation_kind = ?5 AND state = 'registered' AND ?6 = 1`,
    [roomUuid, q, permit.mutationId, permit.intentDigest, permit.operationKind, revoked ? 1 : 0]));
    statements.push(guardStep(roomUuid, 0, base + 2, `EXISTS(SELECT 1 FROM canonical_write_permit p
      WHERE p.room_uuid = ?1 AND p.sequence = ?5 AND p.mutation_id = ?6 AND p.intent_digest = ?7
        AND p.operation_kind = ?8 AND p.state IN ('committed', 'no_effect', 'sealed_uncommitted'))`,
    [roomUuid, q, permit.mutationId, permit.intentDigest, permit.operationKind]));
  });
  statements.push(guardStep(roomUuid, 0, 200, `
    (SELECT COUNT(*) FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence > ?4 AND p.sequence <= ?5
      AND p.state IN ('committed', 'no_effect', 'sealed_uncommitted')) = ?6
    AND (SELECT COUNT(*) FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence > ?4 AND p.sequence <= ?5) = ?6`,
  [from, through, entries.length]));
  statements.push(spec(`UPDATE canonical_room_control SET sealed_through = ?2
    WHERE room_uuid = ?1 AND protocol = 1 AND lifecycle = 'active' AND scheduler_initialized = 1
      AND sealed_through = ?3 AND reserved_high >= ?2 AND acked_through <= ?3
      AND ?2 - acked_through <= ${CANONICAL_MAX_OUTSTANDING}`, [roomUuid, through, from]));
  statements.push(guardChanges(roomUuid, 0, 201, 1));
  statements.push(spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0", [roomUuid]));
  statements.push(spec(`SELECT c.room_uuid, c.protocol, c.lifecycle, c.scheduler_initialized, c.scheduling_revision,
      c.projection_revision, c.reserved_high, c.sealed_through, c.acked_through,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = c.room_uuid) AS scratch_count
      FROM canonical_room_control c WHERE c.room_uuid = ?1`, [roomUuid]));
  statements.push(spec(`SELECT sequence, mutation_id, intent_digest, operation_kind, state, effect_id, reason, committed_s, committed_p
      FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence > ?2 AND sequence <= ?3 ORDER BY sequence`,
  [roomUuid, from, through]));
  return statements;
}

export function ackCanonicalStatements(witness: CanonicalAckWitness, currentHigh: number): readonly CanonicalStatement[] {
  const { roomUuid, oldAck, through, coveredS } = witness;
  const expectedCount = through - oldAck;
  if (!Number.isSafeInteger(expectedCount) || expectedCount < 1 || expectedCount > CANONICAL_MAX_OUTSTANDING
    || !Number.isSafeInteger(currentHigh) || currentHigh < through || witness.permits.length !== expectedCount
    || witness.permits.some((permit, index) => permit.roomUuid !== roomUuid
      || permit.sequence !== oldAck + index + 1)) {
    throw new TypeError("Canonical ACK must cover the exact contiguous bounded permit prefix.");
  }
  const exactTupleGuards = witness.permits.map((permit, index) => guardStep(roomUuid, 0, 10 + index,
    `EXISTS(SELECT 1 FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence = ?4
      AND p.mutation_id = ?5 AND p.intent_digest = ?6 AND p.operation_kind = ?7
      AND p.state IN ('committed', 'no_effect', 'sealed_uncommitted'))`,
  [permit.sequence, permit.mutationId, permit.intentDigest, permit.operationKind]));
  return [
    initialScratchGuard(roomUuid, 0),
    guardStep(roomUuid, 0, 2, `EXISTS(SELECT 1 FROM canonical_room_control c
      WHERE c.room_uuid = ?1 AND c.protocol = 1 AND c.lifecycle = 'active' AND c.scheduler_initialized = 1
        AND c.acked_through = ?4 AND ?5 > ?4 AND ?5 <= c.sealed_through AND c.reserved_high = ?6 AND ?5 <= ?6
        AND ?5 - ?4 <= ${CANONICAL_MAX_OUTSTANDING}
        AND c.scheduling_revision >= ?7
        AND (SELECT COUNT(*) FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence > ?4 AND p.sequence <= ?5
          AND p.state IN ('committed', 'no_effect', 'sealed_uncommitted')) = ?8
        AND NOT EXISTS(SELECT 1 FROM canonical_write_permit p WHERE p.room_uuid = ?1 AND p.sequence > ?4 AND p.sequence <= ?5
          AND p.state = 'committed' AND p.committed_s > ?7))`,
    [oldAck, through, currentHigh, coveredS, expectedCount]),
    ...exactTupleGuards,
    spec(`UPDATE canonical_room_control SET acked_through = ?2 WHERE room_uuid = ?1 AND lifecycle = 'active'
      AND scheduler_initialized = 1 AND acked_through = ?3 AND ?2 <= sealed_through`, [roomUuid, through, oldAck]),
    guardChanges(roomUuid, 0, 3, 1),
    spec(`DELETE FROM canonical_write_permit WHERE room_uuid = ?1 AND sequence > ?2 AND sequence <= ?3
      AND state IN ('committed', 'no_effect', 'sealed_uncommitted')`, [roomUuid, oldAck, through]),
    guardChanges(roomUuid, 0, 4, expectedCount),
    spec("DELETE FROM canonical_tx_step WHERE room_uuid = ?1 AND sequence = 0", [roomUuid]),
    spec(`SELECT room_uuid, protocol, lifecycle, scheduler_initialized, scheduling_revision, projection_revision,
      reserved_high, sealed_through, acked_through,
      (SELECT COUNT(*) FROM canonical_write_permit WHERE room_uuid = ?1) AS permit_count,
      (SELECT COUNT(*) FROM canonical_tx_step WHERE room_uuid = ?1) AS scratch_count
      FROM canonical_room_control WHERE room_uuid = ?1`, [roomUuid]),
  ];
}

export function canonicalStatementCountForSeal(entryCount: number): number {
  return 6 * entryCount + 8;
}
