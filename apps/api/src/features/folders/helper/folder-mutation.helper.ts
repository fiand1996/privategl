import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rm, stat, unlink } from "node:fs/promises";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { and, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import {
  AlbumUpdatedAction,
  MediaType,
  MediaUpdatedReason,
  MoveConflictStrategy,
  RenameFileInput,
  RenameFileResult,
  SseEventType,
  type AlbumUpdatedSseData,
  type MediaUpdatedSseData,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { thumbnailQueue } from "../../../common/queue/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { AlbumService } from "../../albums/service/album.service.js";
import { pruneEmptyDirectoryAlbums } from "../../libraries/helper/scanner-reconcile.helper.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { AutoScanService } from "../../libraries/service/auto-scan.service.js";
import {
  generateDeterministicId,
  PHOTO_EXTENSIONS,
  ScannerService,
  VIDEO_EXTENSIONS,
} from "../../libraries/service/scanner.service.js";
import { MlService } from "../../ml/service/ml.service.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoMutationService } from "../../photos/service/photo-mutation.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import {
  type DirectoryTreeInspection,
  inspectDirectoryTree,
  isCaseInsensitiveFs,
  isReadOnlyFsError,
  isSameOrDescendantPath,
  moveDirectorySafely,
  moveFileSafely,
  pathsEqualForFs,
  resolveUniqueDirectoryPath,
  resolveUniqueFilePath,
  validateSegmentName,
} from "./folder.helper.js";

const log = createScopedLogger("FolderMutationHelper");
const DB_MUTATION_BATCH_SIZE = 400;

export function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export function assertLibrariesReadyForMutation(libraryIds: Iterable<string>): void {
  const uniqueIds = Array.from(new Set(Array.from(libraryIds).filter(Boolean)));
  for (const libId of uniqueIds) {
    if (ScannerService.isScanning(libId)) {
      throw new ConflictError(
        "Cannot modify folders or files while a library scan is in progress"
      );
    }
  }
  for (const libId of uniqueIds) {
    AutoScanService.suppressLibrary(libId, 10_000);
  }
}

export function buildDirectorySubtreeSql(resolvedDirPath: string): SQL {
  const variants = Array.from(
    new Set([
      resolvedDirPath,
      resolvedDirPath.normalize("NFC"),
      resolvedDirPath.normalize("NFD"),
    ])
  );
  const caseInsensitive = isCaseInsensitiveFs();
  const clauses: SQL[] = [];
  for (const variant of variants) {
    clauses.push(eq(mediaItems.directoryPath, variant));
    const prefixes = sep !== "/" ? [variant + "/", variant + sep] : [variant + "/"];
    for (const prefix of prefixes) {
      if (caseInsensitive) {
        const escaped = escapeSqlLike(prefix);
        clauses.push(sql`${mediaItems.directoryPath} LIKE ${escaped + "%"} ESCAPE '\\'`);
      } else {
        // SQLite LIKE is ASCII case-insensitive by default; substr(...) = prefix enforces
        // exact case-sensitive prefix matching on Linux/Docker without wildcard pitfalls.
        clauses.push(
          sql`substr(${mediaItems.directoryPath}, 1, ${prefix.length}) = ${prefix}`
        );
      }
    }
  }
  return or(...clauses)!;
}

export function countExternalDirectoryRefs(
  spaceId: string,
  libraryId: string,
  resolvedPath: string
): number {
  return (
    db
      .select({ count: sql<number>`count(*)` })
      .from(mediaItems)
      .where(
        and(
          buildDirectorySubtreeSql(resolvedPath),
          or(ne(mediaItems.libraryId, libraryId), ne(mediaItems.spaceId, spaceId))
        )
      )
      .get()?.count ?? 0
  );
}

function rebaseSubtreePath(
  itemAbsPath: string,
  sourceDirPath: string,
  destDirPath: string
): string {
  if (itemAbsPath === sourceDirPath) {
    return destDirPath;
  }
  if (itemAbsPath.startsWith(sourceDirPath + sep)) {
    return destDirPath + itemAbsPath.slice(sourceDirPath.length);
  }
  const nfcSource = sourceDirPath.normalize("NFC");
  const nfcItem = itemAbsPath.normalize("NFC");
  if (nfcItem === nfcSource) {
    return destDirPath;
  }
  if (nfcItem.startsWith(nfcSource + sep)) {
    return join(destDirPath, nfcItem.slice(nfcSource.length + 1));
  }
  throw new Error(`Path "${itemAbsPath}" does not belong to "${sourceDirPath}"`);
}

export function recalculateLibraryCounts(libraryIds: Iterable<string>): void {
  for (const libId of new Set(libraryIds)) {
    const count =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaItems)
        .where(eq(mediaItems.libraryId, libId))
        .get()?.count ?? 0;
    db.update(libraries)
      .set({ itemCount: count, updatedAt: new Date() })
      .where(eq(libraries.id, libId))
      .run();
  }
}

export async function renameMediaFile(
  spaceId: string,
  rootDir: string,
  input: RenameFileInput
): Promise<RenameFileResult> {
  const cleanFilename = validateSegmentName(input.newFilename, "filename");
  assertLibrariesReadyForMutation([input.libraryId]);

  const item = db
    .select()
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.id, input.mediaId),
        eq(mediaItems.libraryId, input.libraryId),
        eq(mediaItems.spaceId, spaceId)
      )
    )
    .get();

  if (!item) {
    throw new NotFoundError("Media file not found in the specified library");
  }
  if (item.trashedAt) {
    throw new BadRequestError("Cannot rename items in Trash");
  }

  const ext = extname(cleanFilename).toLowerCase();
  const isPhoto = PHOTO_EXTENSIONS.has(ext);
  const isVideo = VIDEO_EXTENSIONS.has(ext);
  if (!isPhoto && !isVideo) {
    throw new BadRequestError(`Unsupported media extension: ${ext || "(none)"}`);
  }
  if (item.mediaType === MediaType.PHOTO && !isPhoto) {
    throw new BadRequestError("Cannot change a photo extension to a non-photo extension");
  }
  if (item.mediaType === MediaType.VIDEO && !isVideo) {
    throw new BadRequestError("Cannot change a video extension to a non-video extension");
  }

  if (!existsSync(item.absolutePath)) {
    throw new BadRequestError(`Source file not found on disk: ${item.filename}`);
  }

  const destPath = join(item.directoryPath, cleanFilename);
  if (item.absolutePath === destPath) {
    return {
      item: PhotoService.formatMediaItem(item),
      previousFilename: item.filename,
    };
  }

  const isCaseOnlyRename = pathsEqualForFs(item.absolutePath, destPath);
  if (!isCaseOnlyRename && existsSync(destPath)) {
    throw new ConflictError(`A file named "${cleanFilename}" already exists in this folder`);
  }

  try {
    await moveFileSafely(item.absolutePath, destPath);
  } catch (err) {
    if (isReadOnlyFsError(err)) {
      throw new ForbiddenError("Library storage is read-only or lacks write permission");
    }
    throw err;
  }

  const destRelPath = relative(rootDir, destPath);
  db.transaction((tx) => {
    tx.update(mediaItems)
      .set({
        filename: cleanFilename,
        relativePath: destRelPath,
        absolutePath: destPath,
        updatedAt: new Date(),
      })
      .where(eq(mediaItems.id, item.id))
      .run();
  });

  SearchIndexService.syncMediaIds([item.id]);

  const updatedRow = db.select().from(mediaItems).where(eq(mediaItems.id, item.id)).get();
  if (!updatedRow) {
    throw new NotFoundError("Renamed media item disappeared");
  }

  sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
    spaceId,
    id: item.id,
    mediaIds: [item.id],
    reasons: [MediaUpdatedReason.METADATA],
  });

  log.info(
    { libraryId: input.libraryId, mediaId: item.id, from: item.filename, to: cleanFilename },
    "Renamed media file"
  );

  return {
    item: PhotoService.formatMediaItem(updatedRow),
    previousFilename: item.filename,
  };
}

