import {
  FolderBrowseResponse,
  FolderSortOption,
  FolderSubdirectory,
  LibraryRecord,
  MediaItemRecord,
  SpaceRole,
} from "@repo/contracts";
import {
  Archive,
  Copy,
  Download,
  FolderInput,
  FolderOpen,
  FolderPen,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../../common/components/ui/Button";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import {
  ContextMenu,
  type ContextMenuItem,
} from "../../common/components/ui/ContextMenu";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import {
  BoundedLruMap,
  registerRestorationClearListener,
  registerRestorationDirtyListener,
} from "../../common/hooks/useViewRestoration";
import { ApiError, api, getStoredSpaceId } from "../../common/lib/api-client";
import { useMediaSseSync } from "../photos/hooks/useMediaSseSync";
import { getErrorMessage } from "../../common/lib/errors";
import { useSpace } from "../../context/SpaceContext";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "../explore/components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import {
  MediaSelectionBar,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { useMediaBulkActions } from "../photos/hooks/useMediaBulkActions";
import { LightboxModal } from "../photos/LightboxModal";
import { FolderExplorerHeader } from "./components/FolderExplorerHeader";
import { FolderGridTile, FolderMediaGridCard } from "./components/FolderGridCards";
import { FolderListTable } from "./components/FolderListTable";
import {
  CreateFolderModal,
  FolderDropOverlay,
  FolderNameModal,
  FolderUploadQueuePanel,
} from "./components/FolderUploadPanel";
import {
  type DestinationPickerMode,
  MoveToFolderModal,
} from "./components/MoveToFolderModal";
import {
  FOLDER_VIEW_MODE_STORAGE_KEY,
  FolderUploadQueueItem,
  FolderViewMode,
  FoldersViewCache,
  getInitialFolderViewMode,
} from "./utils/folderFormatters";

const MAX_FOLDER_CACHE_ENTRIES = 20;
const folderBrowseCache = new BoundedLruMap<FoldersViewCache>(MAX_FOLDER_CACHE_ENTRIES);
const folderLibrariesCache = new BoundedLruMap<LibraryRecord[]>(4);

registerRestorationClearListener(() => {
  folderBrowseCache.clear();
  folderLibrariesCache.clear();
});

registerRestorationDirtyListener((spaceId) => {
  const prefix = `${spaceId || "default"}:`;
  folderBrowseCache.updateAll((entry) =>
    !spaceId || entry.queryKey.startsWith(prefix)
      ? { ...entry, dirty: true }
      : entry,
  );
});

const VALID_FOLDER_SORTS = new Set<string>(Object.values(FolderSortOption));

function parseFolderSortParam(raw: string | null): FolderSortOption {
  if (raw && VALID_FOLDER_SORTS.has(raw)) {
    return raw as FolderSortOption;
  }
  return FolderSortOption.NAME_ASC;
}

