import { and, eq, isNull, sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  IMAGE_EDIT_PROVIDER_PRESETS,
  IMAGE_EDIT_PROVIDER_PROTOCOLS,
  MediaType,
  MEDIA_TYPES,
} from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";

export { MediaType, MEDIA_TYPES };

export const mediaItems = sqliteTable(
  "media_items",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    libraryId: text("library_id")
      .notNull()
      .references(() => libraries.id, { onDelete: "cascade" }),
    directoryPath: text("directory_path").notNull(),
    filename: text("filename").notNull(),
    relativePath: text("relative_path").notNull(),
    absolutePath: text("absolute_path").notNull(),
    mediaType: text("media_type", { enum: MEDIA_TYPES }).notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    aspectRatio: real("aspect_ratio"),
    durationSeconds: real("duration_seconds"),
    takenAt: integer("taken_at", { mode: "timestamp_ms" }),
    fileCreatedAt: integer("file_created_at", { mode: "timestamp_ms" }).notNull(),
    fileModifiedAt: integer("file_modified_at", { mode: "timestamp_ms" }).notNull(),
    hash: text("hash"),
    perceptualHash: text("perceptual_hash"),
    isFavorite: integer("is_favorite", { mode: "boolean" }).notNull().default(false),
    rating: integer("rating").notNull().default(0),
    title: text("title"),
    description: text("description"),
    latitude: real("latitude"),
    longitude: real("longitude"),
    locationCity: text("location_city"),
    locationState: text("location_state"),
    locationCountry: text("location_country"),
    locationCountryCode: text("location_country_code"),
    locationName: text("location_name"),
    cameraMake: text("camera_make"),
    cameraModel: text("camera_model"),
    lensModel: text("lens_model"),
    focalLength: real("focal_length"),
    aperture: real("aperture"),
    iso: integer("iso"),
    shutterSpeed: text("shutter_speed"),
    orientation: integer("orientation").default(1),
    hasThumbnail: integer("has_thumbnail", { mode: "boolean" }).notNull().default(false),
    isAnimated: integer("is_animated", { mode: "boolean" }).notNull().default(false),
    isSphere360: integer("is_sphere_360", { mode: "boolean" }).notNull().default(false),
    isArchived: integer("is_archived", { mode: "boolean" }).notNull().default(false),
    trashedAt: integer("trashed_at", { mode: "timestamp_ms" }),
    ocrText: text("ocr_text"),
    mlFacesScannedAt: integer("ml_faces_scanned_at", { mode: "timestamp_ms" }),
    mlOcrScannedAt: integer("ml_ocr_scanned_at", { mode: "timestamp_ms" }),
    mlIllustrationTaggedAt: integer("ml_illustration_tagged_at", { mode: "timestamp_ms" }),
    mlAutoTaggedAt: integer("ml_auto_tagged_at", { mode: "timestamp_ms" }),
    metadataJson: text("metadata_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex("uq_media_library_abs_path").on(table.libraryId, table.absolutePath),
    index("idx_media_space").on(table.spaceId),
    index("idx_media_space_hash").on(
      table.spaceId,
      table.trashedAt,
      table.hash,
      table.sizeBytes
    ),
    index("idx_media_space_phash").on(
      table.spaceId,
      table.mediaType,
      table.trashedAt,
      table.perceptualHash
    ),
    index("idx_media_space_geo").on(table.spaceId, table.latitude, table.longitude),
    index("idx_media_space_location").on(
      table.spaceId,
      table.locationCountry,
      table.locationState,
      table.locationCity
    ),
    index("idx_media_location_name").on(table.locationName),
    index("idx_media_space_active_taken").on(
      table.spaceId,
      table.isArchived,
      table.trashedAt,
      table.takenAt
    ),
    index("idx_media_space_dir_active").on(
      table.spaceId,
      table.isArchived,
      table.trashedAt,
      table.directoryPath
    ),
    index("idx_media_lib_dir_space_active").on(
      table.libraryId,
      table.directoryPath,
      table.spaceId,
      table.isArchived,
      table.trashedAt,
      table.id
    ),
    index("idx_media_id_space_active").on(
      table.id,
      table.spaceId,
      table.isArchived,
      table.trashedAt
    ),
    index("idx_media_space_lib_thumb").on(
      table.spaceId,
      table.libraryId,
      table.hasThumbnail,
      table.isArchived,
      table.trashedAt,
      table.id
    ),
    index("idx_media_space_trashed").on(table.spaceId, table.trashedAt),
    index("idx_media_space_fav_active").on(
      table.spaceId,
      table.isFavorite,
      table.isArchived,
      table.trashedAt
    ),
    index("idx_media_space_faces_scanned").on(
      table.spaceId,
      table.mediaType,
      table.mlFacesScannedAt
    ),
    index("idx_media_space_ocr_scanned").on(
      table.spaceId,
      table.mediaType,
      table.mlOcrScannedAt
    ),
    index("idx_media_space_illustration_tagged").on(
      table.spaceId,
      table.mediaType,
      table.mlIllustrationTaggedAt
    ),
    index("idx_media_library").on(table.libraryId),
    index("idx_media_library_dir").on(table.libraryId, table.directoryPath),
    index("idx_media_directory").on(table.directoryPath),
    index("idx_media_taken_at").on(table.takenAt),
    index("idx_media_favorite").on(table.isFavorite),
    index("idx_media_rating").on(table.rating),
    index("idx_media_type").on(table.mediaType),
    index("idx_media_aspect").on(table.aspectRatio),
    index("idx_media_camera_make").on(table.cameraMake),
    index("idx_media_camera").on(table.cameraModel),
    index("idx_media_lens").on(table.lensModel),
    index("idx_media_archived").on(table.isArchived),
    index("idx_media_trashed").on(table.trashedAt),
    index("idx_media_dir_active").on(table.directoryPath, table.isArchived, table.trashedAt),
    index("idx_media_active_taken").on(table.isArchived, table.trashedAt, table.takenAt),
  ]
);

export type MediaItemDbRecord = typeof mediaItems.$inferSelect;
export type NewMediaItemDbRecord = typeof mediaItems.$inferInsert;

export const imageEditProviders = sqliteTable("image_edit_providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  preset: text("preset", { enum: IMAGE_EDIT_PROVIDER_PRESETS }).notNull(),
  protocol: text("protocol", { enum: IMAGE_EDIT_PROVIDER_PROTOCOLS }).notNull(),
  baseUrl: text("base_url").notNull(),
  model: text("model").notNull(),
  apiKeyEncrypted: text("api_key_encrypted"),
  isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  createdBy: text("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export type ImageEditProviderDbRecord = typeof imageEditProviders.$inferSelect;
export type NewImageEditProviderDbRecord = typeof imageEditProviders.$inferInsert;

/**
 * Shared filter for visible active library media (Strict Hide):
 * Excludes both archived items and trashed items across Photos, Albums, Folders, Explore, People, and Tags.
 */
export function activeMediaCondition() {
  return and(eq(mediaItems.isArchived, false), isNull(mediaItems.trashedAt));
}
