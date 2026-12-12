import {
  ExploreHighlightsResponse,
  MediaGearFilterOptionsResponse,
  MediaItemRecord,
  MediaLocationFilterOptionsResponse,
  MediaTimelineGroup,
  MediaTimelineView,
  MediaType,
  MlReindexModule,
  PersonRecord,
  PlaceSummary,
  SmartAlbumRule,
} from "@repo/contracts";
import {
  Archive,
  ArrowLeft,
  BookmarkPlus,
  Calendar,
  Camera,
  FileText,
  Heart,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  ScanSearch,
  Sparkles,
  User,
  Users,
  Video,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router-dom";
import { AppLogo } from "../../common/components/app/Logo";
import { Button } from "../../common/components/ui/Button";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { Textarea } from "../../common/components/ui/Textarea";
import { useToast } from "../../common/context/ToastContext";
import { executeMlReindex } from "../photos/utils/ml-reindex";
import { api, getStoredSpaceId } from "../../common/lib/api-client";
import {
  BoundedLruMap,
  registerRestorationClearListener,
  registerRestorationDirtyListener,
  restoreScrollElementResilient,
} from "../../common/hooks/useViewRestoration";
import { useMediaSseSync } from "../photos/hooks/useMediaSseSync";
import { resolveBackNavigation } from "../../common/lib/navigation";
import { useSpace } from "../../context/SpaceContext";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "../explore/components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import { LightboxModal } from "../photos/LightboxModal";
import { JustifiedMediaGrid } from "../photos/components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "../photos/components/MediaDateGroupHeader";
import {
  MediaSelectionBar,
  mergeTimelineGroups,
  removeMediaIdsFromGroups,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { GlobalSearchBar } from "./components/GlobalSearchBar";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import {
  buildSearchQueryParams,
  DEFAULT_SEARCH_FILTERS,
  hasAnySearchCriteria,
  parseSearchQueryParams,
  resolveDateRange,
  SearchFilterState,
} from "./types";

interface SearchResultsCache {
  groups: MediaTimelineGroup[];
  totalItems: number;
  nextCursor: string | null;
  hasMore: boolean;
  scrollY: number;
  dirty?: boolean;
}

interface SearchMetadataCache {
  peopleList: PersonRecord[];
  peopleHasMore: boolean;
  exploreHighlights: ExploreHighlightsResponse | null;
  topPlaces: PlaceSummary[];
  gearOptions: MediaGearFilterOptionsResponse;
  locationOptions: MediaLocationFilterOptionsResponse;
}

const searchResultsCache = new BoundedLruMap<SearchResultsCache>(12);
const searchMetadataCache = new BoundedLruMap<SearchMetadataCache>(4);

registerRestorationClearListener(() => {
  searchResultsCache.clear();
  searchMetadataCache.clear();
});

registerRestorationDirtyListener((spaceId) => {
  const prefix = `${spaceId || "default"}::`;
  searchResultsCache.updateAll((entry, key) =>
    !spaceId || key.startsWith(prefix) ? { ...entry, dirty: true } : entry,
  );
});

export const SearchView: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const navType = useNavigationType();
  const isPop = navType === "POP";
  const backNav = resolveBackNavigation(location.state, "/photos", "Library");
  const [searchParams, setSearchParams] = useSearchParams();
  const { error: toastError, info: toastInfo, success: toastSuccess } = useToast();
  const { spaces, activeSpaceId, selectSpace } = useSpace();
  const spaceScope = activeSpaceId || getStoredSpaceId() || "default";

  const [filters, setFilters] = useState<SearchFilterState>(() =>
    parseSearchQueryParams(searchParams),
  );
  const [searchInput, setSearchInput] = useState(() => filters.query);
  usePageTitle(filters.query.trim() ? `Search: ${filters.query.trim()}` : "Search");

  const currentSearchCacheKey = `${spaceScope}::${buildSearchQueryParams(filters).toString()}`;
  const initialHasCriteria = hasAnySearchCriteria(filters);
  const initialCachedResults =
    isPop && initialHasCriteria
      ? searchResultsCache.get(currentSearchCacheKey)
      : undefined;
  const initialMeta = searchMetadataCache.get(spaceScope);

  const [peopleList, setPeopleList] = useState<PersonRecord[]>(
    () => initialMeta?.peopleList ?? [],
  );
  const [peopleHasMore, setPeopleHasMore] = useState(
    () => initialMeta?.peopleHasMore ?? false,
  );
  const [exploreHighlights, setExploreHighlights] =
    useState<ExploreHighlightsResponse | null>(
      () => initialMeta?.exploreHighlights ?? null,
    );
  const [topPlaces, setTopPlaces] = useState<PlaceSummary[]>(
    () => initialMeta?.topPlaces ?? [],
  );
  const [gearOptions, setGearOptions] = useState<MediaGearFilterOptionsResponse>(
    () =>
      initialMeta?.gearOptions ?? {
        makes: [],
        models: [],
        lenses: [],
        combinations: [],
      },
  );
  const [locationOptions, setLocationOptions] =
    useState<MediaLocationFilterOptionsResponse>(
      () =>
        initialMeta?.locationOptions ?? {
          countries: [],
          states: [],
          cities: [],
          combinations: [],
        },
    );

  // Results & Pagination state
  const [groups, setGroups] = useState<MediaTimelineGroup[]>(
    () => initialCachedResults?.groups ?? [],
  );
  const [totalItems, setTotalItems] = useState(
    () => initialCachedResults?.totalItems ?? 0,
  );
  const [nextCursor, setNextCursor] = useState<string | null>(
    () => initialCachedResults?.nextCursor ?? null,
  );
  const [hasMore, setHasMore] = useState(
    () => initialCachedResults?.hasMore ?? false,
  );
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestIdRef = useRef(0);
  const lastWrittenParamsRef = useRef<string>(searchParams.toString());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const hydratedSearchKeyRef = useRef<string | null>(
    initialCachedResults ? currentSearchCacheKey : null,
  );
  const committedSearchKeyRef = useRef<string | null>(
    initialCachedResults ? currentSearchCacheKey : null,
  );
  const restoredScrollYRef = useRef<number>(initialCachedResults?.scrollY ?? 0);

  // Selection & Bulk Actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [tagPersonOpen, setTagPersonOpen] = useState(false);
  const [bulkMetaModal, setBulkMetaModal] = useState<BulkMetadataMode | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);
  const [similarSourcePhoto, setSimilarSourcePhoto] = useState<MediaItemRecord | null>(null);
  const [saveSmartOpen, setSaveSmartOpen] = useState(false);
  const [smartName, setSmartName] = useState("");
  const [smartDesc, setSmartDesc] = useState("");
  const [savingSmart, setSavingSmart] = useState(false);

  // Load source media metadata when searching visually similar items
  useEffect(() => {
    const sourceId = filters.similarToId;
    if (!sourceId) {
      setSimilarSourcePhoto(null);
      return;
    }
    let cancelled = false;
    api.photos
      .getById(sourceId)
      .then((item) => {
        if (!cancelled) setSimilarSourcePhoto(item);
      })
      .catch(() => {
        if (!cancelled) setSimilarSourcePhoto(null);
      });
    return () => {
      cancelled = true;
    };
  }, [filters.similarToId]);

  // Sync URL params when navigated to /search from AppLayout navbar or browser back/forward
  useEffect(() => {
    const raw = searchParams.toString();
    if (raw === lastWrittenParamsRef.current) return;
    lastWrittenParamsRef.current = raw;
    const parsed = parseSearchQueryParams(searchParams);
    setFilters(parsed);
    setSearchInput(parsed.query);
  }, [searchParams]);

  // Debounce text input updates into filters.query
  useEffect(() => {
    if (searchInput === filters.query) return;
    const timer = window.setTimeout(() => {
      setFilters((prev) => ({ ...prev, query: searchInput }));
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput, filters.query]);

  // Persist filters back to URL params cleanly
  useEffect(() => {
    const next = buildSearchQueryParams(filters);
    const nextStr = next.toString();
    if (nextStr !== searchParams.toString()) {
      lastWrittenParamsRef.current = nextStr;
      setSearchParams(next, { replace: true });
    }
  }, [filters, searchParams, setSearchParams]);

  // Load People avatars, Explore highlights & top Places once per space
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.people.list({ includeHidden: false, page: 1, limit: 60 }),
      api.explore.getHighlights(),
      api.explore.listPlaces({ page: 1, limit: 6 }),
    ])
      .then(([peopleRes, highlightsRes, placesRes]) => {
        if (!cancelled) {
          setPeopleList(peopleRes.items);
          setPeopleHasMore(peopleRes.pagination.hasNext);
          setExploreHighlights(highlightsRes);
          setTopPlaces(placesRes.items);
          const prevMeta = searchMetadataCache.peek(spaceScope);
          searchMetadataCache.set(spaceScope, {
            peopleList: peopleRes.items,
            peopleHasMore: peopleRes.pagination.hasNext,
            exploreHighlights: highlightsRes,
            topPlaces: placesRes.items,
            gearOptions: prevMeta?.gearOptions ?? {
              makes: [],
              models: [],
              lenses: [],
              combinations: [],
            },
            locationOptions: prevMeta?.locationOptions ?? {
              countries: [],
              states: [],
              cities: [],
              combinations: [],
            },
          });
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      cancelled = true;
    };
  }, [activeSpaceId, spaceScope]);

  // Load available camera gear & place filter options for current library scope
  useEffect(() => {
    let cancelled = false;
    const scopeQuery = {
      view: filters.libraryScope,
      favoriteOnly: filters.favoriteOnly || undefined,
    };
    Promise.all([
      api.photos.getGearFilterOptions(scopeQuery),
      api.photos.getLocationFilterOptions(scopeQuery),
    ])
      .then(([gearRes, locationRes]) => {
        if (!cancelled) {
          setGearOptions(gearRes);
          setLocationOptions(locationRes);
          const prevMeta = searchMetadataCache.peek(spaceScope);
          searchMetadataCache.set(spaceScope, {
            peopleList: prevMeta?.peopleList ?? [],
            peopleHasMore: prevMeta?.peopleHasMore ?? false,
            exploreHighlights: prevMeta?.exploreHighlights ?? null,
            topPlaces: prevMeta?.topPlaces ?? [],
            gearOptions: gearRes,
            locationOptions: locationRes,
          });
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      cancelled = true;
    };
  }, [filters.libraryScope, filters.favoriteOnly]);

  const hasSearchCriteria = useMemo(() => hasAnySearchCriteria(filters), [filters]);

  const executeSearch = useCallback(
    async (cursor?: string, options?: { silent?: boolean }) => {
      if (!hasSearchCriteria) {
        committedSearchKeyRef.current = null;
        setGroups([]);
        setTotalItems(0);
        setNextCursor(null);
        setHasMore(false);
        setLoading(false);
        return;
      }

      const currentReqId = ++requestIdRef.current;
      const isAppending = Boolean(cursor);
      if (isAppending) setLoadingMore(true);
      else if (!options?.silent) setLoading(true);

      const { dateFrom, dateTo } = resolveDateRange(
        filters.datePreset,
        filters.customFrom,
        filters.customTo,
      );

      try {
        const res =
          filters.similarToId && filters.similarRegion
            ? await api.ml.searchByRegion({
                mediaId: filters.similarToId,
                crop: filters.similarRegion,
                view: filters.libraryScope,
                limit: 160,
              })
            : await api.photos.getTimeline({
                cursor,
                limit: 60,
                view: filters.libraryScope,
                favoriteOnly: filters.favoriteOnly || undefined,
                hasOcr: filters.hasOcr || undefined,
                search: filters.query.trim() || undefined,
                searchType: filters.searchType,
                similarToId: filters.similarToId || undefined,
                personIds: filters.personIds.length > 0 ? filters.personIds : undefined,
                dateFrom,
                dateTo,
                mediaType: filters.mediaMode !== "all" ? filters.mediaMode : undefined,
                cameraMake: filters.cameraMake || undefined,
                cameraModel: filters.cameraModel || undefined,
                lensModel: filters.lensModel || undefined,
                locationCountry: filters.locationCountry || undefined,
                locationState: filters.locationState || undefined,
                locationCity: filters.locationCity || undefined,
              });

        if (currentReqId !== requestIdRef.current) return;

        if (isAppending) {
          setGroups((prev) => mergeTimelineGroups(prev, res.groups));
        } else {
          setGroups(res.groups);
          setSelectedIds(new Set());
        }

        if (!isAppending || res.totalItems >= 0) {
          setTotalItems(res.totalItems);
        }
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        committedSearchKeyRef.current = currentSearchCacheKey;
      } catch (err: unknown) {
        if (currentReqId === requestIdRef.current) {
          toastError(err instanceof Error ? err.message : "Search failed");
          if (!isAppending) {
            setGroups([]);
            setTotalItems(0);
            setNextCursor(null);
            setHasMore(false);
          }
        }
      } finally {
        if (currentReqId === requestIdRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [currentSearchCacheKey, hasSearchCriteria, filters, toastError],
  );

  // Restore scroll position resiliently on Back/Forward
  useEffect(() => {
    const savedY = restoredScrollYRef.current;
    if (savedY > 0 && scrollContainerRef.current) {
      return restoreScrollElementResilient(scrollContainerRef.current, savedY);
    }
    return undefined;
  }, []);

  // Persist committed search results to Space-scoped LRU cache
  useEffect(() => {
    if (
      !hasSearchCriteria ||
      loading ||
      committedSearchKeyRef.current !== currentSearchCacheKey
    ) {
      return;
    }
    const existing = searchResultsCache.peek(currentSearchCacheKey);
    searchResultsCache.set(currentSearchCacheKey, {
      groups,
      totalItems,
      nextCursor,
      hasMore,
      scrollY: scrollContainerRef.current?.scrollTop ?? existing?.scrollY ?? 0,
      dirty: false,
    });
  }, [
    currentSearchCacheKey,
    groups,
    hasMore,
    hasSearchCriteria,
    loading,
    nextCursor,
    totalItems,
  ]);

  useEffect(() => {
    if (hydratedSearchKeyRef.current === currentSearchCacheKey) {
      hydratedSearchKeyRef.current = null;
      if (initialCachedResults?.dirty) {
        void executeSearch(undefined, { silent: true });
      }
      return;
    }
    void executeSearch();
  }, [currentSearchCacheKey, executeSearch, initialCachedResults?.dirty]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (committedSearchKeyRef.current === currentSearchCacheKey) {
      const existing = searchResultsCache.peek(currentSearchCacheKey);
      if (existing) {
        existing.scrollY = scrollTop;
      }
    }
    if (
      scrollHeight - scrollTop - clientHeight < 600 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void executeSearch(nextCursor);
    }
  };

  const resetAllFilters = () => {
    setSearchInput("");
    setFilters(DEFAULT_SEARCH_FILTERS);
    setSelectedIds(new Set());
  };

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Selection Handlers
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

  const clearSelection = () => setSelectedIds(new Set());

  const allSelectedAreFavorite = useMemo(() => {
    if (selectedIds.size === 0) return false;
    const byId = new Map(allPhotos.map((p) => [p.id, p]));
    for (const id of selectedIds) {
      if (!byId.get(id)?.isFavorite) return false;
    }
    return true;
  }, [allPhotos, selectedIds]);

  const removeIdsFromView = useCallback((idsToRemove: string[]) => {
    const removeSet = new Set(idsToRemove);
    setGroups((prev) => removeMediaIdsFromGroups(prev, removeSet));
    setTotalItems((n) => Math.max(0, n - idsToRemove.length));
  }, []);

  useMediaSseSync({
    enabled: hasSearchCriteria,
    activeSpaceId,
    items: allPhotos,
    viewMode:
      filters.libraryScope === MediaTimelineView.ARCHIVE
        ? "archive"
        : filters.libraryScope === MediaTimelineView.TRASH
          ? "trash"
          : "library",
    listenScanEvents: true,
    onPatchItems: (updatedItems) => {
      const byId = new Map(updatedItems.map((item) => [item.id, item]));
      const removedIds: string[] = [];
      for (const item of updatedItems) {
        if (filters.favoriteOnly && !item.isFavorite) {
          removedIds.push(item.id);
        }
      }
      if (removedIds.length > 0) {
        removeIdsFromView(removedIds);
      }
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) => byId.get(i.id) ?? i),
        })),
      );
    },
    onRemoveIds: (ids) => removeIdsFromView(Array.from(ids)),
    onReload: () => {
      if (hasSearchCriteria) {
        void executeSearch(undefined, { silent: true });
      }
    },
  });

  const handleBulkFavorite = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const nextFav = !allSelectedAreFavorite;
    const idSet = new Set(ids);
    try {
      await api.photos.bulkUpdate({ ids, isFavorite: nextFav });
      if (filters.favoriteOnly && !nextFav) {
        removeIdsFromView(ids);
      } else {
        setGroups((prev) =>
          prev.map((g) => ({
            ...g,
            items: g.items.map((i) =>
              idSet.has(i.id) ? { ...i, isFavorite: nextFav } : i,
            ),
          })),
        );
      }
      clearSelection();
      toastSuccess(
        nextFav
          ? `Added ${ids.length} item(s) to Favorites`
          : `Removed ${ids.length} item(s) from Favorites`,
      );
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
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) => (idSet.has(i.id) ? { ...i, rating } : i)),
        })),
      );
      clearSelection();
      toastSuccess(
        rating > 0
          ? `Rated ${ids.length} item(s) ${rating} star${rating > 1 ? "s" : ""}`
          : `Cleared rating on ${ids.length} item(s)`,
      );
    } catch {
      toastError("Failed to update rating");
    } finally {
      setBulkBusy(false);
    }
  };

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

  const handleBulkUnarchive = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isArchived: false });
      removeIdsFromView(ids);
      clearSelection();
      toastSuccess(`Unarchived ${ids.length} item(s)`);
    } catch {
      toastError("Failed to unarchive selected items");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRestore = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: false });
      removeIdsFromView(ids);
      clearSelection();
      toastSuccess(`Restored ${ids.length} item(s)`);
    } catch {
      toastError("Failed to restore selected items");
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDeleteForever = async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.permanentlyDelete(ids);
      removeIdsFromView(ids);
      clearSelection();
      toastSuccess(`Permanently deleted ${ids.length} item(s)`);
    } catch {
      toastError("Failed to delete selected items");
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

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="fixed inset-0 overflow-y-auto bg-canvas text-content-primary"
    >
      {/* Navbar with Centered Search Box + Focus Mega Menu */}
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-canvas/92 backdrop-blur-xl px-4 sm:px-6 min-h-16 py-2 flex items-center justify-between gap-3">
        {/* Left: Back, Logo & Space Switcher */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => backNav.goBack(navigate)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface hover:bg-surface-hover px-3 py-1.5 text-xs font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
            title={backNav.label}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">{backNav.label}</span>
          </button>
          <div className="hidden lg:block">
            <AppLogo size={24} showText={false} />
          </div>
          {spaces.length > 0 && (
            <label className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-2.5 py-1 text-xs text-content-secondary">
              <Layers className="h-3.5 w-3.5 text-accent shrink-0" />
              <select
                value={activeSpaceId || ""}
                onChange={(e) => selectSpace(e.target.value)}
                aria-label="Active Space"
                className="bg-transparent text-xs font-medium text-content-primary focus:outline-none cursor-pointer max-w-28"
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id} className="bg-elevated text-content-primary">
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Center: Shared GlobalSearchBar with Mega Menu */}
        <GlobalSearchBar
          filters={filters}
          inputValue={searchInput}
          onInputChange={setSearchInput}
          onFiltersChange={(next) => {
            if (next.query !== searchInput) setSearchInput(next.query);
            setFilters(next);
          }}
          onSubmitSearch={(next) => {
            setSearchInput(next.query);
            setFilters(next);
          }}
          peopleOptions={peopleList}
          peopleHasMore={peopleHasMore}
          gearOptions={gearOptions}
          locationOptions={locationOptions}
          className="flex-1 max-w-2xl mx-auto min-w-0"
        />

        {/* Right: Navigation Shortcuts */}
        <nav className="hidden lg:flex items-center gap-0.5 shrink-0">
          {[
            { label: "Photos", path: "/photos" },
            { label: "Explore", path: "/explore" },
            { label: "Map", path: "/map" },
            { label: "Albums", path: "/albums" },
            { label: "Folders", path: "/folders" },
          ].map((nav) => (
            <button
              key={nav.path}
              type="button"
              onClick={() => navigate(nav.path)}
              className="rounded-full px-2.5 py-1.5 text-xs font-medium text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            >
              {nav.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Results (Full-Width Edge-to-Edge) / Quick Discovery */}
      <main
        className={
          hasSearchCriteria
            ? "w-full px-2 sm:px-4 pt-3 pb-28"
            : "max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-28"
        }
      >
        {filters.similarToId && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-accent-border bg-accent-subtle/50 p-2.5 sm:px-3.5 text-xs">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                disabled={!similarSourcePhoto}
                onClick={() => {
                  if (similarSourcePhoto) setLightboxPhoto(similarSourcePhoto);
                }}
                className={`h-14 w-14 sm:h-16 sm:w-16 rounded-xl overflow-hidden bg-surface border border-border-default shrink-0 relative group ${
                  similarSourcePhoto ? "cursor-pointer hover:border-accent" : "cursor-default"
                }`}
                title={
                  similarSourcePhoto
                    ? "Open source image in viewer"
                    : filters.similarToName || filters.similarToId
                }
              >
                <img
                  src={api.photos.getThumbnailUrl(
                    filters.similarToId,
                    "small",
                    similarSourcePhoto?.updatedAt,
                  )}
                  alt={
                    similarSourcePhoto?.filename ||
                    filters.similarToName ||
                    "Source image"
                  }
                  className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                />
                {filters.similarRegion && (
                  <div
                    style={{
                      left: `${filters.similarRegion.x * 100}%`,
                      top: `${filters.similarRegion.y * 100}%`,
                      width: `${filters.similarRegion.width * 100}%`,
                      height: `${filters.similarRegion.height * 100}%`,
                    }}
                    className="pointer-events-none absolute border-2 border-accent bg-accent/20 shadow-sm"
                  />
                )}
              </button>
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-accent">
                  <ScanSearch className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {filters.similarRegion
                      ? "Visually similar to selected region"
                      : "Visually similar to"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm font-semibold text-content-primary truncate">
                  {similarSourcePhoto?.title ||
                    similarSourcePhoto?.filename ||
                    filters.similarToName ||
                    filters.similarToId}
                </p>
                {similarSourcePhoto && (
                  <p className="text-[11px] text-content-muted truncate">
                    {similarSourcePhoto.width && similarSourcePhoto.height
                      ? `${similarSourcePhoto.width} × ${similarSourcePhoto.height} · `
                      : ""}
                    Click thumbnail to view original
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  similarToId: "",
                  similarToName: "",
                  similarRegion: null,
                }))
              }
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-content-secondary hover:text-content-primary hover:bg-surface-hover cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}
        {filters.hasOcr && !filters.similarToId && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl border border-accent-border bg-accent-subtle/50 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="h-4 w-4 text-accent shrink-0" />
              <span className="text-content-primary font-medium truncate">
                Showing media with detected text (OCR)
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, hasOcr: false }))}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-content-secondary hover:text-content-primary hover:bg-surface-hover cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        )}
        {!hasSearchCriteria ? (
          <div className="space-y-8 py-2">
            {/* Quick Filter Shortcuts */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  Quick Filters
                </h2>
                <span className="text-xs text-content-muted hidden sm:inline">
                  Focus the search bar above to combine Type, Place, People &amp; Gear filters
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFilters((prev) => ({ ...prev, favoriteOnly: true }))}
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <Heart className="h-3.5 w-3.5 text-danger fill-current" />
                  <span>Favorites</span>
                  {exploreHighlights && (
                    <span className="text-[11px] font-mono text-content-muted">
                      ({exploreHighlights.totalFavorites})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, mediaMode: MediaType.VIDEO }))
                  }
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <Video className="h-3.5 w-3.5 text-accent" />
                  <span>Videos</span>
                  {exploreHighlights && (
                    <span className="text-[11px] font-mono text-content-muted">
                      ({exploreHighlights.totalVideos})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, mediaMode: MediaType.PHOTO }))
                  }
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-accent" />
                  <span>Photos</span>
                  {exploreHighlights && (
                    <span className="text-[11px] font-mono text-content-muted">
                      ({exploreHighlights.totalPhotos})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, datePreset: "last-30-days" }))
                  }
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <Calendar className="h-3.5 w-3.5 text-accent" />
                  <span>Last 30 Days</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({ ...prev, datePreset: "this-year" }))
                  }
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <Calendar className="h-3.5 w-3.5 text-accent" />
                  <span>This Year</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFilters((prev) => ({
                      ...prev,
                      libraryScope: MediaTimelineView.ARCHIVE,
                    }))
                  }
                  className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                >
                  <Archive className="h-3.5 w-3.5 text-content-muted" />
                  <span>Archive</span>
                </button>

                {exploreHighlights && exploreHighlights.totalWithOcr > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, hasOcr: true }))}
                    className="inline-flex items-center gap-2 rounded-2xl border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2.5 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 text-accent" />
                    <span>Documents &amp; Text</span>
                    <span className="text-[11px] font-mono text-content-muted">
                      ({exploreHighlights.totalWithOcr})
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* Places Discovery */}
            {topPlaces.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-accent" />
                  Places
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                  {topPlaces.slice(0, 6).map((place) => {
                    const thumb = place.coverMediaId
                      ? api.photos.getThumbnailUrl(place.coverMediaId, "small")
                      : null;
                    return (
                      <button
                        key={`${place.country}-${place.state || ""}-${place.city}`}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            locationCountry: place.country,
                            locationState: place.state || "",
                            locationCity: place.city,
                          }))
                        }
                        className="group overflow-hidden rounded-2xl border border-border-default bg-surface hover:border-accent transition-all cursor-pointer flex flex-col text-left"
                      >
                        <div className="relative aspect-4/3 w-full overflow-hidden bg-elevated">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={place.label}
                              loading="lazy"
                              className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-content-subtle">
                              <MapPin className="h-5 w-5" />
                            </div>
                          )}
                          <span className="absolute right-2 top-2 rounded-full bg-overlay px-2 py-0.5 text-[10px] font-mono font-semibold text-content-primary backdrop-blur-xs">
                            {place.count}
                          </span>
                        </div>
                        <div className="p-2.5 min-w-0 w-full">
                          <div className="text-xs font-semibold text-content-primary truncate group-hover:text-accent transition-colors">
                            {place.city}
                          </div>
                          <div className="text-[11px] text-content-muted truncate">
                            {place.state && place.state !== place.city
                              ? `${place.state}, ${place.country}`
                              : place.country}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* People Discovery */}
            {peopleList.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                  <Users className="h-3.5 w-3.5 text-accent" />
                  People
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2.5">
                  {peopleList.slice(0, 8).map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          personIds: [person.id],
                        }))
                      }
                      className="group flex flex-col items-center gap-1.5 rounded-2xl border border-border-default bg-surface hover:border-accent p-3 transition-all cursor-pointer"
                    >
                      <div className="h-12 w-12 rounded-full overflow-hidden border border-border-default bg-muted shrink-0">
                        {person.thumbnailMediaId ? (
                          <img
                            src={api.people.getAvatarUrl(
                              person.id,
                              person.representativeFaceId || person.updatedAt,
                            )}
                            alt={person.name || "Person"}
                            className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-content-subtle">
                            <User className="h-5 w-5" />
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] font-semibold text-content-primary truncate w-full text-center group-hover:text-accent transition-colors">
                        {person.name || "Unnamed"}
                      </span>
                      <span className="text-[10px] text-content-muted">
                        {person.mediaCount}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Cameras Discovery */}
            {gearOptions.models.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                  <Camera className="h-3.5 w-3.5 text-accent" />
                  Cameras
                </h2>
                <div className="flex flex-wrap gap-2">
                  {gearOptions.models.slice(0, 8).map((model) => (
                    <button
                      key={model}
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({ ...prev, cameraModel: model }))
                      }
                      className="inline-flex items-center gap-2 rounded-full border border-border-default bg-surface hover:border-accent hover:text-accent px-3.5 py-1.5 text-xs font-medium text-content-secondary transition-colors cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5 text-accent" />
                      <span>{model}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : loading && groups.length === 0 ? (
          <div className="space-y-4 py-4">
            <Skeleton className="h-5 w-44 rounded-md" />
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1">
              {Array.from({ length: 18 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-[3px]" />
              ))}
            </div>
          </div>
        ) : groups.length === 0 ? (
          <div className="py-12 space-y-4 text-center">
            <EmptyState
              icon={<ImageIcon className="h-7 w-7 text-content-muted" />}
              title="No matching results"
              description="Try adjusting your search keywords, changing the Search Type, or clearing one of the active filters."
              actionLabel="Reset Filters"
              onAction={resetAllFilters}
            />
            {!filters.similarToId &&
              filters.libraryScope !== MediaTimelineView.TRASH && (
                <div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSmartName(filters.query.trim() || "");
                      setSmartDesc("");
                      setSaveSmartOpen(true);
                    }}
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    <span>Save as Smart Album</span>
                  </Button>
                </div>
              )}
          </div>
        ) : (
          <div className="space-y-4">
            {loading && (
              <div
                role="status"
                aria-label="Searching"
                className="h-0.5 w-full overflow-hidden rounded-full bg-accent-subtle"
              >
                <div className="h-full w-full animate-pulse bg-accent" />
              </div>
            )}
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-content-muted">
                  Found{" "}
                  <strong className="text-content-primary">
                    {totalItems.toLocaleString()}
                  </strong>{" "}
                  matching item{totalItems === 1 ? "" : "s"}
                </span>
                {loading && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-subtle px-2 py-0.5 text-[11px] font-medium text-accent">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Searching...</span>
                  </span>
                )}
              </div>
              {!filters.similarToId &&
                filters.libraryScope !== MediaTimelineView.TRASH && (
                  <button
                    type="button"
                    onClick={() => {
                      setSmartName(filters.query.trim() || "");
                      setSmartDesc("");
                      setSaveSmartOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-3 py-1 text-xs font-medium text-content-primary transition-colors cursor-pointer"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5 text-accent" />
                    <span>Save as Smart Album</span>
                  </button>
                )}
            </div>

            <div
              className={
                loading
                  ? "opacity-60 transition-opacity duration-150"
                  : "transition-opacity duration-150"
              }
            >
              {groups.map((group) => (
                <section key={group.dateKey} className="mb-6">
                  <MediaDateGroupHeader
                    group={group}
                    selectedIds={selectedIds}
                    onToggleGroup={toggleSelectGroup}
                    className="py-2 px-1"
                  />

                  <JustifiedMediaGrid
                    items={group.items}
                    selectedIds={selectedIds}
                    onClickItem={setLightboxPhoto}
                    onSelectItem={toggleSelectPhoto}
                    onToggleFavorite={handleToggleFavorite}
                  />
                </section>
              ))}
            </div>

            {loadingMore && (
              <div className="flex justify-center py-6">
                <Skeleton className="h-8 w-32 rounded-full" />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Bulk Selection Pill */}
      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={allPhotos.filter((p) => selectedIds.has(p.id))}
        totalLoadedCount={allPhotos.length}
        mode={
          filters.libraryScope === MediaTimelineView.ARCHIVE
            ? "archive"
            : filters.libraryScope === MediaTimelineView.TRASH
              ? "trash"
              : "library"
        }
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
          triggerSelectedZipDownload(selectedIds, toastError, "search-results")
        }
        onArchive={() => void handleBulkArchive()}
        onUnarchive={() => void handleBulkUnarchive()}
        onTrash={() => void handleBulkTrash()}
        onRestore={() => void handleBulkRestore()}
        onDeleteForever={() => void handleBulkDeleteForever()}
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
        onUpdated={() => clearSelection()}
      />

      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allPhotos}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            setGroups((prev) =>
              prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              })),
            );
            setSimilarSourcePhoto((prev) =>
              prev && prev.id === updated.id ? updated : prev,
            );
            setLightboxPhoto(updated);
          }}
          onPhotoRemoved={(removedId) => removeIdsFromView([removedId])}
        />
      )}

      <Modal
        isOpen={saveSmartOpen}
        onClose={() => setSaveSmartOpen(false)}
        title="Save Search as Smart Album"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!smartName.trim()) return;
            const dateBounds = resolveDateRange(
              filters.datePreset,
              filters.customFrom,
              filters.customTo,
            );
            const smartQuery: SmartAlbumRule = {
              ...(filters.query.trim()
                ? {
                    search: filters.query.trim(),
                    searchType: filters.searchType,
                  }
                : {}),
              ...(filters.favoriteOnly ? { favoriteOnly: true } : {}),
              ...(filters.hasOcr ? { hasOcr: true } : {}),
              ...(filters.mediaMode !== "all"
                ? { mediaType: filters.mediaMode }
                : {}),
              ...(filters.personIds.length > 0
                ? { personIds: filters.personIds }
                : {}),
              ...(filters.cameraMake ? { cameraMake: filters.cameraMake } : {}),
              ...(filters.cameraModel ? { cameraModel: filters.cameraModel } : {}),
              ...(filters.lensModel ? { lensModel: filters.lensModel } : {}),
              ...(filters.locationCountry
                ? { locationCountry: filters.locationCountry }
                : {}),
              ...(filters.locationState
                ? { locationState: filters.locationState }
                : {}),
              ...(filters.locationCity
                ? { locationCity: filters.locationCity }
                : {}),
              ...(dateBounds.dateFrom ? { dateFrom: dateBounds.dateFrom } : {}),
              ...(dateBounds.dateTo ? { dateTo: dateBounds.dateTo } : {}),
              ...(filters.libraryScope === MediaTimelineView.ARCHIVE
                ? { includeArchived: true }
                : {}),
            };
            setSavingSmart(true);
            try {
              const created = await api.albums.create({
                name: smartName.trim(),
                description: smartDesc.trim() || undefined,
                smartQuery,
              });
              toastSuccess(`Saved smart album "${created.name}"`);
              setSaveSmartOpen(false);
              setSmartName("");
              setSmartDesc("");
            } catch {
              toastError("Failed to save smart album");
            } finally {
              setSavingSmart(false);
            }
          }}
          className="space-y-4"
        >
          <p className="text-xs text-content-muted">
            Smart albums stay up to date automatically whenever new photos or
            videos match these filters.
          </p>
          <Input
            label="Smart Album Name"
            placeholder="e.g. Vacation in Japan, Receipts 2026"
            value={smartName}
            onChange={(e) => setSmartName(e.target.value)}
            required
          />
          <Textarea
            label="Description (Optional)"
            value={smartDesc}
            onChange={(e) => setSmartDesc(e.target.value)}
            rows={2}
            placeholder="Notes about what this collection tracks..."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveSmartOpen(false)}
              disabled={savingSmart}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={savingSmart}>
              Save Smart Album
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
