import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  primaryKey,
  index,
} from "drizzle-orm/sqlite-core";
import { SpaceMlPreset, SPACE_ML_PRESETS, SpaceRole, SPACE_ROLES } from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";

export { SpaceMlPreset, SPACE_ML_PRESETS, SpaceRole, SPACE_ROLES };

export const spaces = sqliteTable(
  "spaces",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    mlPreset: text("ml_preset", { enum: SPACE_ML_PRESETS })
      .notNull()
      .default(SpaceMlPreset.OFF),
    mlEnableSemantic: integer("ml_enable_semantic", { mode: "boolean" })
      .notNull()
      .default(false),
    mlEnableOcr: integer("ml_enable_ocr", { mode: "boolean" })
      .notNull()
      .default(false),
    mlEnableFaces: integer("ml_enable_faces", { mode: "boolean" })
      .notNull()
      .default(false),
    mlEnableIllustrationTagger: integer("ml_enable_illustration_tagger", { mode: "boolean" })
      .notNull()
      .default(false),
    mlEnableAutoTags: integer("ml_enable_auto_tags", { mode: "boolean" })
      .notNull()
      .default(false),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [index("idx_spaces_created_by").on(table.createdBy)]
);

export const spaceMembers = sqliteTable(
  "space_members",
  {
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: SPACE_ROLES })
      .notNull()
      .default(SpaceRole.OWNER),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    primaryKey({ columns: [table.spaceId, table.userId] }),
    index("idx_space_members_user").on(table.userId),
  ]
);

export type SpaceDbRecord = typeof spaces.$inferSelect;
export type NewSpaceDbRecord = typeof spaces.$inferInsert;
export type SpaceMemberDbRecord = typeof spaceMembers.$inferSelect;
