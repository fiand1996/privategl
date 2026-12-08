import {
  MediaItemRecord,
  MediaTimelineGroup,
  MediaType,
  MlReindexModule,
  SpaceRole,
} from "@repo/contracts";
import {
  Heart,
  Image as ImageIcon,
  Star,
  Upload,
  Video,
  X,
} from "lucide-react";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigationType, useSearchParams } from "react-router-dom";
import {
  ScrubberPoint,
  TimelineScrubber,
} from "../../common/components/app/TimelineScrubber";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { JustifiedMediaGrid } from "./components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "./components/MediaDateGroupHeader";
import { useToast } from "../../common/context/ToastContext";
import { executeMlReindex } from "./utils/ml-reindex";
import {
  BoundedLruMap,
  registerRestorationClearListener,
  registerRestorationDirtyListener,
  restoreScrollElementResilient,
} from "../../common/hooks/useViewRestoration";
import { useMediaSseSync } from "./hooks/useMediaSseSync";
import { api, getStoredSpaceId } from "../../common/lib/api-client";
import { useSpace } from "../../context/SpaceContext";
import { LightboxModal } from "./LightboxModal";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "../explore/components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "./components/BulkTagsAndDateModal";
import {
  MediaUploadOverlays,
  useMediaUpload,
} from "./components/MediaUploadZone";
import {
  MediaSelectionBar,
  mergeTimelineGroups,
  removeMediaIdsFromGroups,
  replaceMediaItemsInGroups,
  triggerSelectedZipDownload,
} from "./components/MediaSelectionBar";

// Bounded memory cache to keep timeline groups, active filters & scroll position across route navigation
interface TimelineCache {
  spaceId: string | null;
  favoriteOnly: boolean;
  videoOnly: boolean;
  minRating: number | null;
  searchFilter: string;
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
  totalItems: number;
  scrollY: number;
  dirty?: boolean;
}
const timelineCacheMap = new BoundedLruMap<TimelineCache>(6);

registerRestorationClearListener(() => {
  timelineCacheMap.clear();
});

registerRestorationDirtyListener((spaceId) => {
  timelineCacheMap.updateAll((entry) =>
    !spaceId || entry.spaceId === spaceId ? { ...entry, dirty: true } : entry,
  );
});

