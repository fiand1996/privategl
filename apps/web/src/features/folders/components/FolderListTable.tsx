import { FolderSubdirectory, MediaItemRecord, MediaType } from "@repo/contracts";
import { Check, Folder, MoreVertical, Play } from "lucide-react";
import React from "react";
import { api } from "../../../common/lib/api-client";
import {
  formatFolderBytes,
  formatFolderShortDate,
} from "../utils/folderFormatters";

export type FolderEntryKey = `folder:${string}` | `media:${string}`;

interface FolderListTableProps {
  visibleFolders: FolderSubdirectory[];
  visibleMedia: MediaItemRecord[];
  selectedKeys: Set<string>;
  allVisibleSelected: boolean;
  onSelectEntry: (
    key: FolderEntryKey,
    shiftKey: boolean,
    explicitToggleOnly: boolean
  ) => void;
  onToggleSelectAll: () => void;
  onContextMenuFolder: (folder: FolderSubdirectory, e: React.MouseEvent) => void;
  onContextMenuMedia: (item: MediaItemRecord, e: React.MouseEvent) => void;
  onOpenFolderMenu: (folder: FolderSubdirectory, e: React.MouseEvent) => void;
  onOpenMediaMenu: (item: MediaItemRecord, e: React.MouseEvent) => void;
}

export const FolderListTable: React.FC<FolderListTableProps> = ({
  visibleFolders,
  visibleMedia,
  selectedKeys,
  allVisibleSelected,
  onSelectEntry,
  onToggleSelectAll,
  onContextMenuFolder,
  onContextMenuMedia,
  onOpenFolderMenu,
  onOpenMediaMenu,
}) => (
  <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-surface">
    <table className="w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-border-subtle bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-content-muted">
          <th className="w-10 px-3 py-2.5 text-center">
            {visibleFolders.length + visibleMedia.length > 0 && (
              <button
                type="button"
                onClick={onToggleSelectAll}
                aria-label="Toggle select all entries"
                className="inline-flex h-5 w-5 items-center justify-center rounded border border-border-default bg-surface text-content-primary cursor-pointer"
              >
                {allVisibleSelected && (
                  <Check className="h-3.5 w-3.5 text-accent" />
                )}
              </button>
            )}
          </th>
          <th className="px-3 py-2.5">Name</th>
          <th className="hidden md:table-cell px-3 py-2.5">Details</th>
          <th className="hidden sm:table-cell px-3 py-2.5 w-24">Size</th>
          <th className="hidden lg:table-cell px-3 py-2.5 w-32">Modified</th>
          <th className="px-3 py-2.5 text-right w-14">Menu</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border-subtle text-xs">
        {visibleFolders.map((folder) => {
          const entryKey: FolderEntryKey = `folder:${folder.path}`;
          const isSelected = selectedKeys.has(entryKey);
          return (
            <tr
              key={folder.path}
              onClick={(e) =>
                onSelectEntry(entryKey, e.shiftKey, e.metaKey || e.ctrlKey)
              }
              onContextMenu={(e) => onContextMenuFolder(folder, e)}
              className={`group transition-colors cursor-pointer select-none ${
                isSelected ? "bg-accent-subtle/60" : "hover:bg-surface-hover"
              }`}
            >
              <td
                className="px-3 py-2.5 text-center"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEntry(entryKey, e.shiftKey, true);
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
              <td
                className="px-3 py-2.5 text-right"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  aria-label={`Actions for folder ${folder.name}`}
                  onClick={(e) => onOpenFolderMenu(folder, e)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-content-muted hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </td>
            </tr>
          );
        })}

        {visibleMedia.map((item) => {
          const entryKey: FolderEntryKey = `media:${item.id}`;
          const isSelected = selectedKeys.has(entryKey);
          return (
            <tr
              key={item.id}
              onContextMenu={(e) => onContextMenuMedia(item, e)}
              onClick={(e) =>
                onSelectEntry(entryKey, e.shiftKey, e.metaKey || e.ctrlKey)
              }
              className={`group transition-colors cursor-pointer select-none ${
                isSelected ? "bg-accent-subtle/60" : "hover:bg-surface-hover"
              }`}
            >
              <td
                className="px-3 py-2 text-center"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEntry(entryKey, e.shiftKey, true);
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
                <button
                  type="button"
                  aria-label={`Actions for ${item.filename}`}
                  onClick={(e) => onOpenMediaMenu(item, e)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-content-muted hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                >
                  <MoreVertical className="h-4 w-4" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
