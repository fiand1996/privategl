import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { and, desc, eq, gt, isNull, lt, or } from "drizzle-orm";
import {
  UserRole,
  UserStatus,
  type AppearanceSettings,
  type AuthUser,
  type UserSessionRecord,
} from "@repo/contracts";
import { CONFIG } from "../../../common/config/index.js";
import { db } from "../../../common/db/index.js";
import { NotFoundError, UnauthorizedError, ForbiddenError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { userSessions, users, userTwoFactor, type UserRecord } from "../schema/auth.schema.js";
import { formatDeviceLabel, sha256 } from "../helper/auth-crypto.helper.js";
import { AppearanceSettingsSchema, type TokenPayload } from "../dto/auth.dto.js";

const log = createScopedLogger("SessionService");

export const ACCESS_TOKEN_TTL = "15m";
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REFRESH_REUSE_GRACE_MS = 10_000;
const LAST_ACTIVE_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface SessionClientMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface IssuedSessionTokens {
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
}

export class SessionService {
  static signAccessToken(
    user: { id: string; username: string; role: string },
    sessionId: string
  ): string {
    const payload: TokenPayload = {
      userId: user.id,
      username: user.username,
      role: user.role as UserRole,
      sid: sessionId,
    };
    return jwt.sign(payload, CONFIG.JWT_SECRET, { expiresIn: ACCESS_TOKEN_TTL });
  }

  static generateRefreshToken(): string {
    return crypto.randomBytes(48).toString("base64url");
  }

  static createSession(
    user: { id: string; username: string; role: string },
    meta?: SessionClientMeta
  ): IssuedSessionTokens {
    const sessionId = crypto.randomUUID();
    const refreshToken = this.generateRefreshToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
    const revokedRetentionCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Prune expired or old revoked sessions to prevent unbounded SQLite growth
    db.delete(userSessions)
      .where(
        or(
          lt(userSessions.expiresAt, now),
          lt(userSessions.revokedAt, revokedRetentionCutoff)
        )
      )
      .run();

    db.insert(userSessions)
      .values({
        id: sessionId,
        userId: user.id,
        refreshTokenHash: sha256(refreshToken),
        userAgent: meta?.userAgent?.slice(0, 500) || null,
        ipAddress: meta?.ipAddress?.slice(0, 100) || null,
        expiresAt,
        lastActiveAt: now,
        createdAt: now,
      })
      .run();

    const accessToken = this.signAccessToken(user, sessionId);
    return { sessionId, accessToken, refreshToken, expiresAt };
  }

  static isSessionActive(sessionId: string): boolean {
    const nowMs = Date.now();
    const row = db
      .select({
        id: userSessions.id,
        expiresAt: userSessions.expiresAt,
        lastActiveAt: userSessions.lastActiveAt,
        revokedAt: userSessions.revokedAt,
      })
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .get();

    if (!row || row.revokedAt) return false;
    if (row.expiresAt.getTime() <= nowMs) return false;

    if (nowMs - row.lastActiveAt.getTime() > LAST_ACTIVE_TOUCH_INTERVAL_MS) {
      db.update(userSessions)
        .set({ lastActiveAt: new Date(nowMs) })
        .where(eq(userSessions.id, sessionId))
        .run();
    }

    return true;
  }

  static formatAuthUser(user: UserRecord): AuthUser {
    const twoFactorRow = db
      .select({ enabled: userTwoFactor.enabled })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, user.id))
      .get();

    let appearance: AppearanceSettings | null = null;
    if (user.appearanceJson) {
      try {
        const parsed = AppearanceSettingsSchema.safeParse(
          JSON.parse(user.appearanceJson)
        );
        if (parsed.success) {
          appearance = parsed.data;
        }
      } catch {
        // Ignore malformed JSON and fall back to null
      }
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email ?? null,
      role: user.role as UserRole,
      status: user.status as UserStatus,
      twoFactorEnabled: Boolean(twoFactorRow?.enabled),
      appearance,
      lastLoginAt: user.lastLoginAt
        ? new Date(user.lastLoginAt).toISOString()
        : null,
      createdAt: new Date(user.createdAt).toISOString(),
      updatedAt: new Date(user.updatedAt).toISOString(),
    };
  }

  static refreshSession(
    rawRefreshToken: string,
    meta?: SessionClientMeta
  ): {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
    expiresAt: Date;
    sessionId: string;
  } {
    const tokenHash = sha256(rawRefreshToken);
    const now = new Date();

    let session = db
      .select()
      .from(userSessions)
      .where(eq(userSessions.refreshTokenHash, tokenHash))
      .get();

    let isGraceReplay = false;
    if (!session) {
      const prevMatch = db
        .select()
        .from(userSessions)
        .where(eq(userSessions.prevRefreshTokenHash, tokenHash))
        .get();

      if (prevMatch) {
        if (
          prevMatch.prevRefreshValidUntil &&
          prevMatch.prevRefreshValidUntil.getTime() > now.getTime()
        ) {
          session = prevMatch;
          isGraceReplay = true;
        } else {
          // Token reuse outside grace window: revoke compromised session immediately
          db.update(userSessions)
            .set({ revokedAt: now })
            .where(eq(userSessions.id, prevMatch.id))
            .run();
          log.warn(
            { sessionId: prevMatch.id, userId: prevMatch.userId },
            "Refresh token reuse detected; session revoked"
          );
          throw new UnauthorizedError("Session compromised and revoked. Please sign in again.");
        }
      }
    }

    if (!session || session.revokedAt || session.expiresAt.getTime() <= now.getTime()) {
      throw new UnauthorizedError("Invalid or expired refresh session");
    }

    const user = db.select().from(users).where(eq(users.id, session.userId)).get();
    if (!user) {
      throw new UnauthorizedError("Account no longer exists");
    }
    if (user.status === UserStatus.SUSPENDED) {
      this.revokeSessionById(session.id);
      throw new ForbiddenError("Your account has been suspended");
    }

    const nextRefreshToken = this.generateRefreshToken();
    const nextExpiresAt = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);

    db.update(userSessions)
      .set({
        prevRefreshTokenHash: isGraceReplay
          ? session.prevRefreshTokenHash
          : session.refreshTokenHash,
        prevRefreshValidUntil: new Date(now.getTime() + REFRESH_REUSE_GRACE_MS),
        refreshTokenHash: sha256(nextRefreshToken),
        userAgent: meta?.userAgent?.slice(0, 500) || session.userAgent,
        ipAddress: meta?.ipAddress?.slice(0, 100) || session.ipAddress,
        expiresAt: nextExpiresAt,
        lastActiveAt: now,
      })
      .where(eq(userSessions.id, session.id))
      .run();

    const accessToken = this.signAccessToken(user, session.id);
    return {
      user: this.formatAuthUser(user),
      accessToken,
      refreshToken: nextRefreshToken,
      expiresAt: nextExpiresAt,
      sessionId: session.id,
    };
  }

  static listUserSessions(
    userId: string,
    currentSessionId?: string
  ): UserSessionRecord[] {
    const now = new Date();
    const rows = db
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
          gt(userSessions.expiresAt, now)
        )
      )
      .orderBy(desc(userSessions.lastActiveAt))
      .all();

    return rows.map((row) => ({
      id: row.id,
      deviceLabel: formatDeviceLabel(row.userAgent),
      userAgent: row.userAgent ?? null,
      ipAddress: row.ipAddress ?? null,
      isCurrent: Boolean(currentSessionId && row.id === currentSessionId),
      lastActiveAt: new Date(row.lastActiveAt).toISOString(),
      createdAt: new Date(row.createdAt).toISOString(),
      expiresAt: new Date(row.expiresAt).toISOString(),
    }));
  }

  static revokeSession(userId: string, sessionId: string): void {
    const existing = db
      .select({ id: userSessions.id })
      .from(userSessions)
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, userId)))
      .get();

    if (!existing) {
      throw new NotFoundError("Session not found");
    }

    db.update(userSessions)
      .set({ revokedAt: new Date() })
      .where(eq(userSessions.id, sessionId))
      .run();
  }

  static revokeSessionById(sessionId: string): void {
    db.update(userSessions)
      .set({ revokedAt: new Date() })
      .where(eq(userSessions.id, sessionId))
      .run();
  }

  static revokeByRefreshToken(rawRefreshToken: string): void {
    const tokenHash = sha256(rawRefreshToken);
    db.update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          isNull(userSessions.revokedAt),
          or(
            eq(userSessions.refreshTokenHash, tokenHash),
            eq(userSessions.prevRefreshTokenHash, tokenHash)
          )
        )
      )
      .run();
  }

  static revokeOtherSessions(userId: string, currentSessionId?: string): number {
    const now = new Date();
    const rows = db
      .select({ id: userSessions.id })
      .from(userSessions)
      .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)))
      .all();

    let count = 0;
    for (const row of rows) {
      if (currentSessionId && row.id === currentSessionId) continue;
      db.update(userSessions)
        .set({ revokedAt: now })
        .where(eq(userSessions.id, row.id))
        .run();
      count++;
    }
    return count;
  }

  static revokeAllUserSessions(userId: string): void {
    db.update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)))
      .run();
  }
}
