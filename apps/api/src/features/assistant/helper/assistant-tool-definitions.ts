import type { LlmToolDefinition } from "../provider/assistant-provider.types.js";
import {
  AssistantToolExecutionContext,
  canProposeWriteActions,
} from "./assistant-tool-args.helper.js";

const FLAT_SMART_QUERY_PROPERTIES = {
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
};

const SMART_QUERY_SCHEMA = {
  type: "object",
  description:
    "Smart Album filter rule. Top-level fields combine with AND logic; pass anyOf (array of sub-rules) to combine distinct criteria with OR logic (e.g. portrait OR night photography).",
  properties: {
    ...FLAT_SMART_QUERY_PROPERTIES,
    anyOf: {
      type: "array",
      description:
        "Match media satisfying ANY of these sub-rules (OR logic). Top-level fields, if any, apply as shared defaults to each branch.",
      items: {
        type: "object",
        properties: FLAT_SMART_QUERY_PROPERTIES,
      },
    },
  },
};

const READ_TOOLS: LlmToolDefinition[] = [
  {
    name: "search_media",
    description:
      "Search photos and videos in the active Space. Choose searchType='semantic' for visual scenes, objects, outfits, poses, or concepts using a specific descriptive English phrase (e.g. 'apple balanced on head', 'woman wearing bikini' — never broad single nouns like 'head' or 'girl'). Choose searchType='context' for metadata keywords (filenames, tags, descriptions, locations, OCR text). For OR queries across multiple criteria (e.g. 'portrait or night photos'), pass anyOf in a single call.",
    parametersSchema: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description:
            "Search query: use a specific descriptive English visual phrase for searchType='semantic', or metadata/tag/OCR keywords for searchType='context'",
        },
        searchType: {
          type: "string",
          enum: ["context", "semantic", "filename", "description", "path"],
          description:
            "'semantic' searches visual image embeddings (best for scenes, objects, clothing, actions); 'context' searches text metadata, tags, descriptions, filenames, locations, and OCR (default); 'filename', 'description', 'path' restrict matching to that field.",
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
        anyOf: {
          type: "array",
          description:
            "Optional OR branches (e.g. [{search:'portrait',searchType:'semantic'},{search:'night photography',searchType:'semantic'}]) to match ANY sub-criterion in one call.",
          items: {
            type: "object",
            properties: FLAT_SMART_QUERY_PROPERTIES,
          },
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
  {
    name: "set_media_results",
    description:
      "Update the gallery result cards shown to the user—for example to merge results from multiple search_media calls (OR queries) or keep only visually verified matches (pass [] if none match). You may call this together with requested propose_* tools in the same turn.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: {
          type: "array",
          items: { type: "string" },
          description: "Verified or merged matching media IDs (up to 30, or [] if none match)",
        },
      },
      required: ["mediaIds"],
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

const VISION_TOOLS: LlmToolDefinition[] = [
  {
    name: "inspect_media_images",
    description:
      "Load thumbnail previews of up to 6 top-ranked candidate media IDs to visually inspect their actual image contents (max 8 thumbnails inspected per user turn). Use ONLY after search_media returns semantic candidates for specific visual details (objects, clothing, poses, colors, or spatial relations like 'apple on head') when metadata alone cannot confirm which items match.",
    parametersSchema: {
      type: "object",
      properties: {
        mediaIds: {
          type: "array",
          items: { type: "string" },
          description: "Up to 6 top-ranked candidate media IDs to visually inspect",
        },
      },
      required: ["mediaIds"],
    },
  },
];

export function buildToolDefinitions(
  ctx: AssistantToolExecutionContext
): LlmToolDefinition[] {
  const tools = [...READ_TOOLS];
  if (ctx.allowVision) {
    tools.push(...VISION_TOOLS);
  }
  if (canProposeWriteActions(ctx)) {
    tools.push(...PROPOSAL_TOOLS);
  }
  return tools;
}
