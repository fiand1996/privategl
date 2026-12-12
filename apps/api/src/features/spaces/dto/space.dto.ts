import { SpaceMlPreset } from "@repo/contracts";
import { z } from "zod";

const SpaceMlConfigPatchSchema = z
  .object({
    preset: z.enum(SpaceMlPreset).optional(),
    enableSemanticSearch: z.boolean().optional(),
    enableOcr: z.boolean().optional(),
    enableFaceDetection: z.boolean().optional(),
    enableIllustrationTagger: z.boolean().optional(),
    enableAutoTags: z.boolean().optional(),
  })
  .optional();

export const CreateSpaceSchema = z.object({
  name: z.string().trim().min(1, "Space name is required").max(80),
  description: z.string().trim().max(300).nullable().optional(),
  mlPreset: z.enum(SpaceMlPreset).optional(),
  mlConfig: SpaceMlConfigPatchSchema,
});
export type CreateSpaceDto = z.infer<typeof CreateSpaceSchema>;

export const UpdateSpaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Space name cannot be empty")
    .max(80)
    .optional(),
  description: z.string().trim().max(300).nullable().optional(),
  isDefault: z.boolean().optional(),
  mlPreset: z.enum(SpaceMlPreset).optional(),
  mlConfig: SpaceMlConfigPatchSchema,
});
export type UpdateSpaceDto = z.infer<typeof UpdateSpaceSchema>;
