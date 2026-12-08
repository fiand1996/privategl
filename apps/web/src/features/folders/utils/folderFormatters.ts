import { FolderBrowseResponse, FolderSortOption } from "@repo/contracts";

export type FolderViewMode = "grid" | "list";

export const FOLDER_VIEW_MODE_STORAGE_KEY = "privategl:folders:viewMode";

export interface FoldersViewCache {
  queryKey: string;
  sort?: FolderSortOption;
  query?: string;
  data: FolderBrowseResponse;
  dirty?: boolean;
}

export interface FolderUploadQueueItem {
  id: string;
  filename: string;
  progress: number;
  status: "uploading" | "done" | "error";
  error?: string;
}

export function getInitialFolderViewMode(): FolderViewMode {
  try {
    const saved = localStorage.getItem(FOLDER_VIEW_MODE_STORAGE_KEY);
    if (saved === "list" || saved === "grid") return saved;
  } catch {
    // ignore storage errors
  }
  return "grid";
}

export function formatFolderBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]}`;
}

export function formatFolderShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
