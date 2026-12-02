import { MediaItemRecord } from "@repo/contracts";
import {
  Archive,
  ArchiveRestore,
  Crop,
  Download,
  Heart,
  RotateCcw,
  ScanSearch,
  Star,
  Trash2,
} from "lucide-react";
import React from "react";

interface LightboxMobileBarProps {
  photo: MediaItemRecord;
  fileUrl: string;
  canEditPhoto: boolean;
  isActionBusy: boolean;
  mobileRateOpen: boolean;
  onToggleMobileRate: () => void;
  onCloseMobileRate: () => void;
  onSetRating: (stars: number) => void;
  onRestoreFromTrash: () => void;
  onRequestPermanentDelete: () => void;
  onToggleFavorite: () => void;
  onStartEditing: () => void;
  onFindSimilar: () => void;
  onToggleArchive: () => void;
  onMoveToTrash: () => void;
}

export const LightboxMobileBar: React.FC<LightboxMobileBarProps> = ({
  photo,
  fileUrl,
  canEditPhoto,
  isActionBusy,
  mobileRateOpen,
  onToggleMobileRate,
  onCloseMobileRate,
  onSetRating,
  onRestoreFromTrash,
  onRequestPermanentDelete,
  onToggleFavorite,
  onStartEditing,
  onFindSimilar,
  onToggleArchive,
  onMoveToTrash,
}) => (
  <div className="sm:hidden shrink-0 border-t border-border-subtle/50 bg-canvas/85 backdrop-blur-md px-3 py-2 flex items-center justify-around gap-1 z-20 relative">
    {mobileRateOpen && (
      <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full border border-border-default bg-elevated/95 px-3 py-1.5 shadow-2xl backdrop-blur-md">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => {
              onCloseMobileRate();
              onSetRating(star);
            }}
            className={`p-1.5 cursor-pointer transition-colors ${
              photo.rating >= star
                ? "text-warning fill-warning"
                : "text-content-subtle hover:text-warning"
            }`}
            title={`Rate ${star} star`}
          >
            <Star
              className={`h-4 w-4 ${photo.rating >= star ? "fill-warning" : ""}`}
            />
          </button>
        ))}
      </div>
    )}

    {photo.trashedAt ? (
      <>
        <button
          type="button"
          disabled={isActionBusy}
          onClick={onRestoreFromTrash}
          className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-accent bg-accent-subtle cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Restore</span>
        </button>
        <button
          type="button"
          disabled={isActionBusy}
          onClick={onRequestPermanentDelete}
          className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-danger bg-danger-subtle cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Delete</span>
        </button>
        <a
          href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
          download={photo.filename}
          className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover cursor-pointer"
          title="Download Original File"
        >
          <Download className="h-4 w-4" />
        </a>
      </>
    ) : (
      <>
        <button
          type="button"
          onClick={onToggleFavorite}
          className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            photo.isFavorite
              ? "text-danger bg-danger-subtle"
              : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
          title="Favorite"
        >
          <Heart className={`h-4 w-4 ${photo.isFavorite ? "fill-danger" : ""}`} />
        </button>

        <button
          type="button"
          onClick={onToggleMobileRate}
          className={`h-9 px-2 rounded-full flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
            photo.rating > 0 || mobileRateOpen
              ? "text-warning bg-warning-subtle"
              : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
          title="Rate"
        >
          <Star className={`h-4 w-4 ${photo.rating > 0 ? "fill-warning" : ""}`} />
          {photo.rating > 0 && (
            <span className="font-mono text-[11px]">{photo.rating}</span>
          )}
        </button>

        {canEditPhoto && (
          <button
            type="button"
            onClick={onStartEditing}
            className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Edit Photo"
          >
            <Crop className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onFindSimilar}
          className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
          title="Find Visually Similar"
        >
          <ScanSearch className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={isActionBusy}
          onClick={onToggleArchive}
          className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
            photo.isArchived
              ? "text-accent bg-accent-subtle"
              : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
          title={photo.isArchived ? "Unarchive" : "Archive"}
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
          className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50"
          title="Move to Trash"
        >
          <Trash2 className="h-4 w-4" />
        </button>

        <a
          href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
          download={photo.filename}
          className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          title="Download Original File"
        >
          <Download className="h-4 w-4" />
        </a>
      </>
    )}
  </div>
);
