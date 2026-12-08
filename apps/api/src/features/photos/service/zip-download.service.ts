import { existsSync } from "node:fs";
import { basename, dirname, relative, sep } from "node:path";
import type { Request, Response } from "express";
import { ZipArchive, type ArchiverError } from "archiver";
import { and, eq, inArray } from "drizzle-orm";
import { AlbumType } from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { activeMediaCondition, mediaItems } from "../schema/photo.schema.js";
import { albums, albumMedia } from "../../albums/schema/album.schema.js";
import { FolderService } from "../../folders/service/folder.service.js";
import { buildDirectorySubtreeSql } from "../../folders/helper/folder-mutation.helper.js";
import { deduplicateAncestorDirectories } from "../../folders/helper/folder.helper.js";
import { PhotoService } from "./photo.service.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("ZipDownloadService");

export const MAX_ZIP_ITEMS = 1000;

export interface ZipEntrySource {
  absolutePath: string;
  entryName: string;
}

import {
  sanitizeZipFilename,
  buildContentDisposition,
  deduplicateEntryName,
} from "../helper/zip-download.helper.js";

export class ZipDownloadService {
  public static async streamZipArchive(
    _req: Request,
    res: Response,
    rawZipFilename: string,
    entries: ZipEntrySource[]
  ): Promise<void> {
    if (entries.length === 0) {
      throw new NotFoundError("No media items available to download");
    }

    if (entries.length > MAX_ZIP_ITEMS) {
      throw new BadRequestError(
        `Too many files selected (${entries.length}). Maximum ${MAX_ZIP_ITEMS} files per ZIP download.`
      );
    }

    const validEntries = entries.filter((entry) => existsSync(entry.absolutePath));
    if (validEntries.length === 0) {
      throw new NotFoundError("No downloadable media files found on disk");
    }

    const zipFilename = sanitizeZipFilename(rawZipFilename);
    res.status(200);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", buildContentDisposition(zipFilename));
    res.setHeader("Cache-Control", "no-store");

    // Store mode: photos & videos are already compressed, so skipping deflate
    // makes streaming near-instant without spiking server CPU.
    const archive = new ZipArchive({ store: true });
    const usedNames = new Set<string>();
    let aborted = false;

    archive.on("warning", (err: ArchiverError) => {
      log.warn({ err, zipFilename }, "ZIP archiver warning");
    });

    await new Promise<void>((resolveStream, rejectStream) => {
      const cleanup = () => {
        res.off("close", handleClientClose);
        res.off("finish", handleFinish);
        res.off("error", handleError);
        archive.off("error", handleError);
      };

      const handleFinish = () => {
        cleanup();
        resolveStream();
      };

      const handleError = (err: unknown) => {
        cleanup();
        if (aborted) {
          resolveStream();
          return;
        }
        if (res.headersSent) {
          log.error({ err, zipFilename }, "ZIP stream failed after headers sent");
          res.destroy();
          resolveStream();
          return;
        }
        rejectStream(err);
      };

      const handleClientClose = () => {
        if (!res.writableFinished && !aborted) {
          aborted = true;
          archive.abort();
          log.debug({ zipFilename }, "Client closed connection; aborted ZIP stream");
          cleanup();
          resolveStream();
        }
      };

      res.on("close", handleClientClose);
      res.on("finish", handleFinish);
      res.on("error", handleError);
      archive.on("error", handleError);

      archive.pipe(res);

      for (const entry of validEntries) {
        if (aborted) break;
        const uniqueName = deduplicateEntryName(entry.entryName, usedNames);
        archive.file(entry.absolutePath, { name: uniqueName });
      }

      void archive.finalize().catch(handleError);
    });
  }

  public static async downloadSelectedMedia(
    req: Request,
    res: Response,
    spaceId: string,
    ids: string[],
    archiveName?: string
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) {
      throw new BadRequestError("At least one media ID must be provided");
    }
    if (uniqueIds.length > MAX_ZIP_ITEMS) {
      throw new BadRequestError(
        `Too many files selected (${uniqueIds.length}). Maximum ${MAX_ZIP_ITEMS} files per ZIP download.`
      );
    }

