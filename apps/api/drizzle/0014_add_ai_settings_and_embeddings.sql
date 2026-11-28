CREATE TABLE `media_embeddings` (
	`media_id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`model` text NOT NULL,
	`dimensions` integer NOT NULL,
	`vector_blob` blob NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_media_embeddings_space_model` ON `media_embeddings` (`space_id`,`model`);--> statement-breakpoint
ALTER TABLE `spaces` ADD `ai_preset` text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `ai_enable_semantic` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `ai_enable_ocr` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `ai_enable_faces` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `spaces` ADD `ai_enable_anime_tagger` integer DEFAULT false NOT NULL;