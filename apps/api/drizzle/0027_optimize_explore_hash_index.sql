DROP INDEX `idx_media_space_hash`;--> statement-breakpoint
CREATE INDEX `idx_media_space_hash` ON `media_items` (`space_id`,`trashed_at`,`hash`,`size_bytes`);