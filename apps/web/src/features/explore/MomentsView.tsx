import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  EyeOff,
  MapPin,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { MediaType, MomentCoverSummary, MomentKind } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Button } from "../../common/components/ui/Button";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";

function getKindBadgeLabel(kind: MomentKind): string {
  switch (kind) {
    case MomentKind.ON_THIS_DAY:
      return "On This Day";
    case MomentKind.TRIP:
      return "Trip";
    case MomentKind.MONTHLY_HIGHLIGHT:
      return "Highlight";
    case MomentKind.RECENT_HIGHLIGHT:
      return "Recent";
  }
}

export const MomentsView: React.FC = () => {
  const navigate = useNavigate();
  const { error: toastError, success: toastSuccess } = useToast();

  const [moments, setMoments] = useState<MomentCoverSummary[]>([]);
  const [dismissedCount, setDismissedCount] = useState(0);
  const [showDismissed, setShowDismissed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadMoments = useCallback(
    async (includeDismissed: boolean) => {
      setLoading(true);
      try {
        const res = await api.moments.list({ includeDismissed });
        setMoments(res.moments);
        setDismissedCount(res.dismissedCount);
      } catch {
        toastError("Failed to load moments");
      } finally {
        setLoading(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    void loadMoments(showDismissed);
  }, [loadMoments, showDismissed]);

  const handleDismiss = async (
    moment: MomentCoverSummary,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    if (busyKey) return;
    setBusyKey(moment.id);
    try {
      await api.moments.dismiss(moment.id);
      if (showDismissed) {
        setMoments((prev) =>
          prev.map((m) => (m.id === moment.id ? { ...m, isDismissed: true } : m)),
        );
      } else {
        setMoments((prev) => prev.filter((m) => m.id !== moment.id));
      }
      setDismissedCount((n) => n + 1);
      toastSuccess(`Dismissed "${moment.title}"`);
    } catch {
      toastError("Failed to dismiss moment");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestore = async (
    moment: MomentCoverSummary,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    if (busyKey) return;
    setBusyKey(moment.id);
    try {
      await api.moments.restoreDismissed(moment.id);
      setMoments((prev) =>
        prev.map((m) => (m.id === moment.id ? { ...m, isDismissed: false } : m)),
      );
      setDismissedCount((n) => Math.max(0, n - 1));
      toastSuccess(`Restored "${moment.title}"`);
    } catch {
      toastError("Failed to restore moment");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => navigate("/explore")}
            className="flex items-center gap-1.5 text-xs font-semibold text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Explore</span>
          </button>

          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-accent-subtle border border-accent-border flex items-center justify-center text-accent shrink-0">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-content-primary">
                Moments
              </h1>
              <p className="text-xs sm:text-sm text-content-muted">
                On This Day memories, location trips, and curated monthly highlights
              </p>
            </div>
          </div>
        </div>

        {(dismissedCount > 0 || showDismissed) && (
          <Button
            size="sm"
            variant={showDismissed ? "primary" : "outline"}
            onClick={() => setShowDismissed((v) => !v)}
          >
            <EyeOff className="h-3.5 w-3.5" />
            <span>
              {showDismissed
                ? "Hide Dismissed"
                : `Show Dismissed (${dismissedCount})`}
            </span>
          </Button>
        )}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : moments.length === 0 ? (
        <div className="py-12">
          <EmptyState
            icon={<Sparkles className="h-8 w-8 text-content-muted" />}
            title="No moments to show"
            description="Scan more photos or restore dismissed moments to revisit highlights from your library."
            actionLabel={dismissedCount > 0 ? "Show Dismissed Moments" : "Back to Explore"}
            onAction={() => {
              if (dismissedCount > 0) {
                setShowDismissed(true);
              } else {
                navigate("/explore");
              }
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {moments.map((moment) => {
            const isBusy = busyKey === moment.id;

            return (
              <div
                key={moment.id}
                onClick={() =>
                  navigate(`/explore/moments/${encodeURIComponent(moment.id)}`)
                }
                className={`group relative h-56 overflow-hidden rounded-2xl border border-border-subtle bg-surface cursor-pointer hover:border-border-hover transition-all select-none ${
                  moment.isDismissed ? "opacity-65" : ""
                } ${isBusy ? "pointer-events-none opacity-50" : ""}`}
              >
                <img
                  src={api.photos.getThumbnailUrl(moment.coverMediaId, "medium")}
                  alt={moment.title}
                  loading="lazy"
                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                />

                {/* Top Left Badge */}
                <div className="absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-elevated/85 border border-border-subtle px-2.5 py-0.5 text-[11px] font-semibold text-content-primary backdrop-blur-md">
                  {moment.kind === MomentKind.TRIP && (
                    <MapPin className="h-3 w-3 text-accent" />
                  )}
                  {moment.coverMediaType === MediaType.VIDEO && (
                    <Play className="h-3 w-3 fill-current text-accent" />
                  )}
                  <span>{getKindBadgeLabel(moment.kind)}</span>
                </div>

                {/* Top Right Dismiss or Restore */}
                {moment.isDismissed ? (
                  <button
                    type="button"
                    onClick={(e) => void handleRestore(moment, e)}
                    title="Restore moment"
                    className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-elevated/90 hover:bg-accent-subtle border border-border-subtle px-2.5 py-1 text-[11px] font-medium text-content-primary hover:text-accent backdrop-blur-md cursor-pointer transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Restore</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => void handleDismiss(moment, e)}
                    title="Dismiss this moment"
                    aria-label={`Dismiss ${moment.title}`}
                    className="absolute top-2.5 right-2.5 z-10 h-7 w-7 rounded-full bg-elevated/85 hover:bg-danger-subtle border border-border-subtle text-content-secondary hover:text-danger hover:border-danger-border backdrop-blur-md flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-all cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Bottom Frosted Caption */}
                <div className="absolute inset-x-2.5 bottom-2.5 z-10 rounded-xl bg-elevated/85 border border-border-subtle px-3 py-2 backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-content-primary truncate">
                      {moment.title}
                    </p>
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-content-secondary">
                      {moment.itemCount} items
                    </span>
                  </div>
                  <p className="text-xs text-content-muted truncate mt-0.5">
                    {moment.subtitle}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
