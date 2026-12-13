import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";

export const rooms = sqliteTable("rooms", {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  hostPlayerId: text("host_player_id").notNull(),
  status: text("status").notNull().default("lobby"),
  maxPlayers: integer("max_players").notNull().default(8),
  createdAt: integer("created_at").notNull(),
  turnSeat: integer("turn_seat"),
  turnEpoch: integer("turn_epoch").notNull().default(0),
  turnStartPublicSequence: integer("turn_start_public_sequence"),
  phase: text("phase"),
  deckJson: text("deck_json"),
  discardJson: text("discard_json"),
  logJson: text("log_json"),
  pendingJson: text("pending_json"),
  sharedResponseCommitId: text("shared_response_commit_id"),
  skillStateJson: text("skill_state_json"),
  causalEnvelopeJson: text("causal_envelope_json"),
  testRoom: integer("test_room", { mode: "boolean" }).notNull().default(false),
  testHandPresetJson: text("test_hand_preset_json"),
  testHandConfigRevision: integer("test_hand_config_revision").notNull().default(0),
  writeProtocol: integer("write_protocol").notNull().default(0),
}, (table) => [
  uniqueIndex("rooms_code_unique").on(table.code),
  check("rooms_write_protocol_check", sql`typeof(${table.writeProtocol}) = 'integer' AND ${table.writeProtocol} IN (0, 1)`),
]);

export const players = sqliteTable("players", {
  id: text("id").primaryKey(),
  roomId: text("room_id").notNull(),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull(),
  seat: integer("seat").notNull(),
  role: text("role"),
  ready: integer("ready", { mode: "boolean" }).notNull().default(false),
  hero: text("hero"),
  hp: integer("hp"),
  maxHp: integer("max_hp"),
  heroOptionsJson: text("hero_options_json"),
  handJson: text("hand_json"),
  judgementJson: text("judgement_json"),
  equipmentJson: text("equipment_json"),
  alive: integer("alive", { mode: "boolean" }).notNull().default(true),
  isTestPlayer: integer("is_test_player", { mode: "boolean" }).notNull().default(false),
  controllerType: text("controller_type").notNull().default("human"),
  controllerRequestId: text("controller_request_id"),
  connectedAt: integer("connected_at").notNull(),
}, (table) => [
  uniqueIndex("players_room_seat_unique").on(table.roomId, table.seat),
  uniqueIndex("players_room_controller_request_unique").on(table.roomId, table.controllerRequestId),
]);

export const gameAudit = sqliteTable("game_audit", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  roomId: text("room_id").notNull(),
  eventKey: text("event_key"),
  eventType: text("event_type").notNull(),
  actorId: text("actor_id"),
  actorName: text("actor_name"),
  action: text("action"),
  phaseBefore: text("phase_before"),
  phaseAfter: text("phase_after"),
  turnSeatBefore: integer("turn_seat_before"),
  turnSeatAfter: integer("turn_seat_after"),
  actingPlayerBefore: text("acting_player_before"),
  actingPlayerAfter: text("acting_player_after"),
  detailJson: text("detail_json"),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("idx_game_audit_room_id").on(table.roomId, table.id),
  uniqueIndex("game_audit_room_event_unique").on(table.roomId, table.eventKey),
]);

export const auditScope = sqliteTable("audit_scope", {
  id: integer("id").primaryKey(),
  roomId: text("room_id").notNull(),
});

