import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { ExploreService } from "../service/explore.service.js";
import {
  DismissDuplicateGroupSchema,
  ExploreListQuerySchema,
} from "../dto/explore.dto.js";

export class ExploreController {
  public static async getHighlights(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getHighlights(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getDuplicatesSummary(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getDuplicatesSummary(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getPeopleSummary(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getPeopleSummary(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getGear(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getGear(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async listPlaces(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const query = ExploreListQuerySchema.parse(req.query);
      const data = await ExploreService.listPlaces(spaceId, query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getDuplicates(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getDuplicates(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getNearDuplicates(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getNearDuplicates(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getPixelDuplicates(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.getPixelDuplicates(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async backfillPerceptualHashes(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.backfillMissingPerceptualHashes(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async dismissDuplicateGroup(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = DismissDuplicateGroupSchema.parse(req.body);
      const data = await ExploreService.dismissDuplicateGroup(spaceId, input.mediaIds);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async backfillHashes(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.backfillMissingHashes(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async backfillPlaces(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await ExploreService.backfillMissingPlaces(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
