import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { spaces, spaceMembers, SpaceDbRecord } from "../schema/space.schema.js";
import { users } from "../../auth/schema/auth.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import {
  CreateSpaceInput,
  SpaceMlConfig,
  SpaceMlPreset,
  SpaceRecord,
  SpaceRole,
  UpdateSpaceInput,
} from "@repo/contracts";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("SpaceService");

const SPACE_ROLE_WEIGHT: Record<SpaceRole, number> = {
  [SpaceRole.VIEWER]: 1,
  [SpaceRole.EDITOR]: 2,
  [SpaceRole.OWNER]: 3,
};

export interface ResolvedSpaceContext {
  spaceId: string;
  role: SpaceRole;
  space: SpaceDbRecord;
}

export class SpaceService {
  public static resolveMlConfig(
    preset?: SpaceMlPreset,
    overrides?: Partial<SpaceMlConfig>,
    fallback?: SpaceMlConfig
  ): SpaceMlConfig {
    const targetPreset = overrides?.preset ?? preset ?? fallback?.preset ?? SpaceMlPreset.OFF;
    let base: SpaceMlConfig;
    switch (targetPreset) {
      case SpaceMlPreset.PHOTOGRAPHY:
        base = {
          preset: SpaceMlPreset.PHOTOGRAPHY,
          enableSemanticSearch: true,
          enableOcr: false,
          enableFaceDetection: true,
          enableIllustrationTagger: false,
          enableAutoTags: true,
        };
        break;
      case SpaceMlPreset.DOCUMENTS:
        base = {
          preset: SpaceMlPreset.DOCUMENTS,
          enableSemanticSearch: true,
          enableOcr: true,
          enableFaceDetection: false,
          enableIllustrationTagger: false,
          enableAutoTags: true,
        };
        break;
      case SpaceMlPreset.ILLUSTRATION:
        base = {
          preset: SpaceMlPreset.ILLUSTRATION,
          enableSemanticSearch: true,
          enableOcr: false,
          enableFaceDetection: false,
          enableIllustrationTagger: true,
          enableAutoTags: false,
        };
        break;
      case SpaceMlPreset.CUSTOM:
        base = {
          preset: SpaceMlPreset.CUSTOM,
          enableSemanticSearch: fallback?.enableSemanticSearch ?? true,
          enableOcr: fallback?.enableOcr ?? false,
          enableFaceDetection: fallback?.enableFaceDetection ?? false,
          enableIllustrationTagger: fallback?.enableIllustrationTagger ?? false,
          enableAutoTags: fallback?.enableAutoTags ?? false,
        };
        break;
      case SpaceMlPreset.OFF:
      default:
        base = {
          preset: SpaceMlPreset.OFF,
          enableSemanticSearch: false,
          enableOcr: false,
          enableFaceDetection: false,
          enableIllustrationTagger: false,
          enableAutoTags: false,
        };
        break;
    }

    if (targetPreset === SpaceMlPreset.CUSTOM && overrides) {
      return {
        preset: SpaceMlPreset.CUSTOM,
        enableSemanticSearch: overrides.enableSemanticSearch ?? base.enableSemanticSearch,
        enableOcr: overrides.enableOcr ?? base.enableOcr,
        enableFaceDetection: overrides.enableFaceDetection ?? base.enableFaceDetection,
        enableIllustrationTagger:
          overrides.enableIllustrationTagger ?? base.enableIllustrationTagger,
        enableAutoTags: overrides.enableAutoTags ?? base.enableAutoTags,
      };
    }

    return base;
  }

  public static hasMinimumRole(actualRole: SpaceRole, requiredRole: SpaceRole): boolean {
    return SPACE_ROLE_WEIGHT[actualRole] >= SPACE_ROLE_WEIGHT[requiredRole];
  }

  private static formatSpaceRow(row: {
    space: SpaceDbRecord;
    role: SpaceRole;
    libraryCount: number;
    memberCount: number;
  }): SpaceRecord {
    return {
      id: row.space.id,
      name: row.space.name,
      description: row.space.description ?? null,
      isDefault: Boolean(row.space.isDefault),
      role: row.role,
      libraryCount: row.libraryCount,
      memberCount: row.memberCount,
      mlConfig: {
        preset: (row.space.mlPreset as SpaceMlPreset) || SpaceMlPreset.OFF,
        enableSemanticSearch: Boolean(row.space.mlEnableSemantic),
        enableOcr: Boolean(row.space.mlEnableOcr),
        enableFaceDetection: Boolean(row.space.mlEnableFaces),
        enableIllustrationTagger: Boolean(row.space.mlEnableIllustrationTagger),
        enableAutoTags: Boolean(row.space.mlEnableAutoTags),
      },
      createdAt: row.space.createdAt.toISOString(),
      updatedAt: row.space.updatedAt.toISOString(),
    };
  }

