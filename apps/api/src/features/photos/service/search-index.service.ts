import { and, eq, inArray, sql } from "drizzle-orm";
import { db, sqlite } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { people, mediaFaces } from "../../people/schema/people.schema.js";
import { tags, mediaTags } from "../../tags/schema/tag.schema.js";
import { mediaItems } from "../schema/photo.schema.js";

const log = createScopedLogger("SearchIndexService");

export type FtsSearchMode = "context" | "filename" | "description" | "path" | "ocr";

const SYNC_BATCH_SIZE = 200;
const BACKFILL_SCAN_WINDOW = 1000;
const BACKFILL_SYNC_BATCH = 250;

export class SearchIndexService {
  private static schemaReady = false;
  private static backfillRunning = false;

  /**
   * Initializes the SQLite FTS5 virtual table keyed on `media_items.rowid` for O(log N)
   * deletes and backfills, plus its delete cleanup trigger.
   */
  public static ensureFtsSchema(): void {
    if (this.schemaReady) return;

    const existingCols = sqlite.prepare("PRAGMA table_info(media_fts)").all() as {
      name?: string;
    }[];

    let needsRebuild =
      existingCols.length > 0 &&
      !existingCols.some((col) => col.name === "ocr_text");

    if (existingCols.length > 0 && !needsRebuild) {
      const triggerRow = sqlite
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'media_fts_after_delete'"
        )
        .get() as { sql?: string } | undefined;

      if (!triggerRow?.sql || !triggerRow.sql.includes("old.rowid")) {
        needsRebuild = true;
      } else {
        // Verify existing FTS rows align with media_items.rowid (O(1) single-row check)
        const sample = sqlite
          .prepare(
            `SELECT f.rowid AS fRowid, m.rowid AS mRowid
             FROM media_fts f
             JOIN media_items m ON m.id = f.media_id
             LIMIT 1`
          )
          .get() as { fRowid: number; mRowid: number } | undefined;

        if (sample && sample.fRowid !== sample.mRowid) {
          needsRebuild = true;
        }
      }
    }

    if (needsRebuild) {
      log.info("Upgrading media_fts virtual table to O(log N) rowid-indexed layout");
      sqlite.exec(`
        DROP TRIGGER IF EXISTS media_fts_after_delete;
        DROP TABLE IF EXISTS media_fts;
      `);
    }

    sqlite.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS media_fts USING fts5(
        media_id UNINDEXED,
        space_id UNINDEXED,
        filename,
        title,
        description,
        camera,
        location,
        tags_text,
        people_text,
        relative_path,
        ocr_text,
        tokenize = 'unicode61 remove_diacritics 2'
      );

