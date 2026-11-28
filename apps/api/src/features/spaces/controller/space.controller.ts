import type { Request, Response, NextFunction } from "express";
import { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import { CreateSpaceSchema, UpdateSpaceSchema } from "../dto/space.dto.js";
import { SpaceService } from "../service/space.service.js";

export class SpaceController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const data = await SpaceService.listForUser(userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const input = CreateSpaceSchema.parse(req.body);
      const data = await SpaceService.createForUser(userId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const id = String(req.params.id);
      const input = UpdateSpaceSchema.parse(req.body);
      const data = await SpaceService.updateForUser(userId, id, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const id = String(req.params.id);
      await SpaceService.deleteForUser(userId, id);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }
}
