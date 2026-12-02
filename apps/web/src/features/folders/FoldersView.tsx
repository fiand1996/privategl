import {
  FolderBrowseResponse,
  FolderSortOption,
  LibraryRecord,
  MediaItemRecord,
} from "@repo/contracts";
import { FolderOpen, Search } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../../common/components/ui/Button";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { api } from "../../common/lib/api-client";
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
  FolderUploadQueuePanel,
} from "./components/FolderUploadPanel";
import { MoveToFolderModal } from "./components/MoveToFolderModal";
import {
  FOLDER_VIEW_MODE_STORAGE_KEY,
  FolderUploadQueueItem,
  FolderViewMode,
  FoldersViewCache,
  getInitialFolderViewMode,
} from "./utils/folderFormatters";

export const FoldersView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { error: toastError, success: toastSuccess } = useToast();

  const urlLibId = searchParams.get("libraryId") || "";
  const urlPath = searchParams.get("path") || "";

  const [libraries, setLibraries] = useState<LibraryRecord[]>([]);
  const activeLibraryId = urlLibId || libraries[0]?.id || "";
  const navKey = `${activeLibraryId}:${urlPath}`;

  const {
    state: restoredState,
    setState: setRestoredState,
    isRestored,
  } = useViewRestoration<FoldersViewCache | null>(null);

  const restoredStateRef = useRef(restoredState);
  restoredStateRef.current = restoredState;

  const canRestoreCurrentNav = Boolean(
    isRestored &&
      restoredState &&
      restoredState.queryKey.startsWith(`${navKey}:`),
  );

  // File Manager toolbar state (server-backed sort + debounced search)
  const [viewMode, setViewMode] = useState<FolderViewMode>(getInitialFolderViewMode);
  const [sortOption, setSortOption] = useState<FolderSortOption>(() =>
    canRestoreCurrentNav && restoredState?.sort
      ? restoredState.sort
      : FolderSortOption.NAME_ASC,
  );
  const [filterText, setFilterText] = useState(() =>
    canRestoreCurrentNav && restoredState?.query ? restoredState.query : "",
  );
  const [debouncedQuery, setDebouncedQuery] = useState(() =>
    canRestoreCurrentNav && restoredState?.query ? restoredState.query : "",
  );

  const currentQueryKey = `${navKey}:${sortOption}:${debouncedQuery}`;
  const hasMatchingCache =
    isRestored && restoredState?.queryKey === currentQueryKey;

  const [browseData, setBrowseData] = useState<FolderBrowseResponse | null>(
    () => (hasMatchingCache && restoredState ? restoredState.data : null),
  );
  const browseDataRef = useRef<FolderBrowseResponse | null>(browseData);
  browseDataRef.current = browseData;
  usePageTitle(
    browseData?.breadcrumbs?.length
      ? browseData.breadcrumbs[browseData.breadcrumbs.length - 1]?.name || null
      : null,
  );

  const [loadingLibs, setLoadingLibs] = useState(true);
  const [loadingBrowse, setLoadingBrowse] = useState(!hasMatchingCache);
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
  const [moveTargetIds, setMoveTargetIds] = useState<string[] | null>(null);

  // Create Folder Modal
  const [mkdirOpen, setMkdirOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [mkdirBusy, setMkdirBusy] = useState(false);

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

  // Load libraries once
  useEffect(() => {
    let mounted = true;
    api.libraries
      .list()
      .then((libs) => {
        if (mounted) {
          setLibraries(libs);
        }
      })
      .catch(() => {
        if (mounted) toastError("Failed to load libraries");
      })
      .finally(() => {
        if (mounted) setLoadingLibs(false);
      });
    return () => {
      mounted = false;
    };
  }, [toastError]);

  useEffect(() => {
    const trimmed = filterText.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filterText]);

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

        const queryKey = `${libId}:${path}:${activeSort}:${activeQ}`;
        if (cursor) {
          setBrowseData((prev) => {
            if (!prev) {
              setRestoredState({
                queryKey,
                sort: activeSort,
                query: activeQ,
                data: res,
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
            setRestoredState({
              queryKey,
              sort: activeSort,
              query: activeQ,
              data: updated,
            });
            return updated;
          });
        } else {
          setBrowseData(res);
          setRestoredState({
            queryKey,
            sort: activeSort,
            query: activeQ,
            data: res,
          });
        }
      } catch {
        if (seq !== requestSeqRef.current) return;
        if (cursor) {
          setLoadMoreError(true);
        } else {
          toastError("Failed to browse directory");
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoadingBrowse(false);
          setLoadingMoreMedia(false);
        }
      }
    },
    [setRestoredState, toastError],
  );

  // Sync browseData when activeLibraryId, urlPath, sortOption, or debouncedQuery changes
  const fetchedKeyRef = useRef<string | null>(
    hasMatchingCache ? currentQueryKey : null,
  );
  const prevNavKeyRef = useRef(navKey);

  useEffect(() => {
    if (!activeLibraryId) return;

    const navChanged = prevNavKeyRef.current !== navKey;
    if (navChanged) {
      prevNavKeyRef.current = navKey;
      setSelectedIds(new Set());
      lastSelectedIdRef.current = null;
      setFilterText("");
      setDebouncedQuery("");
      setBrowseData(null);
      setLightboxPhoto(null);
      setLoadMoreError(false);
      if (debouncedQuery) {
        return;
      }
    }

    const cached = restoredStateRef.current;
    if (
      cached?.queryKey === currentQueryKey &&
      fetchedKeyRef.current === currentQueryKey
    ) {
      setBrowseData(cached.data);
      setLoadingBrowse(false);
      return;
    }

    fetchedKeyRef.current = currentQueryKey;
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

  // Mutate local browseData cleanly & keep cache synced
  const updateBrowseMedia = useCallback(
    (updater: (media: MediaItemRecord[]) => MediaItemRecord[]) => {
      setBrowseData((prev) => {
        if (!prev) return prev;
        const nextMedia = updater(prev.media);
        const delta = nextMedia.length - prev.media.length;
        const updated: FolderBrowseResponse = {
          ...prev,
          media: nextMedia,
          totalMedia: Math.max(0, prev.totalMedia + delta),
        };
        setRestoredState({ queryKey: currentQueryKey, data: updated });
        return updated;
      });
    },
    [currentQueryKey, setRestoredState],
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

  const handleSingleArchive = async (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    try {
      await api.photos.bulkUpdate({ ids: [item.id], isArchived: true });
      removeMediaIds([item.id]);
      toastSuccess(`Moved "${item.filename}" to Archive`);
    } catch {
      toastError("Failed to archive file");
    }
  };

  const handleSingleTrash = async (
    item: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    try {
      await api.photos.bulkUpdate({ ids: [item.id], isTrashed: true });
      removeMediaIds([item.id]);
      toastSuccess(`Moved "${item.filename}" to Trash`);
    } catch {
      toastError("Failed to move file to Trash");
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
        setRestoredState({ queryKey: currentQueryKey, data: updated });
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
      const targetKey = `${targetLibId}:${targetSubPath}`;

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
        }
      }
      if (failCount > 0) {
        toastError(`${failCount} file(s) failed to upload`);
      }
    },
    [activeLibraryId, urlPath, navKey, sortOption, debouncedQuery, loadFolder, toastSuccess, toastError],
  );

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
        onSortChange={setSortOption}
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
          onToggleSelectAllMedia={toggleSelectAllMedia}
          onApplyMediaSelection={applyMediaSelection}
          onToggleFavorite={(item, e) => void handleToggleFavorite(item, e)}
          onMoveItem={(mediaId) => setMoveTargetIds([mediaId])}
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
        onMove={() => setMoveTargetIds(Array.from(selectedIds))}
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

      {/* Move Files Modal */}
      <MoveToFolderModal
        isOpen={Boolean(moveTargetIds && moveTargetIds.length > 0)}
        mediaIds={moveTargetIds || []}
        libraries={libraries}
        currentLibraryId={activeLibraryId}
        currentPath={urlPath}
        onClose={() => setMoveTargetIds(null)}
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
