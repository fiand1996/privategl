import { useCallback, useEffect, useRef, useState } from "react";
import { PaginatedItemsResponse } from "@repo/contracts";
import { useToast } from "../../../common/context/ToastContext";
import { useViewRestoration } from "../../../common/hooks/useViewRestoration";

interface ExploreCollectionState<T> {
  items: T[];
  page: number;
  hasMore: boolean;
  total: number;
  queryKey: string;
}

interface UseExploreCollectionOptions<T> {
  pageSize: number;
  extraQueryKey?: string;
  errorMessage: string;
  getItemKey: (item: T) => string;
  fetchPage: (params: {
    page: number;
    limit: number;
    search?: string;
  }) => Promise<PaginatedItemsResponse<T>>;
}

/**
 * Shared paginated + searchable collection hook for Explore "View all" pages.
 */
export function useExploreCollection<T>({
  pageSize,
  extraQueryKey = "",
  errorMessage,
  getItemKey,
  fetchPage,
}: UseExploreCollectionOptions<T>) {
  const { error: toastError } = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const currentQueryKey = `${extraQueryKey}::${debouncedSearch}`;

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<ExploreCollectionState<T> | null>(null);

  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;
  const fetchPageRef = useRef(fetchPage);
  fetchPageRef.current = fetchPage;
  const getItemKeyRef = useRef(getItemKey);
  getItemKeyRef.current = getItemKey;
  const queryKeyRef = useRef(currentQueryKey);
  queryKeyRef.current = currentQueryKey;

  const [loading, setLoading] = useState(
    !(isRestored && viewState?.queryKey === currentQueryKey),
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const inFlightRef = useRef(false);

  const loadPage = useCallback(
    async (targetPage: number, silent = false) => {
      const isAppending = targetPage > 1;
      if (isAppending && inFlightRef.current) return;
      inFlightRef.current = true;
      if (isAppending) setLoadingMore(true);
      else if (!silent) setLoading(true);

      try {
        const res = await fetchPageRef.current({
          page: targetPage,
          limit: pageSize,
          search: debouncedSearch || undefined,
        });

        if (queryKeyRef.current !== currentQueryKey) return;

        setViewState((prev) => {
          if (isAppending && prev && prev.queryKey === currentQueryKey) {
            const seen = new Set(prev.items.map((item) => getItemKeyRef.current(item)));
            const merged = [...prev.items];
            for (const item of res.items) {
              const key = getItemKeyRef.current(item);
              if (!seen.has(key)) {
                seen.add(key);
                merged.push(item);
              }
            }
            return {
              items: merged,
              page: res.pagination.page,
              hasMore: res.pagination.hasNext,
              total: res.pagination.total,
              queryKey: currentQueryKey,
            };
          }

          return {
            items: res.items,
            page: res.pagination.page,
            hasMore: res.pagination.hasNext,
            total: res.pagination.total,
            queryKey: currentQueryKey,
          };
        });
      } catch {
        if (!silent) toastError(errorMessage);
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
        setLoadingMore(false);
      }
    },
    [currentQueryKey, debouncedSearch, errorMessage, pageSize, setViewState, toastError],
  );

  // Silent background revalidation across already-loaded pages so names/counts stay fresh on back navigation
  const revalidateLoadedPages = useCallback(
    async (maxPage: number) => {
      const pagesToLoad = Math.max(1, maxPage);
      try {
        const seen = new Set<string>();
        const merged: T[] = [];
        let lastPagination: PaginatedItemsResponse<T>["pagination"] | null = null;

        for (let p = 1; p <= pagesToLoad; p++) {
          const res = await fetchPageRef.current({
            page: p,
            limit: pageSize,
            search: debouncedSearch || undefined,
          });
          if (queryKeyRef.current !== currentQueryKey) return;
          lastPagination = res.pagination;
          for (const item of res.items) {
            const key = getItemKeyRef.current(item);
            if (!seen.has(key)) {
              seen.add(key);
              merged.push(item);
            }
          }
          if (!res.pagination.hasNext) break;
        }

        if (lastPagination) {
          setViewState({
            items: merged,
            page: lastPagination.page,
            hasMore: lastPagination.hasNext,
            total: lastPagination.total,
            queryKey: currentQueryKey,
          });
        }
      } catch {
        // Silent background refresh should never clear restored items
      }
    },
    [currentQueryKey, debouncedSearch, pageSize, setViewState],
  );

  useEffect(() => {
    if (isRestored && viewStateRef.current?.queryKey === currentQueryKey) {
      setLoading(false);
      void revalidateLoadedPages(viewStateRef.current.page);
      return;
    }
    void loadPage(1);
  }, [currentQueryKey, isRestored, loadPage, revalidateLoadedPages]);

  return {
    items: viewState?.items ?? [],
    total: viewState?.total ?? 0,
    page: viewState?.page ?? 1,
    hasMore: viewState?.hasMore ?? false,
    loading,
    loadingMore,
    searchInput,
    setSearchInput,
    debouncedSearch,
    loadMore: () => {
      if (inFlightRef.current || loading || loadingMore || !viewStateRef.current?.hasMore) {
        return;
      }
      void loadPage((viewStateRef.current?.page ?? 1) + 1);
    },
    reload: (silent = false) => {
      if (silent && viewStateRef.current && viewStateRef.current.page > 1) {
        void revalidateLoadedPages(viewStateRef.current.page);
        return;
      }
      void loadPage(1, silent);
    },
    scrollRef,
    onScroll,
  };
}
