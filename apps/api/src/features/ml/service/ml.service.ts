import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import sharp from "sharp";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { CONFIG } from "../../../common/config/index.js";
import { mlQueue } from "../../../common/queue/index.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { people, mediaFaces } from "../../people/schema/people.schema.js";
import { tags } from "../../tags/schema/tag.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { mediaEmbeddings } from "../schema/ml.schema.js";
import { MlClientService, MlOfflineError } from "./ml-client.service.js";
import { VectorSearchService } from "./vector-search.service.js";
import { FaceClusteringService } from "./face-clustering.service.js";
import {
  MediaCharacterAssignment,
  MediaTagAssignment,
  ZeroShotTaggerService,
} from "./zero-shot-tagger.service.js";
import {
  DetectionSource,
  MediaTimelineResponse,
  MediaTimelineView,
  MediaType,
  MlEngineStatusResponse,
  MlReindexModule,
  MlSearchByRegionRequest,
  MlTriggerIndexResponse,
  SseEventType,
} from "@repo/contracts";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { cancelMlOfflineRecovery } from "../workers/ml.worker.js";

const log = createScopedLogger("MlService");

export interface MlEnqueueItem {
  mediaId: string;
  sourcePath: string;
  isVideo: boolean;
}

const OCR_DIRECT_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
const OCR_DIRECT_MAX_BYTES = 512 * 1024;

export class MlService {
  private static async resolveReadableImageTargets(
    items: MlEnqueueItem[],
    preferLargeForText = false
  ): Promise<{ mediaId: string; imagePath: string }[]> {
    const resolved: { mediaId: string; imagePath: string }[] = [];
    for (const item of items) {
      if (preferLargeForText && !item.isVideo) {
        const ext = extname(item.sourcePath).toLowerCase();
        if (OCR_DIRECT_EXTENSIONS.has(ext)) {
          try {
            const st = await stat(item.sourcePath);
            if (st.size > 0 && st.size <= OCR_DIRECT_MAX_BYTES) {
              resolved.push({ mediaId: item.mediaId, imagePath: item.sourcePath });
              continue;
            }
          } catch {
            // Fall through to large thumbnail
          }
        }
      }

      let thumbPath = await ThumbnailService.getOrGenerateThumbnail(
        item.mediaId,
        item.sourcePath,
        preferLargeForText ? "large" : "medium",
        item.isVideo
      );

      if (!thumbPath && !item.isVideo) {
        try {
          const st = await stat(item.sourcePath);
          if (st.size > 0) thumbPath = item.sourcePath;
        } catch {
          thumbPath = null;
        }
      }

      if (thumbPath) {
        resolved.push({ mediaId: item.mediaId, imagePath: thumbPath });
      } else {
        log.warn(
          { mediaId: item.mediaId, sourcePath: item.sourcePath, isVideo: item.isVideo },
          "Skipped ML target: unreadable source file and thumbnail unavailable"
        );
      }
    }
    return resolved;
  }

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
      return {
        queuedCount: 0,
        facesQueuedCount: 0,
        ocrQueuedCount: 0,
        illustrationTaggedQueuedCount: 0,
        autoTagsQueuedCount: 0,
        alreadyIndexedCount,
        skippedDisabled: true,
      };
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

