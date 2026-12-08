import { z } from "zod";
import { FolderSortOption, MoveConflictStrategy } from "@repo/contracts";

function parseStringArrayField(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
      } catch {
        // fall through
      }
    }
    return trimmed
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export const BrowseFolderSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(120),
  sort: z
    .nativeEnum(FolderSortOption)
    .optional()
    .default(FolderSortOption.NAME_ASC),
  q: z.string().trim().max(120).optional(),
});

export const CreateFolderSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  parentPath: z.string().optional(),
  name: z
    .string()
    .trim()
    .min(1, "Folder name is required")
    .max(255, "Folder name is too long"),
});

export const FolderPathQuerySchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().optional(),
});

export const RenameFileSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  mediaId: z.string().min(1, "Media ID is required"),
  newFilename: z
    .string()
    .trim()
    .min(1, "New filename is required")
    .max(255, "Filename is too long"),
});

export const RenameFolderSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().trim().min(1, "Folder path is required"),
  newName: z
    .string()
    .trim()
    .min(1, "New folder name is required")
    .max(255, "Folder name is too long"),
});

export const MoveEntriesSchema = z.object({
  sourceLibraryId: z.string().min(1, "Source library ID is required"),
  folderPaths: z.array(z.string().min(1)).optional().default([]),
  mediaIds: z.array(z.string().min(1)).optional().default([]),
  targetLibraryId: z.string().min(1, "Target library ID is required"),
  targetPath: z.string().optional(),
  conflictStrategy: z
    .nativeEnum(MoveConflictStrategy)
    .default(MoveConflictStrategy.RENAME),
});

export const CopyEntriesSchema = z.object({
  sourceLibraryId: z.string().min(1, "Source library ID is required"),
  folderPaths: z.array(z.string().min(1)).optional().default([]),
  mediaIds: z.array(z.string().min(1)).optional().default([]),
  targetLibraryId: z.string().min(1, "Target library ID is required"),
  targetPath: z.string().optional(),
  conflictStrategy: z
    .nativeEnum(MoveConflictStrategy)
    .default(MoveConflictStrategy.RENAME),
});

export const DeleteEntriesSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  folderPaths: z.array(z.string().min(1)).optional().default([]),
  mediaIds: z.array(z.string().min(1)).optional().default([]),
  deleteNonMedia: z.boolean().optional().default(false),
});

export const DownloadEntriesZipSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  folderPaths: z.preprocess(parseStringArrayField, z.array(z.string().min(1))).optional().default([]),
  mediaIds: z.preprocess(parseStringArrayField, z.array(z.string().min(1))).optional().default([]),
  archiveName: z.string().trim().max(120).optional(),
});

export const UpdateEntriesMetadataSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  folderPaths: z.array(z.string().min(1)).optional().default([]),
  mediaIds: z.array(z.string().min(1)).optional().default([]),
  isFavorite: z.boolean().optional(),
  rating: z.number().int().min(0).max(5).optional(),
  tagsToAdd: z.array(z.string().min(1)).optional(),
  tagsToRemove: z.array(z.string().min(1)).optional(),
  peopleToAdd: z.array(z.string().min(1)).optional(),
  peopleToRemove: z.array(z.string().min(1)).optional(),
});
