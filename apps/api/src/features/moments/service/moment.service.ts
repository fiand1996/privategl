import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, lte, sql, type SQLWrapper } from "drizzle-orm";
import { db, sqlite } from "../../../common/db/index.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { momentDismissals } from "../schema/moment.schema.js";
import { MomentDetailQueryInput, QueryMomentsInput } from "../dto/moment.dto.js";
import {
  DateGrouping,
  MediaTimelineView,
  MediaType,
  MomentCoverSummary,
  MomentDetailResponse,
  MomentKind,
  MomentsListResponse,
  SseEventType,
} from "@repo/contracts";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { BadRequestError, NotFoundError } from "../../../common/errors/index.js";

import {
  formatShortDate,
  formatMonthLabel,
  b64uEncode,
  b64uDecode,
  resolveLocalCalendar,
  localDayBoundsUtc,
  localMonthBoundsUtc,
} from "../helper/moment.helper.js";

const LARGE_MOMENT_COVER_THRESHOLD = 2000;

const MONTHLY_BUCKETS_SQL = `
  SELECT
    strftime('%Y-%m', (taken_at + ?) / 1000, 'unixepoch') AS ym,
    COUNT(*) AS cnt
  FROM media_items
  WHERE space_id = ? AND is_archived = 0 AND trashed_at IS NULL AND taken_at IS NOT NULL
  GROUP BY ym
  ORDER BY ym DESC
`;

const RANGE_COUNT_SQL = `
  SELECT COUNT(*) AS cnt
  FROM media_items
  WHERE space_id = ? AND is_archived = 0 AND trashed_at IS NULL
    AND taken_at >= ? AND taken_at <= ?
`;

const SPACE_HAS_PLACES_SQL = `
  SELECT 1
  FROM media_items
  WHERE space_id = ? AND location_country IS NOT NULL AND location_city IS NOT NULL
  LIMIT 1
`;

const TRIP_CLUSTERS_SQL = `
  SELECT
    strftime('%Y-%m', (taken_at + ?) / 1000, 'unixepoch') AS ym,
    location_city AS city,
    MAX(location_state) AS state,
    location_country AS country,
    COUNT(*) AS cnt,
    SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) AS favCount,
    MAX(rating) AS maxRating,
    MAX(taken_at) AS maxTakenAtMs
  FROM media_items
  WHERE space_id = ?
    AND location_country IS NOT NULL
    AND location_city IS NOT NULL
    AND +is_archived = 0
    AND +trashed_at IS NULL
    AND +taken_at IS NOT NULL
  GROUP BY ym, location_city, location_country
  HAVING COUNT(*) >= 5
  ORDER BY
    (SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) * 5 + COUNT(*) + CASE WHEN MAX(rating) = 5 THEN 10 ELSE 0 END) DESC,
    MAX(taken_at) DESC
  LIMIT 8
`;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

const MOMENTS_CACHE_TTL_MS = 5 * 60_000;

export class MomentService {
  private static momentsCache = new Map<
    string,
    { data: MomentsListResponse; expiresAt: number }
  >();
  private static cacheListenerRegistered = false;

  private static ensureCacheListener(): void {
    if (this.cacheListenerRegistered) return;
    this.cacheListenerRegistered = true;
    sseManager.onBroadcast((event, data) => {
      if (
        event === SseEventType.PING ||
        event === SseEventType.SYSTEM_NOTICE ||
        event === SseEventType.TAG_UPDATED ||
        event === SseEventType.PEOPLE_UPDATED ||
        event === SseEventType.ML_UPDATED
      ) {
        return;
      }
      if (event === SseEventType.SCAN_PROGRESS) {
        const status = (data as { status?: string })?.status;
        if (status && status !== "completed" && status !== "failed") return;
      }
      const spaceId = (data as { spaceId?: string })?.spaceId;
      this.invalidateCache(spaceId);
    });
  }

  public static invalidateCache(spaceId?: string): void {
    if (!spaceId) {
      this.momentsCache.clear();
      return;
    }
    const prefix = `${spaceId}:`;
    for (const key of this.momentsCache.keys()) {
      if (key.startsWith(prefix)) {
        this.momentsCache.delete(key);
      }
    }
  }

