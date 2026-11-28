import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Tag as TagIcon } from "lucide-react";
import { TagRecord } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { buildOriginState } from "../../common/lib/navigation";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { ExploreCollectionShell } from "./components/ExploreCollectionShell";
import { useExploreCollection } from "./hooks/useExploreCollection";

const PAGE_SIZE = 100;

export const ExploreTagsView: React.FC = () => {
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
  } = useExploreCollection<TagRecord>({
    pageSize: PAGE_SIZE,
    errorMessage: "Failed to load tags",
    getItemKey: (t) => t.id,
    fetchPage: ({ page, limit, search }) => api.tags.list({ page, limit, search }),
  });

  return (
    <ExploreCollectionShell
      title="Tags Collection"
      subtitle={`${total.toLocaleString()} ${total === 1 ? "tag" : "tags"} in this Space`}
      icon={<TagIcon className="h-5 w-5" />}
      searchValue={searchInput}
      searchPlaceholder="Filter tags..."
      onSearchChange={setSearchInput}
      hasMore={hasMore}
      loadingMore={loadingMore}
      onLoadMore={loadMore}
      scrollRef={scrollRef}
      onScroll={onScroll}
    >
      {loading && items.length === 0 ? (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 24 }).map((_, idx) => (
            <Skeleton key={idx} className="h-8 w-28 rounded-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<TagIcon className="h-8 w-8 text-content-muted" />}
          title="No tags found"
          description={
            debouncedSearch
              ? "Try another tag filter."
              : "No tags have been added yet."
          }
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {items.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() =>
                navigate(
                  `/explore/curated?type=tag&id=${t.id}&name=${encodeURIComponent(t.name)}`,
                  { state: buildOriginState(location.pathname, location.search) },
                )
              }
              className="px-3.5 py-1.5 rounded-full bg-surface border border-border-default hover:border-accent hover:text-accent text-xs font-medium text-content-secondary transition-colors cursor-pointer flex items-center gap-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_32px]"
            >
              <span>#{t.name}</span>
              <span className="text-[10px] text-content-subtle bg-canvas px-1.5 py-0.5 rounded-full">
                {t.mediaCount}
              </span>
            </button>
          ))}
        </div>
      )}
    </ExploreCollectionShell>
  );
};
