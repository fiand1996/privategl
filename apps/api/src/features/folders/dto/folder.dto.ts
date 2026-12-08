import { z } from "zod";
import { FolderSortOption, MoveConflictStrategy } from "@repo/contracts";

function parseBooleanQueryFlag(val: unknown): unknown {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const normalized = val.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0" || normalized === "") return false;
  }
  return val;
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

export const MoveMediaSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1, "At least one media item is required"),
  targetLibraryId: z.string().min(1, "Target library ID is required"),
  targetPath: z.string().optional(),
  conflictStrategy: z
    .nativeEnum(MoveConflictStrategy)
    .default(MoveConflictStrategy.RENAME),
});

export const CopyMediaSchema = z.object({
  mediaIds: z.array(z.string().min(1)).min(1, "At least one media item is required"),
  targetLibraryId: z.string().min(1, "Target library ID is required"),
  targetPath: z.string().optional(),
  conflictStrategy: z
    .nativeEnum(MoveConflictStrategy)
    .default(MoveConflictStrategy.RENAME),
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

export const MoveFolderSchema = z.object({
  sourceLibraryId: z.string().min(1, "Source library ID is required"),
  sourcePath: z.string().trim().min(1, "Source folder path is required"),
  targetLibraryId: z.string().min(1, "Target library ID is required"),
  targetParentPath: z.string().optional(),
  newName: z.string().trim().min(1).max(255).optional(),
});

export const UploadFolderQuerySchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().optional(),
});

export const DeleteFolderSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().trim().min(1, "Folder path is required"),
  recursive: z.preprocess(parseBooleanQueryFlag, z.boolean()).optional().default(false),
  deleteNonMedia: z.preprocess(parseBooleanQueryFlag, z.boolean()).optional().default(false),
});
