import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, uniqueIndex } from "drizzle-orm/sqlite-core";
import { spaces } from "../../spaces/schema/space.schema.js";
import { users } from "../../auth/schema/auth.schema.js";

export const momentDismissals = sqliteTable(
  "moment_dismissals",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    momentKey: text("moment_key").notNull(),
    dismissedAt: integer("dismissed_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex("uq_moment_dismissal_space_user_key").on(
      table.spaceId,
      table.userId,
      table.momentKey
    ),
  ]
);

export type MomentDismissalDbRecord = typeof momentDismissals.$inferSelect;
export type NewMomentDismissalDbRecord = typeof momentDismissals.$inferInsert;
