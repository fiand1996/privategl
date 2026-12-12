ALTER TABLE `media_tags` ADD `source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_media_tags_media_source` ON `media_tags` (`media_id`,`source`);