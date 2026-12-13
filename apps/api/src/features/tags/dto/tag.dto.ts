import { z } from "zod";

export const ListTagsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  search: z.string().trim().max(120).optional(),
});
export type ListTagsQueryInput = z.infer<typeof ListTagsQuerySchema>;

export const CreateTagSchema = z.object({
  name: z.string().min(1, "Tag name is required").max(50),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be valid hex color").optional(),
});
export type CreateTagInput = z.infer<typeof CreateTagSchema>;

export const UpdateTagSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
});
export type UpdateTagInput = z.infer<typeof UpdateTagSchema>;

export const TagSuggestionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(120).default(48),
  minScore: z.coerce.number().min(0.2).max(0.95).default(0.52),
});
export type TagSuggestionsQueryInput = z.infer<typeof TagSuggestionsQuerySchema>;

export const TagSuggestionFeedbackSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1).max(100),
});
export type TagSuggestionFeedbackInput = z.infer<typeof TagSuggestionFeedbackSchema>;

export const MediaTagSuggestionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(30).default(12),
});
export type MediaTagSuggestionsQueryInput = z.infer<typeof MediaTagSuggestionsQuerySchema>;
