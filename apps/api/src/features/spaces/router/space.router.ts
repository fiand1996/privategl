import { Router } from "express";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";
import { SpaceController } from "../controller/space.controller.js";

export const spaceRouter = Router();

spaceRouter.use(requireAuthOrApiKey);

spaceRouter.get("/", SpaceController.list);
spaceRouter.post("/", SpaceController.create);
spaceRouter.patch("/:id", SpaceController.update);
spaceRouter.delete("/:id", SpaceController.delete);
