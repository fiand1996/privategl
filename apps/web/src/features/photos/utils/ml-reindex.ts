import { MlReindexModule, SpaceMlConfig, SpaceMlPreset } from "@repo/contracts";
import {
  ML_MODULES,
  ML_MODULE_BY_ID,
  type MlModuleDescriptor,
} from "../../../common/constants/ml-modules";
import { api } from "../../../common/lib/api-client";

export type MlReindexOption = MlModuleDescriptor;
export const ML_REINDEX_OPTIONS = ML_MODULES;

export function getAvailableMlReindexOptions(
  mlConfig?: SpaceMlConfig | null,
  isVideoOnly = false
): MlReindexOption[] {
  if (!mlConfig || mlConfig.preset === SpaceMlPreset.OFF) return [];
  return ML_REINDEX_OPTIONS.filter(
    (opt) => mlConfig[opt.configKey] && (!isVideoOnly || !opt.photoOnly)
  );
}

export interface MlReindexToastHandlers {
  success: (message: string) => void;
  info: (message: string) => void;
  error: (message: string) => void;
}

export async function executeMlReindex(
  mediaIds: string[],
  modules: MlReindexModule[] | undefined,
  toast: MlReindexToastHandlers
): Promise<boolean> {
  if (mediaIds.length === 0) return false;
  try {
    const res = await api.ml.reindex({ mediaIds, modules });
    if (res.skippedDisabled) {
      toast.info("ML processing is disabled in server settings or this space");
      return false;
    }
    if (res.skippedOffline) {
      toast.error("ML service is offline — start the ML service first");
      return false;
    }
    const totalJobs =
      res.queuedCount +
      res.facesQueuedCount +
      res.ocrQueuedCount +
      res.illustrationTaggedQueuedCount +
      res.autoTagsQueuedCount;
    if (totalJobs === 0) {
      toast.info("No eligible items to queue for the selected ML module(s)");
      return false;
    }
    const label =
      modules?.length === 1 ? ML_MODULE_BY_ID[modules[0]].label : "ML";
    toast.success(
      `Queued ${mediaIds.length} item${mediaIds.length > 1 ? "s" : ""} for ${label} reindex`
    );
    return true;
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Failed to queue ML reindex");
    return false;
  }
}
