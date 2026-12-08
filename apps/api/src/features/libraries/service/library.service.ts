import { existsSync, mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { resolveDataDir } from "../../../common/config/index.js";
import { libraries, LibraryDbRecord } from "../schema/library.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { VideoThumbnailService } from "../../photos/service/video-thumbnail.service.js";
import { thumbnailQueue } from "../../../common/queue/index.js";
import {
  BrowseFilesystemResponse,
  CleanupThumbnailsResult,
  LibraryRecord,
  LibraryStorageStats,
  CreateLibraryInput,
  RegenerateThumbnailsResult,
  UpdateLibraryInput,
  ScanStatus,
  MediaType,
  ThumbnailCacheStats,
  UserRole,
} from "@repo/contracts";
import {
  NotFoundError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { browseServerFilesystem } from "../helper/library-fs.helper.js";

const log = createScopedLogger("LibraryService");

export class LibraryService {
  public static formatLibrary(
    r: LibraryDbRecord,
    extras?: { thumbnailCount?: number; coverMediaId?: string | null }
  ): LibraryRecord {
    return {
      id: r.id,
      spaceId: r.spaceId,
      name: r.name,
      path: r.path,
      isEnabled: Boolean(r.isEnabled),
      autoScan: Boolean(r.autoScan),
      lastScannedAt: r.lastScannedAt ? r.lastScannedAt.toISOString() : null,
      scanStatus: r.scanStatus as ScanStatus,
      itemCount: r.itemCount,
      thumbnailCount: extras?.thumbnailCount ?? 0,
      coverMediaId: extras?.coverMediaId ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  public static async list(spaceId: string): Promise<LibraryRecord[]> {
    const rows = db
      .select()
      .from(libraries)
      .where(eq(libraries.spaceId, spaceId))
      .orderBy(desc(libraries.createdAt))
      .all();

    if (rows.length === 0) return [];

    // Single covering-index query across idx_media_space_lib_thumb
    const thumbStats = db
      .select({
        libraryId: mediaItems.libraryId,
        thumbnailCount: sql<number>`count(CASE WHEN ${mediaItems.hasThumbnail} = 1 THEN 1 END)`,
        coverMediaId: sql<string | null>`min(CASE WHEN ${mediaItems.hasThumbnail} = 1 AND ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN ${mediaItems.id} END)`,
      })
      .from(mediaItems)
      .where(eq(mediaItems.spaceId, spaceId))
      .groupBy(mediaItems.libraryId)
      .all();

    const statsByLib = new Map<
      string,
      { thumbnailCount: number; coverMediaId: string | null }
    >();
    for (const s of thumbStats) {
      statsByLib.set(s.libraryId, {
        thumbnailCount: s.thumbnailCount,
        coverMediaId: s.coverMediaId || null,
      });
    }

    return rows.map((r) => this.formatLibrary(r, statsByLib.get(r.id)));
  }

  public static async getStats(spaceId: string): Promise<LibraryStorageStats> {
    const libAgg = db
      .select({ totalLibraries: sql<number>`count(*)` })
      .from(libraries)
      .where(eq(libraries.spaceId, spaceId))
      .get();

    const mediaAgg = db
      .select({
        totalMedia: sql<number>`count(*)`,
        activeMedia: sql<number>`count(CASE WHEN ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN 1 END)`,
        activePhotos: sql<number>`count(CASE WHEN ${mediaItems.mediaType} = 'photo' AND ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN 1 END)`,
        activeVideos: sql<number>`count(CASE WHEN ${mediaItems.mediaType} = 'video' AND ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN 1 END)`,
        archivedMedia: sql<number>`count(CASE WHEN ${mediaItems.isArchived} = 1 AND ${mediaItems.trashedAt} IS NULL THEN 1 END)`,
        trashedMedia: sql<number>`count(CASE WHEN ${mediaItems.trashedAt} IS NOT NULL THEN 1 END)`,
        totalSizeBytes: sql<number>`coalesce(sum(${mediaItems.sizeBytes}), 0)`,
        activeSizeBytes: sql<number>`coalesce(sum(CASE WHEN ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN ${mediaItems.sizeBytes} ELSE 0 END), 0)`,
      })
      .from(mediaItems)
      .where(eq(mediaItems.spaceId, spaceId))
      .get();

    return {
      totalLibraries: libAgg?.totalLibraries ?? 0,
      totalMedia: mediaAgg?.totalMedia ?? 0,
      activeMedia: mediaAgg?.activeMedia ?? 0,
      activePhotos: mediaAgg?.activePhotos ?? 0,
      activeVideos: mediaAgg?.activeVideos ?? 0,
      archivedMedia: mediaAgg?.archivedMedia ?? 0,
      trashedMedia: mediaAgg?.trashedMedia ?? 0,
      totalSizeBytes: mediaAgg?.totalSizeBytes ?? 0,
      activeSizeBytes: mediaAgg?.activeSizeBytes ?? 0,
    };
  }

  public static async getById(id: string, spaceId?: string): Promise<LibraryRecord> {
    const condition = spaceId
      ? and(eq(libraries.id, id), eq(libraries.spaceId, spaceId))
      : eq(libraries.id, id);
    const r = db.select().from(libraries).where(condition).get();
    if (!r) {
      throw new NotFoundError(`Library with ID ${id} not found`);
    }
    const thumbStat = db
      .select({
        thumbnailCount: sql<number>`count(CASE WHEN ${mediaItems.hasThumbnail} = 1 THEN 1 END)`,
        coverMediaId: sql<string | null>`min(CASE WHEN ${mediaItems.hasThumbnail} = 1 AND ${mediaItems.isArchived} = 0 AND ${mediaItems.trashedAt} IS NULL THEN ${mediaItems.id} END)`,
      })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, r.spaceId), eq(mediaItems.libraryId, r.id)))
      .get();

    return this.formatLibrary(r, thumbStat);
  }

  public static browseFilesystem(targetPath?: string): Promise<BrowseFilesystemResponse> {
    return browseServerFilesystem(targetPath);
  }

  public static async create(
    spaceId: string,
    input: CreateLibraryInput,
    userRole: UserRole = UserRole.USER
  ): Promise<LibraryRecord> {
    const requestedPath = input.path?.trim();
    const id = randomUUID();
    let resolvedPath: string;

    if (requestedPath) {
      if (userRole !== UserRole.ADMIN) {
        throw new ForbiddenError(
          "Only server administrators can attach external filesystem directories"
        );
      }
      resolvedPath = resolve(requestedPath);
      if (!existsSync(resolvedPath)) {
        throw new BadRequestError(`Directory path does not exist on disk: ${resolvedPath}`);
      }
      if (!statSync(resolvedPath).isDirectory()) {
        throw new BadRequestError(`Target path is not a directory: ${resolvedPath}`);
      }
    } else {
      // Non-admin users (or admins creating a private managed library) get an isolated Space directory
      resolvedPath = resolve(join(resolveDataDir("libraries"), spaceId, id));
      mkdirSync(resolvedPath, { recursive: true });
    }

    const existing = db
      .select({ id: libraries.id })
      .from(libraries)
      .where(and(eq(libraries.spaceId, spaceId), eq(libraries.path, resolvedPath)))
      .get();

    if (existing) {
      throw new ConflictError(`Directory path is already registered in this Space: ${resolvedPath}`);
    }

    db.insert(libraries)
      .values({
        id,
        spaceId,
        name: input.name.trim(),
        path: resolvedPath,
        isEnabled: true,
        autoScan: Boolean(input.autoScan),
        scanStatus: ScanStatus.IDLE,
        itemCount: 0,
      })
      .run();

    log.info({ id, spaceId, path: resolvedPath }, "Registered new library directory");
    const { AutoScanService } = await import("./auto-scan.service.js");
    void AutoScanService.refresh();
    return this.getById(id, spaceId);
  }

  public static async update(
    id: string,
    spaceId: string,
    input: UpdateLibraryInput
  ): Promise<LibraryRecord> {
    await this.getById(id, spaceId);

    const updates: {
      name?: string;
      isEnabled?: boolean;
      autoScan?: boolean;
      updatedAt: Date;
    } = { updatedAt: new Date() };

    if (typeof input.name === "string") {
      const trimmed = input.name.trim();
      if (!trimmed) {
        throw new BadRequestError("Library name cannot be empty");
      }
      updates.name = trimmed;
    }
    const watcherChanged =
      typeof input.isEnabled === "boolean" || typeof input.autoScan === "boolean";
    if (typeof input.isEnabled === "boolean") updates.isEnabled = input.isEnabled;
    if (typeof input.autoScan === "boolean") updates.autoScan = input.autoScan;

    db.update(libraries)
      .set(updates)
      .where(and(eq(libraries.id, id), eq(libraries.spaceId, spaceId)))
      .run();

    if (watcherChanged) {
      const { AutoScanService } = await import("./auto-scan.service.js");
      void AutoScanService.refresh();
    }
    return this.getById(id, spaceId);
  }

  public static async resetStaleScanningStatus(): Promise<number> {
    const result = db
      .update(libraries)
      .set({
        scanStatus: ScanStatus.IDLE,
        updatedAt: new Date(),
      })
      .where(eq(libraries.scanStatus, ScanStatus.SCANNING))
      .run();

    if (result.changes > 0) {
      log.info({ count: result.changes }, "Reset stale scanning status for libraries on boot");
    }
    return result.changes;
  }

  public static async delete(id: string, spaceId: string): Promise<void> {
    await this.getById(id, spaceId);

    const mediaIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.libraryId, id), eq(mediaItems.spaceId, spaceId)))
      .all()
      .map((r) => r.id);

    db.delete(libraries)
      .where(and(eq(libraries.id, id), eq(libraries.spaceId, spaceId)))
      .run();

    if (mediaIds.length > 0) {
      ThumbnailService.deleteThumbnailsForIds(mediaIds).catch((err) => {
        log.warn({ libraryId: id, err }, "Failed background thumbnail cleanup after library delete");
      });
    }

    log.info({ id, spaceId, detachedMedia: mediaIds.length }, "Deleted library directory registration");
    const { AutoScanService } = await import("./auto-scan.service.js");
    void AutoScanService.refresh();
  }

  public static async regenerateThumbnails(
    id: string,
    spaceId: string
  ): Promise<RegenerateThumbnailsResult> {
    await this.getById(id, spaceId);

    const items = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(and(eq(mediaItems.libraryId, id), eq(mediaItems.spaceId, spaceId)))
      .all();

    if (items.length === 0) {
      return { queuedCount: 0, deletedCount: 0 };
    }

    const mediaIds = items.map((i) => i.id);
    const deletedCount = await ThumbnailService.deleteThumbnailsForIds(mediaIds);

    db.update(mediaItems)
      .set({ hasThumbnail: false, updatedAt: new Date() })
      .where(and(eq(mediaItems.libraryId, id), eq(mediaItems.spaceId, spaceId)))
      .run();

    const queueableItems = VideoThumbnailService.isAvailable()
      ? items
      : items.filter((item) => item.mediaType !== MediaType.VIDEO);

    let queuedCount = 0;
    const stamp = Date.now();
    try {
      for (let i = 0; i < queueableItems.length; i += 200) {
        const chunk = queueableItems.slice(i, i + 200);
        await thumbnailQueue.addBulk(
          chunk.map((item) => ({
            name: "generate-thumbnail",
            data: {
              mediaId: item.id,
              sourcePath: item.absolutePath,
              sizes: ["small", "medium"] as ("small" | "medium")[],
              isVideo: item.mediaType === MediaType.VIDEO,
            },
            opts: { jobId: `regen-${item.id}-${stamp}` },
          }))
        );
        queuedCount += chunk.length;
      }
    } catch (err) {
      log.warn(
        { libraryId: id, err },
        "Could not queue thumbnail regeneration in Redis; thumbnails will regenerate on-demand"
      );
    }

    log.info({ libraryId: id, spaceId, deletedCount, queuedCount }, "Initiated library thumbnail regeneration");
    return { queuedCount, deletedCount };
  }

  public static async getThumbnailCacheStats(
    forceRefresh = false
  ): Promise<ThumbnailCacheStats> {
    return ThumbnailService.getCacheStats(forceRefresh);
  }

  public static async cleanupOrphanThumbnails(): Promise<CleanupThumbnailsResult> {
    const rows = db.select({ id: mediaItems.id }).from(mediaItems).all();
    const validIds = new Set(rows.map((r) => r.id));
    return ThumbnailService.cleanupOrphanThumbnails(validIds);
  }
}
