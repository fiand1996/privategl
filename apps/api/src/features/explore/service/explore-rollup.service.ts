import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import {
  ExploreDuplicatesSummaryResponse,
  ExploreHighlightsResponse,
  GearStatsSummary,
  SseEventType,
} from "@repo/contracts";
import { resolvedDatabasePath, sqlite } from "../../../common/db/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { sseManager } from "../../../common/sse/sse-manager.js";
import {
  ALL_ROLLUP_DOMAINS,
  computeRollupDomainsOnDb,
  type ExploreRollupComputeResult,
  type ExploreRollupDomain,
} from "../helper/explore-rollup.compute.js";

const log = createScopedLogger("ExploreRollupService");

const MANUAL_DEBOUNCE_MS = 2_000;
const SCAN_COMPLETED_DEBOUNCE_MS = 1_000;
const ML_BATCH_THROTTLE_MS = 20_000;

export interface SpaceSnapshotRead {
  spaceId: string;
  highlights: ExploreHighlightsResponse | null;
  duplicates: ExploreDuplicatesSummaryResponse | null;
  gear: GearStatsSummary | null;
  unassignedFacesCount: number;
  tagsCountsSyncedAt: number | null;
  peopleCountsSyncedAt: number | null;
  dirtyDomains: Set<ExploreRollupDomain>;
  updatedAt: number;
}

interface RawSnapshotRow {
  space_id: string;
  highlights_json: string | null;
  duplicates_json: string | null;
  gear_json: string | null;
  unassigned_faces_count: number;
  tags_counts_synced_at: number | null;
  people_counts_synced_at: number | null;
  dirty_domains: string;
  updated_at: number;
}

interface WorkerPendingJob {
  resolve: (result: ExploreRollupComputeResult) => void;
  reject: (err: Error) => void;
}

function parseDirtyDomains(raw: string | null | undefined): Set<ExploreRollupDomain> {
  const out = new Set<ExploreRollupDomain>();
  if (!raw) return out;
  for (const token of raw.split(",")) {
    const trimmed = token.trim() as ExploreRollupDomain;
    if (
      trimmed === "highlights" ||
      trimmed === "duplicates" ||
      trimmed === "gear" ||
      trimmed === "tags" ||
      trimmed === "people"
    ) {
      out.add(trimmed);
    }
  }
  return out;
}

function serializeDirtyDomains(set: Set<ExploreRollupDomain>): string {
  if (set.size === 0) return "";
  return Array.from(set).sort().join(",");
}

