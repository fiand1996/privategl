ALTER TABLE `spaces` RENAME COLUMN "ai_preset" TO "ml_preset";--> statement-breakpoint
ALTER TABLE `spaces` RENAME COLUMN "ai_enable_semantic" TO "ml_enable_semantic";--> statement-breakpoint
ALTER TABLE `spaces` RENAME COLUMN "ai_enable_ocr" TO "ml_enable_ocr";--> statement-breakpoint
ALTER TABLE `spaces` RENAME COLUMN "ai_enable_faces" TO "ml_enable_faces";--> statement-breakpoint
ALTER TABLE `spaces` RENAME COLUMN "ai_enable_illustration_tagger" TO "ml_enable_illustration_tagger";--> statement-breakpoint
ALTER TABLE `spaces` RENAME COLUMN "ai_enable_auto_tags" TO "ml_enable_auto_tags";--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN "ai_faces_scanned_at" TO "ml_faces_scanned_at";--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN "ai_ocr_scanned_at" TO "ml_ocr_scanned_at";--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN "ai_illustration_tagged_at" TO "ml_illustration_tagged_at";--> statement-breakpoint
ALTER TABLE `media_items` RENAME COLUMN "ai_auto_tagged_at" TO "ml_auto_tagged_at";--> statement-breakpoint
DROP INDEX `idx_media_space_faces_scanned`;--> statement-breakpoint
DROP INDEX `idx_media_space_ocr_scanned`;--> statement-breakpoint
DROP INDEX `idx_media_space_illustration_tagged`;--> statement-breakpoint
CREATE INDEX `idx_media_space_faces_scanned` ON `media_items` (`space_id`,`media_type`,`ml_faces_scanned_at`);--> statement-breakpoint
CREATE INDEX `idx_media_space_ocr_scanned` ON `media_items` (`space_id`,`media_type`,`ml_ocr_scanned_at`);--> statement-breakpoint
CREATE INDEX `idx_media_space_illustration_tagged` ON `media_items` (`space_id`,`media_type`,`ml_illustration_tagged_at`);--> statement-breakpoint
UPDATE `system_settings` SET `key` = 'mlEnabled' WHERE `key` = 'aiEnabled';--> statement-breakpoint
UPDATE `system_settings` SET `key` = 'mlAutoProcess' WHERE `key` = 'aiAutoProcess';--> statement-breakpoint
UPDATE `media_faces` SET `detection_source` = 'ml' WHERE `detection_source` = 'ai';
