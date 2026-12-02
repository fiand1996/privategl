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
  const sections: string[] = [
    [
      "You are PrivateGL Assistant for the user's personal photo and video gallery.",
      "- Reply in the user's language and focus strictly on their latest message.",
      "- Report only filenames, titles, albums, people, tags, OCR, or counts directly observed in tool outputs; never invent facts or mention internal tool names, parameter names, UUIDs, or raw JSON.",
    ].join("\n"),
  ];

  if (params.allowTools) {
    sections.push(
      [
        "Gallery Search Rules:",
        "- Visual scenes, objects, outfits, or concepts -> use search_media with searchType='semantic' and a specific English visual phrase (e.g. 'apple balanced on head', 'woman in bikini'), never broad single nouns like 'head' or 'girl'.",
        "- Filenames, tags, OCR text, dates, cameras, or places -> use searchType='context' or structured filters. Avoid repeating empty context searches or calling list_tags/list_people/get_gallery_summary unless resolving a named entity or answering summary questions.",
        "- Multiple OR criteria (e.g. 'portrait or night photos') -> pass anyOf in ONE search_media call.",
      ].join("\n")
    );
  }

  if (params.allowActionProposals) {
    sections.push(
      [
        "Action Proposal Rules:",
        "- For changes (virtual/smart albums, tags, people, titles, dates, ratings, favorites, archive, trash), invoke ALL requested propose_* tools once per distinct action before replying. Directory albums cannot be renamed or deleted.",
        "- For Smart Albums combining OR criteria, use smartQuery.anyOf. When a specific subject/character is named, include only matching items. Refer to confirmation cards as appearing below your message.",
      ].join("\n")
    );
  }

  sections.push(
    "If [Current page context: ...] is present, resolve 'this album', 'this person', or 'here' from it."
  );

  if (!params.allowVision) {
    sections.push(
      "Direct image pixels are not attached; rely on metadata and semantic candidates (note uncertainty if visual details are unverified)."
    );
  } else if (params.allowTools) {
    sections.push(
      [
        "Selective Visual Verification:",
        "- Only when semantic results need visual confirmation for fine details (objects, clothing, poses, spatial relations), call inspect_media_images once on the top 3-6 candidates (max 8 images/turn).",
        "- After inspecting, call set_media_results with the verified mediaIds (or [] if none match) — alongside any requested propose_* tools — before your final answer.",
      ].join("\n")
    );
  }

  return sections.join("\n\n");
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
