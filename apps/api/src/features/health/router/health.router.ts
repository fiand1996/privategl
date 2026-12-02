import { Router } from "express";
import { UserRole } from "@repo/contracts";
import { HealthController } from "../controller/health.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";

export const healthRouter = Router();

healthRouter.get("/", HealthController.check);
healthRouter.get(
  "/update",
  requireAuthOrApiKey,
  requireRole([UserRole.ADMIN]),
  HealthController.checkUpdate,
);
