import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { PhotoController } from "../controller/photo.controller.js";
import { StreamController } from "../controller/stream.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const photoRouter = Router();

photoRouter.use(requireAuthOrApiKey);

// Streaming & Thumbnails
photoRouter.get("/:id/file", requireSpaceRole(SpaceRole.VIEWER), StreamController.streamFile);
photoRouter.get(
  "/:id/thumbnail",
  requireSpaceRole(SpaceRole.VIEWER),
  StreamController.serveThumbnail
);

// Timeline, Map Clusters, Filter Options & CRUD
photoRouter.get(
  "/map-clusters",
  requireSpaceRole(SpaceRole.VIEWER),
  PhotoController.getMapClusters
);
photoRouter.get(
  "/filter-options",
  requireSpaceRole(SpaceRole.VIEWER),
  PhotoController.getGearFilterOptions
);
photoRouter.get(
  "/location-options",
  requireSpaceRole(SpaceRole.VIEWER),
  PhotoController.getLocationFilterOptions
);
photoRouter.get("/timeline", requireSpaceRole(SpaceRole.VIEWER), PhotoController.getTimeline);
photoRouter.get("/edit/capabilities", requireSpaceRole(SpaceRole.VIEWER), PhotoController.getEditCapabilities);
photoRouter.post("/download-zip", requireSpaceRole(SpaceRole.VIEWER), PhotoController.downloadZip);
photoRouter.post("/bulk", requireSpaceRole(SpaceRole.EDITOR), PhotoController.bulkUpdate);
photoRouter.post("/delete", requireSpaceRole(SpaceRole.OWNER), PhotoController.permanentlyDelete);
photoRouter.delete("/trash", requireSpaceRole(SpaceRole.OWNER), PhotoController.emptyTrash);
photoRouter.get("/:id", requireSpaceRole(SpaceRole.VIEWER), PhotoController.getById);
photoRouter.patch("/:id", requireSpaceRole(SpaceRole.EDITOR), PhotoController.update);
photoRouter.post("/:id/edit/ai-preview", requireSpaceRole(SpaceRole.EDITOR), PhotoController.createAiEditPreview);
photoRouter.get("/:id/edit/ai-preview/:token", requireSpaceRole(SpaceRole.VIEWER), PhotoController.serveAiEditPreview);
photoRouter.post("/:id/edit", requireSpaceRole(SpaceRole.EDITOR), PhotoController.editPhoto);
