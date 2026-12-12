import React, { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { getStoredSpaceId } from "../lib/api-client";

const MAX_VIEW_CACHE_ENTRIES = 32;
const MAX_SCROLL_CACHE_ENTRIES = 64;

/**
 * Bounded LRU map that evicts the least-recently-used key once capacity is
 * exceeded, preventing unbounded memory growth on large multi-folder libraries.
 */
export class BoundedLruMap<T> {
  private readonly map = new Map<string, T>();
  private readonly maxEntries: number;

  constructor(maxEntries: number) {
    this.maxEntries = maxEntries;
  }

  get(key: string): T | undefined {
    const value = this.map.get(key);
    if (value === undefined && !this.map.has(key)) {
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, value as T);
    return value;
  }

  peek(key: string): T | undefined {
    return this.map.get(key);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      this.map.delete(oldestKey);
    }
  }

  updateAll(updater: (value: T, key: string) => T | undefined): void {
    for (const [key, value] of Array.from(this.map.entries())) {
      const next = updater(value, key);
      if (next === undefined) {
        this.map.delete(key);
      } else {
        this.map.set(key, next);
      }
    }
  }

  clear(): void {
    this.map.clear();
  }
}

// Global bounded caches for scroll positions & route view state
const scrollPositions = new BoundedLruMap<number>(MAX_SCROLL_CACHE_ENTRIES);
const viewStateCache = new BoundedLruMap<unknown>(MAX_VIEW_CACHE_ENTRIES);
const cacheClearListeners = new Set<() => void>();
const cacheDirtyListeners = new Set<(spaceId: string | null) => void>();

export function registerRestorationClearListener(listener: () => void): () => void {
  cacheClearListeners.add(listener);
  return () => {
    cacheClearListeners.delete(listener);
  };
}

export function registerRestorationDirtyListener(
  listener: (spaceId: string | null) => void,
): () => void {
  cacheDirtyListeners.add(listener);
  return () => {
    cacheDirtyListeners.delete(listener);
  };
}

export function markRestorationCachesDirty(spaceId: string | null): void {
  for (const listener of cacheDirtyListeners) {
    listener(spaceId);
  }
}

export function clearViewRestorationCache(): void {
  scrollPositions.clear();
  viewStateCache.clear();
  for (const listener of cacheClearListeners) {
    listener();
  }
}

export function getSavedScrollPosition(key: string): number | undefined {
  return scrollPositions.get(key);
}

export function setSavedScrollPosition(key: string, y: number): void {
  scrollPositions.set(key, Math.max(0, y));
}

/**
 * Restores `el.scrollTop = targetY` resiliently across React.lazy `<Suspense>`
 * boundaries and async grid hydration by watching child DOM/size changes for a
 * short window and stopping immediately if the user manually scrolls.
 */
export function restoreScrollElementResilient(
  el: HTMLElement,
  targetY: number,
  timeoutMs = 800,
): () => void {
  if (targetY <= 0) {
    el.scrollTop = 0;
    return () => {};
  }

  let cancelled = false;
  let rafId: number | null = null;
  let timerId: number | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let mutationObserver: MutationObserver | null = null;
  let observedChild: Element | null = null;

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (timerId !== null) window.clearTimeout(timerId);
    resizeObserver?.disconnect();
    mutationObserver?.disconnect();
    el.removeEventListener("wheel", cancelOnUserInput);
    el.removeEventListener("touchstart", cancelOnUserInput);
    el.removeEventListener("pointerdown", cancelOnUserInput);
  };

  const cancelOnUserInput = () => {
    cleanup();
  };

  el.addEventListener("wheel", cancelOnUserInput, { passive: true, once: true });
  el.addEventListener("touchstart", cancelOnUserInput, { passive: true, once: true });
  el.addEventListener("pointerdown", cancelOnUserInput, { passive: true, once: true });

  const tryApply = () => {
    if (cancelled) return;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTop = Math.min(targetY, maxScroll);
    if (maxScroll >= targetY - 2) {
      cleanup();
    }
  };

  const syncObservedChild = () => {
    if (cancelled || !resizeObserver) return;
    const child = el.firstElementChild;
    if (child !== observedChild) {
      resizeObserver.disconnect();
      observedChild = child;
      if (child) {
        resizeObserver.observe(child);
      }
    }
  };

  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      tryApply();
    });
    syncObservedChild();
  }

  if (typeof MutationObserver !== "undefined") {
    mutationObserver = new MutationObserver(() => {
      syncObservedChild();
      tryApply();
    });
    mutationObserver.observe(el, { childList: true, subtree: true });
  }

  rafId = requestAnimationFrame(() => {
    tryApply();
    if (!cancelled) {
      rafId = requestAnimationFrame(tryApply);
    }
  });

  timerId = window.setTimeout(cleanup, timeoutMs);

  return cleanup;
}

