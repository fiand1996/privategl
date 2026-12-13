import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  MediaTagSource,
  MediaUpdatedReason,
  SseEventType,
  type MediaTagSuggestionsResponse,
  type MediaUpdatedSseData,
  type TagSuggestionFeedbackResult,
  type TagSuggestionsResponse,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { NotFoundError } from "../../../common/errors/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  computeMultiPrototypes,
  computeNormalizedCentroid,
} from "../../../common/utils/vector.utils.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import { activeMediaCondition, mediaItems } from "../../photos/schema/photo.schema.js";
import { PhotoService } from "../../photos/service/photo.service.js";
import { SearchIndexService } from "../../photos/service/search-index.service.js";
import { mediaTags, tags, tagSuggestionRejections } from "../schema/tag.schema.js";
import { mediaFaces } from "../../people/schema/people.schema.js";

const MIN_POSITIVE_EXAMPLES = 3;
const MAX_POSITIVE_EXAMPLES = 400;
const MAX_NEGATIVE_EXAMPLES = 200;
const POSITIVE_SPLIT_THRESHOLD_CENTERED = 0.55;
const NEGATIVE_SPLIT_THRESHOLD_CENTERED = 0.6;
const POSITIVE_SPLIT_THRESHOLD_RAW = 0.78;
const NEGATIVE_SPLIT_THRESHOLD_RAW = 0.8;
const MEDIA_KNN_CENTERED_MIN_SIM = 0.42;
const MEDIA_KNN_CENTERED_BASELINE = 0.3;
const MEDIA_KNN_RAW_MIN_SIM = 0.72;
const MEDIA_KNN_RAW_BASELINE = 0.6;
const MEDIA_KNN_MANUAL_MIN_CONSENSUS = 0.28;
const MEDIA_KNN_AUTO_MIN_CONSENSUS = 0.48;

const HUMAN_INDICATOR_TAGS = new Set([
  "1girl",
  "2girls",
  "3girls",
  "4girls",
  "5girls",
  "6+girls",
  "multiple girls",
  "1boy",
  "2boys",
  "3boys",
  "multiple boys",
  "girl",
  "girls",
  "woman",
  "women",
  "man",
  "men",
  "boy",
  "boys",
  "person",
  "people",
  "portrait",
  "solo",
  "couple",
  "child",
  "human",
  "female",
  "male",
]);

