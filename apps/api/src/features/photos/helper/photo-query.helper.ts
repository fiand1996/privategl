import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import {
  MediaItemRecord,
  MediaQueryInput,
  MediaSearchType,
  MediaTimelineView,
  MediaTopic,
  MediaType,
  SmartAlbumRule,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { mediaEmbeddings } from "../../ml/schema/ml.schema.js";
import { MlClientService, MlOfflineError } from "../../ml/service/ml-client.service.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import { mediaFaces } from "../../people/schema/people.schema.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import { mediaTags } from "../../tags/schema/tag.schema.js";
import {
  activeMediaCondition,
  MediaItemDbRecord,
  mediaItems,
} from "../schema/photo.schema.js";
import { SearchIndexService } from "../service/search-index.service.js";

/**
 * Explicit column projection excluding metadataJson to avoid reading large raw EXIF/probe blobs
 * across timeline, folder browse, and duplicate list queries.
 */
export const PHOTO_LIST_COLUMNS = {
  id: mediaItems.id,
  spaceId: mediaItems.spaceId,
  libraryId: mediaItems.libraryId,
  directoryPath: mediaItems.directoryPath,
  filename: mediaItems.filename,
  relativePath: mediaItems.relativePath,
  absolutePath: mediaItems.absolutePath,
  mediaType: mediaItems.mediaType,
  mimeType: mediaItems.mimeType,
  sizeBytes: mediaItems.sizeBytes,
  width: mediaItems.width,
  height: mediaItems.height,
  aspectRatio: mediaItems.aspectRatio,
  durationSeconds: mediaItems.durationSeconds,
  takenAt: mediaItems.takenAt,
  fileCreatedAt: mediaItems.fileCreatedAt,
  fileModifiedAt: mediaItems.fileModifiedAt,
  hash: mediaItems.hash,
  isFavorite: mediaItems.isFavorite,
  rating: mediaItems.rating,
  title: mediaItems.title,
  description: mediaItems.description,
  latitude: mediaItems.latitude,
  longitude: mediaItems.longitude,
  locationCity: mediaItems.locationCity,
  locationState: mediaItems.locationState,
  locationCountry: mediaItems.locationCountry,
  locationCountryCode: mediaItems.locationCountryCode,
  locationName: mediaItems.locationName,
  cameraMake: mediaItems.cameraMake,
  cameraModel: mediaItems.cameraModel,
  lensModel: mediaItems.lensModel,
  focalLength: mediaItems.focalLength,
  aperture: mediaItems.aperture,
  iso: mediaItems.iso,
  shutterSpeed: mediaItems.shutterSpeed,
  orientation: mediaItems.orientation,
  hasThumbnail: mediaItems.hasThumbnail,
  isAnimated: mediaItems.isAnimated,
  isSphere360: mediaItems.isSphere360,
  isArchived: mediaItems.isArchived,
  trashedAt: mediaItems.trashedAt,
  createdAt: mediaItems.createdAt,
  updatedAt: mediaItems.updatedAt,
};

export type MediaItemListRow = Omit<
  MediaItemDbRecord,
  | "metadataJson"
  | "perceptualHash"
  | "mlFacesScannedAt"
  | "mlOcrScannedAt"
  | "mlIllustrationTaggedAt"
  | "mlAutoTaggedAt"
  | "ocrText"
> & { ocrText?: string | null };

export function formatMediaItem(row: MediaItemListRow): MediaItemRecord {
  return {
    id: row.id,
    libraryId: row.libraryId,
    directoryPath: row.directoryPath,
    filename: row.filename,
    relativePath: row.relativePath,
    absolutePath: row.absolutePath,
    mediaType: row.mediaType as MediaType,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    aspectRatio: row.aspectRatio,
    durationSeconds: row.durationSeconds,
    takenAt: row.takenAt ? row.takenAt.toISOString() : null,
    fileCreatedAt: row.fileCreatedAt.toISOString(),
    fileModifiedAt: row.fileModifiedAt.toISOString(),
    hash: row.hash,
    isFavorite: Boolean(row.isFavorite),
    rating: row.rating,
    title: row.title,
    description: row.description,
    ocrText: row.ocrText ?? null,
    latitude: row.latitude,
    longitude: row.longitude,
    locationCity: row.locationCity ?? null,
    locationState: row.locationState ?? null,
    locationCountry: row.locationCountry ?? null,
    locationCountryCode: row.locationCountryCode ?? null,
    locationName: row.locationName ?? null,
    cameraMake: row.cameraMake,
    cameraModel: row.cameraModel,
    lensModel: row.lensModel,
    focalLength: row.focalLength,
    aperture: row.aperture,
    iso: row.iso,
    shutterSpeed: row.shutterSpeed,
    orientation: row.orientation,
    hasThumbnail: Boolean(row.hasThumbnail),
    isAnimated: Boolean(row.isAnimated),
    isSphere360: Boolean(row.isSphere360),
    isArchived: Boolean(row.isArchived),
    trashedAt: row.trashedAt ? row.trashedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function buildViewConditions(
  spaceId: string,
  view: MediaTimelineView = MediaTimelineView.LIBRARY
): (SQLWrapper | undefined)[] {
  const conditions: (SQLWrapper | undefined)[] = [
    eq(mediaItems.spaceId, spaceId),
  ];
  if (view === MediaTimelineView.ARCHIVE) {
    conditions.push(eq(mediaItems.isArchived, true), isNull(mediaItems.trashedAt));
  } else if (view === MediaTimelineView.TRASH) {
    conditions.push(isNotNull(mediaItems.trashedAt));
  } else {
    conditions.push(activeMediaCondition());
  }
  return conditions;
}

export function parseSmartRule(
  rawJson: string | null | undefined
): SmartAlbumRule | null {
  if (!rawJson) return null;
  try {
    const parsed = JSON.parse(rawJson) as SmartAlbumRule;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function expandSmartRuleBranches(rule: SmartAlbumRule): SmartAlbumRule[] {
  if (!rule.anyOf || rule.anyOf.length === 0) {
    return [rule];
  }
  const { anyOf, ...shared } = rule;
  const branches: SmartAlbumRule[] = [];
  for (const branch of anyOf) {
    if (!branch || typeof branch !== "object") continue;
    const merged: SmartAlbumRule = { ...shared, ...branch };
    delete merged.anyOf;
    const hasFilter = Object.values(merged).some((v) =>
      Array.isArray(v) ? v.length > 0 : v !== undefined
    );
    if (hasFilter) {
      branches.push(merged);
    }
  }
  return branches.length > 0 ? branches : [rule];
}

export function buildSmartRuleQuery(rule: SmartAlbumRule): {
  query: MediaQueryInput;
  extraTagIds: string[];
} {
  return {
    query: {
      view: rule.includeArchived
        ? MediaTimelineView.ARCHIVE
        : MediaTimelineView.LIBRARY,
      favoriteOnly: rule.favoriteOnly,
      hasOcr: rule.hasOcr,
      minRating: rule.minRating,
      mediaType: rule.mediaType,
      search: rule.search,
      searchType: rule.searchType,
      personIds: rule.personIds,
      cameraMake: rule.cameraMake,
      cameraModel: rule.cameraModel,
      lensModel: rule.lensModel,
      locationCountry: rule.locationCountry,
      locationState: rule.locationState,
      locationCity: rule.locationCity,
      dateFrom: rule.dateFrom,
      dateTo: rule.dateTo,
    },
    extraTagIds: rule.tagIds ?? [],
  };
}

export function buildFilterConditions(
  spaceId: string,
  query: MediaQueryInput,
  extraTagIds: string[] = [],
  options?: { forceContextSearch?: boolean }
): {
  view: MediaTimelineView;
  conditions: (SQLWrapper | undefined)[];
  targetPersonIds: string[];
  hasNarrowingFilters: boolean;
} {
  const view = query.view || MediaTimelineView.LIBRARY;
  const conditions = buildViewConditions(spaceId, view);

  if (query.favoriteOnly) {
    conditions.push(eq(mediaItems.isFavorite, true));
  }

  if (query.hasOcr) {
    conditions.push(
      sql`${mediaItems.ocrText} IS NOT NULL AND ${mediaItems.ocrText} != ''`
    );
  }

  if (typeof query.rating === "number") {
    conditions.push(eq(mediaItems.rating, query.rating));
  } else if (typeof query.minRating === "number") {
    conditions.push(gte(mediaItems.rating, query.minRating));
  }

  if (query.mediaType) {
    conditions.push(eq(mediaItems.mediaType, query.mediaType));
  }

  if (query.cameraMake) {
    conditions.push(eq(mediaItems.cameraMake, query.cameraMake));
  }

  if (query.cameraModel) {
    conditions.push(eq(mediaItems.cameraModel, query.cameraModel));
  }

  if (query.lensModel) {
    conditions.push(eq(mediaItems.lensModel, query.lensModel));
  }

  if (typeof query.focalLength === "number") {
    conditions.push(eq(mediaItems.focalLength, query.focalLength));
  }

  if (typeof query.aperture === "number") {
    conditions.push(eq(mediaItems.aperture, query.aperture));
  }

  if (typeof query.iso === "number") {
    conditions.push(eq(mediaItems.iso, query.iso));
  }

  if (query.locationCity) {
    conditions.push(eq(mediaItems.locationCity, query.locationCity));
  }

  if (query.locationState) {
    conditions.push(eq(mediaItems.locationState, query.locationState));
  }

  if (query.locationCountry) {
    conditions.push(eq(mediaItems.locationCountry, query.locationCountry));
  }

  if (query.folderPath) {
    const dirCandidates = Array.from(
      new Set([
        query.folderPath,
        query.folderPath.normalize("NFC"),
        query.folderPath.normalize("NFD"),
      ])
    );
    conditions.push(
      dirCandidates.length === 1
        ? eq(mediaItems.directoryPath, dirCandidates[0]!)
        : inArray(mediaItems.directoryPath, dirCandidates)
    );
  }

  if (query.topic) {
    switch (query.topic) {
      case MediaTopic.RAW:
        conditions.push(
          sql`${mediaItems.mimeType} IN ('image/x-adobe-dng','image/x-canon-cr2','image/x-canon-cr3','image/x-nikon-nef','image/x-sony-arw','image/x-panasonic-rw2','image/x-olympus-orf','image/x-pentax-pef','image/x-fuji-raf')`
        );
        break;
      case MediaTopic.PANORAMAS:
        conditions.push(sql`${mediaItems.aspectRatio} >= 2.0`);
        break;
      case MediaTopic.SPHERE_360:
        conditions.push(eq(mediaItems.isSphere360, true));
        break;
      case MediaTopic.VERTICAL:
      case MediaTopic.PORTRAITS:
        conditions.push(
          sql`${mediaItems.aspectRatio} <= 0.85 AND ${mediaItems.mediaType} = 'photo'`
        );
        break;
      case MediaTopic.GEOTAGGED:
        conditions.push(
          sql`${mediaItems.latitude} IS NOT NULL AND ${mediaItems.longitude} IS NOT NULL`
        );
        break;
      case MediaTopic.LONG_EXPOSURE:
        conditions.push(
          sql`${mediaItems.shutterSpeed} IS NOT NULL AND ${mediaItems.shutterSpeed} NOT LIKE '%/%' AND CAST(${mediaItems.shutterSpeed} AS REAL) >= 1.0`
        );
        break;
      case MediaTopic.NIGHT:
        conditions.push(sql`${mediaItems.iso} >= 3200`);
        break;
      case MediaTopic.VIDEOS:
        conditions.push(eq(mediaItems.mediaType, MediaType.VIDEO));
        break;
    }
  }

  const shouldApplySqlSearch =
    query.search &&
    query.search.trim() &&
    (query.searchType !== MediaSearchType.SEMANTIC || options?.forceContextSearch);

  if (shouldApplySqlSearch) {
    const trimmedSearch = query.search!.trim();
    const mode =
      query.searchType === MediaSearchType.SEMANTIC
        ? MediaSearchType.CONTEXT
        : query.searchType || MediaSearchType.CONTEXT;
    const ftsExpr = SearchIndexService.buildFtsQuery(trimmedSearch, mode);

    if (ftsExpr) {
      SearchIndexService.ensureFtsSchema();
      conditions.push(SearchIndexService.buildMatchSqlCondition(spaceId, ftsExpr));
    } else {
      const term = `%${trimmedSearch}%`;
      if (mode === MediaSearchType.FILENAME) {
        conditions.push(sql`${mediaItems.filename} LIKE ${term}`);
      } else if (mode === MediaSearchType.DESCRIPTION) {
        conditions.push(
          sql`(${mediaItems.description} LIKE ${term} OR ${mediaItems.title} LIKE ${term})`
        );
      } else if (mode === MediaSearchType.PATH) {
        conditions.push(
          sql`(${mediaItems.relativePath} LIKE ${term} OR ${mediaItems.directoryPath} LIKE ${term} OR ${mediaItems.absolutePath} LIKE ${term})`
        );
      } else {
        conditions.push(
          sql`(${mediaItems.filename} LIKE ${term} OR ${mediaItems.title} LIKE ${term} OR ${mediaItems.description} LIKE ${term} OR ${mediaItems.ocrText} LIKE ${term} OR ${mediaItems.relativePath} LIKE ${term})`
        );
      }
    }
  }

  if (query.dateFrom) {
    const fromStr = /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom.trim())
      ? `${query.dateFrom.trim()}T00:00:00.000`
      : query.dateFrom.trim();
    const fromDate = new Date(fromStr);
    if (!Number.isNaN(fromDate.getTime())) {
      conditions.push(gte(mediaItems.takenAt, fromDate));
    }
  }

  if (query.dateTo) {
    const toStr = /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo.trim())
      ? `${query.dateTo.trim()}T23:59:59.999`
      : query.dateTo.trim();
    const toDate = new Date(toStr);
    if (!Number.isNaN(toDate.getTime())) {
      conditions.push(lte(mediaItems.takenAt, toDate));
    }
  }

  if (
    typeof query.north === "number" &&
    typeof query.south === "number" &&
    typeof query.east === "number" &&
    typeof query.west === "number"
  ) {
    conditions.push(
      isNotNull(mediaItems.latitude),
      isNotNull(mediaItems.longitude),
      gte(mediaItems.latitude, query.south),
      lte(mediaItems.latitude, query.north)
    );
    if (query.west <= query.east) {
      conditions.push(
        gte(mediaItems.longitude, query.west),
        lte(mediaItems.longitude, query.east)
      );
    } else {
      conditions.push(
        or(gte(mediaItems.longitude, query.west), lte(mediaItems.longitude, query.east))
      );
    }
  }

  const targetTagIds = Array.from(
    new Set([...(query.tagId ? [query.tagId] : []), ...extraTagIds])
  ).filter(Boolean);

  if (targetTagIds.length > 0) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${mediaTags} WHERE ${mediaTags.mediaId} = ${mediaItems.id} AND ${mediaTags.tagId} IN (${sql.join(
        targetTagIds.map((id) => sql`${id}`),
        sql`, `
      )}))`
    );
  }

  const targetPersonIds = Array.from(
    new Set([
      ...(query.personId ? [query.personId] : []),
      ...(query.personIds ?? []),
    ])
  ).filter(Boolean);

  if (targetPersonIds.length > 0) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${mediaFaces} WHERE ${mediaFaces.mediaId} = ${mediaItems.id} AND ${mediaFaces.personId} IN (${sql.join(
        targetPersonIds.map((id) => sql`${id}`),
        sql`, `
      )}))`
    );
  }

  const hasNarrowingFilters = Boolean(
    query.favoriteOnly ||
      query.hasOcr ||
      typeof query.rating === "number" ||
      typeof query.minRating === "number" ||
      query.mediaType ||
      query.cameraMake ||
      query.cameraModel ||
      query.lensModel ||
      typeof query.focalLength === "number" ||
      typeof query.aperture === "number" ||
      typeof query.iso === "number" ||
      query.locationCity ||
      query.locationState ||
      query.locationCountry ||
      query.folderPath ||
      query.topic ||
      query.dateFrom ||
      query.dateTo ||
      typeof query.north === "number" ||
      targetTagIds.length > 0 ||
      targetPersonIds.length > 0
  );

  return { view, conditions, targetPersonIds, hasNarrowingFilters };
}

