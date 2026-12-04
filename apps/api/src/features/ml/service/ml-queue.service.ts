import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  MediaType,
  MlEngineStatusResponse,
  MlReindexModule,
  MlTriggerIndexResponse,
  SseEventType,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { mlQueue } from "../../../common/queue/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { mediaFaces, people } from "../../people/schema/people.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import { tags } from "../../tags/schema/tag.schema.js";
import type { MlEnqueueItem } from "../helper/ml-target.helper.js";
import { mediaEmbeddings } from "../schema/ml.schema.js";
import { cancelMlOfflineRecovery } from "../workers/ml.worker.js";
import { MlClientService } from "./ml-client.service.js";
import { VectorSearchService } from "./vector-search.service.js";

const log = createScopedLogger("MlQueueService");

type MlBatchJobName =
  | "ml-embed-batch"
  | "ml-face-batch"
  | "ml-ocr-batch"
  | "ml-illustration-tag-batch"
  | "ml-auto-tag-batch";

const BATCH_SIZE_BY_JOB: Record<MlBatchJobName, number> = {
  "ml-embed-batch": 16,
  "ml-illustration-tag-batch": 16,
  "ml-auto-tag-batch": 32,
  "ml-face-batch": 8,
  "ml-ocr-batch": 6,
};

function emptyTriggerResponse(
  alreadyIndexedCount: number,
  skippedDisabled: boolean
): MlTriggerIndexResponse {
  return {
    queuedCount: 0,
    facesQueuedCount: 0,
    ocrQueuedCount: 0,
    illustrationTaggedQueuedCount: 0,
    autoTagsQueuedCount: 0,
    alreadyIndexedCount,
    skippedDisabled,
  };
}

async function ensureQueueResumedForTrigger(): Promise<void> {
  cancelMlOfflineRecovery();
  try {
    if (await mlQueue.isPaused()) {
      await mlQueue.resume();
    }
  } catch {}
}

