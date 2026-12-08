import type { Queue } from "bullmq";
import { CONFIG } from "../../../common/config/index.js";
import { sqlite } from "../../../common/db/index.js";
import { ServiceUnavailableError } from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import {
  getRedisConnection,
  ML_PROCESSING_QUEUE,
  mlQueue,
  THUMBNAIL_PROCESSING_QUEUE,
  thumbnailQueue,
} from "../../../common/queue/index.js";
import { withTimeout } from "../../../common/utils/async.utils.js";
import { AutoScanService } from "../../libraries/service/auto-scan.service.js";
import { ScannerService } from "../../libraries/service/scanner.service.js";
import { SettingsService } from "../../settings/service/settings.service.js";
import {
  compareSemver,
  isComparableVersion,
  normalizeSemverString,
  SystemQueueAction,
  SystemQueueId,
  type HealthCheckResult,
  type QueueFailedJobSummary,
  type QueueMonitorStatus,
  type ReleaseUpdateStatus,
  type ServiceHealthStatus,
  type SystemJobsOverview,
  type SystemQueueActionResult,
} from "@repo/contracts";

const log = createScopedLogger("HealthService");
const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const UPDATE_FAILURE_COOLDOWN_MS = 15 * 60 * 1000;
const REDIS_CHECK_TIMEOUT_MS = 1500;
const MAX_RECENT_FAILED_JOBS = 5;

interface QueueDescriptor {
  id: SystemQueueId;
  name: string;
  queue: Queue;
}

const QUEUE_REGISTRY: Record<SystemQueueId, QueueDescriptor> = {
  [SystemQueueId.THUMBNAIL]: {
    id: SystemQueueId.THUMBNAIL,
    name: THUMBNAIL_PROCESSING_QUEUE,
    queue: thumbnailQueue,
  },
  [SystemQueueId.ML]: {
    id: SystemQueueId.ML,
    name: ML_PROCESSING_QUEUE,
    queue: mlQueue,
  },
};

const QUEUE_ACTION_HANDLERS: Record<
  SystemQueueAction,
  (queue: Queue) => Promise<number>
> = {
  [SystemQueueAction.PAUSE]: async (queue) => {
    await queue.pause();
    return 0;
  },
  [SystemQueueAction.RESUME]: async (queue) => {
    await queue.resume();
    return 0;
  },
  [SystemQueueAction.RETRY_FAILED]: async (queue) => {
    const failedJobs = await queue.getFailed(0, 199);
    let retried = 0;
    for (const job of failedJobs) {
      try {
        await job.retry();
        retried++;
      } catch (err) {
        log.warn({ err, jobId: job.id }, "Failed to retry queued job");
      }
    }
    return retried;
  },
  [SystemQueueAction.CLEAN_FAILED]: async (queue) => {
    const removed = await queue.clean(0, 1000, "failed");
    return removed.length;
  },
};

function emptyQueueStatus(descriptor: QueueDescriptor): QueueMonitorStatus {
  return {
    id: descriptor.id,
    name: descriptor.name,
    redisAvailable: false,
    paused: false,
    counts: {
      active: 0,
      waiting: 0,
      delayed: 0,
      failed: 0,
    },
    recentFailed: [],
  };
}

async function isRedisReachable(timeoutMs = REDIS_CHECK_TIMEOUT_MS): Promise<boolean> {
  const redis = getRedisConnection();
  const pong = await withTimeout(
    redis.ping().catch(() => null),
    timeoutMs,
    null,
  );
  return pong === "PONG";
}

async function inspectQueue(
  descriptor: QueueDescriptor,
  redisAvailable: boolean,
): Promise<QueueMonitorStatus> {
  if (!redisAvailable) {
    return emptyQueueStatus(descriptor);
  }

  const [counts, paused, failedJobs] = await Promise.all([
    withTimeout(
      descriptor.queue
        .getJobCounts("active", "waiting", "delayed", "failed")
        .catch(() => null),
      REDIS_CHECK_TIMEOUT_MS,
      null,
    ),
    withTimeout(
      descriptor.queue.isPaused().catch(() => false),
      REDIS_CHECK_TIMEOUT_MS,
      false,
    ),
    withTimeout(
      descriptor.queue
        .getFailed(0, MAX_RECENT_FAILED_JOBS - 1)
        .catch(() => []),
      REDIS_CHECK_TIMEOUT_MS,
      [],
    ),
  ]);

  if (!counts) {
    return emptyQueueStatus(descriptor);
  }

  const recentFailed: QueueFailedJobSummary[] = failedJobs.map((job) => ({
    id: String(job.id ?? ""),
    name: job.name,
    failedReason: job.failedReason ?? "Unknown error",
    attemptsMade: job.attemptsMade ?? 0,
    timestamp: job.finishedOn ?? job.processedOn ?? job.timestamp ?? Date.now(),
  }));

  return {
    id: descriptor.id,
    name: descriptor.name,
    redisAvailable: true,
    paused,
    counts: {
      active: counts.active ?? 0,
      waiting: counts.waiting ?? 0,
      delayed: counts.delayed ?? 0,
      failed: counts.failed ?? 0,
    },
    recentFailed,
  };
}

