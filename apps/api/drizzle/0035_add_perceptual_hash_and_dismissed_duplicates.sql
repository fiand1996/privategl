CREATE TABLE `dismissed_duplicate_pairs` (
	`space_id` text NOT NULL,
	`media_id_a` text NOT NULL,
	`media_id_b` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`space_id`, `media_id_a`, `media_id_b`),
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id_a`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id_b`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_dismissed_dup_space` ON `dismissed_duplicate_pairs` (`space_id`);--> statement-breakpoint
ALTER TABLE `media_items` ADD `perceptual_hash` text;--> statement-breakpoint
CREATE INDEX `idx_media_space_phash` ON `media_items` (`space_id`,`media_type`,`trashed_at`,`perceptual_hash`);