import type { AlbumUpdatedAction, MediaUpdatedReason, SseEventType } from "./enums.js";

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

// ==========================================
// Settings DTOs
// ==========================================

export interface AppSettings {
  appName: string;
  allowRegistration: boolean;
  themePreference: "dark" | "light" | "system";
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
}

export interface UpdateSettingsInput {
  appName?: string;
  allowRegistration?: boolean;
  themePreference?: "dark" | "light" | "system";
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
