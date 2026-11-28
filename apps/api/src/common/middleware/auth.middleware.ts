import type { Request, Response, NextFunction } from "express";
import { AuthService } from "../../features/auth/service/auth.service.js";
import { ApiKeyService } from "../../features/api-keys/service/api-key.service.js";
import { TokenPayload, UserRole } from "../../features/auth/dto/auth.dto.js";
import { ForbiddenError, UnauthorizedError } from "../errors/index.js";

export interface AuthenticatedRequest extends Request {
  user: TokenPayload;
}

export async function requireAuthOrApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const apiKeyHeader =
    req.header("X-API-Key") || (req.query.api_key as string | undefined);
  const authHeader = req.header("Authorization");

  // 1. Try API Key
  if (apiKeyHeader) {
    try {
      const user = await ApiKeyService.validateKey(apiKeyHeader);
      if (!user) {
        res.status(401).json({
          success: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Invalid, expired, or suspended API key.",
          },
        });
        return;
      }
      (req as AuthenticatedRequest).user = {
        userId: user.id,
        username: user.username,
        role: user.role as UserRole,
      };
      next();
      return;
    } catch {
      res.status(500).json({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed to validate API key.",
        },
      });
      return;
    }
  }

  // 2. Try Bearer JWT or query param ?token=
  const token =
    (authHeader && authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null) || (req.query.token as string | undefined);

  if (token) {
    try {
      const payload = AuthService.verifyToken(token);
      (req as AuthenticatedRequest).user = payload;
      next();
      return;
    } catch {
      res.status(401).json({
        success: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Invalid or expired authorization token.",
        },
      });
      return;
    }
  }

  res.status(401).json({
    success: false,
    error: {
      code: "UNAUTHORIZED",
      message:
        "Authentication required: Provide 'X-API-Key' header or 'Authorization: Bearer <token>'.",
    },
  });
}

/**
 * Role-Based Access Control (RBAC) middleware guard.
 */
export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.user) {
      throw new UnauthorizedError("Authentication required");
    }
    if (!allowedRoles.includes(authReq.user.role)) {
      throw new ForbiddenError(
        `Forbidden: Role '${authReq.user.role}' is not authorized to access this resource.`
      );
    }
    next();
  };
}