export async function resolveHybridSemanticMatches(
  spaceId: string,
  searchQuery: string,
  conditions: (SQLWrapper | undefined)[],
  hasNarrowingFilters: boolean,
  gracefulDegrade: boolean
): Promise<{ mediaId: string; score: number }[] | null> {
  const settings = await SettingsService.getSettings();
  if (!settings.mlEnabled) {
    if (gracefulDegrade) return null;
    throw new ServiceUnavailableError("ML Engine is disabled in Server Settings");
  }

  const spaceRow = db
    .select({ mlEnableSemantic: spaces.mlEnableSemantic })
    .from(spaces)
    .where(eq(spaces.id, spaceId))
    .get();

  if (!spaceRow?.mlEnableSemantic) {
    if (gracefulDegrade) return null;
    throw new BadRequestError("Semantic search is disabled for the active Space");
  }

  let allowedIds: Set<string> | undefined;
  if (hasNarrowingFilters) {
    const rows = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(...conditions))
      .all();
    allowedIds = new Set(rows.map((r) => r.id));
    if (allowedIds.size === 0) return [];
  }

  const trimmedSemanticQuery = searchQuery.trim();
  const preferredModel =
    db
      .select({ model: mediaEmbeddings.model })
      .from(mediaEmbeddings)
      .innerJoin(mediaItems, eq(mediaEmbeddings.mediaId, mediaItems.id))
      .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
      .groupBy(mediaEmbeddings.model)
      .orderBy(sql`count(*) DESC`)
      .limit(1)
      .get()?.model ?? null;
  let embed;
  try {
    embed = await MlClientService.embedText(trimmedSemanticQuery, {
      preferredModel,
    });
  } catch (err) {
    if (gracefulDegrade) return null;
    if (err instanceof MlOfflineError) {
      throw new ServiceUnavailableError("ML service is offline");
    }
    throw err;
  }

  const vectorMatches = VectorSearchService.searchByVector(spaceId, embed.vector, {
    model: embed.model,
    limit: hasNarrowingFilters ? 800 : 300,
    allowedIds,
  });

  const ftsExpr = SearchIndexService.buildFtsQuery(trimmedSemanticQuery, "context");
  const rawFtsIds = ftsExpr
    ? SearchIndexService.findMatchingMediaIds(spaceId, ftsExpr, 250)
    : [];
  const ftsIds = allowedIds
    ? rawFtsIds.filter((id) => allowedIds.has(id))
    : rawFtsIds;
  const ftsSet = new Set(ftsIds);

  let matches = vectorMatches;
  if (ftsSet.size > 0) {
    const seen = new Set<string>();
    matches = vectorMatches.map((m) => {
      seen.add(m.mediaId);
      return ftsSet.has(m.mediaId)
        ? { mediaId: m.mediaId, score: m.score * 1.15 + 0.025 }
        : m;
    });
    for (const ftsId of ftsIds) {
      if (!seen.has(ftsId)) {
        matches.push({ mediaId: ftsId, score: 0.02 });
      }
    }
    matches.sort((a, b) => b.score - a.score);
  }

  return matches;
}
