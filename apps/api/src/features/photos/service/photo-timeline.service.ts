import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import {
  AlbumType,
  DateGrouping,
  MediaItemRecord,
  MediaQueryInput,
  MediaSearchType,
  MediaTimelineGroup,
  MediaTimelineResponse,
  MediaTimelineView,
  SmartAlbumRule,
} from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { albumMedia, albums } from "../../albums/schema/album.schema.js";
import { VectorSearchService } from "../../ml/service/vector-search.service.js";
import {
  buildFilterConditions,
  buildSmartRuleQuery,
  buildViewConditions,
  expandSmartRuleBranches,
  formatMediaItem,
  parseSmartRule,
  PHOTO_LIST_COLUMNS,
  resolveHybridSemanticMatches,
} from "../helper/photo-query.helper.js";
import { MediaItemDbRecord, mediaItems } from "../schema/photo.schema.js";

type SmartRuleEvaluation =
  | {
      kind: "ranked";
      matches: { mediaId: string; score: number }[];
      baseConditions: (SQLWrapper | undefined)[];
    }
  | {
      kind: "sql";
      conditions: (SQLWrapper | undefined)[];
      view: MediaTimelineView;
    };

export class PhotoTimelineService {
  private static buildBranchQueryOverrides(
    overrideQuery: MediaQueryInput
  ): Partial<MediaQueryInput> {
    const out: Partial<MediaQueryInput> = { ...overrideQuery };
    delete out.albumId;
    delete out.limit;
    delete out.cursor;
    delete out.dateGrouping;
    return out;
  }

