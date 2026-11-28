import React, { useCallback, useMemo, useRef, useState } from "react";

export interface ScrubberPoint {
  dateKey: string;
  label: string;
  year: string;
  month: string;
}

interface TimelineScrubberProps {
  points: ScrubberPoint[];
  activeDateKey?: string | null;
  onSelectDate: (dateKey: string) => void;
}

const MAX_RAIL_ITEMS = 28;

export const TimelineScrubber: React.FC<TimelineScrubberProps> = ({
  points,
  activeDateKey,
  onSelectDate,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const lastDraggedDateRef = useRef<string | null>(null);

  const railPoints = useMemo(() => {
    if (points.length <= 1) return [];

    // Deduplicate points by month/year
    const distinctPoints: ScrubberPoint[] = [];
    const seenMonths = new Set<string>();

    for (const pt of points) {
      const key = `${pt.year}-${pt.month}`;
      if (!seenMonths.has(key)) {
        seenMonths.add(key);
        distinctPoints.push(pt);
      }
    }

    if (distinctPoints.length <= MAX_RAIL_ITEMS) {
      return distinctPoints;
    }

    // Preserve first occurrence of every year while evenly downsampling dense months
    const sampled: ScrubberPoint[] = [];
    const step = (distinctPoints.length - 1) / (MAX_RAIL_ITEMS - 1);
    const pickedIndices = new Set<number>([0, distinctPoints.length - 1]);

    for (let i = 0; i < distinctPoints.length; i++) {
      if (i === 0 || distinctPoints[i - 1]?.year !== distinctPoints[i].year) {
        pickedIndices.add(i);
      }
    }
    for (
      let k = 0;
      k < MAX_RAIL_ITEMS && pickedIndices.size < MAX_RAIL_ITEMS;
      k++
    ) {
      pickedIndices.add(Math.round(k * step));
    }

    const sortedIdx = Array.from(pickedIndices)
      .sort((a, b) => a - b)
      .slice(0, MAX_RAIL_ITEMS);

    for (const idx of sortedIdx) {
      sampled.push(distinctPoints[idx]);
    }
    return sampled;
  }, [points]);

  const activePoint = useMemo(() => {
    if (!activeDateKey || railPoints.length === 0) return null;
    const exact = points.find((p) => p.dateKey === activeDateKey);
    const targetYear = exact?.year ?? activeDateKey.split("-")[0] ?? "";
    const targetMonth = exact?.month;

    const exactRail = railPoints.find(
      (p) =>
        p.dateKey === activeDateKey ||
        (p.year === targetYear && targetMonth && p.month === targetMonth),
    );
    if (exactRail) return exactRail;

    return railPoints.find((p) => p.year === targetYear) ?? null;
  }, [activeDateKey, points, railPoints]);

  const findPointAtClientY = useCallback(
    (clientY: number): { point: ScrubberPoint; itemKey: string } | null => {
      const navEl = navRef.current;
      if (!navEl || railPoints.length === 0) return null;

      const buttons = navEl.querySelectorAll<HTMLButtonElement>(
        "button[data-rail-idx]",
      );
      let closestIdx = 0;
      let closestDist = Infinity;

      buttons.forEach((btn) => {
        const idx = Number(btn.dataset.railIdx);
        const rect = btn.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const dist = Math.abs(clientY - midY);
        if (dist < closestDist) {
          closestDist = dist;
          closestIdx = idx;
        }
      });

      const pt = railPoints[closestIdx];
      if (!pt) return null;
      return { point: pt, itemKey: `${pt.dateKey}-${closestIdx}` };
    },
    [railPoints],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    const hit = findPointAtClientY(e.clientY);
    if (hit) {
      setHoveredKey(hit.itemKey);
      if (lastDraggedDateRef.current !== hit.point.dateKey) {
        lastDraggedDateRef.current = hit.point.dateKey;
        onSelectDate(hit.point.dateKey);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDragging) return;
    const hit = findPointAtClientY(e.clientY);
    if (hit) {
      setHoveredKey(hit.itemKey);
      if (lastDraggedDateRef.current !== hit.point.dateKey) {
        lastDraggedDateRef.current = hit.point.dateKey;
        onSelectDate(hit.point.dateKey);
      }
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    lastDraggedDateRef.current = null;
    setHoveredKey(null);
  };

  if (railPoints.length <= 1) return null;

  return (
    <div className="fixed right-2.5 sm:right-3.5 top-24 bottom-6 z-20 flex flex-col justify-center items-end select-none pointer-events-none">
      {/* Minimalist Timeline Rail */}
      <nav
        ref={navRef}
        aria-label="Timeline year jump"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className={`pointer-events-auto group/rail flex flex-col items-end rounded-full px-1.5 py-2 transition-all duration-200 touch-none ${
          isDragging
            ? "bg-elevated/90 backdrop-blur-md shadow-lg"
            : "hover:bg-canvas/75 hover:backdrop-blur-md"
        }`}
      >
        {railPoints.map((pt, idx) => {
          const isYearFirst =
            idx === 0 || railPoints[idx - 1]?.year !== pt.year;
          const itemKey = `${pt.dateKey}-${idx}`;
          const isHovered = hoveredKey === itemKey;
          const isActiveYear = activePoint?.year === pt.year;
          const isActiveMonth = activePoint?.dateKey === pt.dateKey;

          return (
            <button
              key={itemKey}
              type="button"
              data-rail-idx={idx}
              onClick={() => onSelectDate(pt.dateKey)}
              onMouseEnter={() => !isDragging && setHoveredKey(itemKey)}
              onMouseLeave={() => !isDragging && setHoveredKey(null)}
              title={`${pt.month} ${pt.year}`}
              className="group relative flex items-center justify-end w-full py-[3px] px-0.5 cursor-pointer"
            >
              {/* Floating Preview Pill beside the hovered / scrubbed tick */}
              {isHovered && (
                <span className="pointer-events-none absolute right-full mr-3 py-1 px-2.5 rounded-full bg-elevated/95 border border-border-default shadow-lg backdrop-blur-md text-[11px] font-semibold text-content-primary whitespace-nowrap animate-in fade-in zoom-in-95 duration-75">
                  {pt.month} {pt.year}
                </span>
              )}

              {isYearFirst ? (
                <span
                  className={`text-[10px] leading-none tracking-tight tabular-nums transition-all duration-150 ${
                    isHovered
                      ? "font-bold text-accent scale-110"
                      : isActiveYear
                        ? "font-bold text-accent"
                        : "font-semibold text-content-muted/80 group-hover/rail:text-content-secondary group-hover:text-content-primary"
                  }`}
                >
                  {pt.year}
                </span>
              ) : (
                <span
                  className={`my-[2px] h-[2px] rounded-full transition-all duration-150 ${
                    isHovered
                      ? "w-4 bg-accent"
                      : isActiveMonth
                        ? "w-3 bg-accent"
                        : "w-1.5 bg-content-subtle/50 group-hover/rail:bg-content-muted/75 group-hover:w-3 group-hover:bg-accent"
                  }`}
                />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
