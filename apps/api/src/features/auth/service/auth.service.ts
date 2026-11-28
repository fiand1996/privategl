import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq, sql } from "drizzle-orm";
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

const log = createScopedLogger("AuthService");

export class AuthService {
  static formatUser(user: UserRecord): AuthUser {
    return {
      id: user.id,
      username: user.username,
      email: user.email ?? null,
      role: user.role as UserRole,
      status: user.status as UserStatus,
      lastLoginAt: user.lastLoginAt
        ? new Date(user.lastLoginAt).toISOString()
        : null,
      createdAt: new Date(user.createdAt).toISOString(),
      updatedAt: new Date(user.updatedAt).toISOString(),
    };
  }

  static generateToken(user: { id: string; username: string; role: string }): string {
    const payload: TokenPayload = {
      userId: user.id,
      username: user.username,
      role: user.role as UserRole,
    };
    return jwt.sign(payload, CONFIG.JWT_SECRET, { expiresIn: "7d" });
  }

  static verifyToken(token: string): TokenPayload {
    try {
      return jwt.verify(token, CONFIG.JWT_SECRET) as TokenPayload;
    } catch {
      throw new UnauthorizedError("Invalid or expired authorization token");
    }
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

  static async register(input: RegisterInput): Promise<{ user: AuthUser; token: string }> {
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
    const token = this.generateToken(newUser);

    log.info(
      { userId, username: input.username },
      "Initial administrator account registered; public registration is now closed"
    );

    return { user: formatted, token };
  }

  static async login(input: LoginInput): Promise<{ user: AuthUser; token: string }> {
    const user = db
      .select()
      .from(users)
      .where(eq(users.username, input.username))
      .get();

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

    // Touch lastLoginAt
    db.update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, user.id))
      .run();

    const formatted = this.formatUser({ ...user, lastLoginAt: new Date() });
    const token = this.generateToken(user);

    log.info({ userId: user.id, username: user.username }, "User logged in");

    return { user: formatted, token };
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
    input: UpdateProfileInput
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

    return this.formatUser(updated);
  }
}