/** Private shared-window intents; never join these rows into public room projections. */
export const negationWindowSubmissions = sqliteTable("negation_window_submissions", {
  roomId: text("room_id").notNull(),
  windowId: text("window_id").notNull(),
  playerId: text("player_id").notNull(),
  submissionJson: text("submission_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  primaryKey({ columns: [table.windowId, table.playerId] }),
  index("idx_negation_window_submissions_room").on(table.roomId),
]);

/** Durable, bounded server-owned work for deterministic Staging bot actions. */
export const botWork = sqliteTable("bot_work", {
  decisionId: text("decision_id").primaryKey(),
  roomId: text("room_id").notNull(),
  botId: text("bot_id").notNull(),
  actionRevision: text("action_revision").notNull(),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: integer("available_at").notNull(),
  leaseToken: text("lease_token"),
  leaseUntil: integer("lease_until"),
  budgetReserved: integer("budget_reserved", { mode: "boolean" }).notNull().default(false),
  errorCode: text("error_code"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  check("bot_work_status_check", sql`${table.status} IN ('pending', 'claimed', 'consumed', 'waiting_for_human', 'unsupported', 'stale', 'failed')`),
  check("bot_work_attempts_check", sql`${table.attempts} BETWEEN 0 AND 3`),
  uniqueIndex("bot_work_room_bot_revision_unique").on(table.roomId, table.botId, table.actionRevision),
  index("bot_work_status_available_idx").on(table.status, table.availableAt, table.leaseUntil),
]);

/** Per-room scheduler lease and conservative dispatched-action budget. */
export const botRoomScheduler = sqliteTable("bot_room_scheduler", {
  roomId: text("room_id").primaryKey(),
  leaseToken: text("lease_token"),
  leaseUntil: integer("lease_until").notNull().default(0),
  actionsReserved: integer("actions_reserved").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [check("bot_room_scheduler_budget_check_v2", sql`${table.actionsReserved} BETWEEN 0 AND 400`)]);

/** Inactive canonical write protocol control state, keyed by the room UUID. */
export const canonicalRoomControl = sqliteTable("canonical_room_control", {
  roomUuid: text("room_uuid").primaryKey().notNull(),
  protocol: integer("protocol").notNull(),
  lifecycle: text("lifecycle").notNull(),
  schedulerInitialized: integer("scheduler_initialized").notNull().default(0),
  schedulingRevision: integer("scheduling_revision").notNull().default(0),
  projectionRevision: integer("projection_revision").notNull().default(0),
  reservedHigh: integer("reserved_high").notNull().default(0),
  sealedThrough: integer("sealed_through").notNull().default(0),
  ackedThrough: integer("acked_through").notNull().default(0),
}, (table) => [
  check("canonical_room_control_protocol_check", sql`typeof(${table.protocol}) = 'integer' AND ${table.protocol} = 1`),
  check("canonical_room_control_lifecycle_check", sql`${table.lifecycle} IN ('bootstrap', 'active', 'retired')`),
  check("canonical_room_control_scheduler_initialized_check", sql`typeof(${table.schedulerInitialized}) = 'integer' AND ${table.schedulerInitialized} IN (0, 1)`),
  check("canonical_room_control_scheduling_revision_check", sql`typeof(${table.schedulingRevision}) = 'integer' AND ${table.schedulingRevision} BETWEEN 0 AND 9007199254740991`),
  check("canonical_room_control_projection_revision_check", sql`typeof(${table.projectionRevision}) = 'integer' AND ${table.projectionRevision} BETWEEN 0 AND 9007199254740991`),
  check("canonical_room_control_reserved_high_check", sql`typeof(${table.reservedHigh}) = 'integer' AND ${table.reservedHigh} BETWEEN 0 AND 9007199254740991`),
  check("canonical_room_control_sealed_through_check", sql`typeof(${table.sealedThrough}) = 'integer' AND ${table.sealedThrough} BETWEEN 0 AND ${table.reservedHigh}`),
  check("canonical_room_control_acked_through_check", sql`typeof(${table.ackedThrough}) = 'integer' AND ${table.ackedThrough} BETWEEN 0 AND ${table.sealedThrough}`),
  check("canonical_room_control_outstanding_window_check", sql`${table.reservedHigh} - ${table.ackedThrough} <= 32`),
  check("canonical_room_control_initialized_check", sql`${table.schedulerInitialized} = 1 OR ${table.reservedHigh} = 0`),
  check("canonical_room_control_bootstrap_check", sql`${table.lifecycle} <> 'bootstrap' OR (${table.schedulerInitialized} = 0 AND ${table.schedulingRevision} = 0 AND ${table.projectionRevision} = 0 AND ${table.reservedHigh} = 0)`),
]);

/** Immutable registered operation receipts; the FK intentionally has no cascade. */
export const canonicalWritePermit = sqliteTable("canonical_write_permit", {
  roomUuid: text("room_uuid").notNull().references(() => canonicalRoomControl.roomUuid),
  sequence: integer("sequence").notNull(),
  mutationId: text("mutation_id").notNull(),
  intentDigest: text("intent_digest").notNull(),
  operationKind: text("operation_kind").notNull(),
  state: text("state").notNull(),
  effectId: text("effect_id"),
  reason: text("reason"),
  committedS: integer("committed_s"),
  committedP: integer("committed_p"),
}, (table) => [
  primaryKey({ columns: [table.roomUuid, table.sequence] }),
  unique("canonical_write_permit_room_mutation_unique").on(table.roomUuid, table.mutationId),
  check("canonical_write_permit_sequence_check", sql`typeof(${table.sequence}) = 'integer' AND ${table.sequence} BETWEEN 1 AND 9007199254740991`),
  check("canonical_write_permit_mutation_id_check", sql`length(${table.mutationId}) BETWEEN 1 AND 128`),
  check("canonical_write_permit_intent_digest_check", sql`length(${table.intentDigest}) = 64 AND ${table.intentDigest} NOT GLOB '*[^0-9a-f]*'`),
  check("canonical_write_permit_operation_kind_check", sql`length(${table.operationKind}) BETWEEN 1 AND 96`),
  check("canonical_write_permit_state_check", sql`${table.state} IN ('registered', 'committed', 'no_effect', 'sealed_uncommitted')`),
  check("canonical_write_permit_effect_id_check", sql`${table.effectId} IS NULL OR length(${table.effectId}) BETWEEN 1 AND 128`),
  check("canonical_write_permit_reason_check", sql`${table.reason} IS NULL OR ${table.reason} IN ('identical', 'conflict', 'closed', 'stale', 'denied', 'cancelled')`),
  check("canonical_write_permit_committed_s_check", sql`${table.committedS} IS NULL OR (typeof(${table.committedS}) = 'integer' AND ${table.committedS} BETWEEN 0 AND 9007199254740991)`),
  check("canonical_write_permit_committed_p_check", sql`${table.committedP} IS NULL OR (typeof(${table.committedP}) = 'integer' AND ${table.committedP} BETWEEN 0 AND 9007199254740991)`),
  check("canonical_write_permit_terminal_fields_check", sql`(${table.state} IN ('registered', 'sealed_uncommitted') AND ${table.effectId} IS NULL AND ${table.reason} IS NULL AND ${table.committedS} IS NULL AND ${table.committedP} IS NULL) OR (${table.state} = 'committed' AND ${table.effectId} IS NOT NULL AND ${table.reason} IS NULL AND ${table.committedS} IS NOT NULL AND ${table.committedP} IS NOT NULL) OR (${table.state} = 'no_effect' AND ${table.effectId} IS NULL AND ${table.reason} IS NOT NULL AND ${table.committedS} IS NOT NULL AND ${table.committedP} IS NOT NULL)`),
]);

/** Transaction-local guard witness rows; no FK or public read path is exposed. */
export const canonicalTxStep = sqliteTable("canonical_tx_step", {
  roomUuid: text("room_uuid").notNull(),
  sequence: integer("sequence").notNull(),
  stepId: integer("step_id").notNull(),
  value: integer("value").notNull(),
  ok: integer("ok").notNull(),
}, (table) => [
  primaryKey({ columns: [table.roomUuid, table.sequence, table.stepId] }),
  uniqueIndex("canonical_one_scope").on(table.roomUuid).where(sql`${table.stepId} = 0`),
  check("canonical_tx_step_id_check", sql`typeof(${table.stepId}) = 'integer' AND ${table.stepId} >= 0`),
  check("canonical_tx_step_value_check", sql`typeof(${table.value}) = 'integer' AND ${table.value} >= 0`),
  check("canonical_tx_step_ok_check", sql`typeof(${table.ok}) = 'integer' AND ${table.ok} = 1`),
]);

/** Global per-hour admission limit for public Staging bot-seat creation. */
export const botDemoRateLimits = sqliteTable("bot_demo_rate_limits", {
  hourBucket: integer("hour_bucket").primaryKey(),
  botAddCount: integer("bot_add_count").notNull().default(0),
}, (table) => [check("bot_demo_rate_limits_add_count_check", sql`${table.botAddCount} BETWEEN 0 AND 12`)]);

// Private provisional choices; only a single selected contribution can commit.
export const sharedResponseWindowSubmissions = sqliteTable("shared_response_window_submissions", {
  roomId: text("room_id").notNull().references(() => rooms.id, { onDelete: "cascade" }),
  windowId: text("window_id").notNull(),
  playerId: text("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  submissionJson: text("submission_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.roomId, table.windowId, table.playerId] })]);
