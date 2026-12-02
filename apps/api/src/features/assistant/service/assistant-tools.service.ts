import crypto from "node:crypto";
import {
  AlbumType,
  AssistantActionStatus,
  AssistantActionType,
  AssistantPrivacyPolicy,
  AssistantProposedAction,
  MediaItemRecord,
  MediaQueryInput,
  MediaTimelineView,
  MediaType,
  SmartAlbumRule,
  SpaceRole,
} from "@repo/contracts";
import { AlbumService } from "../../albums/service/album.service.js";
import { ExploreService } from "../../explore/service/explore.service.js";
import { PeopleService } from "../../people/service/people.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { TagService } from "../../tags/service/tag.service.js";
import type { LlmToolDefinition } from "../provider/assistant-provider.types.js";

export interface AssistantToolExecutionContext {
  spaceId: string;
  spaceRole: SpaceRole;
  allowActionProposals: boolean;
  privacy: AssistantPrivacyPolicy;
}

export interface AssistantToolExecutionOutcome {
  llmResultJson: string;
  summary: string;
  resultCount?: number;
  matchedMedia?: MediaItemRecord[];
  matchedQuery?: MediaQueryInput;
  proposedAction?: AssistantProposedAction;
}

function canProposeWriteActions(ctx: AssistantToolExecutionContext): boolean {
  return (
    ctx.allowActionProposals &&
    (ctx.spaceRole === SpaceRole.OWNER || ctx.spaceRole === SpaceRole.EDITOR)
  );
}

function summarizeMediaForLlm(
  item: MediaItemRecord,
  privacy: AssistantPrivacyPolicy
): Record<string, unknown> {
  if (!privacy.allowMetadataContext) {
    return {
      id: item.id,
      mediaType: item.mediaType,
      takenAt: item.takenAt,
    };
  }

  return {
    id: item.id,
    filename: item.filename,
    mediaType: item.mediaType,
    takenAt: item.takenAt,
    title: item.title,
    description: item.description,
    isFavorite: item.isFavorite,
    rating: item.rating,
    camera: [item.cameraMake, item.cameraModel].filter(Boolean).join(" ") || null,
    lensModel: item.lensModel,
    focalLength: item.focalLength,
    aperture: item.aperture,
    iso: item.iso,
    location:
      [item.locationCity, item.locationState, item.locationCountry]
        .filter(Boolean)
        .join(", ") || null,
    tags: item.tags?.map((t) => t.name) ?? [],
    people: item.faces?.map((f) => f.personName).filter(Boolean) ?? [],
    ...(privacy.allowOcrContext && item.ocrText
      ? { ocrText: item.ocrText.slice(0, 600) }
      : {}),
  };
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function asOptionalString(val: unknown): string | undefined {
  return typeof val === "string" && val.trim().length > 0
    ? val.trim()
    : undefined;
}

function asOptionalNumber(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) ? val : undefined;
}

function asOptionalBoolean(val: unknown): boolean | undefined {
  return typeof val === "boolean" ? val : undefined;
}

function asStringArray(val: unknown): string[] {
  return Array.isArray(val)
    ? val.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
}

