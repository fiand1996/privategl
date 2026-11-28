import { Router } from "express";
import { UserController } from "../controller/user.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";
import { UserRole } from "@repo/contracts";

export const userRouter = Router();

// Guard all user management endpoints: Must be authenticated AND have role ADMIN
userRouter.use(requireAuthOrApiKey, requireRole([UserRole.ADMIN]));

userRouter.get("/", UserController.list);
userRouter.post("/", UserController.create);
userRouter.get("/:id", UserController.get);
userRouter.patch("/:id", UserController.update);
userRouter.patch("/:id/password", UserController.resetPassword);
userRouter.delete("/:id", UserController.delete);
