import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { MEDIA_TAG_SOURCES, MediaTagSource } from "@repo/contracts";
import { spaces } from "../../spaces/schema/space.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";

export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
    activeMediaCount: integer("active_media_count").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_tags_space").on(table.spaceId),
    uniqueIndex("uq_tags_space_name").on(table.spaceId, table.name),
    index("idx_tags_space_id_cover").on(
      table.spaceId,
      table.id,
      table.name,
      table.color,
      table.createdAt
    ),
    index("idx_tags_space_active_count").on(
      table.spaceId,
      table.activeMediaCount,
      table.name
    ),
  ]
);

export const mediaTags = sqliteTable(
  "media_tags",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    source: text("source", { enum: MEDIA_TAG_SOURCES })
      .notNull()
      .default(MediaTagSource.MANUAL),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.tagId] }),
    index("idx_media_tags_tag").on(table.tagId),
    index("idx_media_tags_tag_media").on(table.tagId, table.mediaId),
    index("idx_media_tags_media_source").on(table.mediaId, table.source),
  ]
);

export const tagSuggestionRejections = sqliteTable(
  "tag_suggestion_rejections",
  {
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.tagId, table.mediaId] }),
    index("idx_tag_suggestion_rejections_tag").on(table.tagId),
  ]
);

export type TagDbRecord = typeof tags.$inferSelect;
export type NewTagDbRecord = typeof tags.$inferInsert;
export type TagSuggestionRejectionDbRecord = typeof tagSuggestionRejections.$inferSelect;
