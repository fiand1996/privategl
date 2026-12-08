import { existsSync, watch, type FSWatcher } from "node:fs";
import { basename } from "node:path";
import { and, eq } from "drizzle-orm";
import { ScanStatus, ScanType } from "@repo/contracts";
import { db } from "../../../common/db/index.js";
import { libraries } from "../schema/library.schema.js";
import { ScannerService } from "./scanner.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import { createScopedLogger } from "../../../common/logger/index.js";

const log = createScopedLogger("AutoScanService");

const WATCH_DEBOUNCE_MS = 3000;
const PERIODIC_CHECK_MS = 60_000;

export class AutoScanService {
  private static started = false;
  private static watchers = new Map<string, { path: string; watcher: FSWatcher }>();
  private static debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private static suppressedUntil = new Map<string, number>();
  private static periodicTimer: ReturnType<typeof setInterval> | null = null;
  private static startupTimer: ReturnType<typeof setTimeout> | null = null;
  private static watcherSetupTimer: ReturnType<typeof setTimeout> | null = null;

  public static async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    // Defer recursive fs.watch initialization slightly so boot & initial page requests never contend with inotify walks
    this.watcherSetupTimer = setTimeout(() => {
      this.watcherSetupTimer = null;
      if (this.started) {
        void this.syncWatchers();
      }
    }, 6000);
    this.watcherSetupTimer.unref();