async function persistAndQueueCopiedMedia(params: {
  spaceId: string;
  targetLibraryId: string;
  targetRootDir: string;
  targetDirPath: string;
  destPath: string;
  finalFilename: string;
  ext: string;
  isVideo: boolean;
}): Promise<string> {
  const {
    spaceId,
    targetLibraryId,
    targetRootDir,
    targetDirPath,
    destPath,
    finalFilename,
    ext,
    isVideo,
  } = params;
  const fileStat = await stat(destPath);
  const destRelPath = relative(targetRootDir, destPath);
  const newMediaId = generateDeterministicId(targetLibraryId, destRelPath);

  const record = await ScannerService.buildMediaRecord(
    newMediaId,
    spaceId,
    targetLibraryId,
    destPath,
    targetDirPath,
    finalFilename,
    destRelPath,
    isVideo ? MediaType.VIDEO : MediaType.PHOTO,
    ext,
    fileStat
  );

  db.transaction((tx) => {
    tx.insert(mediaItems)
      .values(record)
      .onConflictDoUpdate({
        target: mediaItems.id,
        set: ScannerService.buildConflictUpdateSet(record),
      })
      .run();
  });

  SearchIndexService.syncMediaIds([newMediaId]);

  try {
    await thumbnailQueue.add(
      "generate-thumbnail",
      {
        mediaId: newMediaId,
        sourcePath: destPath,
        sizes: ["small", "medium"] as ("small" | "medium")[],
        isVideo,
      },
      { jobId: `thumb-${newMediaId}-${Date.now()}` }
    );
  } catch {
    const ok = await ThumbnailService.generateThumbnails(
      newMediaId,
      destPath,
      ["small", "medium"],
      isVideo
    );
    if (ok) {
      db.update(mediaItems)
        .set({ hasThumbnail: true })
        .where(eq(mediaItems.id, newMediaId))
        .run();
    }
  }

  void MlService.enqueueMediaIfAuto(spaceId, [
    { mediaId: newMediaId, sourcePath: destPath, isVideo },
  ]);

  sseManager.broadcast(SseEventType.MEDIA_SCANNED, {
    id: newMediaId,
    libraryId: targetLibraryId,
    spaceId,
  });
  return newMediaId;
}