export interface UseViewRestorationOptions {
  /**
   * "pop" (default): restore cached state only on browser Back/Forward.
   * "always": restore cached state whenever this Space route key exists in LRU.
   */
  restorePolicy?: "pop" | "always";
}

/**
 * Universal hook to save & restore both View State (data items) and Scroll Position
 * across navigation (e.g. clicking a photo/album/folder and pressing browser Back).
 */
export function useViewRestoration<
  TState,
  TElement extends HTMLElement = HTMLDivElement,
>(
  initialState: TState | (() => TState),
  options?: UseViewRestorationOptions,
): {
  state: TState;
  setState: React.Dispatch<React.SetStateAction<TState>>;
  isRestored: boolean;
  scrollRef: React.RefObject<TElement | null>;
  onScroll: (e?: React.UIEvent<TElement>) => void;
  saveScroll: (y: number) => void;
} {
  const location = useLocation();
  const navType = useNavigationType();
  const spaceScope = getStoredSpaceId() || "default";
  const routeKey = `${spaceScope}::${location.pathname}${location.search}`;
  const isPop = navType === "POP";
  const shouldRestore = isPop || options?.restorePolicy === "always";

  const scrollRef = useRef<TElement | null>(null);
  const prevRouteKeyRef = useRef(routeKey);
  const initialStateRef = useRef(initialState);
  initialStateRef.current = initialState;

  const resolveFreshInitial = () => {
    const init = initialStateRef.current;
    return typeof init === "function" ? (init as () => TState)() : init;
  };

  // Evaluate restoration snapshot once per routeKey so writing initial state into
  // viewStateCache on render 1 never flips `isRestored` from false -> true on render 2
  // (which previously caused mount effects depending on `isRestored` to fire twice).
  const restorationSnapshotRef = useRef<{
    routeKey: string;
    isRestored: boolean;
    cachedState: TState | undefined;
  } | null>(null);

  if (
    restorationSnapshotRef.current === null ||
    restorationSnapshotRef.current.routeKey !== routeKey
  ) {
    const found = shouldRestore
      ? (viewStateCache.get(routeKey) as TState | undefined)
      : undefined;
    restorationSnapshotRef.current = {
      routeKey,
      isRestored: typeof found !== "undefined",
      cachedState: found,
    };
  }

  const cachedState = restorationSnapshotRef.current.cachedState;
  const isRestored = restorationSnapshotRef.current.isRestored;

  const [state, setState] = React.useState<TState>(() => {
    if (typeof cachedState !== "undefined") {
      return cachedState;
    }
    return resolveFreshInitial();
  });

  const effectiveState =
    prevRouteKeyRef.current === routeKey
      ? state
      : typeof cachedState !== "undefined"
        ? cachedState
        : resolveFreshInitial();

  // Handle routeKey changes when the component stays mounted (e.g. ExploreCategoryView -> ExploreCategoryView)
  useEffect(() => {
    if (prevRouteKeyRef.current !== routeKey) {
      prevRouteKeyRef.current = routeKey;
      const nextCached = restorationSnapshotRef.current?.cachedState;
      setState(
        typeof nextCached !== "undefined" ? nextCached : resolveFreshInitial(),
      );
      return;
    }
    viewStateCache.set(routeKey, state);
  }, [routeKey, shouldRestore, state]);

  // Restore scroll position after mount/route change if returning via Back/Forward
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    if (shouldRestore) {
      const savedY = scrollPositions.get(routeKey);
      if (typeof savedY === "number" && savedY > 0) {
        return restoreScrollElementResilient(el, savedY);
      }
      return undefined;
    }

    el.scrollTop = 0;
    return undefined;
  }, [routeKey, shouldRestore]);

  const onScroll = (e?: React.UIEvent<TElement>) => {
    const target = e?.currentTarget || scrollRef.current;
    if (target) {
      scrollPositions.set(routeKey, target.scrollTop);
    }
  };

  const saveScroll = (y: number) => {
    scrollPositions.set(routeKey, y);
  };

  return {
    state: effectiveState,
    setState,
    isRestored,
    scrollRef,
    onScroll,
    saveScroll,
  };
}
