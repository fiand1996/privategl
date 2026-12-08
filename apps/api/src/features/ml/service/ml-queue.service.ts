import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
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
import {
  cancelMlOfflineRecovery,
  ML_CONTINUE_WAVE_JOB,
  setMlQueueManuallyPaused,
  type MlContinueWaveJobData,
  type MlWaveCursors,
} from "../workers/ml.worker.js";
import { MlClientService, MlOfflineError } from "./ml-client.service.js";
import { VectorSearchService } from "./vector-search.service.js";

const log = createScopedLogger("MlQueueService");

type MlHealthSnapshot = Awaited<ReturnType<typeof MlClientService.health>>;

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
  skippedDisabled: boolean,
  extras?: Partial<
    Pick<
      MlTriggerIndexResponse,
      "skippedOffline" | "alreadyRunning" | "hasMore" | "waveSize"
    >
  >
): MlTriggerIndexResponse {
  return {
    queuedCount: 0,
    facesQueuedCount: 0,
    ocrQueuedCount: 0,
    illustrationTaggedQueuedCount: 0,
    autoTagsQueuedCount: 0,
    alreadyIndexedCount,
    skippedDisabled,
    ...extras,
  };
}

async function ensureQueueResumedForTrigger(): Promise<void> {
  setMlQueueManuallyPaused(false);
  cancelMlOfflineRecovery();
  try {
    if (await mlQueue.isPaused()) {
      await mlQueue.resume();
    }
  } catch {}
}

function isSpaceWaveRunJob(
  job: { name?: string; data?: unknown } | undefined,
  spaceId: string
): boolean {
  const data = job?.data as { spaceId?: string; runId?: string } | undefined;
  if (!data || data.spaceId !== spaceId) return false;
  return job?.name === ML_CONTINUE_WAVE_JOB || Boolean(data.runId);
}

const QUEUE_SCAN_PAGE_SIZE = 500;

export class MlQueueService {
  private static readonly latestRunBySpace = new Map<string, string>();
  private static readonly inFlightTriggers = new Set<string>();

  private static countAlreadyIndexed(
    spaceId: string,
    activeEmbeddingModel: string | null
  ): number {
    return (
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
        .get()?.count ?? 0
    );
  }

  private static async hasActiveSpaceIndexing(spaceId: string): Promise<boolean> {
    try {
      // Check small in-flight sets first before paginating the waiting list
      const inFlightJobs = await mlQueue.getJobs(["active", "delayed"], 0, -1);
      if (inFlightJobs.some((job) => isSpaceWaveRunJob(job, spaceId))) {
        return true;
      }

      for (let start = 0; ; start += QUEUE_SCAN_PAGE_SIZE) {
        const waitingPage = await mlQueue.getJobs(
          ["waiting"],
          start,
          start + QUEUE_SCAN_PAGE_SIZE - 1,
          true
        );
        if (waitingPage.some((job) => isSpaceWaveRunJob(job, spaceId))) {
          return true;
        }
        if (waitingPage.length < QUEUE_SCAN_PAGE_SIZE) {
          break;
        }
      }
      return false;
    } catch (err) {
      log.warn({ spaceId, err }, "Failed to inspect existing ML queue jobs");
      return false;
    }
  }

  private static async cancelSpaceRunJobs(spaceId: string): Promise<void> {
    try {
      const jobs = await mlQueue.getJobs(["waiting", "delayed"], 0, -1);
      for (const job of jobs) {
        if (!isSpaceWaveRunJob(job, spaceId)) continue;
        try {
          await job.remove();
        } catch {
          // Job may have moved to active/completed concurrently
        }
      }
    } catch (err) {
      log.warn({ spaceId, err }, "Failed to cancel prior Space ML run jobs");
    }
  }

