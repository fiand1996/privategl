CREATE TABLE `album_media` (
	`album_id` text NOT NULL,
	`media_id` text NOT NULL,
	`position` integer DEFAULT 0,
	`added_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	PRIMARY KEY(`album_id`, `media_id`),
	FOREIGN KEY (`album_id`) REFERENCES `albums`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_album_media_media` ON `album_media` (`media_id`);--> statement-breakpoint
CREATE TABLE `albums` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`album_type` text NOT NULL,
	`directory_path` text,
	`library_id` text,
	`cover_media_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `libraries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`cover_media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_albums_type` ON `albums` (`album_type`);--> statement-breakpoint
CREATE INDEX `idx_albums_directory` ON `albums` (`directory_path`);--> statement-breakpoint
CREATE TABLE `libraries` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`path` text NOT NULL,
	`is_enabled` integer DEFAULT true NOT NULL,
	`auto_scan` integer DEFAULT false NOT NULL,
	`last_scanned_at` integer,
	`scan_status` text DEFAULT 'idle' NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `libraries_path_unique` ON `libraries` (`path`);--> statement-breakpoint
CREATE TABLE `media_faces` (
	`id` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`person_id` text,
	`bounding_box` text,
	`embedding` blob,
	`confidence` real,
	`detection_source` text DEFAULT 'manual' NOT NULL,
	`model_name` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_media_faces_media` ON `media_faces` (`media_id`);--> statement-breakpoint
CREATE INDEX `idx_media_faces_person` ON `media_faces` (`person_id`);--> statement-breakpoint
CREATE TABLE `media_items` (
	`id` text PRIMARY KEY NOT NULL,
	`library_id` text NOT NULL,
	`directory_path` text NOT NULL,
	`filename` text NOT NULL,
	`relative_path` text NOT NULL,
	`absolute_path` text NOT NULL,
	`media_type` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`width` integer,
	`height` integer,
	`aspect_ratio` real,
	`duration_seconds` real,
	`taken_at` integer,
	`file_created_at` integer NOT NULL,
	`file_modified_at` integer NOT NULL,
	`hash` text,
	`is_favorite` integer DEFAULT false NOT NULL,
	`rating` integer DEFAULT 0 NOT NULL,
	`title` text,
	`description` text,
	`latitude` real,
	`longitude` real,
	`camera_make` text,
	`camera_model` text,
	`lens_model` text,
	`focal_length` real,
	`aperture` real,
	`iso` integer,
	`shutter_speed` text,
	`orientation` integer DEFAULT 1,
	`has_thumbnail` integer DEFAULT false NOT NULL,
	`metadata_json` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`library_id`) REFERENCES `libraries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_items_absolute_path_unique` ON `media_items` (`absolute_path`);--> statement-breakpoint
CREATE INDEX `idx_media_library` ON `media_items` (`library_id`);--> statement-breakpoint
CREATE INDEX `idx_media_directory` ON `media_items` (`directory_path`);--> statement-breakpoint
CREATE INDEX `idx_media_taken_at` ON `media_items` (`taken_at`);--> statement-breakpoint
CREATE INDEX `idx_media_favorite` ON `media_items` (`is_favorite`);--> statement-breakpoint
CREATE INDEX `idx_media_rating` ON `media_items` (`rating`);--> statement-breakpoint
CREATE INDEX `idx_media_camera` ON `media_items` (`camera_model`);--> statement-breakpoint
CREATE INDEX `idx_media_lens` ON `media_items` (`lens_model`);--> statement-breakpoint
CREATE TABLE `media_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `media_tags` (
	`media_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`media_id`, `tag_id`),
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_media_tags_tag` ON `media_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`thumbnail_media_id` text,
	`representative_face_id` text,
	`representative_embedding` blob,
	`is_hidden` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`thumbnail_media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);