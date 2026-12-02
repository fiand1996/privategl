import type { Request, Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { PhotoService } from "../service/photo.service.js";
import { PhotoEditService } from "../service/photo-edit.service.js";
import { ImageEditProviderService } from "../service/prompt-edit-providers.js";
import { ZipDownloadService } from "../service/zip-download.service.js";
import {
  AiEditPreviewSchema,
  BulkUpdatePhotosSchema,
  CreateImageEditProviderSchema,
  DeleteMediaSchema,
  DownloadPhotosZipSchema,
  EditPhotoSchema,
  QueryGearFilterOptionsSchema,
  QueryMapClustersSchema,
  QueryPhotosSchema,
  TestImageEditProviderSchema,
  UpdateImageEditProviderSchema,
  UpdateSinglePhotoSchema,
} from "../dto/photo.dto.js";

export class PhotoController {
  public static async getMapClusters(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = QueryMapClustersSchema.parse(req.query);
      const data = await PhotoService.getMapClusters(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getGearFilterOptions(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = QueryGearFilterOptionsSchema.parse(req.query);
      const data = await PhotoService.getGearFilterOptions(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getLocationFilterOptions(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = QueryGearFilterOptionsSchema.parse(req.query);
      const data = await PhotoService.getLocationFilterOptions(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getTimeline(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = QueryPhotosSchema.parse(req.query);
      const data = await PhotoService.getTimeline(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getById(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const data = await PhotoService.getById(id, spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = UpdateSinglePhotoSchema.parse(req.body);
      const data = await PhotoService.update(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async editPhoto(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = EditPhotoSchema.parse(req.body);
      const data = await PhotoEditService.editPhoto(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getEditCapabilities(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await PhotoEditService.getCapabilities();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async createAiEditPreview(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = AiEditPreviewSchema.parse(req.body);
      const data = await PhotoEditService.createAiPreview(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async serveAiEditPreview(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const token = String(req.params.token);
      const buffer = PhotoEditService.getAiPreviewBuffer(id, spaceId, token);
      res.setHeader("Content-Type", "image/png");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }

  public static async bulkUpdate(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = BulkUpdatePhotosSchema.parse(req.body);
      const data = await PhotoService.bulkUpdate(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async permanentlyDelete(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = DeleteMediaSchema.parse(req.body);
      const data = await PhotoService.permanentlyDelete(input.ids, spaceId);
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
      const input = DownloadPhotosZipSchema.parse(req.body);
      await ZipDownloadService.downloadSelectedMedia(
        req,
        res,
        spaceId,
        input.ids,
        input.filename
      );
    } catch (err) {
      next(err);
    }
  }

  public static async emptyTrash(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await PhotoService.emptyTrash(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async listEditProviders(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = ImageEditProviderService.listProviders();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async createEditProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const input = CreateImageEditProviderSchema.parse(req.body ?? {});
      const data = ImageEditProviderService.createProvider(input, userId);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async updateEditProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = String(req.params.id);
      const input = UpdateImageEditProviderSchema.parse(req.body ?? {});
      const data = ImageEditProviderService.updateProvider(id, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteEditProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = String(req.params.id);
      ImageEditProviderService.deleteProvider(id);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async testEditProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const input = TestImageEditProviderSchema.parse(req.body ?? {});
      const data = await ImageEditProviderService.testProvider(input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