  private static async evaluateSmartRule(
    spaceId: string,
    smartRule: SmartAlbumRule | null,
    overrideQuery: MediaQueryInput = {}
  ): Promise<SmartRuleEvaluation> {
    if (!smartRule) {
      const built = buildFilterConditions(spaceId, overrideQuery, [], {
        forceContextSearch: true,
      });
      return { kind: "sql", conditions: built.conditions, view: built.view };
    }

    const branches = expandSmartRuleBranches(smartRule);
    const overrides = this.buildBranchQueryOverrides(overrideQuery);
    const hasSemanticBranch = branches.some((b) => {
      const merged = buildSmartRuleQuery(b).query;
      const effectiveSearchType = overrides.searchType ?? merged.searchType;
      const effectiveSearch = overrides.search ?? merged.search;
      return effectiveSearchType === MediaSearchType.SEMANTIC && Boolean(effectiveSearch?.trim());
    });

    const defaultView =
      overrideQuery.view ||
      (smartRule.includeArchived
        ? MediaTimelineView.ARCHIVE
        : MediaTimelineView.LIBRARY);

    if (branches.length === 1 && !hasSemanticBranch) {
      const parsed = buildSmartRuleQuery(branches[0]);
      const mergedQuery: MediaQueryInput = {
        ...parsed.query,
        ...overrides,
        view: overrideQuery.view || parsed.query.view,
      };
      const built = buildFilterConditions(spaceId, mergedQuery, parsed.extraTagIds, {
        forceContextSearch: true,
      });
      return { kind: "sql", conditions: built.conditions, view: built.view };
    }

    if (branches.length === 1 && hasSemanticBranch) {
      const parsed = buildSmartRuleQuery(branches[0]);
      const mergedQuery: MediaQueryInput = {
        ...parsed.query,
        ...overrides,
        view: overrideQuery.view || parsed.query.view,
      };
      const { conditions, hasNarrowingFilters, view } = buildFilterConditions(
        spaceId,
        mergedQuery,
        parsed.extraTagIds
      );
      const matches = await resolveHybridSemanticMatches(
        spaceId,
        mergedQuery.search!.trim(),
        conditions,
        hasNarrowingFilters,
        true
      );
      if (matches !== null) {
        return {
          kind: "ranked",
          matches,
          baseConditions: buildViewConditions(spaceId, view),
        };
      }
      const fallback = buildFilterConditions(spaceId, mergedQuery, parsed.extraTagIds, {
        forceContextSearch: true,
      });
      return { kind: "sql", conditions: fallback.conditions, view: fallback.view };
    }

    // Compound OR evaluation across anyOf branches
    if (!hasSemanticBranch) {
      const branchAnds: SQLWrapper[] = [];
      for (const branch of branches) {
        const parsed = buildSmartRuleQuery(branch);
        const mergedQuery: MediaQueryInput = {
          ...parsed.query,
          ...overrides,
          view: overrideQuery.view || parsed.query.view,
        };
        const built = buildFilterConditions(spaceId, mergedQuery, parsed.extraTagIds, {
          forceContextSearch: true,
        });
        const expr = and(...built.conditions);
        if (expr) branchAnds.push(expr);
      }
      return {
        kind: "sql",
        conditions: [
          eq(mediaItems.spaceId, spaceId),
          isNull(mediaItems.trashedAt),
          ...(branchAnds.length > 0 ? [or(...branchAnds)] : []),
        ],
        view: defaultView,
      };
    }

    // At least one semantic branch: union scores across all branches
    const scoreMap = new Map<string, number>();
    let anySqlFallbackUsed = false;

    for (const branch of branches) {
      const parsed = buildSmartRuleQuery(branch);
      const mergedQuery: MediaQueryInput = {
        ...parsed.query,
        ...overrides,
        view: overrideQuery.view || parsed.query.view,
      };
      const isSemantic =
        mergedQuery.searchType === MediaSearchType.SEMANTIC && Boolean(mergedQuery.search?.trim());

      if (isSemantic) {
        const { conditions, hasNarrowingFilters } = buildFilterConditions(
          spaceId,
          mergedQuery,
          parsed.extraTagIds
        );
        const matches = await resolveHybridSemanticMatches(
          spaceId,
          mergedQuery.search!.trim(),
          conditions,
          hasNarrowingFilters,
          true
        );
        if (matches !== null) {
          for (const m of matches) {
            const prev = scoreMap.get(m.mediaId);
            if (prev === undefined || m.score > prev) {
              scoreMap.set(m.mediaId, m.score);
            }
          }
          continue;
        }
        anySqlFallbackUsed = true;
      }

      const fallbackBuilt = buildFilterConditions(
        spaceId,
        mergedQuery,
        parsed.extraTagIds,
        { forceContextSearch: true }
      );
      const rows = db
        .select({ id: mediaItems.id })
        .from(mediaItems)
        .where(and(...fallbackBuilt.conditions))
        .orderBy(desc(mediaItems.takenAt), desc(mediaItems.createdAt))
        .limit(500)
        .all();
      for (const r of rows) {
        if (!scoreMap.has(r.id)) {
          scoreMap.set(r.id, anySqlFallbackUsed ? 0.01 : 0.08);
        }
      }
    }

    const matches = Array.from(scoreMap.entries())
      .map(([mediaId, score]) => ({ mediaId, score }))
      .sort((a, b) => b.score - a.score);

    return {
      kind: "ranked",
      matches,
      baseConditions: buildViewConditions(spaceId, defaultView),
    };
  }

