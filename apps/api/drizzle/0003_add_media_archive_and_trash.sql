ALTER TABLE `media_items` ADD `is_archived` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `trashed_at` integer;--> statement-breakpoint
CREATE INDEX `idx_media_type` ON `media_items` (`media_type`);--> statement-breakpoint
CREATE INDEX `idx_media_aspect` ON `media_items` (`aspect_ratio`);--> statement-breakpoint
CREATE INDEX `idx_media_archived` ON `media_items` (`is_archived`);--> statement-breakpoint
CREATE INDEX `idx_media_trashed` ON `media_items` (`trashed_at`);