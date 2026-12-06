CREATE TABLE `bot_demo_rate_limits` (
	`hour_bucket` integer PRIMARY KEY NOT NULL,
	`bot_add_count` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "bot_demo_rate_limits_add_count_check" CHECK("bot_demo_rate_limits"."bot_add_count" BETWEEN 0 AND 12)
);
--> statement-breakpoint
CREATE TABLE `bot_room_scheduler` (
	`room_id` text PRIMARY KEY NOT NULL,
	`lease_token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`actions_reserved` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bot_room_scheduler_budget_check_v2" CHECK("bot_room_scheduler"."actions_reserved" BETWEEN 0 AND 400)
);
--> statement-breakpoint
CREATE TABLE `bot_work` (
	`decision_id` text PRIMARY KEY NOT NULL,
	`room_id` text NOT NULL,
	`bot_id` text NOT NULL,
	`action_revision` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`available_at` integer NOT NULL,
	`lease_token` text,
	`lease_until` integer,
	`budget_reserved` integer DEFAULT false NOT NULL,
	`error_code` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "bot_work_status_check" CHECK("bot_work"."status" IN ('pending', 'claimed', 'consumed', 'waiting_for_human', 'unsupported', 'stale', 'failed')),
	CONSTRAINT "bot_work_attempts_check" CHECK("bot_work"."attempts" BETWEEN 0 AND 3)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bot_work_room_bot_revision_unique` ON `bot_work` (`room_id`,`bot_id`,`action_revision`);--> statement-breakpoint
CREATE INDEX `bot_work_status_available_idx` ON `bot_work` (`status`,`available_at`,`lease_until`);--> statement-breakpoint
ALTER TABLE `players` ADD `controller_type` text DEFAULT 'human' NOT NULL;--> statement-breakpoint
ALTER TABLE `players` ADD `controller_request_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `players_room_controller_request_unique` ON `players` (`room_id`,`controller_request_id`);