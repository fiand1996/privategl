import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { MapPin } from "lucide-react";
import { PlaceSummary } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { buildOriginState } from "../../common/lib/navigation";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { ExploreCollectionShell } from "./components/ExploreCollectionShell";
import { useExploreCollection } from "./hooks/useExploreCollection";

const PAGE_SIZE = 48;

export const ExplorePlacesView: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const {
    items,
    total,
    hasMore,
    loading,
    loadingMore,
    searchInput,
    setSearchInput,
    debouncedSearch,
    loadMore,
    scrollRef,
    onScroll,
  } = useExploreCollection<PlaceSummary>({
    pageSize: PAGE_SIZE,
    errorMessage: "Failed to load places",
    getItemKey: (p) => `${p.country}-${p.state || ""}-${p.city}`,
    fetchPage: ({ page, limit, search }) =>
      api.explore.listPlaces({ page, limit, search }),
  });

  return (
    <ExploreCollectionShell
      title="Places"
      subtitle={`${total.toLocaleString()} ${total === 1 ? "location" : "locations"} in this Space`}
      icon={<MapPin className="h-5 w-5" />}
      searchValue={searchInput}
      searchPlaceholder="Filter city, state, or country..."
      onSearchChange={setSearchInput}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onLoadMore={loadMore}
      scrollRef={scrollRef}
      onScroll={onScroll}
      headerActions={
        <button
          type="button"
          onClick={() => navigate("/map")}
          className="h-8 rounded-full border border-border-default bg-surface hover:border-accent px-3 text-xs font-medium text-content-secondary hover:text-accent transition-colors cursor-pointer"
        >
          Open Map
        </button>
      }
    >
      {loading && items.length === 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {Array.from({ length: 12 }).map((_, idx) => (
            <Skeleton key={idx} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MapPin className="h-8 w-8 text-content-muted" />}
          title="No places found"
          description={
            debouncedSearch
              ? "Try another city or country filter."
              : "No geotagged places indexed yet."
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {items.map((place) => {
            const thumb = place.coverMediaId
              ? api.photos.getThumbnailUrl(place.coverMediaId, "small")
              : null;

            return (
              <div
                key={`${place.country}-${place.state || ""}-${place.city}`}
                onClick={() => {
                  const params = new URLSearchParams({
                    type: "place",
                    city: place.city,
                    country: place.country,
                  });
                  if (place.state) params.set("state", place.state);
                  navigate(`/explore/curated?${params.toString()}`, {
                    state: buildOriginState(location.pathname, location.search),
                  });
                }}
                className="group overflow-hidden rounded-2xl border border-border-default bg-surface hover:border-accent transition-all cursor-pointer flex flex-col [content-visibility:auto] [contain-intrinsic-size:auto_180px]"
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
                      <MapPin className="h-6 w-6" />
                    </div>
                  )}
                  <span className="absolute right-2 top-2 rounded-full bg-overlay px-2 py-0.5 text-[10px] font-mono font-semibold text-content-primary backdrop-blur-xs">
                    {place.count}
                  </span>
                </div>
                <div className="p-2.5 min-w-0">
                  <div className="text-xs font-semibold text-content-primary truncate group-hover:text-accent transition-colors">
                    {place.city}
                  </div>
                  <div className="text-[11px] text-content-muted truncate">
                    {place.state && place.state !== place.city
                      ? `${place.state}, ${place.country}`
                      : place.country}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </ExploreCollectionShell>
  );
};
