import { Router } from "express";
import { SpaceRole, UserRole } from "@repo/contracts";
import { LibraryController } from "../controller/library.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const libraryRouter = Router();

libraryRouter.use(requireAuthOrApiKey);

// Global server maintenance & directory picker (Admin only)
libraryRouter.get(
  "/browse-fs",
  requireRole([UserRole.ADMIN]),
  LibraryController.browseFilesystem
);
libraryRouter.get(
  "/thumbnails/stats",
  requireRole([UserRole.ADMIN]),
  LibraryController.getThumbnailCacheStats
);
libraryRouter.post(
  "/thumbnails/cleanup",
  requireRole([UserRole.ADMIN]),
  LibraryController.cleanupOrphanThumbnails
);

// Space-scoped Library operations
libraryRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), LibraryController.list);
libraryRouter.get("/stats", requireSpaceRole(SpaceRole.VIEWER), LibraryController.getStats);
libraryRouter.post("/", requireSpaceRole(SpaceRole.OWNER), LibraryController.create);
libraryRouter.get("/:id", requireSpaceRole(SpaceRole.VIEWER), LibraryController.get);
libraryRouter.patch("/:id", requireSpaceRole(SpaceRole.OWNER), LibraryController.update);
libraryRouter.delete("/:id", requireSpaceRole(SpaceRole.OWNER), LibraryController.delete);
libraryRouter.post("/:id/scan", requireSpaceRole(SpaceRole.OWNER), LibraryController.triggerScan);
libraryRouter.post(
  "/:id/thumbnails/regenerate",
  requireSpaceRole(SpaceRole.OWNER),
  LibraryController.regenerateThumbnails
);
