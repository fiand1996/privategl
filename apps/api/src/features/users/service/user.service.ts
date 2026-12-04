import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { eq, and, like, or, sql, desc, asc } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { users, UserRecord } from "../../auth/schema/auth.schema.js";
import { SessionService } from "../../auth/service/session.service.js";
import { SpaceService } from "../../spaces/service/space.service.js";
import { apiKeys } from "../../api-keys/schema/api-key.schema.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import {
  SortOrder,
  UserRole,
  UserSortBy,
  UserStatus,
  PaginationMeta,
  SseEventType,
  type UserManagementRecord,
} from "@repo/contracts";
import type {
  AdminCreateUserInput,
  AdminUpdateUserInput,
  QueryUsersInput,
} from "../dto/user.dto.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("UserService");

export class UserService {
  static formatRecord(user: UserRecord): UserManagementRecord {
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

  static async list(
    query: QueryUsersInput
  ): Promise<{ users: UserManagementRecord[]; pagination: PaginationMeta }> {
    const {
      page = 1,
      limit = 10,
      search,
      role,
      status,
      sortBy = UserSortBy.CREATED_AT,
      sortOrder = SortOrder.DESC,
    } = query;

    const offset = (page - 1) * limit;
    const conditions = [];

    if (role) conditions.push(eq(users.role, role));
    if (status) conditions.push(eq(users.status, status));

    if (search && search.trim().length > 0) {
      const term = `%${search.trim()}%`;
      conditions.push(
        or(like(users.username, term), like(users.email, term))!
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // 1. Total Count
    const totalResult = db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(whereClause)
      .get();

    const total = totalResult?.count ?? 0;
    const totalPages = Math.ceil(total / limit) || 1;

    // 2. Sort column
    const sortColumn =
      sortBy === UserSortBy.USERNAME
        ? users.username
        : sortBy === UserSortBy.ROLE
          ? users.role
          : sortBy === UserSortBy.STATUS
            ? users.status
            : sortBy === UserSortBy.LAST_LOGIN_AT
              ? users.lastLoginAt
              : users.createdAt;

    const orderFn = sortOrder === SortOrder.ASC ? asc : desc;

    // 3. Paginated Data
    const rows = db
      .select()
      .from(users)
      .where(whereClause)
      .orderBy(orderFn(sortColumn))
      .limit(limit)
      .offset(offset)
      .all();

    return {
      users: rows.map((r) => this.formatRecord(r)),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  static async getById(id: string): Promise<UserManagementRecord> {
    const user = db.select().from(users).where(eq(users.id, id)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Aggregate stats
    const apiKeysCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(apiKeys)
        .where(eq(apiKeys.userId, id))
        .get()?.count ?? 0;

    const formatted = this.formatRecord(user);
    formatted.stats = { apiKeysCount };

    return formatted;
  }

  static async create(input: AdminCreateUserInput): Promise<UserManagementRecord> {
    const existing = db
      .select()
      .from(users)
      .where(eq(users.username, input.username))
      .get();

    if (existing) {
      throw new ConflictError("Username already exists");
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(input.password, salt);
    const id = crypto.randomUUID();

    const created = db
      .insert(users)
      .values({
        id,
        username: input.username,
        email: input.email || null,
        passwordHash,
        role: input.role ?? UserRole.USER,
        status: UserStatus.ACTIVE,
      })
      .returning()
      .get();

    SpaceService.ensureDefaultSpaceForUser(id, "Personal");
    log.info({ userId: id, username: input.username, role: input.role }, "User created by admin");

    return this.formatRecord(created);
  }

  static async update(
    operatorId: string,
    targetId: string,
    input: AdminUpdateUserInput
  ): Promise<UserManagementRecord> {
    const user = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }

    // Anti-demotion guard
    if (
      operatorId === targetId &&
      input.role &&
      input.role !== UserRole.ADMIN &&
      user.role === UserRole.ADMIN
    ) {
      throw new AppError("You cannot remove admin privileges from your own account", 400);
    }

    // Anti-self-suspend guard
    if (
      operatorId === targetId &&
      input.status &&
      input.status === UserStatus.SUSPENDED
    ) {
      throw new AppError("You cannot suspend your own account", 400);
    }

    // Protect other administrators from being demoted or suspended by peer admins
    if (
      operatorId !== targetId &&
      user.role === UserRole.ADMIN &&
      ((input.role && input.role !== UserRole.ADMIN) ||
        input.status === UserStatus.SUSPENDED)
    ) {
      throw new ForbiddenError(
        "Administrators cannot demote or suspend another administrator account"
      );
    }

    const updates: Partial<UserRecord> = {
      updatedAt: new Date(),
    };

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

    if (input.role) updates.role = input.role;
    if (input.status) updates.status = input.status;

    const updated = db
      .update(users)
      .set(updates)
      .where(eq(users.id, targetId))
      .returning()
      .get();

    if (input.status === UserStatus.SUSPENDED) {
      SessionService.revokeAllUserSessions(targetId);
    }

    const formatted = this.formatRecord(updated);

    // Broadcast SSE update event
    sseManager.broadcast(SseEventType.USER_UPDATED, formatted);

    return formatted;
  }

  static async resetPassword(targetId: string, newPassword: string): Promise<void> {
    const user = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(newPassword, salt);

    db.update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .run();

    log.info({ targetId }, "Password reset by admin");
  }

  static async delete(operatorId: string, targetId: string): Promise<void> {
    // Anti-self-delete guard
    if (operatorId === targetId) {
      throw new AppError("You cannot delete your own account", 400);
    }

    const user = db.select().from(users).where(eq(users.id, targetId)).get();
    if (!user) {
      throw new NotFoundError("User not found");
    }

    if (user.role === UserRole.ADMIN) {
      throw new ForbiddenError(
        "Administrators cannot delete another administrator account"
      );
    }

    db.delete(users).where(eq(users.id, targetId)).run();

    sseManager.broadcast(SseEventType.USER_DELETED, { id: targetId });
    log.info({ operatorId, targetId }, "User deleted by admin");
  }
}