export async function moveStandaloneMediaItems(
  spaceId: string,
  sourceLibraryId: string,
  targetLibraryId: string,
  targetRootDir: string,
  targetDirPath: string,
  mediaIds: string[],
  conflictStrategy: MoveConflictStrategy = MoveConflictStrategy.RENAME
): Promise<{
  movedCount: number;
  skippedCount: number;
  movedIds: string[];
  errors: string[];
}> {
  const uniqueIds = Array.from(new Set(mediaIds));
  const itemsToMove: (typeof mediaItems.$inferSelect)[] = [];
  for (let i = 0; i < uniqueIds.length; i += DB_MUTATION_BATCH_SIZE) {
    const slice = uniqueIds.slice(i, i + DB_MUTATION_BATCH_SIZE);
    const batch = db
      .select()
      .from(mediaItems)
      .where(
        and(
          inArray(mediaItems.id, slice),
          eq(mediaItems.libraryId, sourceLibraryId),
          eq(mediaItems.spaceId, spaceId)
        )
      )
      .all();
    itemsToMove.push(...batch);
  }

  if (itemsToMove.length === 0) {
    throw new NotFoundError("No matching media items found to move");
  }

  assertLibrariesReadyForMutation([sourceLibraryId, targetLibraryId]);

  const movedIds: string[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  const touchedDirsByLib = new Map<string, { rootDir: string; dirs: Set<string> }>();
  const touchDir = (libId: string, rootDir: string, dirPath: string) => {
    let entry = touchedDirsByLib.get(libId);
    if (!entry) {
      entry = { rootDir, dirs: new Set() };
      touchedDirsByLib.set(libId, entry);
    }
    entry.dirs.add(dirPath);
  };

  const libRootCache = new Map<string, string>();
  const getLibRoot = (libId: string): string => {
    const cached = libRootCache.get(libId);
    if (cached) return cached;
    const lib = db.select().from(libraries).where(eq(libraries.id, libId)).get();
    const root = lib ? resolve(lib.path) : "";
    libRootCache.set(libId, root);
    return root;
  };

  let crossLibraryCount = 0;

  for (const item of itemsToMove) {
    if (item.trashedAt) {
      errors.push(`${item.filename}: cannot move trashed items`);
      continue;
    }

    if (item.libraryId === targetLibraryId && item.directoryPath === targetDirPath) {
      skippedCount++;
      continue;
    }

    if (!existsSync(item.absolutePath)) {
      errors.push(`${item.filename}: source file not found on disk`);
      continue;
    }

    const targetFileExists = existsSync(join(targetDirPath, item.filename));
    if (targetFileExists && conflictStrategy === MoveConflictStrategy.SKIP) {
      skippedCount++;
      continue;
    }

    const { destPath, finalFilename } = resolveUniqueFilePath(targetDirPath, item.filename);
    const destRelPath = relative(targetRootDir, destPath);

    try {
      await moveFileSafely(item.absolutePath, destPath);

      db.transaction((tx) => {
        tx.update(mediaItems)
          .set({
            libraryId: targetLibraryId,
            directoryPath: targetDirPath,
            filename: finalFilename,
            relativePath: destRelPath,
            absolutePath: destPath,
            updatedAt: new Date(),
          })
          .where(eq(mediaItems.id, item.id))
          .run();
      });

      movedIds.push(item.id);

      const srcRoot = getLibRoot(item.libraryId);
      if (srcRoot) touchDir(item.libraryId, srcRoot, item.directoryPath);
      touchDir(targetLibraryId, targetRootDir, targetDirPath);

      if (item.libraryId !== targetLibraryId) {
        crossLibraryCount++;
      }
    } catch (err) {
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      errors.push(`${item.filename}: ${err instanceof Error ? err.message : "Move failed"}`);
    }
  }

  if (movedIds.length > 0) {
    SearchIndexService.syncMediaIds(movedIds);
    sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
      spaceId,
      mediaIds: movedIds.length <= 200 ? movedIds : undefined,
      reasons: [MediaUpdatedReason.METADATA],
    });
  }
  for (const [libId, { rootDir, dirs }] of touchedDirsByLib.entries()) {
    await ScannerService.syncDirectoryAlbums(libId, spaceId, rootDir, dirs);
  }

  if (crossLibraryCount > 0) {
    recalculateLibraryCounts([
      targetLibraryId,
      ...itemsToMove.map((item) => item.libraryId),
    ]);
  }

  log.info(
    { targetLibraryId, targetDirPath, movedCount: movedIds.length },
    "Moved media files"
  );

  return {
    movedCount: movedIds.length,
    skippedCount,
    movedIds,
    errors,
  };
}

