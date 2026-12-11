import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { and, eq, inArray } from "drizzle-orm";
import {
  AlbumUpdatedAction,
  CopyEntriesInput,
  CopyEntriesResult,
  DeleteEntriesInput,
  DeleteEntriesResult,
  MoveConflictStrategy,
  MoveEntriesInput,
  MoveEntriesResult,
  SseEventType,
  UpdateEntriesMetadataInput,
  UpdateEntriesMetadataResult,
  type AlbumUpdatedSseData,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
} from "../../../common/errors/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { AlbumService } from "../../albums/service/album.service.js";
import { pruneEmptyDirectoryAlbums } from "../../libraries/helper/scanner-reconcile.helper.js";
import { PHOTO_EXTENSIONS, VIDEO_EXTENSIONS } from "../../libraries/service/scanner.service.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoMutationService } from "../../photos/service/photo-mutation.service.js";
import {
  type DirectoryTreeInspection,
  deduplicateAncestorDirectories,
  inspectDirectoryTree,
  isSameOrDescendantPath,
  pathsEqualForFs,
} from "./folder.helper.js";
import {
  assertLibrariesReadyForMutation,
  buildDirectorySubtreeSql,
  copyDirectoryRecursive,
  copyMediaItems,
  countExternalDirectoryRefs,
  deleteDirectoryRecursive,
  moveStandaloneMediaItems,
  relocateDirectory,
} from "./folder-mutation.helper.js";

export const MAX_BATCH_METADATA_ITEMS = 5000;
const DB_IN_BATCH_SIZE = 400;

export type SubpathResolver = (
  libraryId: string,
  subPath?: string
) => { rootDir: string; resolvedPath: string };

interface ResolvedFolderTarget {
  subPath: string;
  rootDir: string;
  resolvedPath: string;
}

function resolveUniqueFolderTargets(
  libraryId: string,
  folderPaths: string[],
  resolveSubpath: SubpathResolver
): ResolvedFolderTarget[] {
  const byResolvedPath = new Map<string, ResolvedFolderTarget>();
  for (const subPath of folderPaths) {
    const { rootDir, resolvedPath } = resolveSubpath(libraryId, subPath);
    if (pathsEqualForFs(resolvedPath, rootDir)) {
      throw new BadRequestError("Cannot modify or delete the root library directory");
    }
    byResolvedPath.set(resolvedPath, { subPath, rootDir, resolvedPath });
  }

  const topLevelPaths = deduplicateAncestorDirectories(
    Array.from(byResolvedPath.keys())
  );
  return topLevelPaths.map((p) => byResolvedPath.get(p)!);
}

function filterStandaloneMediaIds(
  libraryId: string,
  spaceId: string,
  mediaIds: string[],
  coveredFolderPaths: string[]
): string[] {
  const uniqueIds = Array.from(new Set(mediaIds));
  if (uniqueIds.length === 0 || coveredFolderPaths.length === 0) {
    return uniqueIds;
  }

  const coveredMediaIds = new Set<string>();
  for (const dirPath of coveredFolderPaths) {
    const subtreeSql = buildDirectorySubtreeSql(dirPath);
    for (let i = 0; i < uniqueIds.length; i += DB_IN_BATCH_SIZE) {
      const slice = uniqueIds.slice(i, i + DB_IN_BATCH_SIZE);
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.libraryId, libraryId),
            eq(mediaItems.spaceId, spaceId),
            inArray(mediaItems.id, slice),
            subtreeSql
          )
        )
        .all();
      for (const r of rows) {
        coveredMediaIds.add(r.id);
      }
    }
  }

  return uniqueIds.filter((id) => !coveredMediaIds.has(id));
}

