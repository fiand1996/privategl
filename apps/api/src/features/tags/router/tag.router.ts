import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { TagController } from "../controller/tag.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const tagRouter = Router();

tagRouter.use(requireAuthOrApiKey);

tagRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), TagController.list);
tagRouter.post("/", requireSpaceRole(SpaceRole.EDITOR), TagController.create);
tagRouter.patch("/:id", requireSpaceRole(SpaceRole.EDITOR), TagController.update);
tagRouter.delete("/:id", requireSpaceRole(SpaceRole.EDITOR), TagController.delete);
