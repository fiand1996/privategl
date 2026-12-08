import {
  FolderBreadcrumb,
  FolderSortOption,
  LibraryRecord,
} from "@repo/contracts";
import {
  ArrowUp,
  CheckSquare,
  ChevronRight,
  Download,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Search,
  Square,
  Upload,
} from "lucide-react";
import React from "react";
import { Input } from "../../../common/components/ui/Input";
import { api } from "../../../common/lib/api-client";
import { FolderViewMode } from "../utils/folderFormatters";

interface FolderExplorerHeaderProps {
  breadcrumbs: FolderBreadcrumb[];
  libraries: LibraryRecord[];
  activeLibraryId: string;
  urlPath: string;
  folderCount: number;
  mediaCount: number;
  totalMediaCount: number;
  selectedCount: number;
  allVisibleSelected: boolean;
  canCreateFolder: boolean;
  canUpload: boolean;
  filterText: string;
  sortOption: FolderSortOption;
  viewMode: FolderViewMode;
  onUpLevel: () => void;
  onNavigatePath: (path: string) => void;
  onSelectLibrary: (libId: string) => void;
  onToggleSelectAll: () => void;
  onOpenNewFolder: () => void;
  onTriggerUpload: () => void;
  onFilterTextChange: (value: string) => void;
  onSortChange: (sort: FolderSortOption) => void;
  onChangeViewMode: (mode: FolderViewMode) => void;
}

export const FolderExplorerHeader: React.FC<FolderExplorerHeaderProps> = ({
  breadcrumbs,
  libraries,
  activeLibraryId,
  urlPath,
  folderCount,
  mediaCount,
  totalMediaCount,
  selectedCount,
  allVisibleSelected,
  canCreateFolder,
  canUpload,
  filterText,
  sortOption,
  viewMode,
  onUpLevel,
  onNavigatePath,
  onSelectLibrary,
  onToggleSelectAll,
  onOpenNewFolder,
  onTriggerUpload,
  onFilterTextChange,
  onSortChange,
  onChangeViewMode,
}) => (
  <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-3 sm:p-4">
    {/* Top bar: Up button + Breadcrumbs + Library Selector */}
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={breadcrumbs.length <= 1}
        onClick={onUpLevel}
        title="Up one folder"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-canvas text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <ArrowUp className="h-4 w-4" />
      </button>

      {/* Address Breadcrumb Trail */}
      <nav
        aria-label="Folder breadcrumbs"
        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-canvas px-3 py-1.5 text-xs"
      >
        {breadcrumbs.map((crumb, idx) => {
          const isLast = idx === breadcrumbs.length - 1;
          return (
            <React.Fragment key={crumb.path || "__root__"}>
              {idx > 0 && (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-subtle" />
              )}
              <button
                type="button"
                onClick={() => onNavigatePath(crumb.path)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                  isLast
                    ? "bg-elevated text-content-primary font-semibold"
                    : "text-content-muted hover:text-content-primary hover:bg-surface-hover"
                }`}
              >
                {idx === 0 && <HardDrive className="h-3.5 w-3.5 text-accent" />}
                <span>{crumb.name}</span>
              </button>
            </React.Fragment>
          );
        })}
      </nav>

      {/* Library Switcher */}
      {libraries.length > 1 && (
        <select
          value={activeLibraryId}
          onChange={(e) => onSelectLibrary(e.target.value)}
          aria-label="Select library"
          className="h-9 rounded-xl border border-border-default bg-canvas px-3 text-xs font-medium text-content-primary focus:outline-none focus:ring-2 focus:ring-accent"
        >
          {libraries.map((lib) => (
            <option key={lib.id} value={lib.id}>
              {lib.name}
            </option>
          ))}
        </select>
      )}
    </div>

    {/* Controls row: Counts + Select All + Filter + Sort + Grid/List */}
    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-border-subtle">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-content-muted px-1">
          {folderCount} folder{folderCount === 1 ? "" : "s"} ·{" "}
          {totalMediaCount.toLocaleString()} file{totalMediaCount === 1 ? "" : "s"}
        </span>

        {folderCount + mediaCount > 0 && (
          <button
            type="button"
            onClick={onToggleSelectAll}
            className="flex items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title={
              allVisibleSelected
                ? "Deselect all items in this folder"
                : "Select all loaded folders and files (Ctrl/Cmd+A)"
            }
          >
            {allVisibleSelected ? (
              <CheckSquare className="h-3.5 w-3.5 text-accent" />
            ) : (
              <Square className="h-3.5 w-3.5 text-content-muted" />
            )}
            <span>
              {allVisibleSelected
                ? "Deselect All"
                : `Select All (${folderCount + mediaCount})`}
            </span>
          </button>
        )}

        {selectedCount > 0 && (
          <span className="text-[11px] text-content-subtle hidden sm:inline">
            Tip: Hold Shift + Click to select a range
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {/* Download Current Folder as ZIP */}
        {activeLibraryId && (folderCount > 0 || mediaCount > 0) && (
          <a
            href={api.folders.getDownloadZipUrl(activeLibraryId, urlPath || undefined)}
            download
            title="Download all media in this folder (and subfolders) as ZIP"
            className="flex h-8 items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5 text-accent" />
            <span className="hidden md:inline">Download ZIP</span>
          </a>
        )}

        {/* New Folder */}
        {canCreateFolder && (
          <button
            type="button"
            onClick={onOpenNewFolder}
            title="Create new folder"
            className="flex h-8 items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5 text-accent" />
            <span className="hidden md:inline">New Folder</span>
          </button>
        )}

        {/* Upload Files */}
        {canUpload && (
          <button
            type="button"
            onClick={onTriggerUpload}
            title="Upload photos or videos into this folder"
            className="flex h-8 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload</span>
          </button>
        )}

        {/* Inline Folder Filter */}
        <div className="w-44 sm:w-56">
          <Input
            placeholder="Filter this folder..."
            value={filterText}
            onChange={(e) => onFilterTextChange(e.target.value)}
            leftIcon={<Search className="h-3.5 w-3.5" />}
            className="h-8 py-1 text-xs"
          />
        </div>

        {/* Sort Selector */}
        <select
          value={sortOption}
          onChange={(e) => onSortChange(e.target.value as FolderSortOption)}
          aria-label="Sort folder contents"
          className="h-8 rounded-xl border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-content-secondary focus:outline-none focus:ring-2 focus:ring-accent"
        >
          <option value={FolderSortOption.NAME_ASC}>Name (A–Z)</option>
          <option value={FolderSortOption.NAME_DESC}>Name (Z–A)</option>
          <option value={FolderSortOption.NEWEST}>Newest first</option>
          <option value={FolderSortOption.LARGEST}>Largest first</option>
        </select>

        {/* Grid / List View Switcher */}
        <div
          role="group"
          aria-label="View mode"
          className="flex items-center rounded-xl border border-border-subtle bg-canvas p-0.5"
        >
          <button
            type="button"
            onClick={() => onChangeViewMode("grid")}
            title="Grid View"
            className={`flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === "grid"
                ? "bg-elevated text-content-primary shadow-xs"
                : "text-content-muted hover:text-content-primary"
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Grid</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode("list")}
            title="List View"
            className={`flex h-7 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition-colors cursor-pointer ${
              viewMode === "list"
                ? "bg-elevated text-content-primary shadow-xs"
                : "text-content-muted hover:text-content-primary"
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">List</span>
          </button>
        </div>
      </div>
    </div>
  </div>
);
