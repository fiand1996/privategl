import type { Request, Response, NextFunction } from "express";
import { ApiKeyService } from "../service/api-key.service.js";
import { CreateApiKeySchema } from "../dto/api-key.dto.js";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";

export class ApiKeyController {
  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const keys = await ApiKeyService.listKeys(authReq.user.userId);
      res.json({ success: true, data: keys });
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = CreateApiKeySchema.parse(req.body);
      const result = await ApiKeyService.generateKey(authReq.user.userId, input);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async revoke(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const id = String(req.params.id);
      await ApiKeyService.revokeKey(authReq.user.userId, id);
      res.json({ success: true, data: { revoked: true } });
    } catch (err) {
      next(err);
    }
  }
}
