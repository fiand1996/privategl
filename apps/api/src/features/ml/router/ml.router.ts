import { Router } from "express";
import { SpaceRole, UserRole } from "@repo/contracts";
import { MlController } from "../controller/ml.controller.js";
import { requireAuthOrApiKey, requireRole } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const mlRouter = Router();

mlRouter.use(requireAuthOrApiKey);

mlRouter.get("/status", requireSpaceRole(SpaceRole.VIEWER), MlController.getStatus);
mlRouter.post("/index", requireSpaceRole(SpaceRole.EDITOR), MlController.triggerIndex);
mlRouter.post("/reindex", requireSpaceRole(SpaceRole.EDITOR), MlController.reindexSpace);
mlRouter.post(
  "/cluster-faces",
  requireSpaceRole(SpaceRole.EDITOR),
  MlController.clusterFaces
);
mlRouter.post("/pause", requireRole([UserRole.ADMIN]), MlController.pauseQueue);
mlRouter.post("/resume", requireRole([UserRole.ADMIN]), MlController.resumeQueue);
mlRouter.post("/unload", requireRole([UserRole.ADMIN]), MlController.unloadVram);
mlRouter.post(
  "/search-region",
  requireSpaceRole(SpaceRole.VIEWER),
  MlController.searchByRegion
);