export async function moveFolderEntries(
  spaceId: string,
  input: MoveEntriesInput,
  resolveSubpath: SubpathResolver
): Promise<MoveEntriesResult> {
  const rawFolders = input.folderPaths ?? [];
  const rawMediaIds = input.mediaIds ?? [];
  if (rawFolders.length === 0 && rawMediaIds.length === 0) {
    throw new BadRequestError("Select at least one folder or file to move");
  }

  const { rootDir: targetRootDir, resolvedPath: targetDirPath } = resolveSubpath(
    input.targetLibraryId,
    input.targetPath
  );

  assertLibrariesReadyForMutation([input.sourceLibraryId, input.targetLibraryId]);

  const folderTargets = resolveUniqueFolderTargets(
    input.sourceLibraryId,
    rawFolders,
    resolveSubpath
  );

  // Upfront validation across all selected folders before mutating disk
  for (const folder of folderTargets) {
    if (isSameOrDescendantPath(folder.resolvedPath, targetDirPath)) {
      throw new BadRequestError(
        `Cannot move "${basename(folder.resolvedPath)}" into itself or one of its subdirectories`
      );
    }
    const destDir = join(targetDirPath, basename(folder.resolvedPath));
    const isNoop =
      input.sourceLibraryId === input.targetLibraryId &&
      pathsEqualForFs(folder.resolvedPath, destDir);
    if (!isNoop && existsSync(destDir)) {
      throw new ConflictError(
        `A folder named "${basename(folder.resolvedPath)}" already exists at the destination`
      );
    }
  }

  const standaloneMediaIds = filterStandaloneMediaIds(
    input.sourceLibraryId,
    spaceId,
    rawMediaIds,
    folderTargets.map((f) => f.resolvedPath)
  );

  const movedFolderPaths: string[] = [];
  let movedFoldersCount = 0;
  let movedMediaCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const folder of folderTargets) {
    const destDir = join(targetDirPath, basename(folder.resolvedPath));
    if (
      input.sourceLibraryId === input.targetLibraryId &&
      pathsEqualForFs(folder.resolvedPath, destDir)
    ) {
      skippedCount++;
      continue;
    }

    const res = await relocateDirectory(spaceId, {
      sourceLibraryId: input.sourceLibraryId,
      sourceRootDir: folder.rootDir,
      sourceDirPath: folder.resolvedPath,
      targetLibraryId: input.targetLibraryId,
      targetRootDir,
      targetParentDirPath: targetDirPath,
    });
    movedFoldersCount++;
    movedFolderPaths.push(res.newPath);
    movedMediaCount += res.updatedMediaCount;
  }

  let movedMediaIds: string[] = [];
  if (standaloneMediaIds.length > 0) {
    const mediaRes = await moveStandaloneMediaItems(
      spaceId,
      input.sourceLibraryId,
      input.targetLibraryId,
      targetRootDir,
      targetDirPath,
      standaloneMediaIds,
      input.conflictStrategy ?? MoveConflictStrategy.RENAME
    );
    movedMediaCount += mediaRes.movedCount;
    skippedCount += mediaRes.skippedCount;
    movedMediaIds = mediaRes.movedIds;
    errors.push(...mediaRes.errors);
  }

  return {
    movedFoldersCount,
    movedMediaCount,
    skippedCount,
    failedCount: errors.length,
    movedFolderPaths,
    movedMediaIds,
    errors,
  };
}

export async function copyFolderEntries(
  spaceId: string,
  input: CopyEntriesInput,
  resolveSubpath: SubpathResolver
): Promise<CopyEntriesResult> {
  const rawFolders = input.folderPaths ?? [];
  const rawMediaIds = input.mediaIds ?? [];
  if (rawFolders.length === 0 && rawMediaIds.length === 0) {
    throw new BadRequestError("Select at least one folder or file to copy");
  }

  const { rootDir: targetRootDir, resolvedPath: targetDirPath } = resolveSubpath(
    input.targetLibraryId,
    input.targetPath
  );

  assertLibrariesReadyForMutation([input.sourceLibraryId, input.targetLibraryId]);

  const folderTargets = resolveUniqueFolderTargets(
    input.sourceLibraryId,
    rawFolders,
    resolveSubpath
  );

  for (const folder of folderTargets) {
    if (isSameOrDescendantPath(folder.resolvedPath, targetDirPath)) {
      throw new BadRequestError(
        `Cannot copy "${basename(folder.resolvedPath)}" into itself or one of its subdirectories`
      );
    }
  }

  const standaloneMediaIds = filterStandaloneMediaIds(
    input.sourceLibraryId,
    spaceId,
    rawMediaIds,
    folderTargets.map((f) => f.resolvedPath)
  );

  const conflictStrategy = input.conflictStrategy ?? MoveConflictStrategy.RENAME;
  const copiedFolderPaths: string[] = [];
  const copiedMediaIds: string[] = [];
  let copiedFoldersCount = 0;
  let skippedCount = 0;
  const errors: string[] = [];

  for (const folder of folderTargets) {
    const res = await copyDirectoryRecursive(spaceId, {
      sourceLibraryId: input.sourceLibraryId,
      sourceRootDir: folder.rootDir,
      sourceDirPath: folder.resolvedPath,
      targetLibraryId: input.targetLibraryId,
      targetRootDir,
      targetParentDirPath: targetDirPath,
      conflictStrategy,
    });
    if (res.skipped) {
      skippedCount++;
    } else if (res.copied) {
      copiedFoldersCount++;
      copiedFolderPaths.push(res.newPath);
      copiedMediaIds.push(...res.copiedMediaIds);
    }
  }

  if (standaloneMediaIds.length > 0) {
    const mediaRes = await copyMediaItems(
      spaceId,
      input.sourceLibraryId,
      input.targetLibraryId,
      targetRootDir,
      targetDirPath,
      standaloneMediaIds,
      conflictStrategy
    );
    skippedCount += mediaRes.skippedCount;
    copiedMediaIds.push(...mediaRes.copiedIds);
    errors.push(...mediaRes.errors);
  }

  return {
    copiedFoldersCount,
    copiedMediaCount: copiedMediaIds.length,
    skippedCount,
    failedCount: errors.length,
    copiedFolderPaths,
    copiedMediaIds,
    errors,
  };
}