      CREATE TRIGGER IF NOT EXISTS media_fts_after_delete
      AFTER DELETE ON media_items
      BEGIN
        DELETE FROM media_fts WHERE rowid = old.rowid;
      END;
    `);

    this.schemaReady = true;
    log.info("SQLite FTS5 search index initialized");
  }

  /**
   * Formats arbitrary user input into a safe FTS5 MATCH query expression
   * using Unicode token prefix matching across target columns.
   * Returns null when no searchable alphanumeric tokens exist.
   */
  public static buildFtsQuery(rawSearch: string, mode: FtsSearchMode = "context"): string | null {
    const rawTokens = rawSearch
      .trim()
      .split(/[^\p{L}\p{N}]+/u)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    if (rawTokens.length === 0) {
      return null;
    }

    const tokenExpr = rawTokens
      .map((tok) => `"${tok.replace(/"/g, '""')}"*`)
      .join(" ");

    switch (mode) {
      case "filename":
        return `filename : ( ${tokenExpr} )`;
      case "description":
        return `{title description} : ( ${tokenExpr} )`;
      case "path":
        return `relative_path : ( ${tokenExpr} )`;
      case "ocr":
        return `ocr_text : ( ${tokenExpr} )`;
      case "context":
      default:
        return tokenExpr;
    }
  }

  /**
   * Re-indexes the specified media item IDs inside media_fts (including joined tags & people)
   * using O(log N) FTS5 rowid lookups matching `media_items.rowid`.
   */
  public static syncMediaIds(mediaIds: string[]): void {
    const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;

    this.ensureFtsSchema();

    const deleteByRowidStmt = sqlite.prepare("DELETE FROM media_fts WHERE rowid = ?");
    const insertStmt = sqlite.prepare(`
      INSERT INTO media_fts (
        rowid,
        media_id,
        space_id,
        filename,
        title,
        description,
        camera,
        location,
        tags_text,
        people_text,
        relative_path,
        ocr_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < uniqueIds.length; i += SYNC_BATCH_SIZE) {
      const slice = uniqueIds.slice(i, i + SYNC_BATCH_SIZE);

      const mediaRows = db
        .select({
          rowid: sql<number>`${mediaItems}.rowid`,
          id: mediaItems.id,
          spaceId: mediaItems.spaceId,
          filename: mediaItems.filename,
          title: mediaItems.title,
          description: mediaItems.description,
          cameraMake: mediaItems.cameraMake,
          cameraModel: mediaItems.cameraModel,
          lensModel: mediaItems.lensModel,
          locationName: mediaItems.locationName,
          locationCity: mediaItems.locationCity,
          locationState: mediaItems.locationState,
          locationCountry: mediaItems.locationCountry,
          relativePath: mediaItems.relativePath,
          ocrText: mediaItems.ocrText,
        })
        .from(mediaItems)
        .where(inArray(mediaItems.id, slice))
        .all();

      if (mediaRows.length === 0) {
        continue;
      }

      const liveIds = mediaRows.map((r) => r.id);

      const tagRows = db
        .select({
          mediaId: mediaTags.mediaId,
          name: tags.name,
        })
        .from(mediaTags)
        .innerJoin(tags, eq(mediaTags.tagId, tags.id))
        .where(inArray(mediaTags.mediaId, liveIds))
        .all();

      const faceRows = db
        .select({
          mediaId: mediaFaces.mediaId,
          name: people.name,
        })
        .from(mediaFaces)
        .innerJoin(people, eq(mediaFaces.personId, people.id))
        .where(inArray(mediaFaces.mediaId, liveIds))
        .all();

      const tagsByMedia = new Map<string, string[]>();
      for (const t of tagRows) {
        if (!t.name) continue;
        const list = tagsByMedia.get(t.mediaId) || [];
        list.push(t.name);
        tagsByMedia.set(t.mediaId, list);
      }

      const peopleByMedia = new Map<string, string[]>();
      for (const f of faceRows) {
        if (!f.name) continue;
        const list = peopleByMedia.get(f.mediaId) || [];
        list.push(f.name);
        peopleByMedia.set(f.mediaId, list);
      }

      const applyBatch = sqlite.transaction(() => {
        for (const row of mediaRows) {
          deleteByRowidStmt.run(row.rowid);

          const cameraText = [row.cameraMake, row.cameraModel, row.lensModel]
            .filter(Boolean)
            .join(" ");
          const locationText = [
            row.locationName,
            row.locationCity,
            row.locationState,
            row.locationCountry,
          ]
            .filter(Boolean)
            .join(" ");
          const tagsText = (tagsByMedia.get(row.id) || []).join(" ");
          const peopleText = (peopleByMedia.get(row.id) || []).join(" ");

          insertStmt.run(
            row.rowid,
            row.id,
            row.spaceId,
            row.filename || "",
            row.title || "",
            row.description || "",
            cameraText,
            locationText,
            tagsText,
            peopleText,
            row.relativePath || "",
            row.ocrText || ""
          );
        }
      });

      applyBatch();
    }
  }

  /** Removes media rowids directly from media_fts (when records still exist or via AFTER DELETE trigger). */
  public static removeMediaIds(mediaIds: string[]): void {
    const uniqueIds = Array.from(new Set(mediaIds.filter(Boolean)));
    if (uniqueIds.length === 0) return;

    this.ensureFtsSchema();
    const deleteByRowidStmt = sqlite.prepare("DELETE FROM media_fts WHERE rowid = ?");
    for (let i = 0; i < uniqueIds.length; i += SYNC_BATCH_SIZE) {
      const slice = uniqueIds.slice(i, i + SYNC_BATCH_SIZE);
      const rows = db
        .select({ rowid: sql<number>`${mediaItems}.rowid` })
        .from(mediaItems)
        .where(inArray(mediaItems.id, slice))
        .all();
      if (rows.length === 0) continue;

      const runDeletes = sqlite.transaction(() => {
        for (const r of rows) {
          deleteByRowidStmt.run(r.rowid);
        }
      });
      runDeletes();
    }
  }

  /** Syncs all media items associated with a specific tag ID. */
  public static syncByTagId(tagId: string): void {
    const rows = db
      .select({ mediaId: mediaTags.mediaId })
      .from(mediaTags)
      .where(eq(mediaTags.tagId, tagId))
      .all();
    if (rows.length > 0) {
      this.syncMediaIds(rows.map((r) => r.mediaId));
    }
  }

  /** Syncs all media items associated with a specific person ID. */
  public static syncByPersonId(personId: string): void {
    const rows = db
      .select({ mediaId: mediaFaces.mediaId })
      .from(mediaFaces)
      .where(eq(mediaFaces.personId, personId))
      .all();
    if (rows.length > 0) {
      this.syncMediaIds(rows.map((r) => r.mediaId));
    }
  }

  /**
   * Incrementally reconciles media_fts against media_items using keyset pagination on rowid (O(log N))
   * and timer yields between small slices so HTTP requests are never blocked on boot.
   */
  public static async ensureBackfilled(): Promise<number> {
    if (this.backfillRunning) return 0;
    this.backfillRunning = true;

    let totalSynced = 0;
    let totalOrphansRemoved = 0;

    try {
      this.ensureFtsSchema();

      // 1. Clean any orphan FTS entries in bounded keyset windows via rowid B-Tree lookup
      const scanOrphanStmt = sqlite.prepare(`
        SELECT f.rowid AS ftsRowid, m.rowid AS mediaRowid
        FROM media_fts f
        LEFT JOIN media_items m ON m.rowid = f.rowid
        WHERE f.rowid > ?
        ORDER BY f.rowid ASC
        LIMIT ?
      `);
      const deleteFtsRowidStmt = sqlite.prepare("DELETE FROM media_fts WHERE rowid = ?");

      let lastFtsRowid = 0;
      while (true) {
        const windowRows = scanOrphanStmt.all(lastFtsRowid, BACKFILL_SCAN_WINDOW) as {
          ftsRowid: number;
          mediaRowid: number | null;
        }[];
        if (windowRows.length === 0) break;

        lastFtsRowid = windowRows[windowRows.length - 1]!.ftsRowid;
        const orphanRowids = windowRows
          .filter((r) => r.mediaRowid === null)
          .map((r) => r.ftsRowid);

        if (orphanRowids.length > 0) {
          const deleteTx = sqlite.transaction(() => {
            for (const rid of orphanRowids) {
              deleteFtsRowidStmt.run(rid);
            }
          });
          deleteTx();
          totalOrphansRemoved += orphanRowids.length;
        }

        await new Promise<void>((resolve) => setTimeout(resolve, 15));
      }

      // 2. Keyset-scan media_items.rowid to index any missing or drifted media_fts rows
      const scanMissingStmt = sqlite.prepare(`
        SELECT m.rowid AS rowid, m.id AS id, f.rowid AS ftsRowid, f.media_id AS ftsMediaId
        FROM media_items m
        LEFT JOIN media_fts f ON f.rowid = m.rowid
        WHERE m.rowid > ?
        ORDER BY m.rowid ASC
        LIMIT ?
      `);

      let lastMediaRowid = 0;
      while (true) {
        const windowRows = scanMissingStmt.all(lastMediaRowid, BACKFILL_SCAN_WINDOW) as {
          rowid: number;
          id: string;
          ftsRowid: number | null;
          ftsMediaId: string | null;
        }[];
        if (windowRows.length === 0) break;

        lastMediaRowid = windowRows[windowRows.length - 1]!.rowid;
        const missingIds = windowRows
          .filter((r) => r.ftsRowid === null || r.ftsMediaId !== r.id)
          .map((r) => r.id);

        if (missingIds.length > 0) {
          for (let i = 0; i < missingIds.length; i += BACKFILL_SYNC_BATCH) {
            const slice = missingIds.slice(i, i + BACKFILL_SYNC_BATCH);
            this.syncMediaIds(slice);
            totalSynced += slice.length;
            await new Promise<void>((resolve) => setTimeout(resolve, 15));
          }
        } else {
          await new Promise<void>((resolve) => setTimeout(resolve, 15));
        }
      }

      if (totalSynced > 0 || totalOrphansRemoved > 0) {
        log.info(
          { totalSynced, totalOrphansRemoved },
          "Reconciled SQLite FTS5 search index"
        );
      }
      return totalSynced;
    } catch (err) {
      log.warn({ err }, "FTS5 backfill encountered an error");
      return totalSynced;
    } finally {
      this.backfillRunning = false;
    }
  }

  /** Ensures SQLite query condition helper exists cleanly for matching FTS IDs. */
  public static buildMatchSqlCondition(spaceId: string, ftsQuery: string) {
    return and(
      sql`${mediaItems.id} IN (SELECT media_id FROM media_fts WHERE space_id = ${spaceId} AND media_fts MATCH ${ftsQuery})`
    )!;
  }

  /** Returns up to `limit` BM25-ranked media IDs matching an FTS5 query inside `spaceId`. */
  public static findMatchingMediaIds(
    spaceId: string,
    ftsQuery: string,
    limit = 250
  ): string[] {
    this.ensureFtsSchema();
    const safeLimit = Math.min(Math.max(limit, 1), 1000);
    const rows = sqlite
      .prepare(
        `SELECT media_id AS mediaId
         FROM media_fts
         WHERE space_id = ? AND media_fts MATCH ?
         ORDER BY bm25(media_fts)
         LIMIT ?`
      )
      .all(spaceId, ftsQuery, safeLimit) as { mediaId: string }[];
    return rows.map((r) => r.mediaId);
  }
}
