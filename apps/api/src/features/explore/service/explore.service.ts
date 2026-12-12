import { existsSync } from "node:fs";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, sqlite } from "../../../common/db/index.js";
import { buildPaginationMeta } from "../../../common/utils/index.js";
import { yieldToEventLoop } from "../../../common/utils/async.utils.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { GeocodingService } from "../../photos/service/geocoding.service.js";
import { computeFileHash } from "../../libraries/service/scanner.service.js";
import { albums } from "../../albums/schema/album.schema.js";
import { mediaEmbeddings } from "../../ml/schema/ml.schema.js";
import { PeopleService } from "../../people/service/people.service.js";
import { TagService } from "../../tags/service/tag.service.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  bufferToFloat32,
  cosineSimilarity,
} from "../../../common/utils/vector.utils.js";
import {
  BackfillHashesResult,
  BackfillPerceptualHashesResult,
  BackfillPlacesResult,
  DismissDuplicateGroupResponse,
  DuplicateGroupRecord,
  DuplicatesResponse,
  ExploreSummaryResponse,
  MediaTopic,
  MediaType,
  NearDuplicateGroupRecord,
  NearDuplicateKind,
  NearDuplicatesResponse,
  PaginatedItemsResponse,
  PixelDuplicatesResponse,
  PlaceSummary,
  SmartTopicSummary,
  SseEventType,
} from "@repo/contracts";
import type { ExploreListQueryInput } from "../dto/explore.dto.js";
import { canonicalPairKey } from "../helper/perceptual-hash.helper.js";
import { PixelDuplicatesService } from "./pixel-duplicates.service.js";

const RAW_MIME_LIST = [
  "image/x-adobe-dng",
  "image/x-canon-cr2",
  "image/x-canon-cr3",
  "image/x-nikon-nef",
  "image/x-sony-arw",
  "image/x-panasonic-rw2",
  "image/x-olympus-orf",
  "image/x-pentax-pef",
  "image/x-fuji-raf",
] as const;

const RAW_MIME_SQL_LIST = RAW_MIME_LIST.map((m) => `'${m}'`).join(", ");

const EXPLORE_AGGREGATE_SQL = `
  SELECT
    COALESCE(SUM(CASE WHEN media_type = 'photo' THEN 1 ELSE 0 END), 0) AS totalPhotos,
    COALESCE(SUM(CASE WHEN media_type = 'video' THEN 1 ELSE 0 END), 0) AS totalVideos,
    COALESCE(SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END), 0) AS totalFavorites,
    COALESCE(SUM(CASE WHEN ocr_text IS NOT NULL AND ocr_text != '' THEN 1 ELSE 0 END), 0) AS totalWithOcr,
    COALESCE(SUM(CASE WHEN mime_type IN (${RAW_MIME_SQL_LIST}) THEN 1 ELSE 0 END), 0) AS rawCount,
    COALESCE(SUM(CASE WHEN aspect_ratio IS NOT NULL AND aspect_ratio >= 2.0 THEN 1 ELSE 0 END), 0) AS panoramasCount,
    COALESCE(SUM(CASE WHEN is_sphere_360 = 1 THEN 1 ELSE 0 END), 0) AS sphere360Count,
    COALESCE(SUM(CASE WHEN media_type = 'photo' AND aspect_ratio IS NOT NULL AND aspect_ratio <= 0.85 THEN 1 ELSE 0 END), 0) AS verticalCount,
    COALESCE(SUM(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL THEN 1 ELSE 0 END), 0) AS geotaggedCount,
    COALESCE(SUM(CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL AND (location_name IS NULL OR location_name = '' OR location_city IS NULL OR location_city = '') THEN 1 ELSE 0 END), 0) AS geotaggedPendingPlacesCount,
    COALESCE(SUM(CASE WHEN shutter_speed IS NOT NULL AND shutter_speed != '' AND instr(shutter_speed, '/') = 0 AND CAST(shutter_speed AS REAL) >= 1.0 THEN 1 ELSE 0 END), 0) AS longExposureCount,
    COALESCE(SUM(CASE WHEN iso IS NOT NULL AND iso >= 3200 THEN 1 ELSE 0 END), 0) AS nightCount,
    COALESCE(SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END), 0) AS rating1,
    COALESCE(SUM(CASE WHEN rating = 2 THEN 1 ELSE 0 END), 0) AS rating2,
    COALESCE(SUM(CASE WHEN rating = 3 THEN 1 ELSE 0 END), 0) AS rating3,
    COALESCE(SUM(CASE WHEN rating = 4 THEN 1 ELSE 0 END), 0) AS rating4,
    COALESCE(SUM(CASE WHEN rating = 5 THEN 1 ELSE 0 END), 0) AS rating5,
    MAX(CASE WHEN is_favorite = 1 THEN printf('%016d', COALESCE(taken_at, created_at) + 10000000000000) || ':' || id END) AS favoriteCoverComposite,
    MAX(CASE WHEN rating = 5 THEN printf('%016d', COALESCE(taken_at, created_at) + 10000000000000) || ':' || id END) AS topRatedCoverComposite,
    MAX(CASE WHEN media_type = 'video' THEN printf('%016d', COALESCE(taken_at, created_at) + 10000000000000) || ':' || id END) AS videoCoverComposite,
    COALESCE(MAX(CASE WHEN camera_model IS NOT NULL OR lens_model IS NOT NULL OR focal_length IS NOT NULL OR aperture IS NOT NULL OR iso IS NOT NULL THEN 1 ELSE 0 END), 0) AS hasExifGear,
    COALESCE(MAX(CASE WHEN location_city IS NOT NULL AND location_country IS NOT NULL THEN 1 ELSE 0 END), 0) AS hasPlace
  FROM media_items
  WHERE space_id = ? AND is_archived = 0 AND trashed_at IS NULL
`;