  public static async getSmartAlbumStats(
    spaceId: string,
    smartRule: SmartAlbumRule | null
  ): Promise<{ count: number; fallbackCoverId: string | null }> {
    const evaluation = await this.evaluateSmartRule(spaceId, smartRule);

    if (evaluation.kind === "ranked") {
      return {
        count: evaluation.matches.length,
        fallbackCoverId: evaluation.matches[0]?.mediaId || null,
      };
    }

    const whereClause = and(...evaluation.conditions);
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
    const evaluation = await this.evaluateSmartRule(spaceId, smartRule);

    if (evaluation.kind === "ranked") {
      if (evaluation.matches.length === 0) return [];
      const limitedIds = evaluation.matches.slice(0, maxRows).map((m) => m.mediaId);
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
            .where(and(...evaluation.baseConditions, inArray(mediaItems.id, chunk)))
            .all()
        );
      }
      return rows;
    }

    return db
      .select({
        filename: mediaItems.filename,
        absolutePath: mediaItems.absolutePath,
      })
      .from(mediaItems)
      .where(and(...evaluation.conditions))
      .orderBy(desc(mediaItems.takenAt), desc(mediaItems.createdAt))
      .limit(maxRows)
      .all();
  }

  private static async executeEvaluation(
    evaluation: SmartRuleEvaluation,
    options: {
      limit: number;
      cursor?: string;
      dateGrouping?: DateGrouping;
    }
  ): Promise<MediaTimelineResponse> {
    if (evaluation.kind === "ranked") {
      if (evaluation.matches.length === 0) {
        return { groups: [], nextCursor: null, hasMore: false, totalItems: 0 };
      }
      return this.executeRankedMatchesQuery(
        evaluation.baseConditions,
        evaluation.matches,
        options.limit,
        options.cursor,
        "Best Visual Matches"
      );
    }
    return this.executeTimelineQuery(evaluation.conditions, {
      limit: options.limit,
      view: evaluation.view,
      cursor: options.cursor,
      dateGrouping: options.dateGrouping,
    });
  }

  public static async queryBySmartRule(
    spaceId: string,
    smartRule: SmartAlbumRule,
    options: { limit?: number; view?: MediaTimelineView } = {}
  ): Promise<MediaTimelineResponse> {
    const limit = Math.min(Math.max(options.limit || 50, 1), 200);
    const evaluation = await this.evaluateSmartRule(spaceId, smartRule, {
      ...(options.view ? { view: options.view } : {}),
    });
    return this.executeEvaluation(evaluation, { limit });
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
        const smartRule = parseSmartRule(album.smartQueryJson);
        if (
          smartRule &&
          smartRule.anyOf &&
          smartRule.anyOf.length > 0 &&
          !query.similarToId
        ) {
          const evaluation = await this.evaluateSmartRule(
            spaceId,
            smartRule,
            query
          );
          return this.executeEvaluation(evaluation, {
            limit,
            cursor: query.cursor,
            dateGrouping: query.dateGrouping,
          });
        }
        if (smartRule) {
          const parsed = buildSmartRuleQuery(smartRule);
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

    const built = buildFilterConditions(spaceId, effectiveQuery, extraTagIds);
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
      effectiveQuery.searchType === MediaSearchType.SEMANTIC &&
      effectiveQuery.search &&
      effectiveQuery.search.trim()
    ) {
      const matches = await resolveHybridSemanticMatches(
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
      const fallbackBuilt = buildFilterConditions(
        spaceId,
        effectiveQuery,
        extraTagIds,
        { forceContextSearch: true }
      );
      conditions = fallbackBuilt.conditions;
      if (albumCondition) conditions.push(albumCondition);
    }

    return this.executeTimelineQuery(conditions, {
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
    const baseConditions = buildViewConditions(spaceId, view);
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
        .select(PHOTO_LIST_COLUMNS)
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

    const items = pageRows.map((row) => formatMediaItem(row));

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
      dateGrouping?: DateGrouping;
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
      .select(PHOTO_LIST_COLUMNS)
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

    const grouping = options.dateGrouping || DateGrouping.DAY;
    const groupMap = new Map<string, { label: string; items: MediaItemRecord[] }>();

    for (const row of items) {
      const formatted = formatMediaItem(row);
      const date =
        view === MediaTimelineView.TRASH && row.trashedAt
          ? row.trashedAt
          : row.takenAt || row.fileCreatedAt;
      let dateKey: string;
      let dateLabel: string;

      if (grouping === DateGrouping.YEAR) {
        dateKey = String(date.getFullYear());
        dateLabel = dateKey;
      } else if (grouping === DateGrouping.MONTH) {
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
}
