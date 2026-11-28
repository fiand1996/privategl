import crypto from "node:crypto";
import { eq, desc } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import { apiKeys, ApiKeyRecord } from "../schema/api-key.schema.js";
import { users } from "../../auth/schema/auth.schema.js";
import { NotFoundError } from "../../../common/errors/index.js";
import type {
  ApiKeySummary,
  CreateApiKeyInput,
  CreateApiKeyResult,
} from "@repo/contracts";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("ApiKeyService");

export class ApiKeyService {
  static formatSummary(record: ApiKeyRecord): ApiKeySummary {
    return {
      id: record.id,
      name: record.name,
      keyPrefix: record.keyPrefix,
      lastUsedAt: record.lastUsedAt
        ? new Date(record.lastUsedAt).toISOString()
        : null,
      expiresAt: record.expiresAt
        ? new Date(record.expiresAt).toISOString()
        : null,
      createdAt: new Date(record.createdAt).toISOString(),
    };
  }

  static hashKey(rawKey: string): string {
    return crypto.createHash("sha256").update(rawKey).digest("hex");
  }

  static async generateKey(
    userId: string,
    input: CreateApiKeyInput
  ): Promise<CreateApiKeyResult> {
    const randomHex = crypto.randomBytes(24).toString("hex");
    const rawKey = `app_live_${randomHex}`;
    const keyHash = this.hashKey(rawKey);
    const keyPrefix = `${rawKey.slice(0, 14)}...`;

    const id = crypto.randomUUID();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null;

    const record = db
      .insert(apiKeys)
      .values({
        id,
        name: input.name,
        keyHash,
        keyPrefix,
        userId,
        expiresAt,
      })
      .returning()
      .get();

    log.info({ userId, apiKeyId: id, name: input.name }, "New API key generated");

    return {
      apiKey: this.formatSummary(record),
      rawKey,
    };
  }

  static async listKeys(userId: string): Promise<ApiKeySummary[]> {
    const list = db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.userId, userId))
      .orderBy(desc(apiKeys.createdAt))
      .all();

    return list.map((k) => this.formatSummary(k));
  }

  static async revokeKey(userId: string, id: string): Promise<void> {
    const existing = db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.id, id))
      .get();

    if (!existing || existing.userId !== userId) {
      throw new NotFoundError("API key not found");
    }

    db.delete(apiKeys).where(eq(apiKeys.id, id)).run();
    log.info({ userId, apiKeyId: id }, "API key revoked");
  }

  static async validateKey(rawKey: string) {
    const keyHash = this.hashKey(rawKey);
    const record = db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, keyHash))
      .get();

    if (!record) return null;

    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      return null;
    }

    // Touch last used timestamp asynchronously
    db.update(apiKeys)
      .set({ lastUsedAt: new Date() })
      .where(eq(apiKeys.id, record.id))
      .run();

    const user = db
      .select()
      .from(users)
      .where(eq(users.id, record.userId))
      .get();

    if (!user || user.status === "suspended") return null;

    return user;
  }
}