export async function copyMediaItems(
  spaceId: string,
  sourceLibraryId: string,
  targetLibraryId: string,
  targetRootDir: string,
  targetDirPath: string,
  mediaIds: string[],
  conflictStrategy: MoveConflictStrategy = MoveConflictStrategy.RENAME
): Promise<{
  skippedCount: number;
  copiedIds: string[];
  errors: string[];
}> {
  const uniqueIds = Array.from(new Set(mediaIds));
  const itemsToCopy: (typeof mediaItems.$inferSelect)[] = [];
  for (let i = 0; i < uniqueIds.length; i += DB_MUTATION_BATCH_SIZE) {
    const slice = uniqueIds.slice(i, i + DB_MUTATION_BATCH_SIZE);
    const batch = db
      .select()
      .from(mediaItems)
      .where(
        and(
          inArray(mediaItems.id, slice),
          eq(mediaItems.libraryId, sourceLibraryId),
          eq(mediaItems.spaceId, spaceId)
        )
      )
      .all();
    itemsToCopy.push(...batch);
  }

  if (itemsToCopy.length === 0) {
    throw new NotFoundError("No matching media items found to copy");
  }

  assertLibrariesReadyForMutation([sourceLibraryId, targetLibraryId]);

  const copiedIds: string[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  for (const item of itemsToCopy) {
    if (item.trashedAt) {
      errors.push(`${item.filename}: cannot copy trashed items`);
      continue;
    }
    if (!existsSync(item.absolutePath)) {
      errors.push(`${item.filename}: source file not found on disk`);
      continue;
    }

    const targetDirectPath = join(targetDirPath, item.filename);
    if (existsSync(targetDirectPath) && conflictStrategy === MoveConflictStrategy.SKIP) {
      skippedCount++;
      continue;
    }

    const ext = extname(item.filename).toLowerCase();
    const isPhoto = PHOTO_EXTENSIONS.has(ext);
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    if (!isPhoto && !isVideo) {
      errors.push(`${item.filename}: unsupported media extension`);
      continue;
    }

    const tempPath = join(targetDirPath, `.copy-${randomUUID()}${ext}`);
    try {
      await copyFile(item.absolutePath, tempPath);
      const { destPath, finalFilename } = resolveUniqueFilePath(targetDirPath, item.filename);
      await moveFileSafely(tempPath, destPath);

      const copiedId = await persistAndQueueCopiedMedia({
        spaceId,
        targetLibraryId,
        targetRootDir,
        targetDirPath,
        destPath,
        finalFilename,
        ext,
        isVideo,
      });
      copiedIds.push(copiedId);
    } catch (err) {
      await unlink(tempPath).catch(() => {});
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      errors.push(`${item.filename}: ${err instanceof Error ? err.message : "Copy failed"}`);
    }
  }

  if (copiedIds.length > 0) {
    recalculateLibraryCounts([targetLibraryId]);
    await ScannerService.syncDirectoryAlbums(
      targetLibraryId,
      spaceId,
      targetRootDir,
      new Set([targetDirPath])
    );
  }

  log.info(
    { targetLibraryId, targetDirPath, copiedCount: copiedIds.length },
    "Copied media files"
  );

  return {
    skippedCount,
    copiedIds,
    errors,
  };
}

export async function copyDirectoryRecursive(
  spaceId: string,
  params: {
    sourceLibraryId: string;
    sourceRootDir: string;
    sourceDirPath: string;
    targetLibraryId: string;
    targetRootDir: string;
    targetParentDirPath: string;
    conflictStrategy?: MoveConflictStrategy;
  }
): Promise<{
  copied: boolean;
  skipped: boolean;
  newPath: string;
  copiedMediaIds: string[];
}> {
  const {
    sourceLibraryId,
    sourceDirPath,
    sourceRootDir,
    targetLibraryId,
    targetRootDir,
    targetParentDirPath,
    conflictStrategy = MoveConflictStrategy.RENAME,
  } = params;

  if (sourceDirPath === sourceRootDir) {
    throw new BadRequestError("Cannot copy the root library directory");
  }

  assertLibrariesReadyForMutation([sourceLibraryId, targetLibraryId]);

  const desiredName = validateSegmentName(basename(sourceDirPath), "folder name");

  if (isSameOrDescendantPath(sourceDirPath, targetParentDirPath)) {
    throw new BadRequestError(
      "Cannot copy a folder into itself or one of its subdirectories"
    );
  }

  const directDestPath = join(targetParentDirPath, desiredName);
  if (existsSync(directDestPath) && conflictStrategy === MoveConflictStrategy.SKIP) {
    return {
      copied: false,
      skipped: true,
      newPath: relative(targetRootDir, directDestPath).split(sep).join("/"),
      copiedMediaIds: [],
    };
  }

  const { destPath: destRootDir } = resolveUniqueDirectoryPath(
    targetParentDirPath,
    desiredName
  );
  const newRelPath = relative(targetRootDir, destRootDir).split(sep).join("/");

  try {
    await mkdir(destRootDir, { recursive: true });
  } catch (err) {
    if (isReadOnlyFsError(err)) {
      throw new ForbiddenError("Library storage is read-only or lacks write permission");
    }
    throw err;
  }

  const copiedMediaIds: string[] = [];
  const touchedDirs = new Set<string>();
  const stack: Array<{ src: string; dest: string }> = [
    { src: sourceDirPath, dest: destRootDir },
  ];

  try {
    while (stack.length > 0) {
      const pair = stack.pop()!;
      const entries = await readdir(pair.src, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
        const srcChild = join(pair.src, entry.name);
        const destChild = join(pair.dest, entry.name);

        if (entry.isDirectory()) {
          await mkdir(destChild, { recursive: true });
          stack.push({ src: srcChild, dest: destChild });
          continue;
        }
        if (!entry.isFile()) continue;

        const ext = extname(entry.name).toLowerCase();
        const isPhoto = PHOTO_EXTENSIONS.has(ext);
        const isVideo = VIDEO_EXTENSIONS.has(ext);

        await copyFile(srcChild, destChild);
        if (!isPhoto && !isVideo) continue;

        const copiedId = await persistAndQueueCopiedMedia({
          spaceId,
          targetLibraryId,
          targetRootDir,
          targetDirPath: pair.dest,
          destPath: destChild,
          finalFilename: entry.name,
          ext,
          isVideo,
        });
        copiedMediaIds.push(copiedId);
        touchedDirs.add(pair.dest);
      }
    }
  } catch (err) {
    if (isReadOnlyFsError(err)) {
      throw new ForbiddenError("Library storage is read-only or lacks write permission");
    }
    throw err;
  }

  if (copiedMediaIds.length > 0) {
    recalculateLibraryCounts([targetLibraryId]);
    await ScannerService.syncDirectoryAlbums(
      targetLibraryId,
      spaceId,
      targetRootDir,
      touchedDirs
    );
    sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
      spaceId,
      action: AlbumUpdatedAction.CREATED,
    });
  }

  log.info(
    {
      sourceLibraryId,
      targetLibraryId,
      dest: newRelPath,
      copiedMediaCount: copiedMediaIds.length,
    },
    "Recursively copied folder"
  );

  return {
    copied: true,
    skipped: false,
    newPath: newRelPath,
    copiedMediaIds,
  };
}

