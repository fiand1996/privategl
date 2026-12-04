import { z } from "zod";
import {
  ALBUM_TYPES,
  AlbumSortBy,
  MediaSearchType,
  MediaType,
  SortOrder,
} from "@repo/contracts";

const FlatSmartAlbumRuleSchema = z.object({
  search: z.string().max(500).optional(),
  searchType: z.nativeEnum(MediaSearchType).optional(),
  favoriteOnly: z.boolean().optional(),
  hasOcr: z.boolean().optional(),
  minRating: z.number().int().min(1).max(5).optional(),
  mediaType: z.nativeEnum(MediaType).optional(),
  personIds: z.array(z.string()).max(50).optional(),
  tagIds: z.array(z.string()).max(50).optional(),
  cameraMake: z.string().max(200).optional(),
  cameraModel: z.string().max(200).optional(),
  lensModel: z.string().max(200).optional(),
  locationCountry: z.string().max(200).optional(),
  locationState: z.string().max(200).optional(),
  locationCity: z.string().max(200).optional(),
  dateFrom: z.string().max(64).optional(),
  dateTo: z.string().max(64).optional(),
  includeArchived: z.boolean().optional(),
});

export const SmartAlbumRuleSchema = FlatSmartAlbumRuleSchema.extend({
  anyOf: z.array(FlatSmartAlbumRuleSchema).min(1).max(10).optional(),
});

export const QueryAlbumsSchema = z.object({
  type: z.enum(ALBUM_TYPES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(120).default(48),
  search: z.string().trim().max(200).optional(),
  sortBy: z.nativeEnum(AlbumSortBy).default(AlbumSortBy.CREATED_AT),
  sortOrder: z.nativeEnum(SortOrder).default(SortOrder.DESC),
});
export type QueryAlbumsInput = z.infer<typeof QueryAlbumsSchema>;

export const CreateVirtualAlbumSchema = z.object({
  name: z.string().min(1, "Album name is required").max(100),
  description: z.string().max(2000).optional(),
  coverMediaId: z.string().optional(),
  mediaIds: z.array(z.string()).optional(),
  smartQuery: SmartAlbumRuleSchema.optional(),
});
export type CreateVirtualAlbumInput = z.infer<typeof CreateVirtualAlbumSchema>;

export const UpdateVirtualAlbumSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(2000).optional().nullable(),
  coverMediaId: z.string().optional().nullable(),
  addMediaIds: z.array(z.string()).optional(),
  removeMediaIds: z.array(z.string()).optional(),
  smartQuery: SmartAlbumRuleSchema.optional(),
});
export type UpdateVirtualAlbumInput = z.infer<typeof UpdateVirtualAlbumSchema>;
