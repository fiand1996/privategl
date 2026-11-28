import type { Request, Response, NextFunction } from "express";
import { SpaceRole } from "@repo/contracts";
import { AuthenticatedRequest } from "./auth.middleware.js";
import {
  ResolvedSpaceContext,
  SpaceService,
} from "../../features/spaces/service/space.service.js";
import { UnauthorizedError } from "../errors/index.js";

export interface SpaceScopedRequest extends AuthenticatedRequest {
  space: ResolvedSpaceContext;
}

/**
 * Resolves active Space context from X-Space-Id header or ?space_id query param,
 * enforcing membership and minimum SpaceRole on every Space-scoped request.
 */
export function requireSpaceRole(minRole: SpaceRole = SpaceRole.VIEWER) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (!authReq.user?.userId) {
        throw new UnauthorizedError("Authentication required");
      }

      const rawHeader = req.header("X-Space-Id");
      const rawQuery = typeof req.query.space_id === "string" ? req.query.space_id : undefined;
      const requestedSpaceId = rawHeader?.trim() || rawQuery?.trim() || undefined;

      (req as SpaceScopedRequest).space = SpaceService.resolveSpaceForUser(
        authReq.user.userId,
        requestedSpaceId,
        minRole
      );
      next();
    } catch (err) {
      next(err);
    }
  };
}
