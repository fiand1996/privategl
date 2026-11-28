ALTER TABLE `media_items` ADD `is_animated` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_media_space_hash` ON `media_items` (`space_id`,`hash`);