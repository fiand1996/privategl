import {
  FolderBrowseResponse,
  FolderSortOption,
  FolderSubdirectory,
  LibraryRecord,
  MediaItemRecord,
  SpaceRole,
} from "@repo/contracts";
import {
  Copy,
  Download,
  Eye,
  FolderInput,
  FolderOpen,
  FolderPen,
  Pencil,
  Search,
  Sparkles,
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
import { getErrorMessage } from "../../common/lib/errors";
import { useSpace } from "../../context/SpaceContext";
import { useMediaSseSync } from "../photos/hooks/useMediaSseSync";
import { LightboxModal } from "../photos/LightboxModal";
import { FolderExplorerHeader } from "./components/FolderExplorerHeader";
import { FolderGridTile, FolderMediaGridCard } from "./components/FolderGridCards";
import {
  type FolderEntryKey,
  FolderListTable,
} from "./components/FolderListTable";
import { FolderOrganizeModal } from "./components/FolderOrganizeModal";
import { FolderSelectionBar } from "./components/FolderSelectionBar";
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
  const canUpload =
    !activeSpace ||
    activeSpace.role === SpaceRole.OWNER ||
    activeSpace.role === SpaceRole.EDITOR;

  const markSpaceFoldersCacheDirty = useCallback(() => {
    folderBrowseCache.updateAll((entry) =>
      entry.queryKey.startsWith(`${spaceScope}:`)
        ? { ...entry, dirty: true }
        : entry,
    );
  }, [spaceScope]);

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

  // Unified File Manager Selection & Operations State
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const lastSelectedKeyRef = useRef<FolderEntryKey | null>(null);
  const [destinationModal, setDestinationModal] = useState<{
    mode: DestinationPickerMode;
    folderPaths: string[];
    mediaIds: string[];
  } | null>(null);
  const [organizeTarget, setOrganizeTarget] = useState<{
    folderPaths: string[];
    mediaIds: string[];
  } | null>(null);

  // Create, Rename & Batch Delete State
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [mkdirBusy, setMkdirBusy] = useState(false);
  const [renameTarget, setRenameTarget] = useState<
    | { kind: "folder"; folder: FolderSubdirectory; value: string }
    | { kind: "file"; item: MediaItemRecord; value: string }
    | null
  >(null);
  const [renaming, setRenaming] = useState(false);
  const [deleteEntriesTarget, setDeleteEntriesTarget] = useState<{
    folderPaths: string[];
    folderNames: string[];
    mediaIds: string[];
    containedItemsCount: number;
  } | null>(null);
  const [deleteNonMediaPrompt, setDeleteNonMediaPrompt] = useState<{
    count: number;
    sampleFiles: string[];
  } | null>(null);
  const [deletingEntries, setDeletingEntries] = useState(false);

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
      setSelectedKeys(new Set());
      lastSelectedKeyRef.current = null;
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

  const visibleEntries = useMemo(
    () => [
      ...visibleFolders.map((folder) => ({
        key: `folder:${folder.path}` as FolderEntryKey,
        kind: "folder" as const,
        folder,
      })),
      ...visibleMedia.map((item) => ({
        key: `media:${item.id}` as FolderEntryKey,
        kind: "media" as const,
        item,
      })),
    ],
    [visibleFolders, visibleMedia],
  );

  const selectedFolderPaths = useMemo(() => {
    const out: string[] = [];
    for (const key of selectedKeys) {
      if (key.startsWith("folder:")) out.push(key.slice(7));
    }
    return out;
  }, [selectedKeys]);

  const selectedMediaIds = useMemo(() => {
    const out: string[] = [];
    for (const key of selectedKeys) {
      if (key.startsWith("media:")) out.push(key.slice(6));
    }
    return out;
  }, [selectedKeys]);

  const clearSelection = useCallback(() => {
    setSelectedKeys(new Set());
    lastSelectedKeyRef.current = null;
  }, []);

  const allVisibleSelected =
    visibleEntries.length > 0 &&
    visibleEntries.every((entry) => selectedKeys.has(entry.key));

  const toggleSelectAllEntries = useCallback(() => {
    if (visibleEntries.length === 0) return;
    if (allVisibleSelected) {
      clearSelection();
    } else {
      setSelectedKeys(new Set(visibleEntries.map((entry) => entry.key)));
      lastSelectedKeyRef.current =
        visibleEntries[visibleEntries.length - 1]?.key ?? null;
    }
  }, [visibleEntries, allVisibleSelected, clearSelection]);

  // Unified File Manager Selection (supports Shift+Click seamlessly across folders and files)
  const applyEntrySelection = (
    key: FolderEntryKey,
    shiftKey: boolean,
    explicitToggleOnly = false,
  ) => {
    if (shiftKey && lastSelectedKeyRef.current) {
      const startIdx = visibleEntries.findIndex(
        (e) => e.key === lastSelectedKeyRef.current,
      );
      const endIdx = visibleEntries.findIndex((e) => e.key === key);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            const entry = visibleEntries[i];
            if (entry) next.add(entry.key);
          }
          return next;
        });
        lastSelectedKeyRef.current = key;
        return;
      }
    }

    if (explicitToggleOnly || selectedKeys.size > 0) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      lastSelectedKeyRef.current = key;
      return;
    }

    if (key.startsWith("folder:")) {
      handleNavigatePath(key.slice(7));
      return;
    }

    const mediaId = key.slice(6);
    const clicked = visibleMedia.find((m) => m.id === mediaId);
    if (clicked) {
      setLightboxPhoto(clicked);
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
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const id of ids) next.delete(`media:${id}`);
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

  const openDeleteConfirmation = useCallback(
    (folderPaths: string[], mediaIds: string[]) => {
      const folderByPath = new Map(visibleFolders.map((f) => [f.path, f]));
      const folderNames = folderPaths.map(
        (fp) => folderByPath.get(fp)?.name ?? fp.split("/").pop() ?? fp,
      );
      const containedItemsCount = folderPaths.reduce(
        (sum, fp) => sum + (folderByPath.get(fp)?.itemCount ?? 0),
        0,
      );
      setDeleteNonMediaPrompt(null);
      setDeleteEntriesTarget({
        folderPaths,
        folderNames,
        mediaIds,
        containedItemsCount,
      });
    },
    [visibleFolders],
  );

  const handleConfirmDeleteEntries = async () => {
    if (!deleteEntriesTarget || !activeLibraryId || deletingEntries) return;
    setDeletingEntries(true);
    const forceNonMedia = deleteNonMediaPrompt !== null;
    try {
      const res = await api.folders.deleteEntries({
        libraryId: activeLibraryId,
        folderPaths: deleteEntriesTarget.folderPaths,
        mediaIds: deleteEntriesTarget.mediaIds,
        deleteNonMedia: forceNonMedia,
      });

      const deletedFoldersSet = new Set(res.deletedFolderPaths);
      const deletedMediaSet = new Set(res.deletedMediaIds);
      const currentSnapshot = browseDataRef.current;
      const remainingLoadedMediaCount = currentSnapshot
        ? currentSnapshot.media.filter((m) => !deletedMediaSet.has(m.id)).length
        : 0;
      const shouldReloadFirstPage = Boolean(
        currentSnapshot?.hasMore && remainingLoadedMediaCount === 0,
      );

      markSpaceFoldersCacheDirty();
      clearSelection();
      setDeleteEntriesTarget(null);
      setDeleteNonMediaPrompt(null);

      if (shouldReloadFirstPage) {
        await loadFolder(activeLibraryId, urlPath, {
          silent: true,
          sort: sortOption,
          q: debouncedQuery,
        });
      } else {
        setBrowseData((prev) => {
          if (!prev) return prev;
          const nextFolders = prev.folders.filter((f) => !deletedFoldersSet.has(f.path));
          const nextMedia = prev.media.filter((m) => !deletedMediaSet.has(m.id));
          const updated: FolderBrowseResponse = {
            ...prev,
            folders: nextFolders,
            media: nextMedia,
            totalFolders: Math.max(0, nextFolders.length),
            totalMedia: Math.max(0, prev.totalMedia - (prev.media.length - nextMedia.length)),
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
      }

      const parts: string[] = [];
      if (res.deletedFoldersCount > 0) {
        parts.push(`${res.deletedFoldersCount} folder(s)`);
      }
      if (res.deletedMediaCount > 0) {
        parts.push(`${res.deletedMediaCount} file(s)`);
      }
      toastSuccess(`Deleted ${parts.join(" & ") || "selected items"}`);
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
      toastError("Delete failed", getErrorMessage(err));
    } finally {
      setDeletingEntries(false);
    }
  };

  const openRenameForSingleSelection = useCallback(() => {
    if (selectedKeys.size !== 1) return;
    const onlyKey = Array.from(selectedKeys)[0];
    if (!onlyKey) return;
    if (onlyKey.startsWith("folder:")) {
      const targetFolder = visibleFolders.find((f) => f.path === onlyKey.slice(7));
      if (targetFolder) {
        setRenameTarget({
          kind: "folder",
          folder: targetFolder,
          value: targetFolder.name,
        });
      }
      return;
    }
    const targetMedia = visibleMedia.find((m) => m.id === onlyKey.slice(6));
    if (targetMedia) {
      setRenameTarget({
        kind: "file",
        item: targetMedia,
        value: targetMedia.filename,
      });
    }
  }, [selectedKeys, visibleFolders, visibleMedia]);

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
        markSpaceFoldersCacheDirty();
        clearSelection();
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

  const triggerDownloadZip = useCallback(
    (folderPaths: string[], mediaIds: string[], archiveName?: string) => {
      if (!activeLibraryId) return;
      try {
        api.folders.downloadEntriesZip({
          libraryId: activeLibraryId,
          folderPaths,
          mediaIds,
          archiveName,
        });
      } catch (err) {
        toastError(err instanceof Error ? err.message : "Failed to start ZIP download");
      }
    },
    [activeLibraryId, toastError],
  );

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
      markSpaceFoldersCacheDirty();
      setBrowseData((prev) => {
        if (!prev) return prev;
        const matchesFilter =
          !debouncedQuery ||
          created.name.toLowerCase().includes(debouncedQuery.toLowerCase());
        if (!matchesFilter) return prev;
        const nextFolders = [...prev.folders, created].sort((a, b) =>
          sortOption === FolderSortOption.NAME_DESC
            ? b.name.localeCompare(a.name, undefined, {
                numeric: true,
                sensitivity: "base",
              })
            : a.name.localeCompare(b.name, undefined, {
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
        markSpaceFoldersCacheDirty();
        if (targetKey === navKey) {
          void loadFolder(targetLibId, targetSubPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
        }
      }
      if (failCount > 0) {
        toastError(`${failCount} file(s) failed to upload`);
      }
    },
    [activeLibraryId, spaceScope, urlPath, navKey, sortOption, debouncedQuery, loadFolder, markSpaceFoldersCacheDirty, toastSuccess, toastError],
  );

  useEffect(() => {
    const anyModalOpen =
      Boolean(lightboxPhoto) ||
      Boolean(destinationModal) ||
      Boolean(organizeTarget) ||
      Boolean(renameTarget) ||
      Boolean(deleteEntriesTarget) ||
      mkdirOpen;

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

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        if (visibleEntries.length > 0) {
          e.preventDefault();
          setSelectedKeys(new Set(visibleEntries.map((entry) => entry.key)));
          lastSelectedKeyRef.current =
            visibleEntries[visibleEntries.length - 1]?.key ?? null;
        }
        return;
      }

      if (e.key === "Escape" && selectedKeys.size > 0) {
        e.preventDefault();
        clearSelection();
        return;
      }

      if (e.key === "F2" && isSpaceOwner && selectedKeys.size === 1) {
        e.preventDefault();
        openRenameForSingleSelection();
        return;
      }

      if (e.key === "Delete" && isSpaceOwner && selectedKeys.size > 0) {
        e.preventDefault();
        openDeleteConfirmation(selectedFolderPaths, selectedMediaIds);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    lightboxPhoto,
    destinationModal,
    organizeTarget,
    renameTarget,
    deleteEntriesTarget,
    mkdirOpen,
    visibleEntries,
    selectedKeys,
    selectedFolderPaths,
    selectedMediaIds,
    isSpaceOwner,
    clearSelection,
    openRenameForSingleSelection,
    openDeleteConfirmation,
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
        if (!canUpload || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current++;
        setIsDraggingFiles(true);
      }}
      onDragOver={(e) => {
        if (!canUpload || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!canUpload || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        if (!canUpload || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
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
        selectedCount={selectedKeys.size}
        allVisibleSelected={allVisibleSelected}
        canCreateFolder={isSpaceOwner}
        canUpload={canUpload}
        filterText={filterText}
        sortOption={sortOption}
        viewMode={viewMode}
        onUpLevel={handleUpLevel}
        onNavigatePath={handleNavigatePath}
        onSelectLibrary={handleSelectLibrary}
        onToggleSelectAll={toggleSelectAllEntries}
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
          {visibleFolders.map((folder) => {
            const entryKey: FolderEntryKey = `folder:${folder.path}`;
            return (
              <FolderGridTile
                key={folder.path}
                folder={folder}
                isSelected={selectedKeys.has(entryKey)}
                hasSelection={selectedKeys.size > 0}
                onClick={(e) =>
                  applyEntrySelection(entryKey, e.shiftKey, e.metaKey || e.ctrlKey)
                }
                onContextMenu={(e) => handleOpenFolderContextMenu(folder, e)}
                onSelectToggle={(e) => {
                  e.stopPropagation();
                  applyEntrySelection(entryKey, e.shiftKey, true);
                }}
                onOpenMenu={(e) => handleOpenFolderContextMenu(folder, e)}
              />
            );
          })}

          {visibleMedia.map((item) => {
            const entryKey: FolderEntryKey = `media:${item.id}`;
            return (
              <FolderMediaGridCard
                key={item.id}
                item={item}
                isSelected={selectedKeys.has(entryKey)}
                hasSelection={selectedKeys.size > 0}
                onClick={(e) =>
                  applyEntrySelection(entryKey, e.shiftKey, e.metaKey || e.ctrlKey)
                }
                onContextMenu={(e) => handleOpenMediaContextMenu(item, e)}
                onSelectToggle={(e) => {
                  e.stopPropagation();
                  applyEntrySelection(entryKey, e.shiftKey, true);
                }}
                onOpenMenu={(e) => handleOpenMediaContextMenu(item, e)}
              />
            );
          })}
        </div>
      ) : (
        <FolderListTable
          visibleFolders={visibleFolders}
          visibleMedia={visibleMedia}
          selectedKeys={selectedKeys}
          allVisibleSelected={allVisibleSelected}
          onSelectEntry={applyEntrySelection}
          onToggleSelectAll={toggleSelectAllEntries}
          onContextMenuFolder={handleOpenFolderContextMenu}
          onContextMenuMedia={handleOpenMediaContextMenu}
          onOpenFolderMenu={handleOpenFolderContextMenu}
          onOpenMediaMenu={handleOpenMediaContextMenu}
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

      {/* Floating File Manager Selection Bar */}
      <FolderSelectionBar
        selectedFoldersCount={selectedFolderPaths.length}
        selectedMediaCount={selectedMediaIds.length}
        totalLoadedEntriesCount={visibleEntries.length}
        spaceRole={activeSpace?.role}
        busy={deletingEntries}
        onSelectAll={() => {
          setSelectedKeys(new Set(visibleEntries.map((entry) => entry.key)));
          lastSelectedKeyRef.current =
            visibleEntries[visibleEntries.length - 1]?.key ?? null;
        }}
        onOrganize={() =>
          setOrganizeTarget({
            folderPaths: selectedFolderPaths,
            mediaIds: selectedMediaIds,
          })
        }
        onRename={openRenameForSingleSelection}
        onMove={() =>
          setDestinationModal({
            mode: "move",
            folderPaths: selectedFolderPaths,
            mediaIds: selectedMediaIds,
          })
        }
        onCopy={() =>
          setDestinationModal({
            mode: "copy",
            folderPaths: selectedFolderPaths,
            mediaIds: selectedMediaIds,
          })
        }
        onDownloadZip={() =>
          triggerDownloadZip(
            selectedFolderPaths,
            selectedMediaIds,
            breadcrumbs[breadcrumbs.length - 1]?.name || "files",
          )
        }
        onDelete={() =>
          openDeleteConfirmation(selectedFolderPaths, selectedMediaIds)
        }
        onDeselect={clearSelection}
      />

      {/* Recursive Folder + File Organize Metadata Modal */}
      <FolderOrganizeModal
        isOpen={Boolean(organizeTarget)}
        libraryId={activeLibraryId}
        folderPaths={organizeTarget?.folderPaths ?? []}
        mediaIds={organizeTarget?.mediaIds ?? []}
        onClose={() => setOrganizeTarget(null)}
        onUpdated={() => {
          markSpaceFoldersCacheDirty();
          clearSelection();
          void loadFolder(activeLibraryId, urlPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
        }}
      />

      {/* Unified Destination Picker Modal (Batch Move / Copy) */}
      <MoveToFolderModal
        isOpen={Boolean(destinationModal)}
        mode={destinationModal?.mode ?? "move"}
        folderPaths={destinationModal?.folderPaths ?? []}
        mediaIds={destinationModal?.mediaIds ?? []}
        libraries={libraries}
        currentLibraryId={activeLibraryId}
        currentPath={urlPath}
        onClose={() => setDestinationModal(null)}
        onFolderCreated={() => {
          markSpaceFoldersCacheDirty();
          void loadFolder(activeLibraryId, urlPath, {
            silent: true,
            sort: sortOption,
            q: debouncedQuery,
          });
        }}
        onCompleted={() => {
          markSpaceFoldersCacheDirty();
          clearSelection();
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
            : `Rename "${renameTarget?.item.filename ?? ""}" on disk and update its index metadata.`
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

      {/* Context Menu (Unified for Folders & Media Files) */}
      <ContextMenu
        isOpen={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        header={(() => {
          if (!contextMenu) return undefined;
          const targetKey: FolderEntryKey =
            contextMenu.target.kind === "folder"
              ? `folder:${contextMenu.target.folder.path}`
              : `media:${contextMenu.target.item.id}`;
          if (selectedKeys.has(targetKey) && selectedKeys.size > 1) {
            return `${selectedKeys.size} items selected`;
          }
          return contextMenu.target.kind === "folder"
            ? contextMenu.target.folder.name
            : contextMenu.target.item.filename;
        })()}
        items={(() => {
          if (!contextMenu) return [] as ContextMenuItem[];
          const targetKey: FolderEntryKey =
            contextMenu.target.kind === "folder"
              ? `folder:${contextMenu.target.folder.path}`
              : `media:${contextMenu.target.item.id}`;
          const useSelection = selectedKeys.has(targetKey) && selectedKeys.size > 1;

          const actionFolderPaths = useSelection
            ? selectedFolderPaths
            : contextMenu.target.kind === "folder"
              ? [contextMenu.target.folder.path]
              : [];
          const actionMediaIds = useSelection
            ? selectedMediaIds
            : contextMenu.target.kind === "media"
              ? [contextMenu.target.item.id]
              : [];

          const totalActionItems = actionFolderPaths.length + actionMediaIds.length;
          const countSuffix = totalActionItems > 1 ? ` (${totalActionItems})` : "";

          const items: ContextMenuItem[] = [];
          if (!useSelection) {
            if (contextMenu.target.kind === "folder") {
              const targetFolder = contextMenu.target.folder;
              items.push({
                id: "open-folder",
                label: "Open Folder",
                icon: <FolderOpen className="h-3.5 w-3.5" />,
                onSelect: () => handleNavigatePath(targetFolder.path),
              });
            } else {
              const targetFile = contextMenu.target.item;
              items.push({
                id: "preview-file",
                label: "Preview",
                icon: <Eye className="h-3.5 w-3.5" />,
                onSelect: () => setLightboxPhoto(targetFile),
              });
            }
          }

          if (totalActionItems === 1) {
            items.push({
              id: "rename-entry",
              label:
                actionFolderPaths.length === 1 && actionMediaIds.length === 0
                  ? "Rename Folder"
                  : "Rename File",
              icon:
                actionFolderPaths.length === 1 && actionMediaIds.length === 0 ? (
                  <FolderPen className="h-3.5 w-3.5" />
                ) : (
                  <Pencil className="h-3.5 w-3.5" />
                ),
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () => {
                if (contextMenu.target.kind === "folder") {
                  setRenameTarget({
                    kind: "folder",
                    folder: contextMenu.target.folder,
                    value: contextMenu.target.folder.name,
                  });
                } else {
                  setRenameTarget({
                    kind: "file",
                    item: contextMenu.target.item,
                    value: contextMenu.target.item.filename,
                  });
                }
              },
            });
          }

          items.push(
            {
              id: "organize-entries",
              label: `Organize...${countSuffix}`,
              icon: <Sparkles className="h-3.5 w-3.5" />,
              disabled: !canUpload,
              hint: !canUpload ? "Editor only" : undefined,
              onSelect: () =>
                setOrganizeTarget({
                  folderPaths: actionFolderPaths,
                  mediaIds: actionMediaIds,
                }),
            },
            {
              id: "move-entries",
              label: `Move to...${countSuffix}`,
              icon: <FolderInput className="h-3.5 w-3.5" />,
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                setDestinationModal({
                  mode: "move",
                  folderPaths: actionFolderPaths,
                  mediaIds: actionMediaIds,
                }),
            },
            {
              id: "copy-entries",
              label: `Copy to...${countSuffix}`,
              icon: <Copy className="h-3.5 w-3.5" />,
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                setDestinationModal({
                  mode: "copy",
                  folderPaths: actionFolderPaths,
                  mediaIds: actionMediaIds,
                }),
            },
            {
              id: "download-zip",
              label: `Download ZIP${countSuffix}`,
              icon: <Download className="h-3.5 w-3.5" />,
              onSelect: () =>
                triggerDownloadZip(
                  actionFolderPaths,
                  actionMediaIds,
                  !useSelection
                    ? contextMenu.target.kind === "folder"
                      ? contextMenu.target.folder.name
                      : contextMenu.target.item.filename
                    : breadcrumbs[breadcrumbs.length - 1]?.name || "files",
                ),
            },
            {
              id: "delete-entries",
              label: `Delete Permanently${countSuffix}`,
              icon: <Trash2 className="h-3.5 w-3.5" />,
              variant: "danger",
              disabled: !isSpaceOwner,
              hint: !isSpaceOwner ? "Owner only" : undefined,
              onSelect: () =>
                openDeleteConfirmation(actionFolderPaths, actionMediaIds),
            },
          );

          return items;
        })()}
        onClose={() => setContextMenu(null)}
      />

      {/* Unified Permanent Delete Confirm Dialog (Batch Folders & Media) */}
      <ConfirmDialog
        isOpen={Boolean(deleteEntriesTarget)}
        onClose={() => {
          if (!deletingEntries) {
            setDeleteEntriesTarget(null);
            setDeleteNonMediaPrompt(null);
          }
        }}
        onConfirm={() => void handleConfirmDeleteEntries()}
        title={
          deleteNonMediaPrompt
            ? "Delete Including Non-Media Files?"
            : "Permanently Delete Selected Items?"
        }
        description={(() => {
          if (!deleteEntriesTarget) return "";
          if (deleteNonMediaPrompt) {
            return `Selected folder(s) contain ${deleteNonMediaPrompt.count} non-media file(s)${
              deleteNonMediaPrompt.sampleFiles.length > 0
                ? ` (e.g. ${deleteNonMediaPrompt.sampleFiles.join(", ")})`
                : ""
            }. Confirm to permanently remove everything from disk.`;
          }
          const parts: string[] = [];
          if (deleteEntriesTarget.folderPaths.length > 0) {
            const label =
              deleteEntriesTarget.folderPaths.length === 1
                ? `"${deleteEntriesTarget.folderNames[0]}"`
                : `${deleteEntriesTarget.folderPaths.length} folders`;
            parts.push(
              deleteEntriesTarget.containedItemsCount > 0
                ? `${label} (including all subfolders and ${deleteEntriesTarget.containedItemsCount}+ indexed item(s))`
                : `${label} (including any subfolders and files inside)`,
            );
          }
          if (deleteEntriesTarget.mediaIds.length > 0) {
            parts.push(`${deleteEntriesTarget.mediaIds.length} standalone file(s)`);
          }
          return `This will permanently delete ${parts.join(" and ")} from disk. This action cannot be undone.`;
        })()}
        confirmLabel={
          deleteNonMediaPrompt ? "Delete Everything Permanently" : "Delete Permanently"
        }
        isDestructive
        isLoading={deletingEntries}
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
            markSpaceFoldersCacheDirty();
            updateBrowseMedia((media) =>
              media.some((m) => m.id === created.id)
                ? media
                : [created, ...media],
            );
          }}
          onPhotoRemoved={(removedId) => {
            markSpaceFoldersCacheDirty();
            removeMediaIds([removedId]);
            setLightboxPhoto(null);
          }}
        />
      )}
    </div>
  );
};
