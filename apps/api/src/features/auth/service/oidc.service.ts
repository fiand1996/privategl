import crypto from "node:crypto";
import type { Request } from "express";
import * as client from "openid-client";
import { and, eq, lt, sql } from "drizzle-orm";
import {
  UserStatus,
  type LinkedOidcAccount,
  type OidcAdminConfig,
  type OidcPublicConfig,
  type OidcTestResult,
  type UpdateOidcConfigInput,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { settings } from "../../settings/schema/settings.schema.js";
import {
  decryptSecret,
  encryptSecret,
  isSecureRequest,
} from "../helper/auth-crypto.helper.js";
import {
  oidcPendingStates,
  userOidcAccounts,
  users,
  type UserRecord,
} from "../schema/auth.schema.js";

const log = createScopedLogger("OidcService");

export type OidcAuthMode = "login" | "mobile_login" | "link";

export class OidcCallbackError extends Error {
  constructor(
    message: string,
    public readonly mode: OidcAuthMode
  ) {
    super(message);
    this.name = "OidcCallbackError";
  }
}

const OIDC_SETTINGS_KEYS = {
  enabled: "oidcEnabled",
  displayName: "oidcDisplayName",
  issuerUrl: "oidcIssuerUrl",
  clientId: "oidcClientId",
  clientSecretEnc: "oidcClientSecretEnc",
  scopes: "oidcScopes",
  autoLinkByEmail: "oidcAutoLinkByEmail",
} as const;

const STATE_TTL_MS = 10 * 60 * 1000;

function normalizeIssuerInput(raw: string): string {
  return raw
    .trim()
    .replace(/\.well-known\/(openid-configuration|oauth-authorization-server)\/?$/i, "");
}

const redirectFollowingFetch: client.CustomFetch = (url, options) =>
  fetch(url, {
    ...(options as unknown as RequestInit),
    redirect: "follow",
  });

interface InternalOidcConfig extends OidcAdminConfig {
  clientSecretPlain: string | null;
}

export class OidcService {
  private static getInternalConfig(): InternalOidcConfig {
    const rows = db.select().from(settings).all();
    const map = new Map(rows.map((r) => [r.key, r.value]));

    let clientSecretPlain: string | null = null;
    const rawEnc = map.get(OIDC_SETTINGS_KEYS.clientSecretEnc);
    if (rawEnc) {
      try {
        clientSecretPlain = decryptSecret(rawEnc);
      } catch {
        log.warn("Failed to decrypt stored OIDC client secret");
      }
    }

    return {
      enabled: map.get(OIDC_SETTINGS_KEYS.enabled) === "true",
      displayName: map.get(OIDC_SETTINGS_KEYS.displayName) || "SSO",
      issuerUrl: map.get(OIDC_SETTINGS_KEYS.issuerUrl) || "",
      clientId: map.get(OIDC_SETTINGS_KEYS.clientId) || "",
      hasClientSecret: Boolean(clientSecretPlain),
      clientSecretPlain,
      scopes: map.get(OIDC_SETTINGS_KEYS.scopes) || "openid profile email",
      autoLinkByEmail: map.has(OIDC_SETTINGS_KEYS.autoLinkByEmail)
        ? map.get(OIDC_SETTINGS_KEYS.autoLinkByEmail) === "true"
        : true,
    };
  }

  static getPublicConfig(): OidcPublicConfig {
    const cfg = this.getInternalConfig();
    const configured = Boolean(cfg.enabled && cfg.issuerUrl && cfg.clientId);
    return {
      enabled: configured,
      displayName: cfg.displayName || "SSO",
    };
  }

  static getAdminConfig(): OidcAdminConfig {
    const cfg = this.getInternalConfig();
    return {
      enabled: cfg.enabled,
      displayName: cfg.displayName,
      issuerUrl: cfg.issuerUrl,
      clientId: cfg.clientId,
      hasClientSecret: cfg.hasClientSecret,
      scopes: cfg.scopes,
      autoLinkByEmail: cfg.autoLinkByEmail,
    };
  }

  static updateAdminConfig(input: UpdateOidcConfigInput): OidcAdminConfig {
    const upsert = (key: string, value: string) => {
      db.insert(settings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value, updatedAt: new Date() },
        })
        .run();
    };

    if (input.enabled !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.enabled, String(input.enabled));
    }
    if (input.displayName !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.displayName, input.displayName.trim() || "SSO");
    }
    if (input.issuerUrl !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.issuerUrl, normalizeIssuerInput(input.issuerUrl));
    }
    if (input.clientId !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.clientId, input.clientId.trim());
    }
    if (input.clientSecret !== undefined) {
      if (input.clientSecret === null || input.clientSecret === "") {
        db.delete(settings)
          .where(eq(settings.key, OIDC_SETTINGS_KEYS.clientSecretEnc))
          .run();
      } else {
        upsert(
          OIDC_SETTINGS_KEYS.clientSecretEnc,
          encryptSecret(input.clientSecret.trim())
        );
      }
    }
    if (input.scopes !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.scopes, input.scopes.trim() || "openid profile email");
    }
    if (input.autoLinkByEmail !== undefined) {
      upsert(OIDC_SETTINGS_KEYS.autoLinkByEmail, String(input.autoLinkByEmail));
    }

    const updated = this.getAdminConfig();
    if (updated.enabled && (!updated.issuerUrl || !updated.clientId)) {
      throw new BadRequestError(
        "Issuer URL and Client ID are required when OIDC is enabled"
      );
    }
    return updated;
  }

  private static async discoverClient(cfg: InternalOidcConfig): Promise<client.Configuration> {
    if (!cfg.issuerUrl || !cfg.clientId) {
      throw new BadRequestError("OIDC provider is not configured");
    }

    const normalized = normalizeIssuerInput(cfg.issuerUrl);
    const alternate = normalized.endsWith("/")
      ? normalized.slice(0, -1)
      : `${normalized}/`;

    const candidates = [normalized, alternate];
    const authMethod = cfg.clientSecretPlain
      ? client.ClientSecretPost(cfg.clientSecretPlain)
      : client.None();

    let lastError: unknown;
    for (const candidate of candidates) {
      let issuerUrl: URL;
      try {
        issuerUrl = new URL(candidate);
      } catch {
        throw new BadRequestError("Invalid OIDC Issuer URL");
      }

      try {
        return await client.discovery(
          issuerUrl,
          cfg.clientId,
          cfg.clientSecretPlain
            ? { client_secret: cfg.clientSecretPlain }
            : undefined,
          authMethod,
          {
            [client.customFetch]: redirectFollowingFetch,
            execute:
              issuerUrl.protocol === "http:"
                ? [client.allowInsecureRequests]
                : undefined,
          }
        );
      } catch (err) {
        lastError = err;
        const code =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code?: unknown }).code)
            : "";
        if (code !== "OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED") {
          throw err;
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new BadRequestError("OIDC discovery failed");
  }

  static async testDiscovery(override?: UpdateOidcConfigInput): Promise<OidcTestResult> {
    const current = this.getInternalConfig();
    const effective: InternalOidcConfig = {
      ...current,
      issuerUrl: normalizeIssuerInput(override?.issuerUrl ?? current.issuerUrl),
      clientId: (override?.clientId ?? current.clientId).trim(),
      clientSecretPlain:
        override?.clientSecret !== undefined
          ? override.clientSecret || null
          : current.clientSecretPlain,
    };

    if (!effective.issuerUrl) {
      return {
        reachable: false,
        issuer: "",
        message: "Issuer URL is required",
      };
    }

    try {
      const config = await this.discoverClient({
        ...effective,
        clientId: effective.clientId || "privategl-test",
      });
      const meta = config.serverMetadata();
      return {
        reachable: true,
        issuer: meta.issuer,
        authorizationEndpoint: meta.authorization_endpoint,
        tokenEndpoint: meta.token_endpoint,
        message: "OIDC discovery document verified successfully",
      };
    } catch (err) {
      return {
        reachable: false,
        issuer: effective.issuerUrl,
        message: err instanceof Error ? err.message : "Failed to fetch OIDC discovery document",
      };
    }
  }

  static resolvePublicOrigin(req: Request): string {
    const forwardedHost = req.header("x-forwarded-host")?.split(",")[0]?.trim();
    const forwardedProto = req.header("x-forwarded-proto")?.split(",")[0]?.trim();
    if (forwardedHost) {
      return `${forwardedProto || (isSecureRequest(req) ? "https" : "http")}://${forwardedHost}`;
    }

    // In local Vite dev proxy (`changeOrigin: true`), Host becomes API port; preserve browser Origin/Referer
    const originHeader = req.header("origin");
    if (originHeader) {
      try {
        return new URL(originHeader).origin;
      } catch {
        // ignore invalid origin
      }
    }
    const refererHeader = req.header("referer");
    if (refererHeader) {
      try {
        return new URL(refererHeader).origin;
      } catch {
        // ignore invalid referer
      }
    }

    const host = req.header("host") || `localhost:${CONFIG.PORT}`;
    return `${isSecureRequest(req) ? "https" : "http"}://${host}`;
  }

  static async beginAuthorization(
    req: Request,
    mode: OidcAuthMode,
    userId?: string
  ): Promise<string> {
    const cfg = this.getInternalConfig();
    if (!cfg.enabled || !cfg.issuerUrl || !cfg.clientId) {
      throw new BadRequestError("OIDC authentication is disabled");
    }
    if (mode === "link" && !userId) {
      throw new BadRequestError("Authenticated user required to link OIDC account");
    }

    const oidcConfig = await this.discoverClient(cfg);
    const origin = this.resolvePublicOrigin(req);
    const redirectUri = `${origin}${CONFIG.API_PREFIX}/auth/oidc/callback`;

    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const state = client.randomState();
    const nonce = client.randomNonce();

    // Prune expired pending states opportunistically
    db.delete(oidcPendingStates)
      .where(lt(oidcPendingStates.expiresAt, new Date()))
      .run();

    db.insert(oidcPendingStates)
      .values({
        state,
        codeVerifier,
        nonce,
        mode,
        userId: userId ?? null,
        redirectOrigin: origin,
        expiresAt: new Date(Date.now() + STATE_TTL_MS),
      })
      .run();

    const authUrl = client.buildAuthorizationUrl(oidcConfig, {
      redirect_uri: redirectUri,
      scope: cfg.scopes || "openid profile email",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
      nonce,
    });

    return authUrl.toString();
  }

  static async handleCallback(req: Request): Promise<{
    mode: OidcAuthMode;
    user: UserRecord;
    redirectOrigin: string;
  }> {
    let resolvedMode: OidcAuthMode = "login";
    try {
      const stateParam = typeof req.query.state === "string" ? req.query.state : "";
      if (!stateParam) {
        throw new BadRequestError("Missing OIDC state parameter");
      }

      const pending = db
        .select()
        .from(oidcPendingStates)
        .where(eq(oidcPendingStates.state, stateParam))
        .get();

      if (!pending) {
        throw new BadRequestError("Invalid or expired OIDC state");
      }

      if (
        pending.mode === "link" ||
        pending.mode === "mobile_login" ||
        pending.mode === "login"
      ) {
        resolvedMode = pending.mode;
      }

      // Consume state immediately (single-use)
      db.delete(oidcPendingStates)
        .where(eq(oidcPendingStates.state, stateParam))
        .run();

      if (pending.expiresAt.getTime() <= Date.now()) {
        throw new BadRequestError("OIDC login session expired. Please try again.");
      }

      const redirectOrigin = pending.redirectOrigin || this.resolvePublicOrigin(req);

      if (typeof req.query.error === "string") {
        const desc =
          typeof req.query.error_description === "string"
            ? req.query.error_description
            : req.query.error;
        throw new BadRequestError(`OIDC provider error: ${desc}`);
      }

      const cfg = this.getInternalConfig();
      if (!cfg.enabled) {
        throw new BadRequestError("OIDC authentication is disabled");
      }

      const oidcConfig = await this.discoverClient(cfg);
      const currentUrl = new URL(`${redirectOrigin}${req.originalUrl}`);

      const tokenResponse = await client.authorizationCodeGrant(oidcConfig, currentUrl, {
        pkceCodeVerifier: pending.codeVerifier,
        expectedNonce: pending.nonce,
        expectedState: pending.state,
      });

      const claims = tokenResponse.claims();
      if (!claims || !claims.sub) {
        throw new BadRequestError("OIDC token missing subject claim");
      }

      const issuer = oidcConfig.serverMetadata().issuer;
      const subject = claims.sub;

      let email = typeof claims.email === "string" ? claims.email.trim() : null;
      let emailVerified = claims.email_verified !== false;

      if (!email && tokenResponse.access_token) {
        try {
          const userInfo = await client.fetchUserInfo(
            oidcConfig,
            tokenResponse.access_token,
            subject
          );
          if (typeof userInfo.email === "string") {
            email = userInfo.email.trim();
            emailVerified = userInfo.email_verified !== false;
          }
        } catch (err) {
          log.debug({ err }, "Could not fetch OIDC userinfo endpoint");
        }
      }

      if (resolvedMode === "link") {
        if (!pending.userId) {
          throw new BadRequestError("Missing user context for OIDC link");
        }
        const user = db.select().from(users).where(eq(users.id, pending.userId)).get();
        if (!user) throw new NotFoundError("User not found");

        const existingLink = db
          .select()
          .from(userOidcAccounts)
          .where(
            and(
              eq(userOidcAccounts.issuer, issuer),
              eq(userOidcAccounts.subject, subject)
            )
          )
          .get();

        if (existingLink && existingLink.userId !== user.id) {
          throw new ConflictError("This OIDC identity is already linked to another user");
        }

        if (!existingLink) {
          db.insert(userOidcAccounts)
            .values({
              id: crypto.randomUUID(),
              userId: user.id,
              providerName: cfg.displayName || "SSO",
              issuer,
              subject,
              email,
            })
            .run();
        }

        log.info({ userId: user.id, issuer, subject }, "Linked OIDC account to user");
        return { mode: "link", user, redirectOrigin };
      }

      // Login / mobile_login mode: match linked identity or verified email
      let targetUser: UserRecord | undefined;
      const linked = db
        .select()
        .from(userOidcAccounts)
        .where(
          and(
            eq(userOidcAccounts.issuer, issuer),
            eq(userOidcAccounts.subject, subject)
          )
        )
        .get();

      if (linked) {
        targetUser = db.select().from(users).where(eq(users.id, linked.userId)).get();
      } else if (cfg.autoLinkByEmail && email && emailVerified) {
        const normalizedEmail = email.toLowerCase();
        const matchedUsers = db
          .select()
          .from(users)
          .where(sql`LOWER(${users.email}) = ${normalizedEmail}`)
          .all();

        if (matchedUsers.length === 1) {
          targetUser = matchedUsers[0];
          db.insert(userOidcAccounts)
            .values({
              id: crypto.randomUUID(),
              userId: targetUser.id,
              providerName: cfg.displayName || "SSO",
              issuer,
              subject,
              email,
            })
            .run();
          log.info(
            { userId: targetUser.id, issuer, email: normalizedEmail },
            "Auto-linked OIDC account to existing user by email"
          );
        } else if (matchedUsers.length > 1) {
          throw new ConflictError(
            "Multiple PrivateGL accounts share this email. Ask an administrator to resolve duplicate emails."
          );
        }
      }

      if (!targetUser) {
        throw new ForbiddenError(
          "No PrivateGL account matches this SSO identity. Ask an administrator to create an account with your email first."
        );
      }

      if (targetUser.status === UserStatus.SUSPENDED) {
        throw new ForbiddenError(
          "Your account has been suspended. Please contact an administrator."
        );
      }

      return { mode: resolvedMode, user: targetUser, redirectOrigin };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "OIDC authentication failed";
      throw new OidcCallbackError(msg, resolvedMode);
    }
  }

  static listLinkedAccounts(userId: string): LinkedOidcAccount[] {
    const rows = db
      .select()
      .from(userOidcAccounts)
      .where(eq(userOidcAccounts.userId, userId))
      .all();

    return rows.map((row) => ({
      id: row.id,
      providerName: row.providerName,
      issuer: row.issuer,
      subject: row.subject,
      email: row.email ?? null,
      createdAt: new Date(row.createdAt).toISOString(),
    }));
  }

  static unlinkAccount(userId: string, accountId: string): void {
    const existing = db
      .select({ id: userOidcAccounts.id })
      .from(userOidcAccounts)
      .where(
        and(
          eq(userOidcAccounts.id, accountId),
          eq(userOidcAccounts.userId, userId)
        )
      )
      .get();

    if (!existing) {
      throw new NotFoundError("Linked OIDC account not found");
    }

    db.delete(userOidcAccounts)
      .where(eq(userOidcAccounts.id, accountId))
      .run();
  }
}
