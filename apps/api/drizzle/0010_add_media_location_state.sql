DROP INDEX `idx_media_space_location`;--> statement-breakpoint
ALTER TABLE `media_items` ADD `location_state` text;--> statement-breakpoint
CREATE INDEX `idx_media_space_location` ON `media_items` (`space_id`,`location_country`,`location_state`,`location_city`);