import {
  CleanupThumbnailsResult,
  MlEngineStatusResponse,
  normalizeSemverString,
  ReleaseUpdateStatus,
  ThumbnailCacheStats,
  UserRole,
} from "@repo/contracts";
import {
  ArrowUpRight,
  Clock,
  Cpu,
  Globe,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Save,
  Sliders,
  Sparkles,
  Trash2,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { useToast } from "../../common/context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import { api } from "../../common/lib/api-client";
import { AdminTabHeader } from "./AdminTabHeader";

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}

const RETENTION_PRESETS = [
  { label: "Never (Manual)", days: 0 },
  { label: "7 Days", days: 7 },
  { label: "14 Days", days: 14 },
  { label: "30 Days", days: 30 },
  { label: "60 Days", days: 60 },
  { label: "90 Days", days: 90 },
];

const AUTO_SCAN_PRESETS = [
  { label: "Disabled (0m)", minutes: 0 },
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "6 hours", minutes: 360 },
  { label: "24 hours", minutes: 1440 },
];

export const ServerSettingsPanel: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const [saving, setSaving] = useState(false);
  const [cleaningThumbs, setCleaningThumbs] = useState(false);
  const [lastCleanupResult, setLastCleanupResult] =
    useState<CleanupThumbnailsResult | null>(null);
  const [thumbStats, setThumbStats] = useState<ThumbnailCacheStats | null>(null);
  const [loadingThumbStats, setLoadingThumbStats] = useState(false);
  const [trashRetentionDays, setTrashRetentionDays] = useState(30);
  const [autoScanIntervalMinutes, setAutoScanIntervalMinutes] = useState(30);
  const [enableFileWatcher, setEnableFileWatcher] = useState(true);
  const [mlEnabled, setMlEnabled] = useState(false);
  const [mlAutoProcess, setMlAutoProcess] = useState(false);
  const [mlStatus, setMlStatus] = useState<MlEngineStatusResponse | null>(null);
  const [mlBusy, setMlBusy] = useState(false);
  const [refreshingMl, setRefreshingMl] = useState(false);
  const [webpQuality, setWebpQuality] = useState(80);
  const [scanConcurrency, setScanConcurrency] = useState(3);
  const [scanYieldMs, setScanYieldMs] = useState(15);
  const [thumbnailConcurrency, setThumbnailConcurrency] = useState(2);
  const [resumeInterruptedScansOnBoot, setResumeInterruptedScansOnBoot] =
    useState(true);
  const [checkUpdatesEnabled, setCheckUpdatesEnabled] = useState(true);
  const [updateStatus, setUpdateStatus] = useState<ReleaseUpdateStatus | null>(
    null,
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const loadMlStatus = async (forceRefresh = false) => {
    if (forceRefresh) setRefreshingMl(true);
    try {
      const st = await api.ml.getStatus(forceRefresh);
      setMlStatus(st);
    } catch {
      if (forceRefresh) {
        toastError("Failed to refresh ML engine status");
      }
    } finally {
      if (forceRefresh) setRefreshingMl(false);
    }
  };

  const loadUpdateStatus = async (forceRefresh = false) => {
    try {
      const status = await api.health.checkUpdate(forceRefresh);
      setUpdateStatus(status);
    } catch {
      // Silent offline fallback
    }
  };

  const loadThumbStats = async (forceRefresh = false) => {
    setLoadingThumbStats(true);
    try {
      const stats = await api.libraries.getThumbnailStats(forceRefresh);
      setThumbStats(stats);
    } catch {
      if (forceRefresh) {
        toastError("Failed to measure thumbnail directory size");
      }
    } finally {
      setLoadingThumbStats(false);
    }
  };

  useEffect(() => {
    let active = true;
    api.settings
      .get()
      .then((s) => {
        if (active) {
          setTrashRetentionDays(s.trashRetentionDays);
          setAutoScanIntervalMinutes(s.autoScanIntervalMinutes);
          setEnableFileWatcher(s.enableFileWatcher);
          setScanConcurrency(s.scanConcurrency ?? 3);
          setScanYieldMs(s.scanYieldMs ?? 15);
          setThumbnailConcurrency(s.thumbnailConcurrency ?? 2);
          setResumeInterruptedScansOnBoot(
            s.resumeInterruptedScansOnBoot ?? true,
          );
          setMlEnabled(Boolean(s.mlEnabled));
          setMlAutoProcess(Boolean(s.mlAutoProcess));
          setCheckUpdatesEnabled(s.checkUpdatesEnabled ?? true);
        }
      })
      .catch(() => {});
    void loadMlStatus();
    void loadUpdateStatus(false);
    if (user?.role === UserRole.ADMIN) {
      void loadThumbStats(false);
    }
    return () => {
      active = false;
    };
  }, [user?.role]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const clampedDays = Math.max(
        0,
        Math.min(3650, Math.floor(Number(trashRetentionDays) || 0)),
      );
      const clampedInterval = Math.max(
        0,
        Math.min(10080, Math.floor(Number(autoScanIntervalMinutes) || 0)),
      );
      const clampedScanConcurrency = Math.max(
        1,
        Math.min(12, Math.floor(Number(scanConcurrency) || 3)),
      );
      const clampedScanYieldMs = Math.max(
        0,
        Math.min(200, Math.floor(Number(scanYieldMs) || 0)),
      );
      const clampedThumbnailConcurrency = Math.max(
        1,
        Math.min(8, Math.floor(Number(thumbnailConcurrency) || 2)),
      );
      const updated = await api.settings.update({
        trashRetentionDays: clampedDays,
        autoScanIntervalMinutes: clampedInterval,
        enableFileWatcher,
        scanConcurrency: clampedScanConcurrency,
        scanYieldMs: clampedScanYieldMs,
        thumbnailConcurrency: clampedThumbnailConcurrency,
        resumeInterruptedScansOnBoot,
        mlEnabled,
        mlAutoProcess,
        checkUpdatesEnabled,
      });
      setTrashRetentionDays(updated.trashRetentionDays);
      setAutoScanIntervalMinutes(updated.autoScanIntervalMinutes);
      setEnableFileWatcher(updated.enableFileWatcher);
      setScanConcurrency(updated.scanConcurrency);
      setScanYieldMs(updated.scanYieldMs);
      setThumbnailConcurrency(updated.thumbnailConcurrency);
      setResumeInterruptedScansOnBoot(updated.resumeInterruptedScansOnBoot);
      setMlEnabled(Boolean(updated.mlEnabled));
      setMlAutoProcess(Boolean(updated.mlAutoProcess));
      setCheckUpdatesEnabled(updated.checkUpdatesEnabled ?? true);
      await loadMlStatus();
      await loadUpdateStatus(false);
      toastSuccess("Server configuration updated successfully");
    } catch {
      toastError("Failed to save server configuration");
    } finally {
      setSaving(false);
    }
  };

  const handleCleanupThumbnails = async () => {
    setCleaningThumbs(true);
    try {
      const res = await api.libraries.cleanupOrphanThumbnails();
      setLastCleanupResult(res);
      await loadThumbStats(false);
      toastSuccess(
        res.deletedFiles > 0
          ? `Cleaned ${res.deletedFiles} orphan thumbnails (${formatBytesShort(res.reclaimedBytes)} freed)`
          : `All ${res.scannedFiles} cached thumbnails are in use (0 orphans)`,
      );
    } catch (err: unknown) {
      toastError(
        err instanceof Error
          ? err.message
          : "Failed to clean orphan thumbnails",
      );
    } finally {
      setCleaningThumbs(false);
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Sliders className="h-5 w-5 text-accent" />
            <span>Server Settings</span>
          </>
        }
        description="Media scanning & worker tuning, thumbnail cache, Machine Learning engine, trash retention, and update notifications."
      />

      {/* Section 1: Auto-Scan & Background Library Sync */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-accent-subtle text-accent flex items-center justify-center">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Auto-Scan & Background Sync
              </h3>
              <p className="text-xs text-content-muted">
                Automatic incremental indexing for libraries with Auto-Scan
                enabled
              </p>
            </div>
          </div>
          <Badge
            variant={
              autoScanIntervalMinutes > 0 || enableFileWatcher
                ? "success"
                : "outline"
            }
          >
            {enableFileWatcher ? "Watcher Active" : "Interval Only"}
          </Badge>
        </div>

        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            {AUTO_SCAN_PRESETS.map((preset) => {
              const active = autoScanIntervalMinutes === preset.minutes;
              return (
                <button
                  key={preset.minutes}
                  type="button"
                  onClick={() => setAutoScanIntervalMinutes(preset.minutes)}
                  className={`px-3 py-1.5 rounded-full font-medium border transition-colors cursor-pointer ${
                    active
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-canvas text-content-secondary border-border-default hover:text-content-primary hover:bg-surface-hover"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <label
              htmlFor="autoScanIntervalCustom"
              className="font-semibold text-content-secondary"
            >
              Periodic Interval (Minutes):
            </label>
            <input
              id="autoScanIntervalCustom"
              type="number"
              min={0}
              max={10080}
              value={autoScanIntervalMinutes}
              onChange={(e) =>
                setAutoScanIntervalMinutes(Math.max(0, Number(e.target.value)))
              }
              className="w-28 font-mono text-sm bg-canvas border border-border-default rounded-lg px-3 py-1.5 text-content-primary focus:outline-none focus:border-accent"
            />
            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-content-primary">
              <input
                type="checkbox"
                checked={enableFileWatcher}
                onChange={(e) => setEnableFileWatcher(e.target.checked)}
                className="rounded border-border-default bg-canvas text-accent focus:ring-accent"
              />
              <span>Enable Live Filesystem Watcher (3s debounce)</span>
            </label>
          </div>
        </div>
      </Card>

      {/* Section 2: Scanner & Background Worker Tuning */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-info-subtle text-info flex items-center justify-center">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Scanner &amp; Background Worker Tuning
              </h3>
              <p className="text-xs text-content-muted">
                Dial concurrency &amp; event-loop pacing to match your hardware
                (low-power NAS/VPS vs multi-core server)
              </p>
            </div>
          </div>
          <Badge variant="info">Live Settings</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-canvas border border-border-subtle space-y-1.5">
            <label
              htmlFor="thumbnailConcurrencyInput"
              className="text-content-muted block font-medium"
            >
              Thumbnail Worker Concurrency
            </label>
            <div className="flex items-center gap-2">
              <input
                id="thumbnailConcurrencyInput"
                type="number"
                min={1}
                max={8}
                value={thumbnailConcurrency}
                onChange={(e) =>
                  setThumbnailConcurrency(
                    Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                  )
                }
                className="w-20 font-mono text-sm bg-surface border border-border-default rounded-lg px-2 py-1 text-content-primary focus:outline-none focus:border-accent"
              />
              <span className="text-content-subtle">jobs</span>
            </div>
            <p className="text-[10px] text-content-subtle">
              Default <span className="font-mono">2</span>. Use 1–2 on 2-core
              rigs, 4–8 on fast multi-core CPUs.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-canvas border border-border-subtle space-y-1.5">
            <label
              htmlFor="scanConcurrencyInput"
              className="text-content-muted block font-medium"
            >
              Scanner File Concurrency
            </label>
            <div className="flex items-center gap-2">
              <input
                id="scanConcurrencyInput"
                type="number"
                min={1}
                max={12}
                value={scanConcurrency}
                onChange={(e) =>
                  setScanConcurrency(
                    Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                  )
                }
                className="w-20 font-mono text-sm bg-surface border border-border-default rounded-lg px-2 py-1 text-content-primary focus:outline-none focus:border-accent"
              />
              <span className="text-content-subtle">files</span>
            </div>
            <p className="text-[10px] text-content-subtle">
              Default <span className="font-mono">3</span>. Files inspected
              simultaneously per scan chunk.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-canvas border border-border-subtle space-y-1.5">
            <label
              htmlFor="scanYieldMsInput"
              className="text-content-muted block font-medium"
            >
              Event-Loop Yield Delay
            </label>
            <div className="flex items-center gap-2">
              <input
                id="scanYieldMsInput"
                type="number"
                min={0}
                max={200}
                value={scanYieldMs}
                onChange={(e) =>
                  setScanYieldMs(
                    Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                  )
                }
                className="w-20 font-mono text-sm bg-surface border border-border-default rounded-lg px-2 py-1 text-content-primary focus:outline-none focus:border-accent"
              />
              <span className="text-content-subtle">ms</span>
            </div>
            <p className="text-[10px] text-content-subtle">
              Default <span className="font-mono">15ms</span>. Keeps Web UI
              responsive while scanning large folders.
            </p>
          </div>
        </div>

        <label className="p-3 rounded-xl bg-canvas border border-border-subtle flex items-center justify-between gap-3 cursor-pointer select-none text-xs">
          <div>
            <span className="font-semibold text-content-primary block">
              Auto-Resume Interrupted Scans on Server Boot
            </span>
            <span className="text-[11px] text-content-muted">
              Resumes incomplete library scans 3s after restart; disable if you
              prefer triggering missed scans manually.
            </span>
          </div>
          <input
            type="checkbox"
            checked={resumeInterruptedScansOnBoot}
            onChange={(e) => setResumeInterruptedScansOnBoot(e.target.checked)}
            className="h-4 w-4 rounded border-border-default bg-surface text-accent focus:ring-accent"
          />
        </label>
      </Card>

      {/* Section 3: Thumbnail & Cache Maintenance */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-warning-subtle text-warning flex items-center justify-center">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Thumbnail &amp; Cache Maintenance
              </h3>
              <p className="text-xs text-content-muted">
                Multi-tier WebP previews (360px small, 800px medium, 1600px
                large) via Sharp
              </p>
            </div>
          </div>
          <Badge variant="default">
            {thumbStats
              ? formatBytesShort(thumbStats.totalBytes)
              : "WebP Cache"}
          </Badge>
        </div>

        {user?.role === UserRole.ADMIN && (
          <div className="rounded-xl border border-border-subtle bg-canvas p-3.5 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-content-primary block">
                  Thumbnail Storage Footprint
                </span>
                <span className="text-[11px] text-content-muted">
                  {thumbStats
                    ? `${formatBytesShort(thumbStats.totalBytes)} across ${thumbStats.totalFiles.toLocaleString()} cached files`
                    : loadingThumbStats
                      ? "Measuring data/thumbnails/..."
                      : "Size measurement unavailable"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {thumbStats && (
                  <span className="text-[10px] text-content-subtle">
                    {thumbStats.cached ? "Cached · " : "Updated "}
                    {new Date(thumbStats.measuredAt).toLocaleTimeString()}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void loadThumbStats(true)}
                  disabled={loadingThumbStats}
                  title="Rescan thumbnail cache directory"
                  className="h-7 w-7 rounded-full border border-border-subtle bg-surface flex items-center justify-center text-content-muted hover:text-content-primary cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingThumbStats ? "animate-spin" : ""}`}
                  />
                </button>
              </div>
            </div>

            {thumbStats && (
              <div className="grid grid-cols-3 gap-2 pt-0.5">
                {thumbStats.tiers.map((tier) => (
                  <div
                    key={tier.size}
                    className="rounded-lg border border-border-subtle bg-surface px-2.5 py-2 min-w-0"
                  >
                    <div className="text-[10px] uppercase tracking-wider text-content-muted">
                      {tier.size}
                    </div>
                    <div className="font-mono text-xs font-semibold text-content-primary truncate">
                      {formatBytesShort(tier.sizeBytes)}
                    </div>
                    <div className="text-[10px] text-content-subtle truncate">
                      {tier.fileCount.toLocaleString()} files
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-1.5 text-xs max-w-md">
          <div className="flex justify-between items-center">
            <span className="font-semibold text-content-secondary">
              WebP Compression Quality
            </span>
            <span className="font-mono font-bold text-accent">
              {webpQuality}%
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={100}
            value={webpQuality}
            onChange={(e) => setWebpQuality(Number(e.target.value))}
            className="w-full accent-accent cursor-pointer"
          />
          <p className="text-[10px] text-content-subtle">
            Balance between thumbnail sharpness and disk cache usage
            (recommended: 80%).
          </p>
        </div>

        {user?.role === UserRole.ADMIN && (
          <div className="pt-3 border-t border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs">
              <p className="font-semibold text-content-primary">
                Orphan Thumbnail Cache Cleanup
              </p>
              <p className="text-[11px] text-content-muted mt-0.5">
                {lastCleanupResult
                  ? `Last run: scanned ${lastCleanupResult.scannedFiles.toLocaleString()} files, removed ${lastCleanupResult.deletedFiles.toLocaleString()} orphans (${formatBytesShort(lastCleanupResult.reclaimedBytes)} freed).`
                  : "Sweep data/thumbnails/ and remove leftover WebP files from deleted Spaces or Libraries."}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={cleaningThumbs}
              onClick={() => void handleCleanupThumbnails()}
              className="flex items-center gap-1.5 self-start sm:self-auto cursor-pointer shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5 text-danger" />
              Clean Orphan Thumbnails
            </Button>
          </div>
        )}
      </Card>

      {/* Section 4: Machine Learning Engine (Global Controls) */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-accent-subtle text-accent flex items-center justify-center">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Machine Learning Engine
              </h3>
              <p className="text-xs text-content-muted">
                Global Machine Learning service — per-Space indexing &amp; face
                clustering live in{" "}
                <Link
                  to="/libraries"
                  className="text-accent hover:underline font-medium"
                >
                  Space Libraries
                </Link>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                !mlEnabled
                  ? "outline"
                  : mlStatus?.online
                    ? "success"
                    : "warning"
              }
            >
              {!mlEnabled
                ? "Disabled"
                : mlStatus?.online
                  ? `Online · ${mlStatus.gpuName || mlStatus.device?.toUpperCase() || "Ready"}`
                  : "Offline"}
            </Badge>
            {mlEnabled && !mlStatus?.online && mlStatus?.textFallback?.active && (
              <Badge variant="info">
                Text Fallback ·{" "}
                {mlStatus.textFallback.device?.toUpperCase() || "CPU"}
              </Badge>
            )}
            <button
              type="button"
              onClick={() => void loadMlStatus(true)}
              disabled={refreshingMl}
              title="Refresh Machine Learning engine status"
              className="h-7 w-7 rounded-full border border-border-subtle bg-canvas flex items-center justify-center text-content-muted hover:text-content-primary cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingMl ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <label className="p-3 rounded-xl bg-canvas border border-border-subtle flex items-center justify-between gap-3 cursor-pointer select-none">
            <div>
              <span className="font-semibold text-content-primary block">
                Enable Machine Learning
              </span>
              <span className="text-[11px] text-content-muted">
                Allow Semantic / Visual Search and Machine Learning indexing
                across Spaces
              </span>
            </div>
            <input
              type="checkbox"
              checked={mlEnabled}
              onChange={(e) => setMlEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-border-default text-accent focus:ring-accent"
            />
          </label>

          <label className="p-3 rounded-xl bg-canvas border border-border-subtle flex items-center justify-between gap-3 cursor-pointer select-none">
            <div>
              <span className="font-semibold text-content-primary block">
                Auto-Index on Scan &amp; Upload
              </span>
              <span className="text-[11px] text-content-muted">
                Leave unchecked for Manual-Only mode when you prefer keeping GPU
                idle during desktop work
              </span>
            </div>
            <input
              type="checkbox"
              checked={mlAutoProcess}
              disabled={!mlEnabled}
              onChange={(e) => setMlAutoProcess(e.target.checked)}
              className="h-4 w-4 rounded border-border-default text-accent focus:ring-accent disabled:opacity-40"
            />
          </label>
        </div>

        {mlStatus && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
                <span className="text-[10px] text-content-muted block">
                  Embedding Model
                </span>
                <span
                  className="font-mono font-semibold text-content-primary truncate block"
                  title={mlStatus.model || undefined}
                >
                  {mlStatus.model || "Unavailable"}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
                <span className="text-[10px] text-content-muted block">
                  Global Queue
                </span>
                <span className="font-mono font-semibold text-content-primary">
                  {mlStatus.queuePaused ? "Paused" : "Active"} (
                  {mlStatus.queueCounts.active} active ·{" "}
                  {mlStatus.queueCounts.waiting} waiting)
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
                <span className="text-[10px] text-content-muted block">
                  GPU VRAM
                </span>
                <span className="font-mono font-semibold text-content-primary">
                  {mlStatus.vramTotalMb
                    ? `${mlStatus.vramAllocatedMb ?? 0} / ${mlStatus.vramTotalMb} MB`
                    : mlStatus.online
                      ? mlStatus.device?.toUpperCase() || "CPU"
                      : "Offline"}
                </span>
              </div>
            </div>

            {mlStatus.textFallback?.configured && (
              <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="text-[10px] text-content-muted block">
                    Semantic Text Fallback (Lite ONNX)
                  </span>
                  <span
                    className="font-mono font-semibold text-content-primary truncate block"
                    title={mlStatus.textFallback.model || undefined}
                  >
                    {mlStatus.textFallback.model ||
                      mlStatus.textFallback.serviceUrl ||
                      "Configured"}
                  </span>
                  {mlStatus.textFallback.online &&
                    !mlStatus.textFallback.compatibleWithSpace && (
                      <span className="text-[10px] text-warning block mt-0.5">
                        Model mismatch with indexed Space embeddings — fallback
                        skipped
                      </span>
                    )}
                </div>
                <Badge
                  variant={
                    !mlStatus.textFallback.online
                      ? "warning"
                      : mlStatus.textFallback.active
                        ? "info"
                        : "outline"
                  }
                >
                  {!mlStatus.textFallback.online
                    ? "Offline"
                    : mlStatus.textFallback.active
                      ? `Active · ${mlStatus.textFallback.device?.toUpperCase() || "CPU"}`
                      : `Standby · ${mlStatus.textFallback.device?.toUpperCase() || "CPU"}`}
                </Badge>
              </div>
            )}

            {mlStatus.online && mlStatus.models && (
              <div className="rounded-xl border border-border-subtle bg-canvas/70 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-muted">
                    Service Models
                  </span>
                  <span className="text-[11px] text-content-subtle">
                    ONNX / PyTorch models reported by Machine Learning service
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                  {(
                    [
                      {
                        label: "Semantic Search",
                        info: mlStatus.models.embedding,
                      },
                      {
                        label: "Face Recognition",
                        info: mlStatus.models.faces,
                      },
                      { label: "OCR Text", info: mlStatus.models.ocr },
                      {
                        label: "Illustration Tagging",
                        info: mlStatus.models.illustrationTagger,
                      },
                      ...(mlStatus.models.photoTagger
                        ? [
                            {
                              label: "Photo Auto-Tags",
                              info: mlStatus.models.photoTagger,
                            },
                          ]
                        : []),
                      {
                        label: "Remove Background",
                        info: mlStatus.models.removeBackground,
                      },
                      { label: "Upscale (2x)", info: mlStatus.models.upscale },
                    ] as const
                  ).map(({ label, info }) => {
                    const providerLabel = info.provider
                      ? info.provider.replace(/ExecutionProvider$/i, "")
                      : null;
                    return (
                      <div
                        key={label}
                        className="rounded-lg border border-border-subtle bg-surface px-3 py-2 space-y-1 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-content-secondary truncate">
                            {label}
                          </span>
                          <Badge variant={info.loaded ? "success" : "outline"}>
                            {info.loaded ? "Loaded" : "Lazy"}
                          </Badge>
                        </div>
                        <div
                          className="font-mono text-[11px] font-semibold text-content-primary truncate"
                          title={info.name || undefined}
                        >
                          {info.name || "Unavailable"}
                        </div>
                        {providerLabel && (
                          <div className="text-[10px] text-content-muted truncate">
                            Provider: {providerLabel}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {mlEnabled && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              disabled={mlBusy}
              onClick={async () => {
                setMlBusy(true);
                try {
                  if (mlStatus?.queuePaused) {
                    await api.ml.resumeQueue();
                    toastSuccess("ML processing queue resumed");
                  } else {
                    await api.ml.pauseQueue();
                    toastSuccess("ML processing queue paused");
                  }
                  await loadMlStatus();
                } catch {
                  toastError("Failed to toggle ML queue state");
                } finally {
                  setMlBusy(false);
                }
              }}
            >
              {mlStatus?.queuePaused ? (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Resume Queue</span>
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause Queue</span>
                </>
              )}
            </Button>

            {mlStatus?.online && mlStatus.modelLoaded && (
              <Button
                size="sm"
                variant="outline"
                disabled={mlBusy}
                onClick={async () => {
                  setMlBusy(true);
                  try {
                    await api.ml.unloadVram();
                    toastSuccess("Released ML model from VRAM");
                    await loadMlStatus();
                  } catch {
                    toastError("Failed to unload VRAM");
                  } finally {
                    setMlBusy(false);
                  }
                }}
              >
                <span>Unload VRAM</span>
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* Section 5: Trash & Retention Policy */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-danger-subtle text-danger flex items-center justify-center">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Trash & Auto-Purge Retention Policy
              </h3>
              <p className="text-xs text-content-muted">
                Configure how long trashed media stays recoverable before
                permanent deletion from disk
              </p>
            </div>
          </div>
          <Badge variant={trashRetentionDays > 0 ? "warning" : "outline"}>
            {trashRetentionDays > 0
              ? `${trashRetentionDays} Days`
              : "Manual Only"}
          </Badge>
        </div>

        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-2">
            {RETENTION_PRESETS.map((preset) => {
              const active = trashRetentionDays === preset.days;
              return (
                <button
                  key={preset.days}
                  type="button"
                  onClick={() => setTrashRetentionDays(preset.days)}
                  className={`px-3 py-1.5 rounded-full font-medium border transition-colors cursor-pointer ${
                    active
                      ? "bg-accent text-accent-foreground border-accent"
                      : "bg-canvas text-content-secondary border-border-default hover:text-content-primary hover:bg-surface-hover"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <label
              htmlFor="trashRetentionCustom"
              className="font-semibold text-content-secondary"
            >
              Custom Retention (Days):
            </label>
            <input
              id="trashRetentionCustom"
              type="number"
              min={0}
              max={3650}
              value={trashRetentionDays}
              onChange={(e) =>
                setTrashRetentionDays(Math.max(0, Number(e.target.value)))
              }
              className="w-28 font-mono text-sm bg-canvas border border-border-default rounded-lg px-3 py-1.5 text-content-primary focus:outline-none focus:border-accent"
            />
            <span className="text-[11px] text-content-muted">
              Set to <code className="font-mono text-content-primary">0</code>{" "}
              to disable auto-purge. Permanent deletion unlinks original files
              on disk + cached thumbnails.
            </span>
          </div>
        </div>
      </Card>

      {/* Section 6: System Updates (GitHub Releases) */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-info-subtle text-info flex items-center justify-center">
              <Globe className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Release Update Notifications
              </h3>
              <p className="text-xs text-content-muted">
                Periodically check GitHub Releases and notify administrators
                when a newer PrivateGL version is available
              </p>
            </div>
          </div>
          <Badge
            variant={
              updateStatus?.hasUpdate
                ? "info"
                : checkUpdatesEnabled
                  ? "success"
                  : "outline"
            }
          >
            {updateStatus?.hasUpdate && updateStatus.latestVersion
              ? `v${normalizeSemverString(updateStatus.latestVersion)} Available`
              : checkUpdatesEnabled
                ? "Enabled"
                : "Disabled"}
          </Badge>
        </div>

        <div className="space-y-3 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none text-content-primary">
            <input
              type="checkbox"
              checked={checkUpdatesEnabled}
              onChange={(e) => setCheckUpdatesEnabled(e.target.checked)}
              className="rounded border-border-default bg-canvas text-accent focus:ring-accent"
            />
            <span>Check GitHub Releases automatically for new versions</span>
          </label>

          {updateStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border-subtle bg-canvas p-3">
              <div>
                <span className="text-content-muted block">
                  Running Version
                </span>
                <span className="font-mono font-semibold text-content-primary">
                  v{normalizeSemverString(updateStatus.currentVersion)}
                </span>
              </div>
              <div>
                <span className="text-content-muted block">Latest GitHub</span>
                <span className="font-mono font-semibold text-content-primary">
                  {updateStatus.latestVersion
                    ? `v${normalizeSemverString(updateStatus.latestVersion)}`
                    : updateStatus.enabled
                      ? "Unavailable"
                      : "Disabled"}
                </span>
              </div>
              <div>
                <span className="text-content-muted block">Last Checked</span>
                <span className="font-mono font-semibold text-content-primary">
                  {updateStatus.checkedAt
                    ? new Date(updateStatus.checkedAt).toLocaleString()
                    : "Not checked yet"}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              disabled={!checkUpdatesEnabled || checkingUpdate}
              onClick={async () => {
                setCheckingUpdate(true);
                try {
                  const res = await api.health.checkUpdate(true);
                  setUpdateStatus(res);
                  if (!res.enabled) {
                    toastSuccess(
                      "Save settings first to enable update checking",
                    );
                  } else if (res.hasUpdate && res.latestVersion) {
                    toastSuccess(
                      `New release v${normalizeSemverString(res.latestVersion)} available`,
                    );
                  } else if (res.latestVersion) {
                    toastSuccess("PrivateGL is up to date");
                  } else {
                    toastError(
                      "Could not reach GitHub Releases (offline or rate-limited)",
                    );
                  }
                } catch {
                  toastError("Failed to check for updates");
                } finally {
                  setCheckingUpdate(false);
                }
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`}
              />
              <span>{checkingUpdate ? "Checking..." : "Check Now"}</span>
            </Button>

            {updateStatus?.hasUpdate && updateStatus.releaseUrl && (
              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  window.open(
                    updateStatus.releaseUrl as string,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
              >
                <span>Open Release</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="flex items-center justify-end pt-2">
        <Button
          onClick={handleSave}
          isLoading={saving}
          variant="primary"
          className="flex items-center gap-2 cursor-pointer"
        >
          <Save className="h-4 w-4" />
          <span>Save Changes</span>
        </Button>
      </div>
    </div>
  );
};
