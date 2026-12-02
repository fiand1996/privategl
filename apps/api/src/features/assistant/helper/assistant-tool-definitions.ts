import type { LlmToolDefinition } from "../provider/assistant-provider.types.js";
import {
  AssistantToolExecutionContext,
  canProposeWriteActions,
} from "./assistant-tool-args.helper.js";

const SMART_QUERY_SCHEMA = {
  type: "object",
  properties: {
    search: { type: "string" },
    searchType: {
      type: "string",
      enum: ["context", "semantic", "filename", "description", "path"],
    },
    favoriteOnly: { type: "boolean" },
    hasOcr: { type: "boolean" },
    minRating: { type: "number" },
    mediaType: { type: "string", enum: ["photo", "video"] },
    personIds: { type: "array", items: { type: "string" } },
    tagIds: { type: "array", items: { type: "string" } },
    cameraMake: { type: "string" },
    cameraModel: { type: "string" },
    lensModel: { type: "string" },
    locationCountry: { type: "string" },
    locationState: { type: "string" },
    locationCity: { type: "string" },
    dateFrom: { type: "string" },
    dateTo: { type: "string" },
    includeArchived: { type: "boolean" },
  },
};

const READ_TOOLS: LlmToolDefinition[] = [
  {
    name: "search_media",
    description:
      "Search photos and videos in the active Space using natural language keywords, semantic search, date range, camera gear, location, rating, favorites, OCR, personId, or tagId.",
    parametersSchema: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description: "Search keywords or semantic scene description",
        },
        searchType: {
          type: "string",
          enum: ["context", "semantic", "filename", "description", "path"],
        },
        mediaType: { type: "string", enum: ["photo", "video"] },
        favoriteOnly: { type: "boolean" },
        hasOcr: { type: "boolean" },
        minRating: { type: "number" },
        cameraMake: { type: "string" },
        cameraModel: { type: "string" },
        lensModel: { type: "string" },
        locationCountry: { type: "string" },
        locationState: { type: "string" },
        locationCity: { type: "string" },
        personId: { type: "string" },
        tagId: { type: "string" },
        dateFrom: {
          type: "string",
          description: "ISO date lower bound (e.g. 2024-01-01)",
        },
        dateTo: {
          type: "string",
          description: "ISO date upper bound (e.g. 2024-12-31)",
        },
        topic: {
          type: "string",
          enum: [
            "panoramas",
            "vertical",
            "portraits",
            "raw",
            "geotagged",
            "long-exposure",
            "night",
            "videos",
          ],
        },
        limit: { type: "number", description: "Max results (1..30)" },
      },
    },
  },
  {
    name: "get_gallery_summary",
    description:
      "Get aggregate counts, camera/lens stats, top places, top tags, and top people for the active Space.",
    parametersSchema: { type: "object", properties: {} },
  },
  {
    name: "list_people",
    description:
      "List recognized people in the active Space so you can resolve a person's name to their personId.",
    parametersSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "list_tags",
    description:
      "List tags in the active Space so you can resolve a tag name to its tagId.",
    parametersSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "list_albums",
    description: "List albums in the active Space.",
    parametersSchema: {
      type: "object",
      properties: {
        search: { type: "string" },
        limit: { type: "number" },
      },
    },
  },
  {
    name: "get_album_media",
    description:
      "Inspect an album's metadata and list the media items inside it.",
    parametersSchema: {
      type: "object",
      properties: {
        albumId: { type: "string" },
        limit: { type: "number", description: "Max items (1..50)" },
      },
      required: ["albumId"],
    },
  },
  {
    name: "get_media_details",
    description:
      "Fetch full metadata, EXIF, OCR text, tags, and faces for a specific media ID.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaId: { type: "string" },
      },
      required: ["mediaId"],
    },
  },
  {
    name: "find_similar_media",
    description:
      "Find visually or semantically similar media items in the active Space based on a reference mediaId (requires ML semantic embeddings).",
    parametersSchema: {
      type: "object",
      properties: {
        mediaId: { type: "string" },
        limit: { type: "number", description: "Max items (1..24)" },
      },
      required: ["mediaId"],
    },
  },
  {
    name: "find_duplicates",
    description:
      "Find exact duplicate (same file hash) and/or near-duplicate (visually similar / burst) media groups in the active Space, including file sizes, resolutions, ratings, and reclaimable storage.",
    parametersSchema: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["exact", "near", "both"],
          description: "Which duplicate check to run (default: both)",
        },
        limitGroups: {
          type: "number",
          description: "Max groups per category (1..20, default 10)",
        },
      },
    },
  },
];

const PROPOSAL_TOOLS: LlmToolDefinition[] = [
  {
    name: "propose_create_virtual_album",
    description:
      "Propose creating a new virtual album with selected mediaIds. Requires user confirmation before executing.",
    parametersSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        mediaIds: { type: "array", items: { type: "string" } },
      },
      required: ["name", "mediaIds"],
    },
  },
  {
    name: "propose_create_smart_album",
    description:
      "Propose creating a dynamic Smart Album driven by search/filter rules. Requires user confirmation before executing.",
    parametersSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        smartQuery: SMART_QUERY_SCHEMA,
      },
      required: ["name", "smartQuery"],
    },
  },
  {
    name: "propose_update_album",
    description:
      "Propose updating an existing virtual or smart album: rename, change description, set coverMediaId, add/remove mediaIds (virtual albums only), or update smartQuery (smart albums only). Directory albums cannot be modified. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        albumId: { type: "string" },
        name: { type: "string" },
        description: { type: "string" },
        coverMediaId: { type: "string" },
        addMediaIds: { type: "array", items: { type: "string" } },
        removeMediaIds: { type: "array", items: { type: "string" } },
        smartQuery: SMART_QUERY_SCHEMA,
      },
      required: ["albumId"],
    },
  },
  {
    name: "propose_delete_album",
    description:
      "Propose deleting an existing virtual or smart album (media files remain intact in the library). Directory albums cannot be deleted. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        albumId: { type: "string" },
      },
      required: ["albumId"],
    },
  },
  {
    name: "propose_add_tags",
    description:
      "Propose adding one or more tag names to selected mediaIds. Requires user confirmation before executing.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        tagNames: { type: "array", items: { type: "string" } },
      },
      required: ["mediaIds", "tagNames"],
    },
  },
  {
    name: "propose_remove_tags",
    description:
      "Propose removing one or more tagIds (resolve tagIds via list_tags or get_media_details) from selected mediaIds. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        tagIds: { type: "array", items: { type: "string" } },
      },
      required: ["mediaIds", "tagIds"],
    },
  },
  {
    name: "propose_update_media_metadata",
    description:
      "Propose updating title, description, and/or capture date (takenAt ISO 8601 string) on selected mediaIds. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        title: { type: "string" },
        description: { type: "string" },
        takenAt: {
          type: "string",
          description: "ISO 8601 capture timestamp, e.g. 2024-08-17T10:30:00Z",
        },
      },
      required: ["mediaIds"],
    },
  },
  {
    name: "propose_tag_people",
    description:
      "Propose adding people (by name) and/or removing existing people (by personId) on selected mediaIds. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        addPersonNames: { type: "array", items: { type: "string" } },
        removePersonIds: { type: "array", items: { type: "string" } },
      },
      required: ["mediaIds"],
    },
  },
  {
    name: "propose_set_favorite",
    description:
      "Propose marking or unmarking selected mediaIds as favorite. Requires user confirmation before executing.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        isFavorite: { type: "boolean" },
      },
      required: ["mediaIds", "isFavorite"],
    },
  },
  {
    name: "propose_set_rating",
    description:
      "Propose setting a star rating (0 to 5, where 0 clears rating) on selected mediaIds. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        rating: { type: "number" },
      },
      required: ["mediaIds", "rating"],
    },
  },
  {
    name: "propose_archive_media",
    description:
      "Propose archiving or unarchiving selected mediaIds. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        isArchived: { type: "boolean" },
      },
      required: ["mediaIds", "isArchived"],
    },
  },
  {
    name: "propose_trash_media",
    description:
      "Propose moving selected mediaIds to Trash (soft-delete, recoverable) or restoring them from Trash. Never permanently deletes files. Requires user confirmation.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: { type: "array", items: { type: "string" } },
        isTrashed: { type: "boolean" },
      },
      required: ["mediaIds", "isTrashed"],
    },
  },
];

export function buildToolDefinitions(
  ctx: AssistantToolExecutionContext
): LlmToolDefinition[] {
  if (!canProposeWriteActions(ctx)) {
    return READ_TOOLS;
  }
  return [...READ_TOOLS, ...PROPOSAL_TOOLS];
}
