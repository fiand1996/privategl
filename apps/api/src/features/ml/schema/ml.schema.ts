import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, blob, index } from "drizzle-orm/sqlite-core";
import { spaces } from "../../spaces/schema/space.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";

export const mediaEmbeddings = sqliteTable(
  "media_embeddings",
  {
    mediaId: text("media_id")
      .primaryKey()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    dimensions: integer("dimensions").notNull(),
    vectorBlob: blob("vector_blob", { mode: "buffer" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_media_embeddings_space_model").on(table.spaceId, table.model),
  ]
);

export type MediaEmbeddingDbRecord = typeof mediaEmbeddings.$inferSelect;
export type NewMediaEmbeddingDbRecord = typeof mediaEmbeddings.$inferInsert;