const EXPLORE_EXIF_GEAR_SQL = `
  SELECT camera_model, lens_model, focal_length, aperture, iso
  FROM media_items
  WHERE space_id = ?
    AND is_archived = 0
    AND trashed_at IS NULL
    AND (
      camera_model IS NOT NULL
      OR lens_model IS NOT NULL
      OR focal_length IS NOT NULL
      OR aperture IS NOT NULL
      OR iso IS NOT NULL
    )
`;

const UNASSIGNED_FACES_COUNT_SQL = `
  SELECT count(*) AS count
  FROM media_faces
  CROSS JOIN media_items
    ON media_faces.media_id = media_items.id
    AND media_items.space_id = ?
    AND media_items.is_archived = 0
    AND media_items.trashed_at IS NULL
  WHERE media_faces.person_id IS NULL
`;

interface ExploreAggregateRow {
  totalPhotos: number;
  totalVideos: number;
  totalFavorites: number;
  totalWithOcr: number;
  rawCount: number;
  panoramasCount: number;
  sphere360Count: number;
  verticalCount: number;
  geotaggedCount: number;
  geotaggedPendingPlacesCount: number;
  longExposureCount: number;
  nightCount: number;
  rating1: number;
  rating2: number;
  rating3: number;
  rating4: number;
  rating5: number;
  favoriteCoverComposite: string | null;
  topRatedCoverComposite: string | null;
  videoCoverComposite: string | null;
  hasExifGear: number;
  hasPlace: number;
}

function extractCompositeId(composite: string | null | undefined): string | null {
  if (!composite) return null;
  const idx = composite.indexOf(":");
  return idx >= 0 ? composite.slice(idx + 1) : null;
}

function incrementMapCount<K>(map: Map<K, number>, key: K): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

interface RawPlaceRow {
  city: string | null;
  state: string | null;
  country: string | null;
  countryCode: string | null;
  count: number;
  latestComposite: string | null;
}

function mapPlaceRows(rows: RawPlaceRow[]): PlaceSummary[] {
  return rows
    .filter((r) => r.city && r.country)
    .map((r) => {
      const city = r.city as string;
      const state = r.state ?? null;
      const country = r.country as string;
      const sepIdx = r.latestComposite ? r.latestComposite.indexOf(":") : -1;
      const coverMediaId =
        sepIdx >= 0 && r.latestComposite ? r.latestComposite.slice(sepIdx + 1) : null;
      return {
        city,
        state,
        country,
        countryCode: r.countryCode ?? null,
        label: state && state !== city ? `${city}, ${state}` : `${city}, ${country}`,
        count: r.count,
        coverMediaId,
      };
    });
}

const EXPLORE_SUMMARY_CACHE_TTL_MS = 5 * 60_000;
const EXPLORE_ML_REVALIDATE_COOLDOWN_MS = 30_000;

interface ExploreSummaryCacheEntry {
  data: ExploreSummaryResponse;
  computedAt: number;
  expiresAt: number;
  dirty: boolean;
}

export class ExploreService {
  private static pendingSummaries = new Map<string, Promise<ExploreSummaryResponse>>();
  private static summaryEpochs = new Map<string, number>();
  private static summaryDirtyEpochs = new Map<string, number>();
  private static summaryCache = new Map<string, ExploreSummaryCacheEntry>();
  private static pendingNearDuplicates = new Map<string, Promise<NearDuplicatesResponse>>();
  private static nearDuplicatesCache = new Map<
    string,
    { data: NearDuplicatesResponse; expiresAt: number }
  >();
  private static cacheListenerRegistered = false;

