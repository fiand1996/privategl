import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { and, eq, inArray } from "drizzle-orm";
import {
  DetectionSource,
  MediaTimelineResponse,
  MediaTimelineView,
  MediaType,
  MlSearchByRegionRequest,
  SseEventType,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { mediaFaces } from "../../people/schema/people.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import {
  type MlEnqueueItem,
  resolveReadableImageTargets,
} from "../helper/ml-target.helper.js";
import { mediaEmbeddings } from "../schema/ml.schema.js";
import { FaceClusteringService } from "./face-clustering.service.js";
import { MlClientService, MlOfflineError } from "./ml-client.service.js";
import { VectorSearchService } from "./vector-search.service.js";
import {
  MediaCharacterAssignment,
  MediaTagAssignment,
  ZeroShotTaggerService,
} from "./zero-shot-tagger.service.js";

const log = createScopedLogger("MlBatchProcessorService");

export class MlBatchProcessorService {
  public static async processEmbedBatch(
    spaceId: string,
    items: MlEnqueueItem[]
  ): Promise<{ processed: number }> {
    const settings = await SettingsService.getSettings();
    if (!settings.mlEnabled) {
      return { processed: 0 };
    }

    const resolvedTargets = await resolveReadableImageTargets(items);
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
    const resolvedTargets = await resolveReadableImageTargets(photoItems);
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
    const resolvedTargets = await resolveReadableImageTargets(photoItems, true);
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
    const resolvedTargets = await resolveReadableImageTargets(photoItems);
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
      const resolvedTargets = await resolveReadableImageTargets(missingItems);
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

    const targets = await resolveReadableImageTargets(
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
