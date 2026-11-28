import React, { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { getStoredSpaceId } from "../lib/api-client";

// Global in-memory cache for scroll coordinates
const scrollPositions = new Map<string, number>();

// Global in-memory cache for view states (data, items, filters)
const viewStateCache = new Map<string, unknown>();

export function clearViewRestorationCache(): void {
  scrollPositions.clear();
  viewStateCache.clear();
}

/**
 * Universal hook to save & restore both View State (data items) and Scroll Position
 * across navigation (e.g. clicking a photo/album/folder and pressing browser Back).
 */
export function useViewRestoration<TState, TElement extends HTMLElement = HTMLDivElement>(
  initialState: TState | (() => TState)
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

  const scrollRef = useRef<TElement | null>(null);
  const prevRouteKeyRef = useRef(routeKey);
  const initialStateRef = useRef(initialState);
  initialStateRef.current = initialState;

  const resolveFreshInitial = () => {
    const init = initialStateRef.current;
    return typeof init === "function" ? (init as () => TState)() : init;
  };

  // Check if we have cached state for this exact route from a previous visit
  const cachedState = isPop ? (viewStateCache.get(routeKey) as TState | undefined) : undefined;
  const isRestored = typeof cachedState !== "undefined";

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
      const nextCached = isPop
        ? (viewStateCache.get(routeKey) as TState | undefined)
        : undefined;
      setState(
        typeof nextCached !== "undefined" ? nextCached : resolveFreshInitial(),
      );
      return;
    }
    viewStateCache.set(routeKey, state);
  }, [routeKey, isPop, state]);

  // Restore scroll position after mount/route change if returning via Back/Forward
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    if (isPop) {
      const savedY = scrollPositions.get(routeKey);
      if (typeof savedY === "number" && savedY > 0) {
        const rafId = requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = savedY;
          }
        });
        return () => cancelAnimationFrame(rafId);
      }
      return undefined;
    }

    el.scrollTop = 0;
    return undefined;
  }, [routeKey, isPop]);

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
