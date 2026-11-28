import { Router } from "express";
import { ApiKeyController } from "../controller/api-key.controller.js";
import { requireAuthOrApiKey } from "../../../common/middleware/auth.middleware.js";

export const apiKeyRouter = Router();

apiKeyRouter.use(requireAuthOrApiKey);

apiKeyRouter.get("/", ApiKeyController.list);
apiKeyRouter.post("/", ApiKeyController.create);
apiKeyRouter.delete("/:id", ApiKeyController.revoke);