export async function deleteFolderEntries(
  spaceId: string,
  input: DeleteEntriesInput,
  resolveSubpath: SubpathResolver
): Promise<DeleteEntriesResult> {
  const rawFolders = input.folderPaths ?? [];
  const rawMediaIds = input.mediaIds ?? [];
  if (rawFolders.length === 0 && rawMediaIds.length === 0) {
    throw new BadRequestError("Select at least one folder or file to delete");
  }

  assertLibrariesReadyForMutation([input.libraryId]);

  const folderTargets = resolveUniqueFolderTargets(
    input.libraryId,
    rawFolders,
    resolveSubpath
  );

  // Upfront check: refuse batch if any target folder is referenced by another Library/Space
  for (const folder of folderTargets) {
    if (countExternalDirectoryRefs(spaceId, input.libraryId, folder.resolvedPath) > 0) {
      throw new ConflictError(
        `Folder "${basename(folder.resolvedPath)}" is still referenced by another library and cannot be removed from disk`
      );
    }
  }

  // Pre-check non-media files across all selected folders before modifying anything
  const inspectedTrees = new Map<string, DirectoryTreeInspection>();
  if (!input.deleteNonMedia && folderTargets.length > 0) {
    let totalNonMediaCount = 0;
    const sampleFiles: string[] = [];
    for (const folder of folderTargets) {
      const tree = await inspectDirectoryTree(
        folder.resolvedPath,
        (ext) => PHOTO_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext)
      );
      inspectedTrees.set(folder.resolvedPath, tree);
      totalNonMediaCount += tree.nonMediaFiles.length;
      for (const file of tree.nonMediaFiles) {
        if (sampleFiles.length < 5) {
          sampleFiles.push(`${basename(folder.resolvedPath)}/${file}`);
        }
      }
    }
    if (totalNonMediaCount > 0) {
      throw new ConflictError(
        `Selected folder(s) contain ${totalNonMediaCount} non-media file(s) (e.g. "${sampleFiles[0]}"). Confirm deleting non-media files to proceed.`,
        {
          nonMediaFilesCount: totalNonMediaCount,
          sampleFiles,
        }
      );
    }
  }

  const standaloneMediaIds = filterStandaloneMediaIds(
    input.libraryId,
    spaceId,
    rawMediaIds,
    folderTargets.map((f) => f.resolvedPath)
  );

  let deletedFoldersCount = 0;
  let deletedMediaCount = 0;
  let deletedNonMediaCount = 0;
  const deletedFolderPaths: string[] = [];

  for (const folder of folderTargets) {
    const res = await deleteDirectoryRecursive(
      spaceId,
      input.libraryId,
      folder.rootDir,
      folder.resolvedPath,
      Boolean(input.deleteNonMedia),
      inspectedTrees.get(folder.resolvedPath)
    );
    deletedFoldersCount += res.deletedDirectoriesCount;
    deletedMediaCount += res.deletedMediaCount;
    deletedNonMediaCount += res.deletedNonMediaCount;
    deletedFolderPaths.push(res.path);
  }

  let deletedMediaIds: string[] = [];
  if (standaloneMediaIds.length > 0) {
    // Scope media deletions to input.libraryId + spaceId for strict folder consistency
    const scopedMediaIds: string[] = [];
    for (let i = 0; i < standaloneMediaIds.length; i += DB_IN_BATCH_SIZE) {
      const slice = standaloneMediaIds.slice(i, i + DB_IN_BATCH_SIZE);
      const batch = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.libraryId, input.libraryId),
            eq(mediaItems.spaceId, spaceId),
            inArray(mediaItems.id, slice)
          )
        )
        .all();
      for (const row of batch) {
        scopedMediaIds.push(row.id);
      }
    }

    if (scopedMediaIds.length > 0) {
      const delRes = await PhotoMutationService.permanentlyDeleteDetailed(
        scopedMediaIds,
        spaceId
      );
      deletedMediaCount += delRes.deletedCount;
      deletedMediaIds = delRes.deletedIds;

      if (delRes.deletedCount > 0) {
        pruneEmptyDirectoryAlbums(input.libraryId);
        AlbumService.invalidateDirectoryAlbumSync(spaceId);
        sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
          spaceId,
          action: AlbumUpdatedAction.UPDATED,
        });
      }

      if (delRes.errorsCount > 0 && delRes.deletedCount === 0 && deletedFoldersCount === 0) {
        if (delRes.hasPermissionError) {
          throw new ForbiddenError("Library storage is read-only or lacks write permission");
        }
        throw new BadRequestError(
          `Failed to delete ${delRes.errorsCount} file(s) from disk`
        );
      }
    }
  }

  return {
    deletedFoldersCount,
    deletedMediaCount,
    deletedNonMediaCount,
    deletedFolderPaths,
    deletedMediaIds,
  };
}

