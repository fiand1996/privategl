import { rename, stat, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { and, eq, sql } from "drizzle-orm";
import {
  AiEditPreviewInput,
  AiEditPreviewResult,
  EditPhotoInput,
  EditPhotoResult,
  MediaType,
  MediaUpdatedReason,
  type MediaUpdatedSseData,
  PhotoAiEditAction,
  PhotoEditCapabilities,
  PhotoEditSaveMode,
  SseEventType,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { mediaItems } from "../schema/photo.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { PhotoService } from "./photo.service.js";
import { ThumbnailService } from "./thumbnail.service.js";
import { computePerceptualHash } from "../../explore/helper/perceptual-hash.helper.js";
import { SearchIndexService } from "./search-index.service.js";
import { MlClientService, MlOfflineError } from "../../ml/service/ml-client.service.js";
import { ImageEditProviderService } from "./prompt-edit-providers.js";
import {
  computeFileHash,
  generateDeterministicId,
  ScannerService,
} from "../../libraries/service/scanner.service.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("PhotoEditService");

const AI_PREVIEW_TTL_MS = 15 * 60 * 1000;
const AI_PREVIEW_MAX_ENTRIES = 20;
const UPSCALE_MAX_INPUT_DIM = 3072;

interface CachedAiEditPreview {
  token: string;
  spaceId: string;
  mediaId: string;
  action: PhotoAiEditAction;
  buffer: Buffer;
  width: number;
  height: number;
  supportsOverwrite: boolean;
  targetExtension: string;
  createdAt: number;
}

const aiPreviewCache = new Map<string, CachedAiEditPreview>();

import {
  resolveEditedCopyPath,
  applyOutputFormat,
  transformImageBuffer,
  resolveEditableSource,
  pruneAiPreviewCache as pruneCache,
} from "../helper/photo-edit.helper.js";

function pruneAiPreviewCache(): void {
  pruneCache(aiPreviewCache, AI_PREVIEW_TTL_MS, AI_PREVIEW_MAX_ENTRIES);
}

export class PhotoEditService {
  public static async getCapabilities(): Promise<PhotoEditCapabilities> {
    const health = await MlClientService.health();
    return {
      localMlOnline: health.online,
      promptProviders: ImageEditProviderService.listConfiguredPromptProviders(),
    };
  }

  public static async createAiPreview(
    id: string,
    spaceId: string,
    input: AiEditPreviewInput
  ): Promise<AiEditPreviewResult> {
    const { sourceExt, isEditableRaster, sharpInput } = await resolveEditableSource(
      id,
      spaceId
    );

    const prepared = await transformImageBuffer(sharpInput, input.rotate, input.crop, false);
    if (
      input.action === PhotoAiEditAction.UPSCALE &&
      Math.max(prepared.width, prepared.height) > UPSCALE_MAX_INPUT_DIM
    ) {
      throw new BadRequestError(
        `Photo is too large to upscale (${prepared.width}×${prepared.height}). Crop or choose an image up to ${UPSCALE_MAX_INPUT_DIM}px.`
      );
    }

    let outputBuf: Buffer;
    let outputWidth: number;
    let outputHeight: number;
    let modelName: string;

    if (input.action === PhotoAiEditAction.PROMPT_EDIT) {
      const promptText = input.prompt?.trim();
      if (!promptText) {
        throw new BadRequestError("A prompt is required for prompt-based image editing");
      }

      const preparedMeta = await sharp(prepared.buffer, {
        failOn: "none",
        limitInputPixels: false,
      }).metadata();
      const usePng = Boolean(preparedMeta.hasAlpha);
      const providerPipeline = sharp(prepared.buffer, {
        failOn: "none",
        limitInputPixels: false,
      }).resize({
        width: 2048,
        height: 2048,
        fit: "inside",
        withoutEnlargement: true,
      });

      const sendBuf = usePng
        ? await providerPipeline.png().toBuffer()
        : await providerPipeline.jpeg({ quality: 92 }).toBuffer();

      const providerResult = await ImageEditProviderService.editWithProvider(
        input.providerId,
        {
          imageBuffer: sendBuf,
          mimeType: usePng ? "image/png" : "image/jpeg",
          prompt: promptText,
        }
      );

      const normalized = await sharp(providerResult.buffer, {
        failOn: "none",
        limitInputPixels: false,
      })
        .png()
        .toBuffer({ resolveWithObject: true });

      outputBuf = normalized.data;
      outputWidth = normalized.info.width;
      outputHeight = normalized.info.height;
      modelName = providerResult.model;
    } else {
      const inputPng = await sharp(prepared.buffer, {
        failOn: "none",
        limitInputPixels: false,
      })
        .png()
        .toBuffer();

      let mlResult;
      try {
        mlResult =
          input.action === PhotoAiEditAction.REMOVE_BACKGROUND
            ? await MlClientService.removeBackground(inputPng)
            : await MlClientService.upscaleImage(inputPng);
      } catch (err) {
        if (err instanceof MlOfflineError) {
          throw new ServiceUnavailableError(err.message);
        }
        throw new BadRequestError(
          err instanceof Error ? err.message : "ML photo edit failed"
        );
      }

      outputBuf = Buffer.from(mlResult.imageBase64, "base64");
      outputWidth = mlResult.width;
      outputHeight = mlResult.height;
      modelName = mlResult.model;
    }

    if (outputBuf.byteLength === 0) {
      throw new BadRequestError("Image edit service returned an empty image");
    }

    const alphaCapable = sourceExt === ".png" || sourceExt === ".webp";
    const targetExtension =
      input.action === PhotoAiEditAction.REMOVE_BACKGROUND
        ? alphaCapable
          ? sourceExt
          : ".png"
        : input.action === PhotoAiEditAction.PROMPT_EDIT
          ? isEditableRaster && sourceExt !== ".gif"
            ? sourceExt
            : ".png"
          : isEditableRaster
            ? sourceExt
            : sourceExt === ".bmp"
              ? ".png"
              : ".jpg";
    const supportsOverwrite =
      input.action === PhotoAiEditAction.REMOVE_BACKGROUND
        ? alphaCapable
        : input.action === PhotoAiEditAction.PROMPT_EDIT
          ? false
          : isEditableRaster;

    pruneAiPreviewCache();
    const previewToken = randomUUID();
    aiPreviewCache.set(previewToken, {
      token: previewToken,
      spaceId,
      mediaId: id,
      action: input.action,
      buffer: outputBuf,
      width: outputWidth,
      height: outputHeight,
      supportsOverwrite,
      targetExtension,
      createdAt: Date.now(),
    });

    log.info(
      {
        id,
        action: input.action,
        model: modelName,
        width: outputWidth,
        height: outputHeight,
      },
      "Generated AI edit preview"
    );

    return {
      previewToken,
      action: input.action,
      width: outputWidth,
      height: outputHeight,
      supportsOverwrite,
      targetExtension,
      model: modelName,
    };
  }

  public static getAiPreviewBuffer(
    id: string,
    spaceId: string,
    token: string
  ): Buffer {
    pruneAiPreviewCache();
    const cached = aiPreviewCache.get(token);
    if (!cached || cached.spaceId !== spaceId || cached.mediaId !== id) {
      throw new NotFoundError("AI edit preview expired or not found");
    }
    return cached.buffer;
  }

  public static async editPhoto(
    id: string,
    spaceId: string,
    input: EditPhotoInput
  ): Promise<EditPhotoResult> {
    const { row, library, sourceExt, isEditableRaster, sharpInput } =
      await resolveEditableSource(id, spaceId);

    let cachedPreview: CachedAiEditPreview | undefined;
    if (input.aiPreviewToken) {
      pruneAiPreviewCache();
      const found = aiPreviewCache.get(input.aiPreviewToken);
      if (!found || found.spaceId !== spaceId || found.mediaId !== id) {
        throw new BadRequestError("AI edit preview expired; please run the AI edit again");
      }
      cachedPreview = found;
    }

    const canOverwrite = cachedPreview
      ? cachedPreview.supportsOverwrite
      : isEditableRaster;

    if (!canOverwrite && input.mode === PhotoEditSaveMode.OVERWRITE) {
      throw new BadRequestError(
        cachedPreview
          ? "This AI edit outputs transparency and must be saved as a copy"
          : "Camera RAW and BMP files cannot be overwritten directly; use Save as Copy instead"
      );
    }

    const targetExt = cachedPreview
      ? cachedPreview.targetExtension
      : isEditableRaster
        ? sourceExt
        : sourceExt === ".bmp"
          ? ".png"
          : ".jpg";
    const isAnimatedGif = !cachedPreview && targetExt === ".gif";

    const transformed = await transformImageBuffer(
      cachedPreview ? cachedPreview.buffer : sharpInput,
      input.rotate,
      input.crop,
      isAnimatedGif
    );
    const outputWidth = transformed.width;
    const outputHeight = transformed.height;

    let finalPipeline = sharp(transformed.buffer, {
      failOn: "none",
      limitInputPixels: false,
      animated: isAnimatedGif,
    });

    // Preserve EXIF/IPTC metadata while resetting orientation tag to 1 (pixels are upright)
    finalPipeline = isAnimatedGif
      ? finalPipeline.withMetadata()
      : finalPipeline.withMetadata({ orientation: 1 });
    finalPipeline = applyOutputFormat(finalPipeline, targetExt);

    const targetDir = dirname(row.absolutePath);
    const tempPath = join(targetDir, `.tmp-edit-${randomUUID()}${targetExt}`);

    try {
      await finalPipeline.toFile(tempPath);

      if (input.mode === PhotoEditSaveMode.OVERWRITE) {
        await rename(tempPath, row.absolutePath);

        const fileStat = await stat(row.absolutePath);
        const newHash = await computeFileHash(row.absolutePath);
        const aspectRatio =
          outputHeight > 0 ? Number((outputWidth / outputHeight).toFixed(4)) : row.aspectRatio;
        const now = new Date();

        await ThumbnailService.deleteThumbnails(row.id);
        const hasThumb = await ThumbnailService.generateThumbnails(
          row.id,
          row.absolutePath,
          ["small", "medium"],
          false
        );

        const nextPerceptualHash = hasThumb
          ? await computePerceptualHash(ThumbnailService.getThumbnailPath(row.id, "medium"))
          : await computePerceptualHash(row.absolutePath);

        const nextIsSphere360 =
          row.isSphere360 &&
          aspectRatio !== null &&
          aspectRatio >= 1.9 &&
          aspectRatio <= 2.1;

        db.update(mediaItems)
          .set({
            width: outputWidth,
            height: outputHeight,
            aspectRatio,
            sizeBytes: fileStat.size,
            fileModifiedAt: fileStat.mtime,
            hash: newHash,
            perceptualHash: nextPerceptualHash,
            orientation: 1,
            isSphere360: nextIsSphere360,
            hasThumbnail: hasThumb,
            updatedAt: now,
          })
          .where(and(eq(mediaItems.id, row.id), eq(mediaItems.spaceId, spaceId)))
          .run();

        sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
          id: row.id,
          mediaIds: [row.id],
          spaceId,
          reasons: [MediaUpdatedReason.EDIT],
        });

        log.info(
          { id: row.id, mode: input.mode, width: outputWidth, height: outputHeight },
          "Photo edited (overwrite)"
        );

        const updatedItem = await PhotoService.getById(row.id, spaceId);
        if (cachedPreview) {
          aiPreviewCache.delete(cachedPreview.token);
        }
        return {
          mode: PhotoEditSaveMode.OVERWRITE,
          item: updatedItem,
        };
      }

      // Save as Copy mode
      const { destPath, finalFilename } = resolveEditedCopyPath(
        targetDir,
        row.filename,
        targetExt
      );
      await rename(tempPath, destPath);

      const fileStat = await stat(destPath);
      const rootDir = resolve(library.path);
      const relPath = relative(rootDir, destPath);
      const newId = generateDeterministicId(library.id, relPath);

      const record = await ScannerService.buildMediaRecord(
        newId,
        spaceId,
        library.id,
        destPath,
        row.directoryPath,
        finalFilename,
        relPath,
        MediaType.PHOTO,
        targetExt,
        fileStat
      );

      // Keep capture date aligned with source if EXIF didn't carry a capture timestamp
      if (row.takenAt) {
        record.takenAt = row.takenAt;
      }
      record.width = outputWidth;
      record.height = outputHeight;
      record.aspectRatio =
        outputHeight > 0 ? Number((outputWidth / outputHeight).toFixed(4)) : record.aspectRatio;
      record.orientation = 1;

      const hasThumb = await ThumbnailService.generateThumbnails(
        newId,
        destPath,
        ["small", "medium"],
        false
      );
      record.hasThumbnail = hasThumb;

      db.transaction((tx) => {
        tx.insert(mediaItems)
          .values(record)
          .onConflictDoUpdate({
            target: mediaItems.id,
            set: {
              ...ScannerService.buildConflictUpdateSet(record),
              hasThumbnail: hasThumb,
            },
          })
          .run();

        const count =
          tx
            .select({ count: sql<number>`count(*)` })
            .from(mediaItems)
            .where(eq(mediaItems.libraryId, library.id))
            .get()?.count ?? 0;

        tx.update(libraries)
          .set({ itemCount: count, updatedAt: new Date() })
          .where(eq(libraries.id, library.id))
          .run();
      });
      SearchIndexService.syncMediaIds([newId]);

      await ScannerService.syncDirectoryAlbums(
        library.id,
        spaceId,
        rootDir,
        new Set([row.directoryPath])
      );

      sseManager.broadcast(SseEventType.MEDIA_SCANNED, {
        id: newId,
        libraryId: library.id,
        spaceId,
      });

      log.info(
        { sourceId: row.id, newId, filename: finalFilename, width: outputWidth, height: outputHeight },
        "Photo edited (saved as copy)"
      );

      const createdItem = await PhotoService.getById(newId, spaceId);
      if (cachedPreview) {
        aiPreviewCache.delete(cachedPreview.token);
      }
      return {
        mode: PhotoEditSaveMode.COPY,
        item: createdItem,
      };
    } catch (err) {
      await unlink(tempPath).catch(() => undefined);
      throw err;
    }
  }
}
