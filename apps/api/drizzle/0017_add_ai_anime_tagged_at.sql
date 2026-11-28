ALTER TABLE `media_items` ADD `ai_anime_tagged_at` integer;--> statement-breakpoint
CREATE INDEX `idx_media_space_anime_tagged` ON `media_items` (`space_id`,`media_type`,`ai_anime_tagged_at`);