import { z } from "zod";
import {
  ImageEditProviderPreset,
  ImageEditProviderProtocol,
  MEDIA_TYPES,
  MediaTimelineView,
  PhotoAiEditAction,
  PhotoEditSaveMode,
} from "@repo/contracts";

export const QueryPhotosSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  dateGrouping: z.enum(["day", "month", "year"]).default("day"),
  view: z.nativeEnum(MediaTimelineView).default(MediaTimelineView.LIBRARY),
  favoriteOnly: z.preprocess((v) => v === "true" || v === true, z.boolean().optional()),
  hasOcr: z.preprocess((v) => v === "true" || v === true, z.boolean().optional()),
  rating: z.coerce.number().int().min(0).max(5).optional(),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
  mediaType: z.enum(MEDIA_TYPES).optional(),
  search: z.string().optional(),
  searchType: z
    .enum(["context", "filename", "description", "path", "semantic"])
    .optional(),
  similarToId: z.string().optional(),
  cameraMake: z.string().optional(),
  cameraModel: z.string().optional(),
  lensModel: z.string().optional(),
  focalLength: z.coerce.number().optional(),
  aperture: z.coerce.number().optional(),
  iso: z.coerce.number().int().optional(),
  tagId: z.string().optional(),
  personId: z.string().optional(),
  personIds: z
    .preprocess((val) => {
      if (Array.isArray(val)) return val.map(String).filter(Boolean);
      if (typeof val === "string") {
        return val
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      return undefined;
    }, z.array(z.string()).optional()),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  north: z.coerce.number().min(-90).max(90).optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
  locationCity: z.string().optional(),
  locationState: z.string().optional(),
  locationCountry: z.string().optional(),
  albumId: z.string().optional(),
  folderPath: z.string().optional(),
  topic: z
    .enum([
      "panoramas",
      "vertical",
      "portraits",
      "raw",
      "geotagged",
      "long-exposure",
      "night",
      "videos",
    ])
    .optional(),
});
export type QueryPhotosInput = z.infer<typeof QueryPhotosSchema>;

export const QueryGearFilterOptionsSchema = z.object({
  view: z.nativeEnum(MediaTimelineView).default(MediaTimelineView.LIBRARY),
  favoriteOnly: z.preprocess((v) => v === "true" || v === true, z.boolean().optional()),
});
export type QueryGearFilterOptionsInput = z.infer<typeof QueryGearFilterOptionsSchema>;

export const QueryMapClustersSchema = z.object({
  zoom: z.coerce.number().int().min(1).max(18).default(3),
  north: z.coerce.number().min(-90).max(90).optional(),
  south: z.coerce.number().min(-90).max(90).optional(),
  east: z.coerce.number().min(-180).max(180).optional(),
  west: z.coerce.number().min(-180).max(180).optional(),
});
export type QueryMapClustersInput = z.infer<typeof QueryMapClustersSchema>;

export const UpdateSinglePhotoSchema = z.object({
  isFavorite: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  rating: z.number().int().min(0).max(5).optional(),
  title: z.string().max(255).optional(),
  description: z.string().max(5000).optional(),
  takenAt: z.string().datetime().optional(),
  tagIds: z.array(z.string()).optional(),
});
export type UpdateSinglePhotoInput = z.infer<typeof UpdateSinglePhotoSchema>;

export const BulkUpdatePhotosSchema = z.object({
  ids: z.array(z.string()).min(1, "At least one ID must be provided"),
  isFavorite: z.boolean().optional(),
  isArchived: z.boolean().optional(),
  isTrashed: z.boolean().optional(),
  rating: z.number().int().min(0).max(5).optional(),
  tagsToAdd: z.array(z.string()).optional(),
  tagsToRemove: z.array(z.string()).optional(),
  peopleToAdd: z.array(z.string()).optional(),
  peopleToRemove: z.array(z.string()).optional(),
  title: z.string().max(255).optional(),
  description: z.string().max(5000).optional(),
  takenAt: z.string().datetime().optional(),
});
export type BulkUpdatePhotosInput = z.infer<typeof BulkUpdatePhotosSchema>;

export const DeleteMediaSchema = z.object({
  ids: z.array(z.string()).min(1, "At least one ID must be provided"),
});
export type DeleteMediaInput = z.infer<typeof DeleteMediaSchema>;

export const DownloadPhotosZipSchema = z.object({
  ids: z.preprocess((val) => {
    if (Array.isArray(val)) return val.map(String).filter(Boolean);
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
        } catch {
          // fall through to comma split
        }
      }
      return trimmed
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  }, z.array(z.string()).min(1, "At least one ID must be provided").max(1000)),
  filename: z.string().max(120).optional(),
});
export type DownloadPhotosZipInput = z.infer<typeof DownloadPhotosZipSchema>;

const RotateSchema = z.union([
  z.literal(0),
  z.literal(90),
  z.literal(180),
  z.literal(270),
]);

const CropRectSchema = z.object({
  left: z.number().int().min(0),
  top: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});

export const AiEditPreviewSchema = z
  .object({
    action: z.nativeEnum(PhotoAiEditAction),
    rotate: RotateSchema.optional(),
    crop: CropRectSchema.optional(),
    prompt: z.string().trim().min(1).max(1000).optional(),
    providerId: z.string().trim().min(1).max(120).optional(),
  })
  .refine(
    (data) =>
      data.action !== PhotoAiEditAction.PROMPT_EDIT || Boolean(data.prompt),
    {
      message: "A prompt is required for prompt-based image editing",
    }
  );
export type AiEditPreviewDtoInput = z.infer<typeof AiEditPreviewSchema>;

export const CreateImageEditProviderSchema = z.object({
  name: z.string().trim().min(1).max(80),
  preset: z.nativeEnum(ImageEditProviderPreset),
  protocol: z.nativeEnum(ImageEditProviderProtocol),
  baseUrl: z.string().trim().url().max(500),
  model: z.string().trim().min(1).max(200),
  apiKey: z.string().trim().max(500).nullable().optional(),
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const UpdateImageEditProviderSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  preset: z.nativeEnum(ImageEditProviderPreset).optional(),
  protocol: z.nativeEnum(ImageEditProviderProtocol).optional(),
  baseUrl: z.string().trim().url().max(500).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  apiKey: z.string().trim().max(500).nullable().optional(),
  clearApiKey: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const TestImageEditProviderSchema = z.object({
  providerId: z.string().trim().min(1).max(120).optional(),
  protocol: z.nativeEnum(ImageEditProviderProtocol).optional(),
  baseUrl: z.string().trim().url().max(500).optional(),
  model: z.string().trim().min(1).max(200).optional(),
  apiKey: z.string().trim().max(500).nullable().optional(),
});

export const EditPhotoSchema = z
  .object({
    mode: z.nativeEnum(PhotoEditSaveMode),
    rotate: RotateSchema.optional(),
    crop: CropRectSchema.optional(),
    aiPreviewToken: z.string().uuid().optional(),
  })
  .refine(
    (data) => Boolean(data.rotate || data.crop || data.aiPreviewToken),
    {
      message: "At least one transformation (rotate, crop, or AI edit) must be provided",
    }
  );
export type EditPhotoDtoInput = z.infer<typeof EditPhotoSchema>;
