import type { MoveConflictStrategy } from "./enums.js";
import type { MediaItemRecord } from "./photos.js";

// ==========================================
// Folder Explorer DTOs
// ==========================================

export interface FolderBreadcrumb {
  name: string;
  path: string;
}

export enum FolderSortOption {
  NAME_ASC = "name-asc",
  NAME_DESC = "name-desc",
  NEWEST = "newest",
  LARGEST = "largest",
}

export const FOLDER_SORT_OPTIONS = [
  FolderSortOption.NAME_ASC,
  FolderSortOption.NAME_DESC,
  FolderSortOption.NEWEST,
  FolderSortOption.LARGEST,
] as const;

export interface FolderSubdirectory {
  name: string;
  path: string;
  itemCount: number;
  coverMediaId: string | null;
}

export interface FolderBrowseResponse {
  libraryId: string;
  libraryName: string;
  currentPath: string;
  breadcrumbs: FolderBreadcrumb[];
  folders: FolderSubdirectory[];
  media: MediaItemRecord[];
  totalFolders: number;
  totalMedia: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CreateFolderInput {
  libraryId: string;
  parentPath?: string;
  name: string;
}

export interface DeleteFolderInput {
  libraryId: string;
  path: string;
  recursive?: boolean;
  deleteNonMedia?: boolean;
}

export interface DeleteFolderResult {
  deleted: boolean;
  path: string;
  deletedMediaCount?: number;
  deletedDirectoriesCount?: number;
  deletedNonMediaCount?: number;
}

export interface RenameFileInput {
  libraryId: string;
  mediaId: string;
  newFilename: string;
}

export interface RenameFileResult {
  item: MediaItemRecord;
  previousFilename: string;
}

export interface RenameFolderInput {
  libraryId: string;
  path: string;
  newName: string;
}

export interface RenameFolderResult {
  previousPath: string;
  newPath: string;
  name: string;
  updatedMediaCount: number;
}

export interface MoveFolderInput {
  sourceLibraryId: string;
  sourcePath: string;
  targetLibraryId: string;
  targetParentPath?: string;
  newName?: string;
}

export interface MoveFolderResult {
  sourcePath: string;
  targetPath: string;
  name: string;
  movedMediaCount: number;
}

export interface CopyMediaInput {
  mediaIds: string[];
  targetLibraryId: string;
  targetPath?: string;
  conflictStrategy?: MoveConflictStrategy;
}

export interface CopyMediaResult {
  copiedCount: number;
  skippedCount: number;
  failedCount: number;
  copiedItems: MediaItemRecord[];
  errors: string[];
}

export interface MoveMediaInput {
  mediaIds: string[];
  targetLibraryId: string;
  targetPath?: string;
  conflictStrategy?: MoveConflictStrategy;
}

export interface MoveMediaResult {
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  movedIds: string[];
  errors: string[];
}

export interface FolderUploadResult {
  item: MediaItemRecord;
  finalFilename: string;
  renamed: boolean;
}
