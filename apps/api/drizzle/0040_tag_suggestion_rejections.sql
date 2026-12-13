CREATE TABLE `tag_suggestion_rejections` (
	`tag_id` text NOT NULL,
	`media_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`tag_id`, `media_id`),
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_tag_suggestion_rejections_tag` ON `tag_suggestion_rejections` (`tag_id`);