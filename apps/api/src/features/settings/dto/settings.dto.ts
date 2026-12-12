import { ThemeMode } from "@repo/contracts";
import { z } from "zod";

export const UpdateSettingsSchema = z.object({
  appName: z.string().min(1).max(50).optional(),
  allowRegistration: z.boolean().optional(),
  themePreference: z.enum(ThemeMode).optional(),
  accentColor: z
    .string()
    .regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
    .optional(),
  trashRetentionDays: z.number().int().min(0).max(3650).optional(),
  autoScanIntervalMinutes: z.number().int().min(0).max(10080).optional(),
  enableFileWatcher: z.boolean().optional(),
  scanConcurrency: z.number().int().min(1).max(12).optional(),
  scanYieldMs: z.number().int().min(0).max(200).optional(),
  thumbnailConcurrency: z.number().int().min(1).max(8).optional(),
  resumeInterruptedScansOnBoot: z.boolean().optional(),
  mlEnabled: z.boolean().optional(),
  mlAutoProcess: z.boolean().optional(),
  checkUpdatesEnabled: z.boolean().optional(),
});
export type UpdateSettingsInput = z.infer<typeof UpdateSettingsSchema>;
