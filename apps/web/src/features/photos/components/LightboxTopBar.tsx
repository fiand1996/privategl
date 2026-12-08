import { MediaItemRecord, MlReindexModule } from "@repo/contracts";
import {
  Archive,
  ArchiveRestore,
  Bot,
  Compass,
  Crop,
  Download,
  Focus,
  FolderOpen,
  Heart,
  Info,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React from "react";
import { Badge } from "../../../common/components/ui/Badge";
import { SLIDESHOW_INTERVALS } from "../utils/lightboxFormatters";
import { MlReindexOption } from "../utils/ml-reindex";
import { MlReindexMenu } from "./MlReindexMenu";

interface LightboxTopBarProps {
  photo: MediaItemRecord;
  fileUrl: string;
  isVideo: boolean;
  isEditing: boolean;
  canEditPhoto: boolean;
  canToggle360: boolean;
  is360Active: boolean;
  canRegionSearch: boolean;
  regionMode: boolean;
  canReindexMl: boolean;
  mlOptions: MlReindexOption[];
  mlMenuOpen: boolean;
  isActionBusy: boolean;
  allPhotosCount: number;
  slideshowPlaying: boolean;
  slideshowIntervalSec: number;
  zoomLevel: number;
  shortcutsOpen: boolean;
  infoOpen: boolean;
  onClose: () => void;
  onToggleSlideshow: () => void;
  onCycleSlideshowInterval: (nextSec: number) => void;
  onToggleEditing: () => void;
  onToggle360: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onZoomIn: () => void;
  onSetRating: (stars: number) => void;
  onFindSimilar: () => void;
  onOpenInFolders: () => void;
  onToggleRegionMode: () => void;
  onAskAssistant: () => void;
  onToggleMlMenu: () => void;
  onReindexMl: (modules?: MlReindexModule[]) => void;
  onToggleFavorite: () => void;
  onRestoreFromTrash: () => void;
  onRequestPermanentDelete: () => void;
  onToggleArchive: () => void;
  onMoveToTrash: () => void;
  onToggleShortcuts: () => void;
  onToggleInfo: () => void;
}

export const LightboxTopBar: React.FC<LightboxTopBarProps> = ({
  photo,
  fileUrl,
  isVideo,
  isEditing,
  canEditPhoto,
  canToggle360,
  is360Active,
  canRegionSearch,
  regionMode,
  canReindexMl,
  mlOptions,
  mlMenuOpen,
  isActionBusy,
  allPhotosCount,
  slideshowPlaying,
  slideshowIntervalSec,
  zoomLevel,
  shortcutsOpen,
  infoOpen,
  onClose,
  onToggleSlideshow,
  onCycleSlideshowInterval,
  onToggleEditing,
  onToggle360,
  onZoomOut,
  onZoomReset,
  onZoomIn,
  onSetRating,
  onFindSimilar,
  onOpenInFolders,
  onToggleRegionMode,
  onAskAssistant,
  onToggleMlMenu,
  onReindexMl,
  onToggleFavorite,
  onRestoreFromTrash,
  onRequestPermanentDelete,
  onToggleArchive,
  onMoveToTrash,
  onToggleShortcuts,
  onToggleInfo,
}) => (
  <div className="h-14 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 border-b border-border-subtle/50 bg-canvas/70 backdrop-blur-md z-20">
    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
      <button
        type="button"
        onClick={onClose}
        className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
        title="Close (Esc)"
      >
        <X className="h-5 w-5" />
      </button>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="block text-sm font-semibold truncate text-content-primary">
            {photo.title || photo.filename}
          </span>
          {photo.trashedAt ? (
            <Badge variant="danger">In Trash</Badge>
          ) : photo.isArchived ? (
            <Badge variant="warning">Archived</Badge>
          ) : null}
        </div>
        <span className="block text-[11px] text-content-muted truncate">
          {photo.takenAt
            ? new Date(photo.takenAt).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })
            : "No capture date"}
        </span>
      </div>
    </div>

    {/* Right Control Icons */}
    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
      {/* Slideshow Controls */}
      {!isEditing && allPhotosCount > 1 && (
        <div className="flex items-center gap-0.5 rounded-full bg-surface/80 border border-border-subtle p-0.5">
          <button
            type="button"
            onClick={onToggleSlideshow}
            className={`h-8 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              slideshowPlaying
                ? "bg-accent text-accent-foreground shadow-sm"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title={
              slideshowPlaying
                ? "Pause Slideshow (Space / S)"
                : "Start Slideshow (Space / S)"
            }
          >
            {slideshowPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span className="hidden md:inline">
              {slideshowPlaying ? "Playing" : "Slideshow"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              const idx = SLIDESHOW_INTERVALS.indexOf(
                slideshowIntervalSec as (typeof SLIDESHOW_INTERVALS)[number],
              );
              onCycleSlideshowInterval(
                SLIDESHOW_INTERVALS[(idx + 1) % SLIDESHOW_INTERVALS.length],
              );
            }}
            className="h-8 px-2 rounded-full text-[11px] font-mono text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Change slideshow interval"
          >
            {slideshowIntervalSec}s
          </button>
        </div>
      )}

      {/* 360° Sphere View toggle */}
      {canToggle360 && !isEditing && (
        <button
          type="button"
          onClick={onToggle360}
          className={`flex h-9 px-2.5 sm:px-3 rounded-full items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
            is360Active
              ? "bg-accent text-accent-foreground shadow-sm"
              : "bg-surface/80 border border-border-subtle text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
          title={
            is360Active
              ? "Switch to 2D Flat View (P)"
              : "View as 360° Sphere Panorama (P)"
          }
        >
          <Compass className="h-3.5 w-3.5" />
          <span>360°</span>
        </button>
      )}

      {/* Edit (Rotate / Crop) button for photos */}
      {canEditPhoto && (
        <button
          type="button"
          onClick={onToggleEditing}
          className={`hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
            isEditing
              ? "bg-accent text-accent-foreground shadow-sm"
              : "bg-surface/80 border border-border-subtle text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
          title="Rotate & Crop Photo"
        >
          <Crop className="h-3.5 w-3.5" />
          <span>Edit</span>
        </button>
      )}

      {/* Zoom controls */}
      {!isVideo && !isEditing && !is360Active && (
        <div className="hidden sm:flex items-center gap-1 bg-surface/80 border border-border-subtle rounded-full px-2 py-0.5">
          <button
            type="button"
            onClick={onZoomOut}
            className="p-1.5 text-content-secondary hover:text-content-primary cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomReset}
            className="text-[11px] font-mono text-content-muted hover:text-content-primary w-10 text-center cursor-pointer"
            title="Reset zoom to 100%"
          >
            {Math.round(zoomLevel * 100)}%
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            className="p-1.5 text-content-secondary hover:text-content-primary cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Star Rating Bar */}
      <div className="hidden md:flex items-center gap-0.5 px-2 py-1 rounded-full bg-surface/80 border border-border-subtle">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onSetRating(star)}
            className={`p-1 cursor-pointer transition-colors ${
              photo.rating >= star
                ? "text-warning fill-warning"
                : "text-content-subtle hover:text-warning"
            }`}
            title={`Rate ${star} star`}
          >
            <Star
              className={`h-3.5 w-3.5 ${
                photo.rating >= star ? "fill-warning" : ""
              }`}
            />
          </button>
        ))}
      </div>

      {/* Find Visually Similar (ML) */}
      <button
        type="button"
        onClick={onFindSimilar}
        className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
        title="Find Visually Similar (Requires ML embedding)"
      >
        <ScanSearch className="h-4 w-4" />
      </button>

      {/* Search Similar by Region / Object (ML) */}
      {canRegionSearch && (
        <button
          type="button"
          onClick={onToggleRegionMode}
          className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
            regionMode
              ? "bg-accent text-accent-foreground shadow-sm"
              : "text-content-secondary hover:text-accent hover:bg-accent-subtle"
          }`}
          title="Search Similar by Region / Object"
        >
          <Focus className="h-4 w-4" />
        </button>
      )}

      {/* Open Containing Folder */}
      {photo.libraryId && (
        <button
          type="button"
          onClick={onOpenInFolders}
          className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
          title="Open in Folders"
        >
          <FolderOpen className="h-4 w-4" />
        </button>
      )}

      {/* Ask AI Assistant */}
      {!photo.trashedAt && (
        <button
          type="button"
          onClick={onAskAssistant}
          className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
          title="Ask AI Assistant about this item"
        >
          <Bot className="h-4 w-4" />
        </button>
      )}

      {/* Reindex ML */}
      {canReindexMl && (
        <div className="relative hidden sm:block">
          <button
            type="button"
            disabled={isActionBusy}
            onClick={onToggleMlMenu}
            className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
              mlMenuOpen
                ? "bg-accent-subtle text-accent"
                : "text-content-secondary hover:text-accent hover:bg-accent-subtle"
            }`}
            title="Reindex ML for this item"
          >
            <Sparkles className="h-4 w-4" />
          </button>
          {mlMenuOpen && (
            <MlReindexMenu
              options={mlOptions}
              busy={isActionBusy}
              variant="dropdown"
              onSelect={onReindexMl}
              className="absolute top-full right-0 mt-2 z-30 slide-in-from-top-2"
            />
          )}
        </div>
      )}

      {/* Favorite Toggle */}
      <button
        type="button"
        onClick={onToggleFavorite}
        className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
          photo.isFavorite
            ? "text-danger bg-danger-subtle hover:bg-danger-subtle/80"
            : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
        }`}
        title="Toggle Favorite (F)"
      >
        <Heart
          className={`h-4 w-4 ${photo.isFavorite ? "fill-danger" : ""}`}
        />
      </button>

      {/* Archive / Restore / Trash Actions */}
      {photo.trashedAt ? (
        <>
          <button
            type="button"
            disabled={isActionBusy}
            onClick={onRestoreFromTrash}
            className="hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium text-accent bg-accent-subtle hover:bg-accent/20 transition-colors cursor-pointer disabled:opacity-50"
            title="Restore item"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Restore</span>
          </button>

          <button
            type="button"
            disabled={isActionBusy}
            onClick={onRequestPermanentDelete}
            className="hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium text-danger bg-danger-subtle hover:bg-danger/20 transition-colors cursor-pointer disabled:opacity-50"
            title="Delete permanently from disk"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Delete Forever</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={isActionBusy}
            onClick={onToggleArchive}
            className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
              photo.isArchived
                ? "text-accent bg-accent-subtle hover:bg-accent/20"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title={photo.isArchived ? "Unarchive (A)" : "Move to Archive (A)"}
          >
            {photo.isArchived ? (
              <ArchiveRestore className="h-4 w-4" />
            ) : (
              <Archive className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            disabled={isActionBusy}
            onClick={onMoveToTrash}
            className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50"
            title="Move to Trash (Del)"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </>
      )}

      {/* Download Original */}
      <a
        href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
        download={photo.filename}
        className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
        title="Download Original File"
      >
        <Download className="h-4 w-4" />
      </a>

      {/* Keyboard Shortcuts Button */}
      <button
        type="button"
        onClick={onToggleShortcuts}
        className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
          shortcutsOpen
            ? "bg-accent text-accent-foreground shadow-sm"
            : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
        }`}
        title="Keyboard Shortcuts (?)"
      >
        <Keyboard className="h-4 w-4" />
      </button>

      {/* Details Drawer Toggle */}
      <button
        type="button"
        onClick={onToggleInfo}
        className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
          infoOpen
            ? "bg-accent text-accent-foreground shadow-sm"
            : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
        }`}
        title="Info & Details (I)"
      >
        <Info className="h-4 w-4" />
      </button>
    </div>
  </div>
);
