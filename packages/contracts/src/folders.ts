import type { MoveConflictStrategy } from "./enums.js";
import type { MediaItemRecord } from "./photos.js";

// ==========================================
// Folder File Manager DTOs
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

export interface FolderUploadResult {
  item: MediaItemRecord;
  finalFilename: string;
  renamed: boolean;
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

export interface MoveEntriesInput {
  sourceLibraryId: string;
  folderPaths?: string[];
  mediaIds?: string[];
  targetLibraryId: string;
  targetPath?: string;
  conflictStrategy?: MoveConflictStrategy;
}

export interface MoveEntriesResult {
  movedFoldersCount: number;
  movedMediaCount: number;
  skippedCount: number;
  failedCount: number;
  movedFolderPaths: string[];
  movedMediaIds: string[];
  errors: string[];
}

export interface CopyEntriesInput {
  sourceLibraryId: string;
  folderPaths?: string[];
  mediaIds?: string[];
  targetLibraryId: string;
  targetPath?: string;
  conflictStrategy?: MoveConflictStrategy;
}

export interface CopyEntriesResult {
  copiedFoldersCount: number;
  copiedMediaCount: number;
  skippedCount: number;
  failedCount: number;
  copiedFolderPaths: string[];
  copiedMediaIds: string[];
  errors: string[];
}

export interface DeleteEntriesInput {
  libraryId: string;
  folderPaths?: string[];
  mediaIds?: string[];
  deleteNonMedia?: boolean;
}

export interface DeleteEntriesResult {
  deletedFoldersCount: number;
  deletedMediaCount: number;
  deletedNonMediaCount: number;
  deletedFolderPaths: string[];
  deletedMediaIds: string[];
}

export interface UpdateEntriesMetadataInput {
  libraryId: string;
  folderPaths?: string[];
  mediaIds?: string[];
  isFavorite?: boolean;
  rating?: number;
  tagsToAdd?: string[];
  tagsToRemove?: string[];
  peopleToAdd?: string[];
  peopleToRemove?: string[];
}

export interface UpdateEntriesMetadataResult {
  updatedCount: number;
  affectedFoldersCount: number;
}
