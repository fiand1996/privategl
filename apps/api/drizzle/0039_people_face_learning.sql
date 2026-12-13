CREATE TABLE `person_face_rejections` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`person_id` text NOT NULL,
	`face_id` text,
	`embedding` blob,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`face_id`) REFERENCES `media_faces`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_pfr_space_person` ON `person_face_rejections` (`space_id`,`person_id`);--> statement-breakpoint
CREATE INDEX `idx_pfr_face` ON `person_face_rejections` (`face_id`);--> statement-breakpoint
ALTER TABLE `people` ADD `prototype_embeddings` blob;