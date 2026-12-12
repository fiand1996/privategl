import type BetterSqlite3 from "better-sqlite3";
import {
  ExploreDuplicatesSummaryResponse,
  ExploreHighlightsResponse,
  GearStatsSummary,
  MediaTopic,
  SmartTopicSummary,
} from "@repo/contracts";

export type ExploreRollupDomain =
  | "highlights"
  | "duplicates"
  | "gear"
  | "tags"
  | "people";

export const ALL_ROLLUP_DOMAINS: readonly ExploreRollupDomain[] = [
  "highlights",
  "duplicates",
  "gear",
  "tags",
  "people",
] as const;

export interface ExploreRollupComputeResult {
  highlights?: ExploreHighlightsResponse;
  duplicates?: ExploreDuplicatesSummaryResponse;
  gear?: GearStatsSummary;
  tagCounts?: Array<[string, number]>;
  peopleCounts?: Array<[string, number]>;
  unassignedFacesCount?: number;
}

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

const EXPLORE_HIGHLIGHTS_SQL = `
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
    COALESCE(MAX(CASE WHEN camera_model IS NOT NULL OR lens_model IS NOT NULL OR focal_length IS NOT NULL OR aperture IS NOT NULL OR iso IS NOT NULL THEN 1 ELSE 0 END), 0) AS hasExifGear
  FROM media_items
  WHERE space_id = ? AND is_archived = 0 AND trashed_at IS NULL
`;

const TOTAL_ALBUMS_SQL = `
  SELECT count(*) AS count
  FROM albums
  WHERE space_id = ?
`;

const DUPLICATES_SUMMARY_SQL = `
  SELECT
    count(*) AS cnt,
    max(size_bytes) AS sizeBytes
  FROM media_items
  WHERE space_id = ? AND trashed_at IS NULL AND hash IS NOT NULL
  GROUP BY hash
  HAVING count(*) > 1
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

const SPACE_HAS_ARCHIVED_SQL = `
  SELECT 1 FROM media_items WHERE space_id = ? AND is_archived = 1 LIMIT 1
`;

const SPACE_HAS_TRASHED_SQL = `
  SELECT 1 FROM media_items WHERE space_id = ? AND trashed_at IS NOT NULL LIMIT 1
`;

const TAG_COUNTS_NO_HIDDEN_SQL = `
  SELECT tags.id AS id, count(media_tags.media_id) AS cnt
  FROM tags
  LEFT JOIN media_tags ON tags.id = media_tags.tag_id
  WHERE tags.space_id = ?
  GROUP BY tags.id
`;

const TAG_COUNTS_WITH_HIDDEN_SQL = `
  SELECT tags.id AS id, count(media_items.id) AS cnt
  FROM tags
  LEFT JOIN media_tags ON tags.id = media_tags.tag_id
  LEFT JOIN media_items
    ON media_tags.media_id = media_items.id
    AND media_items.space_id = ?
    AND media_items.is_archived = 0
    AND media_items.trashed_at IS NULL
  WHERE tags.space_id = ?
  GROUP BY tags.id
`;

const PEOPLE_COUNTS_SQL = `
  SELECT people.id AS id, count(media_items.id) AS cnt
  FROM people
  LEFT JOIN media_faces ON people.id = media_faces.person_id
  LEFT JOIN media_items
    ON media_faces.media_id = media_items.id
    AND media_items.space_id = ?
    AND media_items.is_archived = 0
    AND media_items.trashed_at IS NULL
  WHERE people.space_id = ?
  GROUP BY people.id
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

interface HighlightsAggRow {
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
}

function extractCompositeId(composite: string | null | undefined): string | null {
  if (!composite) return null;
  const idx = composite.indexOf(":");
  return idx >= 0 ? composite.slice(idx + 1) : null;
}

function incrementMapCount<K>(map: Map<K, number>, key: K): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export function computeHighlightsOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string
): { highlights: ExploreHighlightsResponse; hasExifGear: boolean } {
  const agg = sqliteDb.prepare(EXPLORE_HIGHLIGHTS_SQL).get(spaceId) as HighlightsAggRow;
  const totalAlbums =
    (sqliteDb.prepare(TOTAL_ALBUMS_SQL).get(spaceId) as { count: number } | undefined)?.count ??
    0;

  const ratingDistribution = [
    { rating: 1, count: agg.rating1 },
    { rating: 2, count: agg.rating2 },
    { rating: 3, count: agg.rating3 },
    { rating: 4, count: agg.rating4 },
    { rating: 5, count: agg.rating5 },
  ];

  const topics: SmartTopicSummary[] = [
    {
      id: MediaTopic.RAW,
      title: "Camera RAW",
      description: "Uncompressed sensor negatives (DNG, CR2, NEF, ARW)",
      count: agg.rawCount,
    },
    {
      id: MediaTopic.PANORAMAS,
      title: "Panoramas",
      description: "Ultra-wide images with 2:1+ aspect ratio",
      count: agg.panoramasCount,
    },
    {
      id: MediaTopic.SPHERE_360,
      title: "360° Spheres",
      description: "Interactive 360° equirectangular spherical panoramas",
      count: agg.sphere360Count,
    },
    {
      id: MediaTopic.VERTICAL,
      title: "Vertical Shots",
      description: "Portrait orientation photos (ratio 0.85 or taller)",
      count: agg.verticalCount,
    },
    {
      id: MediaTopic.GEOTAGGED,
      title: "Geotagged",
      description: "Media with embedded GPS location coordinates",
      count: agg.geotaggedCount,
    },
    {
      id: MediaTopic.LONG_EXPOSURE,
      title: "Long Exposures",
      description: "EXIF shutter speed of 1 second or longer",
      count: agg.longExposureCount,
    },
    {
      id: MediaTopic.NIGHT,
      title: "High ISO (3200+)",
      description: "Low-light / high-sensitivity shots at ISO 3200+",
      count: agg.nightCount,
    },
    {
      id: MediaTopic.VIDEOS,
      title: "Motion Videos",
      description: "All captured video reels and recordings",
      count: agg.totalVideos,
    },
  ];

  return {
    highlights: {
      totalPhotos: agg.totalPhotos,
      totalVideos: agg.totalVideos,
      totalFavorites: agg.totalFavorites,
      totalWithOcr: agg.totalWithOcr,
      favoriteCoverId: extractCompositeId(agg.favoriteCoverComposite),
      topRatedCoverId: extractCompositeId(agg.topRatedCoverComposite),
      videoCoverId: extractCompositeId(agg.videoCoverComposite),
      totalAlbums,
      ratingDistribution,
      topics,
      geotaggedPendingPlacesCount: agg.geotaggedPendingPlacesCount,
    },
    hasExifGear: agg.hasExifGear > 0,
  };
}

export function computeDuplicatesSummaryOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string
): ExploreDuplicatesSummaryResponse {
  const rows = sqliteDb.prepare(DUPLICATES_SUMMARY_SQL).all(spaceId) as Array<{
    cnt: number;
    sizeBytes: number | null;
  }>;

  let duplicateGroupsCount = 0;
  let duplicateReclaimableBytes = 0;
  for (const row of rows) {
    duplicateGroupsCount++;
    duplicateReclaimableBytes += Math.max(0, row.cnt - 1) * (row.sizeBytes || 0);
  }

  return {
    duplicateGroupsCount,
    duplicateReclaimableBytes,
  };
}

export function computeGearOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string
): GearStatsSummary {
  const cameraMap = new Map<string, number>();
  const lensMap = new Map<string, number>();
  const focalMap = new Map<number, number>();
  const apertureMap = new Map<number, number>();
  const isoMap = new Map<number, number>();

  const exifIter = sqliteDb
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

  return {
    cameras: Array.from(cameraMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([camera, count]) => ({ camera: camera || "Unknown", count })),
    lenses: Array.from(lensMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([lens, count]) => ({ lens: lens || "Unknown", count })),
    focalLengths: Array.from(focalMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([focal, count]) => ({ range: `${focal}mm`, count })),
    apertures: Array.from(apertureMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([aperture, count]) => ({ aperture: `f/${aperture}`, count })),
    isos: Array.from(isoMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([iso, count]) => ({ range: `ISO ${iso}`, count })),
  };
}

export function computeTagCountsOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string
): Array<[string, number]> {
  const hasArchived = sqliteDb.prepare(SPACE_HAS_ARCHIVED_SQL).get(spaceId) !== undefined;
  const hasTrashed =
    !hasArchived && sqliteDb.prepare(SPACE_HAS_TRASHED_SQL).get(spaceId) !== undefined;

  const rows =
    hasArchived || hasTrashed
      ? (sqliteDb.prepare(TAG_COUNTS_WITH_HIDDEN_SQL).raw(true).all(spaceId, spaceId) as Array<
          [string, number]
        >)
      : (sqliteDb.prepare(TAG_COUNTS_NO_HIDDEN_SQL).raw(true).all(spaceId) as Array<
          [string, number]
        >);

  return rows;
}

export function computePeopleCountsOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string
): { peopleCounts: Array<[string, number]>; unassignedFacesCount: number } {
  const peopleCounts = sqliteDb
    .prepare(PEOPLE_COUNTS_SQL)
    .raw(true)
    .all(spaceId, spaceId) as Array<[string, number]>;

  const unassignedFacesCount =
    (
      sqliteDb.prepare(UNASSIGNED_FACES_COUNT_SQL).get(spaceId) as
        | { count: number }
        | undefined
    )?.count ?? 0;

  return { peopleCounts, unassignedFacesCount };
}

export function computeRollupDomainsOnDb(
  sqliteDb: BetterSqlite3.Database,
  spaceId: string,
  domains: readonly ExploreRollupDomain[]
): ExploreRollupComputeResult {
  const domainSet = new Set(domains);
  const result: ExploreRollupComputeResult = {};
  let knownHasExifGear: boolean | null = null;

  if (domainSet.has("highlights")) {
    const { highlights, hasExifGear } = computeHighlightsOnDb(sqliteDb, spaceId);
    result.highlights = highlights;
    knownHasExifGear = hasExifGear;
  }

  if (domainSet.has("duplicates")) {
    result.duplicates = computeDuplicatesSummaryOnDb(sqliteDb, spaceId);
  }

  if (domainSet.has("gear")) {
    if (knownHasExifGear === false) {
      result.gear = {
        cameras: [],
        lenses: [],
        focalLengths: [],
        apertures: [],
        isos: [],
      };
    } else {
      result.gear = computeGearOnDb(sqliteDb, spaceId);
    }
  }

  if (domainSet.has("tags")) {
    result.tagCounts = computeTagCountsOnDb(sqliteDb, spaceId);
  }

  if (domainSet.has("people")) {
    const { peopleCounts, unassignedFacesCount } = computePeopleCountsOnDb(sqliteDb, spaceId);
    result.peopleCounts = peopleCounts;
    result.unassignedFacesCount = unassignedFacesCount;
  }

  return result;
}
