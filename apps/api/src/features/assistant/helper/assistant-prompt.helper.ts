import fs from "node:fs/promises";
import {
  AssistantVisionImageSize,
  MediaItemRecord,
  MediaType,
  SpaceAssistantPolicy,
} from "@repo/contracts";
import { createScopedLogger } from "../../../common/logger/index.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import type { LlmImageAttachment } from "../provider/assistant-provider.types.js";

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

export async function loadVisionAttachments(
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
