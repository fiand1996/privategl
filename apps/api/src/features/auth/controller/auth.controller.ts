import type { Request, Response, NextFunction } from "express";
import { AuthService } from "../service/auth.service.js";
import {
  LoginSchema,
  RegisterSchema,
  UpdateProfileSchema,
} from "../dto/auth.dto.js";
import type { AuthenticatedRequest } from "../../../common/middleware/auth.middleware.js";

export class AuthController {
  static async setupStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = AuthService.getSetupStatus();
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = LoginSchema.parse(req.body);
      const result = await AuthService.login(input);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = RegisterSchema.parse(req.body);
      const result = await AuthService.register(input);
      res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const user = await AuthService.me(authReq.user.userId);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  static async updateProfile(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = UpdateProfileSchema.parse(req.body);
      const user = await AuthService.updateProfile(authReq.user.userId, input);
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }
}
