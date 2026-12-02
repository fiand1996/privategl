import type { NextFunction, Request, Response } from "express";
import { AssistantStreamEventType } from "@repo/contracts";
import { AppError } from "../../../common/errors/index.js";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";
import type { SpaceScopedRequest } from "../../../common/middleware/space.middleware.js";
import {
  AssistantChatSchema,
  AssistantConfirmActionSchema,
  CreateAssistantProviderSchema,
  TestAssistantProviderSchema,
  UpdateAssistantProviderSchema,
  UpdateSpaceAssistantPolicySchema,
} from "../dto/assistant.dto.js";
import { AssistantService } from "../service/assistant.service.js";

function getParamId(req: Request): string {
  const raw = req.params.id;
  return Array.isArray(raw) ? raw[0] : raw;
}

export class AssistantController {
  public static async getStatus(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await AssistantService.getStatus(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async listProviders(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const data = await AssistantService.listProviders();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async createProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { userId } = (req as AuthenticatedRequest).user;
      const input = CreateAssistantProviderSchema.parse(req.body ?? {});
      const data = await AssistantService.createProvider(userId, input);
      res.status(201).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async updateProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = getParamId(req);
      const input = UpdateAssistantProviderSchema.parse(req.body ?? {});
      const data = await AssistantService.updateProvider(id, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const id = getParamId(req);
      await AssistantService.deleteProvider(id);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async testProvider(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const input = TestAssistantProviderSchema.parse(req.body ?? {});
      const data = await AssistantService.testProvider(input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getSpacePolicy(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const data = await AssistantService.getSpacePolicy(spaceId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async updateSpacePolicy(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const input = UpdateSpaceAssistantPolicySchema.parse(req.body ?? {});
      const data = await AssistantService.updateSpacePolicy(spaceId, input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async listConversations(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const { userId } = (req as SpaceScopedRequest).user;
      const data = await AssistantService.listConversations(spaceId, userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async getConversation(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const { userId } = (req as SpaceScopedRequest).user;
      const id = getParamId(req);
      const data = await AssistantService.getConversation(id, spaceId, userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteConversation(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const { userId } = (req as SpaceScopedRequest).user;
      const id = getParamId(req);
      await AssistantService.deleteConversation(id, spaceId, userId);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async chat(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    let input;
    try {
      input = AssistantChatSchema.parse(req.body ?? {});
    } catch (err) {
      next(err);
      return;
    }

    const { spaceId, role } = (req as SpaceScopedRequest).space;
    const { userId } = (req as SpaceScopedRequest).user;
    const abortController = new AbortController();
    let streamStarted = false;

    const writeEvent = (payload: unknown): void => {
      if (res.writableEnded || res.destroyed) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      await AssistantService.streamChat({
        spaceId,
        spaceRole: role,
        userId,
        input,
        signal: abortController.signal,
        emit: (event) => {
          if (!streamStarted) {
            streamStarted = true;
            res.setHeader("Content-Type", "text/event-stream");
            res.setHeader("Cache-Control", "no-cache, no-transform");
            res.setHeader("Connection", "keep-alive");
            res.setHeader("X-Accel-Buffering", "no");
            res.flushHeaders();
          }
          writeEvent(event);
        },
      });

      if (!streamStarted) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache, no-transform");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("X-Accel-Buffering", "no");
        res.flushHeaders();
      }
      if (!res.writableEnded) {
        res.end();
      }
    } catch (err) {
      if (!streamStarted) {
        next(err);
        return;
      }

      if (!abortController.signal.aborted) {
        const code = err instanceof AppError ? err.code : "ASSISTANT_ERROR";
        const message =
          err instanceof Error ? err.message : "Assistant request failed";
        writeEvent({
          event: AssistantStreamEventType.ERROR,
          conversationId: input.conversationId,
          code,
          message,
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  }

  public static async confirmAction(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { spaceId } = (req as SpaceScopedRequest).space;
      const { userId } = (req as SpaceScopedRequest).user;
      const input = AssistantConfirmActionSchema.parse(req.body ?? {});
      const data = await AssistantService.confirmAction({
        spaceId,
        userId,
        input,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
