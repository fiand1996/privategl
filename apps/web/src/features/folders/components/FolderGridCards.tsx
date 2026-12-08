import { FolderSubdirectory, MediaItemRecord, MediaType } from "@repo/contracts";
import { Check, Folder, MoreVertical } from "lucide-react";
import React from "react";
import { api } from "../../../common/lib/api-client";
import {
  HoverMediaPreview,
  MediaTypeBadge,
  isAnimatedImage,
  useHoverPlay,
} from "../../photos/components/HoverMediaPreview";
import { formatFolderBytes } from "../utils/folderFormatters";

interface FolderMediaGridCardProps {
  item: MediaItemRecord;
  isSelected: boolean;
  hasSelection: boolean;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onSelectToggle: (e: React.MouseEvent) => void;
  onOpenMenu: (e: React.MouseEvent) => void;
}

export const FolderMediaGridCard: React.FC<FolderMediaGridCardProps> = ({
  item,
  isSelected,
  hasSelection,
  onClick,
  onContextMenu,
  onSelectToggle,
  onOpenMenu,
}) => {
  const canHoverPlay = item.mediaType === MediaType.VIDEO || isAnimatedImage(item);
  const { shouldPlay, onMouseEnter, onMouseLeave } = useHoverPlay(canHoverPlay);

  return (
    <div
      onClick={onClick}
      onContextMenu={onContextMenu}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-surface transition-all cursor-pointer select-none ${
        isSelected
          ? "border-accent ring-2 ring-accent/70"
          : "border-border-subtle hover:border-border-hover hover:bg-surface-hover"
      }`}
    >
      {/* Media Square Thumbnail */}
      <div className="relative aspect-square w-full overflow-hidden bg-muted">
        <HoverMediaPreview
          item={item}
          thumbnailSize="small"
          shouldPlay={shouldPlay}
          className={`h-full w-full object-cover transition-transform duration-300 ${
            isSelected ? "scale-[0.94] rounded-xl" : "group-hover:scale-105"
          }`}
        />

        {/* Selection Checkbox */}
        <button
          type="button"
          aria-label={`Select ${item.filename}`}
          onClick={onSelectToggle}
          className={`absolute top-2 left-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition-all cursor-pointer ${
            isSelected
              ? "border-accent bg-accent text-accent-foreground shadow-sm opacity-100"
              : `border-border-strong bg-canvas/80 text-content-primary backdrop-blur-xs focus-visible:opacity-100 ${
                  hasSelection
                    ? "opacity-90"
                    : "opacity-0 group-hover:opacity-100"
                }`
          }`}
        >
          {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </button>

        {/* File Actions Menu Button */}
        <button
          type="button"
          aria-label={`Actions for ${item.filename}`}
          onClick={onOpenMenu}
          className="absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-canvas/80 text-content-secondary hover:text-content-primary backdrop-blur-xs opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>

        {/* Bottom Right Video / Animated GIF Badge */}
        <MediaTypeBadge item={item} variant="folder" />
      </div>

      {/* Explorer File Caption */}
      <div className="flex items-center justify-between gap-1.5 border-t border-border-subtle px-2.5 py-2 bg-surface">
        <span
          className="truncate text-xs font-medium text-content-primary"
          title={item.filename}
        >
          {item.filename}
        </span>
        <span className="shrink-0 text-[10px] text-content-muted">
          {formatFolderBytes(item.sizeBytes)}
        </span>
      </div>
    </div>
  );
};

interface FolderGridTileProps {
  folder: FolderSubdirectory;
  isSelected: boolean;
  hasSelection: boolean;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onSelectToggle: (e: React.MouseEvent) => void;
  onOpenMenu: (e: React.MouseEvent) => void;
}

export const FolderGridTile: React.FC<FolderGridTileProps> = ({
  folder,
  isSelected,
  hasSelection,
  onClick,
  onContextMenu,
  onSelectToggle,
  onOpenMenu,
}) => (
  <div
    onClick={onClick}
    onContextMenu={onContextMenu}
    className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-surface transition-all cursor-pointer select-none ${
      isSelected
        ? "border-accent ring-2 ring-accent/70"
        : "border-border-subtle hover:border-border-hover hover:bg-surface-hover"
    }`}
  >
    {/* Square Folder Preview Area */}
    <div className="relative aspect-square w-full overflow-hidden bg-muted flex items-center justify-center">
      {folder.coverMediaId ? (
        <>
          <img
            src={api.photos.getThumbnailUrl(folder.coverMediaId, "small")}
            alt={folder.name}
            loading="lazy"
            className={`h-full w-full object-cover opacity-85 transition-all duration-300 ${
              isSelected
                ? "scale-[0.94] rounded-xl opacity-95"
                : "group-hover:scale-105 group-hover:opacity-100"
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-canvas/80 via-canvas/15 to-transparent" />
          <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-canvas/85 px-2 py-0.5 text-[10px] font-semibold text-accent backdrop-blur-xs">
            <Folder className="h-3 w-3 fill-current" />
            <span>Folder</span>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-1.5 text-accent/80 group-hover:text-accent transition-colors">
          <Folder className="h-12 w-12 stroke-[1.5]" />
        </div>
      )}

      {/* Folder Selection Checkbox */}
      <button
        type="button"
        aria-label={`Select folder ${folder.name}`}
        onClick={onSelectToggle}
        className={`absolute top-2 left-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition-all cursor-pointer ${
          isSelected
            ? "border-accent bg-accent text-accent-foreground shadow-sm opacity-100"
            : `border-border-strong bg-canvas/80 text-content-primary backdrop-blur-xs focus-visible:opacity-100 ${
                hasSelection ? "opacity-90" : "opacity-0 group-hover:opacity-100"
              }`
        }`}
      >
        {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
      </button>

      {/* Folder Actions Menu Button */}
      <button
        type="button"
        aria-label={`Actions for folder ${folder.name}`}
        onClick={onOpenMenu}
        className="absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-canvas/80 text-content-secondary hover:text-content-primary backdrop-blur-xs opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
      >
        <MoreVertical className="h-3.5 w-3.5" />
      </button>
    </div>

    {/* Folder Footer Caption */}
    <div className="flex items-center justify-between gap-2 border-t border-border-subtle bg-surface px-2.5 py-2">
      <span
        className="truncate text-xs font-semibold text-content-primary group-hover:text-accent transition-colors"
        title={folder.name}
      >
        {folder.name}
      </span>
      <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-content-muted">
        {folder.itemCount}
      </span>
    </div>
  </div>
);
