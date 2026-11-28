import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { LibraryService } from "../service/library.service.js";
import { ScannerService } from "../service/scanner.service.js";
import {
  CreateLibrarySchema,
  TriggerScanSchema,
  UpdateLibrarySchema,
} from "../dto/library.dto.js";

export class LibraryController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await LibraryService.list(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await LibraryService.getStats(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const data = await LibraryService.getById(id, spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CreateLibrarySchema.parse(req.body);
      const data = await LibraryService.create(spaceId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = UpdateLibrarySchema.parse(req.body);
      const data = await LibraryService.update(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      await LibraryService.delete(id, spaceId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async triggerScan(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      await LibraryService.getById(id, spaceId);

      const input = TriggerScanSchema.parse(req.body);

      if (ScannerService.isScanning(id)) {
        res.json({
          success: true,
          data: { message: "Scan is already running in the background." },
        });
        return;
      }

      ScannerService.scanLibrary(id, input.scanType).catch(() => {});

      res.json({
        success: true,
        data: { message: "Scan initiated. Monitor progress via Server-Sent Events stream." },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async regenerateThumbnails(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const data = await LibraryService.regenerateThumbnails(id, spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async cleanupOrphanThumbnails(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await LibraryService.cleanupOrphanThumbnails();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
