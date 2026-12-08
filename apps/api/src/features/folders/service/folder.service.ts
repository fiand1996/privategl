import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { readdir, rmdir, stat, unlink } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, asc, desc, eq, inArray, lt, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import {
  generateDeterministicId,
  PHOTO_EXTENSIONS,
  ScannerService,
  VIDEO_EXTENSIONS,
} from "../../libraries/service/scanner.service.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { MlService } from "../../ml/service/ml.service.js";
import { thumbnailQueue } from "../../../common/queue/index.js";
import {
  CopyMediaInput,
  CopyMediaResult,
  CreateFolderInput,
  DeleteFolderInput,
  DeleteFolderResult,
  FolderBrowseResponse,
  FolderSortOption,
  FolderSubdirectory,
  FolderUploadResult,
  MediaType,
  MoveConflictStrategy,
  MoveFolderInput,
  MoveFolderResult,
  MoveMediaInput,
  MoveMediaResult,
  RenameFileInput,
  RenameFileResult,
  RenameFolderInput,
  RenameFolderResult,
  SseEventType,
} from "@repo/contracts";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import {
  isReadOnlyFsError,
  moveFileSafely,
  resolveDiskSubpath,
  resolveUniqueFilePath,
  validateSegmentName,
} from "../helper/folder.helper.js";
import {
  assertLibrariesReadyForMutation,
  copyMediaItems,
  deleteDirectoryRecursive,
  escapeSqlLike,
  relocateDirectory,
  renameMediaFile,
} from "../helper/folder-mutation.helper.js";

const log = createScopedLogger("FolderService");

interface FolderBrowseCursor {
  sort: FolderSortOption;
  v: string | number;
  id: string;
}

function encodeFolderCursor(cursor: FolderBrowseCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeFolderCursor(
  raw: string | undefined,
  expectedSort: FolderSortOption
): FolderBrowseCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(raw, "base64url").toString("utf8")
    ) as Partial<FolderBrowseCursor>;
    if (
      parsed.sort !== expectedSort ||
      typeof parsed.id !== "string" ||
      !parsed.id ||
      (typeof parsed.v !== "string" && typeof parsed.v !== "number")
    ) {
      return null;
    }
    return { sort: parsed.sort, v: parsed.v, id: parsed.id };
  } catch {
    return null;
  }
}

export class FolderService {
  public static resolveLibrarySubpath(
    libraryId: string,
    spaceId: string,
    targetSubPath?: string
  ) {
    const library = db
      .select()
      .from(libraries)
      .where(and(eq(libraries.id, libraryId), eq(libraries.spaceId, spaceId)))
      .get();

    if (!library) {
      throw new NotFoundError(`Library with ID ${libraryId} not found in active Space`);
    }

    const rootDir = resolve(library.path);
    const resolvedPath = resolveDiskSubpath(rootDir, targetSubPath);

    return { library, rootDir, resolvedPath };
  }

