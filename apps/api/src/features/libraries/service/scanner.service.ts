import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { extname, join, relative, basename, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import exifr from "exifr";
import sharp from "sharp";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { libraries } from "../schema/library.schema.js";
import { mediaItems, NewMediaItemDbRecord } from "../../photos/schema/photo.schema.js";
import { albums } from "../../albums/schema/album.schema.js";
import { people, mediaFaces } from "../../people/schema/people.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { VideoThumbnailService } from "../../photos/service/video-thumbnail.service.js";
import { VideoTranscodeService } from "../../photos/service/video-transcode.service.js";
import { GeocodingService } from "../../photos/service/geocoding.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { MlService } from "../../ml/service/ml.service.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import { thumbnailQueue } from "../../../common/queue/index.js";
import {
  MediaType,
  AlbumType,
  ScanStatus,
  ScanType,
  SseEventType,
  ScanProgressEventData,
} from "@repo/contracts";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { NotFoundError, BadRequestError } from "../../../common/errors/index.js";

const log = createScopedLogger("ScannerService");

import {
  PHOTO_EXTENSIONS,
  RAW_EXTENSIONS,
  VIDEO_EXTENSIONS,
} from "../../../common/constants/media.constants.js";

export { PHOTO_EXTENSIONS, VIDEO_EXTENSIONS };

const DIRECTORY_BATCH_SIZE = 32;
const INSPECT_CONCURRENCY = 8;

import {
  withTimeout,
  mapWithConcurrency,
  yieldToEventLoop,
} from "../../../common/utils/async.utils.js";
import {
  getMimeType,
  generateDeterministicId,
  computeFileHash,
  sanitizeExifForJson,
} from "../helper/scanner.helper.js";

export { generateDeterministicId, computeFileHash };

interface PendingThumbJob {
  mediaId: string;
  sourcePath: string;
  isVideo: boolean;
}

interface ScanRuntimeState {
  lastBroadcastAt: number;
  lastDbCountSync: number;
  seenMediaIds: Set<string>;
  failedDirectories: string[];
  pendingFtsIds: string[];
  scanConcurrency: number;
  scanYieldMs: number;
}

export class ScannerService {
  private static activeScans = new Map<string, boolean>();
  private static activeProgress = new Map<string, ScanProgressEventData>();

  /** Shared column update payload for full rescans and file-replacement uploads. */
  public static buildConflictUpdateSet(record: NewMediaItemDbRecord) {
    return {
      mimeType: record.mimeType,
      sizeBytes: record.sizeBytes,
      fileModifiedAt: record.fileModifiedAt,
      hash: record.hash,
      width: record.width,
      height: record.height,
      aspectRatio: record.aspectRatio,
      durationSeconds: record.durationSeconds,
      takenAt: record.takenAt,
      latitude: record.latitude,
      longitude: record.longitude,
      locationCity: record.locationCity,
      locationState: record.locationState,
      locationCountry: record.locationCountry,
      locationCountryCode: record.locationCountryCode,
      locationName: record.locationName,
      cameraMake: record.cameraMake,
      cameraModel: record.cameraModel,
      lensModel: record.lensModel,
      focalLength: record.focalLength,
      aperture: record.aperture,
      iso: record.iso,
      shutterSpeed: record.shutterSpeed,
      orientation: record.orientation,
      isAnimated: record.isAnimated,
      hasThumbnail: record.hasThumbnail,
      metadataJson: record.metadataJson,
      updatedAt: new Date(),
    };
  }

  public static isScanning(libraryId: string): boolean {
    return this.activeScans.get(libraryId) === true;
  }

  public static getActiveScans(): ScanProgressEventData[] {
    return Array.from(this.activeProgress.values());
  }

  /**
   * Automatically resumes any library scans that were marked as 'scanning'
   * before an unexpected server restart or watch-mode reload.
   */
  public static async resumeInterruptedScans(): Promise<void> {
    const interrupted = db
      .select({ id: libraries.id, name: libraries.name })
      .from(libraries)
      .where(eq(libraries.scanStatus, ScanStatus.SCANNING))
      .all();

    if (interrupted.length === 0) {
      return;
    }

    const settings = await SettingsService.getSettings();
    if (!settings.resumeInterruptedScansOnBoot) {
      db.update(libraries)
        .set({ scanStatus: ScanStatus.IDLE, updatedAt: new Date() })
        .where(eq(libraries.scanStatus, ScanStatus.SCANNING))
        .run();
      log.info(
        { count: interrupted.length, libraries: interrupted.map((l) => l.name) },
        "Reset interrupted scans to idle on boot (auto-resume disabled in Server Settings)"
      );
      return;
    }

    log.info(
      { count: interrupted.length, libraries: interrupted.map((l) => l.name) },
      "Found interrupted scans on boot; scheduling staggered resume"
    );

    // Defer 3s so HTTP server, static assets & initial API requests settle before background resume starts
    setTimeout(() => {
      void (async () => {
        for (const lib of interrupted) {
          if (!this.isScanning(lib.id)) {
            try {
              await this.scanLibrary(lib.id, ScanType.INCREMENTAL);
            } catch (err) {
              log.error({ libraryId: lib.id, err }, "Auto-resumed scan failed");
            }
          }
        }
      })();
    }, 3000);
  }

  public static async scanLibrary(
    libraryId: string,
    scanType: ScanType = ScanType.INCREMENTAL
  ): Promise<ScanProgressEventData> {
    const library = db
      .select()
      .from(libraries)
      .where(eq(libraries.id, libraryId))
      .get();

    if (!library) {
      throw new NotFoundError(`Library with ID ${libraryId} not found`);
    }

    if (this.isScanning(libraryId)) {
      log.warn({ libraryId }, "Scan already in progress for library");
      throw new BadRequestError("Scan already in progress for this library");
    }

    if (!existsSync(library.path)) {
      db.update(libraries)
        .set({ scanStatus: ScanStatus.FAILED, updatedAt: new Date() })
        .where(eq(libraries.id, libraryId))
        .run();
      throw new BadRequestError(`Directory path does not exist on disk: ${library.path}`);
    }

    this.activeScans.set(libraryId, true);
    const startTime = Date.now();

    db.update(libraries)
      .set({ scanStatus: ScanStatus.SCANNING, updatedAt: new Date() })
      .where(eq(libraries.id, libraryId))
      .run();

    const progress: ScanProgressEventData = {
      spaceId: library.spaceId,
      libraryId,
      libraryName: library.name,
      status: ScanStatus.SCANNING,
      scanType,
      filesScanned: 0,
      newItemsIndexed: 0,
      updatedItems: 0,
      thumbnailsGenerated: 0,
      errorsCount: 0,
      elapsedSeconds: 0,
      isFinished: false,
    };

    this.activeProgress.set(libraryId, { ...progress });
    sseManager.broadcast(SseEventType.SCAN_PROGRESS, progress);

    const settings = await SettingsService.getSettings();
    const directoriesWithMedia = new Set<string>();
    const normalizedRootPath = resolve(library.path).normalize("NFC");
    const runtime: ScanRuntimeState = {
      lastBroadcastAt: Date.now(),
      lastDbCountSync: 0,
      seenMediaIds: new Set<string>(),
      failedDirectories: [],
      pendingFtsIds: [],
      scanConcurrency: settings.scanConcurrency,
      scanYieldMs: settings.scanYieldMs,
    };

    try {
      log.info(
        {
          libraryId,
          path: normalizedRootPath,
          scanType,
          scanConcurrency: runtime.scanConcurrency,
          scanYieldMs: runtime.scanYieldMs,
        },
        "Starting library scan"
      );

      await this.scanDirectory(
        normalizedRootPath,
        normalizedRootPath,
        library.spaceId,
        libraryId,
        scanType,
        progress,
        directoriesWithMedia,
        startTime,
        runtime
      );

      if (runtime.pendingFtsIds.length > 0) {
        SearchIndexService.syncMediaIds(runtime.pendingFtsIds.splice(0));
      }

      const prunedItems = await this.reconcileDeletedMedia(
        libraryId,
        library.spaceId,
        normalizedRootPath,
        runtime
      );

      await this.syncDirectoryAlbums(
        libraryId,
        library.spaceId,
        normalizedRootPath,
        directoriesWithMedia
      );

      const totalCount =
        db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(eq(mediaItems.libraryId, libraryId))
          .get()?.count || 0;

      db.update(libraries)
        .set({
          scanStatus: ScanStatus.IDLE,
          lastScannedAt: new Date(),
          itemCount: totalCount,
          updatedAt: new Date(),
        })
        .where(eq(libraries.id, libraryId))
        .run();

      progress.status = ScanStatus.COMPLETED;
      progress.isFinished = true;
      progress.elapsedSeconds = Math.round((Date.now() - startTime) / 1000);

      sseManager.broadcast(SseEventType.SCAN_COMPLETED, progress);
      log.info(
        {
          libraryId,
          scanned: progress.filesScanned,
          newItems: progress.newItemsIndexed,
          updatedItems: progress.updatedItems,
          prunedItems,
          thumbnailsQueued: progress.thumbnailsGenerated,
          errors: progress.errorsCount,
          elapsed: `${progress.elapsedSeconds}s`,
        },
        "Library scan completed successfully"
      );

      return progress;
    } catch (err: unknown) {
      log.error({ libraryId, err }, "Library scan failed");
      db.update(libraries)
        .set({ scanStatus: ScanStatus.FAILED, updatedAt: new Date() })
        .where(eq(libraries.id, libraryId))
        .run();

      progress.status = ScanStatus.FAILED;
      progress.isFinished = true;
      sseManager.broadcast(SseEventType.SCAN_FAILED, {
        ...progress,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    } finally {
      if (runtime.pendingFtsIds.length > 0) {
        try {
          SearchIndexService.syncMediaIds(runtime.pendingFtsIds.splice(0));
        } catch (ftsErr) {
          log.warn({ libraryId, ftsErr }, "Failed flushing remaining FTS sync items");
        }
      }
      this.activeScans.delete(libraryId);
      this.activeProgress.delete(libraryId);
    }
  }

  private static emitProgressIfDue(
    libraryId: string,
    progress: ScanProgressEventData,
    startTime: number,
    runtime: ScanRuntimeState,
    currentFile?: string
  ): void {
    const now = Date.now();
    if (now - runtime.lastBroadcastAt < 400) {
      return;
    }
    runtime.lastBroadcastAt = now;
    if (currentFile) progress.currentFile = currentFile;
    progress.elapsedSeconds = Math.round((now - startTime) / 1000);
    this.activeProgress.set(libraryId, { ...progress });
    sseManager.broadcast(SseEventType.SCAN_PROGRESS, progress);

    // Periodically persist itemCount every 500 scanned files so DB/UI stays accurate on refresh
    if (progress.filesScanned - runtime.lastDbCountSync >= 500) {
      runtime.lastDbCountSync = progress.filesScanned;
      const liveCount =
        db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(eq(mediaItems.libraryId, libraryId))
          .get()?.count || 0;

      db.update(libraries)
        .set({ itemCount: liveCount, updatedAt: new Date() })
        .where(eq(libraries.id, libraryId))
        .run();
    }
  }

  private static async scanDirectory(
    dirPath: string,
    rootPath: string,
    spaceId: string,
    libraryId: string,
    scanType: ScanType,
    progress: ScanProgressEventData,
    directoriesWithMedia: Set<string>,
    startTime: number,
    runtime: ScanRuntimeState
  ): Promise<void> {
    let entries;
    try {
      entries = await readdir(dirPath, { withFileTypes: true });
    } catch (err) {
      log.warn({ dirPath, err }, "Could not read directory, skipping");
      runtime.failedDirectories.push(dirPath);
      progress.errorsCount++;
      return;
    }

    const subdirs: string[] = [];
    const mediaFiles: {
      name: string;
      fullPath: string;
      ext: string;
      isPhoto: boolean;
      isVideo: boolean;
    }[] = [];

    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name === "$RECYCLE.BIN" || entry.name === "node_modules") {
        continue;
      }

      const fullPath = join(dirPath, entry.name).normalize("NFC");

      if (entry.isDirectory()) {
        subdirs.push(fullPath);
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        const isPhoto = PHOTO_EXTENSIONS.has(ext);
        const isVideo = VIDEO_EXTENSIONS.has(ext);
        if (isPhoto || isVideo) {
          mediaFiles.push({ name: entry.name, fullPath, ext, isPhoto, isVideo });
        }
      }
    }

    if (mediaFiles.length > 0) {
      // Ensure folder album exists immediately in DB for live UI visibility
      if (!directoriesWithMedia.has(dirPath)) {
        directoriesWithMedia.add(dirPath);
        const dirName = basename(dirPath);
        const albumId = createHash("sha256")
          .update(`album:dir:${libraryId}:${dirPath}`)
          .digest("hex")
          .substring(0, 32);

        db.insert(albums)
          .values({
            id: albumId,
            spaceId,
            name: dirPath === rootPath ? "Root Folder" : dirName,
            description: `Auto-generated folder album for ${dirPath}`,
            albumType: AlbumType.DIRECTORY,
            directoryPath: dirPath,
            libraryId,
            coverMediaId: null,
          })
          .onConflictDoNothing()
          .run();
      }

      // Load all existing items for THIS library + directory in ONE SQLite query
      const existingRows = db
        .select({
          id: mediaItems.id,
          absolutePath: mediaItems.absolutePath,
          fileModifiedAt: mediaItems.fileModifiedAt,
          hasThumbnail: mediaItems.hasThumbnail,
          trashedAt: mediaItems.trashedAt,
        })
        .from(mediaItems)
        .where(and(eq(mediaItems.libraryId, libraryId), eq(mediaItems.directoryPath, dirPath)))
        .all();

      const existingMap = new Map(existingRows.map((row) => [row.id, row]));
      const existingByAbsPath = new Map(existingRows.map((row) => [row.absolutePath, row]));

      // Refresh live scanner concurrency & yield settings cleanly per directory
      const liveSettings = await SettingsService.getSettings();
      runtime.scanConcurrency = liveSettings.scanConcurrency;
      runtime.scanYieldMs = liveSettings.scanYieldMs;

      // Process media files in bounded chunks for high throughput without starving Express
      for (let i = 0; i < mediaFiles.length; i += DIRECTORY_BATCH_SIZE) {
        const chunk = mediaFiles.slice(i, i + DIRECTORY_BATCH_SIZE);
        const recordsToUpsert: NewMediaItemDbRecord[] = [];
        const thumbJobs: PendingThumbJob[] = [];

        const inspected = await mapWithConcurrency(
          chunk,
          runtime.scanConcurrency,
          async (file) => {
          progress.filesScanned++;
          const relPath = relative(rootPath, file.fullPath);
          const deterministicId = generateDeterministicId(libraryId, relPath);
          // Mark any directory-listed entry as seen so transient stat errors never prune live files
          runtime.seenMediaIds.add(deterministicId);
          const preExisting =
            existingMap.get(deterministicId) ?? existingByAbsPath.get(file.fullPath);
          if (preExisting) {
            runtime.seenMediaIds.add(preExisting.id);
          }

          try {
            const fileStat = await stat(file.fullPath);
            // Skip empty/corrupt 0-byte files cleanly
            if (fileStat.size === 0) {
              progress.errorsCount++;
              return null;
            }

            // Match moved files cleanly by absolutePath before falling back to deterministic path hash
            const existing = preExisting;
            const mediaId = existing ? existing.id : deterministicId;
            const hasModified =
              !existing || existing.fileModifiedAt.getTime() !== fileStat.mtime.getTime();

            if (hasModified && existing) {
              // Invalidate cached small/medium/large variants before queuing updated media
              await ThumbnailService.deleteThumbnails(mediaId);
            }

            let record: NewMediaItemDbRecord | null = null;
            let isNew = false;

            if (hasModified || scanType === ScanType.FULL) {
              record = await this.buildMediaRecord(
                mediaId,
                spaceId,
                libraryId,
                file.fullPath,
                dirPath,
                file.name,
                relPath,
                file.isPhoto ? MediaType.PHOTO : MediaType.VIDEO,
                file.ext,
                fileStat
              );
              isNew = !existing;
              if (existing && !hasModified && existing.hasThumbnail) {
                const [hasSmall, hasMedium] = await Promise.all([
                  ThumbnailService.hasThumbnailAsync(mediaId, "small"),
                  ThumbnailService.hasThumbnailAsync(mediaId, "medium"),
                ]);
                record.hasThumbnail = hasSmall && hasMedium;
              }
            }

            // Enqueue thumbnails for new/modified non-trashed items, or when small/medium is missing
            let needsThumb = false;
            const canBuildThumb = file.isPhoto || VideoThumbnailService.isAvailable();
            if (scanType === ScanType.FULL) {
              ThumbnailService.clearPermanentFailure(mediaId);
            }
            if (!existing?.trashedAt && canBuildThumb) {
              const sourceSignature = ThumbnailService.buildSourceSignature(
                fileStat.size,
                fileStat.mtimeMs
              );
              if (hasModified || scanType === ScanType.FULL) {
                needsThumb = true;
              } else if (!ThumbnailService.isPermanentlyFailed(mediaId, sourceSignature)) {
                const [hasSmall, hasMedium] = await Promise.all([
                  ThumbnailService.hasThumbnailAsync(mediaId, "small"),
                  ThumbnailService.hasThumbnailAsync(mediaId, "medium"),
                ]);
                needsThumb = !hasSmall || !hasMedium;
              }
            }

            return {
              record,
              isNew,
              thumbJob: needsThumb
                ? { mediaId, sourcePath: file.fullPath, isVideo: file.isVideo }
                : null,
            };
          } catch (fileErr) {
            log.warn({ file: file.fullPath, err: fileErr }, "Failed to inspect media file");
            progress.errorsCount++;
            return null;
          }
        });

        for (const item of inspected) {
          if (!item) continue;
          if (item.record) {
            recordsToUpsert.push(item.record);
            if (item.isNew) {
              progress.newItemsIndexed++;
            } else {
              progress.updatedItems++;
            }
          }
          if (item.thumbJob) {
            thumbJobs.push(item.thumbJob);
          }
        }

        // Batch upsert all DB records in a single SQLite transaction
        if (recordsToUpsert.length > 0) {
          db.transaction((tx) => {
            for (const record of recordsToUpsert) {
              tx.insert(mediaItems)
                .values(record)
                .onConflictDoUpdate({
                  target: mediaItems.id,
                  set: this.buildConflictUpdateSet(record),
                })
                .run();
            }
          });
          runtime.pendingFtsIds.push(...recordsToUpsert.map((r) => r.id));
          if (runtime.pendingFtsIds.length >= 256) {
            SearchIndexService.syncMediaIds(runtime.pendingFtsIds.splice(0));
          }
          void MlService.enqueueMediaIfAuto(
            spaceId,
            recordsToUpsert.map((r) => ({
              mediaId: r.id,
              sourcePath: r.absolutePath,
              isVideo: r.mediaType === MediaType.VIDEO,
            }))
          );
        }

        // Enqueue thumbnail jobs in bulk via single Redis pipeline command
        if (thumbJobs.length > 0) {
          try {
            await thumbnailQueue.addBulk(
              thumbJobs.map((job) => ({
                name: "generate-thumbnail",
                data: {
                  mediaId: job.mediaId,
                  sourcePath: job.sourcePath,
                  sizes: ["small", "medium"] as ("small" | "medium")[],
                  isVideo: job.isVideo,
                },
                opts: {
                  jobId: `thumb-${job.mediaId}-${startTime}`,
                },
              }))
            );
            progress.thumbnailsGenerated += thumbJobs.length;
          } catch {
            // Fallback to direct generation if Redis is temporarily unavailable
            for (const job of thumbJobs) {
              const ok = await ThumbnailService.generateThumbnails(
                job.mediaId,
                job.sourcePath,
                ["small", "medium"],
                job.isVideo
              );
              if (ok) {
                progress.thumbnailsGenerated++;
                db.update(mediaItems)
                  .set({ hasThumbnail: true })
                  .where(eq(mediaItems.id, job.mediaId))
                  .run();
              }
            }
          }
        }

        const lastFile = chunk[chunk.length - 1]?.name;
        this.emitProgressIfDue(libraryId, progress, startTime, runtime, lastFile);

        // Cooperatively yield to event loop with configurable timer pause so HTTP traffic takes precedence
        await yieldToEventLoop(runtime.scanYieldMs);
      }
    }

    // Recurse into subdirectories
    for (const sub of subdirs) {
      await this.scanDirectory(
        sub,
        rootPath,
        spaceId,
        libraryId,
        scanType,
        progress,
        directoriesWithMedia,
        startTime,
        runtime
      );
    }
  }

  public static async buildMediaRecord(
    id: string,
    spaceId: string,
    libraryId: string,
    absolutePath: string,
    directoryPath: string,
    filename: string,
    relativePath: string,
    mediaType: MediaType,
    ext: string,
    fileStat: { size: number; birthtime: Date; mtime: Date }
  ): Promise<NewMediaItemDbRecord> {
    const mimeType = getMimeType(ext);
    const hash = await computeFileHash(absolutePath);

    let width: number | null = null;
    let height: number | null = null;
    let aspectRatio: number | null = null;
    let durationSeconds: number | null = null;
    let isAnimated = false;
    let takenAt: Date | null = null;
    let cameraMake: string | null = null;
    let cameraModel: string | null = null;
    let lensModel: string | null = null;
    let focalLength: number | null = null;
    let aperture: number | null = null;
    let iso: number | null = null;
    let shutterSpeed: string | null = null;
    let orientation: number = 1;
    let latitude: number | null = null;
    let longitude: number | null = null;
    let locationCity: string | null = null;
    let locationState: string | null = null;
    let locationCountry: string | null = null;
    let locationCountryCode: string | null = null;
    let locationName: string | null = null;
    let metadataJson: string | null = null;

    if (mediaType === MediaType.PHOTO) {
      const isRaw = RAW_EXTENSIONS.has(ext);
      let exifData: Record<string, unknown> | null = null;

      if (!isRaw) {
        // Fast header-first inspection via libvips (~2.5ms vs ~170ms disk scan by exifr)
        try {
          const meta = await withTimeout(
            sharp(absolutePath, { failOn: "none", limitInputPixels: false }).metadata(),
            2500,
            null
          );

          if (meta) {
            if (meta.width) width = meta.width;
            if (meta.height) height = meta.height;
            if (meta.orientation) orientation = meta.orientation;
            if (ext === ".gif" || (meta.pages && meta.pages > 1)) {
              isAnimated = true;
            }

            // Parse EXIF purely from extracted in-memory buffer when present
            // (strip 6-byte JPEG APP1 "Exif\0\0" prefix added by libvips/sharp so exifr sees raw TIFF header)
            if (meta.exif && meta.exif.byteLength > 0) {
              const exifBuffer =
                meta.exif.byteLength > 6 &&
                meta.exif.subarray(0, 6).toString("ascii") === "Exif\0\0"
                  ? meta.exif.subarray(6)
                  : meta.exif;
              try {
                exifData = await exifr.parse(exifBuffer, {
                  tiff: true,
                  exif: true,
                  gps: true,
                  iptc: false,
                  xmp: false,
                });
              } catch {
                // ignore and try bounded disk fallback below
              }
              if (!exifData) {
                try {
                  exifData = await withTimeout(
                    exifr.parse(absolutePath, {
                      tiff: true,
                      exif: true,
                      gps: true,
                      iptc: false,
                      xmp: false,
                    }),
                    2000,
                    null
                  );
                } catch {
                  // ignore unreadable embedded exif
                }
              }
            }
          }
        } catch {
          // ignore unreadable raster header
        }
      } else {
        // Camera RAW formats: parse EXIF/TIFF IFD headers with strict timeout
        try {
          exifData = await withTimeout(
            exifr.parse(absolutePath, {
              tiff: true,
              exif: true,
              gps: true,
              iptc: false,
              xmp: false,
            }),
            2500,
            null
          );
        } catch (exifErr) {
          log.debug({ file: absolutePath, exifErr }, "Could not parse RAW EXIF metadata");
        }
      }

      if (exifData) {
        metadataJson = sanitizeExifForJson(exifData);

        if (exifData.Make) cameraMake = String(exifData.Make).trim();
        if (exifData.Model) cameraModel = String(exifData.Model).trim();
        if (exifData.LensModel) lensModel = String(exifData.LensModel).trim();
        else if (exifData.Lens) lensModel = String(exifData.Lens).trim();
        if (typeof exifData.FocalLength === "number") focalLength = exifData.FocalLength;
        if (typeof exifData.FNumber === "number") aperture = exifData.FNumber;
        if (typeof exifData.ISO === "number") iso = exifData.ISO;
        if (exifData.ExposureTime) shutterSpeed = String(exifData.ExposureTime);
        if (typeof exifData.Orientation === "number" && exifData.Orientation >= 1) {
          orientation = exifData.Orientation;
        }
        if (typeof exifData.latitude === "number") latitude = exifData.latitude;
        if (typeof exifData.longitude === "number") longitude = exifData.longitude;

        if (exifData.DateTimeOriginal instanceof Date) {
          takenAt = exifData.DateTimeOriginal;
        } else if (exifData.CreateDate instanceof Date) {
          takenAt = exifData.CreateDate;
        } else if (exifData.ModifyDate instanceof Date) {
          takenAt = exifData.ModifyDate;
        }

        if (!width && typeof exifData.ExifImageWidth === "number") {
          width = exifData.ExifImageWidth;
        } else if (!width && typeof exifData.ImageWidth === "number") {
          width = exifData.ImageWidth;
        }
        if (!height && typeof exifData.ExifImageHeight === "number") {
          height = exifData.ExifImageHeight;
        } else if (!height && typeof exifData.ImageHeight === "number") {
          height = exifData.ImageHeight;
        }
      }

      // If Camera RAW had no dimensions in EXIF tags, inspect its embedded preview JPEG
      if (isRaw && (!width || !height)) {
        try {
          const thumbBuf = await withTimeout(exifr.thumbnail(absolutePath), 2000, undefined);
          if (thumbBuf && thumbBuf.byteLength > 0) {
            const thumbMeta = await sharp(Buffer.from(thumbBuf), { failOn: "none" }).metadata();
            if (thumbMeta.width) width = thumbMeta.width;
            if (thumbMeta.height) height = thumbMeta.height;
          }
        } catch {
          // ignore
        }
      }
    } else if (mediaType === MediaType.VIDEO) {
      try {
        const probe = await VideoThumbnailService.probeVideo(absolutePath, 4000);
        if (probe) {
          if (probe.width) width = probe.width;
          if (probe.height) height = probe.height;
          if (probe.durationSeconds) durationSeconds = probe.durationSeconds;
          if (probe.creationTime && !takenAt) takenAt = probe.creationTime;
          metadataJson = JSON.stringify({
            videoCodec: probe.videoCodec,
            audioCodec: probe.audioCodec,
            pixFmt: probe.pixFmt,
            formatName: probe.formatName,
          });
        }
      } catch {
        // ignore video probe failure cleanly
      }
    }

    // Account for EXIF rotation (orientations 5-8 swap width & height)
    if (width && height && height > 0) {
      const effectiveWidth = orientation >= 5 && orientation <= 8 ? height : width;
      const effectiveHeight = orientation >= 5 && orientation <= 8 ? width : height;
      width = effectiveWidth;
      height = effectiveHeight;
      aspectRatio = Number((width / height).toFixed(4));
    }

    if (!takenAt) {
      takenAt =
        fileStat.birthtime && fileStat.birthtime.getTime() > 0
          ? fileStat.birthtime
          : fileStat.mtime;
    }

    if (latitude !== null && longitude !== null) {
      const resolvedLocation = await GeocodingService.reverseGeocode(latitude, longitude);
      if (resolvedLocation) {
        locationCity = resolvedLocation.city;
        locationState = resolvedLocation.state;
        locationCountry = resolvedLocation.country;
        locationCountryCode = resolvedLocation.countryCode;
        locationName = resolvedLocation.locationName;
      }
    }

    return {
      id,
      spaceId,
      libraryId,
      directoryPath,
      filename,
      relativePath,
      absolutePath,
      mediaType,
      mimeType,
      sizeBytes: fileStat.size,
      width,
      height,
      aspectRatio,
      durationSeconds,
      takenAt,
      fileCreatedAt: fileStat.birthtime,
      fileModifiedAt: fileStat.mtime,
      hash,
      isFavorite: false,
      rating: 0,
      title: null,
      description: null,
      latitude,
      longitude,
      locationCity,
      locationState,
      locationCountry,
      locationCountryCode,
      locationName,
      cameraMake,
      cameraModel,
      lensModel,
      focalLength,
      aperture,
      iso,
      shutterSpeed,
      orientation,
      hasThumbnail: false,
      isAnimated,
      metadataJson,
      updatedAt: new Date(),
    };
  }

  public static async syncDirectoryAlbums(
    libraryId: string,
    spaceId: string,
    rootPath: string,
    directories: Set<string>
  ): Promise<void> {
    if (directories.size === 0) return;

    const dirList = Array.from(directories);
    for (let i = 0; i < dirList.length; i += 100) {
      const slice = dirList.slice(i, i + 100);
      db.transaction((tx) => {
        for (const dir of slice) {
          const dirName = basename(dir);
          const albumId = createHash("sha256")
            .update(`album:dir:${libraryId}:${dir}`)
            .digest("hex")
            .substring(0, 32);

          const firstMedia = tx
            .select({ id: mediaItems.id })
            .from(mediaItems)
            .where(and(eq(mediaItems.libraryId, libraryId), eq(mediaItems.directoryPath, dir)))
            .limit(1)
            .get();

          const existingAlbum = tx
            .select({ id: albums.id })
            .from(albums)
            .where(eq(albums.id, albumId))
            .get();

          if (!existingAlbum) {
            tx.insert(albums)
              .values({
                id: albumId,
                spaceId,
                name: dir === rootPath ? "Root Folder" : dirName,
                description: `Auto-generated folder album for ${dir}`,
                albumType: AlbumType.DIRECTORY,
                directoryPath: dir,
                libraryId,
                coverMediaId: firstMedia?.id || null,
              })
              .run();
          } else {
            tx.update(albums)
              .set({
                coverMediaId: firstMedia?.id || null,
                updatedAt: new Date(),
              })
              .where(eq(albums.id, albumId))
              .run();
          }
        }
      });
    }

    const { AlbumService } = await import("../../albums/service/album.service.js");
    AlbumService.invalidateDirectoryAlbumSync(spaceId);
  }

  /**
   * Reconciles DB records against files observed during a completed library scan.
   * Guards against transient read errors or unmounted root drives before confirming
   * missing candidates (`ENOENT`/`ENOTDIR`) and cleaning FTS, vectors, and caches.
   */
  private static async reconcileDeletedMedia(
    libraryId: string,
    spaceId: string,
    normalizedRootPath: string,
    runtime: ScanRuntimeState
  ): Promise<number> {
    if (!existsSync(normalizedRootPath)) {
      log.warn(
        { libraryId, rootPath: normalizedRootPath },
        "Skipping missing-file reconciliation: root path unavailable"
      );
      return 0;
    }

    if (runtime.failedDirectories.includes(normalizedRootPath)) {
      log.warn(
        { libraryId, rootPath: normalizedRootPath },
        "Skipping missing-file reconciliation: root directory read failed"
      );
      return 0;
    }

    const dbRows = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
        directoryPath: mediaItems.directoryPath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(eq(mediaItems.libraryId, libraryId))
      .all();

    if (dbRows.length === 0) return 0;

    // Protect large libraries from catastrophic pruning if a network/USB mount vanished as an empty directory
    if (runtime.seenMediaIds.size === 0 && dbRows.length >= 50) {
      log.warn(
        { libraryId, dbCount: dbRows.length, rootPath: normalizedRootPath },
        "Skipping missing-file reconciliation: entire large library appeared empty (possible unmounted volume)"
      );
      return 0;
    }

    const isInsideFailedDir = (dirPath: string): boolean => {
      if (runtime.failedDirectories.length === 0) return false;
      const normalizedDir = dirPath.normalize("NFC");
      for (const failed of runtime.failedDirectories) {
        if (normalizedDir === failed || normalizedDir.startsWith(failed + sep)) {
          return true;
        }
      }
      return false;
    };

    const candidates = dbRows.filter(
      (row) => !runtime.seenMediaIds.has(row.id) && !isInsideFailedDir(row.directoryPath)
    );

    if (candidates.length === 0) {
      if (runtime.failedDirectories.length === 0) {
        this.pruneEmptyDirectoryAlbums(libraryId);
      }
      return 0;
    }

    // Confirm absence on disk (`ENOENT`/`ENOTDIR` only) so transient locks or mid-scan writes never get deleted
    const confirmedMissing = (
      await mapWithConcurrency(candidates, INSPECT_CONCURRENCY, async (candidate) => {
        try {
          await stat(candidate.absolutePath);
          return null;
        } catch (err: unknown) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code === "ENOENT" || code === "ENOTDIR") {
            return candidate;
          }
          log.warn(
            { libraryId, path: candidate.absolutePath, code },
            "Preserving unreadable media record during reconciliation"
          );
          return null;
        }
      })
    ).filter((item): item is (typeof candidates)[number] => item !== null);

    if (confirmedMissing.length === 0) {
      return 0;
    }

    const removedIds = confirmedMissing.map((item) => item.id);
    const removedVideoIds = confirmedMissing
      .filter((item) => item.mediaType === MediaType.VIDEO)
      .map((item) => item.id);

    db.transaction((tx) => {
      for (let i = 0; i < removedIds.length; i += 200) {
        tx.delete(mediaItems)
          .where(inArray(mediaItems.id, removedIds.slice(i, i + 200)))
          .run();
      }

      // Backfill any person avatar whose thumbnailMediaId became NULL yet still has remaining faces
      tx.run(sql`
        UPDATE ${people}
        SET thumbnail_media_id = (
          SELECT ${mediaFaces.mediaId}
          FROM ${mediaFaces}
          WHERE ${mediaFaces.personId} = ${people.id}
          ORDER BY COALESCE(${mediaFaces.confidence}, 0) DESC
          LIMIT 1
        )
        WHERE ${people.spaceId} = ${spaceId}
          AND ${people.thumbnailMediaId} IS NULL
          AND EXISTS (
            SELECT 1 FROM ${mediaFaces} WHERE ${mediaFaces.personId} = ${people.id}
          )
      `);

      if (runtime.failedDirectories.length === 0) {
        this.pruneEmptyDirectoryAlbumsInTx(tx, libraryId);
      }
    });

    SearchIndexService.syncMediaIds(removedIds);
    VectorSearchService.invalidateSpace(spaceId);

    ThumbnailService.deleteThumbnailsForIds(removedIds).catch((err) => {
      log.warn({ libraryId, err }, "Failed background thumbnail cleanup for pruned media");
    });

    if (removedVideoIds.length > 0) {
      Promise.all(
        removedVideoIds.map((videoId) => VideoTranscodeService.deleteCachedVideo(videoId))
      ).catch((err) => {
        log.warn({ libraryId, err }, "Failed background video cache cleanup for pruned media");
      });
    }

    log.info(
      { libraryId, spaceId, prunedCount: removedIds.length },
      "Pruned deleted disk media records from library"
    );

    return removedIds.length;
  }

  private static pruneEmptyDirectoryAlbums(libraryId: string): void {
    db.transaction((tx) => {
      this.pruneEmptyDirectoryAlbumsInTx(tx, libraryId);
    });
  }

  private static pruneEmptyDirectoryAlbumsInTx(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    libraryId: string
  ): void {
    tx.delete(albums)
      .where(
        and(
          eq(albums.libraryId, libraryId),
          eq(albums.albumType, AlbumType.DIRECTORY),
          sql`NOT EXISTS (
            SELECT 1 FROM ${mediaItems}
            WHERE ${mediaItems.libraryId} = ${albums.libraryId}
              AND ${mediaItems.directoryPath} = ${albums.directoryPath}
          )`
        )
      )
      .run();
  }
}
