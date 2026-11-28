import { z } from "zod";

export const QueryMomentsSchema = z.object({
  localDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
  includeDismissed: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .transform((v) => v === true || v === "true")
    .default(false),
});
export type QueryMomentsInput = z.infer<typeof QueryMomentsSchema>;

export const MomentDetailQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(10).max(200).default(100),
  tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
});
export type MomentDetailQueryInput = z.infer<typeof MomentDetailQuerySchema>;
