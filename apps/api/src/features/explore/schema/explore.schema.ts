import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { spaces } from "../../spaces/schema/space.schema.js";

/**
 * Stores user-dismissed duplicate pairs (canonicalized with mediaIdA < mediaIdB)
 * so intentional variations (e.g. different facial expressions) stay hidden from
 * Pixel-Identical and Near-Duplicate / Burst groups.
 */
export const dismissedDuplicatePairs = sqliteTable(
  "dismissed_duplicate_pairs",
  {
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    mediaIdA: text("media_id_a")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    mediaIdB: text("media_id_b")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.mediaIdA, table.mediaIdB] }),
    index("idx_dismissed_dup_space").on(table.spaceId),
  ]
);

export type DismissedDuplicatePairRecord = typeof dismissedDuplicatePairs.$inferSelect;