export async function relocateDirectory(
  spaceId: string,
  params: {
    sourceLibraryId: string;
    sourceRootDir: string;
    sourceDirPath: string;
    targetLibraryId: string;
    targetRootDir: string;
    targetParentDirPath: string;
    newName?: string;
  }
): Promise<{
  previousPath: string;
  newPath: string;
  name: string;
  updatedMediaCount: number;
}> {
  const {
    sourceLibraryId,
    sourceRootDir,
    sourceDirPath,
    targetLibraryId,
    targetRootDir,
    targetParentDirPath,
  } = params;

  if (sourceDirPath === sourceRootDir) {
    throw new BadRequestError("Cannot rename or move the root library directory");
  }

  assertLibrariesReadyForMutation([sourceLibraryId, targetLibraryId]);

  const targetName = validateSegmentName(
    params.newName ?? basename(sourceDirPath),
    "folder name"
  );

  if (isSameOrDescendantPath(sourceDirPath, targetParentDirPath)) {
    throw new BadRequestError(
      "Cannot move a folder into itself or one of its subdirectories"
    );
  }

  const destDirPath = join(targetParentDirPath, targetName);
  const previousRelPath = relative(sourceRootDir, sourceDirPath).split(sep).join("/");
  const newRelPath = relative(targetRootDir, destDirPath).split(sep).join("/");

  const affectedRows = db
    .select({
      id: mediaItems.id,
      directoryPath: mediaItems.directoryPath,
      absolutePath: mediaItems.absolutePath,
    })
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.libraryId, sourceLibraryId),
        eq(mediaItems.spaceId, spaceId),
        buildDirectorySubtreeSql(sourceDirPath)
      )
    )
    .all();

  if (sourceDirPath === destDirPath && sourceLibraryId === targetLibraryId) {
    return {
      previousPath: previousRelPath,
      newPath: newRelPath,
      name: targetName,
      updatedMediaCount: 0,
    };
  }

  const isCaseOnlyRename = pathsEqualForFs(sourceDirPath, destDirPath);
  if (!isCaseOnlyRename && existsSync(destDirPath)) {
    throw new ConflictError(
      `A folder named "${targetName}" already exists at the destination`
    );
  }

  const { finalizeSourceCleanup } = await moveDirectorySafely(
    sourceDirPath,
    destDirPath
  ).catch((err) => {
    if (isReadOnlyFsError(err)) {
      throw new ForbiddenError("Library storage is read-only or lacks write permission");
    }
    throw err;
  });

  const now = new Date();
  const updatedIds: string[] = [];
  const touchedTargetDirs = new Set<string>();

  for (let i = 0; i < affectedRows.length; i += DB_MUTATION_BATCH_SIZE) {
    const batch = affectedRows.slice(i, i + DB_MUTATION_BATCH_SIZE);
    db.transaction((tx) => {
      for (const row of batch) {
        const nextDirPath = rebaseSubtreePath(
          row.directoryPath,
          sourceDirPath,
          destDirPath
        );
        const nextAbsPath = rebaseSubtreePath(
          row.absolutePath,
          sourceDirPath,
          destDirPath
        );
        const nextRelPath = relative(targetRootDir, nextAbsPath);

        tx.update(mediaItems)
          .set({
            libraryId: targetLibraryId,
            directoryPath: nextDirPath,
            relativePath: nextRelPath,
            absolutePath: nextAbsPath,
            updatedAt: now,
          })
          .where(eq(mediaItems.id, row.id))
          .run();

        updatedIds.push(row.id);
        touchedTargetDirs.add(nextDirPath);
      }
    });
  }

  await finalizeSourceCleanup();

  if (updatedIds.length > 0) {
    SearchIndexService.syncMediaIds(updatedIds);
  }

  pruneEmptyDirectoryAlbums(sourceLibraryId);
  if (touchedTargetDirs.size > 0) {
    await ScannerService.syncDirectoryAlbums(
      targetLibraryId,
      spaceId,
      targetRootDir,
      touchedTargetDirs
    );
  } else {
    AlbumService.invalidateDirectoryAlbumSync(spaceId);
  }

  if (sourceLibraryId !== targetLibraryId) {
    recalculateLibraryCounts([sourceLibraryId, targetLibraryId]);
  }

  if (updatedIds.length > 0) {
    sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
      spaceId,
      mediaIds: updatedIds.length <= 200 ? updatedIds : undefined,
      reasons: [MediaUpdatedReason.METADATA],
    });
  }
  sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
    spaceId,
    action: AlbumUpdatedAction.UPDATED,
  });

  log.info(
    {
      sourceLibraryId,
      targetLibraryId,
      from: previousRelPath,
      to: newRelPath,
      updatedMediaCount: updatedIds.length,
    },
    "Relocated folder"
  );

  return {
    previousPath: previousRelPath,
    newPath: newRelPath,
    name: targetName,
    updatedMediaCount: updatedIds.length,
  };
}

