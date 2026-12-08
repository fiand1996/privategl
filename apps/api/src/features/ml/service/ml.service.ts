import {
  MediaTimelineResponse,
  MlEngineStatusResponse,
  MlReindexModule,
  MlSearchByRegionRequest,
  MlTriggerIndexResponse,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import type { MlEnqueueItem } from "../helper/ml-target.helper.js";
import type { MlContinueWaveJobData } from "../workers/ml.worker.js";
import { MlBatchProcessorService } from "./ml-batch-processor.service.js";
import { MlOfflineError } from "./ml-client.service.js";
import { MlQueueService } from "./ml-queue.service.js";

export type { MlEnqueueItem };

export class MlService {
  public static getStatus(
    spaceId: string,
    forceRefresh = false
  ): Promise<MlEngineStatusResponse> {
    return MlQueueService.getStatus(spaceId, forceRefresh);
  }

  public static enqueueMediaIfAuto(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<void> {
    return MlQueueService.enqueueMediaIfAuto(spaceId, items);
  }

  public static enqueueSpacePending(
    spaceId: string,
    limit = CONFIG.ML_INDEX_WAVE_SIZE
  ): Promise<MlTriggerIndexResponse> {
    return MlQueueService.enqueueSpacePending(spaceId, limit);
  }

  public static continueSpacePendingWave(
    data: MlContinueWaveJobData
  ): Promise<void> {
    return MlQueueService.continueSpacePendingWave(data);
  }

  public static reindexSpace(
    spaceId: string,
    modules?: MlReindexModule[],
    mediaIds?: string[]
  ): Promise<MlTriggerIndexResponse> {
    return MlQueueService.reindexSpace(spaceId, modules, mediaIds);
  }

  public static processEmbedBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ processed: number }> {
    return MlBatchProcessorService.processEmbedBatch(spaceId, items);
  }

  public static processFaceBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; facesDetected: number }> {
    return MlBatchProcessorService.processFaceBatch(spaceId, items);
  }

  public static processOcrBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; withTextCount: number }> {
    return MlBatchProcessorService.processOcrBatch(spaceId, items);
  }

  public static processIllustrationTagBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; tagsAssigned: number; charactersLinked: number }> {
    return MlBatchProcessorService.processIllustrationTagBatch(spaceId, items);
  }

  public static processAutoTagBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; tagsAssigned: number }> {
    return MlBatchProcessorService.processAutoTagBatch(spaceId, items);
  }

  public static pauseQueue(): Promise<void> {
    return MlQueueService.pauseQueue();
  }

  public static resumeQueue(): Promise<void> {
    return MlQueueService.resumeQueue();
  }

  public static isOfflineError(err: unknown): boolean {
    return err instanceof MlOfflineError;
  }

  public static searchByRegion(
    spaceId: string,
    input: MlSearchByRegionRequest
  ): Promise<MediaTimelineResponse> {
    return MlBatchProcessorService.searchByRegion(spaceId, input);
  }
}