  private static ensureCacheListener(): void {
    if (this.cacheListenerRegistered) return;
    this.cacheListenerRegistered = true;
    sseManager.onBroadcast((event, data) => {
      if (
        event === SseEventType.PING ||
        event === SseEventType.SYSTEM_NOTICE ||
        event === SseEventType.ML_UPDATED
      ) {
        return;
      }
      if (event === SseEventType.SCAN_PROGRESS) {
        const status = (data as { status?: string })?.status;
        if (status && status !== "completed" && status !== "failed") return;
      }
      const payload = data as { spaceId?: string; source?: string } | undefined;
      const spaceId = payload?.spaceId;
      if (event === SseEventType.TAG_UPDATED || event === SseEventType.PEOPLE_UPDATED) {
        // Background ML batches fire every few seconds: mark cache stale-while-revalidate
        // instead of wiping it repeatedly, while manual user edits still invalidate immediately.
        if (payload?.source === "ml") {
          this.markSummaryDirty(spaceId);
        } else {
          this.invalidateSummaryCache(spaceId, false);
        }
        return;
      }
      this.invalidateSummaryCache(spaceId, true);
    });
  }

  private static markSummaryDirty(spaceId?: string): void {
    if (spaceId) {
      this.summaryDirtyEpochs.set(spaceId, (this.summaryDirtyEpochs.get(spaceId) ?? 0) + 1);
      const cached = this.summaryCache.get(spaceId);
      if (cached) cached.dirty = true;
    } else {
      for (const [key, entry] of this.summaryCache.entries()) {
        this.summaryDirtyEpochs.set(key, (this.summaryDirtyEpochs.get(key) ?? 0) + 1);
        entry.dirty = true;
      }
      for (const key of this.pendingSummaries.keys()) {
        this.summaryDirtyEpochs.set(key, (this.summaryDirtyEpochs.get(key) ?? 0) + 1);
      }
    }
  }

  public static invalidateSummaryCache(spaceId?: string, includeNear = true): void {
    if (spaceId) {
      this.summaryEpochs.set(spaceId, (this.summaryEpochs.get(spaceId) ?? 0) + 1);
      this.summaryCache.delete(spaceId);
      if (includeNear) {
        this.nearDuplicatesCache.delete(spaceId);
      }
    } else {
      for (const key of this.summaryCache.keys()) {
        this.summaryEpochs.set(key, (this.summaryEpochs.get(key) ?? 0) + 1);
      }
      for (const key of this.pendingSummaries.keys()) {
        this.summaryEpochs.set(key, (this.summaryEpochs.get(key) ?? 0) + 1);
      }
      this.summaryCache.clear();
      if (includeNear) {
        this.nearDuplicatesCache.clear();
      }
    }
  }

  private static refreshSummary(spaceId: string): Promise<ExploreSummaryResponse> {
    const existing = this.pendingSummaries.get(spaceId);
    if (existing) return existing;

    const startEpoch = this.summaryEpochs.get(spaceId) ?? 0;
    const startDirtyEpoch = this.summaryDirtyEpochs.get(spaceId) ?? 0;
    const task = this.computeSummary(spaceId)
      .then((data) => {
        if ((this.summaryEpochs.get(spaceId) ?? 0) === startEpoch) {
          const now = Date.now();
          this.summaryCache.set(spaceId, {
            data,
            computedAt: now,
            expiresAt: now + EXPLORE_SUMMARY_CACHE_TTL_MS,
            dirty: (this.summaryDirtyEpochs.get(spaceId) ?? 0) !== startDirtyEpoch,
          });
        }
        return data;
      })
      .finally(() => {
        this.pendingSummaries.delete(spaceId);
      });
    this.pendingSummaries.set(spaceId, task);
    return task;
  }

  public static async getSummary(spaceId: string): Promise<ExploreSummaryResponse> {
    this.ensureCacheListener();
    const now = Date.now();
    const cached = this.summaryCache.get(spaceId);
    if (cached && cached.expiresAt > now) {
      if (
        cached.dirty &&
        now - cached.computedAt >= EXPLORE_ML_REVALIDATE_COOLDOWN_MS &&
        !this.pendingSummaries.has(spaceId)
      ) {
        void this.refreshSummary(spaceId).catch(() => {});
      }
      return cached.data;
    }

    return this.refreshSummary(spaceId);
  }

  private static async computeSummary(spaceId: string): Promise<ExploreSummaryResponse> {
    const activeFilter = and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())!;

    // Single pure-SQLite aggregate pass over active media_items (zero JS row materialization)
    const agg = sqlite.prepare(EXPLORE_AGGREGATE_SQL).get(spaceId) as ExploreAggregateRow;

    const totalPhotos = agg.totalPhotos;
    const totalVideos = agg.totalVideos;
    const totalFavorites = agg.totalFavorites;
    const totalWithOcr = agg.totalWithOcr;
    const rawCount = agg.rawCount;
    const panoramasCount = agg.panoramasCount;
    const sphere360Count = agg.sphere360Count;
    const verticalCount = agg.verticalCount;
    const geotaggedCount = agg.geotaggedCount;
    const geotaggedPendingPlacesCount = agg.geotaggedPendingPlacesCount;
    const longExposureCount = agg.longExposureCount;
    const nightCount = agg.nightCount;