  public static async browse(
    libraryId: string,
    spaceId: string,
    targetSubPath?: string,
    options: {
      cursor?: string;
      limit?: number;
      sort?: FolderSortOption;
      q?: string;
    } = {}
  ): Promise<FolderBrowseResponse> {
    const { library, rootDir, resolvedPath } = this.resolveLibrarySubpath(
      libraryId,
      spaceId,
      targetSubPath
    );

    const limit = Math.min(Math.max(options.limit || 120, 1), 200);
    const sort = options.sort ?? FolderSortOption.NAME_ASC;
    const searchQuery = options.q?.trim() || "";
    const searchQueryLower = searchQuery.toLowerCase();
    const isFirstPage = !options.cursor;

    const relFromRoot = relative(rootDir, resolvedPath);
    const segments = relFromRoot ? relFromRoot.split(sep).filter(Boolean) : [];
    const breadcrumbs = [{ name: library.name, path: "" }];

    let currentAccum = "";
    for (const segment of segments) {
      currentAccum = currentAccum ? `${currentAccum}/${segment}` : segment;
      breadcrumbs.push({ name: segment, path: currentAccum });
    }

    let subfolders: FolderSubdirectory[] = [];
    if (isFirstPage) {
      let folderEntries: { name: string; fullPath: string }[] = [];
      try {
        const dirEntries = await readdir(resolvedPath, { withFileTypes: true });
        folderEntries = dirEntries
          .filter(
            (d) =>
              d.isDirectory() &&
              !d.name.startsWith(".") &&
              (!searchQueryLower ||
                d.name.normalize("NFC").toLowerCase().includes(searchQueryLower.normalize("NFC")))
          )
          .map((d) => ({ name: d.name, fullPath: join(resolvedPath, d.name) }));
      } catch (err) {
        log.warn({ resolvedPath, err }, "Failed to read subdirectories");
      }

      // Efficient single-query batch aggregation for all subfolders (including legacy NFC paths)
      const folderStats = new Map<string, { count: number; coverMediaId: string | null }>();
      if (folderEntries.length > 0) {
        const subPaths = Array.from(
          new Set(folderEntries.flatMap((f) => [f.fullPath, f.fullPath.normalize("NFC")]))
        );
        const batchStats = db
          .select({
            directoryPath: mediaItems.directoryPath,
            count: sql<number>`count(*)`,
            coverMediaId: sql<string>`min(${mediaItems.id})`,
          })
          .from(mediaItems)
          .where(
            and(
              eq(mediaItems.libraryId, libraryId),
              eq(mediaItems.spaceId, spaceId),
              inArray(mediaItems.directoryPath, subPaths),
              activeMediaCondition()
            )
          )
          .groupBy(mediaItems.directoryPath)
          .all();

        for (const stat of batchStats) {
          const existing = folderStats.get(stat.directoryPath);
          folderStats.set(stat.directoryPath, {
            count: (existing?.count ?? 0) + stat.count,
            coverMediaId: existing?.coverMediaId ?? (stat.coverMediaId || null),
          });
        }
      }

      subfolders = folderEntries.map((sub) => {
        const subRel = relative(rootDir, sub.fullPath).split(sep).join("/");
        const directStats = folderStats.get(sub.fullPath);
        const legacyStats =
          sub.fullPath.normalize("NFC") !== sub.fullPath
            ? folderStats.get(sub.fullPath.normalize("NFC"))
            : undefined;
        const stats = {
          count: (directStats?.count ?? 0) + (legacyStats?.count ?? 0),
          coverMediaId: directStats?.coverMediaId ?? legacyStats?.coverMediaId ?? null,
        };

        return {
          name: sub.name,
          path: subRel,
          itemCount: stats.count,
          coverMediaId: stats.coverMediaId,
        };
      });

      subfolders.sort((a, b) => {
        if (sort === FolderSortOption.NAME_DESC) {
          return b.name.localeCompare(a.name, undefined, {
            numeric: true,
            sensitivity: "base",
          });
        }
        if (sort === FolderSortOption.LARGEST) {
          const diff = b.itemCount - a.itemCount;
          if (diff !== 0) return diff;
        }
        return a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        });
      });
    }

    const dirCandidates = Array.from(
      new Set([resolvedPath, resolvedPath.normalize("NFC"), resolvedPath.normalize("NFD")])
    );
    const directoryFilter =
      dirCandidates.length === 1
        ? eq(mediaItems.directoryPath, dirCandidates[0]!)
        : inArray(mediaItems.directoryPath, dirCandidates);

    const baseConditions: (SQLWrapper | undefined)[] = [
      eq(mediaItems.libraryId, libraryId),
      eq(mediaItems.spaceId, spaceId),
      directoryFilter,
      activeMediaCondition(),
    ];

    if (searchQueryLower) {
      const pattern = `%${escapeSqlLike(searchQueryLower)}%`;
      baseConditions.push(
        sql`lower(${mediaItems.filename}) LIKE ${pattern} ESCAPE '\\'`
      );
    }

    const totalMedia = isFirstPage
      ? db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(and(...baseConditions))
          .get()?.count || 0
      : -1;

    const mediaConditions = [...baseConditions];
    const parsedCursor = decodeFolderCursor(options.cursor, sort);
    const nameKeyExpr = sql<string>`lower(${mediaItems.filename})`;
    const newestKeyExpr = sql<number>`coalesce(${mediaItems.takenAt}, ${mediaItems.fileCreatedAt}, ${mediaItems.createdAt})`;

    let orderByClauses: SQL[];
    switch (sort) {
      case FolderSortOption.NAME_DESC: {
        orderByClauses = [desc(nameKeyExpr), desc(mediaItems.id)];
        if (parsedCursor && typeof parsedCursor.v === "string") {
          mediaConditions.push(
            sql`(${nameKeyExpr} < ${parsedCursor.v} OR (${nameKeyExpr} = ${parsedCursor.v} AND ${mediaItems.id} < ${parsedCursor.id}))`
          );
        }
        break;
      }
      case FolderSortOption.NEWEST: {
        orderByClauses = [desc(newestKeyExpr), desc(mediaItems.id)];
        if (parsedCursor && typeof parsedCursor.v === "number") {
          mediaConditions.push(
            sql`(${newestKeyExpr} < ${parsedCursor.v} OR (${newestKeyExpr} = ${parsedCursor.v} AND ${mediaItems.id} < ${parsedCursor.id}))`
          );
        }
        break;
      }
      case FolderSortOption.LARGEST: {
        orderByClauses = [desc(mediaItems.sizeBytes), desc(mediaItems.id)];
        if (parsedCursor && typeof parsedCursor.v === "number") {
          mediaConditions.push(
            or(
              lt(mediaItems.sizeBytes, parsedCursor.v),
              and(eq(mediaItems.sizeBytes, parsedCursor.v), lt(mediaItems.id, parsedCursor.id))
            )
          );
        }
        break;
      }
      case FolderSortOption.NAME_ASC:
      default: {
        orderByClauses = [asc(nameKeyExpr), asc(mediaItems.id)];
        if (parsedCursor && typeof parsedCursor.v === "string") {
          mediaConditions.push(
            sql`(${nameKeyExpr} > ${parsedCursor.v} OR (${nameKeyExpr} = ${parsedCursor.v} AND ${mediaItems.id} > ${parsedCursor.id}))`
          );
        }
        break;
      }
    }

    const rawMediaRows = db
      .select(PhotoService.LIST_COLUMNS)
      .from(mediaItems)
      .where(and(...mediaConditions))
      .orderBy(...orderByClauses)
      .limit(limit + 1)
      .all();

    const hasMore = rawMediaRows.length > limit;
    const pageRows = hasMore ? rawMediaRows.slice(0, limit) : rawMediaRows;
    const lastRow = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;

    let nextCursor: string | null = null;
    if (hasMore && lastRow) {
      let cursorValue: string | number;
      switch (sort) {
        case FolderSortOption.NAME_DESC:
        case FolderSortOption.NAME_ASC:
          cursorValue = lastRow.filename.toLowerCase();
          break;
        case FolderSortOption.LARGEST:
          cursorValue = lastRow.sizeBytes;
          break;
        case FolderSortOption.NEWEST:
        default:
          cursorValue = (lastRow.takenAt ?? lastRow.fileCreatedAt ?? lastRow.createdAt).getTime();
          break;
      }
      nextCursor = encodeFolderCursor({
        sort,
        v: cursorValue,
        id: lastRow.id,
      });
    }

    const media = pageRows.map((r) => PhotoService.formatMediaItem(r));

    return {
      libraryId,
      libraryName: library.name,
      currentPath: relFromRoot,
      breadcrumbs,
      folders: subfolders,
      media,
      totalFolders: isFirstPage ? subfolders.length : -1,
      totalMedia,
      nextCursor,
      hasMore,
    };
  }

  public static async createFolder(
    spaceId: string,
    input: CreateFolderInput
  ): Promise<FolderSubdirectory> {
    const cleanName = validateSegmentName(input.name, "folder name");
    assertLibrariesReadyForMutation([input.libraryId]);

    const { rootDir, resolvedPath: parentDir } = this.resolveLibrarySubpath(
      input.libraryId,
      spaceId,
      input.parentPath
    );

    const targetDir = join(parentDir, cleanName);
    if (existsSync(targetDir)) {
      throw new BadRequestError(`Folder "${cleanName}" already exists`);
    }

    try {
      mkdirSync(targetDir, { recursive: false });
    } catch (err) {
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      throw err;
    }

    const relPath = relative(rootDir, targetDir);
    log.info({ libraryId: input.libraryId, relPath }, "Created folder");

    return {
      name: cleanName,
      path: relPath,
      itemCount: 0,
      coverMediaId: null,
    };
  }

  public static async deleteFolder(
    spaceId: string,
    input: DeleteFolderInput
  ): Promise<DeleteFolderResult> {
    const { rootDir, resolvedPath } = this.resolveLibrarySubpath(
      input.libraryId,
      spaceId,
      input.path
    );

    if (input.recursive) {
      return deleteDirectoryRecursive(
        spaceId,
        input.libraryId,
        rootDir,
        resolvedPath,
        input
      );
    }

    return this.deleteEmptyFolder(spaceId, input);
  }

  public static async renameFile(
    spaceId: string,
    input: RenameFileInput
  ): Promise<RenameFileResult> {
    const { rootDir } = this.resolveLibrarySubpath(input.libraryId, spaceId);
    return renameMediaFile(spaceId, rootDir, input);
  }

  public static async renameFolder(
    spaceId: string,
    input: RenameFolderInput
  ): Promise<RenameFolderResult> {
    const { rootDir, resolvedPath } = this.resolveLibrarySubpath(
      input.libraryId,
      spaceId,
      input.path
    );
    const parentDirPath = dirname(resolvedPath);
    return relocateDirectory(spaceId, {
      sourceLibraryId: input.libraryId,
      sourceRootDir: rootDir,
      sourceDirPath: resolvedPath,
      targetLibraryId: input.libraryId,
      targetRootDir: rootDir,
      targetParentDirPath: parentDirPath,
      newName: input.newName,
    });
  }

  public static async moveFolder(
    spaceId: string,
    input: MoveFolderInput
  ): Promise<MoveFolderResult> {
    const { rootDir: sourceRootDir, resolvedPath: sourceDirPath } =
      this.resolveLibrarySubpath(input.sourceLibraryId, spaceId, input.sourcePath);
    const { rootDir: targetRootDir, resolvedPath: targetParentDirPath } =
      this.resolveLibrarySubpath(input.targetLibraryId, spaceId, input.targetParentPath);

    const result = await relocateDirectory(spaceId, {
      sourceLibraryId: input.sourceLibraryId,
      sourceRootDir,
      sourceDirPath,
      targetLibraryId: input.targetLibraryId,
      targetRootDir,
      targetParentDirPath,
      newName: input.newName,
    });

    return {
      sourcePath: result.previousPath,
      targetPath: result.newPath,
      name: result.name,
      movedMediaCount: result.updatedMediaCount,
    };
  }

  public static async copyMedia(
    spaceId: string,
    input: CopyMediaInput
  ): Promise<CopyMediaResult> {
    const {
      library: targetLib,
      rootDir: targetRootDir,
      resolvedPath: targetDirPath,
    } = this.resolveLibrarySubpath(input.targetLibraryId, spaceId, input.targetPath);

    return copyMediaItems(spaceId, targetLib.id, targetRootDir, targetDirPath, input);
  }

  public static async deleteEmptyFolder(
    spaceId: string,
    input: DeleteFolderInput
  ): Promise<DeleteFolderResult> {
    assertLibrariesReadyForMutation([input.libraryId]);
    const { rootDir, resolvedPath } = this.resolveLibrarySubpath(
      input.libraryId,
      spaceId,
      input.path
    );

    if (resolvedPath === rootDir) {
      throw new BadRequestError("Cannot delete the root library directory");
    }

    const targetStat = await stat(resolvedPath);
    if (!targetStat.isDirectory()) {
      throw new BadRequestError("Target path is not a folder");
    }

    const entries = await readdir(resolvedPath);
    if (entries.length > 0) {
      throw new BadRequestError(
        "Folder is not empty. Remove or move all files and subfolders inside first."
      );
    }

    try {
      await rmdir(resolvedPath);
    } catch (err) {
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOTEMPTY" || code === "EEXIST") {
        throw new BadRequestError(
          "Folder is not empty. Remove or move all files and subfolders inside first."
        );
      }
      throw err;
    }

    await ScannerService.syncDirectoryAlbums(
      input.libraryId,
      spaceId,
      rootDir,
      new Set([resolvedPath])
    );

    const relPath = relative(rootDir, resolvedPath);
    log.info({ libraryId: input.libraryId, relPath }, "Deleted empty folder");

    return {
      deleted: true,
      path: relPath,
    };
  }

  public static async moveMedia(
    spaceId: string,
    input: MoveMediaInput
  ): Promise<MoveMediaResult> {
    const {
      library: targetLib,
      rootDir: targetRootDir,
      resolvedPath: targetDirPath,
    } = this.resolveLibrarySubpath(input.targetLibraryId, spaceId, input.targetPath);

    const uniqueIds = Array.from(new Set(input.mediaIds));
    const itemsToMove: (typeof mediaItems.$inferSelect)[] = [];
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = db
        .select()
        .from(mediaItems)
        .where(and(inArray(mediaItems.id, slice), eq(mediaItems.spaceId, spaceId)))
        .all();
      itemsToMove.push(...batch);
    }

    if (itemsToMove.length === 0) {
      throw new NotFoundError("No matching media items found to move");
    }

    assertLibrariesReadyForMutation([
      targetLib.id,
      ...itemsToMove.map((item) => item.libraryId),
    ]);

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

    const conflictStrategy = input.conflictStrategy ?? MoveConflictStrategy.RENAME;
    let crossLibraryCount = 0;

    for (const item of itemsToMove) {
      if (item.trashedAt) {
        errors.push(`${item.filename}: cannot move trashed items`);
        continue;
      }

      if (item.libraryId === targetLib.id && item.directoryPath === targetDirPath) {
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
              libraryId: targetLib.id,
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
        touchDir(targetLib.id, targetRootDir, targetDirPath);

        if (item.libraryId !== targetLib.id) {
          crossLibraryCount++;
        }
      } catch (err) {
        if (isReadOnlyFsError(err)) {
          throw new ForbiddenError("Library storage is read-only or lacks write permission");
        }
        const msg = err instanceof Error ? err.message : "Move failed";
        errors.push(`${item.filename}: ${msg}`);
      }
    }

    // Sync Directory Album covers and Library itemCounts after batch move
    if (movedIds.length > 0) {
      SearchIndexService.syncMediaIds(movedIds);
    }
    for (const [libId, { rootDir, dirs }] of touchedDirsByLib.entries()) {
      await ScannerService.syncDirectoryAlbums(libId, spaceId, rootDir, dirs);
    }

    if (crossLibraryCount > 0) {
      const affectedLibIds = new Set(itemsToMove.map((i) => i.libraryId));
      affectedLibIds.add(targetLib.id);
      for (const libId of affectedLibIds) {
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

    log.info(
      { targetLibraryId: targetLib.id, targetDirPath, movedCount: movedIds.length },
      "Moved media files"
    );

    return {
      movedCount: movedIds.length,
      skippedCount,
      failedCount: errors.length,
      movedIds,
      errors,
    };
  }

  public static async uploadFileStream(
    spaceId: string,
    libraryId: string,
    targetSubPath: string | undefined,
    rawFilename: string,
    stream: Readable
  ): Promise<FolderUploadResult> {
    const cleanFilename = basename(rawFilename.trim());
    if (
      !cleanFilename ||
      cleanFilename === "." ||
      cleanFilename === ".." ||
      cleanFilename.startsWith(".") ||
      cleanFilename.includes("\0")
    ) {
      stream.resume();
      throw new BadRequestError("Invalid upload filename");
    }
    if (Buffer.byteLength(cleanFilename, "utf8") > 255) {
      stream.resume();
      throw new BadRequestError("Filename exceeds maximum 255-byte filesystem limit");
    }

    const ext = extname(cleanFilename).toLowerCase();
    const isPhoto = PHOTO_EXTENSIONS.has(ext);
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    if (!isPhoto && !isVideo) {
      stream.resume();
      throw new BadRequestError(`Unsupported media file type: ${ext || "(no extension)"}`);
    }

    const { rootDir, resolvedPath: targetDirPath } = this.resolveLibrarySubpath(
      libraryId,
      spaceId,
      targetSubPath
    );

    // Stage to hidden temp file first so concurrent scanners ignore partial uploads
    const tempFilename = `.upload-${randomUUID()}${ext}`;
    const tempPath = join(targetDirPath, tempFilename);

    try {
      await pipeline(stream, createWriteStream(tempPath));
    } catch (err) {
      await unlink(tempPath).catch(() => {});
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      throw err;
    }

    try {
      const tempStat = await stat(tempPath);
      if (tempStat.size === 0) {
        await unlink(tempPath).catch(() => {});
        throw new BadRequestError("Cannot upload empty 0-byte file");
      }

      const {
        destPath: finalDestPath,
        finalFilename,
        renamed,
      } = resolveUniqueFilePath(targetDirPath, cleanFilename);

      await moveFileSafely(tempPath, finalDestPath);

      const fileStat = await stat(finalDestPath);
      const relPath = relative(rootDir, finalDestPath);
      const mediaId = generateDeterministicId(libraryId, relPath);

      const record = await ScannerService.buildMediaRecord(
        mediaId,
        spaceId,
        libraryId,
        finalDestPath,
        targetDirPath,
        finalFilename,
        relPath,
        isPhoto ? MediaType.PHOTO : MediaType.VIDEO,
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
      SearchIndexService.syncMediaIds([mediaId]);

      const count =
        db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(eq(mediaItems.libraryId, libraryId))
          .get()?.count ?? 0;

      db.update(libraries)
        .set({ itemCount: count, updatedAt: new Date() })
        .where(eq(libraries.id, libraryId))
        .run();

      await ScannerService.syncDirectoryAlbums(libraryId, spaceId, rootDir, new Set([targetDirPath]));

      try {
        await thumbnailQueue.add(
          "generate-thumbnail",
          {
            mediaId,
            sourcePath: finalDestPath,
            sizes: ["small", "medium"] as ("small" | "medium")[],
            isVideo,
          },
          { jobId: `thumb-${mediaId}-${Date.now()}` }
        );
      } catch {
        const ok = await ThumbnailService.generateThumbnails(
          mediaId,
          finalDestPath,
          ["small", "medium"],
          isVideo
        );
        if (ok) {
          db.update(mediaItems)
            .set({ hasThumbnail: true })
            .where(eq(mediaItems.id, mediaId))
            .run();
        }
      }

      void MlService.enqueueMediaIfAuto(spaceId, [
        { mediaId, sourcePath: finalDestPath, isVideo },
      ]);

      const savedRow = db.select().from(mediaItems).where(eq(mediaItems.id, mediaId)).get();
      if (!savedRow) {
        throw new Error("Uploaded media record disappeared after indexing");
      }

      sseManager.broadcast(SseEventType.MEDIA_SCANNED, {
        id: mediaId,
        libraryId,
        spaceId,
      });

      log.info({ libraryId, mediaId, finalFilename }, "Uploaded & indexed media file");

      return {
        item: PhotoService.formatMediaItem(savedRow),
        finalFilename,
        renamed,
      };
    } catch (err) {
      await unlink(tempPath).catch(() => {});
      if (isReadOnlyFsError(err)) {
        throw new ForbiddenError("Library storage is read-only or lacks write permission");
      }
      throw err;
    }
  }
}
