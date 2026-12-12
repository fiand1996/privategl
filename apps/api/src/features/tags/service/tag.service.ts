import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../common/db/index.js";
import { buildPaginationMeta } from "../../../common/utils/index.js";
import { tags, mediaTags } from "../schema/tag.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  TagRecord,
  CreateTagInput,
  PaginatedItemsResponse,
  SseEventType,
  UpdateTagInput,
} from "@repo/contracts";
import type { ListTagsQueryInput } from "../dto/tag.dto.js";
import { NotFoundError, BadRequestError } from "../../../common/errors/index.js";

const TAG_LIST_CACHE_TTL_MS = 5 * 60_000;
const TAG_ML_REVALIDATE_COOLDOWN_MS = 30_000;

interface TagListCacheEntry {
  data: PaginatedItemsResponse<TagRecord>;
  computedAt: number;
  expiresAt: number;
  dirty: boolean;
}

export class TagService {
  private static listCache = new Map<string, TagListCacheEntry>();
  private static listEpochs = new Map<string, number>();
  private static listDirtyEpochs = new Map<string, number>();
  private static cacheListenerRegistered = false;

  private static ensureCacheListener(): void {
    if (this.cacheListenerRegistered) return;
    this.cacheListenerRegistered = true;
    sseManager.onBroadcast((event, data) => {
      if (
        event === SseEventType.PING ||
        event === SseEventType.SYSTEM_NOTICE ||
        event === SseEventType.ML_UPDATED ||
        event === SseEventType.PEOPLE_UPDATED ||
        event === SseEventType.ALBUM_UPDATED
      ) {
        return;
      }
      if (event === SseEventType.SCAN_PROGRESS) {
        const status = (data as { status?: string })?.status;
        if (status && status !== "completed" && status !== "failed") return;
      }
      const payload = data as { spaceId?: string; source?: string } | undefined;
      const spaceId = payload?.spaceId;
      if (event === SseEventType.TAG_UPDATED && payload?.source === "ml") {
        this.markCacheDirty(spaceId);
        return;
      }
      this.invalidateCache(spaceId);
    });
  }

  private static markCacheDirty(spaceId?: string): void {
    if (spaceId) {
      this.listDirtyEpochs.set(spaceId, (this.listDirtyEpochs.get(spaceId) ?? 0) + 1);
      const prefix = `${spaceId}:`;
      for (const [key, entry] of this.listCache.entries()) {
        if (key.startsWith(prefix)) entry.dirty = true;
      }
      return;
    }
    for (const [key, entry] of this.listCache.entries()) {
      const sid = key.slice(0, key.indexOf(":"));
      this.listDirtyEpochs.set(sid, (this.listDirtyEpochs.get(sid) ?? 0) + 1);
      entry.dirty = true;
    }
  }

  public static invalidateCache(spaceId?: string): void {
    if (spaceId) {
      this.listEpochs.set(spaceId, (this.listEpochs.get(spaceId) ?? 0) + 1);
      const prefix = `${spaceId}:`;
      for (const key of this.listCache.keys()) {
        if (key.startsWith(prefix)) this.listCache.delete(key);
      }
      return;
    }
    for (const key of this.listCache.keys()) {
      const sid = key.slice(0, key.indexOf(":"));
      this.listEpochs.set(sid, (this.listEpochs.get(sid) ?? 0) + 1);
    }
    this.listCache.clear();
  }

  public static async list(
    spaceId: string,
    query: Partial<ListTagsQueryInput> = {}
  ): Promise<PaginatedItemsResponse<TagRecord>> {
    this.ensureCacheListener();
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    const searchTerm = query.search?.trim();
    const searchPattern = searchTerm ? `%${searchTerm.toLowerCase()}%` : null;

    const isCacheable = !searchPattern && page === 1 && limit <= 100;
    const cacheKey = isCacheable ? `${spaceId}:${limit}` : null;

    if (cacheKey) {
      const now = Date.now();
      const cached = this.listCache.get(cacheKey);
      if (cached && cached.expiresAt > now) {
        if (cached.dirty && now - cached.computedAt >= TAG_ML_REVALIDATE_COOLDOWN_MS) {
          // Stale-while-revalidate on next tick so ML bursts never block the response
          setImmediate(() => {
            try {
              const startHard = this.listEpochs.get(spaceId) ?? 0;
              const startDirty = this.listDirtyEpochs.get(spaceId) ?? 0;
              const fresh = this.computeList(spaceId, page, limit, null);
              if ((this.listEpochs.get(spaceId) ?? 0) === startHard) {
                const ts = Date.now();
                this.listCache.set(cacheKey, {
                  data: fresh,
                  computedAt: ts,
                  expiresAt: ts + TAG_LIST_CACHE_TTL_MS,
                  dirty: (this.listDirtyEpochs.get(spaceId) ?? 0) !== startDirty,
                });
              }
            } catch {
              // ignore background refresh failure
            }
          });
        }
        return cached.data;
      }
    }

    const startHard = this.listEpochs.get(spaceId) ?? 0;
    const startDirty = this.listDirtyEpochs.get(spaceId) ?? 0;
    const result = this.computeList(spaceId, page, limit, searchPattern);

    if (cacheKey && (this.listEpochs.get(spaceId) ?? 0) === startHard) {
      const now = Date.now();
      this.listCache.set(cacheKey, {
        data: result,
        computedAt: now,
        expiresAt: now + TAG_LIST_CACHE_TTL_MS,
        dirty: (this.listDirtyEpochs.get(spaceId) ?? 0) !== startDirty,
      });
    }

    return result;
  }

