ALTER TABLE `media_items` ADD `location_city` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `location_country` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `location_country_code` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `location_name` text;--> statement-breakpoint
CREATE INDEX `idx_media_space_location` ON `media_items` (`space_id`,`location_country`,`location_city`);--> statement-breakpoint
CREATE INDEX `idx_media_location_name` ON `media_items` (`location_name`);