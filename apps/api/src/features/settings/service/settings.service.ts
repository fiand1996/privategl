import { db } from "../../../common/db/index.js";
import { settings } from "../schema/settings.schema.js";
import {
  ThemeMode,
  type AppSettings,
  type UpdateSettingsInput,
} from "@repo/contracts";

const DEFAULT_SETTINGS: AppSettings = {
  appName: "PrivateGL",
  allowRegistration: true,
  themePreference: ThemeMode.DARK,
  accentColor: "#3b82f6",
  trashRetentionDays: 30,
  autoScanIntervalMinutes: 30,
  enableFileWatcher: true,
  scanConcurrency: 3,
  scanYieldMs: 15,
  thumbnailConcurrency: 2,
  resumeInterruptedScansOnBoot: true,
  mlEnabled: false,
  mlAutoProcess: false,
  checkUpdatesEnabled: true,
};

function parseClampedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

export class SettingsService {
  static async getSettings(): Promise<AppSettings> {
    const records = db.select().from(settings).all();
    const map = new Map(records.map((r) => [r.key, r.value]));

    return {
      appName: map.get("appName") ?? DEFAULT_SETTINGS.appName,
      allowRegistration: map.has("allowRegistration")
        ? map.get("allowRegistration") === "true"
        : DEFAULT_SETTINGS.allowRegistration,
      themePreference:
        (map.get("themePreference") as AppSettings["themePreference"]) ??
        DEFAULT_SETTINGS.themePreference,
      accentColor: map.get("accentColor") ?? DEFAULT_SETTINGS.accentColor,
      trashRetentionDays: parseClampedInt(
        map.get("trashRetentionDays"),
        DEFAULT_SETTINGS.trashRetentionDays,
        0,
        3650,
      ),
      autoScanIntervalMinutes: parseClampedInt(
        map.get("autoScanIntervalMinutes"),
        DEFAULT_SETTINGS.autoScanIntervalMinutes,
        0,
        10080,
      ),
      enableFileWatcher: map.has("enableFileWatcher")
        ? map.get("enableFileWatcher") === "true"
        : DEFAULT_SETTINGS.enableFileWatcher,
      scanConcurrency: parseClampedInt(
        map.get("scanConcurrency"),
        DEFAULT_SETTINGS.scanConcurrency,
        1,
        12,
      ),
      scanYieldMs: parseClampedInt(
        map.get("scanYieldMs"),
        DEFAULT_SETTINGS.scanYieldMs,
        0,
        200,
      ),
      thumbnailConcurrency: parseClampedInt(
        map.get("thumbnailConcurrency"),
        DEFAULT_SETTINGS.thumbnailConcurrency,
        1,
        8,
      ),
      resumeInterruptedScansOnBoot: map.has("resumeInterruptedScansOnBoot")
        ? map.get("resumeInterruptedScansOnBoot") === "true"
        : DEFAULT_SETTINGS.resumeInterruptedScansOnBoot,
      mlEnabled: map.has("mlEnabled")
        ? map.get("mlEnabled") === "true"
        : DEFAULT_SETTINGS.mlEnabled,
      mlAutoProcess: map.has("mlAutoProcess")
        ? map.get("mlAutoProcess") === "true"
        : DEFAULT_SETTINGS.mlAutoProcess,
      checkUpdatesEnabled: map.has("checkUpdatesEnabled")
        ? map.get("checkUpdatesEnabled") === "true"
        : DEFAULT_SETTINGS.checkUpdatesEnabled,
    };
  }

  static async updateSettings(
    input: UpdateSettingsInput,
  ): Promise<AppSettings> {
    const now = new Date();

    const upsert = (key: string, val: string) => {
      db.insert(settings)
        .values({ key, value: val, updatedAt: now })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: val, updatedAt: now },
        })
        .run();
    };

    if (input.appName !== undefined) upsert("appName", input.appName);
    if (input.allowRegistration !== undefined)
      upsert("allowRegistration", String(input.allowRegistration));
    if (input.themePreference !== undefined)
      upsert("themePreference", input.themePreference);
    if (input.accentColor !== undefined)
      upsert("accentColor", input.accentColor);
    if (input.trashRetentionDays !== undefined)
      upsert(
        "trashRetentionDays",
        String(Math.floor(input.trashRetentionDays)),
      );
    if (input.autoScanIntervalMinutes !== undefined)
      upsert(
        "autoScanIntervalMinutes",
        String(Math.floor(input.autoScanIntervalMinutes)),
      );
    if (input.enableFileWatcher !== undefined)
      upsert("enableFileWatcher", String(input.enableFileWatcher));
    if (input.scanConcurrency !== undefined) {
      upsert(
        "scanConcurrency",
        String(Math.max(1, Math.min(12, Math.floor(input.scanConcurrency)))),
      );
    }
    if (input.scanYieldMs !== undefined) {
      upsert(
        "scanYieldMs",
        String(Math.max(0, Math.min(200, Math.floor(input.scanYieldMs)))),
      );
    }
    if (input.thumbnailConcurrency !== undefined) {
      const clampedThumbs = Math.max(
        1,
        Math.min(8, Math.floor(input.thumbnailConcurrency)),
      );
      upsert("thumbnailConcurrency", String(clampedThumbs));
      const { setThumbnailWorkerConcurrency } =
        await import("../../photos/workers/thumbnail.worker.js");
      setThumbnailWorkerConcurrency(clampedThumbs);
    }
    if (input.resumeInterruptedScansOnBoot !== undefined) {
      upsert(
        "resumeInterruptedScansOnBoot",
        String(input.resumeInterruptedScansOnBoot),
      );
    }
    if (input.mlEnabled !== undefined)
      upsert("mlEnabled", String(input.mlEnabled));
    if (input.mlAutoProcess !== undefined)
      upsert("mlAutoProcess", String(input.mlAutoProcess));
    if (input.checkUpdatesEnabled !== undefined)
      upsert("checkUpdatesEnabled", String(input.checkUpdatesEnabled));

    if (
      input.autoScanIntervalMinutes !== undefined ||
      input.enableFileWatcher !== undefined
    ) {
      const { AutoScanService } =
        await import("../../libraries/service/auto-scan.service.js");
      void AutoScanService.refresh();
    }

    return this.getSettings();
  }
}
