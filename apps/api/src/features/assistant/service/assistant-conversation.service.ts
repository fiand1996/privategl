import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  AssistantConversationDetailResponse,
  AssistantConversationRecord,
  AssistantMessageRecord,
  AssistantToolInvocation,
  MediaItemRecord,
  MediaQueryInput,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { NotFoundError } from "../../../common/errors/index.js";
import { mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { safeJsonParse } from "../helper/assistant-prompt.helper.js";
import {
  assistantConversations,
  assistantMessages,
  type AssistantConversationDbRecord,
  type AssistantMessageDbRecord,
} from "../schema/assistant.schema.js";

export class AssistantConversationService {
  public static formatConversation(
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

  public static hydrateMediaMap(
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

  public static formatMessage(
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
}