interface GitHubLatestReleasePayload {
  tag_name?: string;
  name?: string | null;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string | null;
}

export class HealthService {
  private static startTime = Date.now();
  private static cachedUpdateStatus: ReleaseUpdateStatus | null = null;
  private static cachedUpdateAtMs = 0;
  private static lastUpdateFailureAtMs = 0;
  private static pendingUpdateCheck: Promise<ReleaseUpdateStatus> | null = null;

  private static emptyUpdateStatus(enabled: boolean): ReleaseUpdateStatus {
    return {
      enabled,
      currentVersion: CONFIG.APP_VERSION,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: null,
      releaseName: null,
      publishedAt: null,
      checkedAt: null,
    };
  }

  private static formatBytes(bytes: number): string {
    const units = ["B", "KB", "MB", "GB"];
    let size = bytes;
    let unitIndex = 0;
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    return `${size.toFixed(2)} ${units[unitIndex]}`;
  }

  private static formatUptime(seconds: number): string {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    const parts: string[] = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(" ");
  }

  static async check(): Promise<HealthCheckResult> {
    const uptimeSeconds = Math.floor((Date.now() - this.startTime) / 1000);
    const mem = process.memoryUsage();

    // 1. Check Database
    const dbStatus: ServiceHealthStatus = { status: "up" };
    const dbStart = performance.now();
    try {
      sqlite.prepare("SELECT 1 AS ping").get();
      dbStatus.responseTimeMs = Math.round(performance.now() - dbStart);
    } catch (err: unknown) {
      dbStatus.status = "down";
      dbStatus.message = err instanceof Error ? err.message : "Database error";
    }

    // 2. Check Redis
    const redisStatus: ServiceHealthStatus = { status: "up" };
    const redisStart = performance.now();
    try {
      const redis = getRedisConnection();
      await redis.ping();
      redisStatus.responseTimeMs = Math.round(performance.now() - redisStart);
    } catch (err: unknown) {
      redisStatus.status = "down";
      redisStatus.message = err instanceof Error ? err.message : "Redis connection error";
    }

    const isDegraded = dbStatus.status !== "up" || redisStatus.status !== "up";

    return {
      status: isDegraded ? "degraded" : "ok",
      version: CONFIG.APP_VERSION,
      apiVersion: CONFIG.API_VERSION,
      minMobileVersion: CONFIG.MIN_MOBILE_VERSION,
      uptime: {
        seconds: uptimeSeconds,
        formatted: this.formatUptime(uptimeSeconds),
      },
      timestamp: new Date().toISOString(),
      memory: {
        rss: this.formatBytes(mem.rss),
        heapTotal: this.formatBytes(mem.heapTotal),
        heapUsed: this.formatBytes(mem.heapUsed),
      },
      services: {
        database: dbStatus,
        redis: redisStatus,
      },
    };
  }

  static async checkUpdate(forceRefresh = false): Promise<ReleaseUpdateStatus> {
    const settings = await SettingsService.getSettings();
    if (!settings.checkUpdatesEnabled) {
      return this.emptyUpdateStatus(false);
    }

    const now = Date.now();
    if (
      !forceRefresh &&
      this.cachedUpdateStatus &&
      now - this.cachedUpdateAtMs < UPDATE_CACHE_TTL_MS
    ) {
      return {
        ...this.cachedUpdateStatus,
        enabled: true,
        currentVersion: CONFIG.APP_VERSION,
      };
    }

    if (
      !forceRefresh &&
      now - this.lastUpdateFailureAtMs < UPDATE_FAILURE_COOLDOWN_MS
    ) {
      return this.cachedUpdateStatus
        ? {
            ...this.cachedUpdateStatus,
            enabled: true,
            currentVersion: CONFIG.APP_VERSION,
          }
        : this.emptyUpdateStatus(true);
    }

    if (this.pendingUpdateCheck) {
      return this.pendingUpdateCheck;
    }

    this.pendingUpdateCheck = this.fetchLatestRelease().finally(() => {
      this.pendingUpdateCheck = null;
    });

    return this.pendingUpdateCheck;
  }

  private static async fetchLatestRelease(): Promise<ReleaseUpdateStatus> {
    const repo = CONFIG.GITHUB_REPO.trim();
    if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
      return this.emptyUpdateStatus(true);
    }

    try {
      const response = await fetch(
        `https://api.github.com/repos/${repo}/releases/latest`,
        {
          headers: {
            Accept: "application/vnd.github+json",
            "User-Agent": `PrivateGL/${CONFIG.APP_VERSION}`,
            "X-GitHub-Api-Version": "2022-11-28",
          },
          signal: AbortSignal.timeout(5000),
        },
      );

      if (!response.ok) {
        this.lastUpdateFailureAtMs = Date.now();
        log.debug(
          { status: response.status, repo },
          "GitHub release check returned non-OK status",
        );
        return this.cachedUpdateStatus
          ? {
              ...this.cachedUpdateStatus,
              enabled: true,
              currentVersion: CONFIG.APP_VERSION,
            }
          : this.emptyUpdateStatus(true);
      }

      const data = (await response.json()) as GitHubLatestReleasePayload;
      if (data.draft || data.prerelease || !data.tag_name) {
        const result: ReleaseUpdateStatus = {
          enabled: true,
          currentVersion: CONFIG.APP_VERSION,
          latestVersion: null,
          hasUpdate: false,
          releaseUrl: null,
          releaseName: null,
          publishedAt: null,
          checkedAt: new Date().toISOString(),
        };
        this.cachedUpdateStatus = result;
        this.cachedUpdateAtMs = Date.now();
        this.lastUpdateFailureAtMs = 0;
        return result;
      }

      const latestVersion = normalizeSemverString(data.tag_name);
      const hasUpdate =
        isComparableVersion(CONFIG.APP_VERSION) &&
        isComparableVersion(latestVersion) &&
        compareSemver(latestVersion, CONFIG.APP_VERSION) > 0;

      const result: ReleaseUpdateStatus = {
        enabled: true,
        currentVersion: CONFIG.APP_VERSION,
        latestVersion,
        hasUpdate,
        releaseUrl: data.html_url ?? null,
        releaseName: data.name ?? data.tag_name,
        publishedAt: data.published_at ?? null,
        checkedAt: new Date().toISOString(),
      };

      this.cachedUpdateStatus = result;
      this.cachedUpdateAtMs = Date.now();
      this.lastUpdateFailureAtMs = 0;
      return result;
    } catch (err) {
      this.lastUpdateFailureAtMs = Date.now();
      log.debug({ err, repo }, "GitHub release check failed (offline/timeout)");
      return this.cachedUpdateStatus
        ? {
            ...this.cachedUpdateStatus,
            enabled: true,
            currentVersion: CONFIG.APP_VERSION,
          }
        : this.emptyUpdateStatus(true);
    }
  }

  static async getJobsOverview(): Promise<SystemJobsOverview> {
    const [redisAvailable, settings] = await Promise.all([
      isRedisReachable(),
      SettingsService.getSettings(),
    ]);

    const descriptors = Object.values(QUEUE_REGISTRY);
    const queues = await Promise.all(
      descriptors.map((descriptor) => inspectQueue(descriptor, redisAvailable)),
    );

    return {
      queues,
      activeScans: ScannerService.getActiveScans(),
      maintenance: {
        autoScanIntervalMinutes: settings.autoScanIntervalMinutes,
        enableFileWatcher: settings.enableFileWatcher,
        watchedLibrariesCount: AutoScanService.getWatchedLibrariesCount(),
        trashRetentionDays: settings.trashRetentionDays,
        resumeInterruptedScansOnBoot: settings.resumeInterruptedScansOnBoot,
      },
      checkedAt: new Date().toISOString(),
    };
  }

  static async runQueueAction(
    queueId: SystemQueueId,
    action: SystemQueueAction,
  ): Promise<SystemQueueActionResult> {
    const descriptor = QUEUE_REGISTRY[queueId];
    const redisAvailable = await isRedisReachable();
    if (!redisAvailable) {
      throw new ServiceUnavailableError(
        "Redis is offline; queue actions are unavailable.",
      );
    }

    const handler = QUEUE_ACTION_HANDLERS[action];
    const affectedCount = await handler(descriptor.queue);
    const queue = await inspectQueue(descriptor, true);

    log.info({ queueId, action, affectedCount }, "Executed queue monitor action");

    return {
      queueId,
      action,
      affectedCount,
      queue,
    };
  }
}
