import { z } from "zod";

export const ExploreFilterSchema = z.object({
  cameraModel: z.string().optional(),
  lensModel: z.string().optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  tagId: z.string().optional(),
  personId: z.string().optional(),
});
export type ExploreFilterInput = z.infer<typeof ExploreFilterSchema>;

export const ExploreListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(48),
  search: z.string().trim().max(120).optional(),
});
export type ExploreListQueryInput = z.infer<typeof ExploreListQuerySchema>;

export const DismissDuplicateGroupSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(2).max(50),
});
export type DismissDuplicateGroupInput = z.infer<typeof DismissDuplicateGroupSchema>;