  private static computeList(
    spaceId: string,
    page: number,
    limit: number,
    searchPattern: string | null
  ): PaginatedItemsResponse<TagRecord> {
    const offset = (page - 1) * limit;

    const conditions = [eq(tags.spaceId, spaceId)];
    if (searchPattern) {
      conditions.push(sql`LOWER(${tags.name}) LIKE ${searchPattern}`);
    }

    // Fast O(log N) index probes: if this Space has no archived or trashed media,
    // every media_tags row for its tags belongs to an active item so we can skip
    // joining media_items completely. When hidden items exist, include mediaItems.spaceId
    // in the LEFT JOIN so SQLite uses covering index idx_media_id_space_active (0 heap reads).
    const hasArchived =
      db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), eq(mediaItems.isArchived, true)))
        .limit(1)
        .get() !== undefined;
    const hasTrashed =
      !hasArchived &&
      db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), isNotNull(mediaItems.trashedAt)))
        .limit(1)
        .get() !== undefined;
    const hasHiddenMedia = hasArchived || hasTrashed;

    const rows = hasHiddenMedia
      ? db
          .select({
            id: tags.id,
            name: tags.name,
            color: tags.color,
            count: sql<number>`count(${mediaItems.id})`,
            totalCount: sql<number>`count(*) OVER()`,
            createdAt: tags.createdAt,
          })
          .from(tags)
          .leftJoin(mediaTags, eq(tags.id, mediaTags.tagId))
          .leftJoin(
            mediaItems,
            and(
              eq(mediaTags.mediaId, mediaItems.id),
              eq(mediaItems.spaceId, spaceId),
              activeMediaCondition()
            )
          )
          .where(and(...conditions))
          .groupBy(tags.id)
          .orderBy(desc(sql`count(${mediaItems.id})`), asc(tags.name))
          .limit(limit)
          .offset(offset)
          .all()
      : db
          .select({
            id: tags.id,
            name: tags.name,
            color: tags.color,
            count: sql<number>`count(${mediaTags.mediaId})`,
            totalCount: sql<number>`count(*) OVER()`,
            createdAt: tags.createdAt,
          })
          .from(tags)
          .leftJoin(mediaTags, eq(tags.id, mediaTags.tagId))
          .where(and(...conditions))
          .groupBy(tags.id)
          .orderBy(desc(sql`count(${mediaTags.mediaId})`), asc(tags.name))
          .limit(limit)
          .offset(offset)
          .all();

    let total = 0;
    if (rows.length > 0) {
      total = rows[0]!.totalCount;
    } else if (page > 1) {
      total =
        db
          .select({ count: sql<number>`count(*)` })
          .from(tags)
          .where(and(...conditions))
          .get()?.count ?? 0;
    }

    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        color: r.color,
        mediaCount: r.count,
        createdAt: r.createdAt.toISOString(),
      })),
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  public static async getById(id: string, spaceId?: string): Promise<TagRecord> {
    const r = db
      .select()
      .from(tags)
      .where(spaceId ? and(eq(tags.id, id), eq(tags.spaceId, spaceId)) : eq(tags.id, id))
      .get();
    if (!r) throw new NotFoundError(`Tag with ID ${id} not found`);

    const count = db
      .select({ count: sql<number>`count(${mediaItems.id})` })
      .from(mediaTags)
      .innerJoin(
        mediaItems,
        and(eq(mediaTags.mediaId, mediaItems.id), eq(mediaItems.spaceId, r.spaceId), activeMediaCondition())
      )
      .where(eq(mediaTags.tagId, id))
      .get()?.count || 0;

    return {
      id: r.id,
      name: r.name,
      color: r.color,
      mediaCount: count,
      createdAt: r.createdAt.toISOString(),
    };
  }

  public static async create(spaceId: string, input: CreateTagInput): Promise<TagRecord> {
    const name = input.name.trim();
    const existing = db
      .select()
      .from(tags)
      .where(and(eq(tags.spaceId, spaceId), eq(tags.name, name)))
      .get();
    if (existing) {
      throw new BadRequestError(`Tag "${name}" already exists in this Space`);
    }

    const id = randomUUID();
    db.insert(tags)
      .values({
        id,
        spaceId,
        name,
        color: input.color || null,
      })
      .run();

    this.invalidateCache(spaceId);
    return this.getById(id, spaceId);
  }

  public static async update(
    id: string,
    spaceId: string,
    input: UpdateTagInput
  ): Promise<TagRecord> {
    await this.getById(id, spaceId);

    const updates: { name?: string; color?: string | null } = {};
    if (input.name) updates.name = input.name.trim();
    if (typeof input.color !== "undefined") updates.color = input.color;

    db.update(tags)
      .set(updates)
      .where(and(eq(tags.id, id), eq(tags.spaceId, spaceId)))
      .run();
    if (updates.name) {
      SearchIndexService.syncByTagId(id);
    }
    this.invalidateCache(spaceId);
    return this.getById(id, spaceId);
  }

  public static async delete(id: string, spaceId: string): Promise<void> {
    await this.getById(id, spaceId);
    const affectedIds = db
      .select({ mediaId: mediaTags.mediaId })
      .from(mediaTags)
      .where(eq(mediaTags.tagId, id))
      .all()
      .map((r) => r.mediaId);
    db.delete(tags).where(and(eq(tags.id, id), eq(tags.spaceId, spaceId))).run();
    if (affectedIds.length > 0) {
      SearchIndexService.syncMediaIds(affectedIds);
    }
    this.invalidateCache(spaceId);
  }
}
