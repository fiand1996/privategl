import React, { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Search, X } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { resolveBackNavigation } from "../../../common/lib/navigation";

interface ExploreCollectionShellProps {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  searchValue: string;
  searchPlaceholder: string;
  onSearchChange: (value: string) => void;
  headerActions?: React.ReactNode;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: (e: React.UIEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
}

export const ExploreCollectionShell: React.FC<ExploreCollectionShellProps> = ({
  title,
  subtitle,
  icon,
  searchValue,
  searchPlaceholder,
  onSearchChange,
  headerActions,
  hasMore,
  loadingMore,
  onLoadMore,
  scrollRef,
  onScroll,
  children,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const backNav = resolveBackNavigation(location.state, "/explore", "Back to Explore");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const setContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (scrollRef) {
        scrollRef.current = node;
      }
    },
    [scrollRef],
  );

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = containerRef.current;
    if (!hasMore || loadingMore || !sentinel || !root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      {
        root,
        rootMargin: "320px 0px",
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, onLoadMore]);

  return (
    <div
      ref={setContainerRef}
      onScroll={onScroll}
      className="h-full overflow-y-auto bg-canvas"
    >
      <div className="border-b border-border-default/60 bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto space-y-4">
          <button
            type="button"
            onClick={() => backNav.goBack(navigate)}
            className="flex items-center gap-2 text-xs font-semibold text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backNav.label}</span>
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="h-11 w-11 rounded-2xl bg-accent-subtle border border-accent-border flex items-center justify-center text-accent shrink-0">
                {icon}
              </div>
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-content-primary truncate">
                  {title}
                </h1>
                <p className="text-xs text-content-muted mt-0.5">{subtitle}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="h-3.5 w-3.5 text-content-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchValue}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="w-full h-8 rounded-full border border-border-default bg-canvas pl-8 pr-8 text-xs text-content-primary placeholder:text-content-subtle focus:border-accent focus:outline-none"
                />
                {searchValue && (
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-content-muted hover:text-content-primary cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              {headerActions}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {children}

        {hasMore && (
          <div
            ref={sentinelRef}
            className="flex justify-center pt-2 pb-4"
          >
            {loadingMore ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-border-subtle bg-surface px-4 py-1.5 text-xs text-content-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Loading more...</span>
              </div>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={onLoadMore}
              >
                Load More
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
