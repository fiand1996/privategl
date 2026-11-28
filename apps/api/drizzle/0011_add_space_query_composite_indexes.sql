CREATE INDEX `idx_media_space_dir_active` ON `media_items` (`space_id`,`is_archived`,`trashed_at`,`directory_path`);--> statement-breakpoint
CREATE INDEX `idx_media_space_trashed` ON `media_items` (`space_id`,`trashed_at`);--> statement-breakpoint
CREATE INDEX `idx_media_space_fav_active` ON `media_items` (`space_id`,`is_favorite`,`is_archived`,`trashed_at`);