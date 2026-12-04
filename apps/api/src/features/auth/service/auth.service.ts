import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq, or, sql } from "drizzle-orm";
import crypto from "node:crypto";
import { db } from "../../../common/db/index.js";
import { users, UserRecord } from "../schema/auth.schema.js";
import { SpaceService } from "../../spaces/service/space.service.js";
import { CONFIG } from "../../../common/config/index.js";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../../common/errors/index.js";
import {
  type AuthSetupStatus,
  AuthUser,
  UserRole,
  UserStatus,
} from "@repo/contracts";
import type {
  LoginInput,
  RegisterInput,
  TokenPayload,
  UpdateProfileInput,
} from "../dto/auth.dto.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { SessionService, type SessionClientMeta } from "./session.service.js";
import { TwoFactorService } from "./two-factor.service.js";

const log = createScopedLogger("AuthService");

export class AuthService {
  static formatUser(user: UserRecord): AuthUser {
    return SessionService.formatAuthUser(user);
  }

  static verifyToken(token: string): TokenPayload {
    let payload: TokenPayload;
    try {
      payload = jwt.verify(token, CONFIG.JWT_SECRET) as TokenPayload;
    } catch {
      throw new UnauthorizedError("Invalid or expired authorization token");
    }

    if (payload.sid && !SessionService.isSessionActive(payload.sid)) {
      throw new UnauthorizedError("Session has been revoked or expired");
    }
    return payload;
  }

  static getSetupStatus(): AuthSetupStatus {
    const row = db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .get();
    const userCount = row?.count ?? 0;
    return {
      needsSetup: userCount === 0,
      registrationOpen: userCount === 0,
    };
  }

  static async register(
    input: RegisterInput,
    meta?: SessionClientMeta
  ): Promise<{ user: AuthUser; token: string; refreshToken: string; refreshExpiresAt: Date }> {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(input.password, salt);
    const userId = crypto.randomUUID();

    const newUser = db.transaction((tx) => {
      const countRow = tx
        .select({ count: sql<number>`count(*)` })
        .from(users)
        .get();
      const userCount = countRow?.count ?? 0;

      if (userCount > 0) {
        throw new ForbiddenError(
          "Registration is closed. Please contact an administrator to create an account."
        );
      }

      const existing = tx
        .select()
        .from(users)
        .where(eq(users.username, input.username))
        .get();

      if (existing) {
        throw new ConflictError("Username already exists");
      }

      return tx
        .insert(users)
        .values({
          id: userId,
          username: input.username,
          email: input.email || null,
          passwordHash,
          role: UserRole.ADMIN,
          status: UserStatus.ACTIVE,
        })
        .returning()
        .get();
    });

    SpaceService.ensureDefaultSpaceForUser(userId, "Personal");
    const formatted = this.formatUser(newUser);
    const session = SessionService.createSession(newUser, meta);

    log.info(
      { userId, username: input.username },
      "Initial administrator account registered; public registration is now closed"
    );

    return {
      user: formatted,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }

  static async login(
    input: LoginInput,
    meta?: SessionClientMeta
  ): Promise<
    | {
        requiresTwoFactor: false;
        user: AuthUser;
        token: string;
        refreshToken: string;
        refreshExpiresAt: Date;
      }
    | {
        requiresTwoFactor: true;
        challengeToken: string;
      }
  > {
    const identifier = input.username.trim();
    const matches = db
      .select()
      .from(users)
      .where(
        or(
          eq(users.username, identifier),
          sql`LOWER(${users.email}) = ${identifier.toLowerCase()}`
        )
      )
      .all();

    const user =
      matches.find((u) => u.username === identifier) ??
      (matches.length === 1 ? matches[0] : undefined);

    if (!user) {
      throw new UnauthorizedError("Invalid username or password");
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenError(
        "Your account has been suspended. Please contact an administrator."
      );
    }

    const isMatch = await bcrypt.compare(input.password, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedError("Invalid username or password");
    }

    if (TwoFactorService.isEnabledForUser(user.id)) {
      const challengeToken = TwoFactorService.issueChallengeToken(user.id);
      return {
        requiresTwoFactor: true,
        challengeToken,
      };
    }

    const now = new Date();
    db.update(users)
      .set({ lastLoginAt: now })
      .where(eq(users.id, user.id))
      .run();

    const formatted = this.formatUser({ ...user, lastLoginAt: now });
    const session = SessionService.createSession(user, meta);

    log.info({ userId: user.id, username: user.username }, "User logged in");

    return {
      requiresTwoFactor: false,
      user: formatted,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }

  static completeTwoFactorLogin(
    challengeToken: string,
    code: string,
    meta?: SessionClientMeta
  ): {
    user: AuthUser;
    token: string;
    refreshToken: string;
    refreshExpiresAt: Date;
  } {
    const user = TwoFactorService.verifyLoginChallenge(challengeToken, code);
    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenError(
        "Your account has been suspended. Please contact an administrator."
      );
    }

    const now = new Date();
    db.update(users)
      .set({ lastLoginAt: now })
      .where(eq(users.id, user.id))
      .run();

    const formatted = this.formatUser({ ...user, lastLoginAt: now });
    const session = SessionService.createSession(user, meta);

    log.info({ userId: user.id, username: user.username }, "User completed 2FA login");

    return {
      user: formatted,
      token: session.accessToken,
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt,
    };
  }

  static async me(userId: string): Promise<AuthUser> {
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }
    if (user.status === UserStatus.SUSPENDED) {
      throw new ForbiddenError("Your account has been suspended");
    }
    return this.formatUser(user);
  }

  static async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    currentSessionId?: string
  ): Promise<AuthUser> {
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }

    const updates: Partial<UserRecord> = {};

    if (input.username && input.username !== user.username) {
      const existing = db
        .select()
        .from(users)
        .where(eq(users.username, input.username))
        .get();
      if (existing) {
        throw new ConflictError("Username already taken");
      }
      updates.username = input.username;
    }

    if (input.email !== undefined) {
      updates.email = input.email || null;
    }

    if (input.appearance !== undefined) {
      updates.appearanceJson = JSON.stringify(input.appearance);
    }

    if (input.newPassword) {
      if (!input.currentPassword) {
        throw new AppError("Current password is required to set new password", 400);
      }
      const isMatch = await bcrypt.compare(input.currentPassword, user.passwordHash);
      if (!isMatch) {
        throw new UnauthorizedError("Incorrect current password");
      }
      const salt = await bcrypt.genSalt(10);
      updates.passwordHash = await bcrypt.hash(input.newPassword, salt);
    }

    if (Object.keys(updates).length === 0) {
      return this.formatUser(user);
    }

    const updated = db
      .update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning()
      .get();

    if (input.newPassword) {
      const revoked = SessionService.revokeOtherSessions(userId, currentSessionId);
      if (revoked > 0) {
        log.info(
          { userId, revokedCount: revoked },
          "Revoked other active sessions after password change"
        );
      }
    }

    return this.formatUser(updated);
  }
}
