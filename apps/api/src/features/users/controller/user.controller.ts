import type { Request, Response, NextFunction } from "express";
import { UserService } from "../service/user.service.js";
import {
  AdminCreateUserSchema,
  AdminUpdateUserSchema,
  AdminResetPasswordSchema,
  QueryUsersSchema,
} from "../dto/user.dto.js";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";

export class UserController {
  static async list(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = QueryUsersSchema.parse(req.query);
      const result = await UserService.list(query);
      res.json({
        success: true,
        data: result.users,
        pagination: result.pagination,
      });
    } catch (err) {
      next(err);
    }
  }

  static async get(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      const user = await UserService.getById(id);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  static async create(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = AdminCreateUserSchema.parse(req.body);
      const user = await UserService.create(input);
      res.status(201).json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  static async update(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const id = String(req.params.id);
      const input = AdminUpdateUserSchema.parse(req.body);
      const updated = await UserService.update(authReq.user.userId, id, input);
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  static async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      const input = AdminResetPasswordSchema.parse(req.body);
      await UserService.resetPassword(id, input.newPassword);
      res.json({ success: true, data: { reset: true } });
    } catch (err) {
      next(err);
    }
  }

  static async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const id = String(req.params.id);
      await UserService.delete(authReq.user.userId, id);
      res.json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }
}
