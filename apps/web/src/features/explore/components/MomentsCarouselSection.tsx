import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  MapPin,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { MediaType, MomentCoverSummary, MomentKind } from "@repo/contracts";
import { api } from "../../../common/lib/api-client";

interface MomentsCarouselSectionProps {
  moments: MomentCoverSummary[];
  onDismiss: (moment: MomentCoverSummary) => Promise<void> | void;
}

const ROW_HEIGHT_PX = 196;

function computeCardWidth(aspectRatio: number | null): number {
  const safeAspect =
    aspectRatio && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? Math.min(1.68, Math.max(0.78, aspectRatio))
      : 1.25;
  return Math.round(ROW_HEIGHT_PX * safeAspect);
}

function getKindBadgeLabel(moment: MomentCoverSummary): string | null {
  switch (moment.kind) {
    case MomentKind.ON_THIS_DAY:
      return "On This Day";
    case MomentKind.TRIP:
      return "Trip";
    case MomentKind.MONTHLY_HIGHLIGHT:
      return "Highlight";
    case MomentKind.RECENT_HIGHLIGHT:
      return "Recent";
    default:
      return null;
  }
}

export const MomentsCarouselSection: React.FC<MomentsCarouselSectionProps> = ({
  moments,
  onDismiss,
}) => {
  const navigate = useNavigate();
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [dismissingId, setDismissingId] = useState<string | null>(null);

  const updateScrollButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollButtons);
    ro.observe(el);
    return () => ro.disconnect();
  }, [moments.length, updateScrollButtons]);

  if (moments.length === 0) {
    return null;
  }

  const scrollTrack = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const delta = Math.max(280, Math.round(el.clientWidth * 0.72)) * direction;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  const handleDismissClick = async (
    moment: MomentCoverSummary,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    if (dismissingId) return;
    setDismissingId(moment.id);
    try {
      await onDismiss(moment);
    } finally {
      setDismissingId(null);
    }
  };

  return (
    <section className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-accent" />
          <span>Moments ({moments.length})</span>
        </h2>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollTrack(-1)}
              disabled={!canScrollLeft}
              aria-label="Scroll moments left"
              className="h-7 w-7 rounded-full border border-border-subtle bg-surface flex items-center justify-center text-content-secondary hover:text-content-primary hover:border-border-hover disabled:opacity-35 disabled:cursor-default cursor-pointer transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollTrack(1)}
              disabled={!canScrollRight}
              aria-label="Scroll moments right"
              className="h-7 w-7 rounded-full border border-border-subtle bg-surface flex items-center justify-center text-content-secondary hover:text-content-primary hover:border-border-hover disabled:opacity-35 disabled:cursor-default cursor-pointer transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate("/explore/moments")}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-subtle cursor-pointer transition-colors"
          >
            <span>View all</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Single-Row Justified Slider */}
      <div className="relative group/slider">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollTrack(-1)}
            aria-label="Previous moments"
            className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 z-20 h-9 w-9 items-center justify-center rounded-full bg-elevated/90 border border-border-default text-content-primary shadow-lg backdrop-blur-md hover:bg-surface-hover cursor-pointer transition-all"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollTrack(1)}
            aria-label="Next moments"
            className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 z-20 h-9 w-9 items-center justify-center rounded-full bg-elevated/90 border border-border-default text-content-primary shadow-lg backdrop-blur-md hover:bg-surface-hover cursor-pointer transition-all"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

        <div
          ref={trackRef}
          onScroll={updateScrollButtons}
          className="flex items-stretch gap-3 overflow-x-auto no-scrollbar scroll-smooth pb-1"
        >
          {moments.map((moment) => {
            const widthPx = computeCardWidth(moment.coverAspectRatio);
            const kindLabel = getKindBadgeLabel(moment);
            const isDismissing = dismissingId === moment.id;

            return (
              <div
                key={moment.id}
                onClick={() =>
                  navigate(`/explore/moments/${encodeURIComponent(moment.id)}`)
                }
                style={{ width: `${widthPx}px`, height: `${ROW_HEIGHT_PX}px` }}
                className={`group relative shrink-0 overflow-hidden rounded-2xl border border-border-subtle bg-surface cursor-pointer hover:border-border-hover transition-all select-none ${
                  isDismissing ? "opacity-50 pointer-events-none" : ""
                }`}
              >
                <img
                  src={api.photos.getThumbnailUrl(moment.coverMediaId, "medium")}
                  alt={moment.title}
                  loading="lazy"
                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                />

                {/* Top Left Kind Badge */}
                {kindLabel && (
                  <div className="absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-full bg-elevated/85 border border-border-subtle px-2 py-0.5 text-[10px] font-semibold text-content-primary backdrop-blur-md">
                    {moment.kind === MomentKind.TRIP && (
                      <MapPin className="h-2.5 w-2.5 text-accent" />
                    )}
                    {moment.coverMediaType === MediaType.VIDEO && (
                      <Play className="h-2.5 w-2.5 fill-current text-accent" />
                    )}
                    <span>{kindLabel}</span>
                  </div>
                )}

                {/* Top Right Dismiss Button */}
                <button
                  type="button"
                  onClick={(e) => void handleDismissClick(moment, e)}
                  title="Dismiss this moment"
                  aria-label={`Dismiss ${moment.title}`}
                  className="absolute top-2 right-2 z-10 h-7 w-7 rounded-full bg-elevated/85 hover:bg-danger-subtle border border-border-subtle text-content-secondary hover:text-danger hover:border-danger-border backdrop-blur-md flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                {/* Bottom Frosted Caption */}
                <div className="absolute inset-x-2 bottom-2 z-10 rounded-xl bg-elevated/85 border border-border-subtle px-2.5 py-1.5 backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-content-primary truncate">
                      {moment.title}
                    </p>
                    <span className="shrink-0 rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-medium text-content-secondary">
                      {moment.itemCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-content-muted truncate">
                    {moment.subtitle}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
