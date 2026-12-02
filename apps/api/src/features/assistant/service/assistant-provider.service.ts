import crypto from "node:crypto";
import { asc, desc, eq, sql } from "drizzle-orm";
import {
  AssistantDeploymentMode,
  AssistantProviderConfig,
  AssistantProviderProtocol,
  AssistantStatusResponse,
  AssistantVisionImageSize,
  CreateAssistantProviderInput,
  SpaceAssistantPolicy,
  TestAssistantProviderInput,
  TestAssistantProviderResult,
  UpdateAssistantProviderInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { defaultSpacePolicy } from "../helper/assistant-prompt.helper.js";
import { decryptSecret, encryptSecret } from "../helper/secret.helper.js";
import type { LlmProviderRuntimeConfig } from "../provider/assistant-provider.types.js";
import { getAssistantProviderAdapter } from "../provider/provider-factory.js";
import {
  assistantProviders,
  spaceAssistantPolicies,
  type AssistantProviderDbRecord,
} from "../schema/assistant.schema.js";

export class AssistantProviderService {
  public static formatProvider(
    row: AssistantProviderDbRecord
  ): AssistantProviderConfig {
    return {
      id: row.id,
      name: row.name,
      preset: row.preset,
      protocol: row.protocol,
      deploymentMode: row.deploymentMode,
      baseUrl: row.baseUrl,
      model: row.model,
      hasApiKey: Boolean(row.apiKeyEncrypted),
      isEnabled: Boolean(row.isEnabled),
      isDefault: Boolean(row.isDefault),
      capabilities: {
        supportsStreaming: Boolean(row.supportsStreaming),
        supportsTools: Boolean(row.supportsTools),
        supportsVision: Boolean(row.supportsVision),
        maxContextTokens: row.maxContextTokens ?? null,
      },
      privacy: {
        allowMetadataContext: Boolean(row.allowMetadataContext),
        allowOcrContext: Boolean(row.allowOcrContext),
        allowVisionImages: Boolean(row.allowVisionImages),
        maxVisionImageSize: row.maxVisionImageSize,
      },
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  public static toRuntimeConfig(
    row: AssistantProviderDbRecord
  ): LlmProviderRuntimeConfig {
    return {
      protocol: row.protocol,
      baseUrl: row.baseUrl,
      model: row.model,
      apiKey: decryptSecret(row.apiKeyEncrypted),
      supportsStreaming: Boolean(row.supportsStreaming),
      supportsTools: Boolean(row.supportsTools),
      supportsVision: Boolean(row.supportsVision),
    };
  }

  public static async listProviders(): Promise<AssistantProviderConfig[]> {
    const rows = db
      .select()
      .from(assistantProviders)
      .orderBy(desc(assistantProviders.isDefault), asc(assistantProviders.name))
      .all();
    return rows.map((r) => this.formatProvider(r));
  }

  public static async createProvider(
    userId: string,
    input: CreateAssistantProviderInput
  ): Promise<AssistantProviderConfig> {
    const now = new Date();
    const id = crypto.randomUUID();
    const existingCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(assistantProviders)
        .get()?.count ?? 0;

    const shouldBeDefault = Boolean(input.isDefault) || existingCount === 0;
    const encryptedKey =
      input.apiKey && input.apiKey.trim().length > 0
        ? encryptSecret(input.apiKey.trim())
        : null;

    const row = db.transaction((tx) => {
      if (shouldBeDefault) {
        tx.update(assistantProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .insert(assistantProviders)
        .values({
          id,
          name: input.name,
          preset: input.preset,
          protocol: input.protocol,
          deploymentMode: input.deploymentMode,
          baseUrl: input.baseUrl.replace(/\/+$/, ""),
          model: input.model,
          apiKeyEncrypted: encryptedKey,
          isEnabled: input.isEnabled ?? true,
          isDefault: shouldBeDefault,
          supportsStreaming: input.capabilities?.supportsStreaming ?? true,
          supportsTools: input.capabilities?.supportsTools ?? true,
          supportsVision: input.capabilities?.supportsVision ?? false,
          maxContextTokens: input.capabilities?.maxContextTokens ?? null,
          allowMetadataContext: input.privacy?.allowMetadataContext ?? true,
          allowOcrContext: input.privacy?.allowOcrContext ?? true,
          allowVisionImages: input.privacy?.allowVisionImages ?? false,
          maxVisionImageSize:
            input.privacy?.maxVisionImageSize ?? AssistantVisionImageSize.SMALL,
          createdBy: userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });

    return this.formatProvider(row);
  }

  public static async updateProvider(
    id: string,
    input: UpdateAssistantProviderInput
  ): Promise<AssistantProviderConfig> {
    const existing = db
      .select()
      .from(assistantProviders)
      .where(eq(assistantProviders.id, id))
      .get();

    if (!existing) {
      throw new NotFoundError("Assistant provider not found");
    }

    const now = new Date();
    const nextEncryptedKey = input.clearApiKey
      ? null
      : input.apiKey !== undefined
        ? input.apiKey && input.apiKey.trim().length > 0
          ? encryptSecret(input.apiKey.trim())
          : null
        : existing.apiKeyEncrypted;

    const updated = db.transaction((tx) => {
      if (input.isDefault === true) {
        tx.update(assistantProviders)
          .set({ isDefault: false, updatedAt: now })
          .run();
      }

      return tx
        .update(assistantProviders)
        .set({
          name: input.name ?? existing.name,
          preset: input.preset ?? existing.preset,
          protocol: input.protocol ?? existing.protocol,
          deploymentMode: input.deploymentMode ?? existing.deploymentMode,
          baseUrl: input.baseUrl
            ? input.baseUrl.replace(/\/+$/, "")
            : existing.baseUrl,
          model: input.model ?? existing.model,
          apiKeyEncrypted: nextEncryptedKey,
          isEnabled: input.isEnabled ?? existing.isEnabled,
          isDefault: input.isDefault ?? existing.isDefault,
          supportsStreaming:
            input.capabilities?.supportsStreaming ?? existing.supportsStreaming,
          supportsTools:
            input.capabilities?.supportsTools ?? existing.supportsTools,
          supportsVision:
            input.capabilities?.supportsVision ?? existing.supportsVision,
          maxContextTokens:
            input.capabilities?.maxContextTokens !== undefined
              ? input.capabilities.maxContextTokens
              : existing.maxContextTokens,
          allowMetadataContext:
            input.privacy?.allowMetadataContext ?? existing.allowMetadataContext,
          allowOcrContext:
            input.privacy?.allowOcrContext ?? existing.allowOcrContext,
          allowVisionImages:
            input.privacy?.allowVisionImages ?? existing.allowVisionImages,
          maxVisionImageSize:
            input.privacy?.maxVisionImageSize ?? existing.maxVisionImageSize,
          updatedAt: now,
        })
        .where(eq(assistantProviders.id, id))
        .returning()
        .get();
    });

    return this.formatProvider(updated);
  }

  public static async deleteProvider(id: string): Promise<void> {
    const existing = db
      .select({ id: assistantProviders.id, isDefault: assistantProviders.isDefault })
      .from(assistantProviders)
      .where(eq(assistantProviders.id, id))
      .get();

    if (!existing) {
      throw new NotFoundError("Assistant provider not found");
    }

    db.transaction((tx) => {
      tx.delete(assistantProviders).where(eq(assistantProviders.id, id)).run();
      if (existing.isDefault) {
        const replacement = tx
          .select({ id: assistantProviders.id })
          .from(assistantProviders)
          .orderBy(asc(assistantProviders.createdAt))
          .limit(1)
          .get();
        if (replacement) {
          tx.update(assistantProviders)
            .set({ isDefault: true, updatedAt: new Date() })
            .where(eq(assistantProviders.id, replacement.id))
            .run();
        }
      }
    });
  }

  public static async testProvider(
    input: TestAssistantProviderInput
  ): Promise<TestAssistantProviderResult> {
    let existing: AssistantProviderDbRecord | undefined;
    if (input.providerId) {
      existing = db
        .select()
        .from(assistantProviders)
        .where(eq(assistantProviders.id, input.providerId))
        .get();
      if (!existing) {
        throw new NotFoundError("Assistant provider not found");
      }
    }

    const protocol =
      input.protocol ??
      existing?.protocol ??
      AssistantProviderProtocol.OPENAI_COMPATIBLE;
    const baseUrl = input.baseUrl ?? existing?.baseUrl;
    if (!baseUrl) {
      throw new BadRequestError("baseUrl is required to test a provider");
    }

    const runtimeConfig: LlmProviderRuntimeConfig = {
      protocol,
      baseUrl,
      model: input.model ?? existing?.model ?? "",
      apiKey:
        input.apiKey !== undefined
          ? input.apiKey
          : existing
            ? decryptSecret(existing.apiKeyEncrypted)
            : null,
      supportsStreaming: true,
      supportsTools: true,
      supportsVision: false,
    };

    const adapter = getAssistantProviderAdapter(protocol);
    return adapter.testConnection(runtimeConfig);
  }

  public static async getSpacePolicy(
    spaceId: string
  ): Promise<SpaceAssistantPolicy> {
    const row = db
      .select()
      .from(spaceAssistantPolicies)
      .where(eq(spaceAssistantPolicies.spaceId, spaceId))
      .get();

    if (!row) return defaultSpacePolicy();

    return {
      enabled: Boolean(row.enabled),
      preferredProviderId: row.preferredProviderId ?? null,
      allowExternalProviders: Boolean(row.allowExternalProviders),
      allowVisionImages: Boolean(row.allowVisionImages),
      allowActionProposals: Boolean(row.allowActionProposals),
    };
  }

  public static async updateSpacePolicy(
    spaceId: string,
    input: Partial<SpaceAssistantPolicy>
  ): Promise<SpaceAssistantPolicy> {
    if (input.preferredProviderId) {
      const provider = db
        .select({ id: assistantProviders.id })
        .from(assistantProviders)
        .where(eq(assistantProviders.id, input.preferredProviderId))
        .get();
      if (!provider) {
        throw new NotFoundError("Preferred assistant provider not found");
      }
    }

    const current = await this.getSpacePolicy(spaceId);
    const next: SpaceAssistantPolicy = {
      enabled: input.enabled ?? current.enabled,
      preferredProviderId:
        input.preferredProviderId !== undefined
          ? input.preferredProviderId
          : current.preferredProviderId,
      allowExternalProviders:
        input.allowExternalProviders ?? current.allowExternalProviders,
      allowVisionImages: input.allowVisionImages ?? current.allowVisionImages,
      allowActionProposals:
        input.allowActionProposals ?? current.allowActionProposals,
    };

    const now = new Date();
    db.insert(spaceAssistantPolicies)
      .values({
        spaceId,
        ...next,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: spaceAssistantPolicies.spaceId,
        set: {
          ...next,
          updatedAt: now,
        },
      })
      .run();

    return next;
  }

  public static selectEffectiveProvider(
    allEnabledRows: AssistantProviderDbRecord[],
    policy: SpaceAssistantPolicy,
    requestedProviderId?: string
  ): AssistantProviderDbRecord | null {
    const allowedRows = policy.allowExternalProviders
      ? allEnabledRows
      : allEnabledRows.filter(
          (r) => r.deploymentMode === AssistantDeploymentMode.LOCAL
        );

    if (requestedProviderId) {
      const explicit = allEnabledRows.find((r) => r.id === requestedProviderId);
      if (!explicit) {
        throw new NotFoundError("Selected assistant provider not found or disabled");
      }
      if (
        !policy.allowExternalProviders &&
        explicit.deploymentMode === AssistantDeploymentMode.EXTERNAL
      ) {
        throw new ForbiddenError(
          "External AI providers are disabled by this Space's policy"
        );
      }
      return explicit;
    }

    if (policy.preferredProviderId) {
      const preferred = allowedRows.find(
        (r) => r.id === policy.preferredProviderId
      );
      if (preferred) return preferred;
    }

    return allowedRows.find((r) => r.isDefault) ?? allowedRows[0] ?? null;
  }

  public static async getStatus(
    spaceId: string
  ): Promise<AssistantStatusResponse> {
    const policy = await this.getSpacePolicy(spaceId);
    const enabledRows = db
      .select()
      .from(assistantProviders)
      .where(eq(assistantProviders.isEnabled, true))
      .orderBy(desc(assistantProviders.isDefault), asc(assistantProviders.name))
      .all();

    const allowedRows = policy.allowExternalProviders
      ? enabledRows
      : enabledRows.filter(
          (r) => r.deploymentMode === AssistantDeploymentMode.LOCAL
        );

    const activeRow = this.selectEffectiveProvider(enabledRows, policy);

    return {
      configured: allowedRows.length > 0,
      enabledInSpace: policy.enabled,
      activeProvider: activeRow ? this.formatProvider(activeRow) : null,
      availableProviders: allowedRows.map((r) => this.formatProvider(r)),
      spacePolicy: policy,
    };
  }
}
