ALTER TABLE `spaces` ADD `ai_enable_auto_tags` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `ai_auto_tagged_at` integer;