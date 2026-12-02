import fs from "node:fs/promises";
import {
  AssistantMessageRole,
  AssistantToolInvocation,
  AssistantVisionImageSize,
  MediaItemRecord,
  MediaType,
  SpaceAssistantPolicy,
} from "@repo/contracts";
import { createScopedLogger } from "../../../common/logger/index.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import type {
  LlmChatMessage,
  LlmImageAttachment,
} from "../provider/assistant-provider.types.js";
import type { AssistantMessageDbRecord } from "../schema/assistant.schema.js";

const log = createScopedLogger("AssistantPromptHelper");

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function defaultSpacePolicy(): SpaceAssistantPolicy {
  return {
    enabled: true,
    preferredProviderId: null,
    allowExternalProviders: true,
    allowVisionImages: false,
    allowActionProposals: true,
  };
}

export function buildSystemPrompt(params: {
  allowTools: boolean;
  allowActionProposals: boolean;
  allowVision: boolean;
}): string {
  const lines = [
    "You are PrivateGL Assistant, a helpful, concise AI assistant for the user's personal photo and video gallery.",
    "Always reply in the same language as the user's message, and focus strictly on answering the user's latest request.",
    "Only report media items, metadata, OCR text, people, tags, or statistics that you directly observed in tool outputs or attached context. Never fabricate filenames, dates, or counts.",
    "Write natural, user-friendly responses: never mention internal tool or function names (such as search_media or propose_*), internal parameter names (such as mediaIds or takenAt), raw internal UUIDs, or raw JSON in your reply. Refer to items by filename, title, album name, person name, tag name, or date instead.",
  ];
  if (params.allowTools) {
    lines.push(
      "Use search_media, find_similar_media, find_duplicates, list_people, list_tags, list_albums, get_album_media, get_gallery_summary, and get_media_details to answer gallery questions accurately.",
      "Search strategy: when looking for visual content, scenes, objects, clothing, poses, or concepts (for example 'apple balanced on head' or 'woman in bikini'), use search_media with searchType='semantic' and a specific descriptive English visual phrase — do NOT strip specific requests down to overly broad single words like 'head' or 'girl', and do NOT waste rounds calling searchType='context' repeatedly when no metadata or tags exist. Reserve searchType='context' for filenames, folders, tags, descriptions, locations, or OCR text. Only call list_people, list_tags, list_albums, or get_gallery_summary when resolving a named person/tag/album or answering summary questions.",
      "Semantic search returns nearest visual similarity candidates ordered by relevance, without guaranteed exact object verification unless vision pixels are attached; communicate uncertainty honestly if metadata does not confirm details."
    );
  }
  if (params.allowActionProposals) {
    lines.push(
      "When the user asks to create, rename, organize, or delete virtual/smart albums, add/remove tags, tag/untag people, update titles/descriptions/capture dates (takenAt), set favorites or star ratings, archive, or move/restore media in Trash, use the propose_* tools so the user can review and confirm the action before any change is applied. Note that directory albums mirror disk folders and cannot be renamed or deleted. Call each propose_* tool at most once per distinct action, and refer to confirmation cards as appearing below your message.",
      "Complete every part of a multi-step request: if the user combines a search with follow-up actions (such as favorite, rating, tags, creating a virtual or smart album, or trashing), verify the matching items first and invoke ALL requested propose_* tools before writing your final reply. When the user specifies a particular subject, character, or filename criterion, select only the items that actually match that criterion rather than sweeping in unrelated items from earlier turns."
    );
  }
  lines.push(
    "When [Current page context: ...] is present on the user's message (such as an active album, person, moment, or duplicates page), use that context automatically when the user refers to 'this album', 'this person', or 'here'."
  );
  if (!params.allowVision) {
    lines.push(
      "Direct image pixels are not attached in this session; rely on metadata, EXIF, OCR text, tags, and detected people."
    );
  } else if (params.allowTools) {
    lines.push(
      "Selective visual verification: when search_media with searchType='semantic' returns candidates for a specific visual detail (objects, outfits, poses, colors, or spatial relations like 'apple on head') that metadata cannot confirm, call inspect_media_images once on the top 3-6 most promising candidates (at most 8 inspected images per turn). Do NOT call inspect_media_images for date, location, camera, album, or general queries. After inspecting, call set_media_results with the verified mediaIds (or [] if none match) — and if the user also asked for actions, invoke the matching propose_* tools in the same step or immediately after before sending your final answer."
    );
  }
  return lines.join(" ");
}

export async function loadVisionInspectionAttachments(
  items: MediaItemRecord[],
  size: AssistantVisionImageSize
): Promise<Array<{ item: MediaItemRecord; attachment: LlmImageAttachment }>> {
  const loaded: Array<{ item: MediaItemRecord; attachment: LlmImageAttachment }> =
    [];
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
      loaded.push({
        item,
        attachment: {
          mimeType: "image/webp",
          base64Data: buffer.toString("base64"),
        },
      });
    } catch (err) {
      log.debug(
        { mediaId: item.id, err },
        "Failed to load thumbnail for assistant vision"
      );
    }
  }
  return loaded;
}

export async function loadVisionAttachments(
  items: MediaItemRecord[],
  size: AssistantVisionImageSize
): Promise<LlmImageAttachment[]> {
  const loaded = await loadVisionInspectionAttachments(items, size);
  return loaded.map((entry) => entry.attachment);
}

/**
 * Reconstructs prior conversation turns for the LLM while substituting a brief
 * factual note for legacy assistant rows whose text ended up blank after tool runs.
 */
export function buildConversationHistoryMessages(
  rows: AssistantMessageDbRecord[]
): LlmChatMessage[] {
  const history: LlmChatMessage[] = [];
  for (const row of rows) {
    const trimmed = row.content.trim();
    if (trimmed.length > 0) {
      history.push({
        role: row.role as LlmChatMessage["role"],
        content: row.content,
      });
      continue;
    }

    if (row.role !== AssistantMessageRole.ASSISTANT) {
      continue;
    }

    const invocations = safeJsonParse<AssistantToolInvocation[]>(
      row.toolCallsJson,
      []
    );
    const matchedIds = safeJsonParse<string[]>(row.matchedMediaIdsJson, []);
    if (invocations.length === 0 && matchedIds.length === 0) {
      continue;
    }

    const parts: string[] = [];
    if (invocations.length > 0) {
      const toolSummary = invocations
        .map((t) => (t.summary ? `${t.toolName} (${t.summary})` : t.toolName))
        .slice(0, 6)
        .join("; ");
      parts.push(`executed checks: ${toolSummary}`);
    }
    if (matchedIds.length > 0) {
      parts.push(`returned ${matchedIds.length} gallery item(s)`);
    }

    history.push({
      role: "assistant",
      content: `[Prior turn handled: ${parts.join(", ")}.]`,
    });
  }
  return history;
}

export function buildEmptyResponseFallback(
  invocations: AssistantToolInvocation[],
  matchedCount: number
): string {
  if (matchedCount > 0) {
    return `Found ${matchedCount} matching gallery item(s) shown below.`;
  }
  if (invocations.length > 0) {
    return "No matching media items were found for this request.";
  }
  return "No response was generated by the assistant provider.";
}
