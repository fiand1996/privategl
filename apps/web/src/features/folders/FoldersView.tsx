import {
  FolderBrowseResponse,
  FolderSortOption,
  FolderSubdirectory,
  LibraryRecord,
  MediaItemRecord,
  MediaType,
} from "@repo/contracts";
import {
  Archive,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronRight,
  Download,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Heart,
  LayoutGrid,
  List,
  Play,
  Search,
  Square,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../../common/components/ui/Button";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { api } from "../../common/lib/api-client";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "../explore/components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import { LightboxModal } from "../photos/LightboxModal";
import {
  HoverMediaPreview,
  MediaTypeBadge,
  isAnimatedImage,
  useHoverPlay,
} from "../photos/components/HoverMediaPreview";
import {
  MediaSelectionBar,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { useMediaBulkActions } from "../photos/hooks/useMediaBulkActions";
import { MoveToFolderModal } from "./components/MoveToFolderModal";

type ViewMode = "grid" | "list";

const VIEW_MODE_STORAGE_KEY = "privategl:folders:viewMode";

interface FoldersViewCache {
  queryKey: string;
  sort?: FolderSortOption;
  query?: string;
  data: FolderBrowseResponse;
}

function getInitialViewMode(): ViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (saved === "list" || saved === "grid") return saved;
  } catch {
    // ignore storage errors
  }
  return "grid";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIdx]}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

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
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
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
  const [uploadItems, setUploadItems] = useState<
    {
      id: string;
      filename: string;
      progress: number;
      status: "uploading" | "done" | "error";
      error?: string;
    }[]
  >([]);

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(
    null,
  );

  const handleChangeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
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
    [navKey, sortOption, debouncedQuery, loadFolder, toastSuccess, toastError],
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

      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-md">
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-subtle text-accent">
              <Upload className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-content-primary">
              Drop files to upload to{" "}
              {breadcrumbs[breadcrumbs.length - 1]?.name || "this folder"}
            </p>
            <p className="text-xs text-content-muted">
              Supports Photos, Videos, and Camera RAW formats
            </p>
          </div>
        </div>
      )}

      {/* Explorer Header & Address Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface p-3 sm:p-4">
        {/* Top bar: Up button + Breadcrumbs + Library Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={breadcrumbs.length <= 1}
            onClick={handleUpLevel}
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
                    onClick={() => handleNavigatePath(crumb.path)}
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
              onChange={(e) => handleSelectLibrary(e.target.value)}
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
              {visibleFolders.length} folder{visibleFolders.length === 1 ? "" : "s"} ·{" "}
              {totalMediaCount.toLocaleString()} file{totalMediaCount === 1 ? "" : "s"}
            </span>

            {visibleMedia.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAllMedia}
                className="flex items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                title={
                  allVisibleMediaSelected
                    ? "Deselect all files in this folder"
                    : "Select all files in this folder"
                }
              >
                {allVisibleMediaSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-accent" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-content-muted" />
                )}
                <span>
                  {allVisibleMediaSelected
                    ? "Deselect All"
                    : `Select All (${visibleMedia.length})`}
                </span>
              </button>
            )}

            {selectedIds.size > 0 && (
              <span className="text-[11px] text-content-subtle hidden sm:inline">
                Tip: Hold Shift + Click to select a range
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Download Current Folder as ZIP */}
            {activeLibraryId && (visibleFolders.length > 0 || visibleMedia.length > 0) && (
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
            <button
              type="button"
              onClick={() => {
                setNewFolderName("");
                setMkdirOpen(true);
              }}
              title="Create new folder"
              className="flex h-8 items-center gap-1.5 rounded-xl border border-border-subtle bg-canvas px-2.5 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5 text-accent" />
              <span className="hidden md:inline">New Folder</span>
            </button>

            {/* Upload Files */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Upload photos or videos into this folder"
              className="flex h-8 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload</span>
            </button>

            {/* Inline Folder Filter */}
            <div className="w-44 sm:w-56">
              <Input
                placeholder="Filter this folder..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                leftIcon={<Search className="h-3.5 w-3.5" />}
                className="h-8 py-1 text-xs"
              />
            </div>

            {/* Sort Selector */}
            <select
              value={sortOption}
              onChange={(e) => setSortOption(e.target.value as FolderSortOption)}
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
                onClick={() => handleChangeViewMode("grid")}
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
                onClick={() => handleChangeViewMode("list")}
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
        /* Unified Explorer Grid: Folders first, seamlessly followed by Media Files */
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
        /* Unified Explorer List / Details View */
        <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-surface">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border-subtle bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-content-muted">
                <th className="w-10 px-3 py-2.5 text-center">
                  {visibleMedia.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleSelectAllMedia}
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
                  onClick={() => handleNavigatePath(folder.path)}
                  className="group hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  <td className="px-3 py-2.5 text-center text-content-subtle">
                    —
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
                    onClick={(e) =>
                      applyMediaSelection(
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
                        applyMediaSelection(item.id, e.shiftKey, true);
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
                      {formatBytes(item.sizeBytes)}
                    </td>
                    <td className="hidden lg:table-cell px-3 py-2 text-content-muted whitespace-nowrap">
                      {formatShortDate(item.takenAt || item.createdAt)}
                    </td>
                    <td
                      className="px-3 py-2 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={(e) => void handleToggleFavorite(item, e)}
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
                          onClick={() => setMoveTargetIds([item.id])}
                          title="Move to folder"
                          className="rounded-lg p-1.5 text-content-muted opacity-0 group-hover:opacity-100 hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                        >
                          <FolderInput className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleSingleArchive(item, e)}
                          title="Archive"
                          className="rounded-lg p-1.5 text-content-muted opacity-0 group-hover:opacity-100 hover:text-content-primary hover:bg-muted transition-colors cursor-pointer"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleSingleTrash(item, e)}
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

      {/* Create New Folder Modal */}
      <Modal
        isOpen={mkdirOpen}
        onClose={() => setMkdirOpen(false)}
        title="New Folder"
        description={`Create a subfolder inside ${breadcrumbs[breadcrumbs.length - 1]?.name || "current directory"}.`}
        maxWidth="sm"
      >
        <form onSubmit={handleCreateFolderSubmit} className="space-y-4">
          <Input
            label="Folder Name"
            placeholder="e.g., Vacation 2026"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setMkdirOpen(false)}
              disabled={mkdirBusy}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              isLoading={mkdirBusy}
              disabled={!newFolderName.trim()}
            >
              Create Folder
            </Button>
          </div>
        </form>
      </Modal>

      {/* Live Upload Queue Progress Panel */}
      {uploadItems.length > 0 && (
        <div className="fixed bottom-5 right-5 z-40 w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-border-default bg-elevated/95 backdrop-blur-xl shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border-subtle px-3.5 py-2.5">
            <span className="text-xs font-semibold text-content-primary">
              Uploads ({uploadItems.filter((u) => u.status === "done").length}/
              {uploadItems.length})
            </span>
            <button
              type="button"
              onClick={() => setUploadItems([])}
              className="rounded-full p-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
              title="Clear upload list"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-border-subtle">
            {uploadItems.map((u) => (
              <div key={u.id} className="px-3.5 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className="truncate font-medium text-content-primary"
                    title={u.filename}
                  >
                    {u.filename}
                  </span>
                  <span
                    className={`shrink-0 font-mono ${
                      u.status === "done"
                        ? "text-success"
                        : u.status === "error"
                          ? "text-danger"
                          : "text-accent"
                    }`}
                  >
                    {u.status === "done"
                      ? "Done"
                      : u.status === "error"
                        ? "Error"
                        : `${u.progress}%`}
                  </span>
                </div>
                {u.status === "uploading" && (
                  <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-accent transition-[width] duration-150"
                      style={{ width: `${u.progress}%` }}
                    />
                  </div>
                )}
                {u.status === "error" && u.error && (
                  <p className="text-[10px] text-danger truncate">{u.error}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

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

interface FolderMediaGridCardProps {
  item: MediaItemRecord;
  isSelected: boolean;
  hasSelection: boolean;
  onClick: (e: React.MouseEvent) => void;
  onSelectToggle: (e: React.MouseEvent) => void;
  onToggleFavorite: (e: React.MouseEvent) => void;
}

const FolderMediaGridCard: React.FC<FolderMediaGridCardProps> = ({
  item,
  isSelected,
  hasSelection,
  onClick,
  onSelectToggle,
  onToggleFavorite,
}) => {
  const canHoverPlay = item.mediaType === MediaType.VIDEO || isAnimatedImage(item);
  const { shouldPlay, onMouseEnter, onMouseLeave } = useHoverPlay(canHoverPlay);

  return (
    <div
      onClick={onClick}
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
              : `border-border-strong bg-canvas/80 text-content-primary backdrop-blur-xs ${
                  hasSelection
                    ? "opacity-90"
                    : "opacity-0 group-hover:opacity-100"
                }`
          }`}
        >
          {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </button>

        {/* Favorite Heart Quick Toggle */}
        <button
          type="button"
          aria-label={
            item.isFavorite ? "Remove from favorites" : "Add to favorites"
          }
          onClick={onToggleFavorite}
          className={`absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded-full backdrop-blur-xs transition-all cursor-pointer ${
            item.isFavorite
              ? "bg-canvas/80 text-danger opacity-100"
              : "bg-canvas/70 text-content-secondary hover:text-content-primary opacity-0 group-hover:opacity-100"
          }`}
        >
          <Heart
            className={`h-3.5 w-3.5 ${item.isFavorite ? "fill-current" : ""}`}
          />
        </button>

        {/* Rating Star Pill */}
        {item.rating > 0 && (
          <div className="absolute bottom-2 left-2 z-10 flex items-center gap-0.5 rounded-full bg-canvas/85 px-1.5 py-0.5 text-[10px] font-semibold text-warning backdrop-blur-xs">
            <Star className="h-2.5 w-2.5 fill-warning" />
            <span>{item.rating}</span>
          </div>
        )}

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
          {formatBytes(item.sizeBytes)}
        </span>
      </div>
    </div>
  );
};

interface FolderGridTileProps {
  folder: FolderSubdirectory;
  onOpen: () => void;
}

const FolderGridTile: React.FC<FolderGridTileProps> = ({ folder, onOpen }) => {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface hover:border-border-hover hover:bg-surface-hover transition-all text-left cursor-pointer"
    >
      {/* Square Folder Preview Area */}
      <div className="relative aspect-square w-full overflow-hidden bg-muted flex items-center justify-center">
        {folder.coverMediaId ? (
          <>
            <img
              src={api.photos.getThumbnailUrl(folder.coverMediaId, "small")}
              alt={folder.name}
              loading="lazy"
              className="h-full w-full object-cover opacity-85 group-hover:scale-105 group-hover:opacity-100 transition-all duration-300"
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
    </button>
  );
};
