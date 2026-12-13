import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, blob, index } from "drizzle-orm/sqlite-core";
import { DetectionSource, DETECTION_SOURCES } from "@repo/contracts";
import { spaces } from "../../spaces/schema/space.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";

export { DetectionSource, DETECTION_SOURCES };

export const people = sqliteTable(
  "people",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    name: text("name"),
    thumbnailMediaId: text("thumbnail_media_id").references(() => mediaItems.id, {
      onDelete: "set null",
    }),
    representativeFaceId: text("representative_face_id"),
    representativeEmbedding: blob("representative_embedding"),
    prototypeEmbeddings: blob("prototype_embeddings"),
    isHidden: integer("is_hidden", { mode: "boolean" }).notNull().default(false),
    activeMediaCount: integer("active_media_count").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_people_space").on(table.spaceId),
    index("idx_people_space_hidden").on(table.spaceId, table.isHidden, table.id, table.name),
    index("idx_people_space_active_count").on(
      table.spaceId,
      table.isHidden,
      table.activeMediaCount,
      table.name
    ),
  ]
);

export const mediaFaces = sqliteTable(
  "media_faces",
  {
    id: text("id").primaryKey(),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    personId: text("person_id").references(() => people.id, {
      onDelete: "set null",
    }),
    boundingBox: text("bounding_box"),
    embedding: blob("embedding"),
    confidence: real("confidence"),
    detectionSource: text("detection_source", { enum: DETECTION_SOURCES })
      .notNull()
      .default(DetectionSource.MANUAL),
    modelName: text("model_name"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_media_faces_media").on(table.mediaId),
    index("idx_media_faces_person").on(table.personId),
    index("idx_media_faces_person_media").on(table.personId, table.mediaId),
  ]
);

export const personFaceRejections = sqliteTable(
  "person_face_rejections",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    faceId: text("face_id").references(() => mediaFaces.id, {
      onDelete: "set null",
    }),
    embedding: blob("embedding"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_pfr_space_person").on(table.spaceId, table.personId),
    index("idx_pfr_face").on(table.faceId),
  ]
);

export type PersonDbRecord = typeof people.$inferSelect;
export type NewPersonDbRecord = typeof people.$inferInsert;
export type MediaFaceDbRecord = typeof mediaFaces.$inferSelect;
export type NewMediaFaceDbRecord = typeof mediaFaces.$inferInsert;
export type PersonFaceRejectionDbRecord = typeof personFaceRejections.$inferSelect;
export type NewPersonFaceRejectionDbRecord = typeof personFaceRejections.$inferInsert;
