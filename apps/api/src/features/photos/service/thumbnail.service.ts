import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { access, mkdir, readdir, rename, rmdir, stat, unlink } from "node:fs/promises";
import { dirname, resolve, extname, join, basename } from "node:path";
import sharp, { type Sharp } from "sharp";
import exifr from "exifr";
import { and, eq } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { mediaItems } from "../schema/photo.schema.js";
import { VideoThumbnailService } from "./video-thumbnail.service.js";
import { resolveDataDir } from "../../../common/config/index.js";
import type { ThumbnailCacheStats, ThumbnailCacheTierStats } from "@repo/contracts";
import { createScopedLogger } from "../../../common/logger/index.js";
import { RAW_EXTENSIONS } from "../../../common/constants/media.constants.js";
import { withTimeout } from "../../../common/utils/async.utils.js";

const log = createScopedLogger("ThumbnailService");

// Default conservative Sharp threads & cache so low-core hosts stay responsive
sharp.concurrency(1);
sharp.cache({ memory: 80, files: 16, items: 64 });

const DEFAULT_THUMBNAIL_DIR = resolveDataDir("thumbnails");

export type ThumbnailSize = "small" | "medium" | "large";

export const THUMBNAIL_SIZES: readonly ThumbnailSize[] = ["small", "medium", "large"] as const;

export function isValidThumbnailSize(value: unknown): value is ThumbnailSize {
  return value === "small" || value === "medium" || value === "large";
}

export const THUMBNAIL_DIMENSIONS: Record<
  ThumbnailSize,
  { width: number; height: number; quality: number }
> = {
  small: { width: 360, height: 360, quality: 75 },
  medium: { width: 800, height: 800, quality: 80 },
  large: { width: 1600, height: 1600, quality: 85 },
};

export class ThumbnailService {
  private static baseDir = DEFAULT_THUMBNAIL_DIR;

  // Shared in-flight deduplication promise cache across batch & on-demand generators
  private static pendingGenerations = new Map<string, Promise<string | null>>();

  // Monotonic epoch per mediaId so deleteThumbnails invalidates concurrent in-flight writes
  private static generationEpochs = new Map<string, number>();

  // Bounded cache of permanent decode failures keyed by mediaId -> "size:mtimeMs"
  // so auto-scans and on-demand views do not re-attempt unchanged corrupt files.
  private static readonly MAX_FAILURE_CACHE = 20_000;
  private static permanentFailures = new Map<string, string>();
  private static readonly STATS_CACHE_TTL_MS = 10 * 60 * 1000;
  private static cachedStats: { snapshot: ThumbnailCacheStats; expiresAt: number } | null = null;
  private static pendingStatsPromise: Promise<ThumbnailCacheStats> | null = null;

  public static buildSourceSignature(sizeBytes: number, mtimeMs: number): string {
    return `${sizeBytes}:${Math.trunc(mtimeMs)}`;
  }

  public static isPermanentlyFailed(mediaId: string, signature: string): boolean {
    return this.permanentFailures.get(mediaId) === signature;
  }

  public static recordPermanentFailure(mediaId: string, signature: string): void {
    if (this.permanentFailures.has(mediaId)) {
      this.permanentFailures.delete(mediaId);
    } else if (this.permanentFailures.size >= this.MAX_FAILURE_CACHE) {
      const oldestKey = this.permanentFailures.keys().next().value;
      if (oldestKey !== undefined) {
        this.permanentFailures.delete(oldestKey);
      }
    }
    this.permanentFailures.set(mediaId, signature);
  }

  public static clearPermanentFailure(mediaId: string): void {
    this.permanentFailures.delete(mediaId);
  }

  private static getGenerationEpoch(mediaId: string): number {
    return this.generationEpochs.get(mediaId) ?? 0;
  }

  private static bumpGenerationEpoch(mediaId: string): number {
    const next = this.getGenerationEpoch(mediaId) + 1;
    this.generationEpochs.set(mediaId, next);
    return next;
  }

  public static setBaseDir(dir: string): void {
    this.baseDir = resolve(dir);
    this.ensureDirs();
  }

  public static getBaseDir(): string {
    return this.baseDir;
  }

