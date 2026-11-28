import { Router } from "express";
import { UserRole } from "@repo/contracts";
import { BackupController } from "../controller/backup.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";

export const backupRouter = Router();

backupRouter.use(requireAuthOrApiKey, requireRole([UserRole.ADMIN]));

backupRouter.get("/", BackupController.list);
backupRouter.post("/", BackupController.create);
backupRouter.get("/:filename/download", BackupController.download);
backupRouter.delete("/:filename", BackupController.remove);
