CREATE INDEX `idx_media_lib_dir_space_active` ON `media_items` (`library_id`,`directory_path`,`space_id`,`is_archived`,`trashed_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_albums_space_type_created` ON `albums` (`space_id`,`album_type`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_albums_space_type_name` ON `albums` (`space_id`,`album_type`,`name`,`id`);