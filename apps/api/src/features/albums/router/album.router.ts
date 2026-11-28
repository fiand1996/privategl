import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { AlbumController } from "../controller/album.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const albumRouter = Router();

albumRouter.use(requireAuthOrApiKey);

albumRouter.get("/", requireSpaceRole(SpaceRole.VIEWER), AlbumController.list);
albumRouter.post("/", requireSpaceRole(SpaceRole.EDITOR), AlbumController.create);
albumRouter.get("/:id", requireSpaceRole(SpaceRole.VIEWER), AlbumController.get);
albumRouter.get("/:id/download-zip", requireSpaceRole(SpaceRole.VIEWER), AlbumController.downloadZip);
albumRouter.patch("/:id", requireSpaceRole(SpaceRole.EDITOR), AlbumController.update);
albumRouter.delete("/:id", requireSpaceRole(SpaceRole.EDITOR), AlbumController.delete);
