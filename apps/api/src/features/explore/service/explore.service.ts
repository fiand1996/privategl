import { existsSync } from "node:fs";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, sqlite } from "../../../common/db/index.js";
import { buildPaginationMeta } from "../../../common/utils/index.js";
import { yieldToEventLoop } from "../../../common/utils/async.utils.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { GeocodingService } from "../../photos/service/geocoding.service.js";
import { computeFileHash } from "../../libraries/service/scanner.service.js";
import { mediaEmbeddings } from "../../ml/schema/ml.schema.js";
import { PeopleService } from "../../people/service/people.service.js";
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
  ExploreDuplicatesSummaryResponse,
  ExploreHighlightsResponse,
  ExplorePeopleSummaryResponse,
  GearStatsSummary,
  MediaType,
  NearDuplicateGroupRecord,
  NearDuplicateKind,
  NearDuplicatesResponse,
  PaginatedItemsResponse,
  PixelDuplicatesResponse,
  PlaceSummary,
  SseEventType,
} from "@repo/contracts";
import type { ExploreListQueryInput } from "../dto/explore.dto.js";
import { canonicalPairKey } from "../helper/perceptual-hash.helper.js";
import { ExploreRollupService } from "./explore-rollup.service.js";
import { PixelDuplicatesService } from "./pixel-duplicates.service.js";

const SPACE_HAS_PLACES_SQL = `
  SELECT 1
  FROM media_items
  WHERE space_id = ? AND location_country IS NOT NULL AND location_city IS NOT NULL
  LIMIT 1
`;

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

const EXPLORE_CACHE_TTL_MS = 5 * 60_000;

export class ExploreService {
  private static pendingNearDuplicates = new Map<string, Promise<NearDuplicatesResponse>>();
  private static nearDuplicatesCache = new Map<
    string,
    { data: NearDuplicatesResponse; expiresAt: number }
  >();
  private static cacheListenerRegistered = false;

  private static ensureCacheListener(): void {
    ExploreRollupService.ensureInitialized();
    if (this.cacheListenerRegistered) return;
    this.cacheListenerRegistered = true;
    sseManager.onBroadcast((event, data) => {
      if (
        event === SseEventType.PING ||
        event === SseEventType.SYSTEM_NOTICE ||
        event === SseEventType.ML_UPDATED ||
        event === SseEventType.TAG_UPDATED ||
        event === SseEventType.PEOPLE_UPDATED ||
        event === SseEventType.ALBUM_UPDATED
      ) {
        return;
      }
      if (event === SseEventType.SCAN_PROGRESS) {
        const status = (data as { status?: string })?.status;
        if (status && status !== "completed" && status !== "failed") return;
      }
      const spaceId = (data as { spaceId?: string })?.spaceId;
      if (spaceId) {
        this.nearDuplicatesCache.delete(spaceId);
      } else {
        this.nearDuplicatesCache.clear();
      }
    });
  }

  public static async getHighlights(spaceId: string): Promise<ExploreHighlightsResponse> {
    this.ensureCacheListener();
    const snapshot = ExploreRollupService.readSnapshot(spaceId);
    if (snapshot?.highlights) {
      return snapshot.highlights;
    }
    const computed = ExploreRollupService.computeAndPersistNow(spaceId, ["highlights"]);
    return computed.highlights!;
  }

  public static async getDuplicatesSummary(
    spaceId: string
  ): Promise<ExploreDuplicatesSummaryResponse> {
    this.ensureCacheListener();
    const snapshot = ExploreRollupService.readSnapshot(spaceId);
    if (snapshot?.duplicates) {
      return snapshot.duplicates;
    }
    const computed = ExploreRollupService.computeAndPersistNow(spaceId, ["duplicates"]);
    return computed.duplicates!;
  }

  public static async getPeopleSummary(spaceId: string): Promise<ExplorePeopleSummaryResponse> {
    this.ensureCacheListener();
    const snapshot = ExploreRollupService.readSnapshot(spaceId);
    if (snapshot && snapshot.peopleCountsSyncedAt !== null) {
      const peopleRes = await PeopleService.list(spaceId, {
        page: 1,
        limit: 16,
        includeHidden: false,
        nonEmpty: true,
      });
      return {
        topPeople: peopleRes.items,
        totalPeopleCount: peopleRes.pagination.total,
        unassignedFacesCount: snapshot.unassignedFacesCount,
      };
    }

    const computed = ExploreRollupService.computeAndPersistNow(spaceId, ["people"]);
    const peopleRes = await PeopleService.list(spaceId, {
      page: 1,
      limit: 16,
      includeHidden: false,
      nonEmpty: true,
    });
    return {
      topPeople: peopleRes.items,
      totalPeopleCount: peopleRes.pagination.total,
      unassignedFacesCount: computed.unassignedFacesCount ?? 0,
    };
  }

  public static async getGear(spaceId: string): Promise<GearStatsSummary> {
    this.ensureCacheListener();
    const snapshot = ExploreRollupService.readSnapshot(spaceId);
    if (snapshot?.gear) {
      return snapshot.gear;
    }
    const computed = ExploreRollupService.computeAndPersistNow(spaceId, ["gear"]);
    return computed.gear!;
  }

  public static async listPlaces(
    spaceId: string,
    query: ExploreListQueryInput
  ): Promise<PaginatedItemsResponse<PlaceSummary>> {
    // Fast O(log N) probe via covering index idx_media_space_location: skips non-geotagged Spaces in <0.1ms
    if (sqlite.prepare(SPACE_HAS_PLACES_SQL).get(spaceId) === undefined) {
      return {
        items: [],
        pagination: buildPaginationMeta(query.page, query.limit, 0),
      };
    }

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
        latestComposite: sql<string | null>`max(printf('%016d', COALESCE(${mediaItems.takenAt}, ${mediaItems.createdAt}) + 10000000000000) || ':' || ${mediaItems.id})`,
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
    ExploreRollupService.scheduleRebuild(spaceId, ["highlights"], { delayMs: 200 });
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
          expiresAt: Date.now() + EXPLORE_CACHE_TTL_MS,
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
      ExploreRollupService.scheduleRebuild(spaceId, ["duplicates"], { delayMs: 200 });
    }

    return {
      scannedCount,
      updatedCount,
      errorsCount,
    };
  }
}