export async function deleteDirectoryRecursive(
  spaceId: string,
  libraryId: string,
  rootDir: string,
  resolvedPath: string,
  deleteNonMedia = false,
  preInspectedTree?: DirectoryTreeInspection
): Promise<{
  path: string;
  deletedMediaCount: number;
  deletedDirectoriesCount: number;
  deletedNonMediaCount: number;
}> {
  if (pathsEqualForFs(resolvedPath, rootDir)) {
    throw new BadRequestError("Cannot delete the root library directory");
  }

  assertLibrariesReadyForMutation([libraryId]);

  // Verify no other Space/Library references files in this subtree BEFORE mutating DB or disk
  if (countExternalDirectoryRefs(spaceId, libraryId, resolvedPath) > 0) {
    throw new ConflictError(
      "Folder files are still referenced by another library and cannot be removed from disk"
    );
  }

  const tree =
    preInspectedTree ??
    (await inspectDirectoryTree(
      resolvedPath,
      (ext) => PHOTO_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext)
    ));

  if (tree.nonMediaFiles.length > 0 && !deleteNonMedia) {
    throw new ConflictError(
      `Folder contains ${tree.nonMediaFiles.length} non-media file(s) (e.g. "${tree.nonMediaFiles[0]}"). Pass deleteNonMedia=true to remove them permanently.`,
      {
        nonMediaFilesCount: tree.nonMediaFiles.length,
        sampleFiles: tree.nonMediaFiles.slice(0, 5),
      }
    );
  }

  const relPath = relative(rootDir, resolvedPath).split(sep).join("/");
  const mediaIds = db
    .select({ id: mediaItems.id })
    .from(mediaItems)
    .where(
      and(
        eq(mediaItems.libraryId, libraryId),
        eq(mediaItems.spaceId, spaceId),
        buildDirectorySubtreeSql(resolvedPath)
      )
    )
    .all()
    .map((r) => r.id);

  let deletedMediaCount = 0;
  if (mediaIds.length > 0) {
    const deleteResult = await PhotoMutationService.permanentlyDeleteDetailed(
      mediaIds,
      spaceId
    );
    deletedMediaCount = deleteResult.deletedCount;
    if (deleteResult.errorsCount > 0) {
      if (deleteResult.hasPermissionError) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      throw new ConflictError(
        `Failed to delete ${deleteResult.errorsCount} media file(s) from disk; folder was not removed`
      );
    }
  }

  // Re-check before removing directory in case another Space/Library indexed this subtree concurrently
  if (countExternalDirectoryRefs(spaceId, libraryId, resolvedPath) > 0) {
    throw new ConflictError(
      "Folder files are still referenced by another library and cannot be removed from disk"
    );
  }

  try {
    await rm(resolvedPath, { recursive: true, force: true });
  } catch (err) {
    if (isReadOnlyFsError(err)) {
      throw new ForbiddenError("Library storage is read-only or lacks write permission");
    }
    throw err;
  }

  pruneEmptyDirectoryAlbums(libraryId);
  AlbumService.invalidateDirectoryAlbumSync(spaceId);
  sseManager.broadcast<AlbumUpdatedSseData>(SseEventType.ALBUM_UPDATED, {
    spaceId,
    action: AlbumUpdatedAction.DELETED,
  });

  const deletedDirectoriesCount = 1 + tree.subdirectoriesCount;
  const deletedNonMediaCount = tree.nonMediaFiles.length;

  log.info(
    {
      libraryId,
      relPath,
      deletedMediaCount,
      deletedDirectoriesCount,
      deletedNonMediaCount,
    },
    "Recursively deleted folder"
  );

  return {
    path: relPath,
    deletedMediaCount,
    deletedDirectoriesCount,
    deletedNonMediaCount,
  };
}
