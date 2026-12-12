import { stat } from "node:fs/promises";
import { Worker, Job } from "bullmq";
import { and, eq } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { mediaItems } from "../schema/photo.schema.js";
import {
  THUMBNAIL_PROCESSING_QUEUE,
  getRedisConnection,
} from "../../../common/queue/index.js";
import { ThumbnailService, ThumbnailSize } from "../service/thumbnail.service.js";
import { VideoThumbnailService } from "../service/video-thumbnail.service.js";
import { computePerceptualHash } from "../../explore/helper/perceptual-hash.helper.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { CONFIG } from "../../../common/config/index.js";

const log = createScopedLogger("ThumbnailWorker");

export interface ThumbnailJobData {
  mediaId: string;
  sourcePath: string;
  sizes?: ThumbnailSize[];
  isVideo?: boolean;
}

let activeThumbnailWorker: Worker<ThumbnailJobData> | null = null;

/** Updates BullMQ & Sharp concurrency at runtime when Server Settings change. */
export function setThumbnailWorkerConcurrency(concurrency: number): void {
  const clamped = Math.max(1, Math.min(8, Math.floor(concurrency)));
  ThumbnailService.setSharpConcurrency(clamped <= 2 ? 1 : 2);
  if (activeThumbnailWorker) {
    activeThumbnailWorker.concurrency = clamped;
    log.info({ concurrency: clamped }, "Updated thumbnail worker concurrency");
  }
}

export function startThumbnailWorker(initialConcurrency = 2): Worker<ThumbnailJobData> {
  const connection = getRedisConnection();
  const clamped = Math.max(1, Math.min(8, Math.floor(initialConcurrency)));
  ThumbnailService.setSharpConcurrency(clamped <= 2 ? 1 : 2);

  const worker = new Worker<ThumbnailJobData>(
    THUMBNAIL_PROCESSING_QUEUE,
    async (job: Job<ThumbnailJobData>) => {
      const { mediaId, sourcePath, sizes, isVideo } = job.data;
      const maxAttempts = job.opts.attempts || 3;
      // Rule 5: BullMQ Attempt Arithmetic Discipline
      const currentAttempt = job.attemptsMade + 1;
      const isFinalAttempt = currentAttempt >= maxAttempts;

      // Graceful bypass: If it's a video but FFmpeg is not installed on the system,
      // skip without throwing retry errors to avoid clogging BullMQ queues
      if (isVideo && !VideoThumbnailService.isAvailable()) {
        log.warn(
          { mediaId },
          "Skipping video thumbnail job: FFmpeg binary not available on system"
        );
        return;
      }

      // Skip missing or 0-byte corrupt files immediately without retry storm
      try {
        const st = await stat(sourcePath);
        if (st.size === 0) {
          log.debug({ mediaId, sourcePath }, "Skipping 0-byte corrupt media file");
          db.update(mediaItems)
            .set({ hasThumbnail: false })
            .where(and(eq(mediaItems.id, mediaId), eq(mediaItems.hasThumbnail, true)))
            .run();
          return;
        }
      } catch {
        log.debug({ mediaId, sourcePath }, "Skipping missing source file for thumbnail job");
        return;
      }

      log.debug(
        { mediaId, isVideo, attempt: `${currentAttempt}/${maxAttempts}` },
        "Processing thumbnail generation in background worker"
      );

      try {
        const success = await ThumbnailService.generateThumbnails(
          mediaId,
          sourcePath,
          sizes || ["small", "medium"],
          Boolean(isVideo)
        );

        if (!success) {
          // Permanent format/decode failure: do not retry corrupt files 3x
          log.warn({ mediaId, sourcePath }, "Unreadable or corrupt media format; skipping retries");
          const hasSmall = await ThumbnailService.hasThumbnailAsync(mediaId, "small");
          if (!hasSmall) {
            db.update(mediaItems)
              .set({ hasThumbnail: false })
              .where(and(eq(mediaItems.id, mediaId), eq(mediaItems.hasThumbnail, true)))
              .run();
          }
          return;
        }

        let perceptualHash: string | null = null;
        if (!isVideo) {
          try {
            const thumbPath = ThumbnailService.getThumbnailPath(mediaId, "medium");
            perceptualHash = await computePerceptualHash(thumbPath);
          } catch {
            // Non-fatal: can be computed later via backfill
          }
        }

        db.update(mediaItems)
          .set({
            hasThumbnail: true,
            ...(perceptualHash ? { perceptualHash } : {}),
          })
          .where(eq(mediaItems.id, mediaId))
          .run();

        log.debug({ mediaId }, "Thumbnail worker successfully generated thumbnails");
      } catch (err: unknown) {
        log.warn(
          { mediaId, err, attempt: currentAttempt },
          "Error during background thumbnail worker processing"
        );

        // Rule 5: Database Guarantee on Final Attempt
        if (isFinalAttempt) {
          log.error(
            { mediaId },
            "Thumbnail generation job exhausted all retry attempts, aborting."
          );
        }

        throw err;
      }
    },
    {
      connection,
      prefix: CONFIG.BULLMQ_PREFIX,
      concurrency: clamped,
    }
  );
  activeThumbnailWorker = worker;

  worker.on("failed", (job, err) => {
    log.warn(
      { jobId: job?.id, mediaId: job?.data?.mediaId, err: err.message },
      "Thumbnail background job failed"
    );
  });

  worker.on("error", (err) => {
    log.warn({ err: err.message }, "Thumbnail worker connection error");
  });

  return worker;
}
