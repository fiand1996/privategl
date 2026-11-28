import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { MomentDetailQuerySchema, QueryMomentsSchema } from "../dto/moment.dto.js";
import { MomentService } from "../service/moment.service.js";
import { BadRequestError } from "../../../common/errors/index.js";

function decodeMomentKey(rawKey: string | string[] | undefined): string {
  const val = Array.isArray(rawKey) ? rawKey[0] : rawKey;
  if (!val) throw new BadRequestError("Moment key is required");
  try {
    return decodeURIComponent(val).trim();
  } catch {
    return val.trim();
  }
}

export class MomentController {
  public static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scoped = req as SpaceScopedRequest;
      const query = QueryMomentsSchema.parse(req.query);
      const data = MomentService.list(scoped.space.spaceId, scoped.user!.userId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getDetail(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const scoped = req as SpaceScopedRequest;
      const momentKey = decodeMomentKey(req.params.key);
      const query = MomentDetailQuerySchema.parse(req.query);
      const data = await MomentService.getDetail(
        scoped.space.spaceId,
        scoped.user!.userId,
        momentKey,
        query
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async dismiss(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scoped = req as SpaceScopedRequest;
      const momentKey = decodeMomentKey(req.params.key);
      MomentService.dismiss(scoped.space.spaceId, scoped.user!.userId, momentKey);
      res.json({ success: true, data: { dismissed: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async restore(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scoped = req as SpaceScopedRequest;
      const momentKey = decodeMomentKey(req.params.key);
      MomentService.restore(scoped.space.spaceId, scoped.user!.userId, momentKey);
      res.json({ success: true, data: { dismissed: false } });
    } catch (err) {
      next(err);
    }
  }
}
