import { randomUUID } from "node:crypto";
import { unlink } from "node:fs/promises";
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import {
  BulkUpdateMediaInput,
  DeleteMediaResult,
  DetectionSource,
  MediaItemRecord,
  MediaTagSource,
  MediaUpdatedReason,
  SingleUpdateMediaInput,
  SseEventType,
  type MediaDeletedSseData,
  type MediaUpdatedSseData,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { NotFoundError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import { mediaFaces, people } from "../../people/schema/people.schema.js";
import { mediaTags, tags } from "../../tags/schema/tag.schema.js";
import { formatMediaItem } from "../helper/photo-query.helper.js";
import { mediaItems, NewMediaItemDbRecord } from "../schema/photo.schema.js";
import { SearchIndexService } from "./search-index.service.js";
import { ThumbnailService } from "./thumbnail.service.js";
import { VideoTranscodeService } from "./video-transcode.service.js";

const log = createScopedLogger("PhotoMutationService");

export class PhotoMutationService {
  public static async getById(id: string, spaceId?: string): Promise<MediaItemRecord> {
    const row = db
      .select()
      .from(mediaItems)
      .where(spaceId ? and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)) : eq(mediaItems.id, id))
      .get();
    if (!row) throw new NotFoundError(`Media item with ID ${id} not found`);

    const item = formatMediaItem(row);

    const itemTags = db
      .select({
        id: tags.id,
        name: tags.name,
        color: tags.color,
        createdAt: tags.createdAt,
      })
      .from(tags)
      .innerJoin(mediaTags, eq(tags.id, mediaTags.tagId))
      .where(eq(mediaTags.mediaId, id))
      .all();

    item.tags = itemTags.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      mediaCount: 0,
      createdAt: t.createdAt.toISOString(),
    }));

    const faces = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        personId: mediaFaces.personId,
        personName: people.name,
        boundingBox: mediaFaces.boundingBox,
        confidence: mediaFaces.confidence,
        detectionSource: mediaFaces.detectionSource,
        modelName: mediaFaces.modelName,
        createdAt: mediaFaces.createdAt,
      })
      .from(mediaFaces)
      .leftJoin(people, eq(mediaFaces.personId, people.id))
      .where(eq(mediaFaces.mediaId, id))
      .all();

    item.faces = faces.map((f) => ({
      id: f.id,
      mediaId: f.mediaId,
      personId: f.personId,
      personName: f.personName,
      boundingBox: f.boundingBox ? JSON.parse(f.boundingBox) : null,
      confidence: f.confidence,
      detectionSource: f.detectionSource as DetectionSource,
      modelName: f.modelName,
      createdAt: f.createdAt.toISOString(),
    }));

    return item;
  }

  public static async update(
    id: string,
    spaceId: string,
    input: SingleUpdateMediaInput
  ): Promise<MediaItemRecord> {
    await this.getById(id, spaceId);

    const updates: Partial<NewMediaItemDbRecord> = { updatedAt: new Date() };

    if (typeof input.isFavorite === "boolean") {
      updates.isFavorite = input.isFavorite;
    }
    if (typeof input.isArchived === "boolean") {
      updates.isArchived = input.isArchived;
    }
    if (typeof input.isTrashed === "boolean") {
      updates.trashedAt = input.isTrashed ? new Date() : null;
    }
    if (typeof input.rating === "number") {
      updates.rating = Math.max(0, Math.min(5, input.rating));
    }
    if (typeof input.title !== "undefined") {
      updates.title = input.title;
    }
    if (typeof input.description !== "undefined") {
      updates.description = input.description;
    }
    if (input.takenAt) {
      updates.takenAt = new Date(input.takenAt);
    }
    if (typeof input.isSphere360 === "boolean") {
      updates.isSphere360 = input.isSphere360;
    }

    db.transaction((tx) => {
      tx.update(mediaItems)
        .set(updates)
        .where(and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)))
        .run();

      if (Array.isArray(input.tagIds)) {
        const existingSources = new Map(
          tx
            .select({ tagId: mediaTags.tagId, source: mediaTags.source })
            .from(mediaTags)
            .where(eq(mediaTags.mediaId, id))
            .all()
            .map((row) => [row.tagId, row.source] as const)
        );
        tx.delete(mediaTags).where(eq(mediaTags.mediaId, id)).run();
        if (input.tagIds.length > 0) {
          const validTagIds = tx
            .select({ id: tags.id })
            .from(tags)
            .where(and(eq(tags.spaceId, spaceId), inArray(tags.id, input.tagIds)))
            .all()
            .map((t) => t.id);
          for (const tagId of validTagIds) {
            tx.insert(mediaTags)
              .values({
                mediaId: id,
                tagId,
                source: existingSources.get(tagId) ?? MediaTagSource.MANUAL,
              })
              .run();
          }
        }
      }
    });

    const updatedReasons: MediaUpdatedReason[] = [];
    if (input.takenAt) updatedReasons.push(MediaUpdatedReason.TAKEN_AT);
    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      typeof input.isSphere360 === "boolean"
    ) {
      updatedReasons.push(MediaUpdatedReason.METADATA);
    }
    if (typeof input.isFavorite === "boolean") updatedReasons.push(MediaUpdatedReason.FAVORITE);
    if (typeof input.isArchived === "boolean") updatedReasons.push(MediaUpdatedReason.ARCHIVE);
    if (typeof input.isTrashed === "boolean") updatedReasons.push(MediaUpdatedReason.TRASH);
    if (typeof input.rating === "number") updatedReasons.push(MediaUpdatedReason.RATING);
    if (Array.isArray(input.tagIds)) updatedReasons.push(MediaUpdatedReason.TAGS);

    if (updatedReasons.length > 0) {
      sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
        spaceId,
        id,
        mediaIds: [id],
        reasons: updatedReasons,
      });
    }
    if (Array.isArray(input.tagIds)) {
      sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
    }

    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      Array.isArray(input.tagIds)
    ) {
      SearchIndexService.syncMediaIds([id]);
    }

    return this.getById(id, spaceId);
  }

  public static async bulkUpdate(
    spaceId: string,
    input: BulkUpdateMediaInput
  ): Promise<{ updatedCount: number }> {
    if (!input.ids || input.ids.length === 0) {
      return { updatedCount: 0 };
    }

    const ownedIds: string[] = [];
    for (let i = 0; i < input.ids.length; i += 400) {
      const slice = input.ids.slice(i, i + 400);
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice)))
        .all();
      for (const r of rows) ownedIds.push(r.id);
    }

    if (ownedIds.length === 0) {
      return { updatedCount: 0 };
    }

    const updates: Partial<NewMediaItemDbRecord> = { updatedAt: new Date() };

    if (typeof input.isFavorite === "boolean") {
      updates.isFavorite = input.isFavorite;
    }
    if (typeof input.isArchived === "boolean") {
      updates.isArchived = input.isArchived;
    }
    if (typeof input.isTrashed === "boolean") {
      updates.trashedAt = input.isTrashed ? new Date() : null;
    }
    if (typeof input.rating === "number") {
      updates.rating = Math.max(0, Math.min(5, input.rating));
    }
    if (typeof input.title !== "undefined") {
      updates.title = input.title;
    }
    if (typeof input.description !== "undefined") {
      updates.description = input.description;
    }
    if (input.takenAt) {
      updates.takenAt = new Date(input.takenAt);
    }
    if (typeof input.isSphere360 === "boolean") {
      updates.isSphere360 = input.isSphere360;
    }

    const removedMlFacesForLearning: { id: string; personId: string; embedding: unknown }[] = [];

    db.transaction((tx) => {
      for (let i = 0; i < ownedIds.length; i += 400) {
        tx.update(mediaItems)
          .set(updates)
          .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, ownedIds.slice(i, i + 400))))
          .run();
      }

      if (input.tagsToAdd && input.tagsToAdd.length > 0) {
        const validTagIds = tx
          .select({ id: tags.id })
          .from(tags)
          .where(and(eq(tags.spaceId, spaceId), inArray(tags.id, input.tagsToAdd)))
          .all()
          .map((t) => t.id);

        if (validTagIds.length > 0) {
          const pairs: { mediaId: string; tagId: string }[] = [];
          for (const mediaId of ownedIds) {
            for (const tagId of validTagIds) {
              pairs.push({ mediaId, tagId });
            }
          }
          for (let i = 0; i < pairs.length; i += 250) {
            tx.insert(mediaTags)
              .values(pairs.slice(i, i + 250))
              .onConflictDoNothing()
              .run();
          }
        }
      }

      if (input.tagsToRemove && input.tagsToRemove.length > 0) {
        for (let i = 0; i < ownedIds.length; i += 400) {
          tx.delete(mediaTags)
            .where(
              and(
                inArray(mediaTags.mediaId, ownedIds.slice(i, i + 400)),
                inArray(mediaTags.tagId, input.tagsToRemove)
              )
            )
            .run();
        }
      }

      if (input.peopleToAdd && input.peopleToAdd.length > 0) {
        const validPeopleRows = tx
          .select({ id: people.id, thumbnailMediaId: people.thumbnailMediaId })
          .from(people)
          .where(and(eq(people.spaceId, spaceId), inArray(people.id, input.peopleToAdd)))
          .all();

        if (validPeopleRows.length > 0) {
          const validPeopleIds = validPeopleRows.map((p) => p.id);
          const existingSet = new Set<string>();
          for (let i = 0; i < ownedIds.length; i += 400) {
            const existingLinks = tx
              .select({ mediaId: mediaFaces.mediaId, personId: mediaFaces.personId })
              .from(mediaFaces)
              .where(
                and(
                  inArray(mediaFaces.personId, validPeopleIds),
                  inArray(mediaFaces.mediaId, ownedIds.slice(i, i + 400))
                )
              )
              .all();
            for (const row of existingLinks) {
              if (row.personId) {
                existingSet.add(`${row.personId}:${row.mediaId}`);
              }
            }
          }

          const faceRowsToInsert: (typeof mediaFaces.$inferInsert)[] = [];
          for (const personId of validPeopleIds) {
            for (const mediaId of ownedIds) {
              if (existingSet.has(`${personId}:${mediaId}`)) continue;
              faceRowsToInsert.push({
                id: randomUUID(),
                mediaId,
                personId,
                boundingBox: null,
                embedding: null,
                confidence: 1.0,
                detectionSource: DetectionSource.MANUAL,
                modelName: null,
              });
            }
          }

          for (let i = 0; i < faceRowsToInsert.length; i += 100) {
            tx.insert(mediaFaces).values(faceRowsToInsert.slice(i, i + 100)).run();
          }

          const missingThumbPeopleIds = validPeopleRows
            .filter((p) => !p.thumbnailMediaId)
            .map((p) => p.id);
          if (missingThumbPeopleIds.length > 0 && ownedIds[0]) {
            tx.update(people)
              .set({ thumbnailMediaId: ownedIds[0], updatedAt: new Date() })
              .where(and(eq(people.spaceId, spaceId), inArray(people.id, missingThumbPeopleIds)))
              .run();
          }
        }
      }

      if (input.peopleToRemove && input.peopleToRemove.length > 0) {
        const mlFaceIdsToUnassign: string[] = [];
        const manualFaceIdsToDelete: string[] = [];
        const mlFacesRemoved: { id: string; personId: string; embedding: unknown }[] = [];

        for (let i = 0; i < ownedIds.length; i += 400) {
          const matchingFaces = tx
            .select({
              id: mediaFaces.id,
              personId: mediaFaces.personId,
              detectionSource: mediaFaces.detectionSource,
              embedding: mediaFaces.embedding,
            })
            .from(mediaFaces)
            .where(
              and(
                inArray(mediaFaces.mediaId, ownedIds.slice(i, i + 400)),
                inArray(mediaFaces.personId, input.peopleToRemove)
              )
            )
            .all();

          for (const face of matchingFaces) {
            if (
              face.personId &&
              (face.detectionSource === DetectionSource.ML || Boolean(face.embedding))
            ) {
              mlFaceIdsToUnassign.push(face.id);
              mlFacesRemoved.push({
                id: face.id,
                personId: face.personId,
                embedding: face.embedding,
              });
            } else {
              manualFaceIdsToDelete.push(face.id);
            }
          }
        }

        const now = new Date();
        for (let i = 0; i < mlFaceIdsToUnassign.length; i += 400) {
          tx.update(mediaFaces)
            .set({ personId: null, updatedAt: now })
            .where(inArray(mediaFaces.id, mlFaceIdsToUnassign.slice(i, i + 400)))
            .run();
        }
        for (let i = 0; i < manualFaceIdsToDelete.length; i += 400) {
          tx.delete(mediaFaces)
            .where(inArray(mediaFaces.id, manualFaceIdsToDelete.slice(i, i + 400)))
            .run();
        }

        if (mlFacesRemoved.length > 0) {
          removedMlFacesForLearning.push(...mlFacesRemoved);
        }
      }
    });

    if (removedMlFacesForLearning.length > 0) {
      const { FaceClusteringService } = await import("../../ml/service/face-clustering.service.js");
      const affectedPeople = new Set<string>();
      for (const face of removedMlFacesForLearning) {
        FaceClusteringService.recordRejection(spaceId, face.personId, face.id, face.embedding);
        affectedPeople.add(face.personId);
      }
      for (const personId of affectedPeople) {
        await FaceClusteringService.recomputePersonCentroid(spaceId, personId);
      }
    }

    const hasTagChange = Boolean(
      (input.tagsToAdd && input.tagsToAdd.length > 0) ||
        (input.tagsToRemove && input.tagsToRemove.length > 0)
    );
    const hasPeopleChange = Boolean(
      (input.peopleToAdd && input.peopleToAdd.length > 0) ||
        (input.peopleToRemove && input.peopleToRemove.length > 0)
    );
    const updatedReasons: MediaUpdatedReason[] = [];
    if (input.takenAt) updatedReasons.push(MediaUpdatedReason.TAKEN_AT);
    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      typeof input.isSphere360 === "boolean"
    ) {
      updatedReasons.push(MediaUpdatedReason.METADATA);
    }
    if (typeof input.isFavorite === "boolean") updatedReasons.push(MediaUpdatedReason.FAVORITE);
    if (typeof input.isArchived === "boolean") updatedReasons.push(MediaUpdatedReason.ARCHIVE);
    if (typeof input.isTrashed === "boolean") updatedReasons.push(MediaUpdatedReason.TRASH);
    if (typeof input.rating === "number") updatedReasons.push(MediaUpdatedReason.RATING);
    if (hasTagChange) updatedReasons.push(MediaUpdatedReason.TAGS);
    if (hasPeopleChange) updatedReasons.push(MediaUpdatedReason.PEOPLE);

    const sseMediaIds = ownedIds.length <= 200 ? ownedIds : undefined;
    if (updatedReasons.length > 0) {
      sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
        spaceId,
        mediaIds: sseMediaIds,
        reasons: updatedReasons,
      });
    }
    if (hasTagChange) {
      sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
    }
    if (hasPeopleChange) {
      sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
    }

    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      (input.tagsToAdd && input.tagsToAdd.length > 0) ||
      (input.tagsToRemove && input.tagsToRemove.length > 0) ||
      (input.peopleToAdd && input.peopleToAdd.length > 0) ||
      (input.peopleToRemove && input.peopleToRemove.length > 0)
    ) {
      SearchIndexService.syncMediaIds(ownedIds);
    }

    return { updatedCount: ownedIds.length };
  }

  /**
   * Permanently deletes media items from disk (only if no other Space/Library points to the same file),
   * cleans thumbnail cache, and removes DB records.
   */
  public static async permanentlyDelete(
    ids: string[],
    spaceId?: string
  ): Promise<DeleteMediaResult> {
    const { deletedCount, freedBytes, errorsCount } =
      await this.permanentlyDeleteDetailed(ids, spaceId);
    return { deletedCount, freedBytes, errorsCount };
  }

  public static async permanentlyDeleteDetailed(
    ids: string[],
    spaceId?: string
  ): Promise<
    DeleteMediaResult & {
      deletedIds: string[];
      hasPermissionError: boolean;
    }
  > {
    if (!ids || ids.length === 0) {
      return {
        deletedCount: 0,
        freedBytes: 0,
        errorsCount: 0,
        deletedIds: [],
        hasPermissionError: false,
      };
    }

    const targets: {
      id: string;
      libraryId: string;
      absolutePath: string;
      sizeBytes: number | null;
    }[] = [];
    for (let i = 0; i < ids.length; i += 400) {
      const slice = ids.slice(i, i + 400);
      const batch = db
        .select({
          id: mediaItems.id,
          libraryId: mediaItems.libraryId,
          absolutePath: mediaItems.absolutePath,
          sizeBytes: mediaItems.sizeBytes,
        })
        .from(mediaItems)
        .where(
          spaceId
            ? and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice))
            : inArray(mediaItems.id, slice)
        )
        .all();
      targets.push(...batch);
    }

    if (targets.length === 0) {
      return {
        deletedCount: 0,
        freedBytes: 0,
        errorsCount: 0,
        deletedIds: [],
        hasPermissionError: false,
      };
    }

    // Batch reference count per disk path so multi-delete never runs N+1 count queries
    const targetCountByPath = new Map<string, number>();
    for (const item of targets) {
      targetCountByPath.set(
        item.absolutePath,
        (targetCountByPath.get(item.absolutePath) ?? 0) + 1
      );
    }

    const totalDbCountByPath = new Map<string, number>();
    const uniquePaths = Array.from(targetCountByPath.keys());
    for (let i = 0; i < uniquePaths.length; i += 400) {
      const pathSlice = uniquePaths.slice(i, i + 400);
      const countRows = db
        .select({
          absolutePath: mediaItems.absolutePath,
          count: sql<number>`count(*)`,
        })
        .from(mediaItems)
        .where(inArray(mediaItems.absolutePath, pathSlice))
        .groupBy(mediaItems.absolutePath)
        .all();
      for (const row of countRows) {
        totalDbCountByPath.set(row.absolutePath, row.count);
      }
    }

    let freedBytes = 0;
    let errorsCount = 0;
    let hasPermissionError = false;
    const deletedIds: string[] = [];
    const affectedLibraries = new Set<string>();
    const unlinkedPaths = new Set<string>();

    for (const item of targets) {
      const totalRefs = totalDbCountByPath.get(item.absolutePath) ?? 1;
      const deletingRefs = targetCountByPath.get(item.absolutePath) ?? 1;
      const externalReferenceCount = Math.max(0, totalRefs - deletingRefs);

      let diskRemoved = false;
      let countedDiskFreed = false;
      if (externalReferenceCount > 0 || unlinkedPaths.has(item.absolutePath)) {
        // Another surviving Space/Library tracks this disk file, or it was just unlinked in this batch
        diskRemoved = true;
      } else {
        try {
          await unlink(item.absolutePath);
          unlinkedPaths.add(item.absolutePath);
          diskRemoved = true;
          countedDiskFreed = true;
        } catch (err: unknown) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code === "ENOENT") {
            unlinkedPaths.add(item.absolutePath);
            diskRemoved = true;
          } else {
            if (code === "EROFS" || code === "EACCES" || code === "EPERM") {
              hasPermissionError = true;
            }
            log.warn({ id: item.id, path: item.absolutePath, err }, "Failed to delete file from disk");
            errorsCount++;
          }
        }
      }

      if (diskRemoved) {
        await ThumbnailService.deleteThumbnails(item.id);
        await VideoTranscodeService.deleteCachedVideo(item.id);
        deletedIds.push(item.id);
        if (countedDiskFreed) {
          freedBytes += item.sizeBytes || 0;
        }
        affectedLibraries.add(item.libraryId);
      }
    }

    if (deletedIds.length > 0) {
      db.transaction((tx) => {
        for (let i = 0; i < deletedIds.length; i += 200) {
          tx.delete(mediaItems)
            .where(inArray(mediaItems.id, deletedIds.slice(i, i + 200)))
            .run();
        }

        for (const libId of affectedLibraries) {
          const count =
            tx
              .select({ count: sql<number>`count(*)` })
              .from(mediaItems)
              .where(eq(mediaItems.libraryId, libId))
              .get()?.count || 0;

          tx.update(libraries)
            .set({ itemCount: count, updatedAt: new Date() })
            .where(eq(libraries.id, libId))
            .run();
        }
      });
      if (spaceId) {
        VectorSearchService.invalidateSpace(spaceId);
      }
    }

    log.info(
      { deletedCount: deletedIds.length, freedBytes, errorsCount },
      "Permanently deleted media items"
    );

    if (deletedIds.length > 0) {
      sseManager.broadcast<MediaDeletedSseData>(SseEventType.MEDIA_DELETED, {
        spaceId,
        mediaIds: deletedIds.length <= 200 ? deletedIds : undefined,
      });
    }

    return {
      deletedCount: deletedIds.length,
      freedBytes,
      errorsCount,
      deletedIds,
      hasPermissionError,
    };
  }

  public static async emptyTrash(spaceId: string): Promise<DeleteMediaResult> {
    const trashedIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, spaceId), isNotNull(mediaItems.trashedAt)))
      .all()
      .map((r) => r.id);

    return this.permanentlyDelete(trashedIds, spaceId);
  }

  public static async purgeExpiredTrash(retentionDays: number): Promise<DeleteMediaResult> {
    if (!retentionDays || retentionDays <= 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const expiredIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(isNotNull(mediaItems.trashedAt), lte(mediaItems.trashedAt, cutoff)))
      .all()
      .map((r) => r.id);

    if (expiredIds.length === 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    log.info(
      { count: expiredIds.length, retentionDays },
      "Purging expired items from Trash"
    );
    return this.permanentlyDelete(expiredIds);
  }
}