    const favoriteCoverId = extractCompositeId(agg.favoriteCoverComposite);
    const topRatedCoverId = extractCompositeId(agg.topRatedCoverComposite);
    const videoCoverId = extractCompositeId(agg.videoCoverComposite);

    const ratingCounts = [
      0,
      agg.rating1,
      agg.rating2,
      agg.rating3,
      agg.rating4,
      agg.rating5,
    ];

    const cameraMap = new Map<string, number>();
    const lensMap = new Map<string, number>();
    const focalMap = new Map<number, number>();
    const apertureMap = new Map<number, number>();
    const isoMap = new Map<number, number>();

    // Skip EXIF gear pass completely for Spaces without camera EXIF (e.g. Artwork libraries)
    if (agg.hasExifGear > 0) {
      const exifIter = sqlite
        .prepare(EXPLORE_EXIF_GEAR_SQL)
        .raw(true)
        .iterate(spaceId) as IterableIterator<
        [string | null, string | null, number | null, number | null, number | null]
      >;
      for (const [cameraModel, lensModel, focalLength, aperture, iso] of exifIter) {
        if (cameraModel) incrementMapCount(cameraMap, cameraModel);
        if (lensModel) incrementMapCount(lensMap, lensModel);
        if (focalLength !== null) incrementMapCount(focalMap, focalLength);
        if (aperture !== null) incrementMapCount(apertureMap, aperture);
        if (iso !== null) incrementMapCount(isoMap, iso);
      }
    }

    let totalPlacesCount = 0;
    let topPlaces: PlaceSummary[] = [];
    if (agg.hasPlace > 0) {
      const placeRows = db
        .select({
          city: mediaItems.locationCity,
          state: sql<string | null>`max(${mediaItems.locationState})`,
          country: mediaItems.locationCountry,
          countryCode: sql<string | null>`max(${mediaItems.locationCountryCode})`,
          count: sql<number>`count(*)`,
          totalCount: sql<number>`count(*) OVER()`,
          latestComposite: sql<string | null>`max(printf('%016d', COALESCE(${mediaItems.takenAt}, ${mediaItems.createdAt}) + 10000000000000) || ':' || ${mediaItems.id})`,
        })
        .from(mediaItems)
        .where(
          and(
            activeFilter,
            isNotNull(mediaItems.locationCity),
            isNotNull(mediaItems.locationCountry)
          )
        )
        .groupBy(mediaItems.locationCountry, mediaItems.locationState, mediaItems.locationCity)
        .orderBy(desc(sql`count(*)`), asc(mediaItems.locationCity))
        .limit(12)
        .all();

      totalPlacesCount = placeRows[0]?.totalCount ?? 0;
      topPlaces = mapPlaceRows(placeRows);
    }

    const totalAlbums =
      db
        .select({ count: sql<number>`count(*)` })
        .from(albums)
        .where(eq(albums.spaceId, spaceId))
        .get()?.count || 0;

    const ratingDistribution = [1, 2, 3, 4, 5].map((stars) => ({
      rating: stars,
      count: ratingCounts[stars],
    }));

    const topics: SmartTopicSummary[] = [
      {
        id: MediaTopic.RAW,
        title: "Camera RAW",
        description: "Uncompressed sensor negatives (DNG, CR2, NEF, ARW)",
        count: rawCount,
      },
      {
        id: MediaTopic.PANORAMAS,
        title: "Panoramas",
        description: "Ultra-wide images with 2:1+ aspect ratio",
        count: panoramasCount,
      },
      {
        id: MediaTopic.SPHERE_360,
        title: "360° Spheres",
        description: "Interactive 360° equirectangular spherical panoramas",
        count: sphere360Count,
      },
      {
        id: MediaTopic.VERTICAL,
        title: "Vertical Shots",
        description: "Portrait orientation photos (ratio 0.85 or taller)",
        count: verticalCount,
      },
      {
        id: MediaTopic.GEOTAGGED,
        title: "Geotagged",
        description: "Media with embedded GPS location coordinates",
        count: geotaggedCount,
      },
      {
        id: MediaTopic.LONG_EXPOSURE,
        title: "Long Exposures",
        description: "EXIF shutter speed of 1 second or longer",
        count: longExposureCount,
      },
      {
        id: MediaTopic.NIGHT,
        title: "High ISO (3200+)",
        description: "Low-light / high-sensitivity shots at ISO 3200+",
        count: nightCount,
      },
      {
        id: MediaTopic.VIDEOS,
        title: "Motion Videos",
        description: "All captured video reels and recordings",
        count: totalVideos,
      },
    ];

    const topCameras = Array.from(cameraMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([camera, count]) => ({ camera: camera || "Unknown", count }));

    const topLenses = Array.from(lensMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([lens, count]) => ({ lens: lens || "Unknown", count }));

