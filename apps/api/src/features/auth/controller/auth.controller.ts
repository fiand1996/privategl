import type { Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { UnauthorizedError } from "../../../common/errors/index.js";
import { AuthService } from "../service/auth.service.js";
import { SessionService } from "../service/session.service.js";
import { TwoFactorService } from "../service/two-factor.service.js";
import { OidcCallbackError, OidcService } from "../service/oidc.service.js";
import { users } from "../schema/auth.schema.js";
import {
  clearRefreshCookie,
  parseCookies,
  REFRESH_COOKIE_NAME,
  setRefreshCookie,
} from "../helper/auth-crypto.helper.js";
import {
  getClientMeta,
  isMobileTokenClient,
  resolveMobileOidcUserAgent,
  sendMobileOidcResult,
} from "../helper/auth-http.helper.js";
import {
  LoginSchema,
  RefreshTokenBodySchema,
  RegisterSchema,
  TwoFactorConfirmSchema,
  TwoFactorEnableSchema,
  TwoFactorSetupSchema,
  TwoFactorVerifyLoginSchema,
  UpdateOidcConfigSchema,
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
      const result = await AuthService.login(input, getClientMeta(req));
      if (result.requiresTwoFactor) {
        res.json({
          success: true,
          data: {
            requiresTwoFactor: true,
            challengeToken: result.challengeToken,
          },
        });
        return;
      }

      const mobileClient = isMobileTokenClient(req);
      if (!mobileClient) {
        setRefreshCookie(req, res, result.refreshToken, result.refreshExpiresAt);
      }
      res.json({
        success: true,
        data: {
          requiresTwoFactor: false,
          user: result.user,
          token: result.token,
          ...(mobileClient ? { refreshToken: result.refreshToken } : {}),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async verifyTwoFactorLogin(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const input = TwoFactorVerifyLoginSchema.parse(req.body);
      const result = AuthService.completeTwoFactorLogin(
        input.challengeToken,
        input.code,
        getClientMeta(req)
      );
      const mobileClient = isMobileTokenClient(req);
      if (!mobileClient) {
        setRefreshCookie(req, res, result.refreshToken, result.refreshExpiresAt);
      }
      res.json({
        success: true,
        data: {
          user: result.user,
          token: result.token,
          ...(mobileClient ? { refreshToken: result.refreshToken } : {}),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = RegisterSchema.parse(req.body);
      const result = await AuthService.register(input, getClientMeta(req));
      const mobileClient = isMobileTokenClient(req);
      if (!mobileClient) {
        setRefreshCookie(req, res, result.refreshToken, result.refreshExpiresAt);
      }
      res.status(201).json({
        success: true,
        data: {
          user: result.user,
          token: result.token,
          ...(mobileClient ? { refreshToken: result.refreshToken } : {}),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const mobileClient = isMobileTokenClient(req);
      const body = RefreshTokenBodySchema.parse(req.body ?? {});
      const cookies = parseCookies(req);
      const rawRefreshToken = body.refreshToken || cookies[REFRESH_COOKIE_NAME];
      if (!rawRefreshToken) {
        throw new UnauthorizedError("No active refresh session");
      }

      const result = SessionService.refreshSession(rawRefreshToken, getClientMeta(req));
      if (!mobileClient) {
        setRefreshCookie(req, res, result.refreshToken, result.expiresAt);
      }
      res.json({
        success: true,
        data: {
          user: result.user,
          token: result.accessToken,
          ...(mobileClient ? { refreshToken: result.refreshToken } : {}),
        },
      });
    } catch (err) {
      clearRefreshCookie(req, res);
      next(err);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = RefreshTokenBodySchema.safeParse(req.body ?? {});
      const cookies = parseCookies(req);
      const rawRefreshToken =
        (body.success ? body.data.refreshToken : undefined) ||
        cookies[REFRESH_COOKIE_NAME];
      if (rawRefreshToken) {
        SessionService.revokeByRefreshToken(rawRefreshToken);
      }

      const authHeader = req.header("Authorization");
      if (authHeader?.startsWith("Bearer ")) {
        try {
          const payload = AuthService.verifyToken(authHeader.slice(7).trim());
          if (payload.sid) {
            SessionService.revokeSessionById(payload.sid);
          }
        } catch {
          // Ignore expired access token on logout
        }
      }

      clearRefreshCookie(req, res);
      res.json({ success: true, data: { loggedOut: true } });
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
      const user = await AuthService.updateProfile(
        authReq.user.userId,
        input,
        authReq.user.sid
      );
      res.json({ success: true, data: user });
    } catch (err) {
      next(err);
    }
  }

  static async listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const sessions = SessionService.listUserSessions(
        authReq.user.userId,
        authReq.user.sid
      );
      res.json({ success: true, data: sessions });
    } catch (err) {
      next(err);
    }
  }

  static async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const sessionId = String(req.params.id);
      SessionService.revokeSession(authReq.user.userId, sessionId);
      if (authReq.user.sid && authReq.user.sid === sessionId) {
        clearRefreshCookie(req, res);
      }
      res.json({ success: true, data: { revoked: true } });
    } catch (err) {
      next(err);
    }
  }

  static async revokeOtherSessions(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const revokedCount = SessionService.revokeOtherSessions(
        authReq.user.userId,
        authReq.user.sid
      );
      res.json({ success: true, data: { revokedCount } });
    } catch (err) {
      next(err);
    }
  }

  static async twoFactorStatus(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const status = TwoFactorService.getStatus(authReq.user.userId);
      res.json({ success: true, data: status });
    } catch (err) {
      next(err);
    }
  }

  static async twoFactorSetup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = TwoFactorSetupSchema.parse(req.body);
      const data = await TwoFactorService.startSetup(authReq.user.userId, input.password);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async twoFactorEnable(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = TwoFactorEnableSchema.parse(req.body);
      const data = TwoFactorService.confirmEnable(authReq.user.userId, input.code);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async twoFactorDisable(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = TwoFactorConfirmSchema.parse(req.body);
      await TwoFactorService.disable(authReq.user.userId, input.password, input.code);
      res.json({ success: true, data: { enabled: false } });
    } catch (err) {
      next(err);
    }
  }

  static async twoFactorRegenerateRecoveryCodes(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = TwoFactorConfirmSchema.parse(req.body);
      const data = await TwoFactorService.regenerateRecoveryCodes(
        authReq.user.userId,
        input.password,
        input.code
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async oidcPublicConfig(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      res.json({ success: true, data: OidcService.getPublicConfig() });
    } catch (err) {
      next(err);
    }
  }

  static async oidcLogin(req: Request, res: Response): Promise<void> {
    const origin = OidcService.resolvePublicOrigin(req);
    const isMobile = req.query.client === "mobile";
    try {
      const url = await OidcService.beginAuthorization(
        req,
        isMobile ? "mobile_login" : "login"
      );
      res.redirect(url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to initiate OIDC login";
      if (isMobile) {
        sendMobileOidcResult(res, { success: false, error: msg });
        return;
      }
      res.redirect(`${origin}/login?oidc_error=${encodeURIComponent(msg)}`);
    }
  }

  static async oidcLink(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const url = await OidcService.beginAuthorization(
        req,
        "link",
        authReq.user.userId
      );
      res.json({ success: true, data: { url } });
    } catch (err) {
      next(err);
    }
  }

  static async oidcCallback(req: Request, res: Response): Promise<void> {
    const fallbackOrigin = OidcService.resolvePublicOrigin(req);
    try {
      const result = await OidcService.handleCallback(req);
      if (result.mode === "link") {
        res.redirect(`${result.redirectOrigin}/settings?tab=account&oidc=linked`);
        return;
      }

      // Skip local 2FA on OIDC login per design decision
      const now = new Date();
      db.update(users)
        .set({ lastLoginAt: now })
        .where(eq(users.id, result.user.id))
        .run();

      const meta = getClientMeta(req);
      if (result.mode === "mobile_login") {
        meta.userAgent = resolveMobileOidcUserAgent(meta.userAgent);
      }

      const session = SessionService.createSession(result.user, meta);

      if (result.mode === "mobile_login") {
        const serializedUser = SessionService.formatAuthUser(result.user);
        sendMobileOidcResult(res, {
          success: true,
          requiresTwoFactor: false,
          token: session.accessToken,
          refreshToken: session.refreshToken,
          user: serializedUser,
        });
        return;
      }

      setRefreshCookie(req, res, session.refreshToken, session.expiresAt);
      res.redirect(`${result.redirectOrigin}/login?oidc=success`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "OIDC authentication failed";
      if (err instanceof OidcCallbackError && err.mode === "mobile_login") {
        sendMobileOidcResult(res, { success: false, error: msg });
        return;
      }
      res.redirect(`${fallbackOrigin}/login?oidc_error=${encodeURIComponent(msg)}`);
    }
  }

  static async oidcLinkedAccounts(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = OidcService.listLinkedAccounts(authReq.user.userId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async oidcUnlinkAccount(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      OidcService.unlinkAccount(authReq.user.userId, String(req.params.id));
      res.json({ success: true, data: { unlinked: true } });
    } catch (err) {
      next(err);
    }
  }

  static async oidcGetAdminConfig(
    _req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      res.json({ success: true, data: OidcService.getAdminConfig() });
    } catch (err) {
      next(err);
    }
  }

  static async oidcUpdateAdminConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const input = UpdateOidcConfigSchema.parse(req.body);
      const data = OidcService.updateAdminConfig(input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  static async oidcTestAdminConfig(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const input = UpdateOidcConfigSchema.parse(req.body ?? {});
      const data = await OidcService.testDiscovery(input);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
}
