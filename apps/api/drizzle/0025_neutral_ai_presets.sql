ALTER TABLE `spaces` RENAME COLUMN "ai_enable_anime_tagger" TO "ai_enable_illustration_tagger";--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN "ai_anime_tagged_at" TO "ai_illustration_tagged_at";--> statement-breakpoint
DROP INDEX `idx_media_space_anime_tagged`;--> statement-breakpoint
CREATE INDEX `idx_media_space_illustration_tagged` ON `media_items` (`space_id`,`media_type`,`ai_illustration_tagged_at`);--> statement-breakpoint
UPDATE `spaces` SET `ai_preset` = 'photography' WHERE `ai_preset` = 'personal';--> statement-breakpoint
UPDATE `spaces` SET `ai_preset` = 'documents' WHERE `ai_preset` = 'memes';--> statement-breakpoint
UPDATE `spaces` SET `ai_preset` = 'illustration' WHERE `ai_preset` = 'anime';