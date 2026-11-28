CREATE TABLE `space_members` (
	`space_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text DEFAULT 'owner' NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`space_id`, `user_id`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_space_members_user` ON `space_members` (`user_id`);--> statement-breakpoint
CREATE TABLE `spaces` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`is_default` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_spaces_created_by` ON `spaces` (`created_by`);--> statement-breakpoint
DROP INDEX `libraries_path_unique`;--> statement-breakpoint
ALTER TABLE `libraries` ADD `space_id` text NOT NULL REFERENCES spaces(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `idx_libraries_space` ON `libraries` (`space_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_libraries_space_path` ON `libraries` (`space_id`,`path`);--> statement-breakpoint
DROP INDEX `media_items_absolute_path_unique`;--> statement-breakpoint
ALTER TABLE `media_items` ADD `space_id` text NOT NULL REFERENCES spaces(id) ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_media_library_abs_path` ON `media_items` (`library_id`,`absolute_path`);--> statement-breakpoint
CREATE INDEX `idx_media_space` ON `media_items` (`space_id`);--> statement-breakpoint
CREATE INDEX `idx_media_space_active_taken` ON `media_items` (`space_id`,`is_archived`,`trashed_at`,`taken_at`);--> statement-breakpoint
DROP INDEX `tags_name_unique`;--> statement-breakpoint
ALTER TABLE `tags` ADD `space_id` text NOT NULL REFERENCES spaces(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `idx_tags_space` ON `tags` (`space_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tags_space_name` ON `tags` (`space_id`,`name`);--> statement-breakpoint
ALTER TABLE `albums` ADD `space_id` text NOT NULL REFERENCES spaces(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `idx_albums_space` ON `albums` (`space_id`);--> statement-breakpoint
ALTER TABLE `people` ADD `space_id` text NOT NULL REFERENCES spaces(id) ON DELETE cascade;--> statement-breakpoint
CREATE INDEX `idx_people_space` ON `people` (`space_id`);