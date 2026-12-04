import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, lte, sql, type SQLWrapper } from "drizzle-orm";
import { db } from "../../../common/db/index.js";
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
  buildWindowMmdds,
} from "../helper/moment.helper.js";

interface CoverCandidate {
  id: string;
  aspectRatio: number | null;
  mediaType: MediaType;
  isFav: number;
  rating: number;
  isPhoto: number;
  takenAtMs: number;
}

function isBetterCover(
  cand: CoverCandidate,
  best: CoverCandidate | null
): boolean {
  if (!best) return true;
  if (cand.isFav !== best.isFav) return cand.isFav > best.isFav;
  if (cand.rating !== best.rating) return cand.rating > best.rating;
  if (cand.isPhoto !== best.isPhoto) return cand.isPhoto > best.isPhoto;
  if (cand.takenAtMs !== best.takenAtMs) return cand.takenAtMs > best.takenAtMs;
  return cand.id > best.id;
}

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

    const generated: MomentCoverSummary[] = [];
    const seenKeys = new Set<string>();

    const mm = pad2(month);
    const dd = pad2(day);
    const exactMmdd = `${mm}-${dd}`;
    const windowMmddSet = new Set(buildWindowMmdds(year, month, day, 3));
    const currentYearStartMs = localDayBoundsUtc(year, 1, 1, localShiftMs).start.getTime();
    const currentYm = `${year}-${mm}`;

    // Single lightweight projection pass instead of 20-30 sequential queries & pickBestCover sorts
    const rows = db
      .select({
        id: mediaItems.id,
        takenAt: mediaItems.takenAt,
        isFavorite: mediaItems.isFavorite,
        rating: mediaItems.rating,
        mediaType: mediaItems.mediaType,
        aspectRatio: mediaItems.aspectRatio,
        locationCity: mediaItems.locationCity,
        locationState: mediaItems.locationState,
        locationCountry: mediaItems.locationCountry,
      })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, spaceId), activeMediaCondition()))
      .all();

    const exactYears = new Map<number, { count: number; cover: CoverCandidate }>();
    const windowYears = new Map<number, { count: number; cover: CoverCandidate }>();
    const trips = new Map<
      string,
      {
        ym: string;
        city: string;
        state: string | null;
        country: string | null;
        count: number;
        favCount: number;
        maxRating: number;
        maxTakenAtMs: number;
        cover: CoverCandidate;
      }
    >();
    const monthly = new Map<string, { count: number; cover: CoverCandidate }>();

    let totalActiveCount = 0;
    let recentCover: CoverCandidate | null = null;
    const tmpDate = new Date(0);

    for (const r of rows) {
      totalActiveCount++;
      const takenAtMs = r.takenAt ? r.takenAt.getTime() : 0;
      const cand: CoverCandidate = {
        id: r.id,
        aspectRatio: r.aspectRatio,
        mediaType: r.mediaType as MediaType,
        isFav: r.isFavorite ? 1 : 0,
        rating: r.rating || 0,
        isPhoto: r.mediaType === MediaType.PHOTO ? 1 : 0,
        takenAtMs,
      };

      if (isBetterCover(cand, recentCover)) {
        recentCover = cand;
      }

      if (!r.takenAt) continue;

      tmpDate.setTime(takenAtMs + localShiftMs);
      const y = tmpDate.getUTCFullYear();
      const mStr = pad2(tmpDate.getUTCMonth() + 1);
      const dStr = pad2(tmpDate.getUTCDate());
      const mmdd = `${mStr}-${dStr}`;
      const ym = `${y}-${mStr}`;

      if (takenAtMs < currentYearStartMs) {
        if (mmdd === exactMmdd) {
          const entry = exactYears.get(y);
          if (entry) {
            entry.count++;
            if (isBetterCover(cand, entry.cover)) entry.cover = cand;
          } else {
            exactYears.set(y, { count: 1, cover: cand });
          }
        } else if (windowMmddSet.has(mmdd)) {
          const entry = windowYears.get(y);
          if (entry) {
            entry.count++;
            if (isBetterCover(cand, entry.cover)) entry.cover = cand;
          } else {
            windowYears.set(y, { count: 1, cover: cand });
          }
        }
      }

      if (r.locationCity) {
        const tripKey = `${ym}\0${r.locationCity}\0${r.locationCountry || ""}`;
        const existingTrip = trips.get(tripKey);
        if (existingTrip) {
          existingTrip.count++;
          if (cand.isFav) existingTrip.favCount++;
          if (cand.rating > existingTrip.maxRating) existingTrip.maxRating = cand.rating;
          if (takenAtMs > existingTrip.maxTakenAtMs) existingTrip.maxTakenAtMs = takenAtMs;
          if (!existingTrip.state && r.locationState) existingTrip.state = r.locationState;
          if (isBetterCover(cand, existingTrip.cover)) existingTrip.cover = cand;
        } else {
          trips.set(tripKey, {
            ym,
            city: r.locationCity,
            state: r.locationState,
            country: r.locationCountry,
            count: 1,
            favCount: cand.isFav,
            maxRating: cand.rating,
            maxTakenAtMs: takenAtMs,
            cover: cand,
          });
        }
      }

      const mEntry = monthly.get(ym);
      if (mEntry) {
        mEntry.count++;
        if (isBetterCover(cand, mEntry.cover)) mEntry.cover = cand;
      } else {
        monthly.set(ym, { count: 1, cover: cand });
      }
    }

    // 1. Tier 1: On This Day (exact calendar day in past years; fallback ±3 days if empty)
    const isWindowFallback = exactYears.size === 0;
    const onThisDayEntries = Array.from(
      (isWindowFallback ? windowYears : exactYears).entries()
    )
      .filter(([targetYear, v]) => targetYear < year && v.count > 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, isWindowFallback ? 6 : 8);

    for (const [targetYear, entry] of onThisDayEntries) {
      const yearsAgo = year - targetYear;
      const bounds = isWindowFallback
        ? localDayBoundsUtc(targetYear, month, day, localShiftMs, -3, 3)
        : localDayBoundsUtc(targetYear, month, day, localShiftMs, 0, 0);

      const key = isWindowFallback
        ? `on-this-day-w3:${targetYear}-${exactMmdd}`
        : `on-this-day:${targetYear}-${exactMmdd}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      generated.push({
        id: key,
        kind: MomentKind.ON_THIS_DAY,
        title: yearsAgo === 1 ? "1 Year Ago" : `${yearsAgo} Years Ago`,
        subtitle: isWindowFallback
          ? `Around ${formatShortDate(targetYear, month, day)}`
          : formatShortDate(targetYear, month, day),
        coverMediaId: entry.cover.id,
        coverAspectRatio: entry.cover.aspectRatio,
        coverMediaType: entry.cover.mediaType,
        itemCount: entry.count,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo,
        locationLabel: null,
      });
    }

    // 2. Tier 2: Trip & Place Moments (locationCity + month clusters with >= 5 items)
    const tripCandidates = Array.from(trips.values())
      .filter((t) => t.count >= 5)
      .sort((a, b) => {
        const scoreA = a.favCount * 5 + a.count + (a.maxRating === 5 ? 10 : 0);
        const scoreB = b.favCount * 5 + b.count + (b.maxRating === 5 ? 10 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return b.maxTakenAtMs - a.maxTakenAtMs;
      })
      .slice(0, 8);

    for (const trip of tripCandidates) {
      const [tYear, tMonth] = trip.ym.split("-").map(Number);
      if (!tYear || !tMonth) continue;

      const bounds = localMonthBoundsUtc(tYear, tMonth, localShiftMs);
      const key = `trip:${trip.ym}:${b64uEncode(trip.country || "")}:${b64uEncode(trip.city)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const placeSuffix = trip.state || trip.country;
      generated.push({
        id: key,
        kind: MomentKind.TRIP,
        title: trip.city,
        subtitle: placeSuffix
          ? `${formatMonthLabel(tYear, tMonth)} · ${placeSuffix}`
          : formatMonthLabel(tYear, tMonth),
        coverMediaId: trip.cover.id,
        coverAspectRatio: trip.cover.aspectRatio,
        coverMediaType: trip.cover.mediaType,
        itemCount: trip.count,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo: null,
        locationLabel: placeSuffix ? `${trip.city}, ${placeSuffix}` : trip.city,
      });
    }

    // 3. Tier 3: Monthly Highlights
    const monthlyCandidates = Array.from(monthly.entries())
      .filter(([, v]) => v.count >= 4)
      .sort((a, b) => (b[0] > a[0] ? 1 : b[0] < a[0] ? -1 : 0))
      .slice(0, 12);

    for (const [ym, mc] of monthlyCandidates) {
      if (generated.length >= 16) break;
      if (ym === currentYm && generated.length >= 3) continue;

      const [mYear, mMonth] = ym.split("-").map(Number);
      if (!mYear || !mMonth) continue;

      const bounds = localMonthBoundsUtc(mYear, mMonth, localShiftMs);
      const key = `monthly:${ym}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      generated.push({
        id: key,
        kind: MomentKind.MONTHLY_HIGHLIGHT,
        title: formatMonthLabel(mYear, mMonth),
        subtitle: "Monthly Highlights",
        coverMediaId: mc.cover.id,
        coverAspectRatio: mc.cover.aspectRatio,
        coverMediaType: mc.cover.mediaType,
        itemCount: mc.count,
        dateFrom: bounds.start.toISOString(),
        dateTo: bounds.end.toISOString(),
        yearsAgo: null,
        locationLabel: null,
      });
    }

    // 4. Tier 4: Gentle fallback for tiny/brand-new libraries (<4 items)
    if (generated.length === 0 && totalActiveCount > 0 && recentCover) {
      const nowIso = new Date().toISOString();
      generated.push({
        id: "recent:highlights",
        kind: MomentKind.RECENT_HIGHLIGHT,
        title: "Recent Captures",
        subtitle: "Latest highlights in your Space",
        coverMediaId: recentCover.id,
        coverAspectRatio: recentCover.aspectRatio,
        coverMediaType: recentCover.mediaType,
        itemCount: totalActiveCount,
        dateFrom: nowIso,
        dateTo: nowIso,
        yearsAgo: null,
        locationLabel: null,
      });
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
