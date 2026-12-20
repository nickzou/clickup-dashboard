CREATE TABLE `polar_activity` (
	`date` text PRIMARY KEY NOT NULL,
	`calories` integer,
	`active_calories` integer,
	`steps` integer,
	`active_seconds` integer,
	`distance` real,
	`raw` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `polar_recharge` (
	`date` text PRIMARY KEY NOT NULL,
	`status` integer,
	`ans_charge` real,
	`heart_rate_avg` integer,
	`hrv_avg` integer,
	`breathing_rate_avg` real,
	`raw` text NOT NULL,
	`synced_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `polar_sleep` (
	`date` text PRIMARY KEY NOT NULL,
	`sleep_start` text,
	`sleep_end` text,
	`light_seconds` integer,
	`deep_seconds` integer,
	`rem_seconds` integer,
	`interruption_seconds` integer,
	`score` integer,
	`goal_seconds` integer,
	`cycles` integer,
	`raw` text NOT NULL,
	`synced_at` integer NOT NULL
);
