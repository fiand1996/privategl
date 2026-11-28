import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { TagService } from "../service/tag.service.js";
import { CreateTagSchema, ListTagsQuerySchema, UpdateTagSchema } from "../dto/tag.dto.js";

export class TagController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = ListTagsQuerySchema.parse(req.query);
      const data = await TagService.list(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = CreateTagSchema.parse(req.body);
      const data = await TagService.create(spaceId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      const input = UpdateTagSchema.parse(req.body);
      const data = await TagService.update(id, spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const id = String(req.params.id);
      await TagService.delete(id, spaceId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }
}
