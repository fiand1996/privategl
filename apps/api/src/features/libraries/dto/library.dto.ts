import { z } from "zod";
import { ScanType, SCAN_TYPES } from "@repo/contracts";

export const CreateLibrarySchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  path: z.string().min(1, "Filesystem path is required"),
  autoScan: z.boolean().optional().default(false),
});
export type CreateLibraryInput = z.infer<typeof CreateLibrarySchema>;

export const UpdateLibrarySchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100).optional(),
  isEnabled: z.boolean().optional(),
  autoScan: z.boolean().optional(),
});
export type UpdateLibraryInput = z.infer<typeof UpdateLibrarySchema>;

export const TriggerScanSchema = z.object({
  scanType: z.enum(SCAN_TYPES).optional().default(ScanType.INCREMENTAL),
});
export type TriggerScanInput = z.infer<typeof TriggerScanSchema>;
