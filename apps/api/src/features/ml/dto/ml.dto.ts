import { z } from "zod";
import { MediaTimelineView } from "@repo/contracts";

export const ReindexMlSchema = z.object({
  modules: z
    .array(z.enum(["semantic", "faces", "ocr", "illustrationTagger", "autoTags"]))
    .optional(),
  mediaIds: z.array(z.string().min(1)).max(5000).optional(),
});

export type ReindexMlInput = z.infer<typeof ReindexMlSchema>;

export const SearchByRegionSchema = z.object({
  mediaId: z.string().min(1),
  crop: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  }),
  view: z.nativeEnum(MediaTimelineView).optional(),
  limit: z.number().int().min(1).max(300).optional(),
});

export type SearchByRegionInput = z.infer<typeof SearchByRegionSchema>;