    const focalRows = Array.from(focalMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([focal, count]) => ({ range: `${focal}mm`, count }));

    const apertureRows = Array.from(apertureMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([aperture, count]) => ({ aperture: `f/${aperture}`, count }));

    const isoRows = Array.from(isoMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([iso, count]) => ({ range: `ISO ${iso}`, count }));

    const [tagsRes, peopleRes] = await Promise.all([
      TagService.list(spaceId, { page: 1, limit: 20 }),
      PeopleService.list(spaceId, {
        page: 1,
        limit: 16,
        includeHidden: false,
        nonEmpty: true,
      }),
    ]);

    const duplicateStatsRows = db
      .select({
        cnt: sql<number>`count(*)`,
        sizeBytes: sql<number>`max(${mediaItems.sizeBytes})`,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          isNull(mediaItems.trashedAt),
          isNotNull(mediaItems.hash)
        )
      )
      .groupBy(mediaItems.hash)
      .having(sql`count(*) > 1`)
      .all();

    let duplicateGroupsCount = 0;
    let duplicateReclaimableBytes = 0;
    for (const row of duplicateStatsRows) {
      duplicateGroupsCount++;
      duplicateReclaimableBytes += Math.max(0, row.cnt - 1) * (row.sizeBytes || 0);
    }

    const unassignedFacesCount =
      (sqlite.prepare(UNASSIGNED_FACES_COUNT_SQL).get(spaceId) as { count: number } | undefined)
        ?.count ?? 0;

