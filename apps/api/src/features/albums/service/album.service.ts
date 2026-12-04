import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { randomUUID, createHash } from "node:crypto";
import { basename } from "node:path";
import { db } from "../../../common/db/index.js";
import { albums, albumMedia } from "../schema/album.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import {
  AlbumRecord,
  AlbumSortBy,
  AlbumType,
  AlbumUpdatedAction,
  type AlbumUpdatedSseData,
  AlbumsListResponse,
  CreateVirtualAlbumInput,
  QueryAlbumsInput,
  SortOrder,
  SseEventType,
  UpdateVirtualAlbumInput,
  MediaItemRecord,
} from "@repo/contracts";
import { NotFoundError, BadRequestError } from "../../../common/errors/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";

const DIRECTORY_SYNC_TTL_MS = 5 * 60_000;

export class AlbumService {
  private static directorySyncTimestamps = new Map<string, number>();

  public static invalidateDirectoryAlbumSync(spaceId?: string): void {
    if (spaceId) {
      this.directorySyncTimestamps.delete(spaceId);
    } else {
      this.directorySyncTimestamps.clear();
    }
  }

  /**
   * Automatically discovers and registers missing directory albums from active mediaItems in a Space.
   * Throttled per space (5m TTL, invalidated after scans/uploads/moves) to keep page-1 loads fast.
   */
  public static ensureDirectoryAlbumsExist(
    spaceId: string,
    force = false
  ): void {
    const now = Date.now();
    const lastSynced = this.directorySyncTimestamps.get(spaceId);
    if (!force && lastSynced && now - lastSynced < DIRECTORY_SYNC_TTL_MS) {
      return;
    }

    const spaceLibraries = db
      .select({ id: libraries.id })
      .from(libraries)
      .where(eq(libraries.spaceId, spaceId))
      .all()
      .map((l) => l.id);

    this.directorySyncTimestamps.set(spaceId, now);
    if (spaceLibraries.length === 0) return;

    const missingDirs = db
      .select({
        libraryId: mediaItems.libraryId,
        directoryPath: mediaItems.directoryPath,
        coverMediaId: sql<string>`min(${mediaItems.id})`,
      })
      .from(mediaItems)
      .where(
        and(
          inArray(mediaItems.libraryId, spaceLibraries),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition(),
          sql`NOT EXISTS (
            SELECT 1 FROM albums a
            WHERE a.space_id = ${spaceId}
              AND a.album_type = 'directory'
              AND a.library_id = ${mediaItems.libraryId}
              AND a.directory_path = ${mediaItems.directoryPath}
          )`
        )
      )
      .groupBy(mediaItems.libraryId, mediaItems.directoryPath)
      .all();

    if (missingDirs.length === 0) return;

    db.transaction((tx) => {
      for (const item of missingDirs) {
        const albumId = createHash("sha256")
          .update(`album:dir:${item.libraryId}:${item.directoryPath}`)
          .digest("hex")
          .substring(0, 32);

        const dirName = basename(item.directoryPath) || "Root Folder";

        tx.insert(albums)
          .values({
            id: albumId,
            spaceId,
            name: dirName,
            description: `Auto-generated folder album for ${item.directoryPath}`,
            albumType: AlbumType.DIRECTORY,
            directoryPath: item.directoryPath,
            libraryId: item.libraryId,
            coverMediaId: item.coverMediaId,
          })
          .onConflictDoNothing()
          .run();
      }
    });
  }