  /**
   * Ensures a user has at least one Default Space with OWNER access.
   */
  public static ensureDefaultSpaceForUser(
    userId: string,
    defaultName = "Personal"
  ): ResolvedSpaceContext {
    const existing = db
      .select({
        space: spaces,
        role: spaceMembers.role,
      })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaceMembers.spaceId, spaces.id))
      .where(eq(spaceMembers.userId, userId))
      .orderBy(desc(spaces.isDefault), asc(spaces.createdAt))
      .get();

    if (existing) {
      return {
        spaceId: existing.space.id,
        role: existing.role as SpaceRole,
        space: existing.space,
      };
    }

    const spaceId = randomUUID();
    const created = db.transaction((tx) => {
      const inserted = tx
        .insert(spaces)
        .values({
          id: spaceId,
          name: defaultName,
          description: "Default personal space",
          isDefault: true,
          createdBy: userId,
        })
        .returning()
        .get();

      tx.insert(spaceMembers)
        .values({
          spaceId,
          userId,
          role: SpaceRole.OWNER,
        })
        .run();

      return inserted;
    });

    log.info({ userId, spaceId, name: defaultName }, "Created default space for user");
    return { spaceId, role: SpaceRole.OWNER, space: created };
  }

  public static ensureAllUsersHaveDefaultSpace(): void {
    const allUsers = db.select({ id: users.id, username: users.username }).from(users).all();
    for (const u of allUsers) {
      this.ensureDefaultSpaceForUser(u.id, "Personal");
    }
  }

  /**
   * Resolves active space for a request and enforces minimum SpaceRole membership.
   */
  public static resolveSpaceForUser(
    userId: string,
    requestedSpaceId?: string | null,
    minRole: SpaceRole = SpaceRole.VIEWER
  ): ResolvedSpaceContext {
    if (requestedSpaceId && requestedSpaceId.trim()) {
      const targetId = requestedSpaceId.trim();
      const row = db
        .select({
          space: spaces,
          role: spaceMembers.role,
        })
        .from(spaceMembers)
        .innerJoin(spaces, eq(spaceMembers.spaceId, spaces.id))
        .where(and(eq(spaceMembers.spaceId, targetId), eq(spaceMembers.userId, userId)))
        .get();

      if (!row) {
        const exists = db.select({ id: spaces.id }).from(spaces).where(eq(spaces.id, targetId)).get();
        if (!exists) {
          throw new NotFoundError(`Space with ID ${targetId} not found`);
        }
        throw new ForbiddenError("You do not have access to this Space");
      }

      const actualRole = row.role as SpaceRole;
      if (!this.hasMinimumRole(actualRole, minRole)) {
        throw new ForbiddenError(
          `Forbidden: Space role '${actualRole}' requires '${minRole}' permission.`
        );
      }

      return {
        spaceId: row.space.id,
        role: actualRole,
        space: row.space,
      };
    }

    const fallback = this.ensureDefaultSpaceForUser(userId);
    if (!this.hasMinimumRole(fallback.role, minRole)) {
      throw new ForbiddenError(
        `Forbidden: Space role '${fallback.role}' requires '${minRole}' permission.`
      );
    }
    return fallback;
  }

  public static async listForUser(userId: string): Promise<SpaceRecord[]> {
    this.ensureDefaultSpaceForUser(userId);

    const rows = db
      .select({
        space: spaces,
        role: spaceMembers.role,
        libraryCount: sql<number>`(SELECT count(*) FROM ${libraries} l WHERE l.space_id = ${spaces.id})`,
        memberCount: sql<number>`(SELECT count(*) FROM ${spaceMembers} sm2 WHERE sm2.space_id = ${spaces.id})`,
      })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaceMembers.spaceId, spaces.id))
      .where(eq(spaceMembers.userId, userId))
      .orderBy(desc(spaces.isDefault), asc(spaces.createdAt))
      .all();

    return rows.map((r) =>
      this.formatSpaceRow({
        space: r.space,
        role: r.role as SpaceRole,
        libraryCount: r.libraryCount,
        memberCount: r.memberCount,
      })
    );
  }

  public static async getByIdForUser(
    userId: string,
    spaceId: string
  ): Promise<SpaceRecord> {
    const resolved = this.resolveSpaceForUser(userId, spaceId, SpaceRole.VIEWER);
    const libraryCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(libraries)
        .where(eq(libraries.spaceId, resolved.spaceId))
        .get()?.count ?? 0;
    const memberCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(spaceMembers)
        .where(eq(spaceMembers.spaceId, resolved.spaceId))
        .get()?.count ?? 1;

    return this.formatSpaceRow({
      space: resolved.space,
      role: resolved.role,
      libraryCount,
      memberCount,
    });
  }

  public static async createForUser(
    userId: string,
    input: CreateSpaceInput
  ): Promise<SpaceRecord> {
    const name = input.name.trim();
    if (!name) {
      throw new BadRequestError("Space name is required");
    }

    const mlCfg = this.resolveMlConfig(input.mlPreset, input.mlConfig);
    const spaceId = randomUUID();
    db.transaction((tx) => {
      tx.insert(spaces)
        .values({
          id: spaceId,
          name,
          description: input.description?.trim() || null,
          isDefault: false,
          mlPreset: mlCfg.preset,
          mlEnableSemantic: mlCfg.enableSemanticSearch,
          mlEnableOcr: mlCfg.enableOcr,
          mlEnableFaces: mlCfg.enableFaceDetection,
          mlEnableIllustrationTagger: mlCfg.enableIllustrationTagger,
          mlEnableAutoTags: mlCfg.enableAutoTags,
          createdBy: userId,
        })
        .run();

      tx.insert(spaceMembers)
        .values({
          spaceId,
          userId,
          role: SpaceRole.OWNER,
        })
        .run();
    });

    log.info({ userId, spaceId, name }, "Space created");
    return this.getByIdForUser(userId, spaceId);
  }

  public static async updateForUser(
    userId: string,
    spaceId: string,
    input: UpdateSpaceInput
  ): Promise<SpaceRecord> {
    const resolved = this.resolveSpaceForUser(userId, spaceId, SpaceRole.OWNER);

    db.transaction((tx) => {
      if (input.isDefault === true) {
        tx.update(spaces)
          .set({ isDefault: false, updatedAt: new Date() })
          .where(eq(spaces.createdBy, userId))
          .run();
      }

      const updates: {
        name?: string;
        description?: string | null;
        isDefault?: boolean;
        mlPreset?: SpaceMlPreset;
        mlEnableSemantic?: boolean;
        mlEnableOcr?: boolean;
        mlEnableFaces?: boolean;
        mlEnableIllustrationTagger?: boolean;
        mlEnableAutoTags?: boolean;
        updatedAt: Date;
      } = { updatedAt: new Date() };

      if (typeof input.name === "string" && input.name.trim()) {
        updates.name = input.name.trim();
      }
      if (typeof input.description !== "undefined") {
        updates.description = input.description?.trim() || null;
      }
      if (typeof input.isDefault === "boolean") {
        updates.isDefault = input.isDefault;
      }
      if (input.mlPreset !== undefined || input.mlConfig !== undefined) {
        const currentCfg: SpaceMlConfig = {
          preset: (resolved.space.mlPreset as SpaceMlPreset) || SpaceMlPreset.OFF,
          enableSemanticSearch: Boolean(resolved.space.mlEnableSemantic),
          enableOcr: Boolean(resolved.space.mlEnableOcr),
          enableFaceDetection: Boolean(resolved.space.mlEnableFaces),
          enableIllustrationTagger: Boolean(resolved.space.mlEnableIllustrationTagger),
          enableAutoTags: Boolean(resolved.space.mlEnableAutoTags),
        };
        const nextCfg = this.resolveMlConfig(input.mlPreset, input.mlConfig, currentCfg);
        updates.mlPreset = nextCfg.preset;
        updates.mlEnableSemantic = nextCfg.enableSemanticSearch;
        updates.mlEnableOcr = nextCfg.enableOcr;
        updates.mlEnableFaces = nextCfg.enableFaceDetection;
        updates.mlEnableIllustrationTagger = nextCfg.enableIllustrationTagger;
        updates.mlEnableAutoTags = nextCfg.enableAutoTags;
      }

      tx.update(spaces).set(updates).where(eq(spaces.id, spaceId)).run();
    });

    return this.getByIdForUser(userId, spaceId);
  }

  /**
   * Deletes a Space from DB (NEVER touches original media files on disk).
   * Cleans up Space thumbnail cache files asynchronously in the background.
   */
  public static async deleteForUser(userId: string, spaceId: string): Promise<void> {
    const resolved = this.resolveSpaceForUser(userId, spaceId, SpaceRole.OWNER);

    const ownedSpaces = db
      .select({
        id: spaces.id,
        isDefault: spaces.isDefault,
      })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaceMembers.spaceId, spaces.id))
      .where(and(eq(spaceMembers.userId, userId), eq(spaceMembers.role, SpaceRole.OWNER)))
      .orderBy(asc(spaces.createdAt))
      .all();

    if (ownedSpaces.length <= 1) {
      throw new BadRequestError("You must keep at least one Space");
    }

    const mediaIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(eq(mediaItems.spaceId, spaceId))
      .all()
      .map((r) => r.id);

    db.transaction((tx) => {
      tx.delete(spaces).where(eq(spaces.id, spaceId)).run();

      if (resolved.space.isDefault) {
        const replacement = ownedSpaces.find((s) => s.id !== spaceId);
        if (replacement) {
          tx.update(spaces)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(and(eq(spaces.id, replacement.id), ne(spaces.id, spaceId)))
            .run();
        }
      }
    });

    if (mediaIds.length > 0) {
      ThumbnailService.deleteThumbnailsForIds(mediaIds).catch((err) => {
        log.warn({ spaceId, err }, "Failed background thumbnail cleanup after space delete");
      });
    }

    log.info({ userId, spaceId, detachedMediaCount: mediaIds.length }, "Space deleted (disk files preserved)");
  }
}
