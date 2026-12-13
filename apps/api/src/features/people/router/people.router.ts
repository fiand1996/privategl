import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { PeopleController } from "../controller/people.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const peopleRouter = Router();

peopleRouter.use(requireAuthOrApiKey);

peopleRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), PeopleController.list);
peopleRouter.get(
  "/unassigned",
  requireSpaceRole(SpaceRole.VIEWER),
  PeopleController.listUnassigned
);
peopleRouter.post("/", requireSpaceRole(SpaceRole.EDITOR), PeopleController.create);
peopleRouter.get("/:id/avatar", requireSpaceRole(SpaceRole.VIEWER), PeopleController.getAvatar);
peopleRouter.get(
  "/faces/:id/crop",
  requireSpaceRole(SpaceRole.VIEWER),
  PeopleController.getFaceCrop
);
peopleRouter.get("/:id", requireSpaceRole(SpaceRole.VIEWER), PeopleController.get);
peopleRouter.patch("/:id", requireSpaceRole(SpaceRole.EDITOR), PeopleController.update);
peopleRouter.post("/merge", requireSpaceRole(SpaceRole.EDITOR), PeopleController.merge);
peopleRouter.post(
  "/media/:id/faces",
  requireSpaceRole(SpaceRole.EDITOR),
  PeopleController.assignFace
);
peopleRouter.post(
  "/faces/:id/assign",
  requireSpaceRole(SpaceRole.EDITOR),
  PeopleController.assignExistingFace
);
peopleRouter.post(
  "/faces/:id/unassign",
  requireSpaceRole(SpaceRole.EDITOR),
  PeopleController.unassignFace
);
peopleRouter.delete("/faces/:id", requireSpaceRole(SpaceRole.EDITOR), PeopleController.removeFace);
