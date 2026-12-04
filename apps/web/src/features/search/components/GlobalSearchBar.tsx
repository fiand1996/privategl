import {
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MediaSearchType,
  MlEngineStatusResponse,
  PersonRecord,
} from "@repo/contracts";
import { ArrowLeft, Search, SlidersHorizontal, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../../common/lib/api-client";
import { useSpace } from "../../../context/SpaceContext";
import {
  buildSearchQueryParams,
  countAdvancedFilters,
  DEFAULT_SEARCH_FILTERS,
  FilterPopoverKey,
  hasAnySearchCriteria,
  SEARCH_TYPE_OPTIONS,
  SearchFilterState,
} from "../types";
import { SearchMegaMenu } from "./SearchMegaMenu";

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
    hasAnySearchCriteria(currentFilters) ||
    currentFilters.searchType !== MediaSearchType.CONTEXT;

  const activeFilterCount = useMemo(() => {
    let count = advancedActiveCount;
    if (currentFilters.searchType !== MediaSearchType.CONTEXT) count++;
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
        <SearchMegaMenu
          dropdownAlign={dropdownAlign}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          currentFilters={currentFilters}
          mlStatus={mlStatus}
          placeActive={placeActive}
          advancedActiveCount={advancedActiveCount}
          hasAnyCriteria={hasAnyCriteria}
          locationOptions={locationOptions}
          cascadingStates={cascadingStates}
          cascadingCities={cascadingCities}
          gearOptions={gearOptions}
          cascadingModels={cascadingModels}
          cascadingLenses={cascadingLenses}
          peopleList={peopleList}
          filteredPeopleOptions={filteredPeopleOptions}
          peopleFilter={peopleFilter}
          debouncedPeopleFilter={debouncedPeopleFilter}
          effectivePeopleHasMore={effectivePeopleHasMore}
          loadingMorePeople={loadingMorePeople}
          onPeopleFilterChange={setPeopleFilter}
          onLoadMorePeople={handleLoadMorePeople}
          applyFilterUpdate={applyFilterUpdate}
          onFocusInput={() => inputRef.current?.focus()}
          onResetAll={handleResetAll}
          onClose={() => setMegaMenuOpen(false)}
        />
      )}
    </div>
  );
};