export const FoldersView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace, activeSpaceId } = useSpace();
  const spaceScope = activeSpaceId || getStoredSpaceId() || "default";
  const isSpaceOwner = !activeSpace || activeSpace.role === SpaceRole.OWNER;
  const canEditMedia =
    !activeSpace ||
    activeSpace.role === SpaceRole.OWNER ||
    activeSpace.role === SpaceRole.EDITOR;

  const urlLibId = searchParams.get("libraryId") || "";
  const urlPath = searchParams.get("path") || "";
  const urlSort = parseFolderSortParam(searchParams.get("sort"));
  const urlQuery = searchParams.get("q") || "";

  const [libraries, setLibraries] = useState<LibraryRecord[]>(
    () => folderLibrariesCache.get(spaceScope) ?? [],
  );
  const activeLibraryId = urlLibId || libraries[0]?.id || "";
  const navKey = `${spaceScope}:${activeLibraryId}:${urlPath}`;

  // File Manager toolbar state (URL-derived so Back/Forward history is synchronous)
  const [viewMode, setViewMode] = useState<FolderViewMode>(getInitialFolderViewMode);
  const sortOption = urlSort;
  const debouncedQuery = urlQuery.trim();
  const [filterText, setFilterText] = useState(urlQuery);

  const currentQueryKey = `${navKey}:${sortOption}:${debouncedQuery}`;
  const initialCached = activeLibraryId
    ? folderBrowseCache.get(currentQueryKey)
    : undefined;

  const [browseData, setBrowseData] = useState<FolderBrowseResponse | null>(
    () => initialCached?.data ?? null,
  );
  const browseDataRef = useRef<FolderBrowseResponse | null>(browseData);
  browseDataRef.current = browseData;
  usePageTitle(
    browseData?.breadcrumbs?.length
      ? browseData.breadcrumbs[browseData.breadcrumbs.length - 1]?.name || null
      : null,
  );

  const [loadingLibs, setLoadingLibs] = useState(
    () => (folderLibrariesCache.peek(spaceScope)?.length ?? 0) === 0,
  );
  const [loadingBrowse, setLoadingBrowse] = useState(() => !initialCached);
  const [loadingMoreMedia, setLoadingMoreMedia] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);

  // Multi-select & bulk action state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const lastSelectedIdRef = useRef<string | null>(null);
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [tagPersonOpen, setTagPersonOpen] = useState(false);
  const [bulkMetaModal, setBulkMetaModal] = useState<BulkMetadataMode | null>(null);
  const [destinationModal, setDestinationModal] = useState<
    | { mode: Extract<DestinationPickerMode, "move-media" | "copy-media">; mediaIds: string[] }
    | { mode: "move-folder"; folder: FolderSubdirectory }
    | null
  >(null);

  // Create, Rename & Delete Folder/File State
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<
    | { kind: "folder"; folder: FolderSubdirectory; value: string }
    | { kind: "file"; item: MediaItemRecord; value: string }
    | null
  >(null);
  const [renaming, setRenaming] = useState(false);
  const [deleteFolderTarget, setDeleteFolderTarget] =
    useState<FolderSubdirectory | null>(null);
  const [deleteNonMediaPrompt, setDeleteNonMediaPrompt] = useState<{
    count: number;
    sampleFiles: string[];
  } | null>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target:
      | { kind: "folder"; folder: FolderSubdirectory }
      | { kind: "media"; item: MediaItemRecord };
  } | null>(null);

  // Upload & Drag-and-Drop
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [uploadItems, setUploadItems] = useState<FolderUploadQueueItem[]>([]);

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(
    null,
  );

  const handleChangeViewMode = (mode: FolderViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(FOLDER_VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  // Load libraries once per space (hydrate immediately from cache when returning)
  useEffect(() => {
    let mounted = true;
    const cachedLibs = folderLibrariesCache.get(spaceScope);
    if (cachedLibs && cachedLibs.length > 0) {
      setLibraries(cachedLibs);
      setLoadingLibs(false);
    } else {
      setLoadingLibs(true);
    }

    api.libraries
      .list()
      .then((libs) => {
        if (!mounted) return;
        folderLibrariesCache.set(spaceScope, libs);
        setLibraries(libs);
      })
      .catch(() => {
        if (mounted && !cachedLibs?.length) {
          toastError("Failed to load libraries");
        }
      })
      .finally(() => {
        if (mounted) setLoadingLibs(false);
      });
    return () => {
      mounted = false;
    };
  }, [spaceScope, toastError]);

  const lastSyncedQueryUrlRef = useRef(`${navKey}::${urlQuery}`);

  // Keep input text synced when navigating via links or browser Back/Forward
  useEffect(() => {
    const key = `${navKey}::${urlQuery}`;
    if (key === lastSyncedQueryUrlRef.current) return;
    lastSyncedQueryUrlRef.current = key;
    setFilterText(urlQuery);
  }, [navKey, urlQuery]);

  const updateToolbarUrlParams = useCallback(
    (nextSort: FolderSortOption, nextQuery: string) => {
      const nextParams: Record<string, string> = {};
      if (activeLibraryId) nextParams.libraryId = activeLibraryId;
      if (urlPath) nextParams.path = urlPath;
      if (nextSort !== FolderSortOption.NAME_ASC) nextParams.sort = nextSort;
      const trimmedQ = nextQuery.trim();
      if (trimmedQ) nextParams.q = trimmedQ;

      lastSyncedQueryUrlRef.current = `${navKey}::${trimmedQ}`;
      setSearchParams(nextParams, { replace: true });
    },
    [activeLibraryId, navKey, setSearchParams, urlPath],
  );

  useEffect(() => {
    const trimmed = filterText.trim();
    if (trimmed === debouncedQuery) return;
    if (!trimmed) {
      updateToolbarUrlParams(sortOption, "");
      return;
    }
    const timer = window.setTimeout(() => {
      updateToolbarUrlParams(sortOption, trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [debouncedQuery, filterText, sortOption, updateToolbarUrlParams]);

  const handleSortChange = (nextSort: FolderSortOption) => {
    updateToolbarUrlParams(nextSort, filterText);
  };

  const loadFolder = useCallback(
    async (
      libId: string,
      path: string,
      options?: {
        silent?: boolean;
        cursor?: string;
        sort?: FolderSortOption;
        q?: string;
      },
    ) => {
      if (!libId) return;
      const cursor = options?.cursor;
      const activeSort = options?.sort ?? FolderSortOption.NAME_ASC;
      const activeQ = options?.q?.trim() || "";
      const seq = ++requestSeqRef.current;

      if (cursor) {
        setLoadingMoreMedia(true);
        setLoadMoreError(false);
      } else if (!options?.silent) {
        setLoadingBrowse(true);
      }
      try {
        const res = await api.folders.browse(libId, path, {
          cursor,
          limit: 120,
          sort: activeSort,
          q: activeQ || undefined,
        });
        if (seq !== requestSeqRef.current) return;

        const queryKey = `${spaceScope}:${libId}:${path}:${activeSort}:${activeQ}`;
        if (cursor) {
          setBrowseData((prev) => {
            if (!prev) {
              folderBrowseCache.set(queryKey, {
                queryKey,
                sort: activeSort,
                query: activeQ,
                data: res,
                dirty: false,
              });
              return res;
            }
            const seen = new Set(prev.media.map((m) => m.id));
            const appended = res.media.filter((m) => !seen.has(m.id));
            const updated: FolderBrowseResponse = {
              ...prev,
              media: [...prev.media, ...appended],
              totalMedia: res.totalMedia >= 0 ? res.totalMedia : prev.totalMedia,
              nextCursor: res.nextCursor,
              hasMore: res.hasMore,
            };
            folderBrowseCache.set(queryKey, {
              queryKey,
              sort: activeSort,
              query: activeQ,
              data: updated,
              dirty: false,
            });
            return updated;
          });
        } else {
          setBrowseData(res);
          folderBrowseCache.set(queryKey, {
            queryKey,
            sort: activeSort,
            query: activeQ,
            data: res,
            dirty: false,
          });
        }
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (cursor) {
          setLoadMoreError(true);
        } else if (!options?.silent) {
          toastError("Failed to browse directory");
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoadingBrowse(false);
          setLoadingMoreMedia(false);
        }
      }
    },
    [spaceScope, toastError],
  );

  // Hydrate instantly from bounded LRU cache or fetch if missing/dirty
  const prevNavKeyRef = useRef(navKey);

  useEffect(() => {
    if (!activeLibraryId) return;

    const navChanged = prevNavKeyRef.current !== navKey;
    if (navChanged) {
      prevNavKeyRef.current = navKey;
      setSelectedIds(new Set());
      lastSelectedIdRef.current = null;
      setLightboxPhoto(null);
      setLoadMoreError(false);
    }

    const cached = folderBrowseCache.get(currentQueryKey);
    if (cached) {
      setBrowseData(cached.data);
      setLoadingBrowse(false);
      if (cached.dirty) {
        void loadFolder(activeLibraryId, urlPath, {
          silent: true,
          sort: sortOption,
          q: debouncedQuery,
        });
      }
      return;
    }

    if (navChanged) {
      setBrowseData(null);
    }
    void loadFolder(activeLibraryId, urlPath, {
      silent: !navChanged && Boolean(browseDataRef.current),
      sort: sortOption,
      q: debouncedQuery,
    });
  }, [
    activeLibraryId,
    navKey,
    urlPath,
    sortOption,
    debouncedQuery,
    currentQueryKey,
    loadFolder,
  ]);

  // Auto-load next batch when scrolled near the bottom sentinel
  useEffect(() => {
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    if (
      !browseData?.hasMore ||
      !browseData.nextCursor ||
      loadingMoreMedia ||
      loadMoreError
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadFolder(activeLibraryId, urlPath, {
            silent: true,
            cursor: browseData.nextCursor ?? undefined,
            sort: sortOption,
            q: debouncedQuery,
          });
        }
      },
      { rootMargin: "400px 0px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [
    activeLibraryId,
    urlPath,
    sortOption,
    debouncedQuery,
    browseData?.hasMore,
    browseData?.nextCursor,
    loadingMoreMedia,
    loadMoreError,
    loadFolder,
  ]);

  const handleNavigatePath = (nextPath: string) => {
    const nextParams: Record<string, string> = {};
    if (activeLibraryId) nextParams.libraryId = activeLibraryId;
    if (nextPath) nextParams.path = nextPath;
    setSearchParams(nextParams);
  };

  const handleSelectLibrary = (libId: string) => {
    setSearchParams({ libraryId: libId });
  };

  const handleUpLevel = () => {
    const breadcrumbs = browseData?.breadcrumbs || [];
    if (breadcrumbs.length <= 1) return;
    const parent = breadcrumbs[breadcrumbs.length - 2];
    handleNavigatePath(parent?.path || "");
  };

  const visibleFolders = browseData?.folders ?? [];
  const visibleMedia = browseData?.media ?? [];

  // Selection helpers (with Shift+Click range support)
  const applyMediaSelection = (
    id: string,
    shiftKey: boolean,
    explicitToggleOnly = false,
  ) => {
    if (shiftKey && lastSelectedIdRef.current) {
      const startIdx = visibleMedia.findIndex(
        (m) => m.id === lastSelectedIdRef.current,
      );
      const endIdx = visibleMedia.findIndex((m) => m.id === id);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            const item = visibleMedia[i];
            if (item) next.add(item.id);
          }
          return next;
        });
        lastSelectedIdRef.current = id;
        return;
      }
    }

    if (explicitToggleOnly || selectedIds.size > 0) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      lastSelectedIdRef.current = id;
      return;
    }

    const clicked = visibleMedia.find((m) => m.id === id);
    if (clicked) {
      setLightboxPhoto(clicked);
    }
  };

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, []);

  const allVisibleMediaSelected =
    visibleMedia.length > 0 &&
    visibleMedia.every((m) => selectedIds.has(m.id));

  const toggleSelectAllMedia = () => {
    if (visibleMedia.length === 0) return;
    if (allVisibleMediaSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const m of visibleMedia) next.delete(m.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const m of visibleMedia) next.add(m.id);
        return next;
      });
    }
  };

  // Mutate local browseData cleanly & sync across all LRU cached folder snapshots
  const updateBrowseMedia = useCallback(
    (updater: (media: MediaItemRecord[]) => MediaItemRecord[]) => {
      folderBrowseCache.updateAll((entry) => {
        if (!entry.queryKey.startsWith(`${spaceScope}:`)) return entry;
        const nextMedia = updater(entry.data.media);
        if (nextMedia === entry.data.media) return entry;
        const delta = nextMedia.length - entry.data.media.length;
        return {
          ...entry,
          data: {
            ...entry.data,
            media: nextMedia,
            totalMedia: Math.max(0, entry.data.totalMedia + delta),
          },
        };
      });

      setBrowseData((prev) => {
        if (!prev) return prev;
        const nextMedia = updater(prev.media);
        const delta = nextMedia.length - prev.media.length;
        const updated: FolderBrowseResponse = {
          ...prev,
          media: nextMedia,
          totalMedia: Math.max(0, prev.totalMedia + delta),
        };
        folderBrowseCache.set(currentQueryKey, {
          queryKey: currentQueryKey,
          sort: sortOption,
          query: debouncedQuery,
          data: updated,
          dirty: false,
        });
        return updated;
      });
    },
    [currentQueryKey, debouncedQuery, sortOption, spaceScope],
  );

  const removeMediaIds = useCallback(
    (ids: string[]) => {
      const removedSet = new Set(ids);
      updateBrowseMedia((media) => media.filter((m) => !removedSet.has(m.id)));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(id);
        return next;
      });
    },
    [updateBrowseMedia],
  );

  useMediaSseSync({
    activeSpaceId,
    items: browseData?.media ?? [],
    viewMode: "library",
    listenScanEvents: true,
    onPatchItems: (updatedItems) => {
      const byId = new Map(updatedItems.map((item) => [item.id, item]));
      updateBrowseMedia((media) =>
        media.map((m) => byId.get(m.id) ?? m),
      );
    },
    onRemoveIds: (ids) => removeMediaIds(Array.from(ids)),
    onReload: () => {
      folderBrowseCache.updateAll((entry) =>
        entry.queryKey.startsWith(`${spaceScope}:`)
          ? { ...entry, dirty: true }
          : entry,
      );
      if (activeLibraryId) {
        void loadFolder(activeLibraryId, urlPath, {
          silent: true,
          sort: sortOption,
          q: debouncedQuery,
        });
      }
    },
  });

  // Single-item actions
  const handleToggleFavorite = async (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    const nextFav = !item.isFavorite;
    try {
      await api.photos.update(item.id, { isFavorite: nextFav });
      updateBrowseMedia((media) =>
        media.map((m) => (m.id === item.id ? { ...m, isFavorite: nextFav } : m)),
      );
      toastSuccess(nextFav ? "Added to Favorites" : "Removed from Favorites");
    } catch {
      toastError("Failed to update favorite");
    }
  };

  const moveMediaToFolderStatus = async (
    ids: string[],
    destination: "archive" | "trash",
    label?: string,
  ) => {
    try {
      await api.photos.bulkUpdate(
        destination === "archive"
          ? { ids, isArchived: true }
          : { ids, isTrashed: true },
      );
      removeMediaIds(ids);
      const targetName = destination === "archive" ? "Archive" : "Trash";
      toastSuccess(
        ids.length === 1 && label
          ? `Moved "${label}" to ${targetName}`
          : `Moved ${ids.length} items to ${targetName}`,
      );
    } catch {
      toastError(
        destination === "archive"
          ? "Failed to archive file"
          : "Failed to move file to Trash",
      );
    }
  };

  const handleSingleArchive = async (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    await moveMediaToFolderStatus([item.id], "archive", item.filename);
  };

  const handleSingleTrash = async (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    await moveMediaToFolderStatus([item.id], "trash", item.filename);
  };

  const handleOpenFolderContextMenu = (
    folder: FolderSubdirectory,
    e: React.MouseEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, target: { kind: "folder", folder } });
  };

  const handleOpenMediaContextMenu = (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, target: { kind: "media", item } });
  };

  const handleConfirmDeleteFolder = async () => {
    if (!deleteFolderTarget || !activeLibraryId || deletingFolder) return;
    setDeletingFolder(true);
    const isRecursive = deleteFolderTarget.itemCount > 0 || deleteNonMediaPrompt !== null;
    const forceNonMedia = deleteNonMediaPrompt !== null;
    try {
      const res = await api.folders.deleteFolder({
        libraryId: activeLibraryId,
        path: deleteFolderTarget.path,
        recursive: isRecursive,
        deleteNonMedia: forceNonMedia,
      });
      const removedPath = deleteFolderTarget.path;
      const removedName = deleteFolderTarget.name;
      setBrowseData((prev) => {
        if (!prev) return prev;
        const nextFolders = prev.folders.filter((f) => f.path !== removedPath);
        const updated = {
          ...prev,
          folders: nextFolders,
          totalFolders: Math.max(0, nextFolders.length),
        };
        folderBrowseCache.set(currentQueryKey, {
          queryKey: currentQueryKey,
          sort: sortOption,
          query: debouncedQuery,
          data: updated,
          dirty: false,
        });
        return updated;
      });
      setDeleteFolderTarget(null);
      setDeleteNonMediaPrompt(null);
      const removedSuffix =
        res.deletedMediaCount && res.deletedMediaCount > 0
          ? ` (${res.deletedMediaCount} media removed)`
          : "";
      toastSuccess(`Deleted folder "${removedName}"${removedSuffix}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && !forceNonMedia) {
        const details = err.details as
          | { nonMediaFilesCount?: number; sampleFiles?: string[] }
          | undefined;
        if (typeof details?.nonMediaFilesCount === "number") {
          setDeleteNonMediaPrompt({
            count: details.nonMediaFilesCount,
            sampleFiles: details.sampleFiles ?? [],
          });
          return;
        }
      }
      // Also allow retry recursively if an empty check failed because of hidden/unindexed subfolders
      if (
        err instanceof ApiError &&
        err.status === 400 &&
        !isRecursive &&
        err.message.toLowerCase().includes("not empty")
      ) {
        setDeleteNonMediaPrompt({ count: 0, sampleFiles: [] });
        return;
      }
      toastError("Cannot delete folder", getErrorMessage(err));
    } finally {
      setDeletingFolder(false);
    }
  };

  const handleConfirmRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !activeLibraryId || renaming) return;
    const trimmed = renameTarget.value.trim();
    if (!trimmed) return;

    setRenaming(true);
    try {
      if (renameTarget.kind === "file") {
        const res = await api.folders.renameFile({
          libraryId: activeLibraryId,
          mediaId: renameTarget.item.id,
          newFilename: trimmed,
        });
        updateBrowseMedia((media) =>
          media.map((m) => (m.id === res.item.id ? res.item : m)),
        );
        toastSuccess(`Renamed to "${res.item.filename}"`);
      } else {
        const res = await api.folders.renameFolder({
          libraryId: activeLibraryId,
          path: renameTarget.folder.path,
          newName: trimmed,
        });
        toastSuccess(`Renamed folder to "${res.name}"`);
        void loadFolder(activeLibraryId, urlPath, {
          silent: true,
          sort: sortOption,
          q: debouncedQuery,
        });
      }
      setRenameTarget(null);
    } catch (err) {
      toastError("Rename failed", getErrorMessage(err));
    } finally {
      setRenaming(false);
    }
  };

  // Bulk actions
  const allSelectedAreFavorite = useMemo(() => {
    if (selectedIds.size === 0 || !browseData) return false;
    let found = 0;
    for (const item of browseData.media) {
      if (selectedIds.has(item.id)) {
        found++;
        if (!item.isFavorite) return false;
      }
    }
    return found > 0;
  }, [browseData, selectedIds]);

  const {
    bulkBusy,
    handleBulkFavorite,
    handleBulkRate,
    handleBulkArchive,
    handleBulkTrash,
    handleBulkReindexMl,
  } = useMediaBulkActions({
    selectedIds,
    allSelectedAreFavorite,
    onClearSelection: clearSelection,
    onFavoriteUpdated: (ids, isFavorite) =>
      updateBrowseMedia((media) =>
        media.map((m) => (ids.has(m.id) ? { ...m, isFavorite } : m)),
      ),
    onRatingUpdated: (ids, rating) =>
      updateBrowseMedia((media) =>
        media.map((m) => (ids.has(m.id) ? { ...m, rating } : m)),
      ),
    onItemsRemoved: (ids) => removeMediaIds(Array.from(ids)),
  });

  const handleCreateFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !activeLibraryId || mkdirBusy) return;
    setMkdirBusy(true);
    try {
      const created = await api.folders.createFolder({
        libraryId: activeLibraryId,
        parentPath: urlPath,
        name: trimmed,
      });
      setBrowseData((prev) => {
        if (!prev) return prev;
        const nextFolders = [...prev.folders, created].sort((a, b) =>
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          }),
        );
        const updated = {
          ...prev,
          folders: nextFolders,
          totalFolders: nextFolders.length,
        };
        folderBrowseCache.set(currentQueryKey, {
          queryKey: currentQueryKey,
          sort: sortOption,
          query: debouncedQuery,
          data: updated,
          dirty: false,
        });
        return updated;
      });
      setMkdirOpen(false);
      setNewFolderName("");
      toastSuccess(`Created folder "${created.name}"`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Failed to create folder");
    } finally {
      setMkdirBusy(false);
    }
  };

  const startUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0 || !activeLibraryId) return;

      const targetLibId = activeLibraryId;
      const targetSubPath = urlPath;
      const targetKey = `${spaceScope}:${targetLibId}:${targetSubPath}`;

      const entries = fileArray.map((file, idx) => ({
        id: `${Date.now()}-${idx}-${file.name}`,
        file,
      }));

      setUploadItems((prev) => [
        ...prev,
        ...entries.map((entry) => ({
          id: entry.id,
          filename: entry.file.name,
          progress: 0,
          status: "uploading" as const,
        })),
      ]);

      let nextCursor = 0;
      const uploadedRecords: MediaItemRecord[] = [];
      let failCount = 0;

      const worker = async () => {
        while (nextCursor < entries.length) {
          const entry = entries[nextCursor++];
          if (!entry) break;
          try {
            const res = await api.folders.uploadFile({
              libraryId: targetLibId,
              path: targetSubPath,
              file: entry.file,
              onProgress: (loaded, total) => {
                const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
                setUploadItems((prev) =>
                  prev.map((u) =>
                    u.id === entry.id ? { ...u, progress: pct } : u,
                  ),
                );
              },
            });
            uploadedRecords.push(res.item);
            setUploadItems((prev) =>
              prev.map((u) =>
                u.id === entry.id
                  ? { ...u, progress: 100, status: "done", filename: res.finalFilename }
                  : u,
              ),
            );
          } catch (err) {
            failCount++;
            const msg = err instanceof Error ? err.message : "Upload failed";
            setUploadItems((prev) =>
              prev.map((u) =>
                u.id === entry.id ? { ...u, status: "error", error: msg } : u,
              ),
            );
          }
        }
      };

      const concurrency = Math.min(2, entries.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (uploadedRecords.length > 0) {
        toastSuccess(`Uploaded ${uploadedRecords.length} file(s)`);
        if (targetKey === navKey) {
          void loadFolder(targetLibId, targetSubPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
        } else {
          const prefix = `${targetKey}:`;
          folderBrowseCache.updateAll((entry) =>
            entry.queryKey.startsWith(prefix) ? { ...entry, dirty: true } : entry,
          );
        }
      }
      if (failCount > 0) {
        toastError(`${failCount} file(s) failed to upload`);
      }
    },
    [activeLibraryId, spaceScope, urlPath, navKey, sortOption, debouncedQuery, loadFolder, toastSuccess, toastError],
  );

  useEffect(() => {
    const anyModalOpen =
      Boolean(lightboxPhoto) ||
      Boolean(destinationModal) ||
      Boolean(renameTarget) ||
      Boolean(deleteFolderTarget) ||
      mkdirOpen ||
      addToAlbumOpen ||
      tagPersonOpen ||
      bulkMetaModal !== null;

    if (anyModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape" && selectedIds.size > 0) {
        e.preventDefault();
        clearSelection();
        return;
      }

      if (e.key === "F2" && isSpaceOwner && selectedIds.size === 1) {
        const selectedId = Array.from(selectedIds)[0];
        const targetItem = (browseDataRef.current?.media ?? []).find(
          (m) => m.id === selectedId,
        );
        if (targetItem) {
          e.preventDefault();
          setRenameTarget({
            kind: "file",
            item: targetItem,
            value: targetItem.filename,
          });
        }
        return;
      }

      if (e.key === "Delete" && canEditMedia && selectedIds.size > 0) {
        e.preventDefault();
        void handleBulkTrash();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    lightboxPhoto,
    destinationModal,
    renameTarget,
    deleteFolderTarget,
    mkdirOpen,
    addToAlbumOpen,
    tagPersonOpen,
    bulkMetaModal,
    selectedIds,
    isSpaceOwner,
    canEditMedia,
    clearSelection,
    handleBulkTrash,
  ]);

  if (loadingLibs) {
    return (
      <div className="p-6 space-y-4">
        <Skeleton className="h-10 w-full rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (libraries.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen className="h-8 w-8 text-content-muted" />}
        title="No media libraries configured"
        description="Mount or configure a media library in Admin Libraries first to browse your directory structure."
      />
    );
  }

  const breadcrumbs = browseData?.breadcrumbs || [];
  const totalVisible = visibleFolders.length + visibleMedia.length;
  const totalMediaCount = browseData?.totalMedia ?? visibleMedia.length;
  const currentFolderName = breadcrumbs[breadcrumbs.length - 1]?.name || "this folder";

  return (
    <div
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current++;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFiles(false);
        void startUploadFiles(e.dataTransfer.files);
      }}
      className="relative p-4 sm:p-6 pb-28 space-y-4 max-w-[1600px] mx-auto"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,.cr2,.cr3,.nef,.arw,.dng,.rw2,.orf,.pef,.raf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void startUploadFiles(e.target.files);
          }
          e.target.value = "";
        }}
      />

      <FolderDropOverlay visible={isDraggingFiles} folderName={currentFolderName} />

      <FolderExplorerHeader
        breadcrumbs={breadcrumbs}
        libraries={libraries}
        activeLibraryId={activeLibraryId}
        urlPath={urlPath}
        folderCount={visibleFolders.length}
        mediaCount={visibleMedia.length}
        totalMediaCount={totalMediaCount}
        selectedCount={selectedIds.size}
        allVisibleMediaSelected={allVisibleMediaSelected}
        filterText={filterText}
        sortOption={sortOption}
        viewMode={viewMode}
        onUpLevel={handleUpLevel}
        onNavigatePath={handleNavigatePath}
        onSelectLibrary={handleSelectLibrary}
        onToggleSelectAllMedia={toggleSelectAllMedia}
        onOpenNewFolder={() => {
          setNewFolderName("");
          setMkdirOpen(true);
        }}
        onTriggerUpload={() => fileInputRef.current?.click()}
        onFilterTextChange={setFilterText}
        onSortChange={handleSortChange}
        onChangeViewMode={handleChangeViewMode}
      />

      {/* Main Unified File Manager Body */}
      {loadingBrowse && !browseData ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-2xl" />
          ))}
        </div>
      ) : totalVisible === 0 ? (
        debouncedQuery ? (
          <EmptyState
            icon={<Search className="h-8 w-8 text-content-muted" />}
            title="No matching items"
            description={`Nothing in this folder matches "${debouncedQuery}".`}
          />
        ) : (
          <EmptyState
            icon={<FolderOpen className="h-8 w-8 text-content-muted" />}
            title="This folder is empty"
            description="No subdirectories or indexed media files found in this directory."
          />
        )
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 gap-3">
          {visibleFolders.map((folder) => (
            <FolderGridTile
              key={folder.path}
              folder={folder}
              onOpen={() => handleNavigatePath(folder.path)}
              onContextMenu={(e) => handleOpenFolderContextMenu(folder, e)}
            />
          ))}

          {visibleMedia.map((item) => (
            <FolderMediaGridCard
              key={item.id}
              item={item}
              isSelected={selectedIds.has(item.id)}
              hasSelection={selectedIds.size > 0}
              onClick={(e) =>
                applyMediaSelection(item.id, e.shiftKey, e.metaKey || e.ctrlKey)
              }
              onContextMenu={(e) => handleOpenMediaContextMenu(item, e)}
              onSelectToggle={(e) => {
                e.stopPropagation();
                applyMediaSelection(item.id, e.shiftKey, true);
              }}
              onToggleFavorite={(e) => void handleToggleFavorite(item, e)}
            />
          ))}
        </div>
      ) : (
        <FolderListTable
          visibleFolders={visibleFolders}
          visibleMedia={visibleMedia}
          selectedIds={selectedIds}
          allVisibleMediaSelected={allVisibleMediaSelected}
          onNavigatePath={handleNavigatePath}
          onContextMenuFolder={handleOpenFolderContextMenu}
          onContextMenuMedia={handleOpenMediaContextMenu}
          onToggleSelectAllMedia={toggleSelectAllMedia}
          onApplyMediaSelection={applyMediaSelection}
          onToggleFavorite={(item, e) => void handleToggleFavorite(item, e)}
          onMoveItem={(mediaId) =>
            setDestinationModal({ mode: "move-media", mediaIds: [mediaId] })
          }
          onArchiveItem={(item, e) => void handleSingleArchive(item, e)}
          onTrashItem={(item, e) => void handleSingleTrash(item, e)}
        />
      )}

      {browseData?.hasMore && browseData.nextCursor && (
        <div
          ref={loadMoreSentinelRef}
          className="flex justify-center pt-3 pb-1"
        >
          {loadingMoreMedia ? (
            <span className="text-xs text-content-muted">
              Loading more items...
            </span>
          ) : loadMoreError ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                void loadFolder(activeLibraryId, urlPath, {
                  silent: true,
                  cursor: browseData.nextCursor ?? undefined,
                  sort: sortOption,
                  q: debouncedQuery,
                })
              }
            >
              Retry loading more (
              {Math.max(0, totalMediaCount - browseData.media.length)} remaining)
            </Button>
          ) : (
            <span className="text-[11px] text-content-subtle">
              {Math.max(0, totalMediaCount - browseData.media.length)} more remaining
            </span>
          )}
        </div>
      )}

      {/* Floating Bulk Selection Actions Pill */}
      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={visibleMedia.filter((m) => selectedIds.has(m.id))}
        totalLoadedCount={visibleMedia.length}
        mode="library"
        busy={bulkBusy}
        onSelectAll={() => setSelectedIds(new Set(visibleMedia.map((m) => m.id)))}
        onFavorite={() => void handleBulkFavorite()}
        favoriteLabel={allSelectedAreFavorite ? "Unfavorite" : "Favorite"}
        onRate={(rating) => void handleBulkRate(rating)}
        onAddToAlbum={() => setAddToAlbumOpen(true)}
        onTagPerson={() => setTagPersonOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onMove={() =>
          setDestinationModal({
            mode: "move-media",
            mediaIds: Array.from(selectedIds),
          })
        }
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onDownloadZip={() =>
          triggerSelectedZipDownload(
            selectedIds,
            toastError,
            breadcrumbs[breadcrumbs.length - 1]?.name || "folder",
          )
        }
        onArchive={() => void handleBulkArchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={clearSelection}
      />

      {/* Destination Picker Modal (Move / Copy Files / Move Folder) */}
      <MoveToFolderModal
        isOpen={Boolean(destinationModal)}
        mode={destinationModal?.mode ?? "move-media"}
        mediaIds={
          destinationModal && destinationModal.mode !== "move-folder"
            ? destinationModal.mediaIds
            : []
        }
        sourceFolder={
          destinationModal?.mode === "move-folder" ? destinationModal.folder : null
        }
        libraries={libraries}
        currentLibraryId={activeLibraryId}
        currentPath={urlPath}
        onClose={() => setDestinationModal(null)}
        onMoved={(res) => {
          if (res.movedIds.length > 0) {
            removeMediaIds(res.movedIds);
            void loadFolder(activeLibraryId, urlPath, {
              silent: true,
              sort: sortOption,
              q: debouncedQuery,
            });
          }
          clearSelection();
        }}
        onCopied={() => {
          void loadFolder(activeLibraryId, urlPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
          clearSelection();
        }}
        onFolderMoved={() => {
          void loadFolder(activeLibraryId, urlPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
        }}
      />

      <CreateFolderModal
        isOpen={mkdirOpen}
        parentFolderName={breadcrumbs[breadcrumbs.length - 1]?.name || "current directory"}
        folderName={newFolderName}
        busy={mkdirBusy}
        onFolderNameChange={setNewFolderName}
        onClose={() => setMkdirOpen(false)}
        onSubmit={handleCreateFolderSubmit}
      />

      <FolderNameModal
        isOpen={Boolean(renameTarget)}
        title={renameTarget?.kind === "folder" ? "Rename Folder" : "Rename File"}
        description={
          renameTarget?.kind === "folder"
            ? `Rename "${renameTarget.folder.name}" on disk and update all indexed items inside.`
            : `Rename "${renameTarget?.item.filename ?? ""}" while keeping albums, tags, and thumbnails intact.`
        }
        label={renameTarget?.kind === "folder" ? "Folder Name" : "Filename"}
        placeholder={renameTarget?.kind === "folder" ? "Folder name" : "filename.jpg"}
        submitLabel="Rename"
        value={renameTarget?.value ?? ""}
        busy={renaming}
        onChange={(value) =>
          setRenameTarget((prev) => (prev ? { ...prev, value } : prev))
        }
        onClose={() => {
          if (!renaming) setRenameTarget(null);
        }}
        onSubmit={handleConfirmRename}
      />

      <FolderUploadQueuePanel
        items={uploadItems}
        onClear={() => setUploadItems([])}
      />

      {/* Add to Virtual Album Modal */}
      <AddToVirtualAlbumModal
        isOpen={addToAlbumOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setAddToAlbumOpen(false)}
        onAdded={() => clearSelection()}
      />

      {/* Tag People Modal */}
      <TagPersonModal
        isOpen={tagPersonOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setTagPersonOpen(false)}
        onTagged={() => clearSelection()}
      />

      <BulkTagsAndDateModal
        isOpen={bulkMetaModal !== null}
        mode={bulkMetaModal ?? "tags"}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setBulkMetaModal(null)}
        onUpdated={({ mode }) => {
          clearSelection();
          if (mode === "date") {
            void loadFolder(activeLibraryId, urlPath, {
              silent: true,
              sort: sortOption,
              q: debouncedQuery,
            });
          }
        }}
      />

      {/* Context Menu (Dir vs Media File) */}
      <ContextMenu
        isOpen={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        header={
          contextMenu?.target.kind === "folder"
            ? contextMenu.target.folder.name
            : contextMenu?.target.kind === "media"
              ? selectedIds.has(contextMenu.target.item.id) &&
                selectedIds.size > 1
                ? `${selectedIds.size} items selected`
                : contextMenu.target.item.filename
              : undefined
        }
        items={(() => {
          if (!contextMenu) return [] as ContextMenuItem[];
          if (contextMenu.target.kind === "folder") {
            const folder = contextMenu.target.folder;
            return [
              {
                id: "open-folder",
                label: "Open Folder",
                icon: <FolderOpen className="h-3.5 w-3.5" />,
                onSelect: () => handleNavigatePath(folder.path),
              },
              {
                id: "rename-folder",
                label: "Rename Folder",
                icon: <FolderPen className="h-3.5 w-3.5" />,
                disabled: !isSpaceOwner,
                hint: !isSpaceOwner ? "Owner only" : undefined,
                onSelect: () =>
                  setRenameTarget({
                    kind: "folder",
                    folder,
                    value: folder.name,
                  }),
              },
              {
                id: "move-folder",
                label: "Move Folder to...",
                icon: <FolderInput className="h-3.5 w-3.5" />,
                disabled: !isSpaceOwner,
                hint: !isSpaceOwner ? "Owner only" : undefined,
                onSelect: () =>
                  setDestinationModal({ mode: "move-folder", folder }),
              },
              {
                id: "download-folder-zip",
                label: "Download ZIP",
                icon: <Download className="h-3.5 w-3.5" />,
                onSelect: () => {
                  const url = api.folders.getDownloadZipUrl(
                    activeLibraryId,
                    folder.path,
                  );
                  window.open(url, "_blank", "noopener,noreferrer");
                },
              },
              {
                id: "delete-folder",
                label: "Delete Folder",
                icon: <Trash2 className="h-3.5 w-3.5" />,
                variant: "danger",
                disabled: !isSpaceOwner,
                hint: !isSpaceOwner
                  ? "Owner only"
                  : folder.itemCount > 0
                    ? `${folder.itemCount} items`
                    : undefined,
                onSelect: () => {
                  setDeleteNonMediaPrompt(null);
                  setDeleteFolderTarget(folder);
                },
              },
            ];
          }

          const mediaItem = contextMenu.target.item;
          const targetIds =
            selectedIds.has(mediaItem.id) && selectedIds.size > 1
              ? Array.from(selectedIds)
              : [mediaItem.id];
          const countSuffix =
            targetIds.length > 1 ? ` (${targetIds.length})` : "";

          return [
            {
              id: "rename-media",
              label: "Rename File",
              icon: <Pencil className="h-3.5 w-3.5" />,
              disabled: !isSpaceOwner || targetIds.length > 1,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                setRenameTarget({
                  kind: "file",
                  item: mediaItem,
                  value: mediaItem.filename,
                }),
            },
            {
              id: "move-media",
              label: `Move to Folder...${countSuffix}`,
              icon: <FolderInput className="h-3.5 w-3.5" />,
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                setDestinationModal({ mode: "move-media", mediaIds: targetIds }),
            },
            {
              id: "copy-media",
              label: `Copy to Folder...${countSuffix}`,
              icon: <Copy className="h-3.5 w-3.5" />,
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                setDestinationModal({ mode: "copy-media", mediaIds: targetIds }),
            },
            {
              id: "archive-media",
              label: `Archive${countSuffix}`,
              icon: <Archive className="h-3.5 w-3.5" />,
              disabled: !canEditMedia,
              hint: !canEditMedia ? "Editor+" : undefined,
              onSelect: () =>
                void moveMediaToFolderStatus(
                  targetIds,
                  "archive",
                  mediaItem.filename,
                ),
            },
            {
              id: "trash-media",
              label: `Move to Trash${countSuffix}`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              variant: "danger",
              disabled: !canEditMedia,
              hint: !canEditMedia ? "Editor+" : undefined,
              onSelect: () =>
                void moveMediaToFolderStatus(
                  targetIds,
                  "trash",
                  mediaItem.filename,
                ),
            },
          ];
        })()}
        onClose={() => setContextMenu(null)}
      />

      {/* Delete Folder Confirm Dialog (supports recursive & non-media confirmation) */}
      <ConfirmDialog
        isOpen={Boolean(deleteFolderTarget)}
        onClose={() => {
          if (!deletingFolder) {
            setDeleteFolderTarget(null);
            setDeleteNonMediaPrompt(null);
          }
        }}
        onConfirm={() => void handleConfirmDeleteFolder()}
        title={
          deleteNonMediaPrompt
            ? "Delete Folder Including Non-Media Files?"
            : deleteFolderTarget && deleteFolderTarget.itemCount > 0
              ? `Permanently Delete "${deleteFolderTarget.name}"?`
              : "Delete Empty Folder?"
        }
        description={
          deleteNonMediaPrompt
            ? deleteNonMediaPrompt.count > 0
              ? `Folder "${deleteFolderTarget?.name ?? ""}" contains ${deleteNonMediaPrompt.count} non-media file(s)${deleteNonMediaPrompt.sampleFiles.length > 0 ? ` (e.g. ${deleteNonMediaPrompt.sampleFiles.join(", ")})` : ""}. Confirm to permanently delete the entire folder and everything inside from disk.`
              : `Folder "${deleteFolderTarget?.name ?? ""}" still contains nested subfolders or hidden files. Confirm to permanently delete the entire directory tree from disk.`
            : deleteFolderTarget && deleteFolderTarget.itemCount > 0
              ? `This will permanently delete "${deleteFolderTarget.name}" and all ${deleteFolderTarget.itemCount} media item(s) inside it from disk. This action cannot be undone.`
              : `Remove empty folder "${deleteFolderTarget?.name ?? ""}" from disk?`
        }
        confirmLabel={
          deleteNonMediaPrompt
            ? "Delete Everything Permanently"
            : deleteFolderTarget && deleteFolderTarget.itemCount > 0
              ? "Delete Permanently"
              : "Delete Folder"
        }
        isDestructive
        isLoading={deletingFolder}
      />

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={visibleMedia}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            updateBrowseMedia((media) =>
              media.map((m) => (m.id === updated.id ? updated : m)),
            );
            setLightboxPhoto(updated);
          }}
          onPhotoCreated={(created) => {
            updateBrowseMedia((media) =>
              media.some((m) => m.id === created.id)
                ? media
                : [created, ...media],
            );
          }}
          onPhotoRemoved={(removedId) => {
            removeMediaIds([removedId]);
            setLightboxPhoto(null);
          }}
        />
      )}
    </div>
  );
};