    const pendingFaces = space.mlEnableFaces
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
              eq(mediaItems.mediaType, MediaType.PHOTO),
              activeMediaCondition(),
              isNull(mediaItems.mlFacesScannedAt)
            )
          )
          .limit(limit)
          .all()
      : [];

    const pendingOcr = space.mlEnableOcr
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
              eq(mediaItems.mediaType, MediaType.PHOTO),
              activeMediaCondition(),
              isNull(mediaItems.mlOcrScannedAt)
            )
          )
          .limit(limit)
          .all()
      : [];

    const pendingIllustration = space.mlEnableIllustrationTagger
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
              eq(mediaItems.mediaType, MediaType.PHOTO),
              activeMediaCondition(),
              isNull(mediaItems.mlIllustrationTaggedAt)
            )
          )
          .limit(limit)
          .all()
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
      return {
        queuedCount: 0,
        facesQueuedCount: 0,
        ocrQueuedCount: 0,
        illustrationTaggedQueuedCount: 0,
        autoTagsQueuedCount: 0,
        alreadyIndexedCount,
        skippedDisabled: false,
      };
    }

    // Resume queue automatically on explicit user index action if previously auto-paused while offline
    cancelMlOfflineRecovery();
    try {
      if (await mlQueue.isPaused()) {
        await mlQueue.resume();
      }
    } catch {}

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
      return {
        queuedCount: 0,
        facesQueuedCount: 0,
        ocrQueuedCount: 0,
        illustrationTaggedQueuedCount: 0,
        autoTagsQueuedCount: 0,
        alreadyIndexedCount: 0,
        skippedDisabled: true,
      };
    }

    const requested = modules && modules.length > 0 ? new Set(modules) : null;
    const resetSemantic =
      Boolean(space.mlEnableSemantic) && (!requested || requested.has("semantic"));
    const resetFaces =
      Boolean(space.mlEnableFaces) && (!requested || requested.has("faces"));
    const resetOcr =
      Boolean(space.mlEnableOcr) && (!requested || requested.has("ocr"));
    const resetIllustration =
      Boolean(space.mlEnableIllustrationTagger) &&
      (!requested || requested.has("illustrationTagger"));
    const resetAutoTags =
      Boolean(space.mlEnableAutoTags) && (!requested || requested.has("autoTags"));

    if (!resetSemantic && !resetFaces && !resetOcr && !resetIllustration && !resetAutoTags) {
      return {
        queuedCount: 0,
        facesQueuedCount: 0,
        ocrQueuedCount: 0,
        illustrationTaggedQueuedCount: 0,
        autoTagsQueuedCount: 0,
        alreadyIndexedCount: 0,
        skippedDisabled: true,
      };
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
        return {
          queuedCount: 0,
          facesQueuedCount: 0,
          ocrQueuedCount: 0,
          illustrationTaggedQueuedCount: 0,
          autoTagsQueuedCount: 0,
          alreadyIndexedCount: 0,
          skippedDisabled: false,
        };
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

      cancelMlOfflineRecovery();
      try {
        if (await mlQueue.isPaused()) {
          await mlQueue.resume();
        }
      } catch {}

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
    jobName:
      | "ml-embed-batch"
      | "ml-face-batch"
      | "ml-ocr-batch"
      | "ml-illustration-tag-batch"
      | "ml-auto-tag-batch",
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<void> {
    const batchSizeByJob: Record<typeof jobName, number> = {
      "ml-embed-batch": 16,
      "ml-illustration-tag-batch": 16,
      "ml-auto-tag-batch": 32,
      "ml-face-batch": 8,
      "ml-ocr-batch": 6,
    };
    const batchSize = Math.max(1, Math.round(batchSizeByJob[jobName] * CONFIG.ML_BATCH_SCALE));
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

  public static async processEmbedBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ processed: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      return { processed: 0 };
    }

    const resolvedTargets = await this.resolveReadableImageTargets(items);
    if (resolvedTargets.length === 0) {
      return { processed: 0 };
    }

    const spaceRow = db
      .select({ mlEnableAutoTags: spaces.mlEnableAutoTags })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();
    const autoTagsEnabled = Boolean(spaceRow?.mlEnableAutoTags);

    const resp = await MlClientService.embedImages(
      resolvedTargets.map((t) => t.imagePath)
    );

    let processed = 0;
    const failedTargets: { mediaId: string; error?: string | null }[] = [];
    const tagAssignments: MediaTagAssignment[] = [];
    const autoTaggedIds: string[] = [];

    for (let i = 0; i < resolvedTargets.length; i++) {
      const emb = resp.embeddings[i];
      const target = resolvedTargets[i];
      if (!target) continue;
      if (!emb?.vector) {
        failedTargets.push({ mediaId: target.mediaId, error: emb?.error ?? "missing vector" });
        continue;
      }

      VectorSearchService.upsertEmbedding({
        mediaId: target.mediaId,
        spaceId,
        model: resp.model,
        vector: emb.vector,
      });
      processed++;

      if (autoTagsEnabled) {
        const predicted = await ZeroShotTaggerService.predictTagsFromVector(
          emb.vector,
          resp.model
        );
        autoTaggedIds.push(target.mediaId);
        if (predicted.length > 0) {
          tagAssignments.push({ mediaId: target.mediaId, tags: predicted });
        }
      }
    }

    if (failedTargets.length > 0) {
      log.warn(
        { spaceId, failedCount: failedTargets.length, sample: failedTargets.slice(0, 5) },
        "Some media items failed embedding generation in ML batch"
      );
    }

    let autoTagsAssigned = 0;
    if (autoTagsEnabled && autoTaggedIds.length > 0) {
      const scannedAt = new Date();
      db.transaction((tx) => {
        autoTagsAssigned = ZeroShotTaggerService.applyTagsToMediaBatchInTx(
          tx,
          spaceId,
          tagAssignments
        );
        for (let i = 0; i < autoTaggedIds.length; i += 200) {
          tx.update(mediaItems)
            .set({ mlAutoTaggedAt: scannedAt, updatedAt: scannedAt })
            .where(inArray(mediaItems.id, autoTaggedIds.slice(i, i + 200)))
            .run();
        }
      });
      SearchIndexService.syncMediaIds(autoTaggedIds);
      if (autoTagsAssigned > 0) {
        sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
      }
    }

    if (processed > 0) {
      sseManager.broadcast(SseEventType.ML_UPDATED, {
        spaceId,
        processed,
        autoTagsAssigned,
      });
    }

    return { processed };
  }

  public static async processFaceBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; facesDetected: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      return { scanned: 0, facesDetected: 0 };
    }

    const photoItems = items.filter((i) => !i.isVideo);
    const resolvedTargets = await this.resolveReadableImageTargets(photoItems);
    if (resolvedTargets.length === 0) {
      return { scanned: 0, facesDetected: 0 };
    }

    const resp = await MlClientService.detectFaces(
      resolvedTargets.map((t) => t.imagePath)
    );

    const scannedMediaIds: string[] = [];
    let facesDetected = 0;
    const scannedAt = new Date();

    db.transaction((tx) => {
      const targetIds = resolvedTargets.map((t) => t.mediaId);
      // Clear any previous ML face detections on these IDs to keep batch execution idempotent
      for (let i = 0; i < targetIds.length; i += 200) {
        tx.delete(mediaFaces)
          .where(
            and(
              inArray(mediaFaces.mediaId, targetIds.slice(i, i + 200)),
              eq(mediaFaces.detectionSource, DetectionSource.ML)
            )
          )
          .run();
      }

      for (let i = 0; i < resolvedTargets.length; i++) {
        const target = resolvedTargets[i];
        const resItem = resp.results[i];
        if (!target) continue;

        if (resItem && !resItem.error) {
          scannedMediaIds.push(target.mediaId);
          for (const face of resItem.faces) {
            const f32 = Float32Array.from(face.embedding);
            const embBuf = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
            tx.insert(mediaFaces)
              .values({
                id: randomUUID(),
                mediaId: target.mediaId,
                personId: null,
                boundingBox: JSON.stringify(face.boundingBox),
                embedding: embBuf,
                confidence: face.confidence,
                detectionSource: DetectionSource.ML,
                modelName: resp.model,
              })
              .run();
            facesDetected++;
          }
        }
      }

      for (let i = 0; i < scannedMediaIds.length; i += 200) {
        tx.update(mediaItems)
          .set({ mlFacesScannedAt: scannedAt, updatedAt: scannedAt })
          .where(inArray(mediaItems.id, scannedMediaIds.slice(i, i + 200)))
          .run();
      }
    });

    if (facesDetected > 0) {
      const clusterRes = FaceClusteringService.assignAndClusterSpaceFaces(spaceId);
      if (clusterRes.assignedCount > 0 || clusterRes.newClustersCount > 0) {
        sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
      }
    }

    if (scannedMediaIds.length > 0) {
      sseManager.broadcast(SseEventType.ML_UPDATED, {
        spaceId,
        scannedFaces: scannedMediaIds.length,
        facesDetected,
      });
    }

    return { scanned: scannedMediaIds.length, facesDetected };
  }

  public static async processOcrBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; withTextCount: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      return { scanned: 0, withTextCount: 0 };
    }

    const photoItems = items.filter((i) => !i.isVideo);
    const resolvedTargets = await this.resolveReadableImageTargets(photoItems, true);
    if (resolvedTargets.length === 0) {
      return { scanned: 0, withTextCount: 0 };
    }

    const resp = await MlClientService.extractOcr(
      resolvedTargets.map((t) => t.imagePath)
    );

    const scannedIds: string[] = [];
    let withTextCount = 0;
    const scannedAt = new Date();

    db.transaction((tx) => {
      for (let i = 0; i < resolvedTargets.length; i++) {
        const target = resolvedTargets[i];
        const resItem = resp.results[i];
        if (!target || !resItem || resItem.error) continue;

        const cleanText = resItem.text?.trim() || null;
        if (cleanText) withTextCount++;

        tx.update(mediaItems)
          .set({
            ocrText: cleanText,
            mlOcrScannedAt: scannedAt,
            updatedAt: scannedAt,
          })
          .where(eq(mediaItems.id, target.mediaId))
          .run();
        scannedIds.push(target.mediaId);
      }
    });

    if (scannedIds.length > 0) {
      SearchIndexService.syncMediaIds(scannedIds);
      sseManager.broadcast(SseEventType.ML_UPDATED, {
        spaceId,
        scannedOcr: scannedIds.length,
        withTextCount,
      });
    }

    return { scanned: scannedIds.length, withTextCount };
  }

  public static async processIllustrationTagBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; tagsAssigned: number; charactersLinked: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      return { scanned: 0, tagsAssigned: 0, charactersLinked: 0 };
    }

    const photoItems = items.filter((i) => !i.isVideo);
    const resolvedTargets = await this.resolveReadableImageTargets(photoItems);
    if (resolvedTargets.length === 0) {
      return { scanned: 0, tagsAssigned: 0, charactersLinked: 0 };
    }

    const resp = await MlClientService.tagIllustration(
      resolvedTargets.map((t) => t.imagePath)
    );

    const scannedIds: string[] = [];
    const tagAssignments: MediaTagAssignment[] = [];
    const characterAssignments: MediaCharacterAssignment[] = [];

    for (let i = 0; i < resolvedTargets.length; i++) {
      const target = resolvedTargets[i];
      const resItem = resp.results[i];
      if (!target || !resItem || resItem.error) continue;

      scannedIds.push(target.mediaId);
      if (resItem.tags?.length) {
        tagAssignments.push({ mediaId: target.mediaId, tags: resItem.tags });
      }
      if (resItem.characters?.length) {
        characterAssignments.push({
          mediaId: target.mediaId,
          characters: resItem.characters,
        });
      }
    }

    let tagsAssigned = 0;
    let charactersLinked = 0;
    const scannedAt = new Date();

    if (scannedIds.length > 0) {
      db.transaction((tx) => {
        tagsAssigned = ZeroShotTaggerService.applyTagsToMediaBatchInTx(
          tx,
          spaceId,
          tagAssignments
        );
        const charRes = ZeroShotTaggerService.syncIllustrationCharactersToPeopleInTx(
          tx,
          spaceId,
          characterAssignments,
          resp.model || "SmilingWolf/wd-vit-tagger-v3"
        );
        charactersLinked = charRes.charactersLinked;

        for (let i = 0; i < scannedIds.length; i += 200) {
          tx.update(mediaItems)
            .set({ mlIllustrationTaggedAt: scannedAt, updatedAt: scannedAt })
            .where(inArray(mediaItems.id, scannedIds.slice(i, i + 200)))
            .run();
        }
      });

      SearchIndexService.syncMediaIds(scannedIds);
      if (tagsAssigned > 0) {
        sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
      }
      if (charactersLinked > 0) {
        sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
      }
      sseManager.broadcast(SseEventType.ML_UPDATED, {
        spaceId,
        scannedIllustration: scannedIds.length,
        tagsAssigned,
        charactersLinked,
      });
    }

    return { scanned: scannedIds.length, tagsAssigned, charactersLinked };
  }

  public static async processAutoTagBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ scanned: number; tagsAssigned: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled || items.length === 0) {
      return { scanned: 0, tagsAssigned: 0 };
    }

    const spaceRow = db
      .select({ mlEnableSemantic: spaces.mlEnableSemantic })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();

    const itemIds = items.map((i) => i.mediaId);
    const cachedEmbeddings = new Map<
      string,
      { model: string; vector: Float32Array }
    >();

    for (let i = 0; i < itemIds.length; i += 200) {
      const rows = db
        .select({
          mediaId: mediaEmbeddings.mediaId,
          model: mediaEmbeddings.model,
          dimensions: mediaEmbeddings.dimensions,
          vectorBlob: mediaEmbeddings.vectorBlob,
        })
        .from(mediaEmbeddings)
        .where(
          and(
            eq(mediaEmbeddings.spaceId, spaceId),
            inArray(mediaEmbeddings.mediaId, itemIds.slice(i, i + 200))
          )
        )
        .all();

      for (const r of rows) {
        if (r.dimensions > 0 && r.vectorBlob.byteLength === r.dimensions * 4) {
          const buf = r.vectorBlob;
          const vec = new Float32Array(
            buf.buffer,
            buf.byteOffset,
            r.dimensions
          );
          cachedEmbeddings.set(r.mediaId, { model: r.model, vector: vec });
        }
      }
    }

    const tagAssignments: MediaTagAssignment[] = [];
    const scannedIds: string[] = [];
    const missingItems: MlEnqueueItem[] = [];

    for (const item of items) {
      const cached = cachedEmbeddings.get(item.mediaId);
      if (!cached) {
        missingItems.push(item);
        continue;
      }
      const predicted = await ZeroShotTaggerService.predictTagsFromVector(
        cached.vector,
        cached.model
      );
      scannedIds.push(item.mediaId);
      if (predicted.length > 0) {
        tagAssignments.push({ mediaId: item.mediaId, tags: predicted });
      }
    }

    if (missingItems.length > 0) {
      const resolvedTargets = await this.resolveReadableImageTargets(missingItems);
      if (resolvedTargets.length > 0) {
        const resp = await MlClientService.embedImages(
          resolvedTargets.map((t) => t.imagePath)
        );
        for (let i = 0; i < resp.embeddings.length; i++) {
          const emb = resp.embeddings[i];
          const target = resolvedTargets[i];
          if (!emb?.vector || !target) continue;

          if (spaceRow?.mlEnableSemantic) {
            VectorSearchService.upsertEmbedding({
              mediaId: target.mediaId,
              spaceId,
              model: resp.model,
              vector: emb.vector,
            });
          }

          const predicted = await ZeroShotTaggerService.predictTagsFromVector(
            emb.vector,
            resp.model
          );
          scannedIds.push(target.mediaId);
          if (predicted.length > 0) {
            tagAssignments.push({ mediaId: target.mediaId, tags: predicted });
          }
        }
      }
    }

    let tagsAssigned = 0;
    const scannedAt = new Date();
    if (scannedIds.length > 0) {
      db.transaction((tx) => {
        tagsAssigned = ZeroShotTaggerService.applyTagsToMediaBatchInTx(
          tx,
          spaceId,
          tagAssignments
        );
        for (let i = 0; i < scannedIds.length; i += 200) {
          tx.update(mediaItems)
            .set({ mlAutoTaggedAt: scannedAt, updatedAt: scannedAt })
            .where(inArray(mediaItems.id, scannedIds.slice(i, i + 200)))
            .run();
        }
      });

      SearchIndexService.syncMediaIds(scannedIds);
      if (tagsAssigned > 0) {
        sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
      }
      sseManager.broadcast(SseEventType.ML_UPDATED, {
        spaceId,
        scannedAutoTags: scannedIds.length,
        tagsAssigned,
      });
    }

    return { scanned: scannedIds.length, tagsAssigned };
  }

  public static async pauseQueue(): Promise<void> {
    cancelMlOfflineRecovery();
    await mlQueue.pause();
  }

  public static async resumeQueue(): Promise<void> {
    cancelMlOfflineRecovery();
    await mlQueue.resume();
  }

  public static isOfflineError(err: unknown): boolean {
    return err instanceof MlOfflineError;
  }

  public static async searchByRegion(
    spaceId: string,
    input: MlSearchByRegionRequest
  ): Promise<MediaTimelineResponse> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      throw new ServiceUnavailableError("ML Engine is disabled in Server Settings");
    }

    const spaceRow = db
      .select({ mlEnableSemantic: spaces.mlEnableSemantic })
      .from(spaces)
      .where(eq(spaces.id, spaceId))
      .get();

    if (!spaceRow?.mlEnableSemantic) {
      throw new BadRequestError("Semantic search is disabled for the active Space");
    }

    const mediaRow = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.id, input.mediaId),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition()
        )
      )
      .get();

    if (!mediaRow) {
      throw new NotFoundError(`Media item ${input.mediaId} not found`);
    }

    const targets = await this.resolveReadableImageTargets(
      [
        {
          mediaId: mediaRow.id,
          sourcePath: mediaRow.absolutePath,
          isVideo: mediaRow.mediaType === MediaType.VIDEO,
        },
      ],
      true
    );

    if (targets.length === 0) {
      throw new BadRequestError("Could not read source image for region search");
    }

    const basePipeline = sharp(targets[0]!.imagePath, { failOn: "none" }).rotate();
    const { data: orientedBuf, info } = await basePipeline.toBuffer({
      resolveWithObject: true,
    });
    const imgW = info.width;
    const imgH = info.height;
    if (!imgW || !imgH) {
      throw new BadRequestError("Invalid source image dimensions");
    }

    const left = Math.max(0, Math.min(imgW - 1, Math.floor(input.crop.x * imgW)));
    const top = Math.max(0, Math.min(imgH - 1, Math.floor(input.crop.y * imgH)));
    const width = Math.max(1, Math.min(imgW - left, Math.round(input.crop.width * imgW)));
    const height = Math.max(1, Math.min(imgH - top, Math.round(input.crop.height * imgH)));

    const cropBuffer = await sharp(orientedBuf, { failOn: "none" })
      .extract({ left, top, width, height })
      .jpeg({ quality: 90 })
      .toBuffer();

    let resp;
    try {
      resp = await MlClientService.embedImageBuffers([cropBuffer]);
    } catch (err) {
      if (err instanceof MlOfflineError) {
        throw new ServiceUnavailableError("ML service is offline");
      }
      throw err;
    }

    const vector = resp.embeddings[0]?.vector;
    if (!vector) {
      throw new BadRequestError("Failed to compute visual embedding for selected region");
    }

    const limit = Math.min(Math.max(input.limit ?? 160, 1), 300);
    const matches = VectorSearchService.searchByVector(spaceId, vector, {
      model: resp.model,
      limit,
      minScore: 0.35,
      excludeMediaId: mediaRow.id,
    });

    return PhotoService.getRankedMatchesTimeline(
      spaceId,
      matches,
      limit,
      input.view ?? MediaTimelineView.LIBRARY,
      "Visually Similar Region"
    );
  }
}
