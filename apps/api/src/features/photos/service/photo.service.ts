import { unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { db } from "../../../common/db/index.js";
import {
  activeMediaCondition,
  mediaItems,
  MediaItemDbRecord,
  NewMediaItemDbRecord,
} from "../schema/photo.schema.js";
import { libraries } from "../../libraries/schema/library.schema.js";
import { tags, mediaTags } from "../../tags/schema/tag.schema.js";
import { people, mediaFaces } from "../../people/schema/people.schema.js";
import { albums, albumMedia } from "../../albums/schema/album.schema.js";
import { ThumbnailService } from "./thumbnail.service.js";
import { VideoTranscodeService } from "./video-transcode.service.js";
import { SearchIndexService } from "./search-index.service.js";
import { spaces } from "../../spaces/schema/space.schema.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { MlClientService, MlOfflineError } from "../../ml/service/ml-client.service.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import {
  MediaItemRecord,
  MediaTimelineGroup,
  MediaTimelineResponse,
  MediaQueryInput,
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MapBounds,
  MapClusterItem,
  MapClustersResponse,
  BulkUpdateMediaInput,
  SingleUpdateMediaInput,
  DeleteMediaResult,
  MediaType,
  MediaTimelineView,
  AlbumType,
  SmartAlbumRule,
  DetectionSource,
  SseEventType,
  MediaUpdatedReason,
  type MediaUpdatedSseData,
  type MediaDeletedSseData,
} from "@repo/contracts";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("PhotoService");

export class PhotoService {
  /**
   * Explicit column projection excluding metadataJson to avoid reading large raw EXIF/probe blobs
   * across timeline, folder browse, and duplicate list queries.
   */
  public static readonly LIST_COLUMNS = {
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
    isArchived: mediaItems.isArchived,
    trashedAt: mediaItems.trashedAt,
    createdAt: mediaItems.createdAt,
    updatedAt: mediaItems.updatedAt,
  };

  public static formatMediaItem(
    row: Omit<
      MediaItemDbRecord,
      | "metadataJson"
      | "mlFacesScannedAt"
      | "mlOcrScannedAt"
      | "mlIllustrationTaggedAt"
      | "mlAutoTaggedAt"
      | "ocrText"
    > & { ocrText?: string | null }
  ): MediaItemRecord {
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
      isArchived: Boolean(row.isArchived),
      trashedAt: row.trashedAt ? row.trashedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  public static async getGearFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaGearFilterOptionsResponse> {
    const view = query.view || MediaTimelineView.LIBRARY;
    const conditions: (ReturnType<typeof eq> | ReturnType<typeof activeMediaCondition>)[] = [
      eq(mediaItems.spaceId, spaceId),
    ];

    if (view === MediaTimelineView.ARCHIVE) {
      conditions.push(eq(mediaItems.isArchived, true), isNull(mediaItems.trashedAt));
    } else if (view === MediaTimelineView.TRASH) {
      conditions.push(isNotNull(mediaItems.trashedAt));
    } else {
      conditions.push(activeMediaCondition());
    }

    if (query.favoriteOnly) {
      conditions.push(eq(mediaItems.isFavorite, true));
    }

    conditions.push(
      sql`((${mediaItems.cameraMake} IS NOT NULL AND ${mediaItems.cameraMake} != '') OR (${mediaItems.cameraModel} IS NOT NULL AND ${mediaItems.cameraModel} != '') OR (${mediaItems.lensModel} IS NOT NULL AND ${mediaItems.lensModel} != ''))`
    );

    const rows = db
      .select({
        make: mediaItems.cameraMake,
        model: mediaItems.cameraModel,
        lens: mediaItems.lensModel,
        count: sql<number>`count(*)`,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .groupBy(mediaItems.cameraMake, mediaItems.cameraModel, mediaItems.lensModel)
      .orderBy(desc(sql`count(*)`))
      .all();

    const makeSet = new Set<string>();
    const modelSet = new Set<string>();
    const lensSet = new Set<string>();

    const combinations = rows.map((row) => {
      const make = row.make?.trim() || null;
      const model = row.model?.trim() || null;
      const lens = row.lens?.trim() || null;
      if (make) makeSet.add(make);
      if (model) modelSet.add(model);
      if (lens) lensSet.add(lens);
      return { make, model, lens, count: row.count };
    });

    return {
      makes: Array.from(makeSet).sort((a, b) => a.localeCompare(b)),
      models: Array.from(modelSet).sort((a, b) => a.localeCompare(b)),
      lenses: Array.from(lensSet).sort((a, b) => a.localeCompare(b)),
      combinations,
    };
  }

  public static async getLocationFilterOptions(
    spaceId: string,
    query: { view?: MediaTimelineView; favoriteOnly?: boolean } = {}
  ): Promise<MediaLocationFilterOptionsResponse> {
    const view = query.view || MediaTimelineView.LIBRARY;
    const conditions: (ReturnType<typeof eq> | ReturnType<typeof activeMediaCondition>)[] = [
      eq(mediaItems.spaceId, spaceId),
    ];

    if (view === MediaTimelineView.ARCHIVE) {
      conditions.push(eq(mediaItems.isArchived, true), isNull(mediaItems.trashedAt));
    } else if (view === MediaTimelineView.TRASH) {
      conditions.push(isNotNull(mediaItems.trashedAt));
    } else {
      conditions.push(activeMediaCondition());
    }

    if (query.favoriteOnly) {
      conditions.push(eq(mediaItems.isFavorite, true));
    }

    conditions.push(
      sql`((${mediaItems.locationCountry} IS NOT NULL AND ${mediaItems.locationCountry} != '') OR (${mediaItems.locationState} IS NOT NULL AND ${mediaItems.locationState} != '') OR (${mediaItems.locationCity} IS NOT NULL AND ${mediaItems.locationCity} != ''))`
    );

    const rows = db
      .select({
        country: mediaItems.locationCountry,
        state: mediaItems.locationState,
        city: mediaItems.locationCity,
        count: sql<number>`count(*)`,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .groupBy(mediaItems.locationCountry, mediaItems.locationState, mediaItems.locationCity)
      .orderBy(desc(sql`count(*)`))
      .all();

    const countrySet = new Set<string>();
    const stateSet = new Set<string>();
    const citySet = new Set<string>();

    const combinations = rows.map((row) => {
      const country = row.country?.trim() || null;
      const state = row.state?.trim() || null;
      const city = row.city?.trim() || null;
      if (country) countrySet.add(country);
      if (state) stateSet.add(state);
      if (city) citySet.add(city);
      return { country, state, city, count: row.count };
    });

    return {
      countries: Array.from(countrySet).sort((a, b) => a.localeCompare(b)),
      states: Array.from(stateSet).sort((a, b) => a.localeCompare(b)),
      cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
      combinations,
    };
  }

  public static async getMapClusters(
    spaceId: string,
    query: {
      zoom?: number;
      north?: number;
      south?: number;
      east?: number;
      west?: number;
    } = {}
  ): Promise<MapClustersResponse> {
    const zoom = Math.max(1, Math.min(18, Math.round(query.zoom ?? 3)));
    const baseConditions = [
      eq(mediaItems.spaceId, spaceId),
      activeMediaCondition(),
      isNotNull(mediaItems.latitude),
      isNotNull(mediaItems.longitude),
    ];

    const hasViewport =
      typeof query.north === "number" &&
      typeof query.south === "number" &&
      typeof query.east === "number" &&
      typeof query.west === "number";

    let totalGeotagged = 0;
    let overallBounds: MapBounds | null = null;

    if (!hasViewport) {
      // Overall geo summary & bounds for active Space (skipped when viewport bounds are supplied)
      const geoSummary = db
        .select({
          totalGeotagged: sql<number>`count(*)`,
          north: sql<number>`max(${mediaItems.latitude})`,
          south: sql<number>`min(${mediaItems.latitude})`,
          east: sql<number>`max(${mediaItems.longitude})`,
          west: sql<number>`min(${mediaItems.longitude})`,
        })
        .from(mediaItems)
        .where(and(...baseConditions))
        .get();

      totalGeotagged = geoSummary?.totalGeotagged ?? 0;
      if (
        totalGeotagged === 0 ||
        geoSummary?.north == null ||
        geoSummary?.south == null ||
        geoSummary?.east == null ||
        geoSummary?.west == null
      ) {
        return { clusters: [], totalGeotagged: 0, bounds: null };
      }

      overallBounds = {
        north: geoSummary.north,
        south: geoSummary.south,
        east: geoSummary.east,
        west: geoSummary.west,
      };
    }

    const viewportConditions = [...baseConditions];
    if (hasViewport) {
      viewportConditions.push(
        gte(mediaItems.latitude, query.south!),
        lte(mediaItems.latitude, query.north!)
      );
      if (query.west! <= query.east!) {
        viewportConditions.push(
          gte(mediaItems.longitude, query.west!),
          lte(mediaItems.longitude, query.east!)
        );
      } else {
        viewportConditions.push(
          or(gte(mediaItems.longitude, query.west!), lte(mediaItems.longitude, query.east!))
        );
      }
    }

    const rows = db
      .select({
        id: mediaItems.id,
        latitude: mediaItems.latitude,
        longitude: mediaItems.longitude,
        ts: sql<number>`COALESCE(${mediaItems.takenAt}, ${mediaItems.createdAt})`.as("ts"),
      })
      .from(mediaItems)
      .where(and(...viewportConditions))
      .all();

    if (hasViewport) {
      totalGeotagged = rows.length;
    }

    // Cluster points using Web Mercator pixel grid cells (64px cell size per zoom level)
    const TILE_SIZE = 256;
    const CELL_PX = 64;
    const worldPxSize = TILE_SIZE * Math.pow(2, zoom);

    interface Bucket {
      clusterId: string;
      sumLat: number;
      sumLng: number;
      count: number;
      coverMediaId: string;
      latestTs: number;
      minLat: number;
      maxLat: number;
      minLng: number;
      maxLng: number;
    }

    const buckets = new Map<string, Bucket>();

    for (const row of rows) {
      if (typeof row.latitude !== "number" || typeof row.longitude !== "number") continue;
      const lat = row.latitude;
      const lng = row.longitude;
      const rowTs = typeof row.ts === "number" ? row.ts : 0;
      const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const latRad = (clampedLat * Math.PI) / 180;
      const worldX = ((lng + 180) / 360) * worldPxSize;
      const worldY =
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
        worldPxSize;

      const cellX = Math.floor(worldX / CELL_PX);
      const cellY = Math.floor(worldY / CELL_PX);
      const key = `${zoom}:${cellX}:${cellY}`;

      const existing = buckets.get(key);
      if (!existing) {
        buckets.set(key, {
          clusterId: key,
          sumLat: lat,
          sumLng: lng,
          count: 1,
          coverMediaId: row.id,
          latestTs: rowTs,
          minLat: lat,
          maxLat: lat,
          minLng: lng,
          maxLng: lng,
        });
      } else {
        existing.sumLat += lat;
        existing.sumLng += lng;
        existing.count += 1;
        if (rowTs > existing.latestTs) {
          existing.latestTs = rowTs;
          existing.coverMediaId = row.id;
        }
        if (lat < existing.minLat) existing.minLat = lat;
        if (lat > existing.maxLat) existing.maxLat = lat;
        if (lng < existing.minLng) existing.minLng = lng;
        if (lng > existing.maxLng) existing.maxLng = lng;
      }
    }

    const BOUND_EPSILON = 0.00001;
    const clusters: MapClusterItem[] = Array.from(buckets.values()).map((b) => ({
      clusterId: b.clusterId,
      latitude: b.sumLat / b.count,
      longitude: b.sumLng / b.count,
      count: b.count,
      coverMediaId: b.coverMediaId,
      mediaId: b.count === 1 ? b.coverMediaId : null,
      bounds: {
        north: Math.min(90, b.maxLat + BOUND_EPSILON),
        south: Math.max(-90, b.minLat - BOUND_EPSILON),
        east: Math.min(180, b.maxLng + BOUND_EPSILON),
        west: Math.max(-180, b.minLng - BOUND_EPSILON),
      },
    }));

    return {
      clusters,
      totalGeotagged,
      bounds: overallBounds,
    };
  }

  public static parseSmartRule(rawJson: string | null | undefined): SmartAlbumRule | null {
    if (!rawJson) return null;
    try {
      const parsed = JSON.parse(rawJson) as SmartAlbumRule;
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      return null;
    }
  }

  private static buildSmartRuleQuery(rule: SmartAlbumRule): {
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

  private static buildFilterConditions(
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
      let decodedFolderPath = query.folderPath;
      try {
        decodedFolderPath = decodeURIComponent(decodedFolderPath);
      } catch {}
      conditions.push(eq(mediaItems.directoryPath, decodedFolderPath.normalize("NFC")));
    }

    if (query.topic) {
      switch (query.topic) {
        case "raw":
          conditions.push(
            sql`${mediaItems.mimeType} IN ('image/x-adobe-dng','image/x-canon-cr2','image/x-canon-cr3','image/x-nikon-nef','image/x-sony-arw','image/x-panasonic-rw2','image/x-olympus-orf','image/x-pentax-pef','image/x-fuji-raf')`
          );
          break;
        case "panoramas":
          conditions.push(sql`${mediaItems.aspectRatio} >= 2.0`);
          break;
        case "vertical":
        case "portraits":
          conditions.push(
            sql`${mediaItems.aspectRatio} <= 0.85 AND ${mediaItems.mediaType} = 'photo'`
          );
          break;
        case "geotagged":
          conditions.push(
            sql`${mediaItems.latitude} IS NOT NULL AND ${mediaItems.longitude} IS NOT NULL`
          );
          break;
        case "long-exposure":
          conditions.push(
            sql`${mediaItems.shutterSpeed} IS NOT NULL AND ${mediaItems.shutterSpeed} NOT LIKE '%/%' AND CAST(${mediaItems.shutterSpeed} AS REAL) >= 1.0`
          );
          break;
        case "night":
          conditions.push(sql`${mediaItems.iso} >= 3200`);
          break;
        case "videos":
          conditions.push(eq(mediaItems.mediaType, MediaType.VIDEO));
          break;
      }
    }

    const shouldApplySqlSearch =
      query.search &&
      query.search.trim() &&
      (query.searchType !== "semantic" || options?.forceContextSearch);

    if (shouldApplySqlSearch) {
      const trimmedSearch = query.search!.trim();
      const mode =
        query.searchType === "semantic" ? "context" : query.searchType || "context";
      const ftsExpr = SearchIndexService.buildFtsQuery(trimmedSearch, mode);

      if (ftsExpr) {
        SearchIndexService.ensureFtsSchema();
        conditions.push(SearchIndexService.buildMatchSqlCondition(spaceId, ftsExpr));
      } else {
        const term = `%${trimmedSearch}%`;
        if (mode === "filename") {
          conditions.push(sql`${mediaItems.filename} LIKE ${term}`);
        } else if (mode === "description") {
          conditions.push(
            sql`(${mediaItems.description} LIKE ${term} OR ${mediaItems.title} LIKE ${term})`
          );
        } else if (mode === "path") {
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

  private static async resolveHybridSemanticMatches(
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
    let embed;
    try {
      embed = await MlClientService.embedText(trimmedSemanticQuery);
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

  public static async getSmartAlbumStats(
    spaceId: string,
    smartRule: SmartAlbumRule | null
  ): Promise<{ count: number; fallbackCoverId: string | null }> {
    const { query: ruleQuery, extraTagIds } = smartRule
      ? this.buildSmartRuleQuery(smartRule)
      : { query: {}, extraTagIds: [] };

    if (ruleQuery.searchType === "semantic" && ruleQuery.search?.trim()) {
      const { conditions, hasNarrowingFilters } = this.buildFilterConditions(
        spaceId,
        ruleQuery,
        extraTagIds
      );
      const matches = await this.resolveHybridSemanticMatches(
        spaceId,
        ruleQuery.search,
        conditions,
        hasNarrowingFilters,
        true
      );
      if (matches !== null) {
        return {
          count: matches.length,
          fallbackCoverId: matches[0]?.mediaId || null,
        };
      }
    }

    // Standard SQL count & latest cover (also runs as offline fallback for semantic smart albums)
    const { conditions } = this.buildFilterConditions(
      spaceId,
      ruleQuery,
      extraTagIds,
      { forceContextSearch: true }
    );
    const whereClause = and(...conditions);
    const count =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaItems)
        .where(whereClause)
        .get()?.count || 0;

    if (count === 0) {
      return { count: 0, fallbackCoverId: null };
    }

    const coverRow = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(whereClause)
      .orderBy(desc(mediaItems.takenAt), desc(mediaItems.createdAt), desc(mediaItems.id))
      .limit(1)
      .get();

    return {
      count,
      fallbackCoverId: coverRow?.id || null,
    };
  }

  public static async getSmartAlbumDownloadRows(
    spaceId: string,
    smartRule: SmartAlbumRule | null,
    maxRows = 5000
  ): Promise<{ filename: string; absolutePath: string }[]> {
    const { query: ruleQuery, extraTagIds } = smartRule
      ? this.buildSmartRuleQuery(smartRule)
      : { query: {}, extraTagIds: [] };

    if (ruleQuery.searchType === "semantic" && ruleQuery.search?.trim()) {
      const { conditions, hasNarrowingFilters } = this.buildFilterConditions(
        spaceId,
        ruleQuery,
        extraTagIds
      );
      const matches = await this.resolveHybridSemanticMatches(
        spaceId,
        ruleQuery.search,
        conditions,
        hasNarrowingFilters,
        true
      );
      if (matches !== null) {
        if (matches.length === 0) return [];
        const limitedIds = matches.slice(0, maxRows).map((m) => m.mediaId);
        const rows: { filename: string; absolutePath: string }[] = [];
        for (let i = 0; i < limitedIds.length; i += 450) {
          const chunk = limitedIds.slice(i, i + 450);
          rows.push(
            ...db
              .select({
                filename: mediaItems.filename,
                absolutePath: mediaItems.absolutePath,
              })
              .from(mediaItems)
              .where(and(...conditions, inArray(mediaItems.id, chunk)))
              .all()
          );
        }
        return rows;
      }
    }

    const { conditions } = this.buildFilterConditions(
      spaceId,
      ruleQuery,
      extraTagIds,
      { forceContextSearch: true }
    );
    return db
      .select({
        filename: mediaItems.filename,
        absolutePath: mediaItems.absolutePath,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .orderBy(desc(mediaItems.takenAt), desc(mediaItems.createdAt))
      .limit(maxRows)
      .all();
  }

  public static async getTimeline(
    spaceId: string,
    query: MediaQueryInput = {}
  ): Promise<MediaTimelineResponse> {
    const limit = Math.min(Math.max(query.limit || 50, 10), 200);
    let effectiveQuery: MediaQueryInput = query;
    let extraTagIds: string[] = [];
    let isSmartAlbum = false;
    let albumCondition: SQLWrapper | undefined;
    let albumNarrowing = false;

    if (query.albumId) {
      const album = db
        .select({
          id: albums.id,
          albumType: albums.albumType,
          directoryPath: albums.directoryPath,
          libraryId: albums.libraryId,
          smartQueryJson: albums.smartQueryJson,
        })
        .from(albums)
        .where(and(eq(albums.id, query.albumId), eq(albums.spaceId, spaceId)))
        .get();

      if (!album) {
        return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
      }

      if (album.albumType === AlbumType.SMART) {
        isSmartAlbum = true;
        const smartRule = this.parseSmartRule(album.smartQueryJson);
        if (smartRule) {
          const parsed = this.buildSmartRuleQuery(smartRule);
          extraTagIds = parsed.extraTagIds;
          effectiveQuery = {
            ...parsed.query,
            ...query,
            view: query.view || parsed.query.view,
          };
        }
      } else if (album.albumType === AlbumType.DIRECTORY && album.directoryPath) {
        albumNarrowing = true;
        albumCondition = album.libraryId
          ? and(
              eq(mediaItems.directoryPath, album.directoryPath),
              eq(mediaItems.libraryId, album.libraryId)
            )
          : eq(mediaItems.directoryPath, album.directoryPath);
      } else {
        albumNarrowing = true;
        albumCondition = sql`EXISTS (SELECT 1 FROM ${albumMedia} am WHERE am.album_id = ${album.id} AND am.media_id = ${mediaItems.id})`;
      }
    }

    const built = this.buildFilterConditions(
      spaceId,
      effectiveQuery,
      extraTagIds
    );
    const { view } = built;
    let { conditions, hasNarrowingFilters } = built;
    if (albumCondition) {
      conditions.push(albumCondition);
    }
    if (albumNarrowing) {
      hasNarrowingFilters = true;
    }

    if (effectiveQuery.similarToId) {
      let allowedIds: Set<string> | undefined;
      if (hasNarrowingFilters) {
        const rows = db
          .select({ id: mediaItems.id })
          .from(mediaItems)
          .where(and(...conditions))
          .all();
        allowedIds = new Set(rows.map((r) => r.id));
        if (allowedIds.size === 0) {
          return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
        }
      }
      const matches = VectorSearchService.findSimilarToMedia(
        spaceId,
        effectiveQuery.similarToId,
        hasNarrowingFilters ? 600 : 240,
        allowedIds
      );
      if (matches.length === 0) {
        return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
      }
      return this.executeRankedMatchesQuery(
        conditions,
        matches,
        limit,
        effectiveQuery.cursor,
        "Visually Similar"
      );
    }

    if (
      effectiveQuery.searchType === "semantic" &&
      effectiveQuery.search &&
      effectiveQuery.search.trim()
    ) {
      const matches = await this.resolveHybridSemanticMatches(
        spaceId,
        effectiveQuery.search,
        conditions,
        hasNarrowingFilters,
        isSmartAlbum
      );
      if (matches !== null) {
        if (matches.length === 0) {
          return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
        }
        return this.executeRankedMatchesQuery(
          conditions,
          matches,
          limit,
          effectiveQuery.cursor,
          "Best Visual Matches"
        );
      }

      // Graceful fallback for Smart Albums when ML is disabled or offline: use FTS5 context search
      const fallbackBuilt = this.buildFilterConditions(
        spaceId,
        effectiveQuery,
        extraTagIds,
        { forceContextSearch: true }
      );
      conditions = fallbackBuilt.conditions;
      if (albumCondition) conditions.push(albumCondition);
    }

    return PhotoService.executeTimelineQuery(conditions, {
      limit,
      view,
      cursor: effectiveQuery.cursor,
      dateGrouping: effectiveQuery.dateGrouping,
    });
  }

  public static getRankedMatchesTimeline(
    spaceId: string,
    matches: { mediaId: string; score: number }[],
    limit = 160,
    view: MediaTimelineView = MediaTimelineView.LIBRARY,
    dateLabel = "Visually Similar Region"
  ): MediaTimelineResponse {
    if (matches.length === 0) {
      return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
    }
    const baseConditions: (SQLWrapper | undefined)[] = [
      eq(mediaItems.spaceId, spaceId),
    ];
    if (view === MediaTimelineView.ARCHIVE) {
      baseConditions.push(eq(mediaItems.isArchived, true), isNull(mediaItems.trashedAt));
    } else if (view === MediaTimelineView.TRASH) {
      baseConditions.push(isNotNull(mediaItems.trashedAt));
    } else {
      baseConditions.push(activeMediaCondition());
    }
    return this.executeRankedMatchesQuery(baseConditions, matches, limit, undefined, dateLabel);
  }

  private static executeRankedMatchesQuery(
    baseConditions: (SQLWrapper | undefined)[],
    matches: { mediaId: string; score: number }[],
    limit: number,
    cursor: string | undefined,
    dateLabel: string
  ): MediaTimelineResponse {
    const rankMap = new Map<string, number>();
    const matchIds: string[] = [];
    for (let i = 0; i < matches.length; i++) {
      rankMap.set(matches[i].mediaId, i);
      matchIds.push(matches[i].mediaId);
    }

    const filteredRows: MediaItemDbRecord[] = [];
    for (let i = 0; i < matchIds.length; i += 450) {
      const chunkIds = matchIds.slice(i, i + 450);
      const whereClause = and(...baseConditions, inArray(mediaItems.id, chunkIds));
      const chunkRows = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(whereClause)
        .all() as MediaItemDbRecord[];
      filteredRows.push(...chunkRows);
    }

    filteredRows.sort(
      (a, b) => (rankMap.get(a.id) ?? 999999) - (rankMap.get(b.id) ?? 999999)
    );

    const offset = cursor ? Math.max(0, Number(cursor) || 0) : 0;
    const pageRows = filteredRows.slice(offset, offset + limit);
    const hasMore = offset + pageRows.length < filteredRows.length;
    const nextCursor = hasMore ? String(offset + pageRows.length) : null;

    const items = pageRows.map((row) => this.formatMediaItem(row));

    return {
      groups:
        items.length > 0
          ? [
              {
                dateKey: "visual-matches",
                dateLabel,
                locationLabel: null,
                items,
              },
            ]
          : [],
      nextCursor,
      hasMore,
      totalItems: cursor ? -1 : filteredRows.length,
    };
  }

  /**
   * Executes a cursor-paginated timeline query and groups rows by day, month, or year.
   * Shared by PhotoService.getTimeline and MomentService.getDetail.
   */
  public static async executeTimelineQuery(
    baseConditions: (SQLWrapper | undefined)[],
    options: {
      limit?: number;
      view?: MediaTimelineView;
      cursor?: string;
      dateGrouping?: "day" | "month" | "year";
    } = {}
  ): Promise<MediaTimelineResponse> {
    const limit = Math.min(Math.max(options.limit || 50, 10), 200);
    const view = options.view || MediaTimelineView.LIBRARY;
    const conditions = [...baseConditions];
    const cursorCol = view === MediaTimelineView.TRASH ? mediaItems.trashedAt : mediaItems.takenAt;

    if (options.cursor) {
      const colonIdx = options.cursor.indexOf(":");
      const rawTs = colonIdx >= 0 ? options.cursor.slice(0, colonIdx) : options.cursor;
      const cursorId = colonIdx >= 0 ? options.cursor.slice(colonIdx + 1) : "";
      const cursorDate = new Date(Number(rawTs));
      if (!isNaN(cursorDate.getTime())) {
        if (cursorId) {
          conditions.push(
            or(
              lt(cursorCol, cursorDate),
              and(eq(cursorCol, cursorDate), lt(mediaItems.id, cursorId))
            )
          );
        } else {
          conditions.push(lte(cursorCol, cursorDate));
        }
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Skip expensive full COUNT(*) scan on cursor-paginated subsequent pages
    const totalCount = options.cursor
      ? -1
      : db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(whereClause)
          .get()?.count || 0;

    const rows = db
      .select(PhotoService.LIST_COLUMNS)
      .from(mediaItems)
      .where(whereClause)
      .orderBy(desc(cursorCol), desc(mediaItems.id))
      .limit(limit + 1)
      .all();

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;

    const lastItem = items.length > 0 ? items[items.length - 1] : null;
    const cursorTimestamp =
      view === MediaTimelineView.TRASH ? lastItem?.trashedAt : lastItem?.takenAt;
    const nextCursor =
      hasMore && cursorTimestamp && lastItem
        ? `${cursorTimestamp.getTime()}:${lastItem.id}`
        : null;

    const grouping = options.dateGrouping || "day";
    const groupMap = new Map<string, { label: string; items: MediaItemRecord[] }>();

    for (const row of items) {
      const formatted = this.formatMediaItem(row);
      const date =
        view === MediaTimelineView.TRASH && row.trashedAt
          ? row.trashedAt
          : row.takenAt || row.fileCreatedAt;
      let dateKey: string;
      let dateLabel: string;

      if (grouping === "year") {
        dateKey = String(date.getFullYear());
        dateLabel = dateKey;
      } else if (grouping === "month") {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        dateKey = `${year}-${month}`;
        dateLabel = date.toLocaleDateString("en-US", { month: "long", year: "numeric" });
      } else {
        dateKey = date.toISOString().split("T")[0];
        dateLabel = date.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        });
      }

      if (!groupMap.has(dateKey)) {
        groupMap.set(dateKey, { label: dateLabel, items: [] });
      }
      groupMap.get(dateKey)!.items.push(formatted);
    }

    const groups: MediaTimelineGroup[] = Array.from(groupMap.entries()).map(
      ([dateKey, data]) => {
        let locationLabel: string | null = null;
        if (grouping === "day") {
          const cityCounts = new Map<string, number>();
          for (const item of data.items) {
            if (item.locationCity) {
              cityCounts.set(item.locationCity, (cityCounts.get(item.locationCity) || 0) + 1);
            }
          }
          if (cityCounts.size > 0) {
            const topCities = Array.from(cityCounts.entries())
              .sort((a, b) => b[1] - a[1])
              .slice(0, 2)
              .map(([city]) => city);
            locationLabel = topCities.join(", ");
          }
        }
        return {
          dateKey,
          dateLabel: data.label,
          locationLabel,
          items: data.items,
        };
      }
    );

    return {
      groups,
      nextCursor,
      hasMore,
      totalItems: totalCount,
    };
  }

  public static async getById(id: string, spaceId?: string): Promise<MediaItemRecord> {
    const row = db
      .select()
      .from(mediaItems)
      .where(spaceId ? and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)) : eq(mediaItems.id, id))
      .get();
    if (!row) throw new NotFoundError(`Media item with ID ${id} not found`);

    const item = this.formatMediaItem(row);

    const itemTags = db
      .select({
        id: tags.id,
        name: tags.name,
        color: tags.color,
        createdAt: tags.createdAt,
      })
      .from(tags)
      .innerJoin(mediaTags, eq(tags.id, mediaTags.tagId))
      .where(eq(mediaTags.mediaId, id))
      .all();

    item.tags = itemTags.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      mediaCount: 0,
      createdAt: t.createdAt.toISOString(),
    }));

    const faces = db
      .select({
        id: mediaFaces.id,
        mediaId: mediaFaces.mediaId,
        personId: mediaFaces.personId,
        personName: people.name,
        boundingBox: mediaFaces.boundingBox,
        confidence: mediaFaces.confidence,
        detectionSource: mediaFaces.detectionSource,
        modelName: mediaFaces.modelName,
        createdAt: mediaFaces.createdAt,
      })
      .from(mediaFaces)
      .leftJoin(people, eq(mediaFaces.personId, people.id))
      .where(eq(mediaFaces.mediaId, id))
      .all();

    item.faces = faces.map((f) => ({
      id: f.id,
      mediaId: f.mediaId,
      personId: f.personId,
      personName: f.personName,
      boundingBox: f.boundingBox ? JSON.parse(f.boundingBox) : null,
      confidence: f.confidence,
      detectionSource: f.detectionSource as DetectionSource,
      modelName: f.modelName,
      createdAt: f.createdAt.toISOString(),
    }));

    return item;
  }

  public static async update(
    id: string,
    spaceId: string,
    input: SingleUpdateMediaInput
  ): Promise<MediaItemRecord> {
    await this.getById(id, spaceId);

    const updates: Partial<NewMediaItemDbRecord> = { updatedAt: new Date() };

    if (typeof input.isFavorite === "boolean") {
      updates.isFavorite = input.isFavorite;
    }
    if (typeof input.isArchived === "boolean") {
      updates.isArchived = input.isArchived;
    }
    if (typeof input.isTrashed === "boolean") {
      updates.trashedAt = input.isTrashed ? new Date() : null;
    }
    if (typeof input.rating === "number") {
      updates.rating = Math.max(0, Math.min(5, input.rating));
    }
    if (typeof input.title !== "undefined") {
      updates.title = input.title;
    }
    if (typeof input.description !== "undefined") {
      updates.description = input.description;
    }
    if (input.takenAt) {
      updates.takenAt = new Date(input.takenAt);
    }

    db.transaction((tx) => {
      tx.update(mediaItems)
        .set(updates)
        .where(and(eq(mediaItems.id, id), eq(mediaItems.spaceId, spaceId)))
        .run();

      if (Array.isArray(input.tagIds)) {
        tx.delete(mediaTags).where(eq(mediaTags.mediaId, id)).run();
        if (input.tagIds.length > 0) {
          const validTagIds = tx
            .select({ id: tags.id })
            .from(tags)
            .where(and(eq(tags.spaceId, spaceId), inArray(tags.id, input.tagIds)))
            .all()
            .map((t) => t.id);
          for (const tagId of validTagIds) {
            tx.insert(mediaTags).values({ mediaId: id, tagId }).run();
          }
        }
      }
    });

    const updatedReasons: MediaUpdatedReason[] = [];
    if (input.takenAt) updatedReasons.push(MediaUpdatedReason.TAKEN_AT);
    if (typeof input.title !== "undefined" || typeof input.description !== "undefined") {
      updatedReasons.push(MediaUpdatedReason.METADATA);
    }
    if (typeof input.isFavorite === "boolean") updatedReasons.push(MediaUpdatedReason.FAVORITE);
    if (typeof input.isArchived === "boolean") updatedReasons.push(MediaUpdatedReason.ARCHIVE);
    if (typeof input.isTrashed === "boolean") updatedReasons.push(MediaUpdatedReason.TRASH);
    if (typeof input.rating === "number") updatedReasons.push(MediaUpdatedReason.RATING);
    if (Array.isArray(input.tagIds)) updatedReasons.push(MediaUpdatedReason.TAGS);

    if (updatedReasons.length > 0) {
      sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
        spaceId,
        id,
        mediaIds: [id],
        reasons: updatedReasons,
      });
    }
    if (Array.isArray(input.tagIds)) {
      sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
    }

    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      Array.isArray(input.tagIds)
    ) {
      SearchIndexService.syncMediaIds([id]);
    }

    return this.getById(id, spaceId);
  }

  public static async bulkUpdate(
    spaceId: string,
    input: BulkUpdateMediaInput
  ): Promise<{ updatedCount: number }> {
    if (!input.ids || input.ids.length === 0) {
      return { updatedCount: 0 };
    }

    const ownedIds: string[] = [];
    for (let i = 0; i < input.ids.length; i += 400) {
      const slice = input.ids.slice(i, i + 400);
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice)))
        .all();
      for (const r of rows) ownedIds.push(r.id);
    }

    if (ownedIds.length === 0) {
      return { updatedCount: 0 };
    }

    const updates: Partial<NewMediaItemDbRecord> = { updatedAt: new Date() };

    if (typeof input.isFavorite === "boolean") {
      updates.isFavorite = input.isFavorite;
    }
    if (typeof input.isArchived === "boolean") {
      updates.isArchived = input.isArchived;
    }
    if (typeof input.isTrashed === "boolean") {
      updates.trashedAt = input.isTrashed ? new Date() : null;
    }
    if (typeof input.rating === "number") {
      updates.rating = Math.max(0, Math.min(5, input.rating));
    }
    if (typeof input.title !== "undefined") {
      updates.title = input.title;
    }
    if (typeof input.description !== "undefined") {
      updates.description = input.description;
    }
    if (input.takenAt) {
      updates.takenAt = new Date(input.takenAt);
    }

    db.transaction((tx) => {
      for (let i = 0; i < ownedIds.length; i += 400) {
        tx.update(mediaItems)
          .set(updates)
          .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, ownedIds.slice(i, i + 400))))
          .run();
      }

      if (input.tagsToAdd && input.tagsToAdd.length > 0) {
        const validTagIds = tx
          .select({ id: tags.id })
          .from(tags)
          .where(and(eq(tags.spaceId, spaceId), inArray(tags.id, input.tagsToAdd)))
          .all()
          .map((t) => t.id);

        if (validTagIds.length > 0) {
          const pairs: { mediaId: string; tagId: string }[] = [];
          for (const mediaId of ownedIds) {
            for (const tagId of validTagIds) {
              pairs.push({ mediaId, tagId });
            }
          }
          for (let i = 0; i < pairs.length; i += 250) {
            tx.insert(mediaTags)
              .values(pairs.slice(i, i + 250))
              .onConflictDoNothing()
              .run();
          }
        }
      }

      if (input.tagsToRemove && input.tagsToRemove.length > 0) {
        for (let i = 0; i < ownedIds.length; i += 400) {
          tx.delete(mediaTags)
            .where(
              and(
                inArray(mediaTags.mediaId, ownedIds.slice(i, i + 400)),
                inArray(mediaTags.tagId, input.tagsToRemove)
              )
            )
            .run();
        }
      }

      if (input.peopleToAdd && input.peopleToAdd.length > 0) {
        const validPeopleRows = tx
          .select({ id: people.id, thumbnailMediaId: people.thumbnailMediaId })
          .from(people)
          .where(and(eq(people.spaceId, spaceId), inArray(people.id, input.peopleToAdd)))
          .all();

        if (validPeopleRows.length > 0) {
          const validPeopleIds = validPeopleRows.map((p) => p.id);
          const existingSet = new Set<string>();
          for (let i = 0; i < ownedIds.length; i += 400) {
            const existingLinks = tx
              .select({ mediaId: mediaFaces.mediaId, personId: mediaFaces.personId })
              .from(mediaFaces)
              .where(
                and(
                  inArray(mediaFaces.personId, validPeopleIds),
                  inArray(mediaFaces.mediaId, ownedIds.slice(i, i + 400))
                )
              )
              .all();
            for (const row of existingLinks) {
              if (row.personId) {
                existingSet.add(`${row.personId}:${row.mediaId}`);
              }
            }
          }

          const faceRowsToInsert: (typeof mediaFaces.$inferInsert)[] = [];
          for (const personId of validPeopleIds) {
            for (const mediaId of ownedIds) {
              if (existingSet.has(`${personId}:${mediaId}`)) continue;
              faceRowsToInsert.push({
                id: randomUUID(),
                mediaId,
                personId,
                boundingBox: null,
                embedding: null,
                confidence: 1.0,
                detectionSource: DetectionSource.MANUAL,
                modelName: null,
              });
            }
          }

          for (let i = 0; i < faceRowsToInsert.length; i += 100) {
            tx.insert(mediaFaces).values(faceRowsToInsert.slice(i, i + 100)).run();
          }

          const missingThumbPeopleIds = validPeopleRows
            .filter((p) => !p.thumbnailMediaId)
            .map((p) => p.id);
          if (missingThumbPeopleIds.length > 0 && ownedIds[0]) {
            tx.update(people)
              .set({ thumbnailMediaId: ownedIds[0], updatedAt: new Date() })
              .where(and(eq(people.spaceId, spaceId), inArray(people.id, missingThumbPeopleIds)))
              .run();
          }
        }
      }

      if (input.peopleToRemove && input.peopleToRemove.length > 0) {
        for (let i = 0; i < ownedIds.length; i += 400) {
          tx.delete(mediaFaces)
            .where(
              and(
                inArray(mediaFaces.mediaId, ownedIds.slice(i, i + 400)),
                inArray(mediaFaces.personId, input.peopleToRemove)
              )
            )
            .run();
        }
      }
    });

    const hasTagChange = Boolean(
      (input.tagsToAdd && input.tagsToAdd.length > 0) ||
        (input.tagsToRemove && input.tagsToRemove.length > 0)
    );
    const hasPeopleChange = Boolean(
      (input.peopleToAdd && input.peopleToAdd.length > 0) ||
        (input.peopleToRemove && input.peopleToRemove.length > 0)
    );
    const updatedReasons: MediaUpdatedReason[] = [];
    if (input.takenAt) updatedReasons.push(MediaUpdatedReason.TAKEN_AT);
    if (typeof input.title !== "undefined" || typeof input.description !== "undefined") {
      updatedReasons.push(MediaUpdatedReason.METADATA);
    }
    if (typeof input.isFavorite === "boolean") updatedReasons.push(MediaUpdatedReason.FAVORITE);
    if (typeof input.isArchived === "boolean") updatedReasons.push(MediaUpdatedReason.ARCHIVE);
    if (typeof input.isTrashed === "boolean") updatedReasons.push(MediaUpdatedReason.TRASH);
    if (typeof input.rating === "number") updatedReasons.push(MediaUpdatedReason.RATING);
    if (hasTagChange) updatedReasons.push(MediaUpdatedReason.TAGS);
    if (hasPeopleChange) updatedReasons.push(MediaUpdatedReason.PEOPLE);

    const sseMediaIds = ownedIds.length <= 200 ? ownedIds : undefined;
    if (updatedReasons.length > 0) {
      sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
        spaceId,
        mediaIds: sseMediaIds,
        reasons: updatedReasons,
      });
    }
    if (hasTagChange) {
      sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });
    }
    if (hasPeopleChange) {
      sseManager.broadcast(SseEventType.PEOPLE_UPDATED, { spaceId });
    }

    if (
      typeof input.title !== "undefined" ||
      typeof input.description !== "undefined" ||
      (input.tagsToAdd && input.tagsToAdd.length > 0) ||
      (input.tagsToRemove && input.tagsToRemove.length > 0) ||
      (input.peopleToAdd && input.peopleToAdd.length > 0) ||
      (input.peopleToRemove && input.peopleToRemove.length > 0)
    ) {
      SearchIndexService.syncMediaIds(ownedIds);
    }

    return { updatedCount: ownedIds.length };
  }

  /**
   * Permanently deletes media items from disk (only if no other Space/Library points to the same file),
   * cleans thumbnail cache, and removes DB records.
   */
  public static async permanentlyDelete(
    ids: string[],
    spaceId?: string
  ): Promise<DeleteMediaResult> {
    if (!ids || ids.length === 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    const targets: {
      id: string;
      libraryId: string;
      absolutePath: string;
      sizeBytes: number | null;
    }[] = [];
    for (let i = 0; i < ids.length; i += 400) {
      const slice = ids.slice(i, i + 400);
      const batch = db
        .select({
          id: mediaItems.id,
          libraryId: mediaItems.libraryId,
          absolutePath: mediaItems.absolutePath,
          sizeBytes: mediaItems.sizeBytes,
        })
        .from(mediaItems)
        .where(
          spaceId
            ? and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, slice))
            : inArray(mediaItems.id, slice)
        )
        .all();
      targets.push(...batch);
    }

    if (targets.length === 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    // Batch reference count per disk path so multi-delete never runs N+1 count queries
    const targetCountByPath = new Map<string, number>();
    for (const item of targets) {
      targetCountByPath.set(
        item.absolutePath,
        (targetCountByPath.get(item.absolutePath) ?? 0) + 1
      );
    }

    const totalDbCountByPath = new Map<string, number>();
    const uniquePaths = Array.from(targetCountByPath.keys());
    for (let i = 0; i < uniquePaths.length; i += 400) {
      const pathSlice = uniquePaths.slice(i, i + 400);
      const countRows = db
        .select({
          absolutePath: mediaItems.absolutePath,
          count: sql<number>`count(*)`,
        })
        .from(mediaItems)
        .where(inArray(mediaItems.absolutePath, pathSlice))
        .groupBy(mediaItems.absolutePath)
        .all();
      for (const row of countRows) {
        totalDbCountByPath.set(row.absolutePath, row.count);
      }
    }

    let freedBytes = 0;
    let errorsCount = 0;
    const deletedIds: string[] = [];
    const affectedLibraries = new Set<string>();
    const unlinkedPaths = new Set<string>();

    for (const item of targets) {
      const totalRefs = totalDbCountByPath.get(item.absolutePath) ?? 1;
      const deletingRefs = targetCountByPath.get(item.absolutePath) ?? 1;
      const externalReferenceCount = Math.max(0, totalRefs - deletingRefs);

      let diskRemoved = false;
      let countedDiskFreed = false;
      if (externalReferenceCount > 0 || unlinkedPaths.has(item.absolutePath)) {
        // Another surviving Space/Library tracks this disk file, or it was just unlinked in this batch
        diskRemoved = true;
      } else {
        try {
          await unlink(item.absolutePath);
          unlinkedPaths.add(item.absolutePath);
          diskRemoved = true;
          countedDiskFreed = true;
        } catch (err: unknown) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (code === "ENOENT") {
            unlinkedPaths.add(item.absolutePath);
            diskRemoved = true;
          } else {
            log.warn({ id: item.id, path: item.absolutePath, err }, "Failed to delete file from disk");
            errorsCount++;
          }
        }
      }

      if (diskRemoved) {
        await ThumbnailService.deleteThumbnails(item.id);
        await VideoTranscodeService.deleteCachedVideo(item.id);
        deletedIds.push(item.id);
        if (countedDiskFreed) {
          freedBytes += item.sizeBytes || 0;
        }
        affectedLibraries.add(item.libraryId);
      }
    }

    if (deletedIds.length > 0) {
      db.transaction((tx) => {
        for (let i = 0; i < deletedIds.length; i += 200) {
          tx.delete(mediaItems)
            .where(inArray(mediaItems.id, deletedIds.slice(i, i + 200)))
            .run();
        }

        for (const libId of affectedLibraries) {
          const count =
            tx
              .select({ count: sql<number>`count(*)` })
              .from(mediaItems)
              .where(eq(mediaItems.libraryId, libId))
              .get()?.count || 0;

          tx.update(libraries)
            .set({ itemCount: count, updatedAt: new Date() })
            .where(eq(libraries.id, libId))
            .run();
        }
      });
      if (spaceId) {
        VectorSearchService.invalidateSpace(spaceId);
      }
    }

    log.info(
      { deletedCount: deletedIds.length, freedBytes, errorsCount },
      "Permanently deleted media items"
    );

    if (deletedIds.length > 0) {
      sseManager.broadcast<MediaDeletedSseData>(SseEventType.MEDIA_DELETED, {
        spaceId,
        mediaIds: deletedIds.length <= 200 ? deletedIds : undefined,
      });
    }

    return {
      deletedCount: deletedIds.length,
      freedBytes,
      errorsCount,
    };
  }

  public static async emptyTrash(spaceId: string): Promise<DeleteMediaResult> {
    const trashedIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, spaceId), isNotNull(mediaItems.trashedAt)))
      .all()
      .map((r) => r.id);

    return this.permanentlyDelete(trashedIds, spaceId);
  }

  public static async purgeExpiredTrash(retentionDays: number): Promise<DeleteMediaResult> {
    if (!retentionDays || retentionDays <= 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    const expiredIds = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(isNotNull(mediaItems.trashedAt), lte(mediaItems.trashedAt, cutoff)))
      .all()
      .map((r) => r.id);

    if (expiredIds.length === 0) {
      return { deletedCount: 0, freedBytes: 0, errorsCount: 0 };
    }

    log.info(
      { count: expiredIds.length, retentionDays },
      "Purging expired items from Trash"
    );
    return this.permanentlyDelete(expiredIds);
  }
}
