import { z } from "zod";

export const CreateBackupSchema = z.object({
  label: z
    .string()
    .trim()
    .max(40, "Label must be 40 characters or fewer")
    .regex(
      /^[a-zA-Z0-9_-]*$/,
      "Label may only contain letters, numbers, hyphens, and underscores",
    )
    .optional(),
});
export type CreateBackupInput = z.infer<typeof CreateBackupSchema>;

export const BackupFilenameSchema = z
  .string()
  .trim()
  .min(4)
  .max(120)
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.db$/,
    "Invalid backup filename; must end with .db and contain only safe characters",
  );
