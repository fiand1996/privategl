import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../../../common/db/index.js";
import { buildPaginationMeta } from "../../../common/utils/index.js";
import { people, mediaFaces } from "../schema/people.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { ExploreRollupService } from "../../explore/service/explore-rollup.service.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  PersonRecord,
  CreatePersonInput,
  UpdatePersonInput,
  MergePeopleInput,
  AssignFaceInput,
  AssignExistingFaceInput,
  BoundingBox,
  MediaFaceRecord,
  PaginatedItemsResponse,
  UnassignedFaceRecord,
  DetectionSource,
  SseEventType,
} from "@repo/contracts";
import type { ListPeopleQueryInput } from "../dto/people.dto.js";
import { NotFoundError, BadRequestError } from "../../../common/errors/index.js";

export class PeopleService {
  public static async list(
    spaceId: string,
    query: Partial<ListPeopleQueryInput> = {}
  ): Promise<PaginatedItemsResponse<PersonRecord>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 48;
    const includeHidden = Boolean(query.includeHidden);
    const nonEmpty = Boolean(query.nonEmpty);
    const searchTerm = query.search?.trim();
    const searchPattern = searchTerm ? `%${searchTerm.toLowerCase()}%` : null;
    const offset = (page - 1) * limit;
    const activeFilter = and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())!;

    const conditions = [eq(people.spaceId, spaceId)];
    if (!includeHidden) conditions.push(eq(people.isHidden, false));
    if (searchPattern) {
      conditions.push(
        sql`LOWER(COALESCE(${people.name}, 'unnamed')) LIKE ${searchPattern}`
      );
    }

    // O(log K) materialized count path: zero joins to media_faces / media_items
    if (ExploreRollupService.isPeopleCountSynced(spaceId)) {
      const matConditions = [...conditions];
      if (nonEmpty) matConditions.push(gt(people.activeMediaCount, 0));

      const rows = db
        .select({
          id: people.id,
          name: people.name,
          thumbnailMediaId: people.thumbnailMediaId,
          representativeFaceId: people.representativeFaceId,
          isHidden: people.isHidden,
          count: people.activeMediaCount,
          totalCount: sql<number>`count(*) OVER()`,
          createdAt: people.createdAt,
          updatedAt: people.updatedAt,
        })
        .from(people)
        .where(and(...matConditions))
        .orderBy(desc(people.activeMediaCount), asc(sql`COALESCE(${people.name}, 'zzzz')`))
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
            .from(people)
            .where(and(...matConditions))
            .get()?.count ?? 0;
      }

      return {
        items: rows.map((p) => ({
          id: p.id,
          name: p.name,
          thumbnailMediaId: p.thumbnailMediaId,
          representativeFaceId: p.representativeFaceId,
          isHidden: Boolean(p.isHidden),
          mediaCount: p.count,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
        })),
        pagination: buildPaginationMeta(page, limit, total),
      };
    }

    // First-boot / pre-backfill live fallback so users never see fake zero counts
    ExploreRollupService.scheduleRebuild(spaceId, ["people"], { delayMs: 500 });

    const baseQuery = db
      .select({
        id: people.id,
        name: people.name,
        thumbnailMediaId: people.thumbnailMediaId,
        representativeFaceId: people.representativeFaceId,
        isHidden: people.isHidden,
        count: sql<number>`count(${mediaItems.id})`,
        totalCount: sql<number>`count(*) OVER()`,
        createdAt: people.createdAt,
        updatedAt: people.updatedAt,
      })
      .from(people)
      .leftJoin(mediaFaces, eq(people.id, mediaFaces.personId))
      .leftJoin(mediaItems, and(eq(mediaFaces.mediaId, mediaItems.id), activeFilter))
      .where(and(...conditions))
      .groupBy(people.id);

    const rows = (nonEmpty ? baseQuery.having(sql`count(${mediaItems.id}) > 0`) : baseQuery)
      .orderBy(desc(sql`count(${mediaItems.id})`), asc(sql`COALESCE(${people.name}, 'zzzz')`))
      .limit(limit)
      .offset(offset)
      .all();

    let total = 0;
    if (rows.length > 0) {
      total = rows[0].totalCount;
    } else if (page > 1) {
      total = nonEmpty
        ? db
            .select({ count: sql<number>`count(*)` })
            .from(
              db
                .select({ id: people.id })
                .from(people)
                .leftJoin(mediaFaces, eq(people.id, mediaFaces.personId))
                .leftJoin(mediaItems, and(eq(mediaFaces.mediaId, mediaItems.id), activeFilter))
                .where(and(...conditions))
                .groupBy(people.id)
                .having(sql`count(${mediaItems.id}) > 0`)
                .as("filtered_people")
            )
            .get()?.count ?? 0
        : db
            .select({ count: sql<number>`count(*)` })
            .from(people)
            .where(and(...conditions))
            .get()?.count ?? 0;
    }

    return {
      items: rows.map((p) => ({
        id: p.id,
        name: p.name,
        thumbnailMediaId: p.thumbnailMediaId,
        representativeFaceId: p.representativeFaceId,
        isHidden: Boolean(p.isHidden),
        mediaCount: p.count,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
      pagination: buildPaginationMeta(page, limit, total),
    };
  }

  public static async getById(id: string, spaceId?: string): Promise<PersonRecord> {
    const p = db
      .select()
      .from(people)
      .where(spaceId ? and(eq(people.id, id), eq(people.spaceId, spaceId)) : eq(people.id, id))
      .get();
    if (!p) throw new NotFoundError(`Person with ID ${id} not found`);

    const count = db
      .select({ count: sql<number>`count(${mediaItems.id})` })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(eq(mediaFaces.mediaId, mediaItems.id), eq(mediaItems.spaceId, p.spaceId), activeMediaCondition())
      )
      .where(eq(mediaFaces.personId, id))
      .get()?.count || 0;

    return {
      id: p.id,
      name: p.name,
      thumbnailMediaId: p.thumbnailMediaId,
      representativeFaceId: p.representativeFaceId,
      isHidden: Boolean(p.isHidden),
      mediaCount: count,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  public static async create(spaceId: string, input: CreatePersonInput): Promise<PersonRecord> {
    const id = randomUUID();
    db.insert(people)
      .values({
        id,
        spaceId,
        name: input.name.trim(),
        thumbnailMediaId: input.thumbnailMediaId || null,
        representativeFaceId: null,
        representativeEmbedding: null,
        isHidden: false,
      })
      .run();

    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
    return this.getById(id, spaceId);
  }

  public static async update(
    id: string,
    spaceId: string,
    input: UpdatePersonInput
  ): Promise<PersonRecord> {
    await this.getById(id, spaceId);

    const updates: {
      name?: string;
      thumbnailMediaId?: string | null;
      isHidden?: boolean;
      updatedAt: Date;
    } = { updatedAt: new Date() };

    if (input.name) updates.name = input.name.trim();
    if (typeof input.thumbnailMediaId !== "undefined") {
      updates.thumbnailMediaId = input.thumbnailMediaId;
    }
    if (typeof input.isHidden === "boolean") {
      updates.isHidden = input.isHidden;
    }

    db.update(people)
      .set(updates)
      .where(and(eq(people.id, id), eq(people.spaceId, spaceId)))
      .run();
    if (typeof input.thumbnailMediaId !== "undefined") {
      const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
      await FaceClusteringService.invalidateAvatar(id);
    }
    if (updates.name) {
      SearchIndexService.syncByPersonId(id);
    }
    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
    return this.getById(id, spaceId);
  }

  public static async merge(spaceId: string, input: MergePeopleInput): Promise<PersonRecord> {
    const { sourcePersonId, sourcePersonIds, targetPersonId } = input;
    const rawSources = [
      ...(sourcePersonIds ?? []),
      ...(sourcePersonId ? [sourcePersonId] : []),
    ];
    const uniqueSources = Array.from(new Set(rawSources)).filter(
      (id) => id !== targetPersonId
    );

    if (uniqueSources.length === 0) {
      throw new BadRequestError("Cannot merge a person with themselves");
    }

    await this.getById(targetPersonId, spaceId);
    for (const srcId of uniqueSources) {
      await this.getById(srcId, spaceId);
    }

    // Collect source faces before reassigning so contradictory rejections on target can be cleared
    const sourceFaceRows: { id: string; embedding: unknown }[] = [];
    for (let i = 0; i < uniqueSources.length; i += 200) {
      const chunk = uniqueSources.slice(i, i + 200);
      const rows = db
        .select({ id: mediaFaces.id, embedding: mediaFaces.embedding })
        .from(mediaFaces)
        .where(inArray(mediaFaces.personId, chunk))
        .all();
      sourceFaceRows.push(...rows);
    }

    // Reassign all face records and delete source people in atomic transaction
    db.transaction((tx) => {
      for (let i = 0; i < uniqueSources.length; i += 200) {
        const chunk = uniqueSources.slice(i, i + 200);
        tx.update(mediaFaces)
          .set({ personId: targetPersonId, updatedAt: new Date() })
          .where(inArray(mediaFaces.personId, chunk))
          .run();

        tx.delete(people)
          .where(and(inArray(people.id, chunk), eq(people.spaceId, spaceId)))
          .run();
      }
    });

    SearchIndexService.syncByPersonId(targetPersonId);
    const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
    const { bufferToFloat32 } = await import("../../../common/utils/vector.utils.js");
    const sourceEmbeddings: Float32Array[] = [];
    for (const row of sourceFaceRows) {
      const vec = bufferToFloat32(row.embedding);
      if (vec) sourceEmbeddings.push(vec);
    }
    FaceClusteringService.clearRejectionsForMergedFaces(
      spaceId,
      targetPersonId,
      sourceFaceRows.map((r) => r.id),
      sourceEmbeddings
    );
    await Promise.all(
      uniqueSources.map((srcId) => FaceClusteringService.invalidateAvatar(srcId))
    );
    await FaceClusteringService.recomputePersonCentroid(spaceId, targetPersonId);
    await FaceClusteringService.matchUnassignedFacesForPerson(spaceId, targetPersonId);
    ExploreRollupService.refreshManualPeopleDelta(spaceId, [targetPersonId]);

    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
    return this.getById(targetPersonId, spaceId);
  }

  public static async assignFace(
    spaceId: string,
    mediaId: string,
    input: AssignFaceInput
  ): Promise<MediaFaceRecord> {
    const ownedMedia = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.id, mediaId), eq(mediaItems.spaceId, spaceId)))
      .get();
    if (!ownedMedia) {
      throw new NotFoundError(`Media item with ID ${mediaId} not found`);
    }

    let personId = input.personId;
    if (personId) {
      await this.getById(personId, spaceId);
    } else if (input.newPersonName) {
      const created = await this.create(spaceId, {
        name: input.newPersonName,
        thumbnailMediaId: mediaId,
      });
      personId = created.id;
    }

    const faceId = randomUUID();
    const boundingBoxStr = input.boundingBox ? JSON.stringify(input.boundingBox) : null;

    db.insert(mediaFaces)
      .values({
        id: faceId,
        mediaId,
        personId: personId || null,
        boundingBox: boundingBoxStr,
        embedding: null,
        confidence: 1.0,
        detectionSource: DetectionSource.MANUAL,
        modelName: null,
      })
      .run();

    let personName = null;
    if (personId) {
      const p = db.select({ name: people.name }).from(people).where(eq(people.id, personId)).get();
      personName = p?.name || null;
    }
    SearchIndexService.syncMediaIds([mediaId]);
    ExploreRollupService.refreshManualPeopleDelta(spaceId, personId ? [personId] : []);
    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });

    return {
      id: faceId,
      mediaId,
      personId: personId || null,
      personName,
      boundingBox: input.boundingBox || null,
      confidence: 1.0,
      detectionSource: DetectionSource.MANUAL,
      modelName: null,
      createdAt: new Date().toISOString(),
    };
  }

  public static async unassignFace(
    spaceId: string,
    faceId: string
  ): Promise<{ unassigned: boolean; deleted: boolean; previousPersonId: string | null }> {
    const existing = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        personId: mediaFaces.personId,
        detectionSource: mediaFaces.detectionSource,
        embedding: mediaFaces.embedding,
      })
      .from(mediaFaces)
      .innerJoin(mediaItems, eq(mediaFaces.mediaId, mediaItems.id))
      .where(and(eq(mediaFaces.id, faceId), eq(mediaItems.spaceId, spaceId)))
      .get();
    if (!existing) throw new NotFoundError(`Face record with ID ${faceId} not found`);

    if (!existing.personId) {
      return { unassigned: false, deleted: false, previousPersonId: null };
    }

    const previousPersonId = existing.personId;
    const isMlFace =
      existing.detectionSource === DetectionSource.ML || Boolean(existing.embedding);

    let deleted = false;
    if (isMlFace) {
      db.update(mediaFaces)
        .set({ personId: null, updatedAt: new Date() })
        .where(eq(mediaFaces.id, faceId))
        .run();

      const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
      FaceClusteringService.recordRejection(
        spaceId,
        previousPersonId,
        existing.id,
        existing.embedding
      );
      await FaceClusteringService.recomputePersonCentroid(spaceId, previousPersonId);
    } else {
      db.delete(mediaFaces).where(eq(mediaFaces.id, faceId)).run();
      deleted = true;
    }

    SearchIndexService.syncMediaIds([existing.mediaId]);
    ExploreRollupService.refreshManualPeopleDelta(spaceId, [previousPersonId]);
    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });

    return { unassigned: true, deleted, previousPersonId };
  }

  public static async removeFace(spaceId: string, faceId: string): Promise<void> {
    const existing = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        personId: mediaFaces.personId,
        embedding: mediaFaces.embedding,
      })
      .from(mediaFaces)
      .innerJoin(mediaItems, eq(mediaFaces.mediaId, mediaItems.id))
      .where(and(eq(mediaFaces.id, faceId), eq(mediaItems.spaceId, spaceId)))
      .get();
    if (!existing) throw new NotFoundError(`Face record with ID ${faceId} not found`);

    db.delete(mediaFaces).where(eq(mediaFaces.id, faceId)).run();

    if (existing.personId) {
      const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
      if (existing.embedding) {
        FaceClusteringService.recordRejection(spaceId, existing.personId, null, existing.embedding);
      }
      await FaceClusteringService.recomputePersonCentroid(spaceId, existing.personId);
    }

    SearchIndexService.syncMediaIds([existing.mediaId]);
    ExploreRollupService.refreshManualPeopleDelta(
      spaceId,
      existing.personId ? [existing.personId] : []
    );
    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
  }

  public static async listUnassignedFaces(
    spaceId: string,
    query: { page?: number; limit?: number } = {}
  ): Promise<PaginatedItemsResponse<UnassignedFaceRecord>> {
    const safePage = Math.max(1, query.page ?? 1);
    const safeLimit = Math.min(Math.max(query.limit ?? 60, 1), 200);
    const offset = (safePage - 1) * safeLimit;

    const baseJoinCond = and(
      eq(mediaFaces.mediaId, mediaItems.id),
      eq(mediaItems.spaceId, spaceId),
      activeMediaCondition()
    );

    const total =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaFaces)
        .innerJoin(mediaItems, baseJoinCond)
        .where(isNull(mediaFaces.personId))
        .get()?.count || 0;

    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    const rows = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        filename: mediaItems.filename,
        boundingBox: mediaFaces.boundingBox,
        confidence: mediaFaces.confidence,
        createdAt: mediaFaces.createdAt,
      })
      .from(mediaFaces)
      .innerJoin(mediaItems, baseJoinCond)
      .where(isNull(mediaFaces.personId))
      .orderBy(desc(mediaFaces.confidence), desc(mediaFaces.createdAt), desc(mediaFaces.id))
      .limit(safeLimit)
      .offset(offset)
      .all();

    const items = rows.map((row) => {
      let parsedBox: BoundingBox | null = null;
      if (row.boundingBox) {
        try {
          parsedBox = JSON.parse(row.boundingBox) as BoundingBox;
        } catch {
          parsedBox = null;
        }
      }
      return {
        id: row.id,
        mediaId: row.mediaId,
        filename: row.filename,
        boundingBox: parsedBox,
        confidence: row.confidence ?? null,
        createdAt: row.createdAt.toISOString(),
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
    };
  }

  public static async assignExistingFace(
    spaceId: string,
    faceId: string,
    input: AssignExistingFaceInput
  ): Promise<MediaFaceRecord> {
    const existing = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        previousPersonId: mediaFaces.personId,
        boundingBox: mediaFaces.boundingBox,
        embedding: mediaFaces.embedding,
        confidence: mediaFaces.confidence,
        detectionSource: mediaFaces.detectionSource,
        modelName: mediaFaces.modelName,
        createdAt: mediaFaces.createdAt,
      })
      .from(mediaFaces)
      .innerJoin(
        mediaItems,
        and(eq(mediaFaces.mediaId, mediaItems.id), eq(mediaItems.spaceId, spaceId))
      )
      .where(eq(mediaFaces.id, faceId))
      .get();

    if (!existing) {
      throw new NotFoundError(`Face record with ID ${faceId} not found`);
    }

    let personId = input.personId;
    let personName: string | null = null;

    if (personId) {
      const target = await this.getById(personId, spaceId);
      personName = target.name;
    } else if (input.newPersonName) {
      const trimmed = input.newPersonName.trim();
      const newId = randomUUID();
      db.insert(people)
        .values({
          id: newId,
          spaceId,
          name: trimmed,
          thumbnailMediaId: existing.mediaId,
          representativeFaceId: existing.id,
          representativeEmbedding: null,
          isHidden: false,
        })
        .run();
      personId = newId;
      personName = trimmed;
    }

    if (!personId) {
      throw new BadRequestError("Either personId or newPersonName is required");
    }

    db.update(mediaFaces)
      .set({ personId, updatedAt: new Date() })
      .where(eq(mediaFaces.id, faceId))
      .run();

    SearchIndexService.syncMediaIds([existing.mediaId]);
    const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
    FaceClusteringService.clearRejectionsForFace(spaceId, personId, faceId, existing.embedding);
    if (existing.previousPersonId && existing.previousPersonId !== personId) {
      FaceClusteringService.recordRejection(
        spaceId,
        existing.previousPersonId,
        faceId,
        existing.embedding
      );
      await FaceClusteringService.recomputePersonCentroid(spaceId, existing.previousPersonId);
    }
    await FaceClusteringService.recomputePersonCentroid(spaceId, personId);
    await FaceClusteringService.matchUnassignedFacesForPerson(spaceId, personId);
    ExploreRollupService.refreshManualPeopleDelta(spaceId, [
      personId,
      ...(existing.previousPersonId ? [existing.previousPersonId] : []),
    ]);
    sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });

    let parsedBox: BoundingBox | null = null;
    if (existing.boundingBox) {
      try {
        parsedBox = JSON.parse(existing.boundingBox) as BoundingBox;
      } catch {
        parsedBox = null;
      }
    }

    return {
      id: existing.id,
      mediaId: existing.mediaId,
      personId,
      personName,
      boundingBox: parsedBox,
      confidence: existing.confidence ?? 1.0,
      detectionSource: existing.detectionSource as DetectionSource,
      modelName: existing.modelName ?? null,
      createdAt: existing.createdAt.toISOString(),
    };
  }
}
