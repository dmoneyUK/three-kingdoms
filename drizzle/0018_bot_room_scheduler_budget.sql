PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE `bot_room_scheduler_budget_v2` (
  `room_id` text PRIMARY KEY NOT NULL,
  `lease_token` text,
  `lease_until` integer DEFAULT 0 NOT NULL,
  `actions_reserved` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  CONSTRAINT `bot_room_scheduler_budget_check_v2` CHECK (`actions_reserved` BETWEEN 0 AND 400)
);
--> statement-breakpoint
INSERT INTO `bot_room_scheduler_budget_v2` (`room_id`, `lease_token`, `lease_until`, `actions_reserved`, `created_at`, `updated_at`)
  SELECT `room_id`, `lease_token`, `lease_until`, `actions_reserved`, `created_at`, `updated_at`
  FROM `bot_room_scheduler`;
--> statement-breakpoint
DROP TABLE `bot_room_scheduler`;
--> statement-breakpoint
ALTER TABLE `bot_room_scheduler_budget_v2` RENAME TO `bot_room_scheduler`;
--> statement-breakpoint
PRAGMA foreign_keys=ON;
