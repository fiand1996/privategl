import React, { useState } from "react";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Calendar,
  CheckSquare,
  Download,
  FolderInput,
  FolderPlus,
  Heart,
  RotateCcw,
  Sparkles,
  Star,
  Tag,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import {
  MediaItemRecord,
  MediaTimelineGroup,
  MlReindexModule,
  SpaceRole,
} from "@repo/contracts";
import { api } from "../../../common/lib/api-client";
import { useAssistantDrawer } from "../../../context/AssistantDrawerContext";
import { useSpace } from "../../../context/SpaceContext";
import { getAvailableMlReindexOptions } from "../utils/ml-reindex";
import { MlReindexMenu } from "./MlReindexMenu";

export function triggerSelectedZipDownload(
  ids: Iterable<string>,
  onError: (message: string) => void,
  archiveName?: string
): void {
  const list = Array.from(ids);
  try {
    api.photos.downloadZip(list, archiveName);
  } catch (err) {
    onError(err instanceof Error ? err.message : "Failed to start ZIP download");
  }
}

export function patchMediaInGroups(
  groups: MediaTimelineGroup[],
  idsToPatch: Set<string>,
  patch: Partial<MediaItemRecord>,
): MediaTimelineGroup[] {
  return groups.map((group) => ({
    ...group,
    items: group.items.map((item) =>
      idsToPatch.has(item.id) ? { ...item, ...patch } : item,
    ),
  }));
}

export function replaceMediaItemsInGroups(
  groups: MediaTimelineGroup[],
  updatedItems: MediaItemRecord[],
): MediaTimelineGroup[] {
  if (updatedItems.length === 0) return groups;
  const byId = new Map(updatedItems.map((item) => [item.id, item]));
  let changed = false;

  const next = groups.map((group) => {
    let groupChanged = false;
    const items = group.items.map((item) => {
      const replacement = byId.get(item.id);
      if (!replacement) return item;
      groupChanged = true;
      changed = true;
      return replacement;
    });
    return groupChanged ? { ...group, items } : group;
  });

  return changed ? next : groups;
}

export function removeMediaIdsFromGroups(
  groups: MediaTimelineGroup[],
  idsToRemove: Set<string>
): MediaTimelineGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !idsToRemove.has(item.id)),
    }))
    .filter((group) => group.items.length > 0);
}

export function mergeTimelineGroups(
  prev: MediaTimelineGroup[],
  incoming: MediaTimelineGroup[],
): MediaTimelineGroup[] {
  const merged = new Map<string, MediaTimelineGroup>();
  const seenIds = new Set<string>();

  for (const group of prev) {
    const items = [];
    for (const item of group.items) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        items.push(item);
      }
    }
    if (items.length > 0) {
      merged.set(group.dateKey, { ...group, items });
    }
  }

  for (const group of incoming) {
    const existing = merged.get(group.dateKey);
    if (existing) {
      for (const item of group.items) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          existing.items.push(item);
        }
      }
    } else {
      const items = [];
      for (const item of group.items) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          items.push(item);
        }
      }
      if (items.length > 0) {
        merged.set(group.dateKey, { ...group, items });
      }
    }
  }

  return Array.from(merged.values());
}

interface MediaSelectionBarProps {
  selectedCount: number;
  selectedItems?: MediaItemRecord[];
  totalLoadedCount?: number;
  mode?: "library" | "archive" | "trash";
  busy?: boolean;
  onSelectAll?: () => void;
  onFavorite?: () => void;
  favoriteLabel?: string;
  onRate?: (rating: number) => void;
  onAddToAlbum?: () => void;
  onTagPerson?: () => void;
  onTag?: () => void;
  onEditDate?: () => void;
  onMove?: () => void;
  onReindexMl?: (modules?: MlReindexModule[]) => void;
  onDownloadZip?: () => void;
  onArchive?: () => void;
  onUnarchive?: () => void;
  onTrash?: () => void;
  onRestore?: () => void;
  onDeleteForever?: () => void;
  onDeselect: () => void;
}

const ACTION_BTN_BASE =
  "inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50";

