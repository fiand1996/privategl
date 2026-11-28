CREATE INDEX `idx_media_id_space_active` ON `media_items` (`id`,`space_id`,`is_archived`,`trashed_at`);--> statement-breakpoint
CREATE INDEX `idx_media_tags_tag_media` ON `media_tags` (`tag_id`,`media_id`);--> statement-breakpoint
CREATE INDEX `idx_media_faces_person_media` ON `media_faces` (`person_id`,`media_id`);