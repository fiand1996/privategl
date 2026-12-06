import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { extname, join, relative, basename, resolve } from "node:path";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { libraries } from "../schema/library.schema.js";
import { mediaItems, NewMediaItemDbRecord } from "../../photos/schema/photo.schema.js";
import { albums } from "../../albums/schema/album.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { VideoThumbnailService } from "../../photos/service/video-thumbnail.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { MlService } from "../../ml/service/ml.service.js";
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
import {
  PHOTO_EXTENSIONS,
  VIDEO_EXTENSIONS,
} from "../../../common/constants/media.constants.js";
import {
  mapWithConcurrency,
  yieldToEventLoop,
} from "../../../common/utils/async.utils.js";
import {
  generateDeterministicId,
  computeFileHash,
} from "../helper/scanner.helper.js";
import {
  buildConflictUpdateSet as buildRecordConflictUpdateSet,
  buildMediaRecord as buildScannedMediaRecord,
} from "../helper/scanner-media.helper.js";
import {
  PendingThumbJob,
  ScanRuntimeState,
  reconcileDeletedMedia,
  syncDirectoryAlbums as syncLibraryDirectoryAlbums,
} from "../helper/scanner-reconcile.helper.js";

const log = createScopedLogger("ScannerService");
const DIRECTORY_BATCH_SIZE = 32;

export { PHOTO_EXTENSIONS, VIDEO_EXTENSIONS, generateDeterministicId, computeFileHash };

export class ScannerService {
  private static activeScans = new Map<string, boolean>();
  private static activeProgress = new Map<string, ScanProgressEventData>();

  /** Shared column update payload for full rescans and file-replacement uploads. */
  public static buildConflictUpdateSet(record: NewMediaItemDbRecord) {
    return buildRecordConflictUpdateSet(record);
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
    const rootPath = resolve(library.path);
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
          path: rootPath,
          scanType,
          scanConcurrency: runtime.scanConcurrency,
          scanYieldMs: runtime.scanYieldMs,
        },
        "Starting library scan"
      );

      await this.scanDirectory(
        rootPath,
        rootPath,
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

      const prunedItems = await reconcileDeletedMedia(
        libraryId,
        library.spaceId,
        rootPath,
        runtime
      );

      await syncLibraryDirectoryAlbums(
        libraryId,
        library.spaceId,
        rootPath,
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

      const fullPath = join(dirPath, entry.name);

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

      // Load all existing items for THIS library + directory (including legacy NFC paths) in ONE SQLite query
      const dirNfc = dirPath.normalize("NFC");
      const dirFilter =
        dirNfc !== dirPath
          ? inArray(mediaItems.directoryPath, [dirPath, dirNfc])
          : eq(mediaItems.directoryPath, dirPath);

      const existingRows = db
        .select({
          id: mediaItems.id,
          directoryPath: mediaItems.directoryPath,
          absolutePath: mediaItems.absolutePath,
          fileModifiedAt: mediaItems.fileModifiedAt,
          hasThumbnail: mediaItems.hasThumbnail,
          trashedAt: mediaItems.trashedAt,
        })
        .from(mediaItems)
        .where(and(eq(mediaItems.libraryId, libraryId), dirFilter))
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
            // Fall back to legacy NFC-normalized keys if an older DB stored NFC paths for NFD disk entries
            const legacyRelNfc = relPath.normalize("NFC");
            const legacyFullNfc = file.fullPath.normalize("NFC");
            const preExisting =
              existingMap.get(deterministicId) ??
              existingByAbsPath.get(file.fullPath) ??
              (legacyRelNfc !== relPath
                ? existingMap.get(generateDeterministicId(libraryId, legacyRelNfc))
                : undefined) ??
              (legacyFullNfc !== file.fullPath
                ? existingByAbsPath.get(legacyFullNfc)
                : undefined);
            // Mark any directory-listed entry as seen so transient stat errors never prune live files
            runtime.seenMediaIds.add(deterministicId);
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
              const hasPathDrift = Boolean(
                existing &&
                  (existing.directoryPath !== dirPath || existing.absolutePath !== file.fullPath)
              );
              const hasModified =
                !existing ||
                hasPathDrift ||
                existing.fileModifiedAt.getTime() !== fileStat.mtime.getTime();

              if (hasModified && !hasPathDrift && existing) {
                // Invalidate cached small/medium/large variants before queuing updated media
                await ThumbnailService.deleteThumbnails(mediaId);
              }

              let record: NewMediaItemDbRecord | null = null;
              let isNew = false;

              if (hasModified || scanType === ScanType.FULL) {
                record = await buildScannedMediaRecord(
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
          }
        );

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
                  set: buildRecordConflictUpdateSet(record),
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
          await this.dispatchThumbnailJobs(thumbJobs, startTime, progress);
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

  private static async dispatchThumbnailJobs(
    thumbJobs: PendingThumbJob[],
    startTime: number,
    progress: ScanProgressEventData
  ): Promise<void> {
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

  public static buildMediaRecord(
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
    return buildScannedMediaRecord(
      id,
      spaceId,
      libraryId,
      absolutePath,
      directoryPath,
      filename,
      relativePath,
      mediaType,
      ext,
      fileStat
    );
  }

  public static syncDirectoryAlbums(
    libraryId: string,
    spaceId: string,
    rootPath: string,
    directories: Set<string>
  ): Promise<void> {
    return syncLibraryDirectoryAlbums(libraryId, spaceId, rootPath, directories);
  }
}
