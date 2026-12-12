import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../common/db/index.js";
import { buildPaginationMeta } from "../../../common/utils/index.js";
import { tags, mediaTags } from "../schema/tag.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { ExploreRollupService } from "../../explore/service/explore-rollup.service.js";
import {
  TagRecord,
  CreateTagInput,
  PaginatedItemsResponse,
  UpdateTagInput,
} from "@repo/contracts";
import type { ListTagsQueryInput } from "../dto/tag.dto.js";
import { NotFoundError, BadRequestError } from "../../../common/errors/index.js";

export class TagService {
  public static async list(
    spaceId: string,
    query: Partial<ListTagsQueryInput> = {}
  ): Promise<PaginatedItemsResponse<TagRecord>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 100;
    const offset = (page - 1) * limit;
    const searchTerm = query.search?.trim();
    const searchPattern = searchTerm ? `%${searchTerm.toLowerCase()}%` : null;

    const conditions = [eq(tags.spaceId, spaceId)];
    if (searchPattern) {
      conditions.push(sql`LOWER(${tags.name}) LIKE ${searchPattern}`);
    }

    // O(log K) materialized count path: zero joins to media_tags / media_items
    if (ExploreRollupService.isTagsCountSynced(spaceId)) {
      const rows = db
        .select({
          id: tags.id,
          name: tags.name,
          color: tags.color,
          count: tags.activeMediaCount,
          totalCount: sql<number>`count(*) OVER()`,
          createdAt: tags.createdAt,
        })
        .from(tags)
        .where(and(...conditions))
        .orderBy(desc(tags.activeMediaCount), asc(tags.name))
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

    // First-boot / pre-backfill live fallback so users never see fake zero counts
    ExploreRollupService.scheduleRebuild(spaceId, ["tags"], { delayMs: 500 });
    return this.computeLiveList(spaceId, page, limit, searchPattern);
  }

  private static computeLiveList(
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
  }
}
