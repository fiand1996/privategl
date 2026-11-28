import {
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MediaTimelineView,
  MediaType,
  MlEngineStatusResponse,
  PersonRecord,
} from "@repo/contracts";
import {
  Archive,
  ArrowLeft,
  Calendar,
  Camera,
  Check,
  Film,
  Heart,
  Image as ImageIcon,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  Users,
  Video,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../../common/lib/api-client";
import { useSpace } from "../../../context/SpaceContext";
import {
  buildSearchQueryParams,
  countAdvancedFilters,
  DatePreset,
  DEFAULT_SEARCH_FILTERS,
  FilterPopoverKey,
  hasAnySearchCriteria,
  SEARCH_TYPE_OPTIONS,
  SearchFilterState,
} from "../types";

interface GlobalSearchBarProps {
  /** Current search filters when inside SearchView */
  filters?: SearchFilterState;
  /** Controlled text input value (optional when using live debounced SearchView state) */
  inputValue?: string;
  /** Called immediately on keystrokes when SearchView controls input state */
  onInputChange?: (value: string) => void;
  /** Called when filters change live inside SearchView */
  onFiltersChange?: (next: SearchFilterState) => void;
  /** Called when submitting search from outside SearchView (defaults to navigating to /search?...) */
  onSubmitSearch?: (next: SearchFilterState) => void;
  /** Preloaded metadata lists to avoid duplicate fetches when SearchView already loaded them */
  peopleOptions?: PersonRecord[];
  peopleHasMore?: boolean;
  gearOptions?: MediaGearFilterOptionsResponse;
  locationOptions?: MediaLocationFilterOptionsResponse;
  /** Controls horizontal anchor of the mega menu relative to the search box */
  dropdownAlign?: "center" | "left";
  /** Mobile full-width expanded mode controlled by AppLayout */
  mobileExpanded?: boolean;
  onMobileClose?: () => void;
  className?: string;
}

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  filters,
  inputValue,
  onInputChange,
  onFiltersChange,
  onSubmitSearch,
  peopleOptions: externalPeople,
  peopleHasMore: externalPeopleHasMore,
  gearOptions: externalGear,
  locationOptions: externalLocations,
  dropdownAlign = "center",
  mobileExpanded = false,
  onMobileClose,
  className = "",
}) => {
  const navigate = useNavigate();
  const { activeSpaceId } = useSpace();
  const isControlled = Boolean(filters && onFiltersChange);

  const [localFilters, setLocalFilters] = useState<SearchFilterState>(
    DEFAULT_SEARCH_FILTERS,
  );
  const currentFilters = filters ?? localFilters;
  const displayedQuery = inputValue !== undefined ? inputValue : currentFilters.query;

  const [megaMenuOpen, setMegaMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterPopoverKey>("type");
  const [peopleFilter, setPeopleFilter] = useState("");
  const [debouncedPeopleFilter, setDebouncedPeopleFilter] = useState("");
  const [mlStatus, setMlStatus] = useState<MlEngineStatusResponse | null>(null);

  const [fetchedPeople, setFetchedPeople] = useState<PersonRecord[]>([]);
  const [peoplePage, setPeoplePage] = useState(1);
  const [serverPeopleHasMore, setServerPeopleHasMore] = useState(false);
  const [loadingMorePeople, setLoadingMorePeople] = useState(false);
  const [usingServerPeople, setUsingServerPeople] = useState(false);
  const [fetchedGear, setFetchedGear] = useState<MediaGearFilterOptionsResponse>({
    makes: [],
    models: [],
    lenses: [],
    combinations: [],
  });
  const [fetchedLocations, setFetchedLocations] =
    useState<MediaLocationFilterOptionsResponse>({
      countries: [],
      states: [],
      cities: [],
      combinations: [],
    });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevPeopleSearchRef = useRef("");

  const peopleList =
    externalPeople && !usingServerPeople ? externalPeople : fetchedPeople;
  const effectivePeopleHasMore =
    externalPeople && !usingServerPeople
      ? Boolean(externalPeopleHasMore)
      : serverPeopleHasMore;
  const gearOptions = externalGear ?? fetchedGear;
  const locationOptions = externalLocations ?? fetchedLocations;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedPeopleFilter(peopleFilter.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [peopleFilter]);

  // Lazy-fetch filter options when Mega Menu is opened outside SearchView
  useEffect(() => {
    if (isControlled || !megaMenuOpen) return;
    let cancelled = false;
    const scopeQuery = {
      view: currentFilters.libraryScope,
      favoriteOnly: currentFilters.favoriteOnly || undefined,
    };
    Promise.all([
      api.people.list({ includeHidden: false, page: 1, limit: 60 }),
      api.photos.getGearFilterOptions(scopeQuery),
      api.photos.getLocationFilterOptions(scopeQuery),
    ])
      .then(([p, g, l]) => {
        if (!cancelled) {
          setUsingServerPeople(false);
          setFetchedPeople(p.items);
          setPeoplePage(p.pagination.page);
          setServerPeopleHasMore(p.pagination.hasNext);
          setFetchedGear(g);
          setFetchedLocations(l);
        }
      })
      .catch(() => {
        // silent fallback if offline
      });
    return () => {
      cancelled = true;
    };
  }, [
    isControlled,
    megaMenuOpen,
    activeSpaceId,
    currentFilters.libraryScope,
    currentFilters.favoriteOnly,
  ]);

  // Server-side People search inside People tab (supports >60 profiles cleanly)
  useEffect(() => {
    if (!megaMenuOpen || activeTab !== "people") return;
    if (!debouncedPeopleFilter) {
      const hadSearch = prevPeopleSearchRef.current !== "";
      prevPeopleSearchRef.current = "";
      if (!hadSearch) return;
      if (externalPeople) {
        setUsingServerPeople(false);
        setPeoplePage(1);
        return;
      }
    }
    prevPeopleSearchRef.current = debouncedPeopleFilter;
    let cancelled = false;
    api.people
      .list({
        includeHidden: false,
        page: 1,
        limit: 60,
        search: debouncedPeopleFilter || undefined,
      })
      .then((res) => {
        if (!cancelled) {
          setUsingServerPeople(Boolean(debouncedPeopleFilter));
          setFetchedPeople(res.items);
          setPeoplePage(res.pagination.page);
          setServerPeopleHasMore(res.pagination.hasNext);
        }
      })
      .catch(() => {
        // fallback to loaded client items
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, debouncedPeopleFilter, externalPeople, megaMenuOpen, activeSpaceId]);

  const handleLoadMorePeople = useCallback(async () => {
    if (loadingMorePeople || !effectivePeopleHasMore) return;
    setLoadingMorePeople(true);
    try {
      const nextPage = usingServerPeople || !externalPeople ? peoplePage + 1 : 2;
      const res = await api.people.list({
        includeHidden: false,
        page: nextPage,
        limit: 60,
        search: debouncedPeopleFilter || undefined,
      });
      const base =
        usingServerPeople || !externalPeople ? fetchedPeople : externalPeople;
      const seen = new Set(base.map((p) => p.id));
      const merged = [...base, ...res.items.filter((p) => !seen.has(p.id))];
      setUsingServerPeople(true);
      setFetchedPeople(merged);
      setPeoplePage(res.pagination.page);
      setServerPeopleHasMore(res.pagination.hasNext);
    } catch {
      // silent fallback
    } finally {
      setLoadingMorePeople(false);
    }
  }, [
    debouncedPeopleFilter,
    effectivePeopleHasMore,
    externalPeople,
    fetchedPeople,
    loadingMorePeople,
    peoplePage,
    usingServerPeople,
  ]);

  useEffect(() => {
    if (!megaMenuOpen) return;
    let cancelled = false;
    api.ml
      .getStatus()
      .then((res) => {
        if (!cancelled) setMlStatus(res);
      })
      .catch(() => {
        if (!cancelled) setMlStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [megaMenuOpen, activeSpaceId]);

  // Reset draft filters when Space changes while in AppLayout
  useEffect(() => {
    if (!isControlled) {
      setLocalFilters(DEFAULT_SEARCH_FILTERS);
    }
  }, [isControlled, activeSpaceId]);

  // Auto-focus input & open Mega Menu when expanded on mobile
  useEffect(() => {
    if (!mobileExpanded) return;
    setMegaMenuOpen(true);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mobileExpanded]);

  // Close Mega Menu cleanly on Escape key or outside click
  useEffect(() => {
    if (!megaMenuOpen && !mobileExpanded) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMegaMenuOpen(false);
        inputRef.current?.blur();
        onMobileClose?.();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMegaMenuOpen(false);
        onMobileClose?.();
      }
    };
    window.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [megaMenuOpen, mobileExpanded, onMobileClose]);

  const navigateWithFilters = (next: SearchFilterState, closeMenu = true) => {
    if (closeMenu) {
      setMegaMenuOpen(false);
      onMobileClose?.();
    }
    if (onSubmitSearch) {
      onSubmitSearch(next);
      return;
    }
    const qs = buildSearchQueryParams(next).toString();
    navigate(qs ? `/search?${qs}` : "/search");
  };

  /** Applies filter changes: updates live on /search, or jumps directly to /search from any app page. */
  const applyFilterUpdate = (
    updater: (prev: SearchFilterState) => SearchFilterState,
    options?: { navigateImmediatelyInApp?: boolean; closeMenuOnNavigate?: boolean },
  ) => {
    const next = updater(currentFilters);
    if (isControlled && onFiltersChange) {
      onFiltersChange(next);
    } else {
      setLocalFilters(next);
      if (options?.navigateImmediatelyInApp) {
        navigateWithFilters(next, options.closeMenuOnNavigate ?? true);
      }
    }
  };

  const activeTypeOption =
    SEARCH_TYPE_OPTIONS.find((o) => o.id === currentFilters.searchType) ||
    SEARCH_TYPE_OPTIONS[0];
  const advancedActiveCount = countAdvancedFilters(currentFilters);
  const placeActive = Boolean(
    currentFilters.locationCountry ||
      currentFilters.locationState ||
      currentFilters.locationCity,
  );
  const hasAnyCriteria =
    hasAnySearchCriteria(currentFilters) || currentFilters.searchType !== "context";

  const activeFilterCount = useMemo(() => {
    let count = advancedActiveCount;
    if (currentFilters.searchType !== "context") count++;
    if (placeActive) count++;
    if (currentFilters.personIds.length > 0) count++;
    if (
      currentFilters.datePreset !== "all" &&
      (currentFilters.datePreset !== "custom" ||
        Boolean(currentFilters.customFrom) ||
        Boolean(currentFilters.customTo))
    ) {
      count++;
    }
    if (currentFilters.mediaMode !== "all") count++;
    return count;
  }, [advancedActiveCount, currentFilters, placeActive]);

  const cascadingStates = useMemo(() => {
    const set = new Set<string>();
    for (const c of locationOptions.combinations) {
      if (!c.state) continue;
      if (currentFilters.locationCountry && c.country !== currentFilters.locationCountry) {
        continue;
      }
      set.add(c.state);
    }
    if (currentFilters.locationState) set.add(currentFilters.locationState);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [
    locationOptions.combinations,
    currentFilters.locationCountry,
    currentFilters.locationState,
  ]);

  const cascadingCities = useMemo(() => {
    const set = new Set<string>();
    for (const c of locationOptions.combinations) {
      if (!c.city) continue;
      if (currentFilters.locationCountry && c.country !== currentFilters.locationCountry) {
        continue;
      }
      if (currentFilters.locationState && c.state !== currentFilters.locationState) {
        continue;
      }
      set.add(c.city);
    }
    if (currentFilters.locationCity) set.add(currentFilters.locationCity);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [
    locationOptions.combinations,
    currentFilters.locationCountry,
    currentFilters.locationState,
    currentFilters.locationCity,
  ]);

  const cascadingModels = useMemo(() => {
    const set = new Set<string>();
    for (const c of gearOptions.combinations) {
      if (!c.model) continue;
      if (currentFilters.cameraMake && c.make !== currentFilters.cameraMake) continue;
      set.add(c.model);
    }
    if (currentFilters.cameraModel) set.add(currentFilters.cameraModel);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [gearOptions.combinations, currentFilters.cameraMake, currentFilters.cameraModel]);

  const cascadingLenses = useMemo(() => {
    const set = new Set<string>();
    for (const c of gearOptions.combinations) {
      if (!c.lens) continue;
      if (currentFilters.cameraMake && c.make !== currentFilters.cameraMake) continue;
      if (currentFilters.cameraModel && c.model !== currentFilters.cameraModel) continue;
      set.add(c.lens);
    }
    if (currentFilters.lensModel) set.add(currentFilters.lensModel);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [
    gearOptions.combinations,
    currentFilters.cameraMake,
    currentFilters.cameraModel,
    currentFilters.lensModel,
  ]);

  const filteredPeopleOptions = useMemo(() => {
    const q = peopleFilter.trim().toLowerCase();
    if (!q) return peopleList;
    return peopleList.filter((p) => (p.name || "").toLowerCase().includes(q));
  }, [peopleList, peopleFilter]);

  const handleResetAll = () => {
    onInputChange?.("");
    setPeopleFilter("");
    if (isControlled && onFiltersChange) {
      onFiltersChange(DEFAULT_SEARCH_FILTERS);
    } else {
      setLocalFilters(DEFAULT_SEARCH_FILTERS);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const submitted: SearchFilterState = {
            ...currentFilters,
            query: displayedQuery,
          };
          navigateWithFilters(submitted, true);
        }}
      >
        <div
          className={`relative flex items-center rounded-full border h-11 px-4 gap-2.5 transition-all ${
            megaMenuOpen
              ? "border-accent bg-elevated ring-2 ring-accent-border shadow-xl"
              : "border-border-default bg-surface hover:bg-surface-hover"
          }`}
        >
          {mobileExpanded && onMobileClose && (
            <button
              type="button"
              onClick={() => {
                setMegaMenuOpen(false);
                inputRef.current?.blur();
                onMobileClose();
              }}
              aria-label="Close search"
              className="sm:hidden p-1 -ml-1 rounded-full text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <Search
            className={`h-4 w-4 text-accent shrink-0 pointer-events-none ${
              mobileExpanded && onMobileClose ? "hidden sm:block" : ""
            }`}
          />
          <input
            ref={inputRef}
            type="text"
            value={displayedQuery}
            onFocus={() => setMegaMenuOpen(true)}
            onChange={(e) => {
              const val = e.target.value;
              if (onInputChange) {
                onInputChange(val);
              } else {
                setLocalFilters((prev) => ({ ...prev, query: val }));
              }
            }}
            placeholder={activeTypeOption.placeholder}
            className="min-w-0 flex-1 bg-transparent text-xs sm:text-sm text-content-primary placeholder:text-content-muted focus:outline-none"
          />
          {displayedQuery && (
            <button
              type="button"
              onClick={() => {
                if (onInputChange) {
                  onInputChange("");
                } else {
                  setLocalFilters((prev) => ({ ...prev, query: "" }));
                }
                inputRef.current?.focus();
              }}
              className="p-1 rounded-full text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer shrink-0"
              title="Clear search text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}

          {/* Persistent Active Filter Indicator + Mega Menu Toggle */}
          <button
            type="button"
            onClick={() => setMegaMenuOpen((open) => !open)}
            aria-expanded={megaMenuOpen}
            title={
              activeFilterCount > 0
                ? `${activeFilterCount} filter(s) active — click to customize`
                : "Open search filters & type options"
            }
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${
              activeFilterCount > 0
                ? "bg-accent-subtle text-accent border border-accent-border font-semibold"
                : megaMenuOpen
                  ? "bg-muted text-content-primary"
                  : "text-content-muted hover:text-content-primary hover:bg-muted/70"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {activeFilterCount > 0 ? `${activeFilterCount} active` : "Filters"}
            </span>
            {activeFilterCount > 0 && (
              <span className="sm:hidden font-mono">{activeFilterCount}</span>
            )}
          </button>
        </div>
      </form>

      {/* Shared Focus-Triggered Mega Menu Dropdown */}
      {megaMenuOpen && (
        <div
          className={`fixed inset-x-3 top-18 sm:absolute sm:inset-x-auto sm:top-full sm:mt-2.5 z-50 w-auto rounded-3xl border border-border-default bg-elevated/98 backdrop-blur-xl shadow-2xl p-4 sm:p-5 animate-in fade-in slide-in-from-top-1 duration-150 ${
            dropdownAlign === "left"
              ? "sm:left-0 sm:translate-x-0 sm:w-[min(calc(100vw-2rem),56rem)] md:w-[min(calc(100vw-17.5rem),56rem)]"
              : "sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(94vw,56rem)]"
          }`}
        >
          {/* Row 1: Single-line Filter Pills + Reset + Close */}
          <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-border-subtle">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
              {/* 1. Search Type Pill */}
              {(() => {
                const ActiveIcon = activeTypeOption.icon;
                const isModified = currentFilters.searchType !== "context";
                const isSelectedTab = activeTab === "type";
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("type")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : isModified
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <ActiveIcon className="h-3.5 w-3.5" />
                    <span>
                      {isModified ? `Type: ${activeTypeOption.label}` : "Search Type"}
                    </span>
                  </button>
                );
              })()}

              {/* 2. Place Pill */}
              {(() => {
                const isSelectedTab = activeTab === "place";
                const placeSummary =
                  currentFilters.locationCity ||
                  currentFilters.locationState ||
                  currentFilters.locationCountry ||
                  "Place";
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("place")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : placeActive
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <MapPin className="h-3.5 w-3.5" />
                    <span className="max-w-32 truncate">
                      {placeActive ? `Place: ${placeSummary}` : "Place"}
                    </span>
                  </button>
                );
              })()}

              {/* 3. People Pill */}
              {(() => {
                const isModified = currentFilters.personIds.length > 0;
                const isSelectedTab = activeTab === "people";
                const singlePerson =
                  currentFilters.personIds.length === 1
                    ? peopleList.find((p) => p.id === currentFilters.personIds[0])
                    : null;
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("people")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : isModified
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>
                      {currentFilters.personIds.length === 0
                        ? "People"
                        : singlePerson?.name
                          ? `People: ${singlePerson.name}`
                          : `People (${currentFilters.personIds.length})`}
                    </span>
                  </button>
                );
              })()}

              {/* 4. Date Pill */}
              {(() => {
                const isModified = currentFilters.datePreset !== "all";
                const isSelectedTab = activeTab === "date";
                const dateLabelMap: Record<DatePreset, string> = {
                  all: "Date",
                  "this-year": "This Year",
                  "last-year": "Last Year",
                  "last-30-days": "Last 30 Days",
                  custom:
                    currentFilters.customFrom || currentFilters.customTo
                      ? `${currentFilters.customFrom || "..."} – ${currentFilters.customTo || "..."}`
                      : "Custom Date",
                };
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("date")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : isModified
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    <span>{dateLabelMap[currentFilters.datePreset]}</span>
                  </button>
                );
              })()}

              {/* 5. Media Type Pill */}
              {(() => {
                const isModified = currentFilters.mediaMode !== "all";
                const isSelectedTab = activeTab === "media";
                const MediaIcon =
                  currentFilters.mediaMode === MediaType.PHOTO
                    ? ImageIcon
                    : currentFilters.mediaMode === MediaType.VIDEO
                      ? Video
                      : Film;
                const mediaLabel =
                  currentFilters.mediaMode === MediaType.PHOTO
                    ? "Image"
                    : currentFilters.mediaMode === MediaType.VIDEO
                      ? "Video"
                      : "Media";
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("media")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : isModified
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <MediaIcon className="h-3.5 w-3.5" />
                    <span>{mediaLabel}</span>
                  </button>
                );
              })()}

              {/* 6. Advanced Filters Pill */}
              {(() => {
                const isModified = advancedActiveCount > 0;
                const isSelectedTab = activeTab === "advanced";
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab("advanced")}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      isSelectedTab
                        ? "bg-accent text-accent-foreground font-semibold shadow-xs"
                        : isModified
                          ? "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border"
                          : "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>
                      {advancedActiveCount > 0
                        ? `Advanced (${advancedActiveCount})`
                        : "Advanced"}
                    </span>
                  </button>
                );
              })()}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
              {hasAnyCriteria && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  title="Reset all filters"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setMegaMenuOpen(false)}
                className="p-1.5 rounded-full text-content-muted hover:text-content-primary hover:bg-surface-hover cursor-pointer"
                title="Close filter menu"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Row 2: Active Sub-Panel */}
          <div className="pt-4">
            {activeTab === "type" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
                    Search Mode
                  </span>
                  <span className="text-[11px] text-content-muted">
                    Choose which fields keywords match
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  {SEARCH_TYPE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = currentFilters.searchType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          applyFilterUpdate((prev) => ({
                            ...prev,
                            searchType: opt.id,
                          }));
                          inputRef.current?.focus();
                        }}
                        className={`flex flex-col items-start gap-1.5 rounded-2xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? "border-accent bg-accent-subtle/80 text-content-primary ring-1 ring-accent-border"
                            : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-semibold">
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                active ? "text-accent" : "text-content-muted"
                              }`}
                            />
                            <span>{opt.label}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {opt.id === "semantic" && mlStatus && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                                  !mlStatus.enabled
                                    ? "bg-muted text-content-muted"
                                    : mlStatus.online
                                      ? "bg-success-subtle text-success"
                                      : "bg-warning-subtle text-warning"
                                }`}
                              >
                                {!mlStatus.enabled
                                  ? "Off"
                                  : mlStatus.online
                                    ? "Ready"
                                    : "Offline"}
                              </span>
                            )}
                            {active && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
                          </span>
                        </div>
                        <div className="text-[11px] leading-snug text-content-muted line-clamp-2">
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === "place" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-accent" />
                    Filter by Place
                  </span>
                  {placeActive && (
                    <button
                      type="button"
                      onClick={() =>
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          locationCountry: "",
                          locationState: "",
                          locationCity: "",
                        }))
                      }
                      className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                    >
                      Clear Place
                    </button>
                  )}
                </div>

                {locationOptions.combinations.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
                    No reverse-geocoded places indexed in this view yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        Country
                      </label>
                      <select
                        value={currentFilters.locationCountry}
                        onChange={(e) => {
                          const nextCountry = e.target.value;
                          applyFilterUpdate(
                            (prev) => {
                              let nextState = prev.locationState;
                              let nextCity = prev.locationCity;
                              if (nextCountry) {
                                const validStates = new Set(
                                  locationOptions.combinations
                                    .filter((c) => c.country === nextCountry && c.state)
                                    .map((c) => c.state as string),
                                );
                                if (nextState && !validStates.has(nextState)) {
                                  nextState = "";
                                }
                                const validCities = new Set(
                                  locationOptions.combinations
                                    .filter(
                                      (c) =>
                                        c.country === nextCountry &&
                                        (!nextState || c.state === nextState) &&
                                        c.city,
                                    )
                                    .map((c) => c.city as string),
                                );
                                if (nextCity && !validCities.has(nextCity)) {
                                  nextCity = "";
                                }
                              }
                              return {
                                ...prev,
                                locationCountry: nextCountry,
                                locationState: nextState,
                                locationCity: nextCity,
                              };
                            },
                            { navigateImmediatelyInApp: Boolean(nextCountry) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any Country</option>
                        {locationOptions.countries.map((country) => (
                          <option key={country} value={country}>
                            {country}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        State
                      </label>
                      <select
                        value={currentFilters.locationState}
                        onChange={(e) => {
                          const nextState = e.target.value;
                          applyFilterUpdate(
                            (prev) => {
                              let nextCity = prev.locationCity;
                              if (nextState) {
                                const validCities = new Set(
                                  locationOptions.combinations
                                    .filter(
                                      (c) =>
                                        (!prev.locationCountry ||
                                          c.country === prev.locationCountry) &&
                                        c.state === nextState &&
                                        c.city,
                                    )
                                    .map((c) => c.city as string),
                                );
                                if (nextCity && !validCities.has(nextCity)) {
                                  nextCity = "";
                                }
                              }
                              return {
                                ...prev,
                                locationState: nextState,
                                locationCity: nextCity,
                              };
                            },
                            { navigateImmediatelyInApp: Boolean(nextState) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any State</option>
                        {cascadingStates.map((state) => (
                          <option key={state} value={state}>
                            {state}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        City
                      </label>
                      <select
                        value={currentFilters.locationCity}
                        onChange={(e) => {
                          const nextCity = e.target.value;
                          applyFilterUpdate(
                            (prev) => ({
                              ...prev,
                              locationCity: nextCity,
                            }),
                            { navigateImmediatelyInApp: Boolean(nextCity) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any City</option>
                        {cascadingCities.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "people" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <Users className="h-3.5 w-3.5 text-accent" />
                    Filter by People
                  </span>
                  {currentFilters.personIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        applyFilterUpdate((prev) => ({ ...prev, personIds: [] }))
                      }
                      className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                    >
                      Clear ({currentFilters.personIds.length})
                    </button>
                  )}
                </div>

                <div className="relative flex items-center rounded-xl border border-border-subtle bg-surface px-3 h-9">
                  <Search className="h-3.5 w-3.5 text-content-muted shrink-0" />
                  <input
                    type="text"
                    value={peopleFilter}
                    onChange={(e) => setPeopleFilter(e.target.value)}
                    placeholder="Filter people by name..."
                    className="w-full bg-transparent pl-2 text-xs text-content-primary placeholder:text-content-subtle focus:outline-none"
                  />
                  {peopleFilter && (
                    <button
                      type="button"
                      onClick={() => setPeopleFilter("")}
                      className="text-content-muted hover:text-content-primary cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {peopleList.length === 0 && !debouncedPeopleFilter ? (
                  <div className="rounded-2xl border border-dashed border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
                    No people profiles yet. Tag faces inside any photo Info panel first.
                  </div>
                ) : filteredPeopleOptions.length === 0 ? (
                  <div className="rounded-2xl border border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
                    No people matching "{peopleFilter}".
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {filteredPeopleOptions.map((person) => {
                        const selected = currentFilters.personIds.includes(person.id);
                        return (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() =>
                              applyFilterUpdate(
                                (prev) => ({
                                  ...prev,
                                  personIds: prev.personIds.includes(person.id)
                                    ? prev.personIds.filter((id) => id !== person.id)
                                    : [...prev.personIds, person.id],
                                }),
                                { navigateImmediatelyInApp: !selected },
                              )
                            }
                            className={`group flex flex-col items-center gap-1.5 rounded-2xl p-2 border transition-all cursor-pointer ${
                              selected
                                ? "border-accent bg-accent-subtle text-accent"
                                : "border-transparent hover:bg-surface-hover text-content-secondary"
                            }`}
                            title={`${person.name || "Unnamed"} (${person.mediaCount})`}
                          >
                            <div className="relative h-11 w-11 rounded-full overflow-hidden border border-border-default bg-muted shrink-0">
                              {person.thumbnailMediaId ? (
                                <img
                                  src={api.people.getAvatarUrl(
                                    person.id,
                                    person.representativeFaceId || person.updatedAt,
                                  )}
                                  alt={person.name || "Person"}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="h-full w-full flex items-center justify-center text-content-subtle">
                                  <User className="h-5 w-5" />
                                </div>
                              )}
                              {selected && (
                                <span className="absolute inset-0 bg-accent/35 flex items-center justify-center text-accent-foreground">
                                  <Check className="h-4 w-4 stroke-[2.5]" />
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-medium truncate w-full text-center">
                              {person.name || "Unnamed"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {effectivePeopleHasMore && (
                      <div className="flex justify-center pt-1">
                        <button
                          type="button"
                          disabled={loadingMorePeople}
                          onClick={() => void handleLoadMorePeople()}
                          className="rounded-lg border border-border-subtle bg-surface hover:bg-surface-hover px-3 py-1.5 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {loadingMorePeople ? "Loading..." : "Load more people"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === "date" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-accent" />
                    Date Range
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(
                    [
                      { id: "all", label: "Any Time" },
                      { id: "this-year", label: "This Year" },
                      { id: "last-year", label: "Last Year" },
                      { id: "last-30-days", label: "Last 30 Days" },
                      { id: "custom", label: "Custom" },
                    ] as const
                  ).map((opt) => {
                    const active = currentFilters.datePreset === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          applyFilterUpdate(
                            (prev) => ({ ...prev, datePreset: opt.id }),
                            {
                              navigateImmediatelyInApp:
                                opt.id !== "all" && opt.id !== "custom",
                            },
                          )
                        }
                        className={`rounded-xl border px-3 py-2 text-xs font-medium text-center transition-colors cursor-pointer ${
                          active
                            ? "border-accent bg-accent-subtle text-accent font-semibold"
                            : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {currentFilters.datePreset === "custom" && (
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1">
                        From
                      </label>
                      <input
                        type="date"
                        value={currentFilters.customFrom}
                        onChange={(e) => {
                          const customFrom = e.target.value;
                          applyFilterUpdate(
                            (prev) => ({ ...prev, customFrom }),
                            { navigateImmediatelyInApp: Boolean(customFrom) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1">
                        To
                      </label>
                      <input
                        type="date"
                        value={currentFilters.customTo}
                        onChange={(e) => {
                          const customTo = e.target.value;
                          applyFilterUpdate(
                            (prev) => ({ ...prev, customTo }),
                            { navigateImmediatelyInApp: Boolean(customTo) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "media" && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5 text-accent" />
                    Media Type
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "all", label: "All Media", icon: Sparkles },
                      { id: MediaType.PHOTO, label: "Image", icon: ImageIcon },
                      { id: MediaType.VIDEO, label: "Video", icon: Video },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = currentFilters.mediaMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          applyFilterUpdate(
                            (prev) => ({ ...prev, mediaMode: opt.id }),
                            { navigateImmediatelyInApp: opt.id !== "all" },
                          )
                        }
                        className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? "border-accent bg-accent-subtle text-accent font-semibold"
                            : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{opt.label}</span>
                        </span>
                        {active && <Check className="h-4 w-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === "advanced" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
                    Advanced Filters
                  </span>
                  {advancedActiveCount > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        applyFilterUpdate((prev) => ({
                          ...prev,
                          cameraMake: "",
                          cameraModel: "",
                          lensModel: "",
                          favoriteOnly: false,
                          libraryScope: MediaTimelineView.LIBRARY,
                        }))
                      }
                      className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                    >
                      Clear ({advancedActiveCount})
                    </button>
                  )}
                </div>

                {/* Camera Section: 3 Cascading Selects */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-content-secondary">
                    <Camera className="h-3.5 w-3.5 text-accent" />
                    <span>Camera</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        Make
                      </label>
                      <select
                        value={currentFilters.cameraMake}
                        onChange={(e) => {
                          const nextMake = e.target.value;
                          applyFilterUpdate(
                            (prev) => {
                              let nextModel = prev.cameraModel;
                              let nextLens = prev.lensModel;
                              if (nextMake) {
                                const validModels = new Set(
                                  gearOptions.combinations
                                    .filter((c) => c.make === nextMake && c.model)
                                    .map((c) => c.model as string),
                                );
                                if (nextModel && !validModels.has(nextModel)) {
                                  nextModel = "";
                                }
                                const validLenses = new Set(
                                  gearOptions.combinations
                                    .filter(
                                      (c) =>
                                        c.make === nextMake &&
                                        (!nextModel || c.model === nextModel) &&
                                        c.lens,
                                    )
                                    .map((c) => c.lens as string),
                                );
                                if (nextLens && !validLenses.has(nextLens)) {
                                  nextLens = "";
                                }
                              }
                              return {
                                ...prev,
                                cameraMake: nextMake,
                                cameraModel: nextModel,
                                lensModel: nextLens,
                              };
                            },
                            { navigateImmediatelyInApp: Boolean(nextMake) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any Make</option>
                        {gearOptions.makes.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        Model
                      </label>
                      <select
                        value={currentFilters.cameraModel}
                        onChange={(e) => {
                          const nextModel = e.target.value;
                          applyFilterUpdate(
                            (prev) => {
                              let nextLens = prev.lensModel;
                              if (nextModel) {
                                const validLenses = new Set(
                                  gearOptions.combinations
                                    .filter(
                                      (c) =>
                                        (!prev.cameraMake ||
                                          c.make === prev.cameraMake) &&
                                        c.model === nextModel &&
                                        c.lens,
                                    )
                                    .map((c) => c.lens as string),
                                );
                                if (nextLens && !validLenses.has(nextLens)) {
                                  nextLens = "";
                                }
                              }
                              return {
                                ...prev,
                                cameraModel: nextModel,
                                lensModel: nextLens,
                              };
                            },
                            { navigateImmediatelyInApp: Boolean(nextModel) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any Model</option>
                        {cascadingModels.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
                        Lens Model
                      </label>
                      <select
                        value={currentFilters.lensModel}
                        onChange={(e) => {
                          const nextLens = e.target.value;
                          applyFilterUpdate(
                            (prev) => ({ ...prev, lensModel: nextLens }),
                            { navigateImmediatelyInApp: Boolean(nextLens) },
                          );
                        }}
                        className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                      >
                        <option value="">Any Lens</option>
                        {cascadingLenses.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Library Section */}
                <div className="space-y-2 pt-1 border-t border-border-subtle">
                  <span className="block px-1 text-xs font-semibold text-content-secondary">
                    Library
                  </span>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        applyFilterUpdate(
                          (prev) => ({
                            ...prev,
                            favoriteOnly: !prev.favoriteOnly,
                          }),
                          { navigateImmediatelyInApp: !currentFilters.favoriteOnly },
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        currentFilters.favoriteOnly
                          ? "border-accent bg-accent-subtle text-accent font-semibold"
                          : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          currentFilters.favoriteOnly ? "fill-current" : ""
                        }`}
                      />
                      <span>Favorites</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const nextScope =
                          currentFilters.libraryScope === MediaTimelineView.ARCHIVE
                            ? MediaTimelineView.LIBRARY
                            : MediaTimelineView.ARCHIVE;
                        applyFilterUpdate(
                          (prev) => ({ ...prev, libraryScope: nextScope }),
                          {
                            navigateImmediatelyInApp:
                              nextScope !== MediaTimelineView.LIBRARY,
                          },
                        );
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        currentFilters.libraryScope === MediaTimelineView.ARCHIVE
                          ? "border-accent bg-accent-subtle text-accent font-semibold"
                          : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                      }`}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>Archive</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const nextScope =
                          currentFilters.libraryScope === MediaTimelineView.TRASH
                            ? MediaTimelineView.LIBRARY
                            : MediaTimelineView.TRASH;
                        applyFilterUpdate(
                          (prev) => ({ ...prev, libraryScope: nextScope }),
                          {
                            navigateImmediatelyInApp:
                              nextScope !== MediaTimelineView.LIBRARY,
                          },
                        );
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        currentFilters.libraryScope === MediaTimelineView.TRASH
                          ? "border-accent bg-accent-subtle text-accent font-semibold"
                          : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Trash</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
