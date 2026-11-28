import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { MomentController } from "../controller/moment.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const momentRouter = Router();

momentRouter.use(requireAuthOrApiKey);

momentRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), MomentController.list);
momentRouter.get("/:key", requireSpaceRole(SpaceRole.VIEWER), MomentController.getDetail);
momentRouter.post(
  "/:key/dismiss",
  requireSpaceRole(SpaceRole.VIEWER),
  MomentController.dismiss
);
momentRouter.delete(
  "/:key/dismiss",
  requireSpaceRole(SpaceRole.VIEWER),
  MomentController.restore
);
