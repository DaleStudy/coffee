CREATE TABLE `group_members` (
	`round_id` text NOT NULL,
	`group_position` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`round_id`, `group_position`, `user_id`),
	FOREIGN KEY (`round_id`,`group_position`) REFERENCES `groups`(`round_id`,`position`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `groups` (
	`round_id` text NOT NULL,
	`position` integer NOT NULL,
	`thread_id` text,
	PRIMARY KEY(`round_id`, `position`),
	FOREIGN KEY (`round_id`) REFERENCES `rounds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `rounds` (
	`id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`matched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `rounds_role_matched_at_idx` ON `rounds` (`role`,`matched_at`);