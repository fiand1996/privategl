import { z } from "zod";
import { FolderSortOption, MoveConflictStrategy } from "@repo/contracts";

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

export const UploadFolderQuerySchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().optional(),
});

export const DeleteFolderSchema = z.object({
  libraryId: z.string().min(1, "Library ID is required"),
  path: z.string().trim().min(1, "Folder path is required"),
});