    // Wait 10s after boot before running scheduled auto-scans so initial web requests & resume scans settle cleanly
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.runDueScans(true);
    }, 10_000);
    this.startupTimer.unref();

    // Periodic check every 60s against configured autoScanIntervalMinutes
    this.periodicTimer = setInterval(() => {
      void this.runDueScans(false);
    }, PERIODIC_CHECK_MS);
    this.periodicTimer.unref();

    log.info("AutoScanService started");
  }

  public static async refresh(): Promise<void> {
    if (!this.started) return;
    await this.syncWatchers();
  }

  public static getWatchedLibrariesCount(): number {
    return this.watchers.size;
  }

  public static suppressLibrary(libraryId: string, durationMs = 10_000): void {
    const until = Date.now() + Math.max(0, durationMs);
    const prev = this.suppressedUntil.get(libraryId) ?? 0;
    this.suppressedUntil.set(libraryId, Math.max(prev, until));

    const timer = this.debounceTimers.get(libraryId);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(libraryId);
    }
  }

  public static stop(): void {
    this.started = false;

    if (this.watcherSetupTimer) {
      clearTimeout(this.watcherSetupTimer);
      this.watcherSetupTimer = null;
    }

    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }

    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }

    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();

    for (const [libId, entry] of this.watchers.entries()) {
      try {
        entry.watcher.close();
      } catch {
        // ignore watcher close errors
      }
      this.watchers.delete(libId);
    }

    log.info("AutoScanService stopped");
  }

  private static async syncWatchers(): Promise<void> {
    const settings = await SettingsService.getSettings();
    const activeAutoLibs = settings.enableFileWatcher
      ? db
          .select({
            id: libraries.id,
            name: libraries.name,
            path: libraries.path,
          })
          .from(libraries)
          .where(and(eq(libraries.isEnabled, true), eq(libraries.autoScan, true)))
          .all()
      : [];

    const activeMap = new Map(activeAutoLibs.map((l) => [l.id, l]));

    // Close watchers for libraries removed, disabled, or toggled off
    for (const [libId, entry] of this.watchers.entries()) {
      const target = activeMap.get(libId);
      if (!target || target.path !== entry.path) {
        try {
          entry.watcher.close();
        } catch {
          // ignore
        }
        this.watchers.delete(libId);
        const timer = this.debounceTimers.get(libId);
        if (timer) {
          clearTimeout(timer);
          this.debounceTimers.delete(libId);
        }
      }
    }

    // Attach watchers for newly enabled autoScan libraries
    for (const lib of activeAutoLibs) {
      if (this.watchers.has(lib.id)) continue;
      if (!existsSync(lib.path)) {
        log.warn({ libraryId: lib.id, path: lib.path }, "Skipping file watcher: directory missing");
        continue;
      }

      try {
        const watcher = watch(lib.path, { recursive: true }, (_eventType, filename) => {
          if (!this.started) return;
          if (ScannerService.isScanning(lib.id)) return;
          if ((this.suppressedUntil.get(lib.id) ?? 0) > Date.now()) return;
          if (filename) {
            const base = basename(String(filename));
            if (base.startsWith(".") || base.startsWith(".tmp-edit-")) {
              return;
            }
          }
          this.scheduleDebouncedScan(lib.id, lib.name);
        });

        watcher.on("error", (err) => {
          log.warn({ libraryId: lib.id, path: lib.path, err }, "Filesystem watcher error");
          try {
            watcher.close();
          } catch {
            // ignore
          }
          this.watchers.delete(lib.id);
        });

        this.watchers.set(lib.id, { path: lib.path, watcher });
        log.info({ libraryId: lib.id, name: lib.name }, "Attached live filesystem watcher");
      } catch (err) {
        log.warn(
          { libraryId: lib.id, path: lib.path, err },
          "Recursive fs.watch unavailable for path; relying on periodic auto-scan"
        );
      }
    }
  }

  private static scheduleDebouncedScan(libraryId: string, name: string): void {
    const existingTimer = this.debounceTimers.get(libraryId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.debounceTimers.delete(libraryId);
      if (!this.started) return;
      if (ScannerService.isScanning(libraryId)) return;

      const row = db
        .select({
          isEnabled: libraries.isEnabled,
          autoScan: libraries.autoScan,
          path: libraries.path,
          scanStatus: libraries.scanStatus,
        })
        .from(libraries)
        .where(eq(libraries.id, libraryId))
        .get();

      if (!row || !row.isEnabled || !row.autoScan || !existsSync(row.path)) return;
      if (row.scanStatus === ScanStatus.SCANNING) return;

      log.info({ libraryId, name }, "Filesystem change detected; starting incremental auto-scan");
      void ScannerService.scanLibrary(libraryId, ScanType.INCREMENTAL);
    }, WATCH_DEBOUNCE_MS);
    timer.unref();

    this.debounceTimers.set(libraryId, timer);
  }

  private static async runDueScans(isStartup: boolean): Promise<void> {
    if (!this.started) return;

    const settings = await SettingsService.getSettings();
    const intervalMs = settings.autoScanIntervalMinutes * 60_000;

    if (!isStartup && intervalMs <= 0) {
      return;
    }

    const candidates = db
      .select({
        id: libraries.id,
        name: libraries.name,
        path: libraries.path,
        lastScannedAt: libraries.lastScannedAt,
        scanStatus: libraries.scanStatus,
      })
      .from(libraries)
      .where(and(eq(libraries.isEnabled, true), eq(libraries.autoScan, true)))
      .all();

    const now = Date.now();
    for (const lib of candidates) {
      if (!this.started) break;
      if (!existsSync(lib.path)) continue;
      if (ScannerService.isScanning(lib.id) || lib.scanStatus === ScanStatus.SCANNING) continue;

      const lastMs = lib.lastScannedAt ? lib.lastScannedAt.getTime() : 0;
      const isDue = isStartup || (intervalMs > 0 && now - lastMs >= intervalMs);
      if (!isDue) continue;

      log.info(
        { libraryId: lib.id, name: lib.name, reason: isStartup ? "startup" : "interval" },
        "Triggering scheduled incremental auto-scan"
      );
      try {
        await ScannerService.scanLibrary(lib.id, ScanType.INCREMENTAL);
      } catch (err) {
        log.warn({ libraryId: lib.id, err }, "Scheduled auto-scan failed");
      }
    }
  }
}