  public static async getStatus(
    spaceId: string,
    forceRefresh = false
  ): Promise<MlEngineStatusResponse> {
    const settings = await SettingsService.getSettings();
    const [health, fallbackHealth] = settings.mlEnabled
      ? await Promise.all([
          MlClientService.health(forceRefresh),
          MlClientService.fallbackHealth(forceRefresh),
        ])
      : [
          {
            online: false,
            device: null,
            gpuName: null,
            vramAllocatedMb: null,
            vramTotalMb: null,
            model: null,
            modelLoaded: false,
            models: null,
          },
          {
            configured: Boolean(CONFIG.ML_TEXT_FALLBACK_URL),
            serviceUrl: CONFIG.ML_TEXT_FALLBACK_URL || null,
            online: false,
            device: null,
            model: null,
            modelLoaded: false,
            dimensions: null,
          },
        ];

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

    const spaceEmbeddingModelRow =
      fallbackHealth.configured
        ? db
            .select({ model: mediaEmbeddings.model })
            .from(mediaEmbeddings)
            .innerJoin(mediaItems, eq(mediaEmbeddings.mediaId, mediaItems.id))
            .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
            .groupBy(mediaEmbeddings.model)
            .orderBy(sql`count(*) DESC`)
            .limit(1)
            .get()
        : undefined;
    const spaceEmbeddingModel = spaceEmbeddingModelRow?.model ?? null;
    const fallbackCompatibleWithSpace =
      !spaceEmbeddingModel ||
      !fallbackHealth.model ||
      fallbackHealth.model === spaceEmbeddingModel;
    const fallbackActive =
      settings.mlEnabled &&
      !health.online &&
      fallbackHealth.online &&
      fallbackCompatibleWithSpace;
    const semanticSearchAvailable =
      settings.mlEnabled &&
      (health.online || (fallbackHealth.online && fallbackCompatibleWithSpace));

    const activeEmbeddingModel =
      health.online && health.model
        ? health.model
        : fallbackActive && fallbackHealth.model
          ? fallbackHealth.model
          : null;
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
      semanticSearchAvailable,
      textFallback: {
        configured: fallbackHealth.configured,
        serviceUrl: fallbackHealth.serviceUrl,
        online: fallbackHealth.online,
        device: fallbackHealth.device,
        model: fallbackHealth.model,
        modelLoaded: fallbackHealth.modelLoaded,
        active: fallbackActive,
        compatibleWithSpace: fallbackCompatibleWithSpace,
      },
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
    limit = CONFIG.ML_INDEX_WAVE_SIZE
  ): Promise<MlTriggerIndexResponse> {
    const waveSize = Math.max(1, Math.floor(limit || CONFIG.ML_INDEX_WAVE_SIZE));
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

    if (
      !settings.mlEnabled ||
      (!space?.mlEnableSemantic &&
        !space?.mlEnableFaces &&
        !space?.mlEnableOcr &&
        !space?.mlEnableIllustrationTagger &&
        !space?.mlEnableAutoTags)
    ) {
      const alreadyIndexedCount = this.countAlreadyIndexed(spaceId, null);
      return emptyTriggerResponse(alreadyIndexedCount, true, { waveSize });
    }

    if (this.inFlightTriggers.has(spaceId)) {
      const alreadyIndexedCount = this.countAlreadyIndexed(spaceId, null);
      return emptyTriggerResponse(alreadyIndexedCount, false, {
        alreadyRunning: true,
        waveSize,
      });
    }

    this.inFlightTriggers.add(spaceId);
    try {
      const health = await MlClientService.health(true);
      const activeEmbeddingModel =
        health.online && health.model ? health.model : null;
      const alreadyIndexedCount = this.countAlreadyIndexed(
        spaceId,
        activeEmbeddingModel
      );

      if (!health.online) {
        return emptyTriggerResponse(alreadyIndexedCount, false, {
          skippedOffline: true,
          waveSize,
        });
      }

      if (await this.hasActiveSpaceIndexing(spaceId)) {
        // If previously auto-paused while offline, resume the existing queued wave instead of duplicating jobs
        await ensureQueueResumedForTrigger();
        return emptyTriggerResponse(alreadyIndexedCount, false, {
          alreadyRunning: true,
          waveSize,
        });
      }

      const runId = randomUUID();
      this.latestRunBySpace.set(spaceId, runId);
      return await this.enqueueWave(spaceId, {
        runId,
        wave: 1,
        waveSize,
        cursors: {},
        isContinuation: false,
        precheckedHealth: health,
        alreadyIndexedCount,
      });
    } finally {
      this.inFlightTriggers.delete(spaceId);
    }
  }

