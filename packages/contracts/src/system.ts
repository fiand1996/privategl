import type {
  AlbumUpdatedAction,
  MediaUpdatedReason,
  SseEventType,
  SystemQueueAction,
  SystemQueueId,
  ThemeMode,
} from "./enums.js";
import type { ScanProgressEventData } from "./libraries.js";

// ==========================================
// Health & System DTOs
// ==========================================

export interface ServiceHealthStatus {
  status: "up" | "down" | "degraded";
  message?: string;
  responseTimeMs?: number;
}

export interface HealthCheckResult {
  status: "ok" | "degraded" | "error";
  version: string;
  apiVersion?: number;
  minMobileVersion?: string;
  uptime: {
    seconds: number;
    formatted: string;
  };
  timestamp: string;
  memory: {
    rss: string;
    heapTotal: string;
    heapUsed: string;
  };
  services: {
    database: ServiceHealthStatus;
    redis: ServiceHealthStatus;
  };
}

export interface ReleaseUpdateStatus {
  enabled: boolean;
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string | null;
  releaseName: string | null;
  publishedAt: string | null;
  checkedAt: string | null;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

export function normalizeSemverString(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeSemverString(raw);
  const match = cleaned.match(
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/,
  );
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

export function isComparableVersion(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const parsed = parseSemver(raw);
  if (!parsed) return false;
  return !(
    parsed.major === 0 &&
    parsed.minor === 0 &&
    parsed.patch === 0 &&
    !parsed.prerelease
  );
}

/**
 * Returns >0 if `a > b`, <0 if `a < b`, 0 if equal (or unparseable fallback).
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  // Release version > prerelease version (e.g. 0.3.0 > 0.3.0-rc.1)
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease && pb.prerelease) {
    return pa.prerelease.localeCompare(pb.prerelease);
  }
  return 0;
}

// ==========================================
// Settings DTOs
// ==========================================

export interface AppSettings {
  appName: string;
  allowRegistration: boolean;
  themePreference: ThemeMode;
  accentColor: string;
  trashRetentionDays: number; // 0 = never auto-purge, >0 = auto-delete after N days
  autoScanIntervalMinutes: number; // 0 = disabled, >0 = periodic incremental scan interval
  enableFileWatcher: boolean; // live fs.watch debounce trigger for autoScan libraries
  scanConcurrency: number; // parallel file inspection count per directory batch
  scanYieldMs: number; // cooperative event-loop pause (ms) between scanner batches
  thumbnailConcurrency: number; // BullMQ thumbnail worker concurrency
  resumeInterruptedScansOnBoot: boolean; // auto-resume scanning libraries after restart
  mlEnabled: boolean; // Master opt-in switch for optional Machine Learning engine
  mlAutoProcess: boolean; // Auto-queue newly scanned/uploaded media for enabled ML pipelines
  checkUpdatesEnabled: boolean; // Periodically check GitHub Releases for new versions
}

export interface UpdateSettingsInput {
  appName?: string;
  allowRegistration?: boolean;
  themePreference?: ThemeMode;
  accentColor?: string;
  trashRetentionDays?: number;
  autoScanIntervalMinutes?: number;
  enableFileWatcher?: boolean;
  scanConcurrency?: number;
  scanYieldMs?: number;
  thumbnailConcurrency?: number;
  resumeInterruptedScansOnBoot?: boolean;
  mlEnabled?: boolean;
  mlAutoProcess?: boolean;
  checkUpdatesEnabled?: boolean;
}

export interface MediaProcessingSettings {
  thumbnailDirectory: string;
  thumbnailQuality: number;
  smallSize: number;
  mediumSize: number;
  largeSize: number;
  extractVideoThumbnails: boolean;
  autoScanIntervalMinutes: number;
  enableFileWatcher: boolean;
}

export interface UpdateMediaProcessingSettingsInput {
  thumbnailDirectory?: string;
  thumbnailQuality?: number;
  smallSize?: number;
  mediumSize?: number;
  largeSize?: number;
  extractVideoThumbnails?: boolean;
  autoScanIntervalMinutes?: number;
  enableFileWatcher?: boolean;
}

// ==========================================
// Server-Sent Events (SSE) Contracts
// ==========================================

export interface SseMessage<T = unknown> {
  id?: string;
  event: SseEventType;
  data: T;
  timestamp: string;
}

export interface MediaUpdatedSseData {
  spaceId?: string;
  id?: string;
  mediaIds?: string[];
  reasons?: MediaUpdatedReason[];
}

export interface MediaDeletedSseData {
  spaceId?: string;
  mediaIds?: string[];
}

export interface AlbumUpdatedSseData {
  spaceId?: string;
  albumId?: string;
  action?: AlbumUpdatedAction;
}

// ==========================================
// Database Backup DTOs
// ==========================================

export interface DatabaseBackupRecord {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DatabaseBackupListResponse {
  directory: string;
  databasePath: string;
  databaseSizeBytes: number;
  backups: DatabaseBackupRecord[];
}

// ==========================================
// Background Job & Queue Monitor DTOs
// ==========================================

export interface QueueFailedJobSummary {
  id: string;
  name: string;
  failedReason: string;
  attemptsMade: number;
  timestamp: number;
}

export interface QueueMonitorStatus {
  id: SystemQueueId;
  name: string;
  redisAvailable: boolean;
  paused: boolean;
  counts: {
    active: number;
    waiting: number;
    delayed: number;
    failed: number;
  };
  recentFailed: QueueFailedJobSummary[];
}

export interface SystemQueueActionResult {
  queueId: SystemQueueId;
  action: SystemQueueAction;
  affectedCount: number;
  queue: QueueMonitorStatus;
}

export interface SystemJobsOverview {
  queues: QueueMonitorStatus[];
  activeScans: ScanProgressEventData[];
  maintenance: {
    autoScanIntervalMinutes: number;
    enableFileWatcher: boolean;
    watchedLibrariesCount: number;
    trashRetentionDays: number;
    resumeInterruptedScansOnBoot: boolean;
  };
  checkedAt: string;
}
