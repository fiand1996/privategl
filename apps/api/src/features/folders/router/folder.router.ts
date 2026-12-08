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
folderRouter.post("/entries/move", requireSpaceRole(SpaceRole.OWNER), FolderController.moveEntries);
folderRouter.post("/entries/copy", requireSpaceRole(SpaceRole.OWNER), FolderController.copyEntries);
folderRouter.post("/entries/delete", requireSpaceRole(SpaceRole.OWNER), FolderController.deleteEntries);
folderRouter.post("/entries/metadata", requireSpaceRole(SpaceRole.EDITOR), FolderController.updateEntriesMetadata);
folderRouter.post("/entries/download-zip", requireSpaceRole(SpaceRole.VIEWER), FolderController.downloadEntriesZip);
folderRouter.post("/upload", requireSpaceRole(SpaceRole.EDITOR), FolderController.upload);
