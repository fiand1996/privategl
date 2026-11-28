import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, primaryKey, index } from "drizzle-orm/sqlite-core";
import { AlbumType, ALBUM_TYPES } from "@repo/contracts";
import { spaces } from "../../spaces/schema/space.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";

export { AlbumType, ALBUM_TYPES };

export const albums = sqliteTable(
  "albums",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    albumType: text("album_type", { enum: ALBUM_TYPES }).notNull(),
    directoryPath: text("directory_path"),
    libraryId: text("library_id").references(() => libraries.id, {
      onDelete: "cascade",
    }),
    coverMediaId: text("cover_media_id").references(() => mediaItems.id, {
      onDelete: "set null",
    }),
    smartQueryJson: text("smart_query_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_albums_space").on(table.spaceId),
    index("idx_albums_type").on(table.albumType),
    index("idx_albums_directory").on(table.directoryPath),
    index("idx_albums_space_type").on(table.spaceId, table.albumType),
    index("idx_albums_space_type_created").on(
      table.spaceId,
      table.albumType,
      table.createdAt,
      table.id
    ),
    index("idx_albums_space_type_name").on(
      table.spaceId,
      table.albumType,
      table.name,
      table.id
    ),
    index("idx_albums_space_type_dir").on(
      table.spaceId,
      table.albumType,
      table.libraryId,
      table.directoryPath
    ),
  ]
);

export const albumMedia = sqliteTable(
  "album_media",
  {
    albumId: text("album_id")
      .notNull()
      .references(() => albums.id, { onDelete: "cascade" }),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    position: integer("position").default(0),
    addedAt: integer("added_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.albumId, table.mediaId] }),
    index("idx_album_media_media").on(table.mediaId),
  ]
);

export type AlbumDbRecord = typeof albums.$inferSelect;
export type NewAlbumDbRecord = typeof albums.$inferInsert;
