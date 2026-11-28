import { Router } from "express";
import { SettingsController } from "../controller/settings.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";

export const settingsRouter = Router();

settingsRouter.get("/", SettingsController.get);
settingsRouter.patch("/", requireAuthOrApiKey, SettingsController.update);