export const MediaSelectionBar: React.FC<MediaSelectionBarProps> = ({
  selectedCount,
  selectedItems,
  totalLoadedCount,
  mode = "library",
  busy = false,
  onSelectAll,
  onFavorite,
  favoriteLabel = "Favorite",
  onRate,
  onAddToAlbum,
  onTagPerson,
  onTag,
  onEditDate,
  onMove,
  onReindexMl,
  onDownloadZip,
  onArchive,
  onUnarchive,
  onTrash,
  onRestore,
  onDeleteForever,
  onDeselect,
}) => {
  const { activeSpace } = useSpace();
  const { openWithMedia } = useAssistantDrawer();
  const [rateMenuOpen, setRateMenuOpen] = useState(false);
  const [mlMenuOpen, setMlMenuOpen] = useState(false);

  if (selectedCount === 0) return null;

  const mlOptions = getAvailableMlReindexOptions(activeSpace?.mlConfig);
  const canReindexMl =
    (mode === "library" || mode === "archive") &&
    Boolean(onReindexMl) &&
    activeSpace?.role !== SpaceRole.VIEWER &&
    mlOptions.length > 0;

  const allLoadedSelected =
    totalLoadedCount !== undefined &&
    totalLoadedCount > 0 &&
    selectedCount >= totalLoadedCount;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[calc(100vw-1.5rem)]">
      {canReindexMl && mlMenuOpen && onReindexMl && (
        <MlReindexMenu
          options={mlOptions}
          busy={busy}
          onSelect={(modules) => {
            setMlMenuOpen(false);
            onReindexMl(modules);
          }}
          className="slide-in-from-bottom-2"
        />
      )}

      {mode === "library" && onRate && rateMenuOpen && (
        <div className="flex items-center gap-1 rounded-full border border-border-default bg-elevated/95 px-3 py-1.5 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-100">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRateMenuOpen(false);
              onRate(0);
            }}
            className="px-2 py-1 rounded-full text-[11px] font-medium text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap"
            title="Clear rating"
          >
            Clear
          </button>
          {[1, 2, 3, 4, 5].map((stars) => (
            <button
              key={stars}
              type="button"
              disabled={busy}
              onClick={() => {
                setRateMenuOpen(false);
                onRate(stars);
              }}
              className="flex items-center gap-0.5 px-2 py-1 rounded-full text-xs font-semibold text-warning hover:bg-warning-subtle transition-colors cursor-pointer"
              title={`Rate ${stars} star${stars > 1 ? "s" : ""}`}
            >
              <Star className="h-3.5 w-3.5 fill-warning" />
              <span>{stars}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-nowrap items-center gap-1 rounded-full border border-border-default bg-elevated/95 pl-2 pr-2.5 py-1.5 shadow-2xl backdrop-blur-md max-w-full overflow-x-auto no-scrollbar animate-in fade-in slide-in-from-bottom-4 duration-150">
        {/* Integrated Deselect (X) + Selected Count */}
        <div className="flex items-center gap-1.5 border-r border-border-subtle pr-2.5 mr-0.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRateMenuOpen(false);
              setMlMenuOpen(false);
              onDeselect();
            }}
            className="h-7 w-7 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50"
            title="Clear selection"
            aria-label="Clear selection"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs font-bold text-content-primary whitespace-nowrap tabular-nums">
            {allLoadedSelected ? `All ${selectedCount}` : selectedCount}
            <span className="hidden sm:inline font-semibold text-content-secondary ml-1">
              selected
            </span>
          </span>
        </div>

        {/* Single-Row Compact Actions */}
        <div className="flex flex-nowrap items-center gap-0.5 shrink-0">
          {onSelectAll && !allLoadedSelected && (
            <button
              type="button"
              disabled={busy}
              onClick={onSelectAll}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title={
                totalLoadedCount !== undefined
                  ? `Select all ${totalLoadedCount} loaded items`
                  : "Select all loaded items"
              }
            >
              <CheckSquare className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Select All</span>
            </button>
          )}

          {mode === "library" && onFavorite && (
            <button
              type="button"
              disabled={busy}
              onClick={onFavorite}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-danger hover:bg-danger-subtle`}
              title={favoriteLabel}
            >
              <Heart className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">{favoriteLabel}</span>
            </button>
          )}

          {mode === "library" && onRate && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMlMenuOpen(false);
                setRateMenuOpen((o) => !o);
              }}
              className={`${ACTION_BTN_BASE} ${
                rateMenuOpen
                  ? "bg-warning-subtle text-warning"
                  : "text-content-secondary hover:text-warning hover:bg-warning-subtle"
              }`}
              title="Set star rating for selected items"
            >
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${rateMenuOpen ? "fill-warning" : ""}`}
              />
              <span className="hidden lg:inline">Rate</span>
            </button>
          )}

          {mode === "library" && onAddToAlbum && (
            <button
              type="button"
              disabled={busy}
              onClick={onAddToAlbum}
              className={`${ACTION_BTN_BASE} text-accent hover:bg-accent-subtle`}
              title="Add selected items to a Virtual Album"
            >
              <FolderPlus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Album</span>
            </button>
          )}

          {mode === "library" && onTagPerson && (
            <button
              type="button"
              disabled={busy}
              onClick={onTagPerson}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Tag selected items with a Person"
            >
              <UserPlus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">People</span>
            </button>
          )}

          {mode === "library" && onTag && (
            <button
              type="button"
              disabled={busy}
              onClick={onTag}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Add or remove tags on selected items"
            >
              <Tag className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Tags</span>
            </button>
          )}

          {mode === "library" && onEditDate && (
            <button
              type="button"
              disabled={busy}
              onClick={onEditDate}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Edit capture date on selected items"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Date</span>
            </button>
          )}

          {mode === "library" && onMove && (
            <button
              type="button"
              disabled={busy}
              onClick={onMove}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Move selected files to another folder"
            >
              <FolderInput className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Move</span>
            </button>
          )}

          {mode !== "trash" && selectedItems && selectedItems.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openWithMedia(selectedItems.slice(0, 6))}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-accent hover:bg-accent-subtle`}
              title={
                selectedItems.length > 6
                  ? "Ask AI Assistant (first 6 selected items)"
                  : "Ask AI Assistant about selected items"
              }
            >
              <Bot className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Ask AI</span>
            </button>
          )}

          {canReindexMl && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRateMenuOpen(false);
                setMlMenuOpen((o) => !o);
              }}
              className={`${ACTION_BTN_BASE} ${
                mlMenuOpen
                  ? "bg-accent-subtle text-accent"
                  : "text-content-secondary hover:text-accent hover:bg-accent-subtle"
              }`}
              title="Reindex ML for selected items"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Reindex ML</span>
            </button>
          )}

          {(mode === "library" || mode === "archive") && onDownloadZip && (
            <button
              type="button"
              disabled={busy}
              onClick={onDownloadZip}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Download selected items as ZIP"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">ZIP</span>
            </button>
          )}

          {mode === "library" && onArchive && (
            <button
              type="button"
              disabled={busy}
              onClick={onArchive}
              className={`${ACTION_BTN_BASE} text-content-secondary hover:text-content-primary hover:bg-surface-hover`}
              title="Move selected items to Archive"
            >
              <Archive className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Archive</span>
            </button>
          )}

          {mode === "archive" && onUnarchive && (
            <button
              type="button"
              disabled={busy}
              onClick={onUnarchive}
              className={`${ACTION_BTN_BASE} text-accent hover:bg-accent-subtle`}
              title="Restore selected items back to Photos"
            >
              <ArchiveRestore className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Unarchive</span>
            </button>
          )}

          {(mode === "library" || mode === "archive") && onTrash && (
            <button
              type="button"
              disabled={busy}
              onClick={onTrash}
              className={`${ACTION_BTN_BASE} text-danger hover:bg-danger-subtle`}
              title="Move selected items to Trash"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">Trash</span>
            </button>
          )}

          {mode === "trash" && onRestore && (
            <button
              type="button"
              disabled={busy}
              onClick={onRestore}
              className={`${ACTION_BTN_BASE} text-accent hover:bg-accent-subtle`}
              title="Restore selected items from Trash"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Restore</span>
            </button>
          )}

          {mode === "trash" && onDeleteForever && (
            <button
              type="button"
              disabled={busy}
              onClick={onDeleteForever}
              className={`${ACTION_BTN_BASE} text-danger hover:bg-danger-subtle`}
              title="Permanently delete selected files from disk"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Delete Forever</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
