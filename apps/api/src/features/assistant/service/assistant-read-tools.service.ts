import {
  DuplicateCheckMode,
  MEDIA_SEARCH_TYPES,
  MEDIA_TOPICS,
  MediaItemRecord,
  MediaQueryInput,
  MediaSearchType,
  MediaTimelineView,
  MediaTopic,
  MediaType,
} from "@repo/contracts";
import { AlbumService } from "../../albums/service/album.service.js";
import { ExploreService } from "../../explore/service/explore.service.js";
import { PeopleService } from "../../people/service/people.service.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { TagService } from "../../tags/service/tag.service.js";
import { loadVisionInspectionAttachments } from "../helper/assistant-prompt.helper.js";
import {
  AssistantToolExecutionContext,
  AssistantToolExecutionOutcome,
  asOptionalBoolean,
  asOptionalNumber,
  asOptionalString,
  asStringArray,
  canProposeWriteActions,
  parseSmartQuery,
  summarizeMediaForLlm,
} from "../helper/assistant-tool-args.helper.js";

export async function executeReadTool(
  name: string,
  args: Record<string, unknown>,
  ctx: AssistantToolExecutionContext
): Promise<AssistantToolExecutionOutcome | null> {
  switch (name) {
    case "search_media": {
      const limit = Math.min(Math.max(asOptionalNumber(args.limit) ?? 18, 1), 30);
      const searchTypeRaw = asOptionalString(args.searchType);
      const searchType: MediaSearchType =
        searchTypeRaw && (MEDIA_SEARCH_TYPES as readonly string[]).includes(searchTypeRaw)
          ? (searchTypeRaw as MediaSearchType)
          : MediaSearchType.CONTEXT;
      const mediaTypeRaw = asOptionalString(args.mediaType);
      const mediaType =
        mediaTypeRaw === MediaType.PHOTO || mediaTypeRaw === MediaType.VIDEO
          ? mediaTypeRaw
          : undefined;

      if (Array.isArray(args.anyOf) && args.anyOf.length > 0) {
        const personId = asOptionalString(args.personId);
        const tagId = asOptionalString(args.tagId);
        const smartRule = parseSmartQuery({
          ...args,
          ...(personId ? { personIds: [personId] } : {}),
          ...(tagId ? { tagIds: [tagId] } : {}),
        });
        if (smartRule?.anyOf && smartRule.anyOf.length > 0) {
          const timeline = await PhotoService.queryBySmartRule(
            ctx.spaceId,
            smartRule,
            { limit }
          );
          const items = timeline.groups.flatMap((g) => g.items).slice(0, limit);
          return {
            llmResultJson: JSON.stringify({
              appliedQuery: { anyOf: smartRule.anyOf },
              totalMatched:
                timeline.totalItems >= 0 ? timeline.totalItems : items.length,
              returnedCount: items.length,
              items: items.map((item) => summarizeMediaForLlm(item, ctx.privacy)),
            }),
            summary: `Found ${items.length} media item(s)`,
            resultCount: items.length,
            matchedMedia: items,
          };
        }
      }

      const rawTopic = asOptionalString(args.topic);
      const topic =
        rawTopic && (MEDIA_TOPICS as readonly string[]).includes(rawTopic)
          ? (rawTopic as MediaTopic)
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
        topic,
      };

      const timeline = await PhotoService.getTimeline(ctx.spaceId, query);
      const items = timeline.groups.flatMap((g) => g.items).slice(0, limit);

      return {
        llmResultJson: JSON.stringify({
          appliedQuery: {
            search: query.search ?? null,
            searchType,
          },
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
      const [highlights, placesRes, gear, tagsRes, peopleRes] = await Promise.all([
        ExploreService.getHighlights(ctx.spaceId),
        ExploreService.listPlaces(ctx.spaceId, { page: 1, limit: 15 }),
        ExploreService.getGear(ctx.spaceId),
        TagService.list(ctx.spaceId, { page: 1, limit: 15 }),
        PeopleService.list(ctx.spaceId, {
          page: 1,
          limit: 15,
          includeHidden: false,
          nonEmpty: true,
        }),
      ]);
      return {
        llmResultJson: JSON.stringify({
          totalPhotos: highlights.totalPhotos,
          totalVideos: highlights.totalVideos,
          totalFavorites: highlights.totalFavorites,
          totalWithOcr: highlights.totalWithOcr,
          totalAlbums: highlights.totalAlbums,
          topPlaces: placesRes.items.map((p) => ({
            label: p.label,
            city: p.city,
            country: p.country,
            count: p.count,
          })),
          gear: {
            cameras: gear.cameras.slice(0, 10),
            lenses: gear.lenses.slice(0, 10),
          },
          topTags: tagsRes.items.map((t) => ({
            id: t.id,
            name: t.name,
            mediaCount: t.mediaCount,
          })),
          topPeople: peopleRes.items.map((p) => ({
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
      const mode: DuplicateCheckMode =
        modeRaw === DuplicateCheckMode.EXACT || modeRaw === DuplicateCheckMode.NEAR
          ? modeRaw
          : DuplicateCheckMode.BOTH;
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
        mode === DuplicateCheckMode.EXACT || mode === DuplicateCheckMode.BOTH
          ? await ExploreService.getDuplicates(ctx.spaceId)
          : null;
      const nearRes =
        mode === DuplicateCheckMode.NEAR || mode === DuplicateCheckMode.BOTH
          ? await ExploreService.getNearDuplicates(ctx.spaceId)
          : null;

      const exactGroups = (exactRes?.groups ?? []).slice(0, limitGroups);
      const nearGroups = (nearRes?.groups ?? []).slice(0, limitGroups);

      const previewMap = new Map<string, MediaItemRecord>();
      for (const group of [...exactGroups, ...nearGroups]) {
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

    case "inspect_media_images": {
      if (!ctx.allowVision) {
        return {
          llmResultJson: JSON.stringify({
            error: "Visual inspection is disabled for this Space or provider.",
          }),
          summary: "Visual inspection disabled",
        };
      }

      const budget = ctx.remainingVisionBudget ?? 6;
      if (budget <= 0) {
        return {
          llmResultJson: JSON.stringify({
            inspectedCount: 0,
            remainingVisionBudget: 0,
            note: "Per-turn visual inspection limit reached. Filter results with set_media_results and execute any remaining requested propose_* tools before replying.",
          }),
          summary: "Visual inspection budget reached",
          resultCount: 0,
        };
      }

      const uniqueIds = Array.from(new Set(asStringArray(args.mediaIds))).slice(
        0,
        Math.min(6, budget)
      );
      if (uniqueIds.length === 0) {
        return {
          llmResultJson: JSON.stringify({ error: "mediaIds is required" }),
          summary: "No media IDs provided",
        };
      }

      const items: MediaItemRecord[] = [];
      for (const mediaId of uniqueIds) {
        try {
          const item = await PhotoService.getById(mediaId, ctx.spaceId);
          items.push(item);
        } catch {
          // Skip missing or out-of-space IDs cleanly
        }
      }

      const loaded = await loadVisionInspectionAttachments(
        items,
        ctx.privacy.maxVisionImageSize
      );

      if (loaded.length === 0) {
        return {
          llmResultJson: JSON.stringify({
            inspectedCount: 0,
            error: "Could not load thumbnail previews for the requested items.",
          }),
          summary: "No thumbnails available",
          resultCount: 0,
        };
      }

      return {
        llmResultJson: JSON.stringify({
          inspectedCount: loaded.length,
          items: loaded.map((entry, idx) => ({
            imageIndex: idx + 1,
            mediaId: entry.item.id,
            filename: entry.item.filename,
            title: entry.item.title,
            takenAt: entry.item.takenAt,
          })),
        }),
        summary: `Loaded ${loaded.length} thumbnail(s) for visual inspection`,
        resultCount: loaded.length,
        visionImages: loaded.map((entry) => entry.attachment),
        visionPromptNote: `[Visual inspection thumbnails attached in order: ${loaded
          .map(
            (entry, idx) =>
              `(${idx + 1}) ${entry.item.filename} [id: ${entry.item.id}]`
          )
          .join(
            ", "
          )}. Inspect each image carefully against the user's request.]`,
      };
    }

    case "set_media_results": {
      const uniqueIds = Array.from(new Set(asStringArray(args.mediaIds))).slice(
        0,
        30
      );
      const items: MediaItemRecord[] = [];
      for (const mediaId of uniqueIds) {
        try {
          const item = await PhotoService.getById(mediaId, ctx.spaceId);
          items.push(item);
        } catch {
          // Skip missing or out-of-space IDs cleanly
        }
      }

      return {
        llmResultJson: JSON.stringify({
          displayedCount: items.length,
          mediaIds: items.map((item) => item.id),
          ...(canProposeWriteActions(ctx)
            ? {
                nextStep:
                  "Verify whether the user's latest message also requested actions (such as favorite, rating, album creation, tags, or trash) and invoke the corresponding propose_* tools before sending your final reply.",
              }
            : {}),
        }),
        summary:
          items.length > 0
            ? `Filtered results to ${items.length} verified item(s)`
            : "Cleared unverified candidate results",
        resultCount: items.length,
        matchedMedia: items,
        clearMatchedMedia: items.length === 0,
      };
    }

    default:
      return null;
  }
}