function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export class ExploreRollupService {
  private static listenerRegistered = false;
  private static shuttingDown = false;
  private static worker: Worker | null = null;
  private static nextJobId = 1;
  private static workerJobs = new Map<number, WorkerPendingJob>();

  // Coalesced per-Space dirty domains & debounce timers
  private static pendingDirty = new Map<string, Set<ExploreRollupDomain>>();
  private static debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private static debounceIsMlThrottle = new Map<string, boolean>();
  private static queueOrder: string[] = [];
  private static queuedSet = new Set<string>();
  private static processingQueue = false;
  private static spaceWaiters = new Map<string, Array<() => void>>();

  // Fast O(1) in-memory flags so TagService/PeopleService don't query snapshot table on every read
  private static tagsSyncedSpaces = new Set<string>();
  private static peopleSyncedSpaces = new Set<string>();

  public static ensureInitialized(): void {
    if (this.listenerRegistered) return;
    this.listenerRegistered = true;
    this.shuttingDown = false;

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
      const isMlBatch = payload?.source === "ml";

      if (event === SseEventType.TAG_UPDATED) {
        this.scheduleForTarget(
          spaceId,
          ["tags"],
          isMlBatch ? ML_BATCH_THROTTLE_MS : MANUAL_DEBOUNCE_MS,
          isMlBatch
        );
        return;
      }
      if (event === SseEventType.PEOPLE_UPDATED) {
        this.scheduleForTarget(
          spaceId,
          ["people"],
          isMlBatch ? ML_BATCH_THROTTLE_MS : MANUAL_DEBOUNCE_MS,
          isMlBatch
        );
        return;
      }
      if (event === SseEventType.ALBUM_UPDATED) {
        this.scheduleForTarget(spaceId, ["highlights"], MANUAL_DEBOUNCE_MS, false);
        return;
      }
      if (event === SseEventType.SCAN_COMPLETED) {
        this.scheduleForTarget(spaceId, ALL_ROLLUP_DOMAINS, SCAN_COMPLETED_DEBOUNCE_MS, false);
        return;
      }

      // Structural media mutations (MEDIA_UPDATED, MEDIA_DELETED, MEDIA_SCANNED, etc.)
      this.scheduleForTarget(spaceId, ALL_ROLLUP_DOMAINS, MANUAL_DEBOUNCE_MS, false);
    });
  }

  private static scheduleForTarget(
    spaceId: string | undefined,
    domains: readonly ExploreRollupDomain[],
    delayMs: number,
    isMlThrottle: boolean
  ): void {
    if (spaceId) {
      this.scheduleRebuild(spaceId, domains, { delayMs, isMlThrottle });
      return;
    }
    try {
      const spaceRows = sqlite.prepare("SELECT id FROM spaces").all() as Array<{ id: string }>;
      for (const row of spaceRows) {
        this.scheduleRebuild(row.id, domains, { delayMs, isMlThrottle });
      }
    } catch {
      // ignore if DB not ready
    }
  }

  public static readSnapshot(spaceId: string): SpaceSnapshotRead | null {
    this.ensureInitialized();
    const row = sqlite
      .prepare("SELECT * FROM space_explore_snapshots WHERE space_id = ?")
      .get(spaceId) as RawSnapshotRow | undefined;
    if (!row) return null;

    if (row.tags_counts_synced_at !== null) {
      this.tagsSyncedSpaces.add(spaceId);
    }
    if (row.people_counts_synced_at !== null) {
      this.peopleSyncedSpaces.add(spaceId);
    }

    return {
      spaceId: row.space_id,
      highlights: safeJsonParse<ExploreHighlightsResponse>(row.highlights_json),
      duplicates: safeJsonParse<ExploreDuplicatesSummaryResponse>(row.duplicates_json),
      gear: safeJsonParse<GearStatsSummary>(row.gear_json),
      unassignedFacesCount: row.unassigned_faces_count,
      tagsCountsSyncedAt: row.tags_counts_synced_at,
      peopleCountsSyncedAt: row.people_counts_synced_at,
      dirtyDomains: parseDirtyDomains(row.dirty_domains),
      updatedAt: row.updated_at,
    };
  }

  public static isTagsCountSynced(spaceId: string): boolean {
    this.ensureInitialized();
    if (this.tagsSyncedSpaces.has(spaceId)) return true;
    const row = sqlite
      .prepare("SELECT tags_counts_synced_at FROM space_explore_snapshots WHERE space_id = ?")
      .get(spaceId) as { tags_counts_synced_at: number | null } | undefined;
    if (row && row.tags_counts_synced_at !== null) {
      this.tagsSyncedSpaces.add(spaceId);
      return true;
    }
    return false;
  }

  public static isPeopleCountSynced(spaceId: string): boolean {
    this.ensureInitialized();
    if (this.peopleSyncedSpaces.has(spaceId)) return true;
    const row = sqlite
      .prepare("SELECT people_counts_synced_at FROM space_explore_snapshots WHERE space_id = ?")
      .get(spaceId) as { people_counts_synced_at: number | null } | undefined;
    if (row && row.people_counts_synced_at !== null) {
      this.peopleSyncedSpaces.add(spaceId);
      return true;
    }
    return false;
  }

  /**
   * Computes a single domain immediately on-demand (used ONLY on first cold read
   * before the initial background backfill completes) and persists it so all
   * subsequent reads are O(1) snapshot lookups.
   */
  public static computeAndPersistNow(
    spaceId: string,
    domains: readonly ExploreRollupDomain[]
  ): ExploreRollupComputeResult {
    this.ensureInitialized();
    const result = computeRollupDomainsOnDb(sqlite, spaceId, domains);
    this.applyRollupResult(spaceId, domains, result);
    return result;
  }

  /**
   * Instant exact refresh for 1-2 manually edited/assigned people + unassigned faces count
   * (0.2ms exact SQL, zero +1/-1 drift) so manual UI face actions feel immediate.
   */
  public static refreshManualPeopleDelta(spaceId: string, personIds: string[]): void {
    this.ensureInitialized();
    try {
      const uniqueIds = Array.from(new Set(personIds.filter(Boolean)));
      const countPersonStmt = sqlite.prepare(`
        SELECT count(media_items.id) AS cnt
        FROM media_faces
        INNER JOIN media_items
          ON media_faces.media_id = media_items.id
          AND media_items.space_id = ?
          AND media_items.is_archived = 0
          AND media_items.trashed_at IS NULL
        WHERE media_faces.person_id = ?
      `);
      const updatePersonStmt = sqlite.prepare(`
        UPDATE people
        SET active_media_count = ?
        WHERE id = ? AND space_id = ? AND active_media_count != ?
      `);
      const unassignedCount =
        (
          sqlite
            .prepare(`
              SELECT count(*) AS count
              FROM media_faces
              CROSS JOIN media_items
                ON media_faces.media_id = media_items.id
                AND media_items.space_id = ?
                AND media_items.is_archived = 0
                AND media_items.trashed_at IS NULL
              WHERE media_faces.person_id IS NULL
            `)
            .get(spaceId) as { count: number } | undefined
        )?.count ?? 0;

      sqlite.transaction(() => {
        for (const pid of uniqueIds) {
          const cnt =
            (countPersonStmt.get(spaceId, pid) as { cnt: number } | undefined)?.cnt ?? 0;
          updatePersonStmt.run(cnt, pid, spaceId, cnt);
        }
        sqlite
          .prepare(
            "UPDATE space_explore_snapshots SET unassigned_faces_count = ?, updated_at = ? WHERE space_id = ?"
          )
          .run(unassignedCount, Date.now(), spaceId);
      })();
    } catch (err) {
      log.warn({ err, spaceId }, "Failed fast manual people count refresh; queuing full rebuild");
      this.scheduleRebuild(spaceId, ["people"], { delayMs: 500 });
    }
  }

  public static scheduleRebuild(
    spaceId: string,
    domains: readonly ExploreRollupDomain[],
    opts: { delayMs?: number; isMlThrottle?: boolean } = {}
  ): void {
    this.ensureInitialized();
    if (this.shuttingDown || domains.length === 0) return;

    const delayMs = opts.delayMs ?? MANUAL_DEBOUNCE_MS;
    const isMlThrottle = Boolean(opts.isMlThrottle);

    let set = this.pendingDirty.get(spaceId);
    if (!set) {
      set = new Set<ExploreRollupDomain>();
      this.pendingDirty.set(spaceId, set);
    }
    for (const d of domains) set.add(d);

    this.persistDirtyDomains(spaceId, domains);

    const existingTimer = this.debounceTimers.get(spaceId);
    if (existingTimer) {
      // Keep an existing ML throttle timer instead of endlessly resetting during long ML runs;
      // if a faster manual mutation arrives, upgrade to the shorter delay.
      if (isMlThrottle) {
        return;
      }
      if (!this.debounceIsMlThrottle.get(spaceId) || delayMs < ML_BATCH_THROTTLE_MS) {
        clearTimeout(existingTimer);
        this.debounceTimers.delete(spaceId);
      }
    }

    this.debounceIsMlThrottle.set(spaceId, isMlThrottle);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(spaceId);
      this.debounceIsMlThrottle.delete(spaceId);
      this.enqueueSpace(spaceId);
    }, delayMs);
    timer.unref();
    this.debounceTimers.set(spaceId, timer);
  }

  /**
   * Runs immediately (no debounce) and resolves when the requested domains have been
   * recomputed in the background read worker and persisted. Useful for startup backfill & tests.
   */
  public static async rebuildNow(
    spaceId: string,
    domains: readonly ExploreRollupDomain[] = ALL_ROLLUP_DOMAINS
  ): Promise<void> {
    this.ensureInitialized();
    if (this.shuttingDown || domains.length === 0) return;

    let set = this.pendingDirty.get(spaceId);
    if (!set) {
      set = new Set<ExploreRollupDomain>();
      this.pendingDirty.set(spaceId, set);
    }
    for (const d of domains) set.add(d);
    this.persistDirtyDomains(spaceId, domains);

    const existingTimer = this.debounceTimers.get(spaceId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.debounceTimers.delete(spaceId);
      this.debounceIsMlThrottle.delete(spaceId);
    }

    const waitPromise = new Promise<void>((resolve) => {
      let list = this.spaceWaiters.get(spaceId);
      if (!list) {
        list = [];
        this.spaceWaiters.set(spaceId, list);
      }
      list.push(resolve);
    });

    this.enqueueSpace(spaceId);
    await waitPromise;
  }

  public static scheduleStartupBackfill(): void {
    this.ensureInitialized();
    if (this.shuttingDown) return;

    try {
      const spaces = sqlite
        .prepare(`
          SELECT
            s.id AS spaceId,
            snap.highlights_json AS highlightsJson,
            snap.duplicates_json AS duplicatesJson,
            snap.gear_json AS gearJson,
            snap.tags_counts_synced_at AS tagsSyncedAt,
            snap.people_counts_synced_at AS peopleSyncedAt,
            snap.dirty_domains AS dirtyDomains
          FROM spaces s
          LEFT JOIN space_explore_snapshots snap ON snap.space_id = s.id
        `)
        .all() as Array<{
        spaceId: string;
        highlightsJson: string | null;
        duplicatesJson: string | null;
        gearJson: string | null;
        tagsSyncedAt: number | null;
        peopleSyncedAt: number | null;
        dirtyDomains: string | null;
      }>;

      let scheduledCount = 0;
      for (const row of spaces) {
        if (row.tagsSyncedAt !== null) this.tagsSyncedSpaces.add(row.spaceId);
        if (row.peopleSyncedAt !== null) this.peopleSyncedSpaces.add(row.spaceId);

        const needed = parseDirtyDomains(row.dirtyDomains);
        if (!row.highlightsJson) needed.add("highlights");
        if (!row.duplicatesJson) needed.add("duplicates");
        if (!row.gearJson) needed.add("gear");
        if (row.tagsSyncedAt === null) needed.add("tags");
        if (row.peopleSyncedAt === null) needed.add("people");

        if (needed.size > 0) {
          scheduledCount++;
          let set = this.pendingDirty.get(row.spaceId);
          if (!set) {
            set = new Set<ExploreRollupDomain>();
            this.pendingDirty.set(row.spaceId, set);
          }
          for (const d of needed) set.add(d);
          this.enqueueSpace(row.spaceId);
        }
      }

      if (scheduledCount > 0) {
        log.info(
          { scheduledCount },
          "Scheduled background Explore rollup backfill in read-only SQLite WAL worker"
        );
      }
    } catch (err) {
      log.warn({ err }, "Failed to inspect Spaces for Explore rollup startup backfill");
    }
  }

  public static async shutdown(): Promise<void> {
    this.shuttingDown = true;
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
    this.debounceIsMlThrottle.clear();
    this.pendingDirty.clear();
    this.queueOrder = [];
    this.queuedSet.clear();

    for (const waiters of this.spaceWaiters.values()) {
      for (const resolve of waiters) resolve();
    }
    this.spaceWaiters.clear();

    const w = this.worker;
    this.worker = null;
    for (const job of this.workerJobs.values()) {
      job.reject(new Error("ExploreRollupService shutting down"));
    }
    this.workerJobs.clear();
    if (w) {
      try {
        await w.terminate();
      } catch {
        // ignore termination errors
      }
    }
  }

  private static persistDirtyDomains(
    spaceId: string,
    domains: readonly ExploreRollupDomain[]
  ): void {
    try {
      const existing = sqlite
        .prepare("SELECT dirty_domains FROM space_explore_snapshots WHERE space_id = ?")
        .get(spaceId) as { dirty_domains: string } | undefined;
      if (!existing) return;
      const merged = parseDirtyDomains(existing.dirty_domains);
      let changed = false;
      for (const d of domains) {
        if (!merged.has(d)) {
          merged.add(d);
          changed = true;
        }
      }
      if (changed) {
        sqlite
          .prepare("UPDATE space_explore_snapshots SET dirty_domains = ? WHERE space_id = ?")
          .run(serializeDirtyDomains(merged), spaceId);
      }
    } catch {
      // non-fatal; in-memory pendingDirty still tracks the rebuild
    }
  }

  private static enqueueSpace(spaceId: string): void {
    if (this.shuttingDown) return;
    if (!this.queuedSet.has(spaceId)) {
      this.queuedSet.add(spaceId);
      this.queueOrder.push(spaceId);
    }
    if (!this.processingQueue) {
      void this.drainQueue();
    }
  }

  private static async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;

    try {
      while (!this.shuttingDown && this.queueOrder.length > 0) {
        const spaceId = this.queueOrder.shift()!;
        this.queuedSet.delete(spaceId);

        const domainsSet = this.pendingDirty.get(spaceId);
        if (!domainsSet || domainsSet.size === 0) continue;

        const domains = Array.from(domainsSet);
        this.pendingDirty.delete(spaceId);

        const waiters = this.spaceWaiters.get(spaceId);
        if (waiters) this.spaceWaiters.delete(spaceId);

        try {
          await this.executeSpaceRebuild(spaceId, domains);
        } finally {
          if (waiters) {
            for (const resolve of waiters) resolve();
          }
        }
      }
    } finally {
      this.processingQueue = false;
      if (!this.shuttingDown && this.queueOrder.length > 0) {
        void this.drainQueue();
      }
    }
  }

  private static async executeSpaceRebuild(
    spaceId: string,
    domains: ExploreRollupDomain[]
  ): Promise<void> {
    if (this.shuttingDown) return;
    try {
      const result = await this.computeOffMainThread(spaceId, domains);
      if (this.shuttingDown) return;
      this.applyRollupResult(spaceId, domains, result);
    } catch (err) {
      if (!this.shuttingDown) {
        log.warn({ err, spaceId, domains }, "Background Explore rollup rebuild failed");
      }
    }
  }

  private static computeOffMainThread(
    spaceId: string,
    domains: ExploreRollupDomain[]
  ): Promise<ExploreRollupComputeResult> {
    // SQLite :memory: databases cannot be opened from another worker_thread
    if (resolvedDatabasePath === ":memory:") {
      return Promise.resolve(computeRollupDomainsOnDb(sqlite, spaceId, domains));
    }

    const worker = this.getOrSpawnWorker();
    if (!worker) {
      return Promise.resolve(computeRollupDomainsOnDb(sqlite, spaceId, domains));
    }

    const id = this.nextJobId++;
    return new Promise<ExploreRollupComputeResult>((resolve, reject) => {
      this.workerJobs.set(id, { resolve, reject });
      worker.postMessage({ id, spaceId, domains });
    });
  }

  private static resolveWorkerSpec(): { path: string; useTsx: boolean } | null {
    const jsUrl = new URL("../workers/explore-rollup.worker.js", import.meta.url);
    const jsPath = fileURLToPath(jsUrl);
    if (existsSync(jsPath)) {
      return { path: jsPath, useTsx: false };
    }
    const tsUrl = new URL("../workers/explore-rollup.worker.ts", import.meta.url);
    const tsPath = fileURLToPath(tsUrl);
    if (existsSync(tsPath)) {
      return { path: tsPath, useTsx: true };
    }
    return null;
  }

  private static getOrSpawnWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (this.shuttingDown || resolvedDatabasePath === ":memory:") return null;

    const spec = this.resolveWorkerSpec();
    if (!spec) {
      log.warn("Explore rollup worker file not found; falling back to in-process compute");
      return null;
    }

    try {
      const worker = new Worker(spec.path, {
        workerData: { dbPath: resolvedDatabasePath },
        execArgv: spec.useTsx ? ["--import=tsx"] : [],
      });

      worker.on(
        "message",
        (msg: {
          id: number;
          ok: boolean;
          result?: ExploreRollupComputeResult;
          error?: string;
        }) => {
          const pending = this.workerJobs.get(msg.id);
          if (!pending) return;
          this.workerJobs.delete(msg.id);
          if (msg.ok && msg.result) {
            pending.resolve(msg.result);
          } else {
            pending.reject(new Error(msg.error || "Unknown rollup worker error"));
          }
        }
      );

      worker.on("error", (err) => {
        log.error({ err }, "Explore rollup read worker encountered an error");
        this.resetWorker(worker, err);
      });

      worker.on("exit", (code) => {
        if (!this.shuttingDown && code !== 0) {
          log.warn({ code }, "Explore rollup read worker exited unexpectedly");
        }
        this.resetWorker(worker, new Error(`Explore rollup worker exited with code ${code}`));
      });

      worker.unref();
      this.worker = worker;
      return worker;
    } catch (err) {
      log.warn({ err }, "Failed to spawn Explore rollup read worker; falling back in-process");
      return null;
    }
  }

  private static resetWorker(target: Worker, err: Error): void {
    if (this.worker === target) {
      this.worker = null;
    }
    for (const [id, job] of this.workerJobs.entries()) {
      this.workerJobs.delete(id);
      job.reject(err);
    }
  }

  private static applyRollupResult(
    spaceId: string,
    rebuiltDomains: readonly ExploreRollupDomain[],
    result: ExploreRollupComputeResult
  ): void {
    // Guard against Space deleted mid-flight while worker was computing
    const spaceExists =
      sqlite.prepare("SELECT 1 FROM spaces WHERE id = ?").get(spaceId) !== undefined;
    if (!spaceExists) {
      this.tagsSyncedSpaces.delete(spaceId);
      this.peopleSyncedSpaces.delete(spaceId);
      return;
    }

    const now = Date.now();
    const existing = sqlite
      .prepare("SELECT * FROM space_explore_snapshots WHERE space_id = ?")
      .get(spaceId) as RawSnapshotRow | undefined;

    const remainingDirty = parseDirtyDomains(existing?.dirty_domains);
    for (const d of rebuiltDomains) {
      remainingDirty.delete(d);
    }
    const newlyDirty = this.pendingDirty.get(spaceId);
    if (newlyDirty) {
      for (const d of newlyDirty) remainingDirty.add(d);
    }

    const nextHighlightsJson =
      result.highlights !== undefined
        ? JSON.stringify(result.highlights)
        : (existing?.highlights_json ?? null);
    const nextDuplicatesJson =
      result.duplicates !== undefined
        ? JSON.stringify(result.duplicates)
        : (existing?.duplicates_json ?? null);
    const nextGearJson =
      result.gear !== undefined ? JSON.stringify(result.gear) : (existing?.gear_json ?? null);
    const nextUnassignedCount =
      result.unassignedFacesCount !== undefined
        ? result.unassignedFacesCount
        : (existing?.unassigned_faces_count ?? 0);
    const nextTagsSyncedAt =
      result.tagCounts !== undefined ? now : (existing?.tags_counts_synced_at ?? null);
    const nextPeopleSyncedAt =
      result.peopleCounts !== undefined ? now : (existing?.people_counts_synced_at ?? null);
    const nextDirtyStr = serializeDirtyDomains(remainingDirty);

    const upsertSnapshotStmt = sqlite.prepare(`
      INSERT INTO space_explore_snapshots (
        space_id, highlights_json, duplicates_json, gear_json,
        unassigned_faces_count, tags_counts_synced_at, people_counts_synced_at,
        dirty_domains, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(space_id) DO UPDATE SET
        highlights_json = excluded.highlights_json,
        duplicates_json = excluded.duplicates_json,
        gear_json = excluded.gear_json,
        unassigned_faces_count = excluded.unassigned_faces_count,
        tags_counts_synced_at = excluded.tags_counts_synced_at,
        people_counts_synced_at = excluded.people_counts_synced_at,
        dirty_domains = excluded.dirty_domains,
        updated_at = excluded.updated_at
    `);

    const updateTagCountStmt = sqlite.prepare(`
      UPDATE tags
      SET active_media_count = ?
      WHERE id = ? AND space_id = ? AND active_media_count != ?
    `);

    const updatePersonCountStmt = sqlite.prepare(`
      UPDATE people
      SET active_media_count = ?
      WHERE id = ? AND space_id = ? AND active_media_count != ?
    `);

    sqlite.transaction(() => {
      if (result.tagCounts) {
        for (const [tagId, cnt] of result.tagCounts) {
          updateTagCountStmt.run(cnt, tagId, spaceId, cnt);
        }
      }
      if (result.peopleCounts) {
        for (const [personId, cnt] of result.peopleCounts) {
          updatePersonCountStmt.run(cnt, personId, spaceId, cnt);
        }
      }
      upsertSnapshotStmt.run(
        spaceId,
        nextHighlightsJson,
        nextDuplicatesJson,
        nextGearJson,
        nextUnassignedCount,
        nextTagsSyncedAt,
        nextPeopleSyncedAt,
        nextDirtyStr,
        now
      );
    })();

    if (nextTagsSyncedAt !== null) {
      this.tagsSyncedSpaces.add(spaceId);
    }
    if (nextPeopleSyncedAt !== null) {
      this.peopleSyncedSpaces.add(spaceId);
    }
  }
}
