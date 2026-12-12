CREATE TABLE `space_explore_snapshots` (
	`space_id` text PRIMARY KEY NOT NULL,
	`highlights_json` text,
	`duplicates_json` text,
	`gear_json` text,
	`unassigned_faces_count` integer DEFAULT 0 NOT NULL,
	`tags_counts_synced_at` integer,
	`people_counts_synced_at` integer,
	`dirty_domains` text DEFAULT '' NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `tags` ADD `active_media_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_tags_space_active_count` ON `tags` (`space_id`,`active_media_count`,`name`);--> statement-breakpoint
ALTER TABLE `people` ADD `active_media_count` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_people_space_active_count` ON `people` (`space_id`,`is_hidden`,`active_media_count`,`name`);