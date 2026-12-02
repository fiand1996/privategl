import crypto from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import {
  CreateImageEditProviderInput,
  ImageEditProviderConfig,
  ImageEditProviderPreset,
  ImageEditProviderProtocol,
  PromptEditProviderInfo,
  TestImageEditProviderInput,
  TestImageEditProviderResult,
  UpdateImageEditProviderInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { decryptSecret, encryptSecret } from "../../../common/utils/secret.helper.js";
import { getImageEditAdapter } from "../provider/image-edit-adapter.factory.js";
import { normalizeBaseUrl } from "../provider/image-edit-http.helper.js";
import type {
  ImageEditRuntimeConfig,
  PromptEditImageOutput,
  PromptEditImageParams,
} from "../provider/image-edit-provider.types.js";
import {
  imageEditProviders,
  type ImageEditProviderDbRecord,
} from "../schema/photo.schema.js";

export type {
  ImageEditRuntimeConfig,
  PromptEditImageOutput,
  PromptEditImageParams,
};

function isRowConfigured(row: ImageEditProviderDbRecord): boolean {
  if (row.apiKeyEncrypted) return true;
  if (
    row.protocol === ImageEditProviderProtocol.OPENAI_IMAGES &&
    (row.preset === ImageEditProviderPreset.CUSTOM ||
      !row.baseUrl.toLowerCase().includes("api.openai.com"))
  ) {
    return true;
  }
  return false;
}

// ==========================================
// DB-Backed Image Edit Provider Registry Service
// ==========================================

export class ImageEditProviderService {
  public static formatProvider(
    row: ImageEditProviderDbRecord,
  ): ImageEditProviderConfig {
    return {
      id: row.id,
      name: row.name,
      preset: row.preset,
      protocol: row.protocol,
      baseUrl: row.baseUrl,
      model: row.model,
      hasApiKey: Boolean(row.apiKeyEncrypted),
      isEnabled: Boolean(row.isEnabled),
      isDefault: Boolean(row.isDefault),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  public static listProviders(): ImageEditProviderConfig[] {
    const rows = db
      .select()
      .from(imageEditProviders)
      .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
      .all();
    return rows.map((row) => this.formatProvider(row));
  }

  public static listConfiguredPromptProviders(): PromptEditProviderInfo[] {
    const rows = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.isEnabled, true))
      .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
      .all();

    return rows
      .filter((row) => isRowConfigured(row))
      .map((row) => ({
        id: row.id,
        name: row.name,
        label: row.name,
        protocol: row.protocol,
        model: row.model,
        configured: true,
        isDefault: Boolean(row.isDefault),
      }));
  }

  public static createProvider(
    input: CreateImageEditProviderInput,
    createdBy?: string,
  ): ImageEditProviderConfig {
    const now = new Date();
    const id = crypto.randomUUID();
    const hasExistingDefault = Boolean(
      db
        .select({ id: imageEditProviders.id })
        .from(imageEditProviders)
        .where(eq(imageEditProviders.isDefault, true))
        .get(),
    );
    const shouldBeDefault = input.isDefault ?? !hasExistingDefault;

    const inserted = db.transaction((tx) => {
      if (shouldBeDefault) {
        tx.update(imageEditProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .insert(imageEditProviders)
        .values({
          id,
          name: input.name.trim(),
          preset: input.preset,
          protocol: input.protocol,
          baseUrl: input.baseUrl.trim().replace(/\/+$/, ""),
          model: input.model.trim(),
          apiKeyEncrypted:
            input.apiKey && input.apiKey.trim().length > 0
              ? encryptSecret(input.apiKey.trim())
              : null,
          isEnabled: input.isEnabled ?? true,
          isDefault: shouldBeDefault,
          createdBy: createdBy ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });

    return this.formatProvider(inserted);
  }

  public static updateProvider(
    id: string,
    input: UpdateImageEditProviderInput,
  ): ImageEditProviderConfig {
    const existing = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.id, id))
      .get();
    if (!existing) {
      throw new NotFoundError("Image edit provider not found");
    }

    const now = new Date();
    let apiKeyEncrypted = existing.apiKeyEncrypted;
    if (input.clearApiKey) {
      apiKeyEncrypted = null;
    } else if (typeof input.apiKey === "string" && input.apiKey.trim().length > 0) {
      apiKeyEncrypted = encryptSecret(input.apiKey.trim());
    }

    const updated = db.transaction((tx) => {
      if (input.isDefault) {
        tx.update(imageEditProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .update(imageEditProviders)
        .set({
          name: input.name !== undefined ? input.name.trim() : existing.name,
          preset: input.preset ?? existing.preset,
          protocol: input.protocol ?? existing.protocol,
          baseUrl:
            input.baseUrl !== undefined
              ? input.baseUrl.trim().replace(/\/+$/, "")
              : existing.baseUrl,
          model: input.model !== undefined ? input.model.trim() : existing.model,
          apiKeyEncrypted,
          isEnabled: input.isEnabled ?? existing.isEnabled,
          isDefault: input.isDefault ?? existing.isDefault,
          updatedAt: now,
        })
        .where(eq(imageEditProviders.id, id))
        .returning()
        .get();
    });

    return this.formatProvider(updated);
  }

  public static deleteProvider(id: string): void {
    const existing = db
      .select()
      .from(imageEditProviders)
      .where(eq(imageEditProviders.id, id))
      .get();
    if (!existing) {
      throw new NotFoundError("Image edit provider not found");
    }

    db.transaction((tx) => {
      tx.delete(imageEditProviders)
        .where(eq(imageEditProviders.id, id))
        .run();

      if (existing.isDefault) {
        const replacement = tx
          .select()
          .from(imageEditProviders)
          .where(eq(imageEditProviders.isEnabled, true))
          .orderBy(asc(imageEditProviders.createdAt))
          .get();
        if (replacement) {
          tx.update(imageEditProviders)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(imageEditProviders.id, replacement.id))
            .run();
        }
      }
    });
  }

  public static async testProvider(
    input: TestImageEditProviderInput,
  ): Promise<TestImageEditProviderResult> {
    let existing: ImageEditProviderDbRecord | undefined;
    if (input.providerId) {
      existing = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.id, input.providerId))
        .get();
      if (!existing) {
        throw new NotFoundError("Image edit provider not found");
      }
    }

    const protocol =
      input.protocol ?? existing?.protocol ?? ImageEditProviderProtocol.GEMINI;
    const baseUrl = normalizeBaseUrl(
      input.baseUrl ?? existing?.baseUrl,
      protocol,
    );
    const runtimeConfig: ImageEditRuntimeConfig = {
      protocol,
      baseUrl,
      model: input.model ?? existing?.model ?? "",
      apiKey:
        input.apiKey !== undefined
          ? input.apiKey
          : existing
            ? decryptSecret(existing.apiKeyEncrypted)
            : null,
    };

    const adapter = getImageEditAdapter(protocol);
    return adapter.testConnection(runtimeConfig);
  }

  public static async editWithProvider(
    requestedId: string | undefined,
    params: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    let row: ImageEditProviderDbRecord | undefined;
    if (requestedId) {
      row = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.id, requestedId))
        .get();
      if (!row) {
        throw new NotFoundError("Image edit provider not found");
      }
      if (!row.isEnabled) {
        throw new ServiceUnavailableError(
          `${row.name} image edit provider is currently disabled`,
        );
      }
    } else {
      const enabledRows = db
        .select()
        .from(imageEditProviders)
        .where(eq(imageEditProviders.isEnabled, true))
        .orderBy(desc(imageEditProviders.isDefault), asc(imageEditProviders.createdAt))
        .all();
      row = enabledRows.find((candidate) => isRowConfigured(candidate));
    }

    if (!row || !isRowConfigured(row)) {
      throw new ServiceUnavailableError(
        "No AI image edit provider is configured (configure one in Administration → Image Edit AI)",
      );
    }

    const adapter = getImageEditAdapter(row.protocol);
    return adapter.editImage(
      {
        protocol: row.protocol,
        baseUrl: row.baseUrl,
        model: row.model,
        apiKey: decryptSecret(row.apiKeyEncrypted),
      },
      params,
    );
  }
}