function parseSmartQuery(raw: unknown): SmartAlbumRule | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const rule: SmartAlbumRule = {};

  const search = asOptionalString(obj.search);
  if (search) rule.search = search;
  const searchType = asOptionalString(obj.searchType);
  if (
    searchType === "context" ||
    searchType === "filename" ||
    searchType === "description" ||
    searchType === "path" ||
    searchType === "semantic"
  ) {
    rule.searchType = searchType;
  }
  const favoriteOnly = asOptionalBoolean(obj.favoriteOnly);
  if (favoriteOnly !== undefined) rule.favoriteOnly = favoriteOnly;
  const hasOcr = asOptionalBoolean(obj.hasOcr);
  if (hasOcr !== undefined) rule.hasOcr = hasOcr;
  const minRating = asOptionalNumber(obj.minRating);
  if (minRating !== undefined) rule.minRating = minRating;
  const mediaType = asOptionalString(obj.mediaType);
  if (mediaType === MediaType.PHOTO || mediaType === MediaType.VIDEO) {
    rule.mediaType = mediaType;
  }
  const personIds = asStringArray(obj.personIds);
  if (personIds.length > 0) rule.personIds = personIds;
  const tagIds = asStringArray(obj.tagIds);
  if (tagIds.length > 0) rule.tagIds = tagIds;
  const cameraMake = asOptionalString(obj.cameraMake);
  if (cameraMake) rule.cameraMake = cameraMake;
  const cameraModel = asOptionalString(obj.cameraModel);
  if (cameraModel) rule.cameraModel = cameraModel;
  const lensModel = asOptionalString(obj.lensModel);
  if (lensModel) rule.lensModel = lensModel;
  const locationCountry = asOptionalString(obj.locationCountry);
  if (locationCountry) rule.locationCountry = locationCountry;
  const locationState = asOptionalString(obj.locationState);
  if (locationState) rule.locationState = locationState;
  const locationCity = asOptionalString(obj.locationCity);
  if (locationCity) rule.locationCity = locationCity;
  const dateFrom = asOptionalString(obj.dateFrom);
  if (dateFrom) rule.dateFrom = dateFrom;
  const dateTo = asOptionalString(obj.dateTo);
  if (dateTo) rule.dateTo = dateTo;
  const includeArchived = asOptionalBoolean(obj.includeArchived);
  if (includeArchived !== undefined) rule.includeArchived = includeArchived;

  return Object.keys(rule).length > 0 ? rule : undefined;
}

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