  public static async list(
    spaceId: string,
    query: QueryAlbumsInput = {}
  ): Promise<AlbumsListResponse> {
    const {
      type,
      page = 1,
      limit = 48,
      search,
      sortBy = AlbumSortBy.CREATED_AT,
      sortOrder = SortOrder.DESC,
    } = query;

    const safePage = Math.max(1, page);
    const safeLimit = Math.min(Math.max(1, limit), 120);
    const offset = (safePage - 1) * safeLimit;

    if ((!type || type === AlbumType.DIRECTORY) && safePage === 1 && !search?.trim()) {
      this.ensureDirectoryAlbumsExist(spaceId);
    }

    // Directory albums within active Space with >= 1 active photo/video (Strict Hide)
    const activeDirectoryFilter = and(
      eq(albums.spaceId, spaceId),
      eq(albums.albumType, AlbumType.DIRECTORY),
      sql`EXISTS (
        SELECT 1 FROM media_items m
        WHERE m.space_id = ${spaceId}
          AND m.library_id = ${albums.libraryId}
          AND m.directory_path = ${albums.directoryPath}
          AND m.is_archived = 0
          AND m.trashed_at IS NULL
      )`
    );

    const searchFilter = search?.trim()
      ? sql`(lower(${albums.name}) LIKE ${`%${search.trim().toLowerCase()}%`} OR lower(COALESCE(${albums.description}, '')) LIKE ${`%${search.trim().toLowerCase()}%`})`
      : undefined;

    // Compute accurate tab counts (respecting active search term if provided)
    const directoryCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(albums)
        .where(searchFilter ? and(activeDirectoryFilter, searchFilter) : activeDirectoryFilter)
        .get()?.count || 0;

    const virtualBaseFilter = and(
      eq(albums.spaceId, spaceId),
      eq(albums.albumType, AlbumType.VIRTUAL)
    );
    const virtualCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(albums)
        .where(searchFilter ? and(virtualBaseFilter, searchFilter) : virtualBaseFilter)
        .get()?.count || 0;

    const smartBaseFilter = and(
      eq(albums.spaceId, spaceId),
      eq(albums.albumType, AlbumType.SMART)
    );
    const smartCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(albums)
        .where(searchFilter ? and(smartBaseFilter, searchFilter) : smartBaseFilter)
        .get()?.count || 0;

    const typeFilter =
      type === AlbumType.DIRECTORY
        ? activeDirectoryFilter
        : type === AlbumType.VIRTUAL
          ? virtualBaseFilter
          : type === AlbumType.SMART
            ? smartBaseFilter
            : or(activeDirectoryFilter, virtualBaseFilter, smartBaseFilter);

    const whereClause = searchFilter ? and(typeFilter, searchFilter) : typeFilter;

    const total =
      type === AlbumType.DIRECTORY
        ? directoryCount
        : type === AlbumType.VIRTUAL
          ? virtualCount
          : type === AlbumType.SMART
            ? smartCount
            : directoryCount + virtualCount + smartCount;

    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    const orderColumn =
      sortBy === AlbumSortBy.NAME
        ? albums.name
        : sortBy === AlbumSortBy.UPDATED_AT
          ? albums.updatedAt
          : albums.createdAt;
    const orderExpr = sortOrder === SortOrder.ASC ? asc(orderColumn) : desc(orderColumn);
    const tieOrderExpr = sortOrder === SortOrder.ASC ? asc(albums.id) : desc(albums.id);

    const rows = db
      .select()
      .from(albums)
      .where(whereClause)
      .orderBy(orderExpr, tieOrderExpr)
      .limit(safeLimit)
      .offset(offset)
      .all();

    if (rows.length === 0) {
      return {
        items: [],
        pagination: {
          page: safePage,
          limit: safeLimit,
          total,
          totalPages,
          hasNext: safePage < totalPages,
          hasPrev: safePage > 1,
        },
        counts: {
          directory: directoryCount,
          virtual: virtualCount,
          smart: smartCount,
        },
      };
    }

    // Batch count & cover ONLY for the current page's <=48 albums!
    const pageDirs = rows.filter(
      (r): r is typeof r & { directoryPath: string } =>
        r.albumType === AlbumType.DIRECTORY && Boolean(r.directoryPath)
    );
    const pageDirPaths = Array.from(new Set(pageDirs.map((r) => r.directoryPath)));
    const pageLibraryIds = Array.from(
      new Set(pageDirs.map((r) => r.libraryId).filter((id): id is string => Boolean(id)))
    );

    const dirStats = new Map<string, { count: number; fallbackCoverId: string | null }>();
    if (pageDirPaths.length > 0) {
      const dirCountRows = db
        .select({
          libraryId: mediaItems.libraryId,
          directoryPath: mediaItems.directoryPath,
          count: sql<number>`count(*)`,
          fallbackCoverId: sql<string>`min(${mediaItems.id})`,
        })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.spaceId, spaceId),
            ...(pageLibraryIds.length > 0 ? [inArray(mediaItems.libraryId, pageLibraryIds)] : []),
            inArray(mediaItems.directoryPath, pageDirPaths),
            activeMediaCondition()
          )
        )
        .groupBy(mediaItems.libraryId, mediaItems.directoryPath)
        .all();

      for (const r of dirCountRows) {
        dirStats.set(`${r.libraryId}::${r.directoryPath}`, {
          count: r.count,
          fallbackCoverId: r.fallbackCoverId || null,
        });
      }
    }

    const pageVirtualIds = rows
      .filter((r) => r.albumType === AlbumType.VIRTUAL)
      .map((r) => r.id);

    const virtualStats = new Map<string, { count: number; fallbackCoverId: string | null }>();
    if (pageVirtualIds.length > 0) {
      const virtualCountRows = db
        .select({
          albumId: albumMedia.albumId,
          count: sql<number>`count(*)`,
          fallbackCoverId: sql<string>`min(${mediaItems.id})`,
        })
        .from(albumMedia)
        .innerJoin(
          mediaItems,
          and(
            eq(albumMedia.mediaId, mediaItems.id),
            eq(mediaItems.spaceId, spaceId),
            activeMediaCondition()
          )
        )
        .where(inArray(albumMedia.albumId, pageVirtualIds))
        .groupBy(albumMedia.albumId)
        .all();

      for (const r of virtualCountRows) {
        virtualStats.set(r.albumId, {
          count: r.count,
          fallbackCoverId: r.fallbackCoverId || null,
        });
      }
    }

    const smartStats = new Map<string, { count: number; fallbackCoverId: string | null }>();
    const pageSmartRows = rows.filter((r) => r.albumType === AlbumType.SMART);
    if (pageSmartRows.length > 0) {
      await Promise.all(
        pageSmartRows.map(async (r) => {
          const rule = PhotoService.parseSmartRule(r.smartQueryJson);
          const stat = await PhotoService.getSmartAlbumStats(spaceId, rule);
          smartStats.set(r.id, stat);
        })
      );
    }

    const candidateCoverIds = new Set<string>();
    for (const row of rows) {
      if (row.coverMediaId) candidateCoverIds.add(row.coverMediaId);
      const fallback =
        row.albumType === AlbumType.DIRECTORY && row.directoryPath
          ? dirStats.get(`${row.libraryId}::${row.directoryPath}`)?.fallbackCoverId
          : row.albumType === AlbumType.SMART
            ? smartStats.get(row.id)?.fallbackCoverId
            : virtualStats.get(row.id)?.fallbackCoverId;
      if (fallback) candidateCoverIds.add(fallback);
    }

    const coverIds = Array.from(candidateCoverIds);
    const coverMap = new Map<string, MediaItemRecord>();
    if (coverIds.length > 0) {
      const coverRows = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.spaceId, spaceId),
            inArray(mediaItems.id, coverIds),
            isNull(mediaItems.trashedAt)
          )
        )
        .all();
      for (const cr of coverRows) {
        coverMap.set(cr.id, PhotoService.formatMediaItem(cr));
      }
    }

    const items = rows.map((row) => {
      const stats =
        row.albumType === AlbumType.DIRECTORY && row.directoryPath
          ? dirStats.get(`${row.libraryId}::${row.directoryPath}`)
          : row.albumType === AlbumType.SMART
            ? smartStats.get(row.id)
            : virtualStats.get(row.id);

      const itemCount = stats?.count || 0;
      const explicitCover = row.coverMediaId ? coverMap.get(row.coverMediaId) : undefined;
      const fallbackCover = stats?.fallbackCoverId
        ? coverMap.get(stats.fallbackCoverId)
        : undefined;
      const coverItem = explicitCover || fallbackCover || null;

      return {
        id: row.id,
        name: row.name,
        description: row.description,
        albumType: row.albumType as AlbumType,
        directoryPath: row.directoryPath,
        libraryId: row.libraryId,
        coverMediaId: coverItem ? coverItem.id : null,
        smartQuery:
          row.albumType === AlbumType.SMART
            ? PhotoService.parseSmartRule(row.smartQueryJson)
            : null,
        coverItem,
        itemCount,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return {
      items,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        hasNext: safePage < totalPages,
        hasPrev: safePage > 1,
      },
      counts: {
        directory: directoryCount,
        virtual: virtualCount,
        smart: smartCount,
      },
    };
  }

  public static async getById(id: string, spaceId: string): Promise<AlbumRecord> {
    const row = db
      .select()
      .from(albums)
      .where(and(eq(albums.id, id), eq(albums.spaceId, spaceId)))
      .get();
    if (!row) throw new NotFoundError(`Album with ID ${id} not found`);

    const smartQuery =
      row.albumType === AlbumType.SMART
        ? PhotoService.parseSmartRule(row.smartQueryJson)
        : null;

    let itemCount: number;
    let fallbackCoverId: string | null = null;
    let coverItem: MediaItemRecord | null = null;

    if (row.albumType === AlbumType.SMART) {
      const smartStats = await PhotoService.getSmartAlbumStats(spaceId, smartQuery);
      itemCount = smartStats.count;
      fallbackCoverId = smartStats.fallbackCoverId;
    } else if (row.albumType === AlbumType.DIRECTORY && row.directoryPath) {
      itemCount = db
        .select({ count: sql<number>`count(*)` })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.spaceId, spaceId),
            row.libraryId ? eq(mediaItems.libraryId, row.libraryId) : eq(mediaItems.spaceId, spaceId),
            eq(mediaItems.directoryPath, row.directoryPath),
            activeMediaCondition()
          )
        )
        .get()?.count || 0;
    } else {
      itemCount = db
        .select({ count: sql<number>`count(*)` })
        .from(albumMedia)
        .innerJoin(
          mediaItems,
          and(
            eq(albumMedia.mediaId, mediaItems.id),
            eq(mediaItems.spaceId, spaceId),
            activeMediaCondition()
          )
        )
        .where(eq(albumMedia.albumId, row.id))
        .get()?.count || 0;
    }

    const effectiveCoverId = row.coverMediaId || fallbackCoverId;
    if (effectiveCoverId) {
      const coverRow = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.id, effectiveCoverId),
            eq(mediaItems.spaceId, spaceId),
            row.albumType === AlbumType.SMART
              ? isNull(mediaItems.trashedAt)
              : activeMediaCondition()
          )
        )
        .get();
      if (coverRow) {
        coverItem = PhotoService.formatMediaItem(coverRow);
      }
    }

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      albumType: row.albumType as AlbumType,
      directoryPath: row.directoryPath,
      libraryId: row.libraryId,
      coverMediaId: coverItem ? coverItem.id : row.coverMediaId,
      smartQuery,
      coverItem,
      itemCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private static filterOwnedMediaIds(spaceId: string, rawIds: string[]): string[] {
    const uniqueIds = Array.from(new Set(rawIds));
    if (uniqueIds.length === 0) return [];
    const ownedIds: string[] = [];
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice)))
        .all();
      for (const row of batch) ownedIds.push(row.id);
    }
    return ownedIds;
  }

  public static async create(
    spaceId: string,
    input: CreateVirtualAlbumInput
  ): Promise<AlbumRecord> {
    const id = randomUUID();
    const isSmart = Boolean(input.smartQuery);
    const validMediaIds =
      !isSmart && input.mediaIds && input.mediaIds.length > 0
        ? this.filterOwnedMediaIds(spaceId, input.mediaIds)
        : [];

    let coverMediaId: string | null = null;
    if (input.coverMediaId) {
      const coverOwned = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.id, input.coverMediaId), eq(mediaItems.spaceId, spaceId)))
        .get();
      if (coverOwned) coverMediaId = coverOwned.id;
    } else if (validMediaIds.length > 0) {
      coverMediaId = validMediaIds[0];
    }

    const uniqueMediaIds = Array.from(new Set(validMediaIds));

    db.transaction((tx) => {
      tx.insert(albums)
        .values({
          id,
          spaceId,
          name: input.name,
          description: input.description || null,
          albumType: isSmart ? AlbumType.SMART : AlbumType.VIRTUAL,
          directoryPath: null,
          libraryId: null,
          coverMediaId,
          smartQueryJson: input.smartQuery ? JSON.stringify(input.smartQuery) : null,
        })
        .run();

      const CHUNK_SIZE = 500;
      for (let i = 0; i < uniqueMediaIds.length; i += CHUNK_SIZE) {
        const chunk = uniqueMediaIds.slice(i, i + CHUNK_SIZE).map((mediaId, idx) => ({
          albumId: id,
          mediaId,
          position: i + idx,
        }));
        tx.insert(albumMedia).values(chunk).onConflictDoNothing().run();
      }
    });

    sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
      spaceId,
      albumId: id,
      action: AlbumUpdatedAction.CREATED,
    });
    return this.getById(id, spaceId);
  }

  public static async update(
    id: string,
    spaceId: string,
    input: UpdateVirtualAlbumInput
  ): Promise<AlbumRecord> {
    const existing = await this.getById(id, spaceId);
    if (
      existing.albumType !== AlbumType.VIRTUAL &&
      existing.albumType !== AlbumType.SMART
    ) {
      throw new BadRequestError("Only virtual or smart albums can be updated directly");
    }

    if (
      existing.albumType === AlbumType.SMART &&
      ((input.addMediaIds && input.addMediaIds.length > 0) ||
        (input.removeMediaIds && input.removeMediaIds.length > 0))
    ) {
      throw new BadRequestError(
        "Cannot manually add or remove items in a Smart Album"
      );
    }

    const updates: {
      name?: string;
      description?: string | null;
      coverMediaId?: string | null;
      smartQueryJson?: string | null;
      updatedAt: Date;
    } = { updatedAt: new Date() };

    if (typeof input.name === "string") updates.name = input.name;
    if (typeof input.description !== "undefined") updates.description = input.description;
    if (typeof input.coverMediaId !== "undefined") updates.coverMediaId = input.coverMediaId;
    if (existing.albumType === AlbumType.SMART && input.smartQuery) {
      updates.smartQueryJson = JSON.stringify(input.smartQuery);
    }

    const validAddIds =
      existing.albumType === AlbumType.VIRTUAL &&
      input.addMediaIds &&
      input.addMediaIds.length > 0
        ? this.filterOwnedMediaIds(spaceId, input.addMediaIds)
        : [];

    db.transaction((tx) => {
      tx.update(albums)
        .set(updates)
        .where(and(eq(albums.id, id), eq(albums.spaceId, spaceId)))
        .run();

      const CHUNK_SIZE = 500;
      for (let i = 0; i < validAddIds.length; i += CHUNK_SIZE) {
        const chunk = validAddIds.slice(i, i + CHUNK_SIZE).map((mediaId) => ({
          albumId: id,
          mediaId,
        }));
        tx.insert(albumMedia).values(chunk).onConflictDoNothing().run();
      }

      if (
        existing.albumType === AlbumType.VIRTUAL &&
        input.removeMediaIds &&
        input.removeMediaIds.length > 0
      ) {
        const uniqueRemoveIds = Array.from(new Set(input.removeMediaIds));
        for (let i = 0; i < uniqueRemoveIds.length; i += 400) {
          tx.delete(albumMedia)
            .where(
              and(
                eq(albumMedia.albumId, id),
                inArray(albumMedia.mediaId, uniqueRemoveIds.slice(i, i + 400))
              )
            )
            .run();
        }
      }
    });

    sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
      spaceId,
      albumId: id,
      action: AlbumUpdatedAction.UPDATED,
    });
    return this.getById(id, spaceId);
  }

  public static async delete(id: string, spaceId: string): Promise<void> {
    const existing = await this.getById(id, spaceId);
    if (
      existing.albumType !== AlbumType.VIRTUAL &&
      existing.albumType !== AlbumType.SMART
    ) {
      throw new BadRequestError("Directory albums cannot be deleted directly; remove from disk instead");
    }

    db.delete(albums).where(and(eq(albums.id, id), eq(albums.spaceId, spaceId))).run();
    sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
      spaceId,
      albumId: id,
      action: AlbumUpdatedAction.DELETED,
    });
  }
}
