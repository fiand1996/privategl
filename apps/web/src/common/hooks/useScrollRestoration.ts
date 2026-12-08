import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { getStoredSpaceId } from "../lib/api-client";
import {
  getSavedScrollPosition,
  restoreScrollElementResilient,
  setSavedScrollPosition,
} from "./useViewRestoration";

/**
 * Automatically saves and restores scroll position for inner scrollable
 * containers (`AppLayout`), waiting for lazy `<Suspense>` children and async
 * cached layout before applying the saved offset on Back/Forward navigation.
 */
export function useScrollRestoration<T extends HTMLElement = HTMLDivElement>() {
  const location = useLocation();
  const navType = useNavigationType();
  const ref = useRef<T>(null);
  const spaceScope = getStoredSpaceId() || "default";
  const key = `${spaceScope}::${location.pathname}${location.search}`;

  // Restore scroll position on mount or route key change
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;

    if (navType === "POP") {
      const savedY = getSavedScrollPosition(key);
      if (typeof savedY === "number" && savedY > 0) {
        return restoreScrollElementResilient(el, savedY);
      }
      return undefined;
    }

    el.scrollTop = 0;
    return undefined;
  }, [key, navType]);

  // Save scroll position on scroll
  const handleScroll = () => {
    if (ref.current) {
      setSavedScrollPosition(key, ref.current.scrollTop);
    }
  };

  return { ref, onScroll: handleScroll };
}
