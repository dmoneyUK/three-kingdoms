CREATE TABLE `canonical_room_control` (
	`room_uuid` text PRIMARY KEY NOT NULL,
	`protocol` integer NOT NULL,
	`lifecycle` text NOT NULL,
	`scheduler_initialized` integer DEFAULT 0 NOT NULL,
	`scheduling_revision` integer DEFAULT 0 NOT NULL,
	`projection_revision` integer DEFAULT 0 NOT NULL,
	`reserved_high` integer DEFAULT 0 NOT NULL,
	`sealed_through` integer DEFAULT 0 NOT NULL,
	`acked_through` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "canonical_room_control_protocol_check" CHECK(typeof("canonical_room_control"."protocol") = 'integer' AND "canonical_room_control"."protocol" = 1),
	CONSTRAINT "canonical_room_control_lifecycle_check" CHECK("canonical_room_control"."lifecycle" IN ('bootstrap', 'active', 'retired')),
	CONSTRAINT "canonical_room_control_scheduler_initialized_check" CHECK(typeof("canonical_room_control"."scheduler_initialized") = 'integer' AND "canonical_room_control"."scheduler_initialized" IN (0, 1)),
	CONSTRAINT "canonical_room_control_scheduling_revision_check" CHECK(typeof("canonical_room_control"."scheduling_revision") = 'integer' AND "canonical_room_control"."scheduling_revision" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "canonical_room_control_projection_revision_check" CHECK(typeof("canonical_room_control"."projection_revision") = 'integer' AND "canonical_room_control"."projection_revision" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "canonical_room_control_reserved_high_check" CHECK(typeof("canonical_room_control"."reserved_high") = 'integer' AND "canonical_room_control"."reserved_high" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "canonical_room_control_sealed_through_check" CHECK(typeof("canonical_room_control"."sealed_through") = 'integer' AND "canonical_room_control"."sealed_through" BETWEEN 0 AND "canonical_room_control"."reserved_high"),
	CONSTRAINT "canonical_room_control_acked_through_check" CHECK(typeof("canonical_room_control"."acked_through") = 'integer' AND "canonical_room_control"."acked_through" BETWEEN 0 AND "canonical_room_control"."sealed_through"),
	CONSTRAINT "canonical_room_control_outstanding_window_check" CHECK("canonical_room_control"."reserved_high" - "canonical_room_control"."acked_through" <= 32),
	CONSTRAINT "canonical_room_control_initialized_check" CHECK("canonical_room_control"."scheduler_initialized" = 1 OR "canonical_room_control"."reserved_high" = 0),
	CONSTRAINT "canonical_room_control_bootstrap_check" CHECK("canonical_room_control"."lifecycle" <> 'bootstrap' OR ("canonical_room_control"."scheduler_initialized" = 0 AND "canonical_room_control"."scheduling_revision" = 0 AND "canonical_room_control"."projection_revision" = 0 AND "canonical_room_control"."reserved_high" = 0))
);
--> statement-breakpoint
CREATE TABLE `canonical_tx_step` (
	`room_uuid` text NOT NULL,
	`sequence` integer NOT NULL,
	`step_id` integer NOT NULL,
	`value` integer NOT NULL,
	`ok` integer NOT NULL,
	PRIMARY KEY(`room_uuid`, `sequence`, `step_id`),
	CONSTRAINT "canonical_tx_step_id_check" CHECK(typeof("canonical_tx_step"."step_id") = 'integer' AND "canonical_tx_step"."step_id" >= 0),
	CONSTRAINT "canonical_tx_step_value_check" CHECK(typeof("canonical_tx_step"."value") = 'integer' AND "canonical_tx_step"."value" >= 0),
	CONSTRAINT "canonical_tx_step_ok_check" CHECK(typeof("canonical_tx_step"."ok") = 'integer' AND "canonical_tx_step"."ok" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `canonical_one_scope` ON `canonical_tx_step` (`room_uuid`) WHERE "canonical_tx_step"."step_id" = 0;--> statement-breakpoint
CREATE TABLE `canonical_write_permit` (
	`room_uuid` text NOT NULL,
	`sequence` integer NOT NULL,
	`mutation_id` text NOT NULL,
	`intent_digest` text NOT NULL,
	`operation_kind` text NOT NULL,
	`state` text NOT NULL,
	`effect_id` text,
	`reason` text,
	`committed_s` integer,
	`committed_p` integer,
	PRIMARY KEY(`room_uuid`, `sequence`),
	FOREIGN KEY (`room_uuid`) REFERENCES `canonical_room_control`(`room_uuid`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "canonical_write_permit_sequence_check" CHECK(typeof("canonical_write_permit"."sequence") = 'integer' AND "canonical_write_permit"."sequence" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "canonical_write_permit_mutation_id_check" CHECK(length("canonical_write_permit"."mutation_id") BETWEEN 1 AND 128),
	CONSTRAINT "canonical_write_permit_intent_digest_check" CHECK(length("canonical_write_permit"."intent_digest") = 64 AND "canonical_write_permit"."intent_digest" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "canonical_write_permit_operation_kind_check" CHECK(length("canonical_write_permit"."operation_kind") BETWEEN 1 AND 96),
	CONSTRAINT "canonical_write_permit_state_check" CHECK("canonical_write_permit"."state" IN ('registered', 'committed', 'no_effect', 'sealed_uncommitted')),
	CONSTRAINT "canonical_write_permit_effect_id_check" CHECK("canonical_write_permit"."effect_id" IS NULL OR length("canonical_write_permit"."effect_id") BETWEEN 1 AND 128),
	CONSTRAINT "canonical_write_permit_reason_check" CHECK("canonical_write_permit"."reason" IS NULL OR "canonical_write_permit"."reason" IN ('identical', 'conflict', 'closed', 'stale', 'denied', 'cancelled')),
	CONSTRAINT "canonical_write_permit_committed_s_check" CHECK("canonical_write_permit"."committed_s" IS NULL OR (typeof("canonical_write_permit"."committed_s") = 'integer' AND "canonical_write_permit"."committed_s" BETWEEN 0 AND 9007199254740991)),
	CONSTRAINT "canonical_write_permit_committed_p_check" CHECK("canonical_write_permit"."committed_p" IS NULL OR (typeof("canonical_write_permit"."committed_p") = 'integer' AND "canonical_write_permit"."committed_p" BETWEEN 0 AND 9007199254740991)),
	CONSTRAINT "canonical_write_permit_terminal_fields_check" CHECK(("canonical_write_permit"."state" IN ('registered', 'sealed_uncommitted') AND "canonical_write_permit"."effect_id" IS NULL AND "canonical_write_permit"."reason" IS NULL AND "canonical_write_permit"."committed_s" IS NULL AND "canonical_write_permit"."committed_p" IS NULL) OR ("canonical_write_permit"."state" = 'committed' AND "canonical_write_permit"."effect_id" IS NOT NULL AND "canonical_write_permit"."reason" IS NULL AND "canonical_write_permit"."committed_s" IS NOT NULL AND "canonical_write_permit"."committed_p" IS NOT NULL) OR ("canonical_write_permit"."state" = 'no_effect' AND "canonical_write_permit"."effect_id" IS NULL AND "canonical_write_permit"."reason" IS NOT NULL AND "canonical_write_permit"."committed_s" IS NOT NULL AND "canonical_write_permit"."committed_p" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `canonical_write_permit_room_mutation_unique` ON `canonical_write_permit` (`room_uuid`,`mutation_id`);--> statement-breakpoint
ALTER TABLE rooms ADD COLUMN write_protocol INTEGER NOT NULL DEFAULT 0 CHECK(typeof(write_protocol)='integer' AND write_protocol IN(0,1));
--> statement-breakpoint
CREATE VIEW canonical_protected_uuid AS SELECT id AS room_uuid FROM rooms WHERE write_protocol=1 UNION SELECT room_uuid FROM canonical_room_control;
--> statement-breakpoint
CREATE VIEW canonical_game_scope AS SELECT x.room_uuid,x.sequence FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid JOIN canonical_write_permit p ON p.room_uuid=x.room_uuid AND p.sequence=x.sequence JOIN rooms r ON r.id=x.room_uuid WHERE x.step_id=0 AND x.value=1 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active' AND c.scheduler_initialized=1 AND r.write_protocol=1 AND p.state='registered' AND x.sequence>c.sealed_through AND x.sequence<=c.reserved_high;
--> statement-breakpoint
CREATE VIEW canonical_bootstrap_scope AS SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid WHERE x.step_id=0 AND x.sequence=0 AND x.value=2 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='bootstrap' AND c.reserved_high=0 AND c.sealed_through=0 AND c.acked_through=0 AND c.scheduler_initialized=0;
--> statement-breakpoint
CREATE VIEW canonical_heartbeat_scope AS SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid JOIN rooms r ON r.id=x.room_uuid WHERE x.step_id=0 AND x.sequence=0 AND x.value=3 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active' AND r.write_protocol=1;
--> statement-breakpoint
CREATE TRIGGER canonical_rooms_insert_guard BEFORE INSERT ON rooms
WHEN (NEW.write_protocol=1 OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id) OR EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code) AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=r.id))) AND NOT (NEW.write_protocol=1 AND EXISTS(SELECT 1 FROM canonical_bootstrap_scope WHERE room_uuid=NEW.id) AND NOT EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code)))
BEGIN SELECT RAISE(ABORT,'canonical_rooms_insert_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_rooms_update_guard BEFORE UPDATE ON rooms
WHEN EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code) AND r.id<>OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=r.id)) OR ((OLD.write_protocol=1 OR NEW.write_protocol=1 OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.id) OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id)) AND (OLD.id IS NOT NEW.id OR OLD.code IS NOT NEW.code OR OLD.write_protocol IS NOT NEW.write_protocol OR NOT EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.id)))
BEGIN SELECT RAISE(ABORT,'canonical_rooms_update_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_rooms_delete_guard BEFORE DELETE ON rooms
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.id)
BEGIN SELECT RAISE(ABORT,'canonical_rooms_delete_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_players_insert_guard BEFORE INSERT ON players
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id)) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND NOT (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) AND (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) OR (EXISTS(SELECT 1 FROM canonical_bootstrap_scope WHERE room_uuid=NEW.room_id) AND NEW.seat=0 AND EXISTS(SELECT 1 FROM rooms r WHERE r.id=NEW.room_id AND r.write_protocol=1 AND r.status='lobby' AND r.host_player_id=NEW.id))) AND NOT EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id))))) AND NOT (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id)))
BEGIN SELECT RAISE(ABORT,'canonical_players_insert_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_players_update_guard BEFORE UPDATE ON players
WHEN EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND p.id<>OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id)) OR ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id))) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND (OLD.id IS NOT NEW.id OR OLD.room_id IS NOT NEW.room_id OR NOT EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND p.id<>OLD.id) OR NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM canonical_heartbeat_scope WHERE room_uuid=OLD.room_id) AND NEW.connected_at>=OLD.connected_at AND OLD.id IS NEW.id AND OLD.room_id IS NEW.room_id AND OLD.name IS NEW.name AND OLD.token_hash IS NEW.token_hash AND OLD.seat IS NEW.seat AND OLD.role IS NEW.role AND OLD.ready IS NEW.ready AND OLD.hero IS NEW.hero AND OLD.hp IS NEW.hp AND OLD.max_hp IS NEW.max_hp AND OLD.hero_options_json IS NEW.hero_options_json AND OLD.hand_json IS NEW.hand_json AND OLD.judgement_json IS NEW.judgement_json AND OLD.equipment_json IS NEW.equipment_json AND OLD.alive IS NEW.alive AND OLD.is_test_player IS NEW.is_test_player AND OLD.controller_type IS NEW.controller_type AND OLD.controller_request_id IS NEW.controller_request_id))))
BEGIN SELECT RAISE(ABORT,'canonical_players_update_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_players_delete_guard BEFORE DELETE ON players
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND (NOT EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id)))
BEGIN SELECT RAISE(ABORT,'canonical_players_delete_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_negation_window_submissions_insert_guard BEFORE INSERT ON negation_window_submissions
WHEN ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND p.room_id=NEW.room_id) AND NOT EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_insert_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_negation_window_submissions_update_guard BEFORE UPDATE ON negation_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND NOT (s.window_id=OLD.window_id AND s.player_id=OLD.player_id) AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_update_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_negation_window_submissions_delete_guard BEFORE DELETE ON negation_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND p.room_id=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_delete_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_shared_response_window_submissions_insert_guard BEFORE INSERT ON shared_response_window_submissions
WHEN ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND p.room_id=NEW.room_id) AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_insert_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_shared_response_window_submissions_update_guard BEFORE UPDATE ON shared_response_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND NOT (s.room_id=OLD.room_id AND s.window_id=OLD.window_id AND s.player_id=OLD.player_id) AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_update_blocked'); END;
--> statement-breakpoint
CREATE TRIGGER canonical_shared_response_window_submissions_delete_guard BEFORE DELETE ON shared_response_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND p.room_id=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_delete_blocked'); END;
