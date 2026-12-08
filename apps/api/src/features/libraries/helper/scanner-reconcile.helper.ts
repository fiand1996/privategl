import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, sep } from "node:path";
import { createHash } from "node:crypto";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { AlbumType, MediaType } from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { mapWithConcurrency, yieldToEventLoop } from "../../../common/utils/async.utils.js";
import { albums } from "../../albums/schema/album.schema.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import { mediaFaces, people } from "../../people/schema/people.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { VideoTranscodeService } from "../../photos/service/video-transcode.service.js";

const log = createScopedLogger("ScannerReconcileHelper");
const INSPECT_CONCURRENCY = 8;
const RECONCILE_QUERY_BATCH_SIZE = 1000;

export interface PendingThumbJob {
  mediaId: string;
  sourcePath: string;
  isVideo: boolean;
}

export interface ScanRuntimeState {
  lastBroadcastAt: number;
  lastDbCountSync: number;
  seenMediaIds: Set<string>;
  failedDirectories: string[];
  pendingFtsIds: string[];
  scanConcurrency: number;
  scanYieldMs: number;
}

export async function syncDirectoryAlbums(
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

function pruneEmptyDirectoryAlbumsInTx(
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

export function pruneEmptyDirectoryAlbums(libraryId: string): void {
  db.transaction((tx) => {
    pruneEmptyDirectoryAlbumsInTx(tx, libraryId);
  });
}

/**
 * Reconciles DB records against files observed during a completed library scan.
 * Guards against transient read errors or unmounted root drives before confirming
 * missing candidates (`ENOENT`/`ENOTDIR`) and cleaning FTS, vectors, and caches.
 */
export async function reconcileDeletedMedia(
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

  const totalDbCount =
    db
      .select({ count: sql<number>`count(*)` })
      .from(mediaItems)
      .where(eq(mediaItems.libraryId, libraryId))
      .get()?.count ?? 0;

  if (totalDbCount === 0) return 0;

  // Protect large libraries from catastrophic pruning if a network/USB mount vanished as an empty directory
  if (runtime.seenMediaIds.size === 0 && totalDbCount >= 50) {
    log.warn(
      { libraryId, dbCount: totalDbCount, rootPath: normalizedRootPath },
      "Skipping missing-file reconciliation: entire large library appeared empty (possible unmounted volume)"
    );
    return 0;
  }

  const isInsideFailedDir = (dirPath: string): boolean => {
    if (runtime.failedDirectories.length === 0) return false;
    const normalizedDir = dirPath.normalize("NFC");
    for (const failed of runtime.failedDirectories) {
      if (dirPath === failed || dirPath.startsWith(failed + sep)) {
        return true;
      }
      const normalizedFailed = failed.normalize("NFC");
      if (normalizedDir === normalizedFailed || normalizedDir.startsWith(normalizedFailed + sep)) {
        return true;
      }
    }
    return false;
  };

  // Stream library records in bounded keyset pages so reconciliation never loads the entire table into V8 heap
  type ReconcileCandidate = {
    id: string;
    absolutePath: string;
    directoryPath: string;
    mediaType: MediaType;
  };
  const candidates: ReconcileCandidate[] = [];
  let lastId: string | null = null;

  while (true) {
    const batch = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
        directoryPath: mediaItems.directoryPath,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(
        lastId !== null
          ? and(eq(mediaItems.libraryId, libraryId), gt(mediaItems.id, lastId))
          : eq(mediaItems.libraryId, libraryId)
      )
      .orderBy(asc(mediaItems.id))
      .limit(RECONCILE_QUERY_BATCH_SIZE)
      .all();

    if (batch.length === 0) break;

    for (const row of batch) {
      if (!runtime.seenMediaIds.has(row.id) && !isInsideFailedDir(row.directoryPath)) {
        candidates.push(row);
      }
    }

    if (batch.length < RECONCILE_QUERY_BATCH_SIZE) break;
    lastId = batch[batch.length - 1]!.id;
    await yieldToEventLoop(0);
  }

  if (candidates.length === 0) {
    if (runtime.failedDirectories.length === 0) {
      pruneEmptyDirectoryAlbums(libraryId);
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
      pruneEmptyDirectoryAlbumsInTx(tx, libraryId);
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
