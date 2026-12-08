import type { Request, Response, NextFunction } from "express";
import { ValidationError } from "../../../common/errors/index.js";
import { QueueActionParamsSchema } from "../dto/health.dto.js";
import { HealthService } from "../service/health.service.js";

export class HealthController {
  static async check(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HealthService.check();
      const statusCode = result.status === "ok" ? 200 : 503;
      res.status(statusCode).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async checkUpdate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const forceRefresh = req.query.refresh === "true" || req.query.refresh === "1";
      const result = await HealthService.checkUpdate(forceRefresh);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getJobs(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await HealthService.getJobsOverview();
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async runQueueAction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const parsed = QueueActionParamsSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new ValidationError(
          "Invalid queue action parameters",
          parsed.error.flatten(),
        );
      }

      const result = await HealthService.runQueueAction(
        parsed.data.queueId,
        parsed.data.action,
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}
