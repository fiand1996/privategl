import { Router } from "express";
import { UserRole } from "@repo/contracts";
import { AuthController } from "../controller/auth.controller.js";
import {
  requireAuthOrApiKey,
  requireRole,
} from "../../../common/middleware/auth.middleware.js";

export const authRouter = Router();

authRouter.get("/setup-status", AuthController.setupStatus);
authRouter.post("/login", AuthController.login);
authRouter.post("/2fa/verify", AuthController.verifyTwoFactorLogin);
authRouter.post("/register", AuthController.register);
authRouter.post("/refresh", AuthController.refresh);
authRouter.post("/logout", AuthController.logout);

authRouter.get("/me", requireAuthOrApiKey, AuthController.me);
authRouter.patch("/profile", requireAuthOrApiKey, AuthController.updateProfile);

// Session Management
authRouter.get("/sessions", requireAuthOrApiKey, AuthController.listSessions);
authRouter.delete("/sessions", requireAuthOrApiKey, AuthController.revokeOtherSessions);
authRouter.delete("/sessions/:id", requireAuthOrApiKey, AuthController.revokeSession);

// 2FA (TOTP + Recovery Codes)
authRouter.get("/2fa/status", requireAuthOrApiKey, AuthController.twoFactorStatus);
authRouter.post("/2fa/setup", requireAuthOrApiKey, AuthController.twoFactorSetup);
authRouter.post("/2fa/enable", requireAuthOrApiKey, AuthController.twoFactorEnable);
authRouter.post("/2fa/disable", requireAuthOrApiKey, AuthController.twoFactorDisable);
authRouter.post(
  "/2fa/recovery-codes",
  requireAuthOrApiKey,
  AuthController.twoFactorRegenerateRecoveryCodes
);

// OIDC SSO
authRouter.get("/oidc/config", AuthController.oidcPublicConfig);
authRouter.get("/oidc/login", AuthController.oidcLogin);
authRouter.get("/oidc/callback", AuthController.oidcCallback);
authRouter.get("/oidc/link", requireAuthOrApiKey, AuthController.oidcLink);
authRouter.get("/oidc/accounts", requireAuthOrApiKey, AuthController.oidcLinkedAccounts);
authRouter.delete("/oidc/accounts/:id", requireAuthOrApiKey, AuthController.oidcUnlinkAccount);

// OIDC Admin Config
authRouter.get(
  "/oidc/admin-config",
  requireAuthOrApiKey,
  requireRole([UserRole.ADMIN]),
  AuthController.oidcGetAdminConfig
);
authRouter.patch(
  "/oidc/admin-config",
  requireAuthOrApiKey,
  requireRole([UserRole.ADMIN]),
  AuthController.oidcUpdateAdminConfig
);
authRouter.post(
  "/oidc/test",
  requireAuthOrApiKey,
  requireRole([UserRole.ADMIN]),
  AuthController.oidcTestAdminConfig
);