export const PhotosView: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navType = useNavigationType();
  const { error: toastError, info: toastInfo, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const canUpload = !activeSpace || activeSpace.role !== SpaceRole.VIEWER;
  const containerRef = useRef<HTMLDivElement>(null);
  const activeDateRafRef = useRef<number | null>(null);
  const latestRequestIdRef = useRef(0);
  const currentSpaceId = getStoredSpaceId();
  const [activeDateKey, setActiveDateKey] = useState<string | null>(null);

  // Filters
  const searchFilter = searchParams.get("search") || "";
  const cacheKey = `${currentSpaceId ?? "default"}:${searchFilter}`;
  const cachedTimeline = timelineCacheMap.get(cacheKey);
  const isPop = navType === "POP";

  // Hydrate immediately on Back/Forward (restoring filters + scroll) or on tab revisit with default filters
  const canHydrateFromCache = Boolean(
    cachedTimeline &&
      cachedTimeline.groups.length > 0 &&
      (isPop ||
        (!cachedTimeline.favoriteOnly &&
          !cachedTimeline.videoOnly &&
          cachedTimeline.minRating === null)),
  );

  const [favoriteOnly, setFavoriteOnly] = useState(() =>
    isPop && canHydrateFromCache && cachedTimeline
      ? cachedTimeline.favoriteOnly
      : false,
  );
  const [videoOnly, setVideoOnly] = useState(() =>
    isPop && canHydrateFromCache && cachedTimeline
      ? cachedTimeline.videoOnly
      : false,
  );
  const [minRating, setMinRating] = useState<number | null>(() =>
    isPop && canHydrateFromCache && cachedTimeline
      ? cachedTimeline.minRating
      : null,
  );

  const currentFilterKey = `${currentSpaceId ?? ""}:${favoriteOnly}:${videoOnly}:${minRating ?? ""}:${searchFilter}`;
  const hydratedFilterKeyRef = useRef<string | null>(
    canHydrateFromCache ? currentFilterKey : null,
  );
  const needsDirtyRevalidateRef = useRef(
    Boolean(canHydrateFromCache && cachedTimeline?.dirty),
  );
  const restoredScrollYRef = useRef<number>(
    isPop && canHydrateFromCache && cachedTimeline ? cachedTimeline.scrollY : 0,
  );

  const [groups, setGroups] = useState<MediaTimelineGroup[]>(() => {
    return canHydrateFromCache && cachedTimeline ? cachedTimeline.groups : [];
  });
  const groupsRef = useRef<MediaTimelineGroup[]>(groups);
  groupsRef.current = groups;
  const [totalItems, setTotalItems] = useState(() => {
    return canHydrateFromCache && cachedTimeline ? cachedTimeline.totalItems : 0;
  });
  const [loading, setLoading] = useState(() => {
    return !canHydrateFromCache;
  });
  const [nextCursor, setNextCursor] = useState<string | null>(() => {
    return canHydrateFromCache && cachedTimeline ? cachedTimeline.nextCursor : null;
  });
  const [hasMore, setHasMore] = useState(() => {
    return canHydrateFromCache && cachedTimeline ? cachedTimeline.hasMore : false;
  });
  const [loadingMore, setLoadingMore] = useState(false);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [tagPersonOpen, setTagPersonOpen] = useState(false);
  const [bulkMetaModal, setBulkMetaModal] = useState<BulkMetadataMode | null>(null);
  const counterSpanRef = useRef<HTMLSpanElement | null>(null);
  const sectionsRef = useRef<HTMLElement[]>([]);
  const lastSeenCountRef = useRef(0);
  const totalItemsRef = useRef(totalItems);
  totalItemsRef.current = totalItems;

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(
    null,
  );

  // Flattened photos for lightbox navigation
  const allPhotos = useMemo(() => {
    return groups.flatMap((g) => g.items);
  }, [groups]);

  // Load timeline data
  const loadTimeline = useCallback(
    async (cursor?: string, silent = false) => {
      const requestId = ++latestRequestIdRef.current;

      if (!cursor && !silent) {
        setLoading(true);
        setSelectedIds(new Set());
        if (containerRef.current) {
          containerRef.current.scrollTop = 0;
        }
      }
      if (cursor) setLoadingMore(true);

      try {
        const res = await api.photos.getTimeline({
          cursor,
          limit: 80,
          search: searchFilter || undefined,
          favoriteOnly: favoriteOnly ? true : undefined,
          mediaType: videoOnly ? MediaType.VIDEO : undefined,
          minRating: minRating !== null ? minRating : undefined,
        });

        if (requestId !== latestRequestIdRef.current) {
          return;
        }

        const nextGroups = cursor
          ? mergeTimelineGroups(groupsRef.current, res.groups)
          : res.groups;
        groupsRef.current = nextGroups;
        setGroups(nextGroups);

        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        if (!cursor || res.totalItems >= 0) {
          setTotalItems(res.totalItems);
        }

        const prevCached = timelineCacheMap.peek(cacheKey);
        timelineCacheMap.set(cacheKey, {
          spaceId: currentSpaceId,
          favoriteOnly,
          videoOnly,
          minRating,
          searchFilter,
          groups: nextGroups,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
          totalItems:
            !cursor || res.totalItems >= 0
              ? res.totalItems
              : (prevCached?.totalItems ?? 0),
          scrollY: containerRef.current?.scrollTop ?? prevCached?.scrollY ?? 0,
          dirty: false,
        });
      } catch {
        if (requestId === latestRequestIdRef.current && !silent) {
          toastError("Failed to load photos timeline");
        }
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [cacheKey, currentSpaceId, searchFilter, favoriteOnly, videoOnly, minRating, toastError],
  );

  // Restore scroll position resiliently after mount if returning via Back/Forward
  useEffect(() => {
    const savedY = restoredScrollYRef.current;
    if (canHydrateFromCache && savedY > 0 && containerRef.current) {
      return restoreScrollElementResilient(containerRef.current, savedY);
    }
    return undefined;
  }, [canHydrateFromCache]);

  // Initial load & filter reload (skip initial hydrated cache unless dirty or filter changed)
  useEffect(() => {
    if (hydratedFilterKeyRef.current === currentFilterKey) {
      hydratedFilterKeyRef.current = null;
      if (needsDirtyRevalidateRef.current) {
        needsDirtyRevalidateRef.current = false;
        void loadTimeline(undefined, true);
      }
      return;
    }
    hydratedFilterKeyRef.current = null;
    loadTimeline();
  }, [currentFilterKey, loadTimeline]);

  const groupEndIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    let running = 0;
    for (const g of groups) {
      running += g.items.length;
      map.set(g.dateKey, running);
    }
    return map;
  }, [groups]);

  const mediaIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < allPhotos.length; i++) {
      map.set(allPhotos[i].id, i + 1);
    }
    return map;
  }, [allPhotos]);

  const groupEndIndexMapRef = useRef(groupEndIndexMap);
  groupEndIndexMapRef.current = groupEndIndexMap;
  const mediaIndexMapRef = useRef(mediaIndexMap);
  mediaIndexMapRef.current = mediaIndexMap;

  const updateCounterDom = useCallback((seenCount: number) => {
    lastSeenCountRef.current = seenCount;
    const el = counterSpanRef.current;
    if (!el) return;
    const total = totalItemsRef.current;
    if (total <= 0) {
      el.textContent = "0 items";
      el.title = "0 items";
      return;
    }
    const clampedSeen = Math.min(total, Math.max(0, seenCount));
    const remaining = Math.max(0, total - clampedSeen);
    el.textContent = `${remaining.toLocaleString()} left`;
    el.title = `${clampedSeen.toLocaleString()} seen in viewport · ${total.toLocaleString()} total`;
  }, []);

  const syncViewportStateFromScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const sections = sectionsRef.current;
    if (sections.length === 0) {
      updateCounterDom(0);
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const containerTop = containerRect.top;
    const viewBottom = containerRect.bottom;

    let currentKey = sections[0].dataset.dateKey || null;
    let highestSeenIndex = 0;

    for (const section of sections) {
      const rect = section.getBoundingClientRect();
      const topOffset = rect.top - containerTop;
      if (topOffset <= 110) {
        currentKey = section.dataset.dateKey || currentKey;
      }

      const key = section.dataset.dateKey;
      if (!key) continue;

      if (rect.top >= viewBottom - 16) {
        break;
      }

      if (rect.bottom <= viewBottom) {
        const endIdx = groupEndIndexMapRef.current.get(key) ?? 0;
        if (endIdx > highestSeenIndex) highestSeenIndex = endIdx;
      } else {
        const cards = section.querySelectorAll<HTMLElement>("[data-media-id]");
        for (const card of cards) {
          const cardRect = card.getBoundingClientRect();
          if (cardRect.top < viewBottom - 16) {
            const id = card.dataset.mediaId;
            const idx = id ? mediaIndexMapRef.current.get(id) ?? 0 : 0;
            if (idx > highestSeenIndex) highestSeenIndex = idx;
          }
        }
      }
    }

    if (currentKey) {
      setActiveDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }
    if (highestSeenIndex !== lastSeenCountRef.current) {
      updateCounterDom(highestSeenIndex);
    }
  }, [updateCounterDom]);

  useEffect(() => {
    return () => {
      if (activeDateRafRef.current !== null) {
        cancelAnimationFrame(activeDateRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (groups.length === 0) {
      sectionsRef.current = [];
      setActiveDateKey(null);
      updateCounterDom(0);
      return;
    }
    if (!activeDateKey || !groups.some((g) => g.dateKey === activeDateKey)) {
      setActiveDateKey(groups[0].dateKey);
    }
    const rafId = requestAnimationFrame(() => {
      const container = containerRef.current;
      sectionsRef.current = container
        ? Array.from(container.querySelectorAll<HTMLElement>("section[data-date-key]"))
        : [];
      syncViewportStateFromScroll();
    });
    return () => cancelAnimationFrame(rafId);
  }, [groups, activeDateKey, syncViewportStateFromScroll, updateCounterDom]);

  useEffect(() => {
    updateCounterDom(lastSeenCountRef.current);
  }, [totalItems, updateCounterDom]);

  useEffect(() => {
    const onResize = () => syncViewportStateFromScroll();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [syncViewportStateFromScroll]);

  // Infinite scroll trigger & position caching
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    const cached = timelineCacheMap.peek(cacheKey);
    if (cached) {
      cached.scrollY = scrollTop;
    }
    if (activeDateRafRef.current === null) {
      activeDateRafRef.current = requestAnimationFrame(() => {
        activeDateRafRef.current = null;
        syncViewportStateFromScroll();
      });
    }
    if (
      scrollHeight - scrollTop - clientHeight < 600 &&
      hasMore &&
      !loadingMore
    ) {
      if (nextCursor) {
        loadTimeline(nextCursor);
      }
    }
  };

  // Selection handlers
  const toggleSelectPhoto = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectGroup = (group: MediaTimelineGroup) => {
    setSelectedIds((prev) => toggleMediaGroupSelection(prev, group));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const removeIdsFromView = useCallback(
    (ids: string[]) => {
      const removed = new Set(ids);
      setGroups((prev) => {
        const next = removeMediaIdsFromGroups(prev, removed);
        const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.groups = next;
        return next;
      });
      setTotalItems((n) => {
        const nextCount = Math.max(0, n - ids.length);
        const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.totalItems = nextCount;
        return nextCount;
      });
    },
    [cacheKey],
  );

  useMediaSseSync({
    activeSpaceId: currentSpaceId,
    items: allPhotos,
    viewMode: "library",
    listenScanEvents: true,
    onPatchItems: (updatedItems) => {
      const filteredOutIds: string[] = [];
      const matchingItems: MediaItemRecord[] = [];
      for (const item of updatedItems) {
        if (
          (favoriteOnly && !item.isFavorite) ||
          (minRating !== null && item.rating < minRating)
        ) {
          filteredOutIds.push(item.id);
        } else {
          matchingItems.push(item);
        }
      }
      if (filteredOutIds.length > 0) {
        removeIdsFromView(filteredOutIds);
      }
      if (matchingItems.length > 0) {
        setGroups((prev) => {
          const next = replaceMediaItemsInGroups(prev, matchingItems);
          const cached = timelineCacheMap.peek(cacheKey);
          if (cached) cached.groups = next;
          return next;
        });
      }
    },
    onRemoveIds: (ids) => removeIdsFromView(Array.from(ids)),
    onReload: () => {
      void loadTimeline(undefined, true);
    },
  });

  const handleBulkArchive = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isArchived: true });
      removeIdsFromView(ids);
      clearSelection();
      toastSuccess(`Moved ${ids.length} item(s) to Archive`);
    } catch {
      toastError("Failed to archive selected items");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkTrash = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: true });
      removeIdsFromView(ids);
      clearSelection();
      toastSuccess(`Moved ${ids.length} item(s) to Trash`);
    } catch {
      toastError("Failed to move selected items to Trash");
    } finally {
      setBulkBusy(false);
    }
  };

  const allSelectedAreFavorite = useMemo(() => {
    if (selectedIds.size === 0) return false;
    let found = 0;
    for (const group of groups) {
      for (const item of group.items) {
        if (selectedIds.has(item.id)) {
          found++;
          if (!item.isFavorite) return false;
        }
      }
    }
    return found > 0;
  }, [groups, selectedIds]);

  const handleBulkFavorite = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const idSet = new Set(ids);
    const nextFav = !allSelectedAreFavorite;
    try {
      await api.photos.bulkUpdate({ ids, isFavorite: nextFav });
      setGroups((prev) => {
        const next = prev
          .map((g) => ({
            ...g,
            items:
              favoriteOnly && !nextFav
                ? g.items.filter((i) => !idSet.has(i.id))
                : g.items.map((i) =>
                    idSet.has(i.id) ? { ...i, isFavorite: nextFav } : i,
                  ),
          }))
          .filter((g) => g.items.length > 0);
        const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.groups = next;
        return next;
      });
      toastSuccess(
        nextFav
          ? `Added ${ids.length} item(s) to Favorites`
          : `Removed ${ids.length} item(s) from Favorites`,
      );
      clearSelection();
    } catch {
      toastError("Failed to update favorites");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRate = async (rating: number) => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const idSet = new Set(ids);
    try {
      await api.photos.bulkUpdate({ ids, rating });
      setGroups((prev) => {
        const next = prev
          .map((g) => ({
            ...g,
            items:
              minRating !== null && rating < minRating
                ? g.items.filter((i) => !idSet.has(i.id))
                : g.items.map((i) => (idSet.has(i.id) ? { ...i, rating } : i)),
          }))
          .filter((g) => g.items.length > 0);
        const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.groups = next;
        return next;
      });
      toastSuccess(
        rating > 0
          ? `Rated ${ids.length} item(s) ${rating} star${rating > 1 ? "s" : ""}`
          : `Cleared rating on ${ids.length} item(s)`,
      );
      clearSelection();
    } catch {
      toastError("Failed to update rating");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkReindexMl = async (modules?: MlReindexModule[]) => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const ok = await executeMlReindex(Array.from(selectedIds), modules, {
        success: toastSuccess,
        info: toastInfo,
        error: toastError,
      });
      if (ok) clearSelection();
    } finally {
      setBulkBusy(false);
    }
  };

  // Toggle favorite single item
  const handleToggleFavorite = async (
    photo: MediaItemRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    try {
      const nextFav = !photo.isFavorite;
      await api.photos.update(photo.id, { isFavorite: nextFav });
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) =>
            i.id === photo.id ? { ...i, isFavorite: nextFav } : i,
          ),
        })),
      );
      toastSuccess(nextFav ? "Added to favorites" : "Removed from favorites");
    } catch {
      toastError("Failed to update favorite");
    }
  };

  // Scrubber date points
  const scrubberPoints: ScrubberPoint[] = useMemo(() => {
    return groups.map((g) => {
      const parts = g.dateKey.split("-");
      const year = parts[0] || "";
      const monthNum = parseInt(parts[1] || "1", 10);
      const months = [
        "JAN",
        "FEB",
        "MAR",
        "APR",
        "MAY",
        "JUN",
        "JUL",
        "AUG",
        "SEP",
        "OCT",
        "NOV",
        "DEC",
      ];
      const month = months[monthNum - 1] || "JAN";
      return {
        dateKey: g.dateKey,
        label: g.dateLabel,
        year,
        month,
      };
    });
  }, [groups]);

  const scrollToDate = (dateKey: string) => {
    setActiveDateKey(dateKey);
    const el = document.getElementById(`group-${dateKey}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const resolveUploadTarget = useCallback(async () => {
    const libs = await api.libraries.list();
    const target = libs.find((l) => l.isEnabled) ?? libs[0];
    if (!target) return null;
    return { libraryId: target.id };
  }, []);

  const {
    fileInputRef,
    isDraggingFiles,
    uploadItems,
    clearUploadItems,
    startUploadFiles,
    openFilePicker,
    dragProps,
  } = useMediaUpload({
    enabled: canUpload,
    resolveTarget: resolveUploadTarget,
    onUploaded: () => void loadTimeline(undefined, true),
  });

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      {...dragProps}
      className="relative h-full overflow-y-auto bg-canvas"
    >
      {/* Borderless Filter Bar */}
      <div className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 bg-canvas/90 px-4 py-2 backdrop-blur-md sm:px-6">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => {
              setFavoriteOnly(false);
              setVideoOnly(false);
              setMinRating(null);
            }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              !favoriteOnly && !videoOnly && minRating === null
                ? "bg-accent-subtle text-accent font-semibold"
                : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
          >
            All Photos
          </button>

          <button
            type="button"
            onClick={() => setFavoriteOnly((f) => !f)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              favoriteOnly
                ? "bg-accent-subtle text-accent font-semibold"
                : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${favoriteOnly ? "fill-current" : ""}`}
            />
            <span>Favorites</span>
          </button>

          <button
            type="button"
            onClick={() => setVideoOnly((v) => !v)}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              videoOnly
                ? "bg-accent-subtle text-accent font-semibold"
                : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
          >
            <Video className="h-3.5 w-3.5" />
            <span>Videos</span>
          </button>

          {/* Star Rating Filter Pill */}
          <div
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              minRating !== null
                ? "bg-warning-subtle text-warning font-semibold"
                : "bg-surface text-content-secondary hover:bg-surface-hover"
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 shrink-0 ${minRating !== null ? "fill-warning text-warning" : ""}`}
            />
            <select
              value={minRating === null ? "" : String(minRating)}
              onChange={(e) => {
                const val = e.target.value;
                setMinRating(val ? Number(val) : null);
              }}
              aria-label="Filter by star rating"
              className="bg-transparent text-xs leading-4 font-medium focus:outline-none cursor-pointer pr-1"
            >
              <option value="" className="bg-elevated text-content-primary">
                All Ratings
              </option>
              <option value="5" className="bg-elevated text-content-primary">
                5 Stars
              </option>
              <option value="4" className="bg-elevated text-content-primary">
                4+ Stars
              </option>
              <option value="3" className="bg-elevated text-content-primary">
                3+ Stars
              </option>
              <option value="2" className="bg-elevated text-content-primary">
                2+ Stars
              </option>
              <option value="1" className="bg-elevated text-content-primary">
                1+ Stars
              </option>
            </select>
          </div>

          {searchFilter && (
            <div className="flex items-center gap-1.5 bg-accent-subtle text-accent px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0">
              <span>"{searchFilter}"</span>
              <button
                type="button"
                onClick={() => setSearchParams({})}
                className="hover:text-content-primary cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-3 shrink-0 pl-3 self-center">
          {canUpload && (
            <button
              type="button"
              onClick={openFilePicker}
              title="Upload photos or videos (or drag and drop files anywhere)"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-semibold text-accent-foreground hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Upload</span>
            </button>
          )}
          <span
            ref={counterSpanRef}
            className="text-xs font-medium text-content-muted select-none tabular-nums leading-none"
          />
        </div>
      </div>

      {/* Timeline Scrubber */}
      <TimelineScrubber
        points={scrubberPoints}
        activeDateKey={activeDateKey}
        onSelectDate={scrollToDate}
      />

      {/* Timeline Content */}
      <div
        className={`px-2 pt-2 pb-24 sm:px-4 sm:pt-3 ${
          scrubberPoints.length > 1 ? "pr-9 sm:pr-11" : ""
        }`}
      >
        {loading && groups.length === 0 ? (
          <div className="space-y-4 p-4">
            <Skeleton className="h-5 w-40 rounded-md" />
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1">
              {Array.from({ length: 24 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-[3px]" />
              ))}
            </div>
          </div>
        ) : groups.length === 0 ? (
          <div className="pt-20">
            <EmptyState
              icon={<ImageIcon className="h-7 w-7 text-content-muted" />}
              title="No photos or videos"
              description={
                searchFilter || favoriteOnly || videoOnly
                  ? "No items match your active filter."
                  : "This Space is empty. Open Libraries in the sidebar to register and scan a directory."
              }
            />
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.dateKey}
              id={`group-${group.dateKey}`}
              data-date-key={group.dateKey}
              className="mb-6 scroll-mt-16"
            >
              <MediaDateGroupHeader
                group={group}
                selectedIds={selectedIds}
                onToggleGroup={toggleSelectGroup}
                className="sticky top-14 z-10 py-2 px-1 bg-canvas/90 backdrop-blur-sm"
              />

              <JustifiedMediaGrid
                items={group.items}
                selectedIds={selectedIds}
                onClickItem={setLightboxPhoto}
                onSelectItem={toggleSelectPhoto}
                onToggleFavorite={handleToggleFavorite}
              />
            </section>
          ))
        )}

        {/* Loading More Indicator */}
        {loadingMore && (
          <div className="flex justify-center py-6">
            <Skeleton className="h-8 w-32 rounded-full" />
          </div>
        )}
      </div>

      {/* Floating Bottom Selection Actions Pill */}
      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={allPhotos.filter((p) => selectedIds.has(p.id))}
        totalLoadedCount={allPhotos.length}
        mode="library"
        busy={bulkBusy}
        onSelectAll={() => setSelectedIds(new Set(allPhotos.map((p) => p.id)))}
        onFavorite={() => void handleBulkFavorite()}
        favoriteLabel={allSelectedAreFavorite ? "Unfavorite" : "Favorite"}
        onRate={(rating) => void handleBulkRate(rating)}
        onAddToAlbum={() => setAddToAlbumOpen(true)}
        onTagPerson={() => setTagPersonOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onDownloadZip={() =>
          triggerSelectedZipDownload(selectedIds, toastError, "photos")
        }
        onArchive={() => void handleBulkArchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={clearSelection}
      />

      <AddToVirtualAlbumModal
        isOpen={addToAlbumOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setAddToAlbumOpen(false)}
        onAdded={() => clearSelection()}
      />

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
            void loadTimeline(undefined, true);
          }
        }}
      />

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allPhotos}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            setGroups((prev) => {
              const next = prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              }));
              const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.groups = next;
              return next;
            });
            setLightboxPhoto(updated);
          }}
          onPhotoCreated={(created) => {
            setGroups((prev) => {
              if (prev.length === 0) {
                return [
                  {
                    dateKey: "edited",
                    dateLabel: "Recently Edited",
                    items: [created],
                  },
                ];
              }
              const next = prev.map((g) => {
                if (!g.items.some((i) => i.id === lightboxPhoto.id)) return g;
                if (g.items.some((i) => i.id === created.id)) return g;
                return { ...g, items: [created, ...g.items] };
              });
              const cached = timelineCacheMap.peek(cacheKey);
        if (cached) cached.groups = next;
              return next;
            });
            setTotalItems((n) => n + 1);
          }}
          onPhotoRemoved={(removedId) => removeIdsFromView([removedId])}
        />
      )}

      {canUpload && (
        <MediaUploadOverlays
          fileInputRef={fileInputRef}
          isDraggingFiles={isDraggingFiles}
          uploadItems={uploadItems}
          dropLabel="Photos Timeline"
          onFilesSelected={(files) => void startUploadFiles(files)}
          onClearUploads={clearUploadItems}
        />
      )}
    </div>
  );
};
