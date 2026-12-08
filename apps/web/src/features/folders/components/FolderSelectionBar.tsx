import { SpaceRole } from "@repo/contracts";
import {
  Copy,
  Download,
  FolderInput,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import React from "react";

interface FolderSelectionBarProps {
  selectedFoldersCount: number;
  selectedMediaCount: number;
  totalLoadedEntriesCount: number;
  spaceRole?: SpaceRole;
  busy?: boolean;
  onSelectAll: () => void;
  onOrganize: () => void;
  onRename: () => void;
  onMove: () => void;
  onCopy: () => void;
  onDownloadZip: () => void;
  onDelete: () => void;
  onDeselect: () => void;
}

export const FolderSelectionBar: React.FC<FolderSelectionBarProps> = ({
  selectedFoldersCount,
  selectedMediaCount,
  totalLoadedEntriesCount,
  spaceRole,
  busy = false,
  onSelectAll,
  onOrganize,
  onRename,
  onMove,
  onCopy,
  onDownloadZip,
  onDelete,
  onDeselect,
}) => {
  const totalSelected = selectedFoldersCount + selectedMediaCount;
  if (totalSelected === 0) return null;

  const isOwner = !spaceRole || spaceRole === SpaceRole.OWNER;
  const canEdit =
    !spaceRole ||
    spaceRole === SpaceRole.OWNER ||
    spaceRole === SpaceRole.EDITOR;
  const allLoadedSelected =
    totalLoadedEntriesCount > 0 && totalSelected >= totalLoadedEntriesCount;

  const selectionLabel =
    selectedFoldersCount > 0 && selectedMediaCount > 0
      ? `${selectedFoldersCount} folder${selectedFoldersCount === 1 ? "" : "s"}, ${selectedMediaCount} file${selectedMediaCount === 1 ? "" : "s"}`
      : selectedFoldersCount > 0
        ? `${selectedFoldersCount} folder${selectedFoldersCount === 1 ? "" : "s"}`
        : `${selectedMediaCount} file${selectedMediaCount === 1 ? "" : "s"}`;

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)]">
      <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-border-default bg-elevated/95 px-3 py-2 shadow-2xl backdrop-blur-xl">
        <span className="rounded-full bg-accent-subtle px-3 py-1 text-xs font-semibold text-accent whitespace-nowrap">
          {selectionLabel} selected
        </span>

        {!allLoadedSelected && totalLoadedEntriesCount > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onSelectAll}
            className="rounded-full px-3 py-1.5 text-xs font-medium text-content-secondary hover:bg-surface-hover hover:text-content-primary transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            Select All ({totalLoadedEntriesCount})
          </button>
        )}

        <div className="h-4 w-px bg-border-subtle mx-0.5 hidden sm:block" />

        {canEdit && (
          <button
            type="button"
            disabled={busy}
            onClick={onOrganize}
            title="Organize Favorite, Rating, People, or Tags"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>Organize</span>
          </button>
        )}

        {isOwner && totalSelected === 1 && (
          <button
            type="button"
            disabled={busy}
            onClick={onRename}
            title="Rename (F2)"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Pencil className="h-3.5 w-3.5 text-accent" />
            <span>Rename</span>
          </button>
        )}

        {isOwner && (
          <button
            type="button"
            disabled={busy}
            onClick={onMove}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FolderInput className="h-3.5 w-3.5 text-accent" />
            <span>Move to...</span>
          </button>
        )}

        {isOwner && (
          <button
            type="button"
            disabled={busy}
            onClick={onCopy}
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5 text-accent" />
            <span>Copy to...</span>
          </button>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={onDownloadZip}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-accent" />
          <span>Download ZIP</span>
        </button>

        {isOwner && (
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            title="Delete permanently (Delete)"
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        )}

        <button
          type="button"
          onClick={onDeselect}
          title="Clear selection (Esc)"
          aria-label="Clear selection"
          className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-full text-content-muted hover:bg-surface-hover hover:text-content-primary transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
