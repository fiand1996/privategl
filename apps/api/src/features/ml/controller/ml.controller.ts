import type { Request, Response, NextFunction } from "express";
import { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import { ReindexMlSchema, SearchByRegionSchema } from "../dto/ml.dto.js";
import { MlClientService } from "../service/ml-client.service.js";
import { MlService } from "../service/ml.service.js";
import { FaceClusteringService } from "../service/face-clustering.service.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { SseEventType } from "@repo/contracts";

export class MlController {
  public static async getStatus(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
      const data = await MlService.getStatus(spaceId, forceRefresh);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async triggerIndex(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await MlService.enqueueSpacePending(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async reindexSpace(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = ReindexMlSchema.parse(req.body ?? {});
      const data = await MlService.reindexSpace(
        spaceId,
        input.modules,
        input.mediaIds
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async pauseQueue(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      await MlService.pauseQueue();
      res.json({ success: true, data: { paused: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async resumeQueue(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      await MlService.resumeQueue();
      res.json({ success: true, data: { paused: false } });
    } catch (err) {
      next(err);
    }
  }

  public static async unloadVram(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const unloaded = await MlClientService.unloadVram();
      res.json({ success: true, data: { unloaded } });
    } catch (err) {
      next(err);
    }
  }

  public static async clusterFaces(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = FaceClusteringService.assignAndClusterSpaceFaces(spaceId);
      if (data.assignedCount > 0 || data.newClustersCount > 0) {
        sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
      }
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async searchByRegion(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = SearchByRegionSchema.parse(req.body ?? {});
      const data = await MlService.searchByRegion(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
