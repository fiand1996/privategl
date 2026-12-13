import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { TagController } from "../controller/tag.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const tagRouter = Router();

tagRouter.use(requireAuthOrApiKey);

tagRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), TagController.list);
tagRouter.post("/", requireSpaceRole(SpaceRole.EDITOR), TagController.create);
tagRouter.get(
  "/media/:id/suggestions",
  requireSpaceRole(SpaceRole.VIEWER),
  TagController.getSuggestionsForMedia
);
tagRouter.get("/:id/suggestions", requireSpaceRole(SpaceRole.VIEWER), TagController.getSuggestions);
tagRouter.post(
  "/:id/suggestions/accept",
  requireSpaceRole(SpaceRole.EDITOR),
  TagController.acceptSuggestions
);
tagRouter.post(
  "/:id/suggestions/reject",
  requireSpaceRole(SpaceRole.EDITOR),
  TagController.rejectSuggestions
);
tagRouter.patch("/:id", requireSpaceRole(SpaceRole.EDITOR), TagController.update);
tagRouter.delete("/:id", requireSpaceRole(SpaceRole.EDITOR), TagController.delete);
