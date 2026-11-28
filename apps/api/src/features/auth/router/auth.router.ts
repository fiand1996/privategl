import { Router } from "express";
import { AuthController } from "../controller/auth.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";

export const authRouter = Router();

authRouter.get("/setup-status", AuthController.setupStatus);
authRouter.post("/login", AuthController.login);
authRouter.post("/register", AuthController.register);
authRouter.get("/me", requireAuthOrApiKey, AuthController.me);
authRouter.patch("/profile", requireAuthOrApiKey, AuthController.updateProfile);
