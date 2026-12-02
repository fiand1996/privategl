import crypto from "node:crypto";
import fs from "node:fs/promises";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  AssistantActionDecision,
  AssistantActionStatus,
  AssistantActionType,
  AssistantChatInput,
  AssistantConfirmActionInput,
  AssistantConfirmActionResult,
  AssistantConversationDetailResponse,
  AssistantConversationRecord,
  AssistantDeploymentMode,
  AssistantMessageRecord,
  AssistantMessageRole,
  AssistantProposedAction,
  AssistantProviderConfig,
  AssistantProviderProtocol,
  AssistantStatusResponse,
  AssistantStreamEvent,
  AssistantStreamEventType,
  AssistantToolCallStatus,
  AssistantToolInvocation,
  AssistantVisionImageSize,
  CreateAssistantProviderInput,
  MediaItemRecord,
  MediaQueryInput,
  MediaType,
  SpaceAssistantPolicy,
  SpaceRole,
  TestAssistantProviderInput,
  TestAssistantProviderResult,
  UpdateAssistantProviderInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { AlbumService } from "../../albums/service/album.service.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { PeopleService } from "../../people/service/people.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import { TagService } from "../../tags/service/tag.service.js";
import { decryptSecret, encryptSecret } from "../helper/secret.helper.js";
import type {
  LlmChatMessage,
  LlmImageAttachment,
  LlmProviderRuntimeConfig,
  LlmToolCall,
} from "../provider/assistant-provider.types.js";
import { getAssistantProviderAdapter } from "../provider/provider-factory.js";
import {
  assistantConversations,
  assistantMessages,
  assistantProviders,
  spaceAssistantPolicies,
  type AssistantConversationDbRecord,
  type AssistantMessageDbRecord,
  type AssistantProviderDbRecord,
} from "../schema/assistant.schema.js";
import { AssistantToolsService } from "./assistant-tools.service.js";

const log = createScopedLogger("AssistantService");

const MAX_TOOL_ITERATIONS = 5;
const HISTORY_LIMIT = 16;

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function defaultSpacePolicy(): SpaceAssistantPolicy {
  return {
    enabled: true,
    preferredProviderId: null,
    allowExternalProviders: true,
    allowVisionImages: false,
    allowActionProposals: true,
  };
}

function buildSystemPrompt(params: {
  allowTools: boolean;
  allowActionProposals: boolean;
  allowVision: boolean;
}): string {
  const lines = [
    "You are PrivateGL Assistant, a helpful, concise AI assistant for the user's personal photo and video gallery.",
    "Always reply in the same language as the user's message.",
    "Only report media items, metadata, OCR text, people, tags, or statistics that you directly observed in tool outputs or attached context. Never fabricate filenames, dates, or counts.",
    "Write natural, user-friendly responses: never mention internal tool or function names (such as search_media or propose_*), internal parameter names (such as mediaIds or takenAt), raw internal UUIDs, or raw JSON in your reply. Refer to items by filename, title, album name, person name, tag name, or date instead.",
  ];
  if (params.allowTools) {
    lines.push(
      "Use search_media, find_similar_media, find_duplicates, list_people, list_tags, list_albums, get_album_media, get_gallery_summary, and get_media_details to answer gallery questions accurately."
    );
  }
  if (params.allowActionProposals) {
    lines.push(
      "When the user asks to create, rename, organize, or delete virtual/smart albums, add/remove tags, tag/untag people, update titles/descriptions/capture dates (takenAt), set favorites or star ratings, archive, or move/restore media in Trash, use the propose_* tools so the user can review and confirm the action before any change is applied. Note that directory albums mirror disk folders and cannot be renamed or deleted."
    );
  }
  lines.push(
    "When [Current page context: ...] is present on the user's message (such as an active album, person, moment, or duplicates page), use that context automatically when the user refers to 'this album', 'this person', or 'here'."
  );
  if (!params.allowVision) {
    lines.push(
      "Direct image pixels are not attached in this session; rely on metadata, EXIF, OCR text, tags, and detected people."
    );
  }
  return lines.join(" ");
}