export class TagSuggestionService {
  private static assertOwnedTag(spaceId: string, tagId: string) {
    const tag = db
      .select({ id: tags.id, name: tags.name })
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.spaceId, spaceId)))
      .get();
    if (!tag) {
      throw new NotFoundError(`Tag with ID ${tagId} not found`);
    }
    return tag;
  }

  private static filterOwnedMediaIds(spaceId: string, mediaIds: string[]): string[] {
    const unique = Array.from(new Set(mediaIds));
    const owned: string[] = [];
    for (let i = 0; i < unique.length; i += 400) {
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(
          and(eq(mediaItems.spaceId, spaceId), inArray(mediaItems.id, unique.slice(i, i + 400)))
        )
        .all();
      for (const r of rows) owned.push(r.id);
    }
    return owned;
  }

  public static getSuggestions(
    spaceId: string,
    tagId: string,
    options: { limit?: number; minScore?: number } = {}
  ): TagSuggestionsResponse {
    const tag = this.assertOwnedTag(spaceId, tagId);
    const safeLimit = Math.min(Math.max(options.limit ?? 48, 1), 120);
    const safeMinScore = Math.min(Math.max(options.minScore ?? 0.52, 0.2), 0.95);

    // Prefer manual-tagged examples first when sampling positive prototypes
    const taggedRows = db
      .select({ mediaId: mediaTags.mediaId })
      .from(mediaTags)
      .innerJoin(
        mediaItems,
        and(
          eq(mediaTags.mediaId, mediaItems.id),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition()
        )
      )
      .where(eq(mediaTags.tagId, tagId))
      .orderBy(
        sql`CASE WHEN ${mediaTags.source} = ${MediaTagSource.MANUAL} THEN 0 ELSE 1 END`,
        desc(mediaItems.createdAt)
      )
      .all();

    const taggedIds = taggedRows.map((r) => r.mediaId);

    const rejectedRows = db
      .select({ mediaId: tagSuggestionRejections.mediaId })
      .from(tagSuggestionRejections)
      .where(eq(tagSuggestionRejections.tagId, tagId))
      .orderBy(desc(tagSuggestionRejections.createdAt))
      .all();

    const rejectedIds = rejectedRows.map((r) => r.mediaId);

    const { vectors: posVectors, centered } = VectorSearchService.getVectorsForMediaIds(
      spaceId,
      taggedIds,
      MAX_POSITIVE_EXAMPLES,
      { preferCentered: true }
    );

    if (posVectors.length < MIN_POSITIVE_EXAMPLES) {
      return {
        tagId: tag.id,
        tagName: tag.name,
        positiveExampleCount: posVectors.length,
        rejectedExampleCount: rejectedIds.length,
        minExamplesRequired: MIN_POSITIVE_EXAMPLES,
        items: [],
      };
    }

    const globalPositiveCentroid = computeNormalizedCentroid(posVectors);
    const positivePrototypes = computeMultiPrototypes(posVectors, {
      maxPrototypes: 5,
      splitThreshold: centered
        ? POSITIVE_SPLIT_THRESHOLD_CENTERED
        : POSITIVE_SPLIT_THRESHOLD_RAW,
      minClusterSize: 2,
    });

    if (!globalPositiveCentroid || positivePrototypes.length === 0) {
      return {
        tagId: tag.id,
        tagName: tag.name,
        positiveExampleCount: posVectors.length,
        rejectedExampleCount: rejectedIds.length,
        minExamplesRequired: MIN_POSITIVE_EXAMPLES,
        items: [],
      };
    }

    const { vectors: negVectors } = VectorSearchService.getVectorsForMediaIds(
      spaceId,
      rejectedIds,
      MAX_NEGATIVE_EXAMPLES,
      { preferCentered: true }
    );
    const negativePrototypes =
      negVectors.length > 0
        ? computeMultiPrototypes(negVectors, {
            maxPrototypes: 5,
            splitThreshold: centered
              ? NEGATIVE_SPLIT_THRESHOLD_CENTERED
              : NEGATIVE_SPLIT_THRESHOLD_RAW,
            minClusterSize: 1,
          })
        : [];

    const excludeIds = new Set<string>(taggedIds);
    for (const rId of rejectedIds) excludeIds.add(rId);

    // Fetch extra top candidates so filtering out archived/trashed items still fills `safeLimit`
    const rawMatches = VectorSearchService.scoreByPrototypes(spaceId, {
      positivePrototypes,
      globalPositiveCentroid,
      negativePrototypes,
      excludeIds,
      minScore: safeMinScore,
      limit: Math.min(safeLimit * 3, 400),
      preferCentered: true,
    });

    if (rawMatches.length === 0) {
      return {
        tagId: tag.id,
        tagName: tag.name,
        positiveExampleCount: posVectors.length,
        rejectedExampleCount: rejectedIds.length,
        minExamplesRequired: MIN_POSITIVE_EXAMPLES,
        items: [],
      };
    }

    const candidateIds = rawMatches.map((m) => m.mediaId);
    const mediaRows = db
      .select(PhotoService.LIST_COLUMNS)
      .from(mediaItems)
      .where(
        and(
          eq(mediaItems.spaceId, spaceId),
          inArray(mediaItems.id, candidateIds),
          activeMediaCondition()
        )
      )
      .all();

    const mediaById = new Map(mediaRows.map((row) => [row.id, PhotoService.formatMediaItem(row)]));
    const items: TagSuggestionsResponse["items"] = [];
    for (const match of rawMatches) {
      const media = mediaById.get(match.mediaId);
      if (!media) continue;
      items.push({
        media,
        score: Math.round(match.score * 1000) / 1000,
      });
      if (items.length >= safeLimit) break;
    }

    return {
      tagId: tag.id,
      tagName: tag.name,
      positiveExampleCount: posVectors.length,
      rejectedExampleCount: rejectedIds.length,
      minExamplesRequired: MIN_POSITIVE_EXAMPLES,
      items,
    };
  }

  public static acceptSuggestions(
    spaceId: string,
    tagId: string,
    mediaIds: string[]
  ): TagSuggestionFeedbackResult {
    this.assertOwnedTag(spaceId, tagId);
    const ownedIds = this.filterOwnedMediaIds(spaceId, mediaIds);
    if (ownedIds.length === 0) {
      return { affectedCount: 0 };
    }

    db.transaction((tx) => {
      for (let i = 0; i < ownedIds.length; i += 200) {
        const slice = ownedIds.slice(i, i + 200);
        tx.insert(mediaTags)
          .values(
            slice.map((mediaId) => ({
              mediaId,
              tagId,
              source: MediaTagSource.MANUAL,
            }))
          )
          .onConflictDoNothing()
          .run();

        tx.delete(tagSuggestionRejections)
          .where(
            and(
              eq(tagSuggestionRejections.tagId, tagId),
              inArray(tagSuggestionRejections.mediaId, slice)
            )
          )
          .run();
      }

      // Immediately keep materialized activeMediaCount fresh for this tag
      const countRow = tx
        .select({ count: sql<number>`count(*)` })
        .from(mediaTags)
        .innerJoin(
          mediaItems,
          and(
            eq(mediaTags.mediaId, mediaItems.id),
            eq(mediaItems.spaceId, spaceId),
            activeMediaCondition()
          )
        )
        .where(eq(mediaTags.tagId, tagId))
        .get();

      tx.update(tags)
        .set({ activeMediaCount: Number(countRow?.count ?? 0) })
        .where(and(eq(tags.id, tagId), eq(tags.spaceId, spaceId)))
        .run();
    });

    SearchIndexService.syncMediaIds(ownedIds);
    sseManager.broadcast<MediaUpdatedSseData>(SseEventType.MEDIA_UPDATED, {
      spaceId,
      mediaIds: ownedIds.length <= 200 ? ownedIds : undefined,
      reasons: [MediaUpdatedReason.TAGS],
    });
    sseManager.broadcast(SseEventType.TAG_UPDATED, { spaceId });

    return { affectedCount: ownedIds.length };
  }

  public static rejectSuggestions(
    spaceId: string,
    tagId: string,
    mediaIds: string[]
  ): TagSuggestionFeedbackResult {
    this.assertOwnedTag(spaceId, tagId);
    const ownedIds = this.filterOwnedMediaIds(spaceId, mediaIds);
    if (ownedIds.length === 0) {
      return { affectedCount: 0 };
    }

    db.transaction((tx) => {
      for (let i = 0; i < ownedIds.length; i += 200) {
        const slice = ownedIds.slice(i, i + 200);
        tx.insert(tagSuggestionRejections)
          .values(slice.map((mediaId) => ({ tagId, mediaId })))
          .onConflictDoNothing()
          .run();
      }
    });

    return { affectedCount: ownedIds.length };
  }

  /**
   * Suggests visually relevant tags for a single media item by aggregating tags
   * from its top-K SigLIP visual neighbors (k-NN), weighted by similarity and
   * preferring manual tags over auto tags while suppressing already-present tags.
   */
  public static getSuggestionsForMedia(
    spaceId: string,
    mediaId: string,
    limit = 12
  ): MediaTagSuggestionsResponse {
    const owned = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(and(eq(mediaItems.id, mediaId), eq(mediaItems.spaceId, spaceId)))
      .get();
    if (!owned) {
      throw new NotFoundError(`Media item with ID ${mediaId} not found`);
    }

    const safeLimit = Math.min(Math.max(limit, 1), 30);
    const { matches: neighbors, centered } =
      VectorSearchService.findCenteredNeighborsForMedia(spaceId, mediaId, {
        limit: 12,
        centeredMinScore: MEDIA_KNN_CENTERED_MIN_SIM,
        rawMinScore: MEDIA_KNN_RAW_MIN_SIM,
      });
    if (neighbors.length === 0) {
      return { mediaId, neighborCount: 0, items: [] };
    }

    // Load tags already on this media item (skip by ID and case-insensitive name)
    const existingRows = db
      .select({ id: tags.id, name: tags.name })
      .from(mediaTags)
      .innerJoin(tags, eq(mediaTags.tagId, tags.id))
      .where(and(eq(mediaTags.mediaId, mediaId), eq(tags.spaceId, spaceId)))
      .all();

    const existingTagIds = new Set(existingRows.map((r) => r.id));
    const existingTagNamesLower = new Set(
      existingRows.map((r) => r.name.trim().toLowerCase())
    );

    const hasFace = Boolean(
      db
        .select({ id: mediaFaces.id })
        .from(mediaFaces)
        .where(eq(mediaFaces.mediaId, mediaId))
        .limit(1)
        .get()
    );
    const hasHumanSignal =
      hasFace ||
      Array.from(existingTagNamesLower).some((n) => HUMAN_INDICATOR_TAGS.has(n));
    const hasNoHumansTag = existingTagNamesLower.has("no humans");

    // Emphasize very close visual matches over loose background-similarity neighbors
    const baselineSim = centered ? MEDIA_KNN_CENTERED_BASELINE : MEDIA_KNN_RAW_BASELINE;
    const weightByNeighborId = new Map<string, number>();
    let totalNeighborWeight = 0;
    for (const n of neighbors) {
      const w = Math.pow(Math.max(0.01, n.score - baselineSim), 2);
      weightByNeighborId.set(n.mediaId, w);
      totalNeighborWeight += w;
    }

    const neighborIds = neighbors.map((n) => n.mediaId);
    const neighborTagRows = db
      .select({
        mediaId: mediaTags.mediaId,
        source: mediaTags.source,
        tagId: tags.id,
        name: tags.name,
        color: tags.color,
        activeMediaCount: tags.activeMediaCount,
        createdAt: tags.createdAt,
      })
      .from(mediaTags)
      .innerJoin(tags, and(eq(mediaTags.tagId, tags.id), eq(tags.spaceId, spaceId)))
      .innerJoin(
        mediaItems,
        and(
          eq(mediaTags.mediaId, mediaItems.id),
          eq(mediaItems.spaceId, spaceId),
          activeMediaCondition()
        )
      )
      .where(inArray(mediaTags.mediaId, neighborIds))
      .all();

    interface CandidateBucket {
      tagId: string;
      name: string;
      color: string | null;
      activeMediaCount: number;
      createdAt: Date;
      weightedScore: number;
      supportCount: number;
      hasManual: boolean;
    }

    const buckets = new Map<string, CandidateBucket>();
    for (const row of neighborTagRows) {
      if (existingTagIds.has(row.tagId)) continue;
      const lower = row.name.trim().toLowerCase();
      if (existingTagNamesLower.has(lower)) continue;
      // Never suggest classifier-managed rating:* tags via k-NN
      if (lower.startsWith("rating:")) continue;
      // Prevent direct human vs no-humans contradictions
      if (hasHumanSignal && lower === "no humans") continue;
      if (hasNoHumansTag && HUMAN_INDICATOR_TAGS.has(lower)) continue;

      const baseWeight = weightByNeighborId.get(row.mediaId);
      if (baseWeight === undefined) continue;

      const isManual = row.source === MediaTagSource.MANUAL;
      const sourceBoost = isManual ? 1.5 : 1.0;
      const existing = buckets.get(row.tagId);
      if (existing) {
        existing.weightedScore += baseWeight * sourceBoost;
        existing.supportCount += 1;
        if (isManual) existing.hasManual = true;
      } else {
        buckets.set(row.tagId, {
          tagId: row.tagId,
          name: row.name,
          color: row.color,
          activeMediaCount: row.activeMediaCount,
          createdAt: row.createdAt,
          weightedScore: baseWeight * sourceBoost,
          supportCount: 1,
          hasManual: isManual,
        });
      }
    }

    const minSupport = neighbors.length >= 3 ? 2 : 1;
    const denom = totalNeighborWeight > 0 ? totalNeighborWeight : 1;

    // Require strong consensus for auto/illustration tags (RAM++ & WD-Tagger already saw
    // this photo's pixels), while keeping a friendlier bar for user-created manual tags.
    const ranked = Array.from(buckets.values())
      .filter((b) => b.supportCount >= minSupport)
      .map((b) => ({
        bucket: b,
        score: Math.min(1, Math.round((b.weightedScore / denom) * 1000) / 1000),
      }))
      .filter(
        (entry) =>
          entry.score >=
          (entry.bucket.hasManual
            ? MEDIA_KNN_MANUAL_MIN_CONSENSUS
            : MEDIA_KNN_AUTO_MIN_CONSENSUS)
      )
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (b.bucket.supportCount !== a.bucket.supportCount) {
          return b.bucket.supportCount - a.bucket.supportCount;
        }
        return b.bucket.activeMediaCount - a.bucket.activeMediaCount;
      });

    // Deduplicate case-insensitive tag variants (e.g. #sky vs #Sky) keeping top-ranked
    const seenLower = new Set<string>();
    const items: MediaTagSuggestionsResponse["items"] = [];
    for (const entry of ranked) {
      const lower = entry.bucket.name.trim().toLowerCase();
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      items.push({
        tag: {
          id: entry.bucket.tagId,
          name: entry.bucket.name,
          color: entry.bucket.color,
          mediaCount: entry.bucket.activeMediaCount,
          createdAt: entry.bucket.createdAt.toISOString(),
        },
        score: entry.score,
        supportCount: entry.bucket.supportCount,
      });
      if (items.length >= safeLimit) break;
    }

    return {
      mediaId,
      neighborCount: neighbors.length,
      items,
    };
  }
}
