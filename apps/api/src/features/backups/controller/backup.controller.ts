import { createReadStream } from "node:fs";
import type { NextFunction, Request, Response } from "express";
import { CreateBackupSchema } from "../dto/backup.dto.js";
import { BackupService } from "../service/backup.service.js";

export class BackupController {
  static async list(
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const data = await BackupService.listBackups();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async create(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const input = CreateBackupSchema.parse(req.body ?? {});
      const record = await BackupService.createBackup(input.label);
      res.status(201).json({ success: true, data: record });
    } catch (err) {
      next(err);
    }
  }

  static async download(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const { filename, filePath, sizeBytes } =
        await BackupService.getBackupFile(String(req.params.filename ?? ""));

      res.setHeader("Content-Type", "application/vnd.sqlite3");
      res.setHeader("Content-Length", String(sizeBytes));
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${filename}"`,
      );
      res.setHeader("Cache-Control", "no-store");

      const stream = createReadStream(filePath);
      stream.on("error", (err) => {
        if (!res.headersSent) {
          next(err);
        } else {
          res.destroy(err);
        }
      });
      res.on("close", () => {
        stream.destroy();
      });
      stream.pipe(res);
    } catch (err) {
      next(err);
    }
  }

  static async remove(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const result = await BackupService.deleteBackup(
        String(req.params.filename ?? ""),
      );
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}