  private static pickBestCover(conditions: (SQLWrapper | undefined)[]) {
    return db
      .select({
        id: mediaItems.id,
        aspectRatio: mediaItems.aspectRatio,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .orderBy(
        desc(mediaItems.isFavorite),
        desc(mediaItems.rating),
        desc(sql`CASE WHEN ${mediaItems.mediaType} = 'photo' THEN 1 ELSE 0 END`),
        desc(mediaItems.takenAt),
        desc(mediaItems.id)
      )
      .limit(1)
      .get();
  }

  private static pickBestCoverForBucket(
    conditions: (SQLWrapper | undefined)[],
    estimatedCount: number,
    spaceHasFavorites: boolean
  ) {
    if (estimatedCount <= LARGE_MOMENT_COVER_THRESHOLD) {
      return this.pickBestCover(conditions);
    }

    // For very large bulk-imported buckets (e.g. 10k+ artworks in one month), avoid
    // sorting tens of thousands of heap rows: check favorites via idx_media_space_fav_active
    // first, otherwise grab the newest photo via idx_media_space_active_taken (O(log N)).
    if (spaceHasFavorites) {
      const favCover = this.pickBestCover([...conditions, eq(mediaItems.isFavorite, true)]);
      if (favCover) return favCover;
    }

    const latestPhoto = db
      .select({
        id: mediaItems.id,
        aspectRatio: mediaItems.aspectRatio,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(and(...conditions, eq(mediaItems.mediaType, MediaType.PHOTO)))
      .orderBy(desc(mediaItems.takenAt), desc(mediaItems.id))
      .limit(1)
      .get();
    if (latestPhoto) return latestPhoto;

    return db
      .select({
        id: mediaItems.id,
        aspectRatio: mediaItems.aspectRatio,
        mediaType: mediaItems.mediaType,
      })
      .from(mediaItems)
      .where(and(...conditions))
      .orderBy(desc(mediaItems.takenAt), desc(mediaItems.id))
      .limit(1)
      .get();
  }

  public static list(
    spaceId: string,
    userId: string,
    query: QueryMomentsInput
  ): MomentsListResponse {
    this.ensureCacheListener();
    const { year, month, day, localShiftMs } = resolveLocalCalendar(
      query.localDate,
      query.tzOffsetMinutes
    );
    const cacheKey = `${spaceId}:${userId}:${year}-${pad2(month)}-${pad2(day)}:${localShiftMs}:${query.includeDismissed ? 1 : 0}`;
    const cached = this.momentsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const activeFilter = and(eq(mediaItems.spaceId, spaceId), activeMediaCondition())!;
    const generated: MomentCoverSummary[] = [];
    const seenKeys = new Set<string>();

    const mm = pad2(month);
    const dd = pad2(day);
    const exactMmdd = `${mm}-${dd}`;
    const currentYm = `${year}-${mm}`;

    // Fast O(log N) probe for large-bucket cover selection
    const spaceHasFavorites =
      db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(activeFilter, eq(mediaItems.isFavorite, true)))
        .limit(1)
        .get() !== undefined;

    // Single covering-index scan on idx_media_space_active_taken (0 heap table reads)
    const monthlyBuckets = sqlite
      .prepare(MONTHLY_BUCKETS_SQL)
      .all(localShiftMs, spaceId) as Array<{ ym: string | null; cnt: number }>;

    const exactCandidateYears = new Set<number>();
    const windowCandidateYears = new Set<number>();
    for (const bucket of monthlyBuckets) {
      if (!bucket.ym || bucket.cnt <= 0) continue;
      const bYear = Number(bucket.ym.slice(0, 4));
      const bMonth = Number(bucket.ym.slice(5, 7));
      if (!Number.isFinite(bYear) || !Number.isFinite(bMonth)) continue;

      if (bYear < year && bMonth === month) {
        exactCandidateYears.add(bYear);
        windowCandidateYears.add(bYear);
      } else {
        // Handle ±3 day window across month/year boundaries
        if (month === 1 && day <= 3 && bMonth === 12 && bYear + 1 < year) {
          windowCandidateYears.add(bYear + 1);
        } else if (month === 12 && day >= 29 && bMonth === 1 && bYear - 1 < year) {
          windowCandidateYears.add(bYear - 1);
        } else if (bYear < year && (bMonth === month - 1 || bMonth === month + 1)) {
          windowCandidateYears.add(bYear);
        }
      }
    }

    const rangeCountStmt = sqlite.prepare(RANGE_COUNT_SQL);

    // 1. Tier 1: On This Day (exact calendar day in past years; fallback ±3 days if empty)
    const exactMatches: Array<{ targetYear: number; count: number; bounds: { start: Date; end: Date } }> = [];
    for (const targetYear of Array.from(exactCandidateYears).sort((a, b) => b - a)) {
      if (exactMatches.length >= 8) break;
      const bounds = localDayBoundsUtc(targetYear, month, day, localShiftMs, 0, 0);
      const count =
        (
          rangeCountStmt.get(spaceId, bounds.start.getTime(), bounds.end.getTime()) as
            | { cnt: number }
            | undefined
        )?.cnt ?? 0;
      if (count > 0) {
        exactMatches.push({ targetYear, count, bounds });
      }
    }

    const isWindowFallback = exactMatches.length === 0;
    const onThisDayMatches = isWindowFallback
      ? (() => {
          const matches: Array<{ targetYear: number; count: number; bounds: { start: Date; end: Date } }> = [];
          for (const targetYear of Array.from(windowCandidateYears).sort((a, b) => b - a)) {
            if (matches.length >= 6) break;
            const bounds = localDayBoundsUtc(targetYear, month, day, localShiftMs, -3, 3);
            const count =
              (
                rangeCountStmt.get(spaceId, bounds.start.getTime(), bounds.end.getTime()) as
                  | { cnt: number }
                  | undefined
              )?.cnt ?? 0;
            if (count > 0) {
              matches.push({ targetYear, count, bounds });
            }
          }
          return matches;
        })()
      : exactMatches;

    for (const entry of onThisDayMatches) {
      const { targetYear, count, bounds } = entry;
      const yearsAgo = year - targetYear;
      const key = isWindowFallback
        ? `on-this-day-w3:${targetYear}-${exactMmdd}`
        : `on-this-day:${targetYear}-${exactMmdd}`;
      if (seenKeys.has(key)) continue;

      const cover = this.pickBestCoverForBucket(
        [activeFilter, gte(mediaItems.takenAt, bounds.start), lte(mediaItems.takenAt, bounds.end)],
        count,
        spaceHasFavorites
      );
      if (!cover) continue;
      seenKeys.add(key);

      generated.push({
        id: key,
        kind: MomentKind.ON_THIS_DAY,
        title: yearsAgo === 1 ? "1 Year Ago" : `${yearsAgo} Years Ago`,
        subtitle: isWindowFallback
          ? `Around ${formatShortDate(targetYear, month, day)}`
          : formatShortDate(targetYear, month, day),
        coverMediaId: cover.id,
        coverAspectRatio: cover.aspectRatio,
        coverMediaType: cover.mediaType as MediaType,
        itemCount: count,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo,
        locationLabel: null,
      });
    }

    // 2. Tier 2: Trip & Place Moments (O(log N) probe skips non-geotagged Spaces completely)
    const spaceHasPlaces = sqlite.prepare(SPACE_HAS_PLACES_SQL).get(spaceId) !== undefined;
    const tripCandidates = spaceHasPlaces
      ? (sqlite
          .prepare(TRIP_CLUSTERS_SQL)
          .all(localShiftMs, spaceId) as Array<{
          ym: string;
          city: string;
          state: string | null;
          country: string;
          cnt: number;
          favCount: number;
          maxRating: number;
          maxTakenAtMs: number;
        }>)
      : [];

    for (const trip of tripCandidates) {
      const [tYear, tMonth] = trip.ym.split("-").map(Number);
      if (!tYear || !tMonth) continue;

      const bounds = localMonthBoundsUtc(tYear, tMonth, localShiftMs);
      const key = `trip:${trip.ym}:${b64uEncode(trip.country || "")}:${b64uEncode(trip.city)}`;
      if (seenKeys.has(key)) continue;

      const coverConditions: (SQLWrapper | undefined)[] = [
        activeFilter,
        eq(mediaItems.locationCity, trip.city),
        gte(mediaItems.takenAt, bounds.start),
        lte(mediaItems.takenAt, bounds.end),
      ];
      if (trip.country) {
        coverConditions.push(eq(mediaItems.locationCountry, trip.country));
      }
      const cover = this.pickBestCoverForBucket(coverConditions, trip.cnt, spaceHasFavorites);
      if (!cover) continue;
      seenKeys.add(key);

      const placeSuffix = trip.state || trip.country;
      generated.push({
        id: key,
        kind: MomentKind.TRIP,
        title: trip.city,
        subtitle: placeSuffix
          ? `${formatMonthLabel(tYear, tMonth)} · ${placeSuffix}`
          : formatMonthLabel(tYear, tMonth),
        coverMediaId: cover.id,
        coverAspectRatio: cover.aspectRatio,
        coverMediaType: cover.mediaType as MediaType,
        itemCount: trip.cnt,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo: null,
        locationLabel: placeSuffix ? `${trip.city}, ${placeSuffix}` : trip.city,
      });
    }

    // 3. Tier 3: Monthly Highlights (reuses covering-index monthlyBuckets)
    const monthlyCandidates = monthlyBuckets
      .filter((b): b is { ym: string; cnt: number } => Boolean(b.ym) && b.cnt >= 4)
      .slice(0, 16);

    for (const mc of monthlyCandidates) {
      if (generated.length >= 16) break;
      if (mc.ym === currentYm && generated.length >= 3) continue;

      const [mYear, mMonth] = mc.ym.split("-").map(Number);
      if (!mYear || !mMonth) continue;

      const bounds = localMonthBoundsUtc(mYear, mMonth, localShiftMs);
      const key = `monthly:${mc.ym}`;
      if (seenKeys.has(key)) continue;

      const cover = this.pickBestCoverForBucket(
        [activeFilter, gte(mediaItems.takenAt, bounds.start), lte(mediaItems.takenAt, bounds.end)],
        mc.cnt,
        spaceHasFavorites
      );
      if (!cover) continue;
      seenKeys.add(key);

      generated.push({
        id: key,
        kind: MomentKind.MONTHLY_HIGHLIGHT,
        title: formatMonthLabel(mYear, mMonth),
        subtitle: "Monthly Highlights",
        coverMediaId: cover.id,
        coverAspectRatio: cover.aspectRatio,
        coverMediaType: cover.mediaType as MediaType,
        itemCount: mc.cnt,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo: null,
        locationLabel: null,
      });
    }

    // 4. Tier 4: Gentle fallback for tiny/brand-new libraries (<4 items or no takenAt)
    if (generated.length === 0) {
      const totalActiveCount =
        db
          .select({ count: sql<number>`count(*)` })
          .from(mediaItems)
          .where(activeFilter)
          .get()?.count ?? 0;

      if (totalActiveCount > 0) {
        const recentCover = this.pickBestCoverForBucket(
          [activeFilter],
          totalActiveCount,
          spaceHasFavorites
        );
        if (recentCover) {
          const nowIso = new Date().toISOString();
          generated.push({
            id: "recent:highlights",
            kind: MomentKind.RECENT_HIGHLIGHT,
            title: "Recent Captures",
            subtitle: "Latest highlights in your Space",
            coverMediaId: recentCover.id,
            coverAspectRatio: recentCover.aspectRatio,
            coverMediaType: recentCover.mediaType as MediaType,
            itemCount: totalActiveCount,
            dateFrom: nowIso,
            dateTo: nowIso,
            yearsAgo: null,
            locationLabel: null,
          });
        }
      }
    }

    const dismissedRows = db
      .select({ momentKey: momentDismissals.momentKey })
      .from(momentDismissals)
      .where(and(eq(momentDismissals.spaceId, spaceId), eq(momentDismissals.userId, userId)))
      .all();
    const dismissedSet = new Set(dismissedRows.map((d) => d.momentKey));

    let dismissedCount = 0;
    const moments: MomentCoverSummary[] = [];

    for (const item of generated) {
      const isDismissed = dismissedSet.has(item.id);
      if (isDismissed) dismissedCount++;
      if (!isDismissed || query.includeDismissed) {
        moments.push({ ...item, isDismissed });
      }
    }

    const result: MomentsListResponse = {
      moments,
      dismissedCount,
    };
    this.momentsCache.set(cacheKey, {
      data: result,
      expiresAt: Date.now() + MOMENTS_CACHE_TTL_MS,
    });
    return result;
  }

  private static resolveMomentSpec(
    spaceId: string,
    momentKey: string,
    localShiftMs: number
  ): {
    conditions: (SQLWrapper | undefined)[];
    buildSummary: (count: number, cover: { id: string; aspectRatio: number | null; mediaType: MediaType }) => MomentCoverSummary;
  } {
    const parts = momentKey.split(":");
    const prefix = parts[0];

    if ((prefix === "on-this-day" || prefix === "on-this-day-w3") && parts[1]) {
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parts[1]);
      if (match) {
        const targetYear = Number(match[1]);
        const targetMonth = Number(match[2]);
        const targetDay = Number(match[3]);
        const isWindow = prefix === "on-this-day-w3";
        const bounds = localDayBoundsUtc(
          targetYear,
          targetMonth,
          targetDay,
          localShiftMs,
          isWindow ? -3 : 0,
          isWindow ? 3 : 0
        );
        const nowShifted = new Date(Date.now() + localShiftMs);
        const yearsAgo = Math.max(1, nowShifted.getUTCFullYear() - targetYear);

        return {
          conditions: [
            eq(mediaItems.spaceId, spaceId),
            activeMediaCondition(),
            gte(mediaItems.takenAt, bounds.start),
            lte(mediaItems.takenAt, bounds.end),
          ],
          buildSummary: (count, cover) => ({
            id: momentKey,
            kind: MomentKind.ON_THIS_DAY,
            title: yearsAgo === 1 ? "1 Year Ago" : `${yearsAgo} Years Ago`,
            subtitle: isWindow
              ? `Around ${formatShortDate(targetYear, targetMonth, targetDay)}`
              : formatShortDate(targetYear, targetMonth, targetDay),
            coverMediaId: cover.id,
            coverAspectRatio: cover.aspectRatio,
            coverMediaType: cover.mediaType,
            itemCount: count,
            dateFrom: bounds.start.toISOString(),
            dateTo: bounds.end.toISOString(),
            yearsAgo,
            locationLabel: null,
          }),
        };
      }
    }

    if (prefix === "trip" && parts.length >= 4) {
      const ymMatch = /^(\d{4})-(\d{2})$/.exec(parts[1]);
      const country = b64uDecode(parts[2]);
      const city = b64uDecode(parts[3]);
      if (ymMatch && city) {
        const tYear = Number(ymMatch[1]);
        const tMonth = Number(ymMatch[2]);
        const bounds = localMonthBoundsUtc(tYear, tMonth, localShiftMs);
        const conditions: (SQLWrapper | undefined)[] = [
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition(),
          gte(mediaItems.takenAt, bounds.start),
          lte(mediaItems.takenAt, bounds.end),
          eq(mediaItems.locationCity, city),
          country ? eq(mediaItems.locationCountry, country) : undefined,
        ];
        return {
          conditions,
          buildSummary: (count, cover) => ({
            id: momentKey,
            kind: MomentKind.TRIP,
            title: city,
            subtitle: country
              ? `${formatMonthLabel(tYear, tMonth)} · ${country}`
              : formatMonthLabel(tYear, tMonth),
            coverMediaId: cover.id,
            coverAspectRatio: cover.aspectRatio,
            coverMediaType: cover.mediaType,
            itemCount: count,
            dateFrom: bounds.start.toISOString(),
            dateTo: bounds.end.toISOString(),
            yearsAgo: null,
            locationLabel: country ? `${city}, ${country}` : city,
          }),
        };
      }
    }

    if (prefix === "monthly" && parts[1]) {
      const ymMatch = /^(\d{4})-(\d{2})$/.exec(parts[1]);
      if (ymMatch) {
        const mYear = Number(ymMatch[1]);
        const mMonth = Number(ymMatch[2]);
        const bounds = localMonthBoundsUtc(mYear, mMonth, localShiftMs);
        return {
          conditions: [
            eq(mediaItems.spaceId, spaceId),
            activeMediaCondition(),
            gte(mediaItems.takenAt, bounds.start),
            lte(mediaItems.takenAt, bounds.end),
          ],
          buildSummary: (count, cover) => ({
            id: momentKey,
            kind: MomentKind.MONTHLY_HIGHLIGHT,
            title: formatMonthLabel(mYear, mMonth),
            subtitle: "Monthly Highlights",
            coverMediaId: cover.id,
            coverAspectRatio: cover.aspectRatio,
            coverMediaType: cover.mediaType,
            itemCount: count,
            dateFrom: bounds.start.toISOString(),
            dateTo: bounds.end.toISOString(),
            yearsAgo: null,
            locationLabel: null,
          }),
        };
      }
    }

    if (momentKey === "recent:highlights") {
      const nowIso = new Date().toISOString();
      return {
        conditions: [eq(mediaItems.spaceId, spaceId), activeMediaCondition()],
        buildSummary: (count, cover) => ({
          id: momentKey,
          kind: MomentKind.RECENT_HIGHLIGHT,
          title: "Recent Captures",
          subtitle: "Latest highlights in your Space",
          coverMediaId: cover.id,
          coverAspectRatio: cover.aspectRatio,
          coverMediaType: cover.mediaType,
          itemCount: count,
          dateFrom: nowIso,
          dateTo: nowIso,
          yearsAgo: null,
          locationLabel: null,
        }),
      };
    }

    throw new BadRequestError(`Invalid moment identifier: ${momentKey}`);
  }

  public static async getDetail(
    spaceId: string,
    userId: string,
    momentKey: string,
    query: MomentDetailQueryInput
  ): Promise<MomentDetailResponse> {
    const { localShiftMs } = resolveLocalCalendar(undefined, query.tzOffsetMinutes);
    const spec = this.resolveMomentSpec(spaceId, momentKey, localShiftMs);

    const cover = this.pickBestCover(spec.conditions);
    if (!cover) {
      throw new NotFoundError("Moment not found or has no media items");
    }

    const timeline = await PhotoService.executeTimelineQuery(spec.conditions, {
      limit: query.limit,
      view: MediaTimelineView.LIBRARY,
      cursor: query.cursor,
      dateGrouping: DateGrouping.DAY,
    });

    const dismissed = db
      .select({ id: momentDismissals.id })
      .from(momentDismissals)
      .where(
        and(
          eq(momentDismissals.spaceId, spaceId),
          eq(momentDismissals.userId, userId),
          eq(momentDismissals.momentKey, momentKey)
        )
      )
      .get();

    const summary = spec.buildSummary(
      timeline.totalItems >= 0 ? timeline.totalItems : 0,
      cover
    );
    summary.isDismissed = Boolean(dismissed);

    return {
      moment: summary,
      groups: timeline.groups,
      nextCursor: timeline.nextCursor,
      hasMore: timeline.hasMore,
      totalItems: timeline.totalItems,
    };
  }

  public static dismiss(spaceId: string, userId: string, momentKey: string): void {
    db.insert(momentDismissals)
      .values({
        id: randomUUID(),
        spaceId,
        userId,
        momentKey,
      })
      .onConflictDoNothing()
      .run();
    this.invalidateCache(spaceId);
  }

  public static restore(spaceId: string, userId: string, momentKey: string): void {
    db.delete(momentDismissals)
      .where(
        and(
          eq(momentDismissals.spaceId, spaceId),
          eq(momentDismissals.userId, userId),
          eq(momentDismissals.momentKey, momentKey)
        )
      )
      .run();
    this.invalidateCache(spaceId);
  }
}
