import { z } from "zod";

export const ListPeopleQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(48),
  search: z.string().trim().max(120).optional(),
  includeHidden: z
    .preprocess((val) => val === "true" || val === true, z.boolean())
    .default(false),
  nonEmpty: z
    .preprocess((val) => val === "true" || val === true, z.boolean())
    .default(false),
});
export type ListPeopleQueryInput = z.infer<typeof ListPeopleQuerySchema>;

export const ListUnassignedFacesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(60),
});
export type ListUnassignedFacesQueryInput = z.infer<typeof ListUnassignedFacesQuerySchema>;

export const CreatePersonSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  thumbnailMediaId: z.string().optional(),
});
export type CreatePersonInput = z.infer<typeof CreatePersonSchema>;

export const UpdatePersonSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  thumbnailMediaId: z.string().optional().nullable(),
  isHidden: z.boolean().optional(),
});
export type UpdatePersonInput = z.infer<typeof UpdatePersonSchema>;

export const MergePeopleSchema = z
  .object({
    sourcePersonId: z.string().min(1).optional(),
    sourcePersonIds: z.array(z.string().min(1)).max(200).optional(),
    targetPersonId: z.string().min(1, "Target person ID is required"),
  })
  .refine(
    (val) =>
      Boolean(
        val.sourcePersonId ||
          (val.sourcePersonIds && val.sourcePersonIds.length > 0)
      ),
    { message: "At least one source person ID is required" }
  );
export type MergePeopleInput = z.infer<typeof MergePeopleSchema>;

export const BoundingBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().min(0).max(1),
  height: z.number().min(0).max(1),
});

export const AssignFaceSchema = z.object({
  personId: z.string().optional(),
  newPersonName: z.string().max(100).optional(),
  boundingBox: BoundingBoxSchema.optional(),
});
export type AssignFaceInput = z.infer<typeof AssignFaceSchema>;

export const AssignExistingFaceSchema = z
  .object({
    personId: z.string().min(1).optional(),
    newPersonName: z.string().trim().min(1).max(100).optional(),
  })
  .refine((val) => Boolean(val.personId || val.newPersonName), {
    message: "Either personId or newPersonName is required",
  });
export type AssignExistingFaceInput = z.infer<typeof AssignExistingFaceSchema>;