  public static async continueSpacePendingWave(
    data: MlContinueWaveJobData
  ): Promise<void> {
    const { spaceId, runId, wave, cursors } = data;
    if (!spaceId || !runId) return;

    const currentRunId = this.latestRunBySpace.get(spaceId);
    if (currentRunId && currentRunId !== runId) {
      log.info(
        { spaceId, runId, currentRunId, wave },
        "Skipping superseded ML wave continuation job"
      );
      return;
    }
    if (!currentRunId) {
      // Adopt runId if the API process restarted while continuation was already queued in Redis
      this.latestRunBySpace.set(spaceId, runId);
    }

    const waveSize = Math.max(
      1,
      Math.floor(data.waveSize || CONFIG.ML_INDEX_WAVE_SIZE)
    );
    await this.enqueueWave(spaceId, {
      runId,
      wave: Math.max(1, Math.floor(wave || 1)),
      waveSize,
      cursors: cursors ?? {},
      isContinuation: true,
    });
  }

  private static async enqueueWave(
    spaceId: string,
    options: {
      runId: string;
      wave: number;
      waveSize: number;
      cursors: MlWaveCursors;
      isContinuation: boolean;
      precheckedHealth?: MlHealthSnapshot;
      alreadyIndexedCount?: number;
    }
  ): Promise<MlTriggerIndexResponse> {
    const { runId, wave, waveSize, cursors, isContinuation } = options;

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

    if (
      !settings.mlEnabled ||
      (!space?.mlEnableSemantic &&
        !space?.mlEnableFaces &&
        !space?.mlEnableOcr &&
        !space?.mlEnableIllustrationTagger &&
        !space?.mlEnableAutoTags)
    ) {
      const alreadyIndexedCount =
        options.alreadyIndexedCount ?? this.countAlreadyIndexed(spaceId, null);
      return emptyTriggerResponse(alreadyIndexedCount, true, {
        hasMore: false,
        waveSize,
      });
    }

    const health = options.precheckedHealth ?? (await MlClientService.health(true));
    const activeEmbeddingModel =
      health.online && health.model ? health.model : null;
    const alreadyIndexedCount =
      options.alreadyIndexedCount ??
      (isContinuation
        ? 0
        : this.countAlreadyIndexed(spaceId, activeEmbeddingModel));

    if (!health.online) {
      if (isContinuation) {
        throw new MlOfflineError(
          "ML service is offline; pausing space ML wave continuation"
        );
      }
      return emptyTriggerResponse(alreadyIndexedCount, false, {
        skippedOffline: true,
        hasMore: false,
        waveSize,
      });
    }

    const computeNextCursor = <T extends { mediaId: string }>(
      rows: T[],
      prevCursor: string | null | undefined,
      moduleName: string
    ): { page: T[]; nextCursor: string | null } => {
      const hasMore = rows.length > waveSize;
      const page = hasMore ? rows.slice(0, waveSize) : rows;
      if (!hasMore || page.length === 0) {
        return { page, nextCursor: null };
      }
      const lastId = page[page.length - 1].mediaId;
      if (typeof prevCursor === "string" && lastId <= prevCursor) {
        log.error(
          { spaceId, runId, wave, moduleName, prevCursor, lastId },
          "Non-monotonic cursor detected during ML wave pagination; stopping module cursor"
        );
        return { page, nextCursor: null };
      }
      return { page, nextCursor: lastId };
    };

    const queryLimit = waveSize + 1;

    const rawSemantic =
      space.mlEnableSemantic && cursors.semantic !== null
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
                typeof cursors.semantic === "string" && cursors.semantic.length > 0
                  ? gt(mediaItems.id, cursors.semantic)
                  : undefined,
                activeEmbeddingModel
                  ? sql`NOT EXISTS (SELECT 1 FROM ${mediaEmbeddings} e WHERE e.media_id = ${mediaItems.id} AND e.model = ${activeEmbeddingModel})`
                  : sql`NOT EXISTS (SELECT 1 FROM ${mediaEmbeddings} e WHERE e.media_id = ${mediaItems.id})`
              )
            )
            .orderBy(asc(mediaItems.id))
            .limit(queryLimit)
            .all()
        : [];
    const semanticResult = computeNextCursor(
      rawSemantic,
      cursors.semantic,
      "semantic"
    );
    const pendingSemantic = semanticResult.page;

    const queryPendingPhotos = (
      column:
        | typeof mediaItems.mlFacesScannedAt
        | typeof mediaItems.mlOcrScannedAt
        | typeof mediaItems.mlIllustrationTaggedAt,
      afterId: string | null | undefined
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
            isNull(column),
            typeof afterId === "string" && afterId.length > 0
              ? gt(mediaItems.id, afterId)
              : undefined
          )
        )
        .orderBy(asc(mediaItems.id))
        .limit(queryLimit)
        .all();

    const rawFaces =
      space.mlEnableFaces && cursors.faces !== null
        ? queryPendingPhotos(mediaItems.mlFacesScannedAt, cursors.faces)
        : [];
    const facesResult = computeNextCursor(rawFaces, cursors.faces, "faces");
    const pendingFaces = facesResult.page;

    const rawOcr =
      space.mlEnableOcr && cursors.ocr !== null
        ? queryPendingPhotos(mediaItems.mlOcrScannedAt, cursors.ocr)
        : [];
    const ocrResult = computeNextCursor(rawOcr, cursors.ocr, "ocr");
    const pendingOcr = ocrResult.page;

    const rawIllustration =
      space.mlEnableIllustrationTagger && cursors.illustration !== null
        ? queryPendingPhotos(
            mediaItems.mlIllustrationTaggedAt,
            cursors.illustration
          )
        : [];
    const illustrationResult = computeNextCursor(
      rawIllustration,
      cursors.illustration,
      "illustration"
    );
    const pendingIllustration = illustrationResult.page;

    const pendingSemanticIdSet = new Set(pendingSemantic.map((r) => r.mediaId));
    const rawAutoTags =
      space.mlEnableAutoTags && cursors.autoTags !== null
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
                isNull(mediaItems.mlAutoTaggedAt),
                typeof cursors.autoTags === "string" && cursors.autoTags.length > 0
                  ? gt(mediaItems.id, cursors.autoTags)
                  : undefined
              )
            )
            .orderBy(asc(mediaItems.id))
            .limit(queryLimit)
            .all()
        : [];
    // Advance autoTags cursor before filtering out semantic-covered IDs so pagination never stalls
    const autoTagsResult = computeNextCursor(
      rawAutoTags,
      cursors.autoTags,
      "autoTags"
    );
    const pendingAutoTags = autoTagsResult.page.filter(
      (r) => !pendingSemanticIdSet.has(r.mediaId)
    );

    const nextCursors: MlWaveCursors = {
      semantic: semanticResult.nextCursor,
      faces: facesResult.nextCursor,
      ocr: ocrResult.nextCursor,
      illustration: illustrationResult.nextCursor,
      autoTags: autoTagsResult.nextCursor,
    };

    const hasMore = Boolean(
      nextCursors.semantic ||
        nextCursors.faces ||
        nextCursors.ocr ||
        nextCursors.illustration ||
        nextCursors.autoTags
    );

    const totalQueuedInWave =
      pendingSemantic.length +
      pendingFaces.length +
      pendingOcr.length +
      pendingIllustration.length +
      pendingAutoTags.length;

    if (totalQueuedInWave === 0 && !hasMore) {
      return emptyTriggerResponse(alreadyIndexedCount, false, {
        hasMore: false,
        waveSize,
      });
    }

    if (!isContinuation) {
      // Resume queue automatically on explicit user index action if previously auto-paused while offline
      await ensureQueueResumedForTrigger();
    }

    if (pendingSemantic.length > 0) {
      await this.addChunkedJobs(
        "ml-embed-batch",
        spaceId,
        pendingSemantic.map((r) => ({
          mediaId: r.mediaId,
          sourcePath: r.sourcePath,
          isVideo: r.mediaType === MediaType.VIDEO,
        })),
        runId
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
        })),
        runId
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
        })),
        runId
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
        })),
        runId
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
        })),
        runId
      );
    }

    if (this.latestRunBySpace.get(spaceId) !== runId) {
      log.info(
        { spaceId, runId, wave },
        "ML indexing run was superseded while queueing wave; skipping continuation"
      );
    } else if (hasMore) {
      const nextWave = wave + 1;
      await mlQueue.add(
        ML_CONTINUE_WAVE_JOB,
        {
          spaceId,
          runId,
          wave: nextWave,
          waveSize,
          cursors: nextCursors,
        } satisfies MlContinueWaveJobData,
        {
          jobId: `ml-continue-${spaceId}-${runId}-${nextWave}`,
        }
      );
      log.info(
        {
          spaceId,
          runId,
          wave,
          nextWave,
          waveSize,
          queuedCount: pendingSemantic.length,
          facesQueuedCount: pendingFaces.length,
          ocrQueuedCount: pendingOcr.length,
          illustrationTaggedQueuedCount: pendingIllustration.length,
          autoTagsQueuedCount: pendingAutoTags.length,
        },
        "Queued ML indexing wave with continuation scheduled"
      );
    } else {
      log.info(
        {
          spaceId,
          runId,
          wave,
          waveSize,
          queuedCount: pendingSemantic.length,
          facesQueuedCount: pendingFaces.length,
          ocrQueuedCount: pendingOcr.length,
          illustrationTaggedQueuedCount: pendingIllustration.length,
          autoTagsQueuedCount: pendingAutoTags.length,
        },
        "Queued final ML indexing wave for Space"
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
      hasMore,
      waveSize,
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

    const health = await MlClientService.health(true);
    if (!health.online) {
      return emptyTriggerResponse(0, false, { skippedOffline: true });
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

    const waveSize = CONFIG.ML_INDEX_WAVE_SIZE;
    if (this.inFlightTriggers.has(spaceId)) {
      return emptyTriggerResponse(0, false, { alreadyRunning: true, waveSize });
    }

    this.inFlightTriggers.add(spaceId);
    const runId = randomUUID();
    this.latestRunBySpace.set(spaceId, runId);
    try {
      await this.cancelSpaceRunJobs(spaceId);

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

      return await this.enqueueWave(spaceId, {
        runId,
        wave: 1,
        waveSize,
        cursors: {},
        isContinuation: false,
        precheckedHealth: health,
        alreadyIndexedCount: 0,
      });
    } finally {
      this.inFlightTriggers.delete(spaceId);
    }
  }

  private static async addChunkedJobs(
    jobName: MlBatchJobName,
    spaceId: string,
    items: MlEnqueueItem[],
    runId?: string
  ): Promise<void> {
    const batchSize = Math.max(
      1,
      Math.round(BATCH_SIZE_BY_JOB[jobName] * CONFIG.ML_BATCH_SCALE)
    );
    const bulk: {
      name: string;
      data: { spaceId: string; items: MlEnqueueItem[]; runId?: string };
    }[] = [];

    for (let i = 0; i < items.length; i += batchSize) {
      bulk.push({
        name: jobName,
        data: {
          spaceId,
          items: items.slice(i, i + batchSize),
          ...(runId ? { runId } : {}),
        },
      });
    }

    for (let i = 0; i < bulk.length; i += 200) {
      await mlQueue.addBulk(bulk.slice(i, i + 200));
    }
  }

  public static async pauseQueue(): Promise<void> {
    setMlQueueManuallyPaused(true);
    await mlQueue.pause();
  }

  public static async resumeQueue(): Promise<void> {
    setMlQueueManuallyPaused(false);
    cancelMlOfflineRecovery();
    await mlQueue.resume();
  }
}