    const rows: { id: string; filename: string; absolutePath: string }[] = [];
    for (let i = 0; i < uniqueIds.length; i += 400) {
      const slice = uniqueIds.slice(i, i + 400);
      const batch = db
        .select({
          id: mediaItems.id,
          filename: mediaItems.filename,
          absolutePath: mediaItems.absolutePath,
        })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice)))
        .all();
      rows.push(...batch);
    }

    if (rows.length === 0) {
      throw new NotFoundError("No matching media items found in active Space");
    }

    const entries: ZipEntrySource[] = rows.map((row) => ({
      absolutePath: row.absolutePath,
      entryName: row.filename,
    }));

    const defaultName =
      archiveName ||
      `privategl-media-${new Date().toISOString().slice(0, 10)}`;

    await this.streamZipArchive(req, res, defaultName, entries);
  }

  public static async downloadAlbum(
    req: Request,
    res: Response,
    spaceId: string,
    albumId: string
  ): Promise<void> {
    const album = db
      .select()
      .from(albums)
      .where(and(eq(albums.id, albumId), eq(albums.spaceId, spaceId)))
      .get();

    if (!album) {
      throw new NotFoundError(`Album with ID ${albumId} not found`);
    }

    const rows =
      album.albumType === AlbumType.SMART
        ? await PhotoService.getSmartAlbumDownloadRows(
            spaceId,
            PhotoService.parseSmartRule(album.smartQueryJson),
            MAX_ZIP_ITEMS
          )
        : album.albumType === AlbumType.DIRECTORY && album.directoryPath
          ? db
              .select({
                filename: mediaItems.filename,
                absolutePath: mediaItems.absolutePath,
              })
              .from(mediaItems)
              .where(
                and(
                  eq(mediaItems.spaceId, spaceId),
                  album.libraryId
                    ? eq(mediaItems.libraryId, album.libraryId)
                    : eq(mediaItems.spaceId, spaceId),
                  eq(mediaItems.directoryPath, album.directoryPath),
                  activeMediaCondition()
                )
              )
              .all()
          : db
              .select({
                filename: mediaItems.filename,
                absolutePath: mediaItems.absolutePath,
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
              .where(eq(albumMedia.albumId, album.id))
              .all();

    const entries: ZipEntrySource[] = rows.map((row) => ({
      absolutePath: row.absolutePath,
      entryName: row.filename,
    }));

    await this.streamZipArchive(req, res, album.name || "album", entries);
  }

  public static async downloadFolder(
    req: Request,
    res: Response,
    spaceId: string,
    libraryId: string,
    subPath?: string
  ): Promise<void> {
    const { library, rootDir, resolvedPath } = FolderService.resolveLibrarySubpath(
      libraryId,
      spaceId,
      subPath
    );

    const rows = db
      .select({
        filename: mediaItems.filename,
        absolutePath: mediaItems.absolutePath,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.libraryId, libraryId),
          eq(mediaItems.spaceId, spaceId),
          buildDirectorySubtreeSql(resolvedPath),
          activeMediaCondition()
        )
      )
      .all();

    const entries: ZipEntrySource[] = rows.map((row) => {
      const rel = relative(resolvedPath, row.absolutePath).split(sep).join("/");
      return {
        absolutePath: row.absolutePath,
        entryName: rel && !rel.startsWith("..") ? rel : row.filename,
      };
    });

    const folderLabel =
      resolvedPath === rootDir ? library.name : basename(resolvedPath);

    await this.streamZipArchive(req, res, folderLabel || "folder", entries);
  }

  public static async downloadFolderEntries(
    req: Request,
    res: Response,
    spaceId: string,
    input: {
      libraryId: string;
      folderPaths?: string[];
      mediaIds?: string[];
      archiveName?: string;
    }
  ): Promise<void> {
    const folderPaths = input.folderPaths ?? [];
    const mediaIds = Array.from(new Set(input.mediaIds ?? []));
    if (folderPaths.length === 0 && mediaIds.length === 0) {
      throw new BadRequestError("Select at least one folder or file to download");
    }

    const resolvedFolders: { rootDir: string; resolvedPath: string }[] = [];
    for (const subPath of folderPaths) {
      resolvedFolders.push(
        FolderService.resolveLibrarySubpath(input.libraryId, spaceId, subPath)
      );
    }

    const dedupedDirPaths = deduplicateAncestorDirectories(
      resolvedFolders.map((f) => f.resolvedPath)
    );

    const seenMediaIds = new Set<string>();
    const entries: ZipEntrySource[] = [];

    for (const dirPath of dedupedDirPaths) {
      const parentOfDir = dirname(dirPath);
      const rows = db
        .select({
          id: mediaItems.id,
          filename: mediaItems.filename,
          absolutePath: mediaItems.absolutePath,
        })
        .from(mediaItems)
        .where(
          and(
            eq(mediaItems.libraryId, input.libraryId),
            eq(mediaItems.spaceId, spaceId),
            buildDirectorySubtreeSql(dirPath),
            activeMediaCondition()
          )
        )
        .all();

      for (const row of rows) {
        if (seenMediaIds.has(row.id)) continue;
        seenMediaIds.add(row.id);
        const rel = relative(parentOfDir, row.absolutePath).split(sep).join("/");
        entries.push({
          absolutePath: row.absolutePath,
          entryName: rel && !rel.startsWith("..") ? rel : row.filename,
        });
      }
    }

    if (mediaIds.length > 0) {
      for (let i = 0; i < mediaIds.length; i += 400) {
        const slice = mediaIds.slice(i, i + 400);
        const rows = db
          .select({
            id: mediaItems.id,
            filename: mediaItems.filename,
            absolutePath: mediaItems.absolutePath,
          })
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
          if (seenMediaIds.has(row.id)) continue;
          seenMediaIds.add(row.id);
          entries.push({
            absolutePath: row.absolutePath,
            entryName: row.filename,
          });
        }
      }
    }

    const label =
      input.archiveName ||
      `privategl-files-${new Date().toISOString().slice(0, 10)}`;

    await this.streamZipArchive(req, res, label, entries);
  }
}
