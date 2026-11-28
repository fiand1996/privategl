ALTER TABLE `media_items` ADD `ocr_text` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `ai_ocr_scanned_at` integer;--> statement-breakpoint
CREATE INDEX `idx_media_space_ocr_scanned` ON `media_items` (`space_id`,`media_type`,`ai_ocr_scanned_at`);