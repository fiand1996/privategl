import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Database,
  Cpu,
  Clock,
  Layers,
  FolderSync,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Settings2,
} from "lucide-react";
import {
  SseEventType,
  SystemQueueAction,
  SystemQueueId,
  type HealthCheckResult,
  type QueueMonitorStatus,
  type ScanProgressEventData,
  type SystemJobsOverview,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { Card } from "../../common/components/ui/Card";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { AdminTabHeader } from "../admin/AdminTabHeader";
import { Skeleton } from "../../common/components/ui/Skeleton";

const QUEUE_DISPLAY_META: Record<
  SystemQueueId,
  { title: string; description: string }
> = {
  [SystemQueueId.THUMBNAIL]: {
    title: "Thumbnail Generation",
    description: "Sharp WebP & FFmpeg preview generation queue",
  },
  [SystemQueueId.ML]: {
    title: "ML Processing",
    description: "Embeddings, OCR, face detection & auto-tagging queue",
  },
};

const QUEUE_COUNT_FIELDS: Array<{
  key: keyof QueueMonitorStatus["counts"];
  label: string;
  toneClass: string;
}> = [
  { key: "active", label: "Active", toneClass: "text-accent" },
  { key: "waiting", label: "Waiting", toneClass: "text-content-primary" },
  { key: "delayed", label: "Delayed", toneClass: "text-warning" },
  { key: "failed", label: "Failed", toneClass: "text-danger" },
];

const QUEUE_ACTION_LABELS: Record<SystemQueueAction, string> = {
  [SystemQueueAction.PAUSE]: "Queue paused",
  [SystemQueueAction.RESUME]: "Queue resumed",
  [SystemQueueAction.RETRY_FAILED]: "Failed jobs re-queued",
  [SystemQueueAction.CLEAN_FAILED]: "Failed jobs cleared",
};

function getQueueBadge(queue: QueueMonitorStatus): {
  variant: "success" | "warning" | "danger";
  label: string;
} {
  if (!queue.redisAvailable) {
    return { variant: "danger", label: "Redis Offline" };
  }
  if (queue.paused) {
    return { variant: "warning", label: "Paused" };
  }
  return { variant: "success", label: "Running" };
}

export const DashboardView: React.FC = () => {
  const [health, setHealth] = useState<HealthCheckResult | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(true);
  const [jobs, setJobs] = useState<SystemJobsOverview | null>(null);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [actionLoadingKey, setActionLoadingKey] = useState<string | null>(null);
  const toast = useToast();

  const fetchHealth = useCallback(async (silent = false) => {
    if (!silent) setLoadingHealth(true);
    try {
      const data = await api.health.check();
      setHealth(data);
    } catch {
      // ignore transient polling failure
    } finally {
      if (!silent) setLoadingHealth(false);
    }
  }, []);

  const fetchJobs = useCallback(async (silent = false) => {
    if (!silent) setLoadingJobs(true);
    try {
      const data = await api.health.getJobs();
      setJobs(data);
    } catch {
      // ignore transient polling failure
    } finally {
      if (!silent) setLoadingJobs(false);
    }
  }, []);

  const refreshAll = useCallback(
    async (silent = false) => {
      await Promise.all([fetchHealth(silent), fetchJobs(silent)]);
    },
    [fetchHealth, fetchJobs],
  );

  const sseHandlers = useMemo(
    () => ({
      [SseEventType.SCAN_PROGRESS]: (raw: unknown) => {
        const payload = raw as ScanProgressEventData;
        if (!payload?.libraryId) return;
        setJobs((prev) => {
          if (!prev) return prev;
          const remaining = prev.activeScans.filter(
            (scan) => scan.libraryId !== payload.libraryId,
          );
          return {
            ...prev,
            activeScans: payload.isFinished ? remaining : [...remaining, payload],
          };
        });
      },
      [SseEventType.SCAN_COMPLETED]: (raw: unknown) => {
        const payload = raw as ScanProgressEventData;
        setJobs((prev) =>
          prev
            ? {
                ...prev,
                activeScans: prev.activeScans.filter(
                  (scan) => scan.libraryId !== payload?.libraryId,
                ),
              }
            : prev,
        );
        void fetchJobs(true);
      },
      [SseEventType.SCAN_FAILED]: (raw: unknown) => {
        const payload = raw as ScanProgressEventData;
        setJobs((prev) =>
          prev
            ? {
                ...prev,
                activeScans: prev.activeScans.filter(
                  (scan) => scan.libraryId !== payload?.libraryId,
                ),
              }
            : prev,
        );
        void fetchJobs(true);
      },
    }),
    [fetchJobs],
  );

  const { isConnected } = useSSE({ onEvent: sseHandlers });

  useEffect(() => {
    void refreshAll(false);
    const interval = setInterval(() => {
      void refreshAll(true);
    }, 10000);
    return () => clearInterval(interval);
  }, [refreshAll]);

  const handleQueueAction = useCallback(
    async (queueId: SystemQueueId, action: SystemQueueAction) => {
      const key = `${queueId}:${action}`;
      setActionLoadingKey(key);
      try {
        const res = await api.health.runQueueAction(queueId, action);
        setJobs((prev) =>
          prev
            ? {
                ...prev,
                queues: prev.queues.map((item) =>
                  item.id === queueId ? res.queue : item,
                ),
                checkedAt: new Date().toISOString(),
              }
            : prev,
        );
        const detail =
          res.affectedCount > 0 ? ` (${res.affectedCount} jobs)` : "";
        toast.success(`${QUEUE_ACTION_LABELS[action]}${detail}`);
      } catch (err) {
        toast.error(
          "Queue action failed",
          err instanceof Error ? err.message : "Could not update queue state",
        );
      } finally {
        setActionLoadingKey(null);
      }
    },
    [toast],
  );

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Activity className="h-5 w-5 text-accent" />
            <span>System Dashboard</span>
          </>
        }
        description="Real-time server health, active library scans, BullMQ job queues, and maintenance status."
        actions={
          <>
            <Badge variant={isConnected ? "success" : "warning"}>
              {isConnected ? "Live Stream: Connected" : "Live Stream: Offline"}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshAll(false)}
              isLoading={loadingHealth || loadingJobs}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
          </>
        }
      />

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* System Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">System Health</span>
            <Activity className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <div className="flex items-center gap-2">
                {health?.status === "ok" ? (
                  <CheckCircle2 className="h-5 w-5 text-success" />
                ) : (
                  <AlertTriangle className="h-5 w-5 text-warning" />
                )}
                <span className="text-lg font-semibold uppercase tracking-wider">
                  {health?.status ?? "Unknown"}
                </span>
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Live service status
            </p>
          </div>
        </Card>

        {/* Uptime Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Uptime</span>
            <Clock className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-20" />
            ) : (
              <span className="text-lg font-semibold text-content-primary">
                {health?.uptime.formatted ?? "0s"}
              </span>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Continuous runtime
            </p>
          </div>
        </Card>

        {/* Database Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Database (SQLite)</span>
            <Database className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-16" />
            ) : (
              <div className="flex items-center gap-2">
                <Badge
                  variant={health?.services.database.status === "up" ? "success" : "danger"}
                >
                  {health?.services.database.status?.toUpperCase() ?? "OFFLINE"}
                </Badge>
                {health?.services.database.responseTimeMs !== undefined && (
                  <span className="text-xs text-content-muted font-mono">
                    {health.services.database.responseTimeMs}ms
                  </span>
                )}
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              Drizzle connection pool
            </p>
          </div>
        </Card>

        {/* Redis Status Card */}
        <Card variant="default" className="p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">Queue (Redis)</span>
            <Cpu className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3">
            {loadingHealth && !health ? (
              <Skeleton className="h-6 w-16" />
            ) : (
              <div className="flex items-center gap-2">
                <Badge
                  variant={health?.services.redis.status === "up" ? "success" : "danger"}
                >
                  {health?.services.redis.status?.toUpperCase() ?? "OFFLINE"}
                </Badge>
                {health?.services.redis.responseTimeMs !== undefined && (
                  <span className="text-xs text-content-muted font-mono">
                    {health.services.redis.responseTimeMs}ms
                  </span>
                )}
              </div>
            )}
            <p className="text-[11px] text-content-muted mt-1">
              BullMQ job engine
            </p>
          </div>
        </Card>
      </div>

      {/* Memory Consumption Bar */}
      {health && (
        <Card variant="default" className="p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-content-primary">Memory Footprint</span>
            <div className="flex items-center gap-4 text-content-secondary font-mono text-[11px]">
              <span>RSS: <strong className="text-content-primary">{health.memory.rss}</strong></span>
              <span>Heap Total: <strong className="text-content-primary">{health.memory.heapTotal}</strong></span>
              <span>Heap Used: <strong className="text-accent">{health.memory.heapUsed}</strong></span>
            </div>
          </div>
        </Card>
      )}

      {/* Active Library Scans */}
      <Card variant="default" className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderSync className="h-4 w-4 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-content-primary">
                Active Library Scans
              </h2>
              <p className="text-xs text-content-muted">
                In-process filesystem discovery and database reconciliation
              </p>
            </div>
          </div>
          <Badge
            variant={
              jobs && jobs.activeScans.length > 0 ? "info" : "default"
            }
          >
            {jobs && jobs.activeScans.length > 0
              ? `${jobs.activeScans.length} running`
              : "Idle"}
          </Badge>
        </div>

        {loadingJobs && !jobs ? (
          <Skeleton className="h-16 w-full" />
        ) : jobs && jobs.activeScans.length > 0 ? (
          <div className="space-y-3">
            {jobs.activeScans.map((scan) => (
              <div
                key={scan.libraryId}
                className="rounded-xl border border-border-subtle bg-muted p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium text-content-primary truncate">
                      {scan.libraryName}
                    </span>
                    <Badge variant="outline" className="uppercase">
                      {scan.scanType}
                    </Badge>
                  </div>
                  <span className="text-xs font-mono text-content-muted">
                    {scan.elapsedSeconds}s elapsed
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div>
                    <span className="text-content-muted">Scanned: </span>
                    <strong className="text-content-primary font-mono">
                      {scan.filesScanned}
                    </strong>
                  </div>
                  <div>
                    <span className="text-content-muted">New: </span>
                    <strong className="text-accent font-mono">
                      {scan.newItemsIndexed}
                    </strong>
                  </div>
                  <div>
                    <span className="text-content-muted">Updated: </span>
                    <strong className="text-content-primary font-mono">
                      {scan.updatedItems}
                    </strong>
                  </div>
                  <div>
                    <span className="text-content-muted">Queued Thumbs: </span>
                    <strong className="text-content-primary font-mono">
                      {scan.thumbnailsGenerated}
                    </strong>
                  </div>
                  <div>
                    <span className="text-content-muted">Errors: </span>
                    <strong
                      className={
                        scan.errorsCount > 0
                          ? "text-danger font-mono"
                          : "text-content-primary font-mono"
                      }
                    >
                      {scan.errorsCount}
                    </strong>
                  </div>
                </div>

                {scan.currentFile && (
                  <p
                    className="text-[11px] font-mono text-content-muted truncate"
                    title={scan.currentFile}
                  >
                    {scan.currentFile}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-content-muted py-2">
            No library scans are currently running.
          </p>
        )}
      </Card>

      {/* Background Queues (BullMQ) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-content-primary">
              Background Queues (BullMQ)
            </h2>
          </div>
          {jobs?.checkedAt && (
            <span className="text-[11px] text-content-muted font-mono">
              Updated {new Date(jobs.checkedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {loadingJobs && !jobs
            ? [SystemQueueId.THUMBNAIL, SystemQueueId.ML].map((id) => (
                <Card key={id} variant="default" className="p-4 sm:p-5 space-y-4">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="h-8 w-56" />
                </Card>
              ))
            : (jobs?.queues ?? []).map((queue) => {
                const meta = QUEUE_DISPLAY_META[queue.id];
                const badge = getQueueBadge(queue);
                const pauseAction = queue.paused
                  ? SystemQueueAction.RESUME
                  : SystemQueueAction.PAUSE;
                const disabledControls = !queue.redisAvailable;

                return (
                  <Card
                    key={queue.id}
                    variant="default"
                    className="p-4 sm:p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-content-primary">
                            {meta.title}
                          </h3>
                          <p className="text-xs text-content-muted mt-0.5">
                            {meta.description}
                          </p>
                        </div>
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </div>

                      <div className="grid grid-cols-4 gap-2">
                        {QUEUE_COUNT_FIELDS.map((field) => (
                          <div
                            key={field.key}
                            className="rounded-lg border border-border-subtle bg-muted px-3 py-2 text-center"
                          >
                            <div
                              className={`text-base font-semibold font-mono ${field.toneClass}`}
                            >
                              {queue.counts[field.key]}
                            </div>
                            <div className="text-[11px] text-content-muted">
                              {field.label}
                            </div>
                          </div>
                        ))}
                      </div>

                      {queue.recentFailed.length > 0 && (
                        <div className="rounded-lg border border-danger-border bg-danger-subtle p-3 space-y-2">
                          <div className="text-[11px] font-semibold text-danger">
                            Recent Failed Jobs ({queue.recentFailed.length})
                          </div>
                          <div className="space-y-1.5">
                            {queue.recentFailed.map((failedJob) => (
                              <div
                                key={`${failedJob.id}-${failedJob.timestamp}`}
                                className="text-[11px] text-content-secondary flex flex-col gap-0.5 border-t border-border-subtle pt-1.5 first:border-t-0 first:pt-0"
                              >
                                <div className="flex items-center justify-between gap-2 font-mono">
                                  <span className="truncate text-content-primary">
                                    #{failedJob.id} {failedJob.name}
                                  </span>
                                  <span className="text-content-muted shrink-0">
                                    attempts: {failedJob.attemptsMade}
                                  </span>
                                </div>
                                <p
                                  className="text-danger truncate"
                                  title={failedJob.failedReason}
                                >
                                  {failedJob.failedReason}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border-subtle">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={disabledControls || actionLoadingKey !== null}
                        isLoading={
                          actionLoadingKey === `${queue.id}:${pauseAction}`
                        }
                        onClick={() =>
                          void handleQueueAction(queue.id, pauseAction)
                        }
                      >
                        {queue.paused ? (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>Resume</span>
                          </>
                        ) : (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause</span>
                          </>
                        )}
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={
                          disabledControls ||
                          queue.counts.failed === 0 ||
                          actionLoadingKey !== null
                        }
                        isLoading={
                          actionLoadingKey ===
                          `${queue.id}:${SystemQueueAction.RETRY_FAILED}`
                        }
                        onClick={() =>
                          void handleQueueAction(
                            queue.id,
                            SystemQueueAction.RETRY_FAILED,
                          )
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Retry Failed</span>
                      </Button>

                      <Button
                        variant="danger"
                        size="sm"
                        disabled={
                          disabledControls ||
                          queue.counts.failed === 0 ||
                          actionLoadingKey !== null
                        }
                        isLoading={
                          actionLoadingKey ===
                          `${queue.id}:${SystemQueueAction.CLEAN_FAILED}`
                        }
                        onClick={() =>
                          void handleQueueAction(
                            queue.id,
                            SystemQueueAction.CLEAN_FAILED,
                          )
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear Failed</span>
                      </Button>
                    </div>
                  </Card>
                );
              })}
        </div>
      </div>

      {/* Scheduled Maintenance & Watchers */}
      {jobs && (
        <Card variant="default" className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-content-primary">
              Background Automation &amp; Maintenance
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-border-subtle bg-muted p-3">
              <div className="text-content-muted">Periodic Auto-Scan</div>
              <div className="mt-1 font-semibold text-content-primary">
                {jobs.maintenance.autoScanIntervalMinutes > 0
                  ? `Every ${jobs.maintenance.autoScanIntervalMinutes} min`
                  : "Disabled"}
              </div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-muted p-3">
              <div className="text-content-muted">File Watcher</div>
              <div className="mt-1 font-semibold text-content-primary">
                {jobs.maintenance.enableFileWatcher
                  ? `Active (${jobs.maintenance.watchedLibrariesCount} watched)`
                  : "Disabled"}
              </div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-muted p-3">
              <div className="text-content-muted">Trash Auto-Purge</div>
              <div className="mt-1 font-semibold text-content-primary">
                {jobs.maintenance.trashRetentionDays > 0
                  ? `After ${jobs.maintenance.trashRetentionDays} days`
                  : "Never"}
              </div>
            </div>
            <div className="rounded-lg border border-border-subtle bg-muted p-3">
              <div className="text-content-muted">Interrupted Scan Recovery</div>
              <div className="mt-1 font-semibold text-content-primary">
                {jobs.maintenance.resumeInterruptedScansOnBoot
                  ? "Enabled on boot"
                  : "Disabled"}
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