export async function updateFolderEntriesMetadata(
  spaceId: string,
  input: UpdateEntriesMetadataInput,
  resolveSubpath: SubpathResolver
): Promise<UpdateEntriesMetadataResult> {
  const rawFolders = input.folderPaths ?? [];
  const rawMediaIds = Array.from(new Set(input.mediaIds ?? []));
  if (rawFolders.length === 0 && rawMediaIds.length === 0) {
    throw new BadRequestError("Select at least one folder or file to organize");
  }

  const hasMutation =
    typeof input.isFavorite === "boolean" ||
    typeof input.rating === "number" ||
    (input.tagsToAdd && input.tagsToAdd.length > 0) ||
    (input.tagsToRemove && input.tagsToRemove.length > 0) ||
    (input.peopleToAdd && input.peopleToAdd.length > 0) ||
    (input.peopleToRemove && input.peopleToRemove.length > 0);
  if (!hasMutation) {
    throw new BadRequestError("Provide at least one metadata update (favorite, rating, tags, or people)");
  }

  // Verify library exists in active Space even when only mediaIds are provided
  resolveSubpath(input.libraryId);

  const folderTargets = resolveUniqueFolderTargets(
    input.libraryId,
    rawFolders,
    resolveSubpath
  );

  const resolvedMediaIds = new Set<string>();
  const assertWithinLimit = () => {
    if (resolvedMediaIds.size > MAX_BATCH_METADATA_ITEMS) {
      throw new BadRequestError(
        `Too many items selected (exceeds maximum of ${MAX_BATCH_METADATA_ITEMS.toLocaleString()} items). Select fewer items or a smaller subfolder.`
      );
    }
  };

  for (const folder of folderTargets) {
    const remainingBudget = MAX_BATCH_METADATA_ITEMS - resolvedMediaIds.size + 1;
    const rows = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.libraryId, input.libraryId),
          eq(mediaItems.spaceId, spaceId),
          buildDirectorySubtreeSql(folder.resolvedPath),
          activeMediaCondition()
        )
      )
      .limit(remainingBudget)
      .all();

    for (const row of rows) {
      resolvedMediaIds.add(row.id);
    }
    assertWithinLimit();
  }

  if (rawMediaIds.length > 0) {
    for (let i = 0; i < rawMediaIds.length; i += 400) {
      const slice = rawMediaIds.slice(i, i + 400);
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.libraryId, input.libraryId),
            eq(mediaItems.spaceId, spaceId),
            inArray(mediaItems.id, slice),
            activeMediaCondition()
          )
        )
        .all();
      for (const row of rows) {
        resolvedMediaIds.add(row.id);
      }
      assertWithinLimit();
    }
  }

  if (resolvedMediaIds.size === 0) {
    return {
      updatedCount: 0,
      affectedFoldersCount: folderTargets.length,
    };
  }

  const bulkRes = await PhotoMutationService.bulkUpdate(spaceId, {
    ids: Array.from(resolvedMediaIds),
    isFavorite: input.isFavorite,
    rating: input.rating,
    tagsToAdd: input.tagsToAdd,
    tagsToRemove: input.tagsToRemove,
    peopleToAdd: input.peopleToAdd,
    peopleToRemove: input.peopleToRemove,
  });

  return {
    updatedCount: bulkRes.updatedCount,
    affectedFoldersCount: folderTargets.length,
  };
}
