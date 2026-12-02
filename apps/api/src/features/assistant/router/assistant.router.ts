import { Router } from "express";
import { SpaceRole, UserRole } from "@repo/contracts";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";
import { requireSpaceRole } from "../../../common/middleware/space.middleware.js";
import { AssistantController } from "../controller/assistant.controller.js";

export const assistantRouter = Router();

assistantRouter.use(requireAuthOrApiKey);

// Space-scoped assistant status & policy
assistantRouter.get(
  "/status",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.getStatus
);
assistantRouter.get(
  "/policy",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.getSpacePolicy
);
assistantRouter.patch(
  "/policy",
  requireSpaceRole(SpaceRole.OWNER),
  AssistantController.updateSpacePolicy
);

// Admin-only provider registry (supports local & external LLM/VLM endpoints)
assistantRouter.get(
  "/providers",
  requireRole([UserRole.ADMIN]),
  AssistantController.listProviders
);
assistantRouter.post(
  "/providers",
  requireRole([UserRole.ADMIN]),
  AssistantController.createProvider
);
assistantRouter.patch(
  "/providers/:id",
  requireRole([UserRole.ADMIN]),
  AssistantController.updateProvider
);
assistantRouter.delete(
  "/providers/:id",
  requireRole([UserRole.ADMIN]),
  AssistantController.deleteProvider
);
assistantRouter.post(
  "/providers/test",
  requireRole([UserRole.ADMIN]),
  AssistantController.testProvider
);

// Space-scoped conversations, streaming chat, and action confirmations
assistantRouter.get(
  "/conversations",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.listConversations
);
assistantRouter.get(
  "/conversations/:id",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.getConversation
);
assistantRouter.delete(
  "/conversations/:id",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.deleteConversation
);
assistantRouter.post(
  "/chat",
  requireSpaceRole(SpaceRole.VIEWER),
  AssistantController.chat
);
assistantRouter.post(
  "/actions/confirm",
  requireSpaceRole(SpaceRole.EDITOR),
  AssistantController.confirmAction
);
