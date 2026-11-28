import { z } from "zod";
import { SpaceMlPreset } from "@repo/contracts";

const SpaceMlConfigPatchSchema = z
  .object({
    preset: z.nativeEnum(SpaceMlPreset).optional(),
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
  mlPreset: z.nativeEnum(SpaceMlPreset).optional(),
  mlConfig: SpaceMlConfigPatchSchema,
});
export type CreateSpaceDto = z.infer<typeof CreateSpaceSchema>;

export const UpdateSpaceSchema = z.object({
  name: z.string().trim().min(1, "Space name cannot be empty").max(80).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  isDefault: z.boolean().optional(),
  mlPreset: z.nativeEnum(SpaceMlPreset).optional(),
  mlConfig: SpaceMlConfigPatchSchema,
});
export type UpdateSpaceDto = z.infer<typeof UpdateSpaceSchema>;
