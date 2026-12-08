import type { ScanStatus, ScanType } from "./enums.js";

// ==========================================
// Media Library & Storage DTOs
// ==========================================

export interface LibraryRecord {
  id: string;
  spaceId: string;
  name: string;
  path: string;
  isEnabled: boolean;
  autoScan: boolean;
  lastScannedAt: string | null;
  scanStatus: ScanStatus;
  itemCount: number;
  thumbnailCount?: number;
  coverMediaId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLibraryInput {
  name: string;
  path?: string;
  autoScan?: boolean;
}

export interface FilesystemDirectoryEntry {
  name: string;
  path: string;
}

export interface FilesystemShortcut {
  label: string;
  path: string;
}

export interface BrowseFilesystemResponse {
  currentPath: string;
  parentPath: string | null;
  breadcrumbs: { name: string; path: string }[];
  shortcuts: FilesystemShortcut[];
  directories: FilesystemDirectoryEntry[];
}

export interface UpdateLibraryInput {
  name?: string;
  isEnabled?: boolean;
  autoScan?: boolean;
}

export interface TriggerScanInput {
  scanType?: ScanType;
}

export interface LibraryStorageStats {
  totalLibraries: number;
  totalMedia: number;
  activeMedia: number;
  activePhotos: number;
  activeVideos: number;
  archivedMedia: number;
  trashedMedia: number;
  totalSizeBytes: number;
  activeSizeBytes: number;
}

export interface ScanProgressEventData {
  spaceId?: string;
  libraryId: string;
  libraryName: string;
  status: ScanStatus;
  scanType: ScanType;
  filesScanned: number;
  newItemsIndexed: number;
  updatedItems: number;
  thumbnailsGenerated: number;
  errorsCount: number;
  currentFile?: string;
  elapsedSeconds: number;
  isFinished: boolean;
}