  public static ensureDirs(): void {
    for (const size of THUMBNAIL_SIZES) {
      const dir = resolve(this.baseDir, size);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }
    }
  }

  /**
   * Shards file path into 2-level directory structure based on mediaId hash/id
   * e.g., data/thumbnails/medium/a1/b2/a1b2c3d4...webp
   */
  public static getShardedThumbnailPath(mediaId: string, size: ThumbnailSize = "medium"): string {
    if (!isValidThumbnailSize(size)) {
      throw new Error(`Invalid thumbnail size: ${String(size)}`);
    }
    const p1 = mediaId.length >= 2 ? mediaId.slice(0, 2) : "00";
    const p2 = mediaId.length >= 4 ? mediaId.slice(2, 4) : "00";
    return resolve(this.baseDir, size, p1, p2, `${mediaId}.webp`);
  }

  /**
   * Resolves existing thumbnail path with backward compatibility:
   * 1. Checks sharded path first: data/thumbnails/<size>/<p1>/<p2>/<id>.webp
   * 2. Falls back to legacy flat path: data/thumbnails/<size>/<id>.webp
   */
  public static getThumbnailPath(mediaId: string, size: ThumbnailSize = "medium"): string {
    const shardedPath = this.getShardedThumbnailPath(mediaId, size);
    if (existsSync(shardedPath)) {
      return shardedPath;
    }

    const legacyFlatPath = resolve(this.baseDir, size, `${mediaId}.webp`);
    if (existsSync(legacyFlatPath)) {
      return legacyFlatPath;
    }

    return shardedPath;
  }

  private static async findExistingThumbnailAsync(
    mediaId: string,
    size: ThumbnailSize
  ): Promise<string | null> {
    if (!isValidThumbnailSize(size)) return null;

    const candidates = [
      this.getShardedThumbnailPath(mediaId, size),
      resolve(this.baseDir, size, `${mediaId}.webp`),
    ];

    for (const p of candidates) {
      try {
        const st = await stat(p);
        if (st.size > 0) {
          return p;
        }
      } catch {
        // Not found at this path
      }
    }

    return null;
  }

  public static setSharpConcurrency(threads: number): void {
    const clamped = Math.max(1, Math.min(4, Math.floor(threads)));
    sharp.concurrency(clamped);
  }

  public static hasThumbnail(mediaId: string, size: ThumbnailSize = "medium"): boolean {
    if (!isValidThumbnailSize(size)) return false;
    return existsSync(this.getThumbnailPath(mediaId, size));
  }

  /** Non-blocking variant for background directory scans. */
  public static async hasThumbnailAsync(
    mediaId: string,
    size: ThumbnailSize = "medium"
  ): Promise<boolean> {
    if (!isValidThumbnailSize(size)) return false;
    try {
      await access(this.getShardedThumbnailPath(mediaId, size));
      return true;
    } catch {
      try {
        await access(resolve(this.baseDir, size, `${mediaId}.webp`));
        return true;
      } catch {
        return false;
      }
    }
  }

  /**
   * Deletes all sharded and legacy flat thumbnail variants for a media item.
   * Waits for any in-flight generation for the same mediaId after invalidating its epoch
   * so an older write cannot resurrect deleted thumbnails.
   */
  public static async deleteThumbnails(mediaId: string): Promise<void> {
    this.bumpGenerationEpoch(mediaId);
    this.clearPermanentFailure(mediaId);

    const prefix = `${mediaId}:`;
    const inFlight: Promise<string | null>[] = [];
    for (const [key, promise] of this.pendingGenerations.entries()) {
      if (key.startsWith(prefix)) {
        inFlight.push(promise);
      }
    }
    if (inFlight.length > 0) {
      await Promise.allSettled(inFlight);
    }

    const pathsToDelete: string[] = [];
    for (const size of THUMBNAIL_SIZES) {
      pathsToDelete.push(this.getShardedThumbnailPath(mediaId, size));
      pathsToDelete.push(resolve(this.baseDir, size, `${mediaId}.webp`));
    }

    await Promise.all(
      pathsToDelete.map(async (p) => {
        try {
          await unlink(p);
        } catch (err: unknown) {
          if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
            log.warn({ mediaId, path: p, err }, "Failed to delete thumbnail file");
          }
        }
      })
    );
  }

  /**
   * Batch-deletes cached thumbnails for a list of media IDs in bounded chunks.
   */
  public static async deleteThumbnailsForIds(mediaIds: string[]): Promise<number> {
    if (mediaIds.length === 0) return 0;
    let processed = 0;
    const CHUNK = 50;
    for (let i = 0; i < mediaIds.length; i += CHUNK) {
      const slice = mediaIds.slice(i, i + CHUNK);
      await Promise.all(slice.map((id) => this.deleteThumbnails(id)));
      processed += slice.length;
    }
    return processed;
  }

  /**
   * Walks a thumbnail size root directory in bounded batches with cooperative
   * event-loop yields so large libraries stay responsive on low-core hosts.
   */
  private static async walkThumbnailFiles(
    rootDir: string,
    onWebpBatch: (files: { fullPath: string; name: string }[]) => Promise<void>,
    pruneEmpty = false
  ): Promise<void> {
    const BATCH_SIZE = 24;
    let sinceYield = 0;

    const walk = async (dirPath: string, isSizeRoot: boolean): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      const fileBatch: { fullPath: string; name: string }[] = [];
      for (const entry of entries) {
        const fullPath = join(dirPath, entry.name);
        if (entry.isDirectory()) {
          await walk(fullPath, false);
        } else if (entry.isFile() && entry.name.endsWith(".webp")) {
          fileBatch.push({ fullPath, name: entry.name });
          if (fileBatch.length >= BATCH_SIZE) {
            await onWebpBatch(fileBatch.splice(0, fileBatch.length));
            sinceYield += BATCH_SIZE;
            if (sinceYield >= 240) {
              sinceYield = 0;
              await new Promise<void>((r) => setImmediate(r));
            }
          }
        }
      }

      if (fileBatch.length > 0) {
        await onWebpBatch(fileBatch);
      }

      if (pruneEmpty && !isSizeRoot) {
        try {
          const remaining = await readdir(dirPath);
          if (remaining.length === 0) {
            await rmdir(dirPath);
          }
        } catch {
          // Directory not empty or removed concurrently
        }
      }
    };

    await walk(rootDir, true);
  }

  /**
   * Returns disk usage across small/medium/large thumbnail caches using a
   * 10-minute in-memory cache and request deduplication to avoid repeated disk walks.
   */
  public static async getCacheStats(forceRefresh = false): Promise<ThumbnailCacheStats> {
    if (!forceRefresh && this.cachedStats && Date.now() < this.cachedStats.expiresAt) {
      return { ...this.cachedStats.snapshot, cached: true };
    }

    if (this.pendingStatsPromise) {
      return this.pendingStatsPromise;
    }

    const scanPromise = (async (): Promise<ThumbnailCacheStats> => {
      this.ensureDirs();
      const tiers: ThumbnailCacheTierStats[] = [];
      let totalBytes = 0;
      let totalFiles = 0;

      for (const size of THUMBNAIL_SIZES) {
        let fileCount = 0;
        let sizeBytes = 0;
        await this.walkThumbnailFiles(resolve(this.baseDir, size), async (batch) => {
          const sizes = await Promise.all(
            batch.map(async ({ fullPath }) => {
              try {
                return (await stat(fullPath)).size;
              } catch {
                return 0;
              }
            })
          );
          for (const bytes of sizes) {
            if (bytes > 0) {
              fileCount++;
              sizeBytes += bytes;
            }
          }
        });
        tiers.push({ size, fileCount, sizeBytes });
        totalFiles += fileCount;
        totalBytes += sizeBytes;
      }

      const snapshot: ThumbnailCacheStats = {
        totalBytes,
        totalFiles,
        tiers,
        measuredAt: new Date().toISOString(),
        cached: false,
      };
      this.cachedStats = {
        snapshot,
        expiresAt: Date.now() + this.STATS_CACHE_TTL_MS,
      };
      return snapshot;
    })().finally(() => {
      if (this.pendingStatsPromise === scanPromise) {
        this.pendingStatsPromise = null;
      }
    });

    this.pendingStatsPromise = scanPromise;
    return scanPromise;
  }

  /**
   * Sweeps data/thumbnails/{small,medium,large}, removes any .webp whose ID
   * is no longer present in media_items, prunes empty shard directories, and
   * refreshes the cached directory size stats in the same pass.
   */
  public static async cleanupOrphanThumbnails(validMediaIds: Set<string>): Promise<{
    scannedFiles: number;
    deletedFiles: number;
    reclaimedBytes: number;
  }> {
    this.ensureDirs();
    let scannedFiles = 0;
    let deletedFiles = 0;
    let reclaimedBytes = 0;
    const tiers: ThumbnailCacheTierStats[] = [];
    let totalKeptFiles = 0;
    let totalKeptBytes = 0;

    for (const size of THUMBNAIL_SIZES) {
      let tierFiles = 0;
      let tierBytes = 0;

      await this.walkThumbnailFiles(
        resolve(this.baseDir, size),
        async (batch) => {
          await Promise.all(
            batch.map(async ({ fullPath, name }) => {
              scannedFiles++;
              const id = basename(name, ".webp");
              if (!validMediaIds.has(id)) {
                try {
                  const st = await stat(fullPath);
                  await unlink(fullPath);
                  deletedFiles++;
                  reclaimedBytes += st.size;
                } catch (err: unknown) {
                  if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
                    log.warn({ fullPath, err }, "Failed removing orphan thumbnail");
                  }
                }
                return;
              }
              try {
                const st = await stat(fullPath);
                tierFiles++;
                tierBytes += st.size;
              } catch {
                // File removed concurrently
              }
            })
          );
        },
        true
      );

      tiers.push({ size, fileCount: tierFiles, sizeBytes: tierBytes });
      totalKeptFiles += tierFiles;
      totalKeptBytes += tierBytes;
    }

    this.cachedStats = {
      snapshot: {
        totalBytes: totalKeptBytes,
        totalFiles: totalKeptFiles,
        tiers,
        measuredAt: new Date().toISOString(),
        cached: false,
      },
      expiresAt: Date.now() + this.STATS_CACHE_TTL_MS,
    };

    log.info({ scannedFiles, deletedFiles, reclaimedBytes }, "Completed orphan thumbnail cleanup");
    return { scannedFiles, deletedFiles, reclaimedBytes };
  }

  private static async readSourceSignature(
    sourcePath: string,
  ): Promise<string | null> {
    try {
      const st = await stat(sourcePath);
      if (st.size === 0) return null;
      return this.buildSourceSignature(st.size, st.mtimeMs);
    } catch {
      return null;
    }
  }

  /**
   * Helper to resolve an image input (file path or extracted Buffer)
   * Handles videos (via VideoThumbnailService) and Camera RAW files (via exifr embedded preview).
   */
  private static async resolveImageInput(
    sourcePath: string,
    isVideo: boolean
  ): Promise<string | Buffer | null> {
    if (isVideo) {
      return VideoThumbnailService.extractFrameBuffer(sourcePath);
    }

    const ext = extname(sourcePath).toLowerCase();
    if (RAW_EXTENSIONS.has(ext)) {
      try {
        const thumbBuf = await withTimeout(exifr.thumbnail(sourcePath), 3000, undefined);
        if (thumbBuf && thumbBuf.byteLength > 0) {
          return Buffer.from(thumbBuf);
        }
        return null;
      } catch (rawErr) {
        log.debug({ sourcePath, rawErr }, "Could not extract embedded raw thumbnail from exifr");
        return null;
      }
    }

    return sourcePath;
  }

  /**
   * Renders and writes a single WebP thumbnail atomically via temp file + rename,
   * aborting if the media's generation epoch changed mid-flight (e.g. concurrent delete/overwrite).
   */
  private static async writeSingleThumbnailAtomic(
    pipeline: Sharp,
    mediaId: string,
    size: ThumbnailSize,
    startEpoch: number
  ): Promise<string | null> {
    const config = THUMBNAIL_DIMENSIONS[size];
    const destPath = this.getShardedThumbnailPath(mediaId, size);
    const destDir = dirname(destPath);
    await mkdir(destDir, { recursive: true });

    const tmpPath = join(destDir, `.tmp-${mediaId}-${size}-${randomUUID()}.webp`);

    try {
      await pipeline
        .resize({
          width: config.width,
          height: config.height,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: config.quality })
        .toFile(tmpPath);

      if (this.getGenerationEpoch(mediaId) !== startEpoch) {
        await unlink(tmpPath).catch(() => {});
        return null;
      }

      await rename(tmpPath, destPath);
      return destPath;
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  private static markHasThumbnailInDb(mediaId: string): void {
    try {
      db.update(mediaItems)
        .set({ hasThumbnail: true })
        .where(and(eq(mediaItems.id, mediaId), eq(mediaItems.hasThumbnail, false)))
        .run();
    } catch {
      // Non-critical DB flag sync failure should not fail thumbnail delivery
    }
  }

  /**
   * Generates initial scan thumbnails for photos or videos using shared per-size in-flight locks
   * and atomic writes so concurrent on-demand HTTP requests never collide or read partial files.
   */
  public static async generateThumbnails(
    mediaId: string,
    sourcePath: string,
    targetSizes: ThumbnailSize[] = ["small", "medium"],
    isVideo = false
  ): Promise<boolean> {
    const validSizes = Array.from(new Set(targetSizes)).filter(isValidThumbnailSize);
    if (validSizes.length === 0) return false;

    const waitPromises: Promise<string | null>[] = [];
    const sizesToBuild: ThumbnailSize[] = [];

    for (const size of validSizes) {
      const existingPending = this.pendingGenerations.get(`${mediaId}:${size}`);
      if (existingPending) {
        waitPromises.push(existingPending);
      } else {
        sizesToBuild.push(size);
      }
    }

    if (sizesToBuild.length > 0) {
      const startEpoch = this.getGenerationEpoch(mediaId);
      const batchPromise = (async (): Promise<Partial<Record<ThumbnailSize, string | null>>> => {
        if (isVideo && !VideoThumbnailService.isAvailable()) {
          return {};
        }

        const sourceSig = await this.readSourceSignature(sourcePath);
        if (!sourceSig || this.isPermanentlyFailed(mediaId, sourceSig)) {
          return {};
        }

        try {
          const imageInput = await this.resolveImageInput(sourcePath, isVideo);
          if (!imageInput) {
            log.debug({ mediaId, sourcePath }, "Skipping thumbnail generation: empty or unsupported source");
            this.recordPermanentFailure(mediaId, sourceSig);
            return {};
          }

          if (this.getGenerationEpoch(mediaId) !== startEpoch) {
            return {};
          }

          const basePipeline = sharp(imageInput, {
            failOn: "none",
            limitInputPixels: false,
          }).rotate();

          const entries = await Promise.all(
            sizesToBuild.map(async (size): Promise<[ThumbnailSize, string | null]> => {
              const dest = await this.writeSingleThumbnailAtomic(
                basePipeline.clone(),
                mediaId,
                size,
                startEpoch
              );
              return [size, dest];
            })
          );

          if (entries.some(([, dest]) => dest !== null)) {
            this.clearPermanentFailure(mediaId);
          }
          return Object.fromEntries(entries) as Partial<Record<ThumbnailSize, string | null>>;
        } catch (err) {
          log.warn({ mediaId, sourcePath, err }, "Failed to generate thumbnail via sharp");
          this.recordPermanentFailure(mediaId, sourceSig);
          return {};
        }
      })();

      for (const size of sizesToBuild) {
        const key = `${mediaId}:${size}`;
        const rawSizePromise = batchPromise.then((res) => res[size] ?? null);
        const sizePromise = rawSizePromise.finally(() => {
          if (this.pendingGenerations.get(key) === sizePromise) {
            this.pendingGenerations.delete(key);
          }
        });
        this.pendingGenerations.set(key, sizePromise);
        waitPromises.push(sizePromise);
      }
    }

    const results = await Promise.all(waitPromises);
    return results.some((p) => p !== null) && results.every((p) => p !== null);
  }

  /**
   * Safe on-demand generation with in-flight deduplication (Mutex) shared with generateThumbnails().
   * Updates `media_items.has_thumbnail = true` when small/medium is created on-demand.
   */
  public static async getOrGenerateThumbnail(
    mediaId: string,
    sourcePath: string,
    size: ThumbnailSize = "medium",
    isVideo = false
  ): Promise<string | null> {
    if (!isValidThumbnailSize(size)) {
      return null;
    }

    const existingPath = await this.findExistingThumbnailAsync(mediaId, size);
    if (existingPath) {
      return existingPath;
    }

    const cacheKey = `${mediaId}:${size}`;
    const pending = this.pendingGenerations.get(cacheKey);
    if (pending) {
      return pending;
    }

    const startEpoch = this.getGenerationEpoch(mediaId);
    const generationPromise: Promise<string | null> = (async () => {
      if (isVideo && !VideoThumbnailService.isAvailable()) {
        return null;
      }

      const sourceSig = await this.readSourceSignature(sourcePath);
      if (!sourceSig || this.isPermanentlyFailed(mediaId, sourceSig)) {
        return null;
      }

      try {
        const imageInput = await this.resolveImageInput(sourcePath, isVideo);
        if (!imageInput) {
          this.recordPermanentFailure(mediaId, sourceSig);
          return null;
        }

        if (this.getGenerationEpoch(mediaId) !== startEpoch) {
          return null;
        }

        const pipeline = sharp(imageInput, {
          failOn: "none",
          limitInputPixels: false,
        }).rotate();

        const destPath = await this.writeSingleThumbnailAtomic(
          pipeline,
          mediaId,
          size,
          startEpoch
        );

        if (destPath) {
          this.clearPermanentFailure(mediaId);
          if (size === "small" || size === "medium") {
            this.markHasThumbnailInDb(mediaId);
          }
        }

        return destPath;
      } catch (err) {
        log.warn({ mediaId, sourcePath, size, err }, "Failed on-demand thumbnail generation");
        this.recordPermanentFailure(mediaId, sourceSig);
        return null;
      }
    })();

    const trackedPromise = generationPromise.finally(() => {
      if (this.pendingGenerations.get(cacheKey) === trackedPromise) {
        this.pendingGenerations.delete(cacheKey);
      }
    });

    this.pendingGenerations.set(cacheKey, trackedPromise);
    return trackedPromise;
  }
}
