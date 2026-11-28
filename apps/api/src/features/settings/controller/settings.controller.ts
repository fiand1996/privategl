import type { Request, Response, NextFunction } from "express";
import { SettingsService } from "../service/settings.service.js";
import { UpdateSettingsSchema } from "../dto/settings.dto.js";

export class SettingsController {
  static async get(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const settings = await SettingsService.getSettings();
      res.json({ success: true, data: settings });
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = UpdateSettingsSchema.parse(req.body);
      const updated = await SettingsService.updateSettings(input);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
}
