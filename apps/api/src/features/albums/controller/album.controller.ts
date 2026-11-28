import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { AlbumService } from "../service/album.service.js";
import { ZipDownloadService } from "../../photos/service/zip-download.service.js";
import {
  CreateVirtualAlbumSchema,
  QueryAlbumsSchema,
  UpdateVirtualAlbumSchema,
} from "../dto/album.dto.js";

export class AlbumController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = QueryAlbumsSchema.parse(req.query);
      const data = await AlbumService.list(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const data = await AlbumService.getById(id, spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CreateVirtualAlbumSchema.parse(req.body);
      const data = await AlbumService.create(spaceId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = UpdateVirtualAlbumSchema.parse(req.body);
      const data = await AlbumService.update(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      await AlbumService.delete(id, spaceId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async downloadZip(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      await ZipDownloadService.downloadAlbum(req, res, spaceId, id);
    } catch (err) {
      next(err);
    }
  }
}
