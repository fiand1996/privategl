import { Router } from "express";
import { SpaceRole } from "@repo/contracts";
import { FolderController } from "../controller/folder.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";

export const folderRouter = Router();

folderRouter.use(requireAuthOrApiKey);

folderRouter.get("/browse", requireSpaceRole(SpaceRole.VIEWER), FolderController.browse);
folderRouter.get("/download-zip", requireSpaceRole(SpaceRole.VIEWER), FolderController.downloadZip);
folderRouter.post("/mkdir", requireSpaceRole(SpaceRole.OWNER), FolderController.createFolder);
folderRouter.patch("/rename", requireSpaceRole(SpaceRole.OWNER), FolderController.renameFolder);
folderRouter.patch("/file/rename", requireSpaceRole(SpaceRole.OWNER), FolderController.renameFile);
folderRouter.delete("/", requireSpaceRole(SpaceRole.OWNER), FolderController.deleteFolder);
folderRouter.post("/move", requireSpaceRole(SpaceRole.OWNER), FolderController.move);
folderRouter.post("/move-folder", requireSpaceRole(SpaceRole.OWNER), FolderController.moveFolder);
folderRouter.post("/copy", requireSpaceRole(SpaceRole.OWNER), FolderController.copy);
folderRouter.post("/upload", requireSpaceRole(SpaceRole.EDITOR), FolderController.upload);
