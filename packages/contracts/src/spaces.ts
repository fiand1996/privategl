import type { SpaceMlConfig, SpaceMlPreset, SpaceRole } from "./enums.js";

// ==========================================
// Spaces & Multi-Tenancy DTOs
// ==========================================

export interface SpaceRecord {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  role: SpaceRole;
  libraryCount: number;
  memberCount: number;
  mlConfig: SpaceMlConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSpaceInput {
  name: string;
  description?: string | null;
  mlPreset?: SpaceMlPreset;
  mlConfig?: Partial<SpaceMlConfig>;
}

export interface UpdateSpaceInput {
  name?: string;
  description?: string | null;
  isDefault?: boolean;
  mlPreset?: SpaceMlPreset;
  mlConfig?: Partial<SpaceMlConfig>;
}

export interface CleanupThumbnailsResult {
  scannedFiles: number;
  deletedFiles: number;
  reclaimedBytes: number;
}

export interface ThumbnailCacheTierStats {
  size: "small" | "medium" | "large";
  fileCount: number;
  sizeBytes: number;
}

export interface ThumbnailCacheStats {
  totalBytes: number;
  totalFiles: number;
  tiers: ThumbnailCacheTierStats[];
  measuredAt: string;
  cached: boolean;
}

export interface RegenerateThumbnailsResult {
  queuedCount: number;
  deletedCount: number;
}
