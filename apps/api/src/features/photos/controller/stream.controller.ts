import type { Request, Response, NextFunction } from "express";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { and, eq } from "drizzle-orm";
import exifr from "exifr";
import sharp from "sharp";
import { RAW_EXTENSIONS } from "../../../common/constants/media.constants.js";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { db } from "../../../common/db/index.js";
import { mediaItems } from "../schema/photo.schema.js";
import { ThumbnailService, isValidThumbnailSize } from "../service/thumbnail.service.js";
import { VideoThumbnailService } from "../service/video-thumbnail.service.js";
import { VideoTranscodeService } from "../service/video-transcode.service.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { withTimeout } from "../../../common/utils/async.utils.js";

const log = createScopedLogger("StreamController");
const NON_WEB_RASTER_EXTENSIONS = new Set([".heic", ".heif", ".tif", ".tiff"]);

export class StreamController {
  public static async streamFile(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const isDownload = req.query.download === "1" || req.query.original === "1";

      const media = db
        .select({
          id: mediaItems.id,
          absolutePath: mediaItems.absolutePath,
          mediaType: mediaItems.mediaType,
          mimeType: mediaItems.mimeType,
          width: mediaItems.width,
          height: mediaItems.height,
          aspectRatio: mediaItems.aspectRatio,
          durationSeconds: mediaItems.durationSeconds,
          metadataJson: mediaItems.metadataJson,
          filename: mediaItems.filename,
        })
        .from(mediaItems)
        .where(and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)))
        .get();

      if (!media) {
        throw new NotFoundError("Media file not found on disk");
      }

      let servePath = media.absolutePath;
      let serveMimeType = media.mimeType;
      let stats: Awaited<ReturnType<typeof stat>>;
      try {
        stats = await stat(media.absolutePath);
      } catch {
        throw new NotFoundError("Media file not found on disk");
      }

      // For browser video playback, automatically serve a cached H.264/AAC MP4 proxy
      // when the original codec or container isn't reliably web-compatible (e.g., HEVC, MKV, AVI, 10-bit MOV).
      if (media.mediaType === "video" && !isDownload) {
        let probe = VideoTranscodeService.parseStoredVideoProbe(media.metadataJson);
        if (!probe && VideoThumbnailService.getFfprobePath()) {
          probe = await VideoThumbnailService.probeVideo(media.absolutePath, 4000);
          if (probe) {
            const nextWidth = probe.width ?? media.width;
            const nextHeight = probe.height ?? media.height;
            const nextAspect =
              nextWidth && nextHeight && nextHeight > 0
                ? Number((nextWidth / nextHeight).toFixed(4))
                : media.aspectRatio;
            db.update(mediaItems)
              .set({
                width: nextWidth,
                height: nextHeight,
                aspectRatio: nextAspect,
                durationSeconds: probe.durationSeconds ?? media.durationSeconds,
                metadataJson: JSON.stringify({
                  videoCodec: probe.videoCodec,
                  audioCodec: probe.audioCodec,
                  pixFmt: probe.pixFmt,
                  formatName: probe.formatName,
                }),
                updatedAt: new Date(),
              })
              .where(eq(mediaItems.id, media.id))
              .run();
          }
        }

        const isCompatible = VideoTranscodeService.isBrowserCompatibleVideo({
          filePath: media.absolutePath,
          videoCodec: probe?.videoCodec,
          audioCodec: probe?.audioCodec,
          pixFmt: probe?.pixFmt,
        });

        if (!isCompatible) {
          const transcodedPath = await VideoTranscodeService.getOrTranscode(
            media.id,
            media.absolutePath
          );
          if (transcodedPath) {
            try {
              stats = await stat(transcodedPath);
              servePath = transcodedPath;
              serveMimeType = "video/mp4";
            } catch {
              // Fall back to original file stats if transcoded proxy is unavailable
            }
          }
        }
      }

      const rawMaxWidth =
        typeof req.query.maxWidth === "string" ? Number(req.query.maxWidth) : NaN;
      const requestedMaxWidth =
        !isDownload &&
        media.mediaType === "photo" &&
        Number.isFinite(rawMaxWidth) &&
        rawMaxWidth >= 1024
          ? Math.min(8192, Math.floor(rawMaxWidth))
          : null;

      if (requestedMaxWidth !== null) {
        const ext = extname(media.absolutePath).toLowerCase();
        const isRaw = RAW_EXTENSIONS.has(ext);
        const needsWebFormat = isRaw || NON_WEB_RASTER_EXTENSIONS.has(ext);
        const exceedsMaxDim =
          media.width === null ||
          media.height === null ||
          media.width > requestedMaxWidth ||
          media.height > requestedMaxWidth;

        if (needsWebFormat || exceedsMaxDim) {
          const etag = `"${stats.size}-${Math.floor(stats.mtimeMs)}-mw${requestedMaxWidth}"`;
          const hasCacheVersion = Boolean(
            typeof req.query.v === "string" ? req.query.v.trim() : req.query.v
          );
          if (!hasCacheVersion && req.headers["if-none-match"] === etag) {
            res.status(304).end();
            return;
          }

          let sourceInput: string | Buffer = media.absolutePath;
          if (isRaw) {
            const thumbBuf = await withTimeout(
              exifr.thumbnail(media.absolutePath),
              3000,
              undefined
            ).catch(() => undefined);
            if (thumbBuf && thumbBuf.byteLength > 0) {
              sourceInput = Buffer.from(thumbBuf);
            }
          }

          try {
            const resizedBuf = await sharp(sourceInput, {
              failOn: "none",
              limitInputPixels: false,
            })
              .rotate()
              .resize({
                width: requestedMaxWidth,
                height: requestedMaxWidth,
                fit: "inside",
                withoutEnlargement: true,
              })
              .webp({ quality: 90 })
              .toBuffer();

            res.writeHead(200, {
              "Content-Type": "image/webp",
              "Content-Length": resizedBuf.byteLength,
              ETag: etag,
              "Cache-Control": hasCacheVersion
                ? "public, max-age=31536000, immutable"
                : "private, max-age=60, must-revalidate",
            });
            res.end(resizedBuf);
            return;
          } catch (resizeErr) {
            log.warn(
              { err: resizeErr, id: media.id, requestedMaxWidth },
              "Failed generating WebGL-bounded photo stream; falling back to original file"
            );
          }
        }
      }

      const fileSize = stats.size;
      const range = req.headers.range;

      if (isDownload) {
        res.setHeader(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(media.filename)}`
        );
      }

      if (range) {
        const parts = range.replace(/bytes=/, "").split("-");
        const start = parts[0] ? parseInt(parts[0], 10) : 0;
        const parsedEnd = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
        const end = Math.min(
          Number.isFinite(parsedEnd) ? parsedEnd : fileSize - 1,
          fileSize - 1
        );

        if (!Number.isFinite(start) || start < 0 || start >= fileSize || start > end) {
          res.status(416).setHeader("Content-Range", `bytes */${fileSize}`).end();
          return;
        }

        const chunksize = end - start + 1;
        const fileStream = createReadStream(servePath, { start, end });
        res.on("close", () => fileStream.destroy());

        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": chunksize,
          "Content-Type": serveMimeType,
        });

        fileStream.pipe(res);
      } else {
        const fileStream = createReadStream(servePath);
        res.on("close", () => fileStream.destroy());

        res.writeHead(200, {
          "Content-Length": fileSize,
          "Content-Type": serveMimeType,
          "Accept-Ranges": "bytes",
        });

        fileStream.pipe(res);
      }
    } catch (err) {
      log.error({ err, id: req.params.id }, "Error streaming media file");
      next(err);
    }
  }

  public static async serveThumbnail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const rawSize = typeof req.query.size === "string" ? req.query.size.trim() : "";
      if (rawSize && !isValidThumbnailSize(rawSize)) {
        throw new BadRequestError("Invalid thumbnail size. Expected small, medium, or large");
      }
      const size = rawSize && isValidThumbnailSize(rawSize) ? rawSize : "medium";

      const media = db
        .select({
          id: mediaItems.id,
          absolutePath: mediaItems.absolutePath,
          mediaType: mediaItems.mediaType,
          mimeType: mediaItems.mimeType,
        })
        .from(mediaItems)
        .where(and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)))
        .get();
      if (!media) {
        throw new NotFoundError("Media item not found");
      }
      let sourceSize = 0;
      try {
        const sourceStat = await stat(media.absolutePath);
        sourceSize = sourceStat.size;
      } catch {
        throw new NotFoundError("Media item not found");
      }

      const isVideo = media.mediaType === "video";
      const canGenerate =
        sourceSize > 0 && (!isVideo || VideoThumbnailService.isAvailable());
      const thumbPath = canGenerate
        ? await ThumbnailService.getOrGenerateThumbnail(
            id,
            media.absolutePath,
            size,
            isVideo
          )
        : null;

      let thumbStat: Awaited<ReturnType<typeof stat>> | null = null;
      if (thumbPath) {
        try {
          const st = await stat(thumbPath);
          if (st.size > 0) thumbStat = st;
        } catch {
          thumbStat = null;
        }
      }

      if (!thumbPath || !thumbStat) {
        if (media.mediaType === "photo") {
          res.setHeader("Content-Type", media.mimeType);
          const stream = createReadStream(media.absolutePath);
          res.on("close", () => stream.destroy());
          stream.pipe(res);
          return;
        }
        throw new NotFoundError("Thumbnail not available");
      }

      const etag = `"${thumbStat.size}-${Math.floor(thumbStat.mtimeMs)}"`;
      const hasCacheVersion = Boolean(
        typeof req.query.v === "string" ? req.query.v.trim() : req.query.v
      );

      if (!hasCacheVersion && req.headers["if-none-match"] === etag) {
        res.status(304).end();
        return;
      }

      res.writeHead(200, {
        "Content-Type": "image/webp",
        ETag: etag,
        "Cache-Control": hasCacheVersion
          ? "public, max-age=31536000, immutable"
          : "private, max-age=60, must-revalidate",
      });

      const thumbStream = createReadStream(thumbPath);
      res.on("close", () => thumbStream.destroy());
      thumbStream.pipe(res);
    } catch (err) {
      log.error({ err, id: req.params.id }, "Error serving thumbnail");
      next(err);
    }
  }
}
