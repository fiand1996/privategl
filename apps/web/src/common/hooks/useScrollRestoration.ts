import { useEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// In-memory cache for scroll positions keyed by route pathname + search
const scrollPositions = new Map<string, number>();

/**
 * Hook to automatically save and restore scroll position for inner scrollable containers.
 * Restores position when user navigates back/forward (POP action).
 */
export function useScrollRestoration<T extends HTMLElement = HTMLDivElement>() {
  const location = useLocation();
  const navType = useNavigationType();
  const ref = useRef<T>(null);
  const key = `${location.pathname}${location.search}`;

  // Restore scroll position on mount or key change
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (navType === "POP") {
      const savedY = scrollPositions.get(key);
      if (typeof savedY === "number" && savedY > 0) {
        const rafId = requestAnimationFrame(() => {
          if (ref.current) {
            ref.current.scrollTop = savedY;
          }
        });
        return () => cancelAnimationFrame(rafId);
      }
      return undefined;
    }

    el.scrollTop = 0;
    return undefined;
  }, [key, navType]);

  // Save scroll position on scroll
  const handleScroll = () => {
    if (ref.current) {
      scrollPositions.set(key, ref.current.scrollTop);
    }
  };

  return { ref, onScroll: handleScroll };
}
