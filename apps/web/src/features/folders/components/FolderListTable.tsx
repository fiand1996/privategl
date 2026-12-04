import { FolderSubdirectory, MediaItemRecord, MediaType } from "@repo/contracts";
import {
  Archive,
  Check,
  ChevronRight,
  Folder,
  FolderInput,
  Heart,
  Play,
  Trash2,
} from "lucide-react";
import React from "react";
import { api } from "../../../common/lib/api-client";
import {
  formatFolderBytes,
  formatFolderShortDate,
} from "../utils/folderFormatters";

interface FolderListTableProps {
  visibleFolders: FolderSubdirectory[];
  visibleMedia: MediaItemRecord[];
  selectedIds: Set<string>;
  allVisibleMediaSelected: boolean;
  onNavigatePath: (path: string) => void;
  onContextMenuFolder: (folder: FolderSubdirectory, e: React.MouseEvent) => void;
  onContextMenuMedia: (item: MediaItemRecord, e: React.MouseEvent) => void;
  onToggleSelectAllMedia: () => void;
  onApplyMediaSelection: (
    id: string,
    shiftKey: boolean,
    explicitToggleOnly: boolean
  ) => void;
  onToggleFavorite: (item: MediaItemRecord, e: React.MouseEvent) => void;
  onMoveItem: (mediaId: string) => void;
  onArchiveItem: (item: MediaItemRecord, e: React.MouseEvent) => void;
  onTrashItem: (item: MediaItemRecord, e: React.MouseEvent) => void;
}

export const FolderListTable: React.FC<FolderListTableProps> = ({
  visibleFolders,
  visibleMedia,
  selectedIds,
  allVisibleMediaSelected,
  onNavigatePath,
  onContextMenuFolder,
  onContextMenuMedia,
  onToggleSelectAllMedia,
  onApplyMediaSelection,
  onToggleFavorite,
  onMoveItem,
  onArchiveItem,
  onTrashItem,
}) => (
  <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-surface">
    <table className="w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-border-subtle bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-content-muted">
          <th className="w-10 px-3 py-2.5 text-center">
            {visibleMedia.length > 0 && (
              <button
                type="button"
                onClick={onToggleSelectAllMedia}
                aria-label="Toggle select all files"
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-border-default bg-surface text-content-primary cursor-pointer"
              >
                {allVisibleMediaSelected && (
                  <Check className="h-3.5 w-3.5 text-accent" />
                )}
              </button>
            )}
          </th>
          <th className="px-3 py-2.5">Name</th>
          <th className="hidden md:table-cell px-3 py-2.5">Details</th>
          <th className="hidden sm:table-cell px-3 py-2.5 w-24">Size</th>
          <th className="hidden lg:table-cell px-3 py-2.5 w-32">Date</th>
          <th className="px-3 py-2.5 text-right w-28">Actions</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border-subtle text-xs">
        {visibleFolders.map((folder) => (
          <tr
            key={folder.path}
            onClick={() => onNavigatePath(folder.path)}
            onContextMenu={(e) => onContextMenuFolder(folder, e)}
            className="group hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <td className="px-3 py-2.5 text-center text-content-subtle">—</td>
            <td className="px-3 py-2.5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-accent-subtle flex items-center justify-center text-accent">
                  {folder.coverMediaId ? (
                    <>
                      <img
                        src={api.photos.getThumbnailUrl(
                          folder.coverMediaId,
                          "small",
                        )}
                        alt={folder.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute bottom-0.5 right-0.5 rounded bg-canvas/85 p-0.5 text-accent">
                        <Folder className="h-2.5 w-2.5 fill-current" />
                      </span>
                    </>
                  ) : (
                    <Folder className="h-4.5 w-4.5" />
                  )}
                </div>
                <span className="truncate font-semibold text-content-primary group-hover:text-accent transition-colors">
                  {folder.name}
                </span>
              </div>
            </td>
            <td className="hidden md:table-cell px-3 py-2.5 text-content-muted">
              Folder · {folder.itemCount} item{folder.itemCount === 1 ? "" : "s"}
            </td>
            <td className="hidden sm:table-cell px-3 py-2.5 text-content-subtle">
              —
            </td>
            <td className="hidden lg:table-cell px-3 py-2.5 text-content-subtle">
              —
            </td>
            <td className="px-3 py-2.5 text-right">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-content-muted group-hover:text-accent">
                Open
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </td>
          </tr>
        ))}

        {visibleMedia.map((item) => {
          const isSelected = selectedIds.has(item.id);
          return (
            <tr
              key={item.id}
              onContextMenu={(e) => onContextMenuMedia(item, e)}
              onClick={(e) =>
                onApplyMediaSelection(
                  item.id,
                  e.shiftKey,
                  e.metaKey || e.ctrlKey,
                )
              }
              className={`group transition-colors cursor-pointer ${
                isSelected ? "bg-accent-subtle/60" : "hover:bg-surface-hover"
              }`}
            >
              <td
                className="px-3 py-2 text-center"
                onClick={(e) => {
                  e.stopPropagation();
                  onApplyMediaSelection(item.id, e.shiftKey, true);
                }}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                    isSelected
                      ? "border-accent bg-accent text-accent-foreground"
                      : "border-border-default bg-canvas text-transparent group-hover:border-border-hover"
                  }`}
                >
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                </span>
              </td>
              <td className="px-3 py-2 max-w-xs sm:max-w-md">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-muted">
                    <img
                      src={api.photos.getThumbnailUrl(item.id, "small", item.updatedAt)}
                      alt={item.filename}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                    {item.mediaType === MediaType.VIDEO && (
                      <span className="absolute inset-0 flex items-center justify-center bg-canvas/40 text-content-primary">
                        <Play className="h-3 w-3 fill-current" />
                      </span>
                    )}
                  </div>
                  <span
                    className="truncate font-medium text-content-primary"
                    title={item.filename}
                  >
                    {item.filename}
                  </span>
                </div>
              </td>
              <td className="hidden md:table-cell px-3 py-2 text-content-muted whitespace-nowrap">
                {item.width && item.height
                  ? `${item.width} × ${item.height}`
                  : item.mediaType}
              </td>
              <td className="hidden sm:table-cell px-3 py-2 text-content-secondary whitespace-nowrap">
                {formatFolderBytes(item.sizeBytes)}
              </td>
              <td className="hidden lg:table-cell px-3 py-2 text-content-muted whitespace-nowrap">
                {formatFolderShortDate(item.takenAt || item.createdAt)}
              </td>
              <td
                className="px-3 py-2 text-right"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="inline-flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={(e) => onToggleFavorite(item, e)}
                    title={item.isFavorite ? "Unfavorite" : "Favorite"}
                    className={`rounded-lg p-1.5 transition-colors cursor-pointer ${
                      item.isFavorite
                        ? "text-danger hover:bg-danger-subtle"
                        : "text-content-muted opacity-0 group-hover:opacity-100 hover:text-content-primary hover:bg-muted"
                    }`}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${
                        item.isFavorite ? "fill-current" : ""
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveItem(item.id)}
                    title="Move to folder"
                    className="rounded-lg p-1.5 text-content-muted opacity-0 group-hover:opacity-100 hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                  >
                    <FolderInput className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => onArchiveItem(item, e)}
                    title="Archive"
                    className="rounded-lg p-1.5 text-content-muted opacity-0 group-hover:opacity-100 hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                  >
                    <Archive className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => onTrashItem(item, e)}
                    title="Move to Trash"
                    className="rounded-lg p-1.5 text-content-muted opacity-0 group-hover:opacity-100 hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
