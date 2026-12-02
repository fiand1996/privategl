import type { Request, Response, NextFunction } from "express";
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
}