    return {
      totalPhotos,
      totalVideos,
      totalFavorites,
      totalWithOcr,
      favoriteCoverId,
      topRatedCoverId,
      videoCoverId,
      totalAlbums,
      duplicateGroupsCount,
      duplicateReclaimableBytes,
      ratingDistribution,
      topics,
      places: topPlaces,
      geotaggedPendingPlacesCount,
      gear: {
        cameras: topCameras,
        lenses: topLenses,
        focalLengths: focalRows,
        apertures: apertureRows,
        isos: isoRows,
      },
      topTags: tagsRes.items,
      topPeople: peopleRes.items,
      totalTagsCount: tagsRes.pagination.total,
      totalPeopleCount: peopleRes.pagination.total,
      totalPlacesCount,
      unassignedFacesCount,
    };
  }

  public static async listPlaces(
    spaceId: string,
    query: ExploreListQueryInput
  ): Promise<PaginatedItemsResponse<PlaceSummary>> {
    const activeFilter = and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())!;
    const offset = (query.page - 1) * query.limit;
    const searchTerm = query.search?.trim();
    const searchPattern = searchTerm ? `%${searchTerm.toLowerCase()}%` : null;

    const whereConditions = [
      activeFilter,
      isNotNull(mediaItems.locationCity),
      isNotNull(mediaItems.locationCountry),
    ];
    if (searchPattern) {
      whereConditions.push(
        sql`LOWER(COALESCE(${mediaItems.locationCity}, '') || ' ' || COALESCE(${mediaItems.locationState}, '') || ' ' || COALESCE(${mediaItems.locationCountry}, '')) LIKE ${searchPattern}`
      );
    }

    const rows = db
      .select({
        city: mediaItems.locationCity,
        state: sql<string | null>`max(${mediaItems.locationState})`,
        country: mediaItems.locationCountry,
        countryCode: sql<string | null>`max(${mediaItems.locationCountryCode})`,
        count: sql<number>`count(*)`,
        totalCount: sql<number>`count(*) OVER()`,
        latestComposite: sql<string | null>`max(printf('%015d', COALESCE(${mediaItems.takenAt}, ${mediaItems.createdAt})) || ':' || ${mediaItems.id})`,
      })
      .from(mediaItems)
      .where(and(...whereConditions))
      .groupBy(mediaItems.locationCountry, mediaItems.locationState, mediaItems.locationCity)
      .orderBy(desc(sql`count(*)`), asc(mediaItems.locationCity))
      .limit(query.limit)
      .offset(offset)
      .all();

    let total = 0;
    if (rows.length > 0) {
      total = rows[0]!.totalCount;
    } else if (query.page > 1) {
      total =
        db
          .select({
            count: sql<number>`count(DISTINCT ${mediaItems.locationCountry} || '|' || COALESCE(${mediaItems.locationState}, '') || '|' || ${mediaItems.locationCity})`,
          })
          .from(mediaItems)
          .where(and(...whereConditions))
          .get()?.count ?? 0;
    }

    return {
      items: mapPlaceRows(rows),
      pagination: buildPaginationMeta(query.page, query.limit, total),
    };
  }

  public static async backfillMissingPlaces(spaceId: string): Promise<BackfillPlacesResult> {
    const res = await GeocodingService.backfillMissingPlaces(spaceId);
    this.invalidateSummaryCache(spaceId);
    return res;
  }

  public static async getDuplicates(spaceId: string): Promise<DuplicatesResponse> {
    const baseFilter = and(eq(mediaItems.spaceId, spaceId), isNull(mediaItems.trashedAt))!;

    const unhashedCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaItems)
        .where(and(baseFilter, isNull(mediaItems.hash)))
        .get()?.count || 0;

    const dupAggRows = db
      .select({
        hash: mediaItems.hash,
        cnt: sql<number>`count(*)`,
        sizeBytes: sql<number>`max(${mediaItems.sizeBytes})`,
      })
      .from(mediaItems)
      .where(and(baseFilter, isNotNull(mediaItems.hash)))
      .groupBy(mediaItems.hash)
      .having(sql`count(*) > 1`)
      .orderBy(desc(sql`(count(*) - 1) * max(${mediaItems.sizeBytes})`))
      .all();

    if (dupAggRows.length === 0) {
      return {
        groups: [],
        totalGroups: 0,
        totalDuplicateFiles: 0,
        totalReclaimableBytes: 0,
        unhashedCount,
      };
    }

    const totalGroups = dupAggRows.length;
    let totalDuplicateFiles = 0;
    let totalReclaimableBytes = 0;
    for (const agg of dupAggRows) {
      const extra = Math.max(0, agg.cnt - 1);
      totalDuplicateFiles += extra;
      totalReclaimableBytes += extra * (agg.sizeBytes || 0);
    }

    // Cap returned groups to 100 largest groups to keep payload fast
    const topAggs = dupAggRows.slice(0, 100);
    const targetHashes = topAggs.map((a) => a.hash as string);

    const matchingRows = db
      .select(PhotoService.LIST_COLUMNS)
      .from(mediaItems)
      .where(and(baseFilter, inArray(mediaItems.hash, targetHashes)))
      .orderBy(asc(mediaItems.createdAt), asc(mediaItems.id))
      .all();

    const itemsByHash = new Map<string, ReturnType<typeof PhotoService.formatMediaItem>[]>();
    for (const row of matchingRows) {
      if (!row.hash) continue;
      const list = itemsByHash.get(row.hash) || [];
      list.push(PhotoService.formatMediaItem(row));
      itemsByHash.set(row.hash, list);
    }

    const groups: DuplicateGroupRecord[] = [];
    for (const agg of topAggs) {
      const hash = agg.hash as string;
      const items = itemsByHash.get(hash) || [];
      if (items.length <= 1) continue;
      const sizeBytes = agg.sizeBytes || items[0]?.sizeBytes || 0;
      groups.push({
        hash,
        sizeBytes,
        reclaimableBytes: (items.length - 1) * sizeBytes,
        count: items.length,
        items,
      });
    }

    return {
      groups,
      totalGroups,
      totalDuplicateFiles,
      totalReclaimableBytes,
      unhashedCount,
    };
  }

  public static async getNearDuplicates(spaceId: string): Promise<NearDuplicatesResponse> {
    this.ensureCacheListener();
    const cached = this.nearDuplicatesCache.get(spaceId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const existing = this.pendingNearDuplicates.get(spaceId);
    if (existing) return existing;

    const task = this.computeNearDuplicates(spaceId)
      .then((data) => {
        this.nearDuplicatesCache.set(spaceId, {
          data,
          expiresAt: Date.now() + EXPLORE_SUMMARY_CACHE_TTL_MS,
        });
        return data;
      })
      .finally(() => {
        this.pendingNearDuplicates.delete(spaceId);
      });
    this.pendingNearDuplicates.set(spaceId, task);
    return task;
  }

  private static async computeNearDuplicates(spaceId: string): Promise<NearDuplicatesResponse> {
    const baseFilter = and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())!;

    const embeddedRows = db
      .select({
        mediaId: mediaItems.id,
        hash: mediaItems.hash,
        aspectRatio: mediaItems.aspectRatio,
        width: mediaItems.width,
        height: mediaItems.height,
        sizeBytes: mediaItems.sizeBytes,
        vectorBlob: mediaEmbeddings.vectorBlob,
        dimensions: mediaEmbeddings.dimensions,
      })
      .from(mediaEmbeddings)
      .innerJoin(mediaItems, eq(mediaEmbeddings.mediaId, mediaItems.id))
      .where(baseFilter)
      .orderBy(desc(sql`COALESCE(${mediaItems.takenAt}, ${mediaItems.fileModifiedAt}, ${mediaItems.createdAt})`))
      .all();

    const hasEmbeddings = embeddedRows.length > 0;
    const dismissedPairs = PixelDuplicatesService.getDismissedPairSet(spaceId);
    const groupedMediaIds = new Set<string>();
    const rawGroups: {
      id: string;
      kind: NearDuplicateKind;
      similarity: number | null;
      memberIds: string[];
      reclaimableBytes: number;
    }[] = [];

    // 1. Visual Near-Duplicates from existing SigLIP embeddings (0 extra GPU pass)
    if (embeddedRows.length > 1) {
      const vectors: (Float32Array | null)[] = embeddedRows.map((row) =>
        row.dimensions > 0 ? bufferToFloat32(row.vectorBlob) : null
      );
      const n = embeddedRows.length;
      const parent = Array.from({ length: n }, (_, idx) => idx);
      const find = (x: number): number => {
        let cur = x;
        while (parent[cur] !== cur) {
          parent[cur] = parent[parent[cur]!]!;
          cur = parent[cur]!;
        }
        return cur;
      };
      const union = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[rb] = ra;
      };

      const windowSize = n <= 400 ? n : n <= 1500 ? 250 : 80;
      const VISUAL_THRESHOLD = 0.955;
      const maxSimByRoot = new Map<number, number>();

      for (let i = 0; i < n; i++) {
        if (i > 0 && i % 120 === 0 && windowSize > 80) {
          await yieldToEventLoop(0);
        }
        const vecA = vectors[i];
        const rowA = embeddedRows[i]!;
        if (!vecA) continue;
        const limitJ = Math.min(n - 1, i + windowSize);
        for (let j = i + 1; j <= limitJ; j++) {
          const vecB = vectors[j];
          const rowB = embeddedRows[j]!;
          if (!vecB) continue;
          if (rowA.hash && rowB.hash && rowA.hash === rowB.hash) continue;
          if (dismissedPairs.has(canonicalPairKey(rowA.mediaId, rowB.mediaId))) continue;
          if (
            rowA.aspectRatio &&
            rowB.aspectRatio &&
            Math.abs(rowA.aspectRatio - rowB.aspectRatio) > 0.12
          ) {
            continue;
          }
          const sim = cosineSimilarity(vecA, vecB);
          if (sim >= VISUAL_THRESHOLD) {
            const rA = find(i);
            const rB = find(j);
            const prevMax = Math.max(
              maxSimByRoot.get(rA) ?? 0,
              maxSimByRoot.get(rB) ?? 0,
              sim
            );
            union(rA, rB);
            maxSimByRoot.set(find(i), prevMax);
          }
        }
      }

      const clusters = new Map<number, number[]>();
      for (let i = 0; i < n; i++) {
        const root = find(i);
        const list = clusters.get(root) || [];
        list.push(i);
        clusters.set(root, list);
      }

      for (const [root, indices] of clusters.entries()) {
        if (indices.length < 2) continue;
        const sorted = [...indices].sort((a, b) => {
          const rA = embeddedRows[a]!;
          const rB = embeddedRows[b]!;
          const pxDiff = (rB.width || 0) * (rB.height || 0) - (rA.width || 0) * (rA.height || 0);
          if (pxDiff !== 0) return pxDiff;
          return (rB.sizeBytes || 0) - (rA.sizeBytes || 0);
        });
        const memberIds = sorted.map((idx) => embeddedRows[idx]!.mediaId);
        memberIds.forEach((id) => groupedMediaIds.add(id));
        const reclaimableBytes = sorted
          .slice(1)
          .reduce((acc, idx) => acc + (embeddedRows[idx]!.sizeBytes || 0), 0);
        rawGroups.push({
          id: `vis-${memberIds[0]}`,
          kind: NearDuplicateKind.VISUAL,
          similarity: Number((maxSimByRoot.get(root) ?? VISUAL_THRESHOLD).toFixed(3)),
          memberIds,
          reclaimableBytes,
        });
      }
    }

    // 2. Timestamp + camera Burst-Shot detection (works 100% even when ML is OFF)
    const burstCandidates = db
      .select({
        id: mediaItems.id,
        hash: mediaItems.hash,
        takenAt: mediaItems.takenAt,
        cameraModel: mediaItems.cameraModel,
        width: mediaItems.width,
        height: mediaItems.height,
        sizeBytes: mediaItems.sizeBytes,
      })
      .from(mediaItems)
      .where(
        and(
          baseFilter,
          eq(mediaItems.mediaType, MediaType.PHOTO),
          isNotNull(mediaItems.takenAt)
        )
      )
      .orderBy(asc(mediaItems.takenAt), asc(mediaItems.id))
      .all();

    let currentBurst: typeof burstCandidates = [];
    const flushBurst = () => {
      if (currentBurst.length >= 2) {
        const sorted = [...currentBurst].sort((a, b) => {
          const pxDiff = (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0);
          if (pxDiff !== 0) return pxDiff;
          return (b.sizeBytes || 0) - (a.sizeBytes || 0);
        });
        const memberIds = sorted.map((item) => item.id);
        const reclaimableBytes = sorted
          .slice(1)
          .reduce((acc, item) => acc + (item.sizeBytes || 0), 0);
        rawGroups.push({
          id: `burst-${memberIds[0]}`,
          kind: NearDuplicateKind.BURST,
          similarity: null,
          memberIds,
          reclaimableBytes,
        });
      }
      currentBurst = [];
    };

    for (const row of burstCandidates) {
      if (groupedMediaIds.has(row.id) || !row.takenAt) {
        flushBurst();
        continue;
      }
      if (currentBurst.length === 0) {
        currentBurst.push(row);
        continue;
      }
      const prev = currentBurst[currentBurst.length - 1]!;
      const diffMs = Math.abs(row.takenAt.getTime() - (prev.takenAt?.getTime() ?? 0));
      const sameCamera =
        !row.cameraModel || !prev.cameraModel || row.cameraModel === prev.cameraModel;
      const sameExactHash = Boolean(row.hash && prev.hash && row.hash === prev.hash);
      const isDismissed = currentBurst.some((member) =>
        dismissedPairs.has(canonicalPairKey(member.id, row.id))
      );

      if (diffMs <= 2500 && sameCamera && !sameExactHash && !isDismissed) {
        currentBurst.push(row);
      } else {
        flushBurst();
        currentBurst.push(row);
      }
    }
    flushBurst();

    if (rawGroups.length === 0) {
      return {
        groups: [],
        totalGroups: 0,
        totalExtraItems: 0,
        totalReclaimableBytes: 0,
        hasEmbeddings,
      };
    }

    rawGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
    const totalGroups = rawGroups.length;
    const totalExtraItems = rawGroups.reduce((sum, g) => sum + (g.memberIds.length - 1), 0);
    const totalReclaimableBytes = rawGroups.reduce((sum, g) => sum + g.reclaimableBytes, 0);

    const topGroups = rawGroups.slice(0, 80);
    const neededIds = Array.from(new Set(topGroups.flatMap((g) => g.memberIds)));
    const itemById = new Map<string, ReturnType<typeof PhotoService.formatMediaItem>>();

    for (let i = 0; i < neededIds.length; i += 500) {
      const rows = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(and(baseFilter, inArray(mediaItems.id, neededIds.slice(i, i + 500))))
        .all();
      for (const r of rows) {
        itemById.set(r.id, PhotoService.formatMediaItem(r));
      }
    }

    const groups: NearDuplicateGroupRecord[] = [];
    for (const g of topGroups) {
      const items = g.memberIds
        .map((id) => itemById.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      if (items.length < 2) continue;
      groups.push({
        id: g.id,
        kind: g.kind,
        similarity: g.similarity,
        reclaimableBytes: g.reclaimableBytes,
        count: items.length,
        items,
      });
    }

    return {
      groups,
      totalGroups,
      totalExtraItems,
      totalReclaimableBytes,
      hasEmbeddings,
    };
  }

  public static async getPixelDuplicates(
    spaceId: string
  ): Promise<PixelDuplicatesResponse> {
    return PixelDuplicatesService.getPixelDuplicates(spaceId);
  }

  public static async backfillMissingPerceptualHashes(
    spaceId: string
  ): Promise<BackfillPerceptualHashesResult> {
    return PixelDuplicatesService.backfillMissingPerceptualHashes(spaceId);
  }

  public static async dismissDuplicateGroup(
    spaceId: string,
    mediaIds: string[]
  ): Promise<DismissDuplicateGroupResponse> {
    const res = await PixelDuplicatesService.dismissDuplicateGroup(spaceId, mediaIds);
    this.nearDuplicatesCache.delete(spaceId);
    return res;
  }

  public static async backfillMissingHashes(spaceId: string): Promise<BackfillHashesResult> {
    const targets = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          isNull(mediaItems.trashedAt),
          isNull(mediaItems.hash)
        )
      )
      .all();

    let scannedCount = 0;
    let updatedCount = 0;
    let errorsCount = 0;

    const BATCH_SIZE = 32;
    const CONCURRENCY = 8;

    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const slice = targets.slice(i, i + BATCH_SIZE);
      const updates: { id: string; hash: string }[] = [];

      let idx = 0;
      const worker = async () => {
        while (idx < slice.length) {
          const item = slice[idx++];
          scannedCount++;
          if (!existsSync(item.absolutePath)) {
            errorsCount++;
            continue;
          }
          const hash = await computeFileHash(item.absolutePath);
          if (hash) {
            updates.push({ id: item.id, hash });
          } else {
            errorsCount++;
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, slice.length) }, () => worker())
      );

      if (updates.length > 0) {
        db.transaction((tx) => {
          const now = new Date();
          for (const upd of updates) {
            tx.update(mediaItems)
              .set({ hash: upd.hash, updatedAt: now })
              .where(eq(mediaItems.id, upd.id))
              .run();
          }
        });
        updatedCount += updates.length;
      }
    }

    if (updatedCount > 0) {
      this.invalidateSummaryCache(spaceId);
    }

    return {
      scannedCount,
      updatedCount,
      errorsCount,
    };
  }
}