export class MlQueueService {
  public static async getStatus(
    spaceId: string,
    forceRefresh = false
  ): Promise<MlEngineStatusResponse> {
    const settings = await SettingsService.getSettings();
    const health = settings.mlEnabled
      ? await MlClientService.health(forceRefresh)
      : {
          online: false,
          device: null,
          gpuName: null,
          vramAllocatedMb: null,
          vramTotalMb: null,
          model: null,
          modelLoaded: false,
          models: null,
        };

    let queuePaused = false;
    let queueCounts = { waiting: 0, active: 0, failed: 0 };
    try {
      const [paused, counts] = await Promise.all([
        mlQueue.isPaused(),
        mlQueue.getJobCounts("waiting", "active", "failed", "delayed"),
      ]);
      queuePaused = paused;
      queueCounts = {
        waiting: (counts.waiting || 0) + (counts.delayed || 0),
        active: counts.active || 0,
        failed: counts.failed || 0,
      };
    } catch {
      // Redis queue stats unavailable
    }

    const spaceRow = db
      .select({
        mlEnableSemantic: spaces.mlEnableSemantic,
        mlEnableFaces: spaces.mlEnableFaces,
        mlEnableOcr: spaces.mlEnableOcr,
        mlEnableIllustrationTagger: spaces.mlEnableIllustrationTagger,
        mlEnableAutoTags: spaces.mlEnableAutoTags,
      })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();

    const activeStats = db
      .select({
        totalActiveMedia: sql<number>`count(*)`,
        autoTaggedCount: sql<number>`count(CASE WHEN ${mediaItems.mlAutoTaggedAt} IS NOT NULL THEN 1 END)`,
      })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
      .get();

    const totalActiveMedia = activeStats?.totalActiveMedia ?? 0;
    const autoTaggedCount = activeStats?.autoTaggedCount ?? 0;

    const activeEmbeddingModel = health.online && health.model ? health.model : null;
    const embeddedCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaEmbeddings)
        .innerJoin(mediaItems, eq(mediaEmbeddings.mediaId, mediaItems.id))
        .where(
          activeEmbeddingModel
            ? and(
                eq(mediaItems.spaceId, spaceId),
                eq(mediaEmbeddings.model, activeEmbeddingModel),
                activeMediaCondition()
              )
            : and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())
        )
        .get()?.count ?? 0;

    const photoStats = db
      .select({
        totalPhotos: sql<number>`count(*)`,
        scannedFaces: sql<number>`count(CASE WHEN ${mediaItems.mlFacesScannedAt} IS NOT NULL THEN 1 END)`,
        scannedOcr: sql<number>`count(CASE WHEN ${mediaItems.mlOcrScannedAt} IS NOT NULL THEN 1 END)`,
        scannedIllustration: sql<number>`count(CASE WHEN ${mediaItems.mlIllustrationTaggedAt} IS NOT NULL THEN 1 END)`,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          eq(mediaItems.mediaType, MediaType.PHOTO),
          activeMediaCondition()
        )
      )
      .get();

    const totalPhotosInSpace = photoStats?.totalPhotos ?? 0;
    const facesScannedCount = photoStats?.scannedFaces ?? 0;
    const ocrScannedCount = photoStats?.scannedOcr ?? 0;
    const illustrationTaggedCount = photoStats?.scannedIllustration ?? 0;

    const tagsCountInSpace =
      db
        .select({ count: sql<number>`count(*)` })
        .from(tags)
        .where(eq(tags.spaceId, spaceId))
        .get()?.count ?? 0;

    const facesDetectedCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaFaces)
        .innerJoin(mediaItems, eq(mediaFaces.mediaId, mediaItems.id))
        .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
        .get()?.count ?? 0;

    const unassignedFacesCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaFaces)
        .innerJoin(mediaItems, eq(mediaFaces.mediaId, mediaItems.id))
        .where(
          and(
            eq(mediaItems.spaceId, spaceId),
            isNull(mediaFaces.personId),
            activeMediaCondition()
          )
        )
        .get()?.count ?? 0;

    const peopleClustersCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(people)
        .where(and(eq(people.spaceId, spaceId), eq(people.isHidden, false)))
        .get()?.count ?? 0;

    return {
      enabled: settings.mlEnabled,
      autoProcess: settings.mlAutoProcess,
      serviceUrl: CONFIG.ML_SERVICE_URL,
      online: health.online,
      device: health.device,
      gpuName: health.gpuName,
      vramAllocatedMb: health.vramAllocatedMb,
      vramTotalMb: health.vramTotalMb,
      model: health.model,
      modelLoaded: health.modelLoaded,
      models: health.models,
      queuePaused,
      queueCounts,
      spaceStats: {
        semanticEnabledInSpace: Boolean(spaceRow?.mlEnableSemantic),
        totalActiveMedia,
        embeddedCount,
        pendingCount: Math.max(0, totalActiveMedia - embeddedCount),
        facesEnabledInSpace: Boolean(spaceRow?.mlEnableFaces),
        totalPhotosInSpace,
        facesScannedCount,
        facesPendingCount: Math.max(0, totalPhotosInSpace - facesScannedCount),
        facesDetectedCount,
        unassignedFacesCount,
        peopleClustersCount,
        ocrEnabledInSpace: Boolean(spaceRow?.mlEnableOcr),
        ocrScannedCount,
        ocrPendingCount: Math.max(0, totalPhotosInSpace - ocrScannedCount),
        illustrationTaggerEnabledInSpace: Boolean(spaceRow?.mlEnableIllustrationTagger),
        illustrationTaggedCount,
        illustrationPendingCount: Math.max(0, totalPhotosInSpace - illustrationTaggedCount),
        autoTagsEnabledInSpace: Boolean(spaceRow?.mlEnableAutoTags),
        autoTaggedCount,
        autoTagsPendingCount: Math.max(0, totalActiveMedia - autoTaggedCount),
        tagsCountInSpace,
      },
    };
  }

  public static async enqueueMediaIfAuto(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<void> {
    if (items.length === 0) return;
    try {
      const settings = await SettingsService.getSettings();
      if (!settings.mlEnabled || !settings.mlAutoProcess) return;

      const space = db
        .select({
          mlEnableSemantic: spaces.mlEnableSemantic,
          mlEnableFaces: spaces.mlEnableFaces,
          mlEnableOcr: spaces.mlEnableOcr,
          mlEnableIllustrationTagger: spaces.mlEnableIllustrationTagger,
          mlEnableAutoTags: spaces.mlEnableAutoTags,
        })
        .from(spaces)
        .where(eq(spaces.id, spaceId))
        .get();

      if (!space) return;

      if (space.mlEnableSemantic) {
        await this.addChunkedJobs("ml-embed-batch", spaceId, items);
      } else if (space.mlEnableAutoTags) {
        await this.addChunkedJobs("ml-auto-tag-batch", spaceId, items);
      }

      const photoItems = items.filter((i) => !i.isVideo);
      if (photoItems.length > 0) {
        if (space.mlEnableFaces) {
          await this.addChunkedJobs("ml-face-batch", spaceId, photoItems);
        }
        if (space.mlEnableOcr) {
          await this.addChunkedJobs("ml-ocr-batch", spaceId, photoItems);
        }
        if (space.mlEnableIllustrationTagger) {
          await this.addChunkedJobs("ml-illustration-tag-batch", spaceId, photoItems);
        }
      }
    } catch (err) {
      log.debug({ spaceId, err }, "Skipped auto ML queueing");
    }
  }

  public static async enqueueSpacePending(
    spaceId: string,
    limit = 5000
  ): Promise<MlTriggerIndexResponse> {
    const settings = await SettingsService.getSettings();
    const space = db
      .select({
        mlEnableSemantic: spaces.mlEnableSemantic,
        mlEnableFaces: spaces.mlEnableFaces,
        mlEnableOcr: spaces.mlEnableOcr,
        mlEnableIllustrationTagger: spaces.mlEnableIllustrationTagger,
        mlEnableAutoTags: spaces.mlEnableAutoTags,
      })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();

    const health = settings.mlEnabled ? await MlClientService.health() : null;
    const activeEmbeddingModel = health?.online && health.model ? health.model : null;

    const alreadyIndexedCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaEmbeddings)
        .innerJoin(mediaItems, eq(mediaEmbeddings.mediaId, mediaItems.id))
        .where(
          activeEmbeddingModel
            ? and(
                eq(mediaItems.spaceId, spaceId),
                eq(mediaEmbeddings.model, activeEmbeddingModel),
                activeMediaCondition()
              )
            : and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())
        )
        .get()?.count ?? 0;

    if (
      !settings.mlEnabled ||
      (!space?.mlEnableSemantic &&
        !space?.mlEnableFaces &&
        !space?.mlEnableOcr &&
        !space?.mlEnableIllustrationTagger &&
        !space?.mlEnableAutoTags)
    ) {
      return emptyTriggerResponse(alreadyIndexedCount, true);
    }

    const pendingSemantic = space.mlEnableSemantic
      ? db
          .select({
            mediaId: mediaItems.id,
            sourcePath: mediaItems.absolutePath,
            mediaType: mediaItems.mediaType,
          })
          .from(mediaItems)
          .where(
            and(
              eq(mediaItems.spaceId, spaceId),
              activeMediaCondition(),
              activeEmbeddingModel
                ? sql`NOT EXISTS (SELECT 1 FROM ${mediaEmbeddings} e WHERE e.media_id = ${mediaItems.id} AND e.model = ${activeEmbeddingModel})`
                : sql`NOT EXISTS (SELECT 1 FROM ${mediaEmbeddings} e WHERE e.media_id = ${mediaItems.id})`
            )
          )
          .limit(limit)
          .all()
      : [];

    const queryPendingPhotos = (
      column:
        | typeof mediaItems.mlFacesScannedAt
        | typeof mediaItems.mlOcrScannedAt
        | typeof mediaItems.mlIllustrationTaggedAt
    ) =>
      db
        .select({
          mediaId: mediaItems.id,
          sourcePath: mediaItems.absolutePath,
          mediaType: mediaItems.mediaType,
        })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.spaceId, spaceId),
            eq(mediaItems.mediaType, MediaType.PHOTO),
            activeMediaCondition(),
            isNull(column)
          )
        )
        .limit(limit)
        .all();

    const pendingFaces = space.mlEnableFaces
      ? queryPendingPhotos(mediaItems.mlFacesScannedAt)
      : [];
    const pendingOcr = space.mlEnableOcr
      ? queryPendingPhotos(mediaItems.mlOcrScannedAt)
      : [];
    const pendingIllustration = space.mlEnableIllustrationTagger
      ? queryPendingPhotos(mediaItems.mlIllustrationTaggedAt)
      : [];

    const pendingSemanticIdSet = new Set(pendingSemantic.map((r) => r.mediaId));
    const pendingAutoTags = space.mlEnableAutoTags
      ? db
          .select({
            mediaId: mediaItems.id,
            sourcePath: mediaItems.absolutePath,
            mediaType: mediaItems.mediaType,
          })
          .from(mediaItems)
          .where(
            and(
              eq(mediaItems.spaceId, spaceId),
              activeMediaCondition(),
              isNull(mediaItems.mlAutoTaggedAt)
            )
          )
          .limit(limit)
          .all()
          .filter((r) => !pendingSemanticIdSet.has(r.mediaId))
      : [];

    if (
      pendingSemantic.length === 0 &&
      pendingFaces.length === 0 &&
      pendingOcr.length === 0 &&
      pendingIllustration.length === 0 &&
      pendingAutoTags.length === 0
    ) {
      return emptyTriggerResponse(alreadyIndexedCount, false);
    }

    // Resume queue automatically on explicit user index action if previously auto-paused while offline
    await ensureQueueResumedForTrigger();

    if (pendingSemantic.length > 0) {
      await this.addChunkedJobs(
        "ml-embed-batch",
        spaceId,
        pendingSemantic.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: r.mediaType === MediaType.VIDEO,
        }))
      );
    }

    if (pendingFaces.length > 0) {
      await this.addChunkedJobs(
        "ml-face-batch",
        spaceId,
        pendingFaces.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: false,
        }))
      );
    }

    if (pendingOcr.length > 0) {
      await this.addChunkedJobs(
        "ml-ocr-batch",
        spaceId,
        pendingOcr.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: false,
        }))
      );
    }

    if (pendingIllustration.length > 0) {
      await this.addChunkedJobs(
        "ml-illustration-tag-batch",
        spaceId,
        pendingIllustration.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: false,
        }))
      );
    }

    if (pendingAutoTags.length > 0) {
      await this.addChunkedJobs(
        "ml-auto-tag-batch",
        spaceId,
        pendingAutoTags.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: r.mediaType === MediaType.VIDEO,
        }))
      );
    }

    return {
      queuedCount: pendingSemantic.length,
      facesQueuedCount: pendingFaces.length,
      ocrQueuedCount: pendingOcr.length,
      illustrationTaggedQueuedCount: pendingIllustration.length,
      autoTagsQueuedCount: pendingAutoTags.length,
      alreadyIndexedCount,
      skippedDisabled: false,
    };
  }

  public static async reindexSpace(
    spaceId: string,
    modules?: MlReindexModule[],
    mediaIds?: string[]
  ): Promise<MlTriggerIndexResponse> {
    const settings = await SettingsService.getSettings();
    const space = db
      .select({
        mlEnableSemantic: spaces.mlEnableSemantic,
        mlEnableFaces: spaces.mlEnableFaces,
        mlEnableOcr: spaces.mlEnableOcr,
        mlEnableIllustrationTagger: spaces.mlEnableIllustrationTagger,
        mlEnableAutoTags: spaces.mlEnableAutoTags,
      })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();

    if (!settings.mlEnabled || !space) {
      return emptyTriggerResponse(0, true);
    }

    const requested = modules && modules.length > 0 ? new Set(modules) : null;
    const resetSemantic =
      Boolean(space.mlEnableSemantic) &&
      (!requested || requested.has(MlReindexModule.SEMANTIC));
    const resetFaces =
      Boolean(space.mlEnableFaces) &&
      (!requested || requested.has(MlReindexModule.FACES));
    const resetOcr =
      Boolean(space.mlEnableOcr) &&
      (!requested || requested.has(MlReindexModule.OCR));
    const resetIllustration =
      Boolean(space.mlEnableIllustrationTagger) &&
      (!requested || requested.has(MlReindexModule.ILLUSTRATION_TAGGER));
    const resetAutoTags =
      Boolean(space.mlEnableAutoTags) &&
      (!requested || requested.has(MlReindexModule.AUTO_TAGS));

    if (!resetSemantic && !resetFaces && !resetOcr && !resetIllustration && !resetAutoTags) {
      return emptyTriggerResponse(0, true);
    }

    const resetFields: {
      mlFacesScannedAt?: Date | null;
      mlOcrScannedAt?: Date | null;
      mlIllustrationTaggedAt?: Date | null;
      mlAutoTaggedAt?: Date | null;
      updatedAt: Date;
    } = { updatedAt: new Date() };

    let hasMediaReset = false;
    if (resetFaces) {
      resetFields.mlFacesScannedAt = null;
      hasMediaReset = true;
    }
    if (resetOcr) {
      resetFields.mlOcrScannedAt = null;
      hasMediaReset = true;
    }
    if (resetIllustration) {
      resetFields.mlIllustrationTaggedAt = null;
      hasMediaReset = true;
    }
    if (resetAutoTags) {
      resetFields.mlAutoTaggedAt = null;
      hasMediaReset = true;
    }

    const uniqueMediaIds =
      mediaIds && mediaIds.length > 0 ? Array.from(new Set(mediaIds)) : null;

    if (uniqueMediaIds) {
      const targetRows: {
        mediaId: string;
        sourcePath: string;
        mediaType: MediaType;
      }[] = [];

      for (let i = 0; i < uniqueMediaIds.length; i += 500) {
        const chunk = uniqueMediaIds.slice(i, i + 500);
        const rows = db
          .select({
            mediaId: mediaItems.id,
            sourcePath: mediaItems.absolutePath,
            mediaType: mediaItems.mediaType,
          })
          .from(mediaItems)
          .where(
            and(
              eq(mediaItems.spaceId, spaceId),
              activeMediaCondition(),
              inArray(mediaItems.id, chunk)
            )
          )
          .all();
        targetRows.push(...rows);
      }

      if (targetRows.length === 0) {
        return emptyTriggerResponse(0, false);
      }

      const targetIds = targetRows.map((r) => r.mediaId);

      db.transaction((tx) => {
        for (let i = 0; i < targetIds.length; i += 500) {
          const chunk = targetIds.slice(i, i + 500);
          if (resetSemantic) {
            tx.delete(mediaEmbeddings)
              .where(
                and(
                  eq(mediaEmbeddings.spaceId, spaceId),
                  inArray(mediaEmbeddings.mediaId, chunk)
                )
              )
              .run();
          }
          if (hasMediaReset) {
            tx.update(mediaItems)
              .set(resetFields)
              .where(
                and(
                  eq(mediaItems.spaceId, spaceId),
                  activeMediaCondition(),
                  inArray(mediaItems.id, chunk)
                )
              )
              .run();
          }
        }
      });

      if (resetSemantic) {
        VectorSearchService.invalidateSpace(spaceId);
      }

      await ensureQueueResumedForTrigger();

      const allEnqueueItems: MlEnqueueItem[] = targetRows.map((r) => ({
        mediaId: r.mediaId,
        sourcePath: r.sourcePath,
        isVideo: r.mediaType === MediaType.VIDEO,
      }));
      const photoEnqueueItems = allEnqueueItems.filter((item) => !item.isVideo);

      if (resetSemantic) {
        await this.addChunkedJobs("ml-embed-batch", spaceId, allEnqueueItems);
      } else if (resetAutoTags) {
        await this.addChunkedJobs("ml-auto-tag-batch", spaceId, allEnqueueItems);
      }

      if (photoEnqueueItems.length > 0) {
        if (resetFaces) {
          await this.addChunkedJobs("ml-face-batch", spaceId, photoEnqueueItems);
        }
        if (resetOcr) {
          await this.addChunkedJobs("ml-ocr-batch", spaceId, photoEnqueueItems);
        }
        if (resetIllustration) {
          await this.addChunkedJobs("ml-illustration-tag-batch", spaceId, photoEnqueueItems);
        }
      }

      sseManager.broadcast(SseEventType.ML_UPDATED, { spaceId });

      return {
        queuedCount: resetSemantic ? allEnqueueItems.length : 0,
        facesQueuedCount: resetFaces ? photoEnqueueItems.length : 0,
        ocrQueuedCount: resetOcr ? photoEnqueueItems.length : 0,
        illustrationTaggedQueuedCount: resetIllustration ? photoEnqueueItems.length : 0,
        autoTagsQueuedCount: resetAutoTags ? allEnqueueItems.length : 0,
        alreadyIndexedCount: 0,
        skippedDisabled: false,
      };
    }

    db.transaction((tx) => {
      if (resetSemantic) {
        tx.delete(mediaEmbeddings)
          .where(eq(mediaEmbeddings.spaceId, spaceId))
          .run();
      }

      if (hasMediaReset) {
        tx.update(mediaItems)
          .set(resetFields)
          .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
          .run();
      }
    });

    if (resetSemantic) {
      VectorSearchService.invalidateSpace(spaceId);
    }

    sseManager.broadcast(SseEventType.ML_UPDATED, { spaceId });
    return this.enqueueSpacePending(spaceId);
  }

  private static async addChunkedJobs(
    jobName: MlBatchJobName,
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<void> {
    const batchSize = Math.max(
      1,
      Math.round(BATCH_SIZE_BY_JOB[jobName] * CONFIG.ML_BATCH_SCALE)
    );
    const bulk: {
      name: string;
      data: { spaceId: string; items: MlEnqueueItem[] };
    }[] = [];

    for (let i = 0; i < items.length; i += batchSize) {
      bulk.push({
        name: jobName,
        data: {
          spaceId,
          items: items.slice(i, i + batchSize),
        },
      });
    }

    for (let i = 0; i < bulk.length; i += 200) {
      await mlQueue.addBulk(bulk.slice(i, i + 200));
    }
  }

  public static async pauseQueue(): Promise<void> {
    cancelMlOfflineRecovery();
    await mlQueue.pause();
  }

  public static async resumeQueue(): Promise<void> {
    cancelMlOfflineRecovery();
    await mlQueue.resume();
  }
}
