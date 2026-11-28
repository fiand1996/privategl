ALTER TABLE `media_items` ADD `ai_faces_scanned_at` integer;--> statement-breakpoint
CREATE INDEX `idx_media_space_faces_scanned` ON `media_items` (`space_id`,`media_type`,`ai_faces_scanned_at`);