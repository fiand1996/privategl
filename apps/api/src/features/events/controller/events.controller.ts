import type { Request, Response, NextFunction } from "express";
import crypto from "node:crypto";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { AuthService } from "../../auth/service/auth.service.js";
import { ScannerService } from "../../libraries/service/scanner.service.js";
import { SseEventType } from "@repo/contracts";
import { z } from "zod";

const BroadcastSchema = z.object({
  event: z.nativeEnum(SseEventType).default(SseEventType.SYSTEM_NOTICE),
  message: z.string().min(1).max(500),
  data: z.record(z.string(), z.unknown()).optional(),
});

export class EventsController {
  static stream(req: Request, res: Response): void {
    // 1. Set standard SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no"); // Disable buffering for Nginx
    res.flushHeaders();

    // 2. Identify user if token provided in query or Authorization header
    let userId: string | undefined;
    const token =
      (req.query.token as string | undefined) ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.slice(7)
        : undefined);

    if (token) {
      try {
        const payload = AuthService.verifyToken(token);
        userId = payload.userId;
      } catch {
        // Continue as anonymous client if token is invalid
      }
    }

    const clientId = crypto.randomUUID();
    const cleanup = sseManager.register(clientId, res, userId);

    // Immediately replay active scan snapshots so refreshed browser tabs see live progress
    for (const scan of ScannerService.getActiveScans()) {
      sseManager.sendToClient(clientId, SseEventType.SCAN_PROGRESS, scan);
    }

    res.on("close", () => {
      cleanup();
    });
  }

  static broadcast(req: Request, res: Response, next: NextFunction): void {
    try {
      const input = BroadcastSchema.parse(req.body);
      sseManager.broadcast(input.event, {
        message: input.message,
        payload: input.data,
        sentAt: new Date().toISOString(),
      });

      res.json({
        success: true,
        data: {
          broadcasted: true,
          activeSubscribers: sseManager.getActiveCount(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
}