export class AssistantToolsService {
  public static getToolDefinitions(
    ctx: AssistantToolExecutionContext
  ): LlmToolDefinition[] {
    const readTools: LlmToolDefinition[] = [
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

    if (!canProposeWriteActions(ctx)) {
      return readTools;
    }

    const proposalTools: LlmToolDefinition[] = [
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

    return [...readTools, ...proposalTools];
  }

  public static async executeTool(
    name: string,
    rawArgs: string,
    ctx: AssistantToolExecutionContext
  ): Promise<AssistantToolExecutionOutcome> {
    const args = parseArgs(rawArgs);

    switch (name) {
      case "search_media": {
        const limit = Math.min(Math.max(asOptionalNumber(args.limit) ?? 18, 1), 30);
        const searchTypeRaw = asOptionalString(args.searchType);
        const searchType =
          searchTypeRaw === "semantic" ||
          searchTypeRaw === "filename" ||
          searchTypeRaw === "description" ||
          searchTypeRaw === "path"
            ? searchTypeRaw
            : "context";
        const mediaTypeRaw = asOptionalString(args.mediaType);
        const mediaType =
          mediaTypeRaw === MediaType.PHOTO || mediaTypeRaw === MediaType.VIDEO
            ? mediaTypeRaw
            : undefined;

        const query: MediaQueryInput = {
          view: MediaTimelineView.LIBRARY,
          limit,
          search: asOptionalString(args.search),
          searchType,
          mediaType,
          favoriteOnly: asOptionalBoolean(args.favoriteOnly),
          hasOcr: asOptionalBoolean(args.hasOcr),
          minRating: asOptionalNumber(args.minRating),
          cameraMake: asOptionalString(args.cameraMake),
          cameraModel: asOptionalString(args.cameraModel),
          lensModel: asOptionalString(args.lensModel),
          locationCountry: asOptionalString(args.locationCountry),
          locationState: asOptionalString(args.locationState),
          locationCity: asOptionalString(args.locationCity),
          personId: asOptionalString(args.personId),
          tagId: asOptionalString(args.tagId),
          dateFrom: asOptionalString(args.dateFrom),
          dateTo: asOptionalString(args.dateTo),
          topic: asOptionalString(args.topic) as MediaQueryInput["topic"],
        };

        const timeline = await PhotoService.getTimeline(ctx.spaceId, query);
        const items = timeline.groups.flatMap((g) => g.items).slice(0, limit);

        return {
          llmResultJson: JSON.stringify({
            totalMatched: timeline.totalItems >= 0 ? timeline.totalItems : items.length,
            returnedCount: items.length,
            items: items.map((item) => summarizeMediaForLlm(item, ctx.privacy)),
          }),
          summary: `Found ${items.length} media item(s)`,
          resultCount: items.length,
          matchedMedia: items,
          matchedQuery: query,
        };
      }

      case "get_gallery_summary": {
        const summary = await ExploreService.getSummary(ctx.spaceId);
        return {
          llmResultJson: JSON.stringify({
            totalPhotos: summary.totalPhotos,
            totalVideos: summary.totalVideos,
            totalFavorites: summary.totalFavorites,
            totalWithOcr: summary.totalWithOcr,
            totalAlbums: summary.totalAlbums,
            topPlaces: summary.places.slice(0, 15).map((p) => ({
              label: p.label,
              city: p.city,
              country: p.country,
              count: p.count,
            })),
            gear: {
              cameras: summary.gear.cameras.slice(0, 10),
              lenses: summary.gear.lenses.slice(0, 10),
            },
            topTags: summary.topTags.slice(0, 15).map((t) => ({
              id: t.id,
              name: t.name,
              mediaCount: t.mediaCount,
            })),
            topPeople: summary.topPeople.slice(0, 15).map((p) => ({
              id: p.id,
              name: p.name,
              mediaCount: p.mediaCount,
            })),
          }),
          summary: "Loaded Space gallery summary",
        };
      }

      case "list_people": {
        const res = await PeopleService.list(ctx.spaceId, {
          search: asOptionalString(args.search),
          limit: Math.min(Math.max(asOptionalNumber(args.limit) ?? 25, 1), 50),
          nonEmpty: true,
        });
        return {
          llmResultJson: JSON.stringify({
            people: res.items.map((p) => ({
              id: p.id,
              name: p.name,
              mediaCount: p.mediaCount,
            })),
          }),
          summary: `Listed ${res.items.length} person record(s)`,
          resultCount: res.items.length,
        };
      }

      case "list_tags": {
        const res = await TagService.list(ctx.spaceId, {
          search: asOptionalString(args.search),
          limit: Math.min(Math.max(asOptionalNumber(args.limit) ?? 30, 1), 100),
        });
        return {
          llmResultJson: JSON.stringify({
            tags: res.items.map((t) => ({
              id: t.id,
              name: t.name,
              mediaCount: t.mediaCount,
            })),
          }),
          summary: `Listed ${res.items.length} tag(s)`,
          resultCount: res.items.length,
        };
      }

      case "list_albums": {
        const res = await AlbumService.list(ctx.spaceId, {
          search: asOptionalString(args.search),
          limit: Math.min(Math.max(asOptionalNumber(args.limit) ?? 25, 1), 50),
        });
        return {
          llmResultJson: JSON.stringify({
            albums: res.items.map((a) => ({
              id: a.id,
              name: a.name,
              description: a.description,
              albumType: a.albumType,
              coverMediaId: a.coverMediaId,
              itemCount: a.itemCount,
            })),
          }),
          summary: `Listed ${res.items.length} album(s)`,
          resultCount: res.items.length,
        };
      }

      case "get_album_media": {
        const albumId = asOptionalString(args.albumId);
        if (!albumId) {
          return {
            llmResultJson: JSON.stringify({ error: "albumId is required" }),
            summary: "Album not specified",
          };
        }
        const limit = Math.min(Math.max(asOptionalNumber(args.limit) ?? 30, 1), 50);
        const album = await AlbumService.getById(albumId, ctx.spaceId);
        const timeline = await PhotoService.getTimeline(ctx.spaceId, {
          albumId,
          limit,
        });
        const items = timeline.groups.flatMap((g) => g.items).slice(0, limit);
        return {
          llmResultJson: JSON.stringify({
            album: {
              id: album.id,
              name: album.name,
              description: album.description,
              albumType: album.albumType,
              coverMediaId: album.coverMediaId,
              smartQuery: album.smartQuery,
              itemCount: album.itemCount,
            },
            returnedCount: items.length,
            items: items.map((item) => summarizeMediaForLlm(item, ctx.privacy)),
          }),
          summary: `Loaded ${items.length} item(s) from "${album.name}"`,
          resultCount: items.length,
          matchedMedia: items,
          matchedQuery: { albumId, limit },
        };
      }

      case "get_media_details": {
        const mediaId = asOptionalString(args.mediaId);
        if (!mediaId) {
          return {
            llmResultJson: JSON.stringify({ error: "mediaId is required" }),
            summary: "Media item not specified",
          };
        }
        const item = await PhotoService.getById(mediaId, ctx.spaceId);
        return {
          llmResultJson: JSON.stringify(summarizeMediaForLlm(item, ctx.privacy)),
          summary: `Loaded details for ${item.filename}`,
          resultCount: 1,
        };
      }

      case "find_similar_media": {
        const mediaId = asOptionalString(args.mediaId);
        if (!mediaId) {
          return {
            llmResultJson: JSON.stringify({ error: "mediaId is required" }),
            summary: "Media item not specified",
          };
        }
        const limit = Math.min(Math.max(asOptionalNumber(args.limit) ?? 12, 1), 24);
        const query: MediaQueryInput = {
          view: MediaTimelineView.LIBRARY,
          similarToId: mediaId,
          limit,
        };
        const timeline = await PhotoService.getTimeline(ctx.spaceId, query);
        const items = timeline.groups.flatMap((g) => g.items).slice(0, limit);
        return {
          llmResultJson: JSON.stringify({
            referenceMediaId: mediaId,
            returnedCount: items.length,
            items: items.map((item) => summarizeMediaForLlm(item, ctx.privacy)),
          }),
          summary: `Found ${items.length} similar item(s)`,
          resultCount: items.length,
          matchedMedia: items,
          matchedQuery: query,
        };
      }

      case "find_duplicates": {
        const modeRaw = asOptionalString(args.mode);
        const mode =
          modeRaw === "exact" || modeRaw === "near" ? modeRaw : "both";
        const limitGroups = Math.min(
          Math.max(asOptionalNumber(args.limitGroups) ?? 10, 1),
          20
        );

        const formatDupItem = (item: MediaItemRecord) => ({
          ...summarizeMediaForLlm(item, ctx.privacy),
          width: item.width,
          height: item.height,
          sizeBytes: item.sizeBytes,
          directoryPath: item.directoryPath,
        });

        const exactRes =
          mode === "exact" || mode === "both"
            ? await ExploreService.getDuplicates(ctx.spaceId)
            : null;
        const nearRes =
          mode === "near" || mode === "both"
            ? await ExploreService.getNearDuplicates(ctx.spaceId)
            : null;

        const exactGroups = (exactRes?.groups ?? []).slice(0, limitGroups);
        const nearGroups = (nearRes?.groups ?? []).slice(0, limitGroups);

        const previewMap = new Map<string, MediaItemRecord>();
        for (const group of exactGroups) {
          for (const item of group.items) {
            if (!previewMap.has(item.id) && previewMap.size < 24) {
              previewMap.set(item.id, item);
            }
          }
        }
        for (const group of nearGroups) {
          for (const item of group.items) {
            if (!previewMap.has(item.id) && previewMap.size < 24) {
              previewMap.set(item.id, item);
            }
          }
        }

        const totalGroupCount =
          (exactRes?.totalGroups ?? 0) + (nearRes?.totalGroups ?? 0);

        return {
          llmResultJson: JSON.stringify({
            exact: exactRes
              ? {
                  totalGroups: exactRes.totalGroups,
                  totalDuplicateFiles: exactRes.totalDuplicateFiles,
                  totalReclaimableBytes: exactRes.totalReclaimableBytes,
                  groups: exactGroups.map((g) => ({
                    hash: g.hash,
                    count: g.count,
                    sizeBytes: g.sizeBytes,
                    reclaimableBytes: g.reclaimableBytes,
                    items: g.items.map(formatDupItem),
                  })),
                }
              : undefined,
            near: nearRes
              ? {
                  hasEmbeddings: nearRes.hasEmbeddings,
                  totalGroups: nearRes.totalGroups,
                  totalExtraItems: nearRes.totalExtraItems,
                  totalReclaimableBytes: nearRes.totalReclaimableBytes,
                  groups: nearGroups.map((g) => ({
                    id: g.id,
                    kind: g.kind,
                    similarity: g.similarity,
                    count: g.count,
                    reclaimableBytes: g.reclaimableBytes,
                    items: g.items.map(formatDupItem),
                  })),
                }
              : undefined,
          }),
          summary: `Found ${totalGroupCount} duplicate group(s)`,
          resultCount: totalGroupCount,
          matchedMedia: Array.from(previewMap.values()),
        };
      }

      case "propose_create_virtual_album": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const albumName = asOptionalString(args.name);
        const mediaIds = asStringArray(args.mediaIds);
        if (!albumName || mediaIds.length === 0) {
          return {
            llmResultJson: JSON.stringify({
              error: "name and non-empty mediaIds are required",
            }),
            summary: "Invalid album proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.CREATE_VIRTUAL_ALBUM,
          summary: `Create album "${albumName}" with ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.CREATE_VIRTUAL_ALBUM,
            name: albumName,
            description: asOptionalString(args.description),
            mediaIds,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_create_smart_album": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const albumName = asOptionalString(args.name);
        const smartQuery = parseSmartQuery(args.smartQuery);
        if (!albumName || !smartQuery) {
          return {
            llmResultJson: JSON.stringify({
              error: "name and non-empty smartQuery are required",
            }),
            summary: "Invalid smart album proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.CREATE_SMART_ALBUM,
          summary: `Create Smart Album "${albumName}"`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.CREATE_SMART_ALBUM,
            name: albumName,
            description: asOptionalString(args.description),
            smartQuery,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_update_album": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const albumId = asOptionalString(args.albumId);
        if (!albumId) {
          return {
            llmResultJson: JSON.stringify({ error: "albumId is required" }),
            summary: "Album not specified",
          };
        }
        const existing = await AlbumService.getById(albumId, ctx.spaceId);
        if (
          existing.albumType !== AlbumType.VIRTUAL &&
          existing.albumType !== AlbumType.SMART
        ) {
          return {
            llmResultJson: JSON.stringify({
              error:
                "Directory albums cannot be modified directly because they mirror folders on disk.",
            }),
            summary: "Directory album cannot be modified",
          };
        }

        const nextName = asOptionalString(args.name);
        const nextDescription =
          args.description === null
            ? null
            : typeof args.description === "string"
              ? args.description.trim()
              : undefined;
        const nextCoverId =
          args.coverMediaId === null
            ? null
            : asOptionalString(args.coverMediaId);
        const addMediaIds = asStringArray(args.addMediaIds);
        const removeMediaIds = asStringArray(args.removeMediaIds);
        const smartQuery = parseSmartQuery(args.smartQuery);

        if (
          existing.albumType === AlbumType.SMART &&
          (addMediaIds.length > 0 || removeMediaIds.length > 0)
        ) {
          return {
            llmResultJson: JSON.stringify({
              error:
                "Cannot manually add or remove items in a Smart Album; update its smartQuery instead.",
            }),
            summary: "Smart album items cannot be edited manually",
          };
        }

        const changes: string[] = [];
        if (nextName && nextName !== existing.name) {
          changes.push(`rename to "${nextName}"`);
        }
        if (nextDescription !== undefined) {
          changes.push(
            nextDescription ? "update description" : "clear description"
          );
        }
        if (nextCoverId !== undefined) {
          changes.push(nextCoverId ? "update cover" : "clear cover");
        }
        if (addMediaIds.length > 0) {
          changes.push(`add ${addMediaIds.length} item(s)`);
        }
        if (removeMediaIds.length > 0) {
          changes.push(`remove ${removeMediaIds.length} item(s)`);
        }
        if (smartQuery && existing.albumType === AlbumType.SMART) {
          changes.push("update smart filter rule");
        }

        if (changes.length === 0) {
          return {
            llmResultJson: JSON.stringify({
              error: "No album changes specified",
            }),
            summary: "No album changes specified",
          };
        }

        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.UPDATE_ALBUM,
          summary: `Update album "${existing.name}": ${changes.join(", ")}`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.UPDATE_ALBUM,
            albumId,
            ...(nextName ? { name: nextName } : {}),
            ...(nextDescription !== undefined
              ? { description: nextDescription }
              : {}),
            ...(nextCoverId !== undefined ? { coverMediaId: nextCoverId } : {}),
            ...(addMediaIds.length > 0 ? { addMediaIds } : {}),
            ...(removeMediaIds.length > 0 ? { removeMediaIds } : {}),
            ...(smartQuery && existing.albumType === AlbumType.SMART
              ? { smartQuery }
              : {}),
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_delete_album": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const albumId = asOptionalString(args.albumId);
        if (!albumId) {
          return {
            llmResultJson: JSON.stringify({ error: "albumId is required" }),
            summary: "Album not specified",
          };
        }
        const existing = await AlbumService.getById(albumId, ctx.spaceId);
        if (
          existing.albumType !== AlbumType.VIRTUAL &&
          existing.albumType !== AlbumType.SMART
        ) {
          return {
            llmResultJson: JSON.stringify({
              error:
                "Directory albums cannot be deleted directly; manage folders on disk instead.",
            }),
            summary: "Directory album cannot be deleted",
          };
        }

        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.DELETE_ALBUM,
          summary: `Delete ${existing.albumType} album "${existing.name}" (${existing.itemCount} item(s) remain in library)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.DELETE_ALBUM,
            albumId,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_add_tags": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const tagNames = asStringArray(args.tagNames);
        if (mediaIds.length === 0 || tagNames.length === 0) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and tagNames are required",
            }),
            summary: "Invalid tag proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.ADD_TAGS,
          summary: `Add tag(s) [${tagNames.join(", ")}] to ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.ADD_TAGS,
            mediaIds,
            tagNames,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_remove_tags": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const tagIds = asStringArray(args.tagIds);
        if (mediaIds.length === 0 || tagIds.length === 0) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and tagIds are required",
            }),
            summary: "Invalid remove-tags proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.REMOVE_TAGS,
          summary: `Remove ${tagIds.length} tag(s) from ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.REMOVE_TAGS,
            mediaIds,
            tagIds,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_update_media_metadata": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const title =
          typeof args.title === "string" ? args.title.trim() : undefined;
        const description =
          typeof args.description === "string"
            ? args.description.trim()
            : undefined;
        const rawTakenAt = asOptionalString(args.takenAt);
        let takenAt: string | undefined;
        if (rawTakenAt) {
          const parsed = new Date(rawTakenAt);
          if (Number.isNaN(parsed.getTime())) {
            return {
              llmResultJson: JSON.stringify({
                error: "takenAt must be a valid ISO 8601 date-time string",
              }),
              summary: "Invalid capture date",
            };
          }
          takenAt = parsed.toISOString();
        }
        if (
          mediaIds.length === 0 ||
          (title === undefined &&
            description === undefined &&
            takenAt === undefined)
        ) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and at least one of title, description, or takenAt are required",
            }),
            summary: "Invalid metadata proposal",
          };
        }
        const parts: string[] = [];
        if (title !== undefined) parts.push(`title "${title}"`);
        if (description !== undefined) parts.push("description");
        if (takenAt !== undefined) parts.push(`capture date (${takenAt.slice(0, 10)})`);
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.UPDATE_MEDIA_METADATA,
          summary: `Update ${parts.join(", ")} on ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.UPDATE_MEDIA_METADATA,
            mediaIds,
            ...(title !== undefined ? { title } : {}),
            ...(description !== undefined ? { description } : {}),
            ...(takenAt !== undefined ? { takenAt } : {}),
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_tag_people": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const addPersonNames = asStringArray(args.addPersonNames);
        const removePersonIds = asStringArray(args.removePersonIds);
        if (
          mediaIds.length === 0 ||
          (addPersonNames.length === 0 && removePersonIds.length === 0)
        ) {
          return {
            llmResultJson: JSON.stringify({
              error:
                "mediaIds and at least one of addPersonNames or removePersonIds are required",
            }),
            summary: "Invalid people tag proposal",
          };
        }
        const parts: string[] = [];
        if (addPersonNames.length > 0) {
          parts.push(`tag ${addPersonNames.join(", ")}`);
        }
        if (removePersonIds.length > 0) {
          parts.push(`untag ${removePersonIds.length} person(s)`);
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.TAG_PEOPLE,
          summary: `${parts.join(" & ")} on ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.TAG_PEOPLE,
            mediaIds,
            ...(addPersonNames.length > 0 ? { addPersonNames } : {}),
            ...(removePersonIds.length > 0 ? { removePersonIds } : {}),
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_set_favorite": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const isFavorite = asOptionalBoolean(args.isFavorite);
        if (mediaIds.length === 0 || isFavorite === undefined) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and isFavorite are required",
            }),
            summary: "Invalid favorite proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.SET_FAVORITE,
          summary: `${isFavorite ? "Favorite" : "Unfavorite"} ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.SET_FAVORITE,
            mediaIds,
            isFavorite,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_set_rating": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const rawRating = asOptionalNumber(args.rating);
        if (
          mediaIds.length === 0 ||
          rawRating === undefined ||
          rawRating < 0 ||
          rawRating > 5
        ) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and rating (0..5) are required",
            }),
            summary: "Invalid rating proposal",
          };
        }
        const rating = Math.round(rawRating);
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.SET_RATING,
          summary:
            rating === 0
              ? `Clear rating on ${mediaIds.length} item(s)`
              : `Rate ${mediaIds.length} item(s) ${rating} star(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.SET_RATING,
            mediaIds,
            rating,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_archive_media": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const isArchived = asOptionalBoolean(args.isArchived);
        if (mediaIds.length === 0 || isArchived === undefined) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and isArchived are required",
            }),
            summary: "Invalid archive proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.ARCHIVE_MEDIA,
          summary: `${isArchived ? "Archive" : "Unarchive"} ${mediaIds.length} item(s)`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.ARCHIVE_MEDIA,
            mediaIds,
            isArchived,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      case "propose_trash_media": {
        if (!canProposeWriteActions(ctx)) {
          return {
            llmResultJson: JSON.stringify({
              error: "Action proposals are disabled or require Editor role",
            }),
            summary: "Action proposal denied",
          };
        }
        const mediaIds = asStringArray(args.mediaIds);
        const isTrashed = asOptionalBoolean(args.isTrashed);
        if (mediaIds.length === 0 || isTrashed === undefined) {
          return {
            llmResultJson: JSON.stringify({
              error: "mediaIds and isTrashed are required",
            }),
            summary: "Invalid trash proposal",
          };
        }
        const action: AssistantProposedAction = {
          id: crypto.randomUUID(),
          type: AssistantActionType.TRASH_MEDIA,
          summary: isTrashed
            ? `Move ${mediaIds.length} item(s) to Trash`
            : `Restore ${mediaIds.length} item(s) from Trash`,
          status: AssistantActionStatus.PENDING,
          payload: {
            type: AssistantActionType.TRASH_MEDIA,
            mediaIds,
            isTrashed,
          },
        };
        return {
          llmResultJson: JSON.stringify({
            proposed: true,
            actionId: action.id,
            summary: action.summary,
          }),
          summary: action.summary,
          proposedAction: action,
        };
      }

      default:
        return {
          llmResultJson: JSON.stringify({ error: `Unknown tool: ${name}` }),
          summary: "Unsupported action",
        };
    }
  }
}
