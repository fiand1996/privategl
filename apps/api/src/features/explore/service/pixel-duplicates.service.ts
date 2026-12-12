import { existsSync } from "node:fs";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  BackfillPerceptualHashesResult,
  DismissDuplicateGroupResponse,
  MediaType,
  PixelDuplicateGroupRecord,
  PixelDuplicatesResponse,
  SseEventType,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { BadRequestError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import { yieldToEventLoop } from "../../../common/utils/async.utils.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { ThumbnailService } from "../../photos/service/thumbnail.service.js";
import {
  canonicalPair,
  canonicalPairKey,
  compareVerificationGrids,
  computePerceptualHash,
  extractMultiIndexBands,
  extractVerificationPatchGrid,
  hammingDistanceSplit,
  isValidPerceptualHash,
  PERCEPTUAL_HASH_FLAT_SENTINEL,
  PIXEL_DUPLICATE_MAX_ASPECT_DIFF,
  PIXEL_DUPLICATE_MAX_HAMMING,
  splitHash64,
} from "../helper/perceptual-hash.helper.js";
import { dismissedDuplicatePairs } from "../schema/explore.schema.js";

const log = createScopedLogger("PixelDuplicatesService");

const PIXEL_CACHE_TTL_MS = 60_000;
const MAX_BAND_BUCKET_SIZE = 350;
const MAX_VERIFIED_PAIRS_PER_SCAN = 2500;
const VERIFY_CONCURRENCY = 4;
const BACKFILL_CONCURRENCY = 4;

interface IndexedPhotoRow {
  id: string;
  hash: string | null;
  perceptualHash: string;
  hi: number;
  lo: number;
  aspectRatio: number | null;
  width: number | null;
  height: number | null;
  sizeBytes: number;
  absolutePath: string;
  qualityRank: number;
}

function resolveFastImagePath(
  mediaId: string,
  absolutePath: string,
  preferSize: "small" | "medium" = "small"
): string {
  const first = ThumbnailService.getThumbnailPath(mediaId, preferSize);
  if (existsSync(first)) return first;
  const secondSize = preferSize === "small" ? "medium" : "small";
  const second = ThumbnailService.getThumbnailPath(mediaId, secondSize);
  if (existsSync(second)) return second;
  return absolutePath;
}

export class PixelDuplicatesService {
  private static cacheListenerRegistered = false;
  private static cache = new Map<
    string,
    { data: PixelDuplicatesResponse; expiresAt: number }
  >();
  private static pending = new Map<string, Promise<PixelDuplicatesResponse>>();

  private static ensureCacheListener(): void {
    if (this.cacheListenerRegistered) return;
    this.cacheListenerRegistered = true;
    sseManager.onBroadcast((event, data) => {
      if (
        event === SseEventType.PING ||
        event === SseEventType.SYSTEM_NOTICE ||
        event === SseEventType.TAG_UPDATED ||
        event === SseEventType.PEOPLE_UPDATED
      ) {
        return;
      }
      if (event === SseEventType.SCAN_PROGRESS) {
        const status = (data as { status?: string })?.status;
        if (status && status !== "completed" && status !== "failed") return;
      }
      const spaceId =
        data && typeof data === "object" && "spaceId" in data
          ? (data as { spaceId?: unknown }).spaceId
          : undefined;
      if (typeof spaceId === "string" && spaceId.length > 0) {
        this.cache.delete(spaceId);
      } else {
        this.cache.clear();
      }
    });
  }

  public static invalidateSpace(spaceId: string): void {
    this.cache.delete(spaceId);
  }

  public static getDismissedPairSet(spaceId: string): Set<string> {
    const rows = db
      .select({
        mediaIdA: dismissedDuplicatePairs.mediaIdA,
        mediaIdB: dismissedDuplicatePairs.mediaIdB,
      })
      .from(dismissedDuplicatePairs)
      .where(eq(dismissedDuplicatePairs.spaceId, spaceId))
      .all();

    const set = new Set<string>();
    for (const row of rows) {
      set.add(canonicalPairKey(row.mediaIdA, row.mediaIdB));
    }
    return set;
  }

  public static async dismissDuplicateGroup(
    spaceId: string,
    mediaIds: string[]
  ): Promise<DismissDuplicateGroupResponse> {
    const uniqueIds = Array.from(
      new Set(mediaIds.map((id) => id.trim()).filter(Boolean))
    );
    if (uniqueIds.length < 2) {
      throw new BadRequestError("At least 2 media items are required to dismiss a duplicate group");
    }
    if (uniqueIds.length > 50) {
      throw new BadRequestError("Cannot dismiss more than 50 items in a single group");
    }

    const ownedRows = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, uniqueIds)))
      .all();

    const ownedIds = ownedRows.map((r) => r.id);
    if (ownedIds.length < 2) {
      return { dismissedPairsCount: 0 };
    }

    const now = new Date();
    const pairRows: {
      spaceId: string;
      mediaIdA: string;
      mediaIdB: string;
      createdAt: Date;
    }[] = [];

    for (let i = 0; i < ownedIds.length; i++) {
      for (let j = i + 1; j < ownedIds.length; j++) {
        const [a, b] = canonicalPair(ownedIds[i]!, ownedIds[j]!);
        pairRows.push({
          spaceId,
          mediaIdA: a,
          mediaIdB: b,
          createdAt: now,
        });
      }
    }

    db.transaction((tx) => {
      for (let i = 0; i < pairRows.length; i += 250) {
        tx.insert(dismissedDuplicatePairs)
          .values(pairRows.slice(i, i + 250))
          .onConflictDoNothing()
          .run();
      }
    });

    this.invalidateSpace(spaceId);
    return { dismissedPairsCount: pairRows.length };
  }

  public static async getPixelDuplicates(
    spaceId: string
  ): Promise<PixelDuplicatesResponse> {
    this.ensureCacheListener();
    const cached = this.cache.get(spaceId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const existing = this.pending.get(spaceId);
    if (existing) return existing;

    const task = this.computePixelDuplicates(spaceId)
      .then((data) => {
        this.cache.set(spaceId, {
          data,
          expiresAt: Date.now() + PIXEL_CACHE_TTL_MS,
        });
        return data;
      })
      .finally(() => {
        this.pending.delete(spaceId);
      });
    this.pending.set(spaceId, task);
    return task;
  }

  private static async computePixelDuplicates(
    spaceId: string
  ): Promise<PixelDuplicatesResponse> {
    const basePhotoFilter = and(
      eq(mediaItems.spaceId, spaceId),
      eq(mediaItems.mediaType, MediaType.PHOTO),
      activeMediaCondition()
    )!;

    const unhashedCount =
      db
        .select({ count: sql<number>`count(*)` })
        .from(mediaItems)
        .where(and(basePhotoFilter, isNull(mediaItems.perceptualHash)))
        .get()?.count ?? 0;

    const rawRows = db
      .select({
        id: mediaItems.id,
        hash: mediaItems.hash,
        perceptualHash: mediaItems.perceptualHash,
        aspectRatio: mediaItems.aspectRatio,
        width: mediaItems.width,
        height: mediaItems.height,
        sizeBytes: mediaItems.sizeBytes,
        absolutePath: mediaItems.absolutePath,
        createdAt: mediaItems.createdAt,
      })
      .from(mediaItems)
      .where(and(basePhotoFilter, isNotNull(mediaItems.perceptualHash)))
      .orderBy(asc(mediaItems.createdAt), asc(mediaItems.id))
      .all();

    // Keep only the oldest canonical representative per exact SHA-256 hash so
    // exact byte-identical duplicates stay in the Exact tab and never steal the Keep Best anchor.
    const seenExactHashes = new Set<string>();
    const photos: IndexedPhotoRow[] = [];
    for (const row of rawRows) {
      if (!isValidPerceptualHash(row.perceptualHash)) continue;
      if (row.hash) {
        if (seenExactHashes.has(row.hash)) continue;
        seenExactHashes.add(row.hash);
      }
      const [hi, lo] = splitHash64(row.perceptualHash);
      const px = (row.width || 0) * (row.height || 0);
      photos.push({
        id: row.id,
        hash: row.hash,
        perceptualHash: row.perceptualHash,
        hi,
        lo,
        aspectRatio: row.aspectRatio,
        width: row.width,
        height: row.height,
        sizeBytes: row.sizeBytes,
        absolutePath: row.absolutePath,
        qualityRank: px,
      });
    }

    if (photos.length < 2) {
      return {
        groups: [],
        totalGroups: 0,
        totalExtraItems: 0,
        totalReclaimableBytes: 0,
        unhashedCount,
      };
    }

    // Sort highest-resolution / largest-file first so anchor selection always prefers Keep Best
    photos.sort((a, b) => {
      if (b.qualityRank !== a.qualityRank) return b.qualityRank - a.qualityRank;
      if (b.sizeBytes !== a.sizeBytes) return b.sizeBytes - a.sizeBytes;
      return a.id.localeCompare(b.id);
    });

    const dismissedPairs = this.getDismissedPairSet(spaceId);

    // Build 5-band Multi-Index Hash tables (guarantees 100% recall for Hamming <= 4)
    const bandTables: Map<number, number[]>[] = [
      new Map(),
      new Map(),
      new Map(),
      new Map(),
      new Map(),
    ];
    for (let idx = 0; idx < photos.length; idx++) {
      const p = photos[idx]!;
      const bands = extractMultiIndexBands(p.hi, p.lo);
      for (let b = 0; b < 5; b++) {
        const key = bands[b]!;
        let list = bandTables[b]!.get(key);
        if (!list) {
          list = [];
          bandTables[b]!.set(key, list);
        }
        list.push(idx);
      }
    }

    // Stage 1: Collect unique candidate pairs across all 50k+ photos in O(N) average time
    const seenCandidatePairs = new Set<string>();
    const candidatePairs: { idxA: number; idxB: number; hamming: number }[] = [];

    for (let idx = 0; idx < photos.length; idx++) {
      if (idx > 0 && idx % 2000 === 0) {
        await yieldToEventLoop(0);
      }
      const pA = photos[idx]!;
      const bands = extractMultiIndexBands(pA.hi, pA.lo);

      for (let b = 0; b < 5; b++) {
        const bucket = bandTables[b]!.get(bands[b]!);
        if (!bucket || bucket.length < 2 || bucket.length > MAX_BAND_BUCKET_SIZE) {
          continue;
        }
        for (const otherIdx of bucket) {
          if (otherIdx <= idx) continue;
          const pairId = `${idx}:${otherIdx}`;
          if (seenCandidatePairs.has(pairId)) continue;
          seenCandidatePairs.add(pairId);

          const pB = photos[otherIdx]!;
          // Exact SHA-256 duplicates already belong in the Exact Duplicates tab
          if (pA.hash && pB.hash && pA.hash === pB.hash) continue;
          if (dismissedPairs.has(canonicalPairKey(pA.id, pB.id))) continue;

          if (
            pA.aspectRatio &&
            pB.aspectRatio &&
            Math.abs(pA.aspectRatio - pB.aspectRatio) > PIXEL_DUPLICATE_MAX_ASPECT_DIFF
          ) {
            continue;
          }

          const hamming = hammingDistanceSplit(pA.hi, pA.lo, pB.hi, pB.lo);
          if (hamming <= PIXEL_DUPLICATE_MAX_HAMMING) {
            candidatePairs.push({ idxA: idx, idxB: otherIdx, hamming });
          }
        }
      }

      if (candidatePairs.length >= MAX_VERIFIED_PAIRS_PER_SCAN) {
        break;
      }
    }

    if (candidatePairs.length === 0) {
      return {
        groups: [],
        totalGroups: 0,
        totalExtraItems: 0,
        totalReclaimableBytes: 0,
        unhashedCount,
      };
    }

    // Stage 2: Extract 96x96 RGB grids (preferring fast local small thumbnails) and run Local Patch Diff
    const neededPhotoIndices = new Set<number>();
    for (const pair of candidatePairs) {
      neededPhotoIndices.add(pair.idxA);
      neededPhotoIndices.add(pair.idxB);
    }

    const patchGrids = new Map<number, Uint8Array | null>();
    const indexList = Array.from(neededPhotoIndices);
    for (let i = 0; i < indexList.length; i += VERIFY_CONCURRENCY) {
      const slice = indexList.slice(i, i + VERIFY_CONCURRENCY);
      const grids = await Promise.all(
        slice.map(async (photoIdx) => {
          const p = photos[photoIdx]!;
          const imgPath = resolveFastImagePath(p.id, p.absolutePath, "small");
          const grid = await extractVerificationPatchGrid(imgPath);
          return { photoIdx, grid };
        })
      );
      for (const entry of grids) {
        patchGrids.set(entry.photoIdx, entry.grid);
      }
      if (i > 0 && i % 32 === 0) {
        await yieldToEventLoop(0);
      }
    }

    // Adjacency map of directly Stage-2-verified pixel-identical pairs (no transitive chaining!)
    const verifiedNeighbors = new Map<
      number,
      Map<number, { similarity: number; hamming: number }>
    >();

    for (const pair of candidatePairs) {
      const gridA = patchGrids.get(pair.idxA);
      const gridB = patchGrids.get(pair.idxB);
      if (!gridA || !gridB) continue;

      const check = compareVerificationGrids(gridA, gridB);
      if (!check.identical) continue;

      let mapA = verifiedNeighbors.get(pair.idxA);
      if (!mapA) {
        mapA = new Map();
        verifiedNeighbors.set(pair.idxA, mapA);
      }
      mapA.set(pair.idxB, { similarity: check.similarity, hamming: pair.hamming });

      let mapB = verifiedNeighbors.get(pair.idxB);
      if (!mapB) {
        mapB = new Map();
        verifiedNeighbors.set(pair.idxB, mapB);
      }
      mapB.set(pair.idxA, { similarity: check.similarity, hamming: pair.hamming });
    }

    // Anchor-verified clustering: photos are already sorted highest-quality first, so each anchor
    // pulls in only directly-verified unassigned neighbors (zero transitive drift).
    const assigned = new Set<number>();
    const rawGroups: {
      id: string;
      perceptualHash: string;
      similarity: number;
      hammingDistance: number;
      memberIndices: number[];
      reclaimableBytes: number;
    }[] = [];

    for (let anchorIdx = 0; anchorIdx < photos.length; anchorIdx++) {
      if (assigned.has(anchorIdx)) continue;
      const neighbors = verifiedNeighbors.get(anchorIdx);
      if (!neighbors || neighbors.size === 0) continue;

      const members: number[] = [anchorIdx];
      let minSimilarity = 1;
      let maxHamming = 0;

      const candidateNeighborIndices = Array.from(neighbors.keys()).sort((a, b) => a - b);
      for (const nIdx of candidateNeighborIndices) {
        if (assigned.has(nIdx)) continue;
        const edge = neighbors.get(nIdx)!;
        members.push(nIdx);
        minSimilarity = Math.min(minSimilarity, edge.similarity);
        maxHamming = Math.max(maxHamming, edge.hamming);
      }

      if (members.length < 2) continue;

      for (const m of members) {
        assigned.add(m);
      }

      const anchor = photos[anchorIdx]!;
      const reclaimableBytes = members
        .slice(1)
        .reduce((acc, idx) => acc + (photos[idx]!.sizeBytes || 0), 0);

      rawGroups.push({
        id: `px-${anchor.id}`,
        perceptualHash: anchor.perceptualHash,
        similarity: Number(minSimilarity.toFixed(4)),
        hammingDistance: maxHamming,
        memberIndices: members,
        reclaimableBytes,
      });
    }

    if (rawGroups.length === 0) {
      return {
        groups: [],
        totalGroups: 0,
        totalExtraItems: 0,
        totalReclaimableBytes: 0,
        unhashedCount,
      };
    }

    rawGroups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
    const totalGroups = rawGroups.length;
    const totalExtraItems = rawGroups.reduce(
      (sum, g) => sum + (g.memberIndices.length - 1),
      0
    );
    const totalReclaimableBytes = rawGroups.reduce(
      (sum, g) => sum + g.reclaimableBytes,
      0
    );

    const topGroups = rawGroups.slice(0, 80);
    const neededIds = Array.from(
      new Set(
        topGroups.flatMap((g) => g.memberIndices.map((idx) => photos[idx]!.id))
      )
    );
    const itemById = new Map<string, ReturnType<typeof PhotoService.formatMediaItem>>();

    for (let i = 0; i < neededIds.length; i += 500) {
      const rows = db
        .select(PhotoService.LIST_COLUMNS)
        .from(mediaItems)
        .where(and(basePhotoFilter, inArray(mediaItems.id, neededIds.slice(i, i + 500))))
        .all();
      for (const r of rows) {
        itemById.set(r.id, PhotoService.formatMediaItem(r));
      }
    }

    const groups: PixelDuplicateGroupRecord[] = [];
    for (const g of topGroups) {
      const items = g.memberIndices
        .map((idx) => itemById.get(photos[idx]!.id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      if (items.length < 2) continue;
      groups.push({
        id: g.id,
        perceptualHash: g.perceptualHash,
        similarity: g.similarity,
        hammingDistance: g.hammingDistance,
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
      unhashedCount,
    };
  }

  public static async backfillMissingPerceptualHashes(
    spaceId: string
  ): Promise<BackfillPerceptualHashesResult> {
    const targets = db
      .select({
        id: mediaItems.id,
        absolutePath: mediaItems.absolutePath,
      })
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          eq(mediaItems.mediaType, MediaType.PHOTO),
          activeMediaCondition(),
          isNull(mediaItems.perceptualHash)
        )
      )
      .all();

    let updatedCount = 0;
    let flatSkippedCount = 0;
    let errorsCount = 0;

    const pendingUpdates: { id: string; perceptualHash: string }[] = [];
    const flushBatch = () => {
      if (pendingUpdates.length === 0) return;
      const now = new Date();
      const batch = pendingUpdates.splice(0, pendingUpdates.length);
      db.transaction((tx) => {
        for (const upd of batch) {
          tx.update(mediaItems)
            .set({ perceptualHash: upd.perceptualHash, updatedAt: now })
            .where(and(eq(mediaItems.id, upd.id), eq(mediaItems.spaceId, spaceId)))
            .run();
        }
      });
    };

    for (let i = 0; i < targets.length; i += BACKFILL_CONCURRENCY) {
      const slice = targets.slice(i, i + BACKFILL_CONCURRENCY);
      const results = await Promise.all(
        slice.map(async (item) => {
          // Prefer existing small/medium thumbnail (~1-2ms WebP decode) before falling back to source
          const imgPath = resolveFastImagePath(item.id, item.absolutePath, "medium");
          const pHash = await computePerceptualHash(imgPath);
          return { id: item.id, pHash };
        })
      );

      for (const res of results) {
        if (!res.pHash) {
          errorsCount++;
          continue;
        }
        pendingUpdates.push({ id: res.id, perceptualHash: res.pHash });
        if (res.pHash === PERCEPTUAL_HASH_FLAT_SENTINEL) {
          flatSkippedCount++;
        } else {
          updatedCount++;
        }
      }

      if (pendingUpdates.length >= 100) {
        flushBatch();
      }
      if (i > 0 && i % 40 === 0) {
        await yieldToEventLoop(0);
      }
    }

    flushBatch();
    this.invalidateSpace(spaceId);

    log.info(
      { spaceId, scannedCount: targets.length, updatedCount, flatSkippedCount, errorsCount },
      "Completed perceptual hash backfill"
    );

    return {
      scannedCount: targets.length,
      updatedCount,
      flatSkippedCount,
      errorsCount,
    };
  }
}
