import {
  AssistantMessageRecord,
  AssistantToolInvocation,
  MediaItemRecord,
  MediaQueryInput,
  MediaSearchType,
  MediaTimelineView,
} from "@repo/contracts";
import {
  DEFAULT_SEARCH_FILTERS,
  buildSearchQueryParams,
} from "../../search/types";

export const STARTER_PROMPTS = [
  "Summarize my gallery stats, top cameras, and places",
  "Find my favorite photos from this year",
  "Search documents or receipts containing text",
  "Find portrait or night photos and suggest an album",
];

const TOOL_DISPLAY_LABELS: Record<string, string> = {
  search_media: "Searching gallery",
  find_similar_media: "Finding similar items",
  find_duplicates: "Checking duplicates",
  get_gallery_summary: "Gallery overview",
  list_people: "Checking people",
  list_tags: "Checking tags",
  list_albums: "Checking albums",
  get_album_media: "Loading album",
  get_media_details: "Reading details",
  propose_create_virtual_album: "Album proposal",
  propose_create_smart_album: "Smart album proposal",
  propose_update_album: "Album update",
  propose_delete_album: "Album removal",
  propose_add_tags: "Tag update",
  propose_remove_tags: "Tag removal",
  propose_tag_people: "People tagging",
  propose_update_media_metadata: "Metadata update",
  propose_set_favorite: "Favorite update",
  propose_set_rating: "Rating update",
  propose_archive_media: "Archive update",
  propose_trash_media: "Trash update",
};

export function formatToolDisplayLabel(toolName: string): string {
  const mapped = TOOL_DISPLAY_LABELS[toolName];
  if (mapped) return mapped;
  const cleaned = toolName.replace(/^propose_/, "").replace(/_/g, " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "Gallery step";
}

export function upsertToolInvocation(
  list: AssistantToolInvocation[],
  incoming: AssistantToolInvocation
): AssistantToolInvocation[] {
  const idx = list.findIndex((t) => t.id === incoming.id);
  if (idx < 0) return [...list, incoming];
  const next = [...list];
  next[idx] = incoming;
  return next;
}

export function buildDeepLinkFromQuery(
  query?: MediaQueryInput | null
): { label: string; to: string } | null {
  if (!query) return null;
  if (query.albumId) {
    return { label: "Open Album", to: `/albums/${query.albumId}` };
  }
  if (query.topic) {
    return {
      label: "Open Topic",
      to: `/explore/curated?type=topic&value=${encodeURIComponent(query.topic)}`,
    };
  }
  if (query.tagId) {
    return {
      label: "Open Tag",
      to: `/explore/curated?type=tag&value=${encodeURIComponent(query.tagId)}`,
    };
  }

  const hasDates = Boolean(query.dateFrom || query.dateTo);
  const params = buildSearchQueryParams({
    ...DEFAULT_SEARCH_FILTERS,
    query: query.search ?? "",
    searchType: query.searchType ?? MediaSearchType.CONTEXT,
    similarToId: query.similarToId ?? "",
    personIds: query.personIds ?? (query.personId ? [query.personId] : []),
    datePreset: hasDates ? "custom" : "all",
    customFrom: query.dateFrom ?? "",
    customTo: query.dateTo ?? "",
    mediaMode: query.mediaType ?? "all",
    cameraMake: query.cameraMake ?? "",
    cameraModel: query.cameraModel ?? "",
    lensModel: query.lensModel ?? "",
    locationCountry: query.locationCountry ?? "",
    locationState: query.locationState ?? "",
    locationCity: query.locationCity ?? "",
    favoriteOnly: Boolean(query.favoriteOnly),
    hasOcr: Boolean(query.hasOcr),
    libraryScope: query.view ?? MediaTimelineView.LIBRARY,
  });

  const qs = params.toString();
  if (!qs) return null;
  return { label: "Open in Search", to: `/search?${qs}` };
}

export interface FailedTurnPayload {
  userMessageId: string;
  assistantMessageId: string;
  text: string;
  attachedMedia: MediaItemRecord[];
  errorMessage: string;
}

export type UiAssistantMessage = AssistantMessageRecord & {
  errorMessage?: string;
  failedTurn?: FailedTurnPayload;
};
