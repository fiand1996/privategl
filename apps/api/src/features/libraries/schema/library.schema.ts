import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import { ScanStatus, SCAN_STATUSES } from "@repo/contracts";
import { spaces } from "../../spaces/schema/space.schema.js";

export { ScanStatus, SCAN_STATUSES };

export const libraries = sqliteTable(
  "libraries",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    path: text("path").notNull(),
    isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
    autoScan: integer("auto_scan", { mode: "boolean" }).notNull().default(false),
    lastScannedAt: integer("last_scanned_at", { mode: "timestamp_ms" }),
    scanStatus: text("scan_status", { enum: SCAN_STATUSES })
      .notNull()
      .default(ScanStatus.IDLE),
    itemCount: integer("item_count").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_libraries_space").on(table.spaceId),
    uniqueIndex("uq_libraries_space_path").on(table.spaceId, table.path),
  ]
);

export type LibraryDbRecord = typeof libraries.$inferSelect;
export type NewLibraryDbRecord = typeof libraries.$inferInsert;
