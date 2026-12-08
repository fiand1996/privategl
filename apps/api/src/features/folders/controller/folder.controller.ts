import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { FolderService } from "../service/folder.service.js";
import { ZipDownloadService } from "../../photos/service/zip-download.service.js";
import {
  BrowseFolderSchema,
  CopyEntriesSchema,
  CreateFolderSchema,
  DeleteEntriesSchema,
  DownloadEntriesZipSchema,
  FolderPathQuerySchema,
  MoveEntriesSchema,
  RenameFileSchema,
  RenameFolderSchema,
  UpdateEntriesMetadataSchema,
} from "../dto/folder.dto.js";
import { BadRequestError } from "../../../common/errors/index.js";

export class FolderController {
  public static async browse(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = BrowseFolderSchema.parse(req.query);
      const data = await FolderService.browse(query.libraryId, spaceId, query.path, {
        cursor: query.cursor,
        limit: query.limit,
        sort: query.sort,
        q: query.q,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async downloadZip(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = FolderPathQuerySchema.parse(req.query);
      await ZipDownloadService.downloadFolder(req, res, spaceId, query.libraryId, query.path);
    } catch (err) {
      next(err);
    }
  }

  public static async createFolder(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CreateFolderSchema.parse(req.body);
      const data = await FolderService.createFolder(spaceId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async renameFile(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = RenameFileSchema.parse(req.body);
      const data = await FolderService.renameFile(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async renameFolder(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = RenameFolderSchema.parse(req.body);
      const data = await FolderService.renameFolder(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async moveEntries(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = MoveEntriesSchema.parse(req.body);
      const data = await FolderService.moveEntries(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async copyEntries(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CopyEntriesSchema.parse(req.body);
      const data = await FolderService.copyEntries(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteEntries(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = DeleteEntriesSchema.parse(req.body);
      const data = await FolderService.deleteEntries(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async updateEntriesMetadata(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = UpdateEntriesMetadataSchema.parse(req.body);
      const data = await FolderService.updateEntriesMetadata(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async downloadEntriesZip(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = DownloadEntriesZipSchema.parse(req.body);
      await ZipDownloadService.downloadFolderEntries(req, res, spaceId, input);
    } catch (err) {
      next(err);
    }
  }

  public static async upload(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = FolderPathQuerySchema.parse(req.query);
      const headerName = req.headers["x-file-name"];
      const rawName = Array.isArray(headerName) ? headerName[0] : headerName;
      if (!rawName || typeof rawName !== "string") {
        throw new BadRequestError("Missing X-File-Name header for upload");
      }

      let decodedFilename = rawName;
      try {
        decodedFilename = decodeURIComponent(rawName);
      } catch {
        // keep raw header value if not percent-encoded
      }

      const data = await FolderService.uploadFileStream(
        spaceId,
        query.libraryId,
        query.path,
        decodedFilename,
        req
      );
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