export class AssistantService {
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

  private static toRuntimeConfig(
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

  private static selectEffectiveProvider(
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

  public static async listConversations(
    spaceId: string,
    userId: string
  ): Promise<AssistantConversationRecord[]> {
    const rows = db
      .select({
        id: assistantConversations.id,
        spaceId: assistantConversations.spaceId,
        title: assistantConversations.title,
        lastMessageAt: assistantConversations.lastMessageAt,
        createdAt: assistantConversations.createdAt,
        updatedAt: assistantConversations.updatedAt,
        messageCount: sql<number>`count(${assistantMessages.id})`,
      })
      .from(assistantConversations)
      .leftJoin(
        assistantMessages,
        eq(assistantMessages.conversationId, assistantConversations.id)
      )
      .where(
        and(
          eq(assistantConversations.spaceId, spaceId),
          eq(assistantConversations.userId, userId)
        )
      )
      .groupBy(assistantConversations.id)
      .orderBy(desc(assistantConversations.updatedAt))
      .limit(50)
      .all();

    return rows.map((r) => ({
      id: r.id,
      spaceId: r.spaceId,
      title: r.title,
      lastMessageAt: r.lastMessageAt ? r.lastMessageAt.toISOString() : null,
      messageCount: Number(r.messageCount ?? 0),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  private static formatConversation(
    row: AssistantConversationDbRecord,
    messageCount: number
  ): AssistantConversationRecord {
    return {
      id: row.id,
      spaceId: row.spaceId,
      title: row.title,
      lastMessageAt: row.lastMessageAt ? row.lastMessageAt.toISOString() : null,
      messageCount,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private static hydrateMediaMap(
    spaceId: string,
    ids: string[]
  ): Map<string, MediaItemRecord> {
    const map = new Map<string, MediaItemRecord>();
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length === 0) return map;

    for (let i = 0; i < uniqueIds.length; i += 200) {
      const chunk = uniqueIds.slice(i, i + 200);
      const rows = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(
          and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, chunk))
        )
        .all();
      for (const row of rows) {
        map.set(row.id, PhotoService.formatMediaItem(row));
      }
    }

    return map;
  }

  private static formatMessage(
    row: AssistantMessageDbRecord,
    mediaMap: Map<string, MediaItemRecord>
  ): AssistantMessageRecord {
    const attachedIds = safeJsonParse<string[]>(row.attachedMediaIdsJson, []);
    const matchedIds = safeJsonParse<string[]>(row.matchedMediaIdsJson, []);

    return {
      id: row.id,
      conversationId: row.conversationId,
      role: row.role,
      content: row.content,
      ...(attachedIds.length > 0
        ? {
            attachedMediaIds: attachedIds,
            attachedMedia: attachedIds
              .map((id) => mediaMap.get(id))
              .filter((m): m is MediaItemRecord => Boolean(m)),
          }
        : {}),
      ...(matchedIds.length > 0
        ? {
            matchedMedia: matchedIds
              .map((id) => mediaMap.get(id))
              .filter((m): m is MediaItemRecord => Boolean(m)),
          }
        : {}),
      matchedQuery: safeJsonParse<MediaQueryInput | null>(
        row.matchedQueryJson,
        null
      ),
      toolCalls: safeJsonParse<AssistantToolInvocation[]>(
        row.toolCallsJson,
        []
      ),
      proposedActions: safeJsonParse(row.proposedActionsJson, []),
      providerId: row.providerId ?? null,
      model: row.model ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  public static async getConversation(
    id: string,
    spaceId: string,
    userId: string
  ): Promise<AssistantConversationDetailResponse> {
    const conv = db
      .select()
      .from(assistantConversations)
      .where(
        and(
          eq(assistantConversations.id, id),
          eq(assistantConversations.spaceId, spaceId),
          eq(assistantConversations.userId, userId)
        )
      )
      .get();

    if (!conv) {
      throw new NotFoundError("Assistant conversation not found");
    }

    const msgRows = db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.conversationId, id))
      .orderBy(asc(assistantMessages.createdAt))
      .all();

    const mediaIdsToHydrate: string[] = [];
    for (const msg of msgRows) {
      mediaIdsToHydrate.push(
        ...safeJsonParse<string[]>(msg.attachedMediaIdsJson, []),
        ...safeJsonParse<string[]>(msg.matchedMediaIdsJson, [])
      );
    }
    const mediaMap = this.hydrateMediaMap(spaceId, mediaIdsToHydrate);

    return {
      conversation: this.formatConversation(conv, msgRows.length),
      messages: msgRows.map((row) => this.formatMessage(row, mediaMap)),
    };
  }

  public static async deleteConversation(
    id: string,
    spaceId: string,
    userId: string
  ): Promise<void> {
    const existing = db
      .select({ id: assistantConversations.id })
      .from(assistantConversations)
      .where(
        and(
          eq(assistantConversations.id, id),
          eq(assistantConversations.spaceId, spaceId),
          eq(assistantConversations.userId, userId)
        )
      )
      .get();

    if (!existing) {
      throw new NotFoundError("Assistant conversation not found");
    }

    db.delete(assistantConversations)
      .where(eq(assistantConversations.id, id))
      .run();
  }

  private static async loadVisionAttachments(
    items: MediaItemRecord[],
    size: AssistantVisionImageSize
  ): Promise<LlmImageAttachment[]> {
    const attachments: LlmImageAttachment[] = [];
    for (const item of items) {
      try {
        const thumbPath = await ThumbnailService.getOrGenerateThumbnail(
          item.id,
          item.absolutePath,
          size,
          item.mediaType === MediaType.VIDEO
        );
        if (!thumbPath) continue;
        const buffer = await fs.readFile(thumbPath);
        attachments.push({
          mimeType: "image/webp",
          base64Data: buffer.toString("base64"),
        });
      } catch (err) {
        log.debug(
          { mediaId: item.id, err },
          "Failed to load thumbnail for assistant vision"
        );
      }
    }
    return attachments;
  }

  public static async streamChat(params: {
    spaceId: string;
    spaceRole: SpaceRole;
    userId: string;
    input: AssistantChatInput;
    emit: (event: AssistantStreamEvent) => void;
    signal?: AbortSignal;
  }): Promise<void> {
    const { spaceId, spaceRole, userId, input, emit, signal } = params;
    const policy = await this.getSpacePolicy(spaceId);
    if (!policy.enabled) {
      throw new ForbiddenError("AI Assistant is disabled in this Space");
    }

    const enabledProviders = db
      .select()
      .from(assistantProviders)
      .where(eq(assistantProviders.isEnabled, true))
      .orderBy(desc(assistantProviders.isDefault), asc(assistantProviders.name))
      .all();

    const providerRow = this.selectEffectiveProvider(
      enabledProviders,
      policy,
      input.providerId
    );
    if (!providerRow) {
      throw new ServiceUnavailableError(
        "No assistant provider is configured or allowed for this Space"
      );
    }

    const runtimeConfig = this.toRuntimeConfig(providerRow);
    const providerConfig = this.formatProvider(providerRow);
    const allowTools =
      input.enableTools !== false && providerConfig.capabilities.supportsTools;
    const allowVision =
      input.includeVision !== false &&
      providerConfig.capabilities.supportsVision &&
      providerConfig.privacy.allowVisionImages &&
      policy.allowVisionImages;

    let conversation: AssistantConversationDbRecord;
    let isNewConversation = false;

    if (input.conversationId) {
      const found = db
        .select()
        .from(assistantConversations)
        .where(
          and(
            eq(assistantConversations.id, input.conversationId),
            eq(assistantConversations.spaceId, spaceId),
            eq(assistantConversations.userId, userId)
          )
        )
        .get();
      if (!found) {
        throw new NotFoundError("Assistant conversation not found");
      }
      conversation = found;
    } else {
      isNewConversation = true;
      const now = new Date();
      const rawTitle = input.message.replace(/\s+/g, " ").trim();
      const title =
        rawTitle.length > 60 ? `${rawTitle.slice(0, 57)}...` : rawTitle;
      conversation = db
        .insert(assistantConversations)
        .values({
          id: crypto.randomUUID(),
          spaceId,
          userId,
          title: title || "New conversation",
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    }

    if (isNewConversation) {
      emit({
        event: AssistantStreamEventType.CONVERSATION_CREATED,
        conversation: this.formatConversation(conversation, 0),
      });
    }

    const attachedIds = Array.from(new Set(input.attachedMediaIds ?? []));
    const attachedMedia: MediaItemRecord[] = [];
    for (const mediaId of attachedIds) {
      const item = await PhotoService.getById(mediaId, spaceId);
      attachedMedia.push(item);
    }

    const historyRows = db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.conversationId, conversation.id))
      .orderBy(desc(assistantMessages.createdAt))
      .limit(HISTORY_LIMIT)
      .all()
      .reverse();

    const llmMessages: LlmChatMessage[] = [
      {
        role: "system",
        content: buildSystemPrompt({
          allowTools,
          allowActionProposals: policy.allowActionProposals,
          allowVision,
        }),
      },
      ...historyRows.map((h) => ({
        role: h.role as LlmChatMessage["role"],
        content: h.content,
      })),
    ];

    let userPromptContent = input.message;
    const contextBlocks: string[] = [];
    if (input.pageContext) {
      contextBlocks.push(
        `[Current page context: ${JSON.stringify(input.pageContext)}]`
      );
    }
    if (attachedMedia.length > 0 && providerConfig.privacy.allowMetadataContext) {
      const contextLines = attachedMedia.map((m) => ({
        id: m.id,
        filename: m.filename,
        takenAt: m.takenAt,
        location: [m.locationCity, m.locationCountry].filter(Boolean).join(", "),
        ...(providerConfig.privacy.allowOcrContext && m.ocrText
          ? { ocrText: m.ocrText.slice(0, 600) }
          : {}),
      }));
      contextBlocks.push(
        `[Attached gallery items context: ${JSON.stringify(contextLines)}]`
      );
    }
    if (contextBlocks.length > 0) {
      userPromptContent = `${input.message}\n\n${contextBlocks.join("\n")}`;
    }

    const visionImages =
      allowVision && attachedMedia.length > 0
        ? await this.loadVisionAttachments(
            attachedMedia,
            providerConfig.privacy.maxVisionImageSize
          )
        : [];

    llmMessages.push({
      role: "user",
      content: userPromptContent,
      ...(visionImages.length > 0 ? { images: visionImages } : {}),
    });

    const userMsgId = crypto.randomUUID();
    const assistantMsgId = crypto.randomUUID();
    const userCreatedAt = new Date();

    const toolCtx = {
      spaceId,
      spaceRole,
      allowActionProposals: policy.allowActionProposals,
      privacy: providerConfig.privacy,
    };
    const toolDefs = allowTools
      ? AssistantToolsService.getToolDefinitions(toolCtx)
      : undefined;

    const adapter = getAssistantProviderAdapter(runtimeConfig.protocol);
    const toolInvocations: AssistantToolInvocation[] = [];
    const proposedActions: AssistantProposedAction[] = [];
    let matchedMedia: MediaItemRecord[] = [];
    let matchedQuery: MediaQueryInput | null = null;
    let assistantText = "";

    for (let round = 0; round < MAX_TOOL_ITERATIONS; round++) {
      let roundText = "";
      let pendingToolCalls: LlmToolCall[] = [];

      for await (const chunk of adapter.streamChat({
        config: runtimeConfig,
        messages: llmMessages,
        tools: toolDefs,
        signal,
      })) {
        if (chunk.type === "text_delta") {
          roundText += chunk.delta;
          assistantText += chunk.delta;
          emit({
            event: AssistantStreamEventType.TEXT_DELTA,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            delta: chunk.delta,
          });
        } else if (chunk.type === "tool_calls") {
          pendingToolCalls = chunk.calls;
        }
      }

      if (pendingToolCalls.length === 0) {
        break;
      }

      llmMessages.push({
        role: "assistant",
        content: roundText,
        toolCalls: pendingToolCalls,
      });

      for (const call of pendingToolCalls) {
        const runningStatus: AssistantToolInvocation = {
          id: call.id,
          toolName: call.name,
          status: AssistantToolCallStatus.RUNNING,
        };
        emit({
          event: AssistantStreamEventType.TOOL_STATUS,
          conversationId: conversation.id,
          messageId: assistantMsgId,
          tool: runningStatus,
        });

        try {
          const outcome = await AssistantToolsService.executeTool(
            call.name,
            call.argumentsJson,
            toolCtx
          );

          const completedStatus: AssistantToolInvocation = {
            id: call.id,
            toolName: call.name,
            status: AssistantToolCallStatus.COMPLETED,
            summary: outcome.summary,
            resultCount: outcome.resultCount ?? null,
          };
          toolInvocations.push(completedStatus);
          emit({
            event: AssistantStreamEventType.TOOL_STATUS,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            tool: completedStatus,
          });

          if (outcome.matchedMedia) {
            matchedMedia = outcome.matchedMedia;
            matchedQuery = outcome.matchedQuery ?? null;
            emit({
              event: AssistantStreamEventType.MEDIA_RESULTS,
              conversationId: conversation.id,
              messageId: assistantMsgId,
              items: outcome.matchedMedia,
              query: matchedQuery,
              totalMatched: outcome.resultCount,
            });
          }

          if (outcome.proposedAction) {
            proposedActions.push(outcome.proposedAction);
            emit({
              event: AssistantStreamEventType.PROPOSED_ACTION,
              conversationId: conversation.id,
              messageId: assistantMsgId,
              action: outcome.proposedAction,
            });
          }

          llmMessages.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: outcome.llmResultJson,
          });
        } catch (toolErr) {
          const errMsg =
            toolErr instanceof Error ? toolErr.message : "Tool execution failed";
          const failedStatus: AssistantToolInvocation = {
            id: call.id,
            toolName: call.name,
            status: AssistantToolCallStatus.FAILED,
            summary: errMsg,
          };
          toolInvocations.push(failedStatus);
          emit({
            event: AssistantStreamEventType.TOOL_STATUS,
            conversationId: conversation.id,
            messageId: assistantMsgId,
            tool: failedStatus,
          });
          llmMessages.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: JSON.stringify({ error: errMsg }),
          });
        }
      }
    }

    const assistantCreatedAt = new Date();
    const matchedIds = matchedMedia.map((m) => m.id);

    const insertedAssistantRow = db.transaction((tx) => {
      tx.insert(assistantMessages)
        .values({
          id: userMsgId,
          conversationId: conversation.id,
          spaceId,
          role: AssistantMessageRole.USER,
          content: input.message,
          attachedMediaIdsJson:
            attachedIds.length > 0 ? JSON.stringify(attachedIds) : null,
          createdAt: userCreatedAt,
        })
        .run();

      const assistantRow = tx
        .insert(assistantMessages)
        .values({
          id: assistantMsgId,
          conversationId: conversation.id,
          spaceId,
          role: AssistantMessageRole.ASSISTANT,
          content: assistantText.trim(),
          matchedMediaIdsJson:
            matchedIds.length > 0 ? JSON.stringify(matchedIds) : null,
          matchedQueryJson: matchedQuery ? JSON.stringify(matchedQuery) : null,
          toolCallsJson:
            toolInvocations.length > 0 ? JSON.stringify(toolInvocations) : null,
          proposedActionsJson:
            proposedActions.length > 0 ? JSON.stringify(proposedActions) : null,
          providerId: providerConfig.id,
          model: providerConfig.model,
          createdAt: assistantCreatedAt,
        })
        .returning()
        .get();

      tx.update(assistantConversations)
        .set({
          lastMessageAt: assistantCreatedAt,
          updatedAt: assistantCreatedAt,
        })
        .where(eq(assistantConversations.id, conversation.id))
        .run();

      return assistantRow;
    });

    const mediaMap = new Map<string, MediaItemRecord>();
    for (const item of [...attachedMedia, ...matchedMedia]) {
      mediaMap.set(item.id, item);
    }

    emit({
      event: AssistantStreamEventType.DONE,
      conversationId: conversation.id,
      message: this.formatMessage(insertedAssistantRow, mediaMap),
    });
  }

  public static async confirmAction(params: {
    spaceId: string;
    userId: string;
    input: AssistantConfirmActionInput;
  }): Promise<AssistantConfirmActionResult> {
    const { spaceId, userId, input } = params;

    const conv = db
      .select({ id: assistantConversations.id })
      .from(assistantConversations)
      .where(
        and(
          eq(assistantConversations.id, input.conversationId),
          eq(assistantConversations.spaceId, spaceId),
          eq(assistantConversations.userId, userId)
        )
      )
      .get();

    if (!conv) {
      throw new NotFoundError("Assistant conversation not found");
    }

    const msg = db
      .select()
      .from(assistantMessages)
      .where(
        and(
          eq(assistantMessages.id, input.messageId),
          eq(assistantMessages.conversationId, input.conversationId),
          eq(assistantMessages.spaceId, spaceId)
        )
      )
      .get();

    if (!msg) {
      throw new NotFoundError("Assistant message not found");
    }

    const actions = safeJsonParse<AssistantProposedAction[]>(
      msg.proposedActionsJson,
      []
    );

    const idx = actions.findIndex((a) => a.id === input.actionId);
    if (idx < 0) {
      throw new NotFoundError("Proposed action not found");
    }

    const target = actions[idx];
    if (target.status !== AssistantActionStatus.PENDING) {
      throw new BadRequestError(`Action is already ${target.status}`);
    }

    if (input.decision === AssistantActionDecision.REJECT) {
      target.status = AssistantActionStatus.REJECTED;
      db.update(assistantMessages)
        .set({ proposedActionsJson: JSON.stringify(actions) })
        .where(eq(assistantMessages.id, msg.id))
        .run();
      return { action: target };
    }

    let createdAlbumId: string | null = null;
    let affectedCount = 0;

    try {
      switch (target.payload.type) {
        case AssistantActionType.CREATE_VIRTUAL_ALBUM: {
          const album = await AlbumService.create(spaceId, {
            name: target.payload.name,
            description: target.payload.description,
            mediaIds: target.payload.mediaIds,
          });
          createdAlbumId = album.id;
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.CREATE_SMART_ALBUM: {
          const album = await AlbumService.create(spaceId, {
            name: target.payload.name,
            description: target.payload.description,
            smartQuery: target.payload.smartQuery,
          });
          createdAlbumId = album.id;
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.UPDATE_ALBUM: {
          const album = await AlbumService.update(
            target.payload.albumId,
            spaceId,
            {
              ...(target.payload.name !== undefined
                ? { name: target.payload.name }
                : {}),
              ...(target.payload.description !== undefined
                ? { description: target.payload.description }
                : {}),
              ...(target.payload.coverMediaId !== undefined
                ? { coverMediaId: target.payload.coverMediaId }
                : {}),
              ...(target.payload.addMediaIds
                ? { addMediaIds: target.payload.addMediaIds }
                : {}),
              ...(target.payload.removeMediaIds
                ? { removeMediaIds: target.payload.removeMediaIds }
                : {}),
              ...(target.payload.smartQuery
                ? { smartQuery: target.payload.smartQuery }
                : {}),
            }
          );
          affectedCount = album.itemCount;
          break;
        }
        case AssistantActionType.DELETE_ALBUM: {
          await AlbumService.delete(target.payload.albumId, spaceId);
          affectedCount = 1;
          break;
        }
        case AssistantActionType.ADD_TAGS: {
          const existingTags = await TagService.list(spaceId, { limit: 500 });
          const byName = new Map(
            existingTags.items.map((t) => [t.name.toLowerCase(), t.id])
          );
          const tagIds: string[] = [];
          for (const rawName of target.payload.tagNames) {
            const clean = rawName.trim();
            if (!clean) continue;
            const existingId = byName.get(clean.toLowerCase());
            if (existingId) {
              tagIds.push(existingId);
            } else {
              const created = await TagService.create(spaceId, { name: clean });
              byName.set(created.name.toLowerCase(), created.id);
              tagIds.push(created.id);
            }
          }
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            tagsToAdd: tagIds,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.REMOVE_TAGS: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            tagsToRemove: target.payload.tagIds,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.TAG_PEOPLE: {
          const peopleToAdd: string[] = [];
          if (
            target.payload.addPersonNames &&
            target.payload.addPersonNames.length > 0
          ) {
            const existingPeople = await PeopleService.list(spaceId, {
              includeHidden: true,
              limit: 500,
            });
            const byName = new Map<string, string>();
            for (const p of existingPeople.items) {
              if (p.name) {
                byName.set(p.name.toLowerCase(), p.id);
              }
            }
            for (const rawName of target.payload.addPersonNames) {
              const clean = rawName.trim();
              if (!clean) continue;
              const existingId = byName.get(clean.toLowerCase());
              if (existingId) {
                peopleToAdd.push(existingId);
              } else {
                const created = await PeopleService.create(spaceId, {
                  name: clean,
                });
                byName.set((created.name ?? clean).toLowerCase(), created.id);
                peopleToAdd.push(created.id);
              }
            }
          }
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            ...(peopleToAdd.length > 0 ? { peopleToAdd } : {}),
            ...(target.payload.removePersonIds &&
            target.payload.removePersonIds.length > 0
              ? { peopleToRemove: target.payload.removePersonIds }
              : {}),
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.UPDATE_MEDIA_METADATA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            title: target.payload.title,
            description: target.payload.description,
            ...(target.payload.takenAt
              ? { takenAt: target.payload.takenAt }
              : {}),
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.SET_FAVORITE: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isFavorite: target.payload.isFavorite,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.SET_RATING: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            rating: target.payload.rating,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.ARCHIVE_MEDIA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isArchived: target.payload.isArchived,
          });
          affectedCount = res.updatedCount;
          break;
        }
        case AssistantActionType.TRASH_MEDIA: {
          const res = await PhotoService.bulkUpdate(spaceId, {
            ids: target.payload.mediaIds,
            isTrashed: target.payload.isTrashed,
          });
          affectedCount = res.updatedCount;
          break;
        }
      }

      target.status = AssistantActionStatus.CONFIRMED;
      target.executedAt = new Date().toISOString();
      target.errorMessage = null;
    } catch (err) {
      target.status = AssistantActionStatus.FAILED;
      target.errorMessage =
        err instanceof Error ? err.message : "Failed to execute action";
      db.update(assistantMessages)
        .set({ proposedActionsJson: JSON.stringify(actions) })
        .where(eq(assistantMessages.id, msg.id))
        .run();
      throw err;
    }

    db.update(assistantMessages)
      .set({ proposedActionsJson: JSON.stringify(actions) })
      .where(eq(assistantMessages.id, msg.id))
      .run();

    return {
      action: target,
      ...(createdAlbumId ? { createdAlbumId } : {}),
      affectedCount,
    };
  }
}
