import React, { useCallback, useEffect, useState } from "react";
import {
  MediaItemRecord,
  TagSuggestionItem,
  TagSuggestionsResponse,
} from "@repo/contracts";
import {
  Check,
  CheckCheck,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../../../common/lib/api-client";
import { useToast } from "../../../common/context/ToastContext";
import { Button } from "../../../common/components/ui/Button";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { EmptyState } from "../../../common/components/ui/EmptyState";

interface TagSuggestionsModalProps {
  isOpen: boolean;
  tagId: string;
  tagName: string;
  canEdit: boolean;
  onClose: () => void;
  onAcceptedAny: () => void;
  onPreviewMedia?: (media: MediaItemRecord) => void;
}

const SENSITIVITY_PRESETS = [
  { label: "Strict", minScore: 0.6 },
  { label: "Balanced", minScore: 0.52 },
  { label: "Broad", minScore: 0.42 },
] as const;

export const TagSuggestionsModal: React.FC<TagSuggestionsModalProps> = ({
  isOpen,
  tagId,
  tagName,
  canEdit,
  onClose,
  onAcceptedAny,
  onPreviewMedia,
}) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [minScore, setMinScore] = useState<number>(0.52);
  const [loading, setLoading] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [acceptedTotal, setAcceptedTotal] = useState(0);
  const [data, setData] = useState<TagSuggestionsResponse | null>(null);
  const [items, setItems] = useState<TagSuggestionItem[]>([]);

  const fetchSuggestions = useCallback(
    async (scoreThreshold: number) => {
      if (!tagId) return;
      setLoading(true);
      try {
        const res = await api.tags.getSuggestions(tagId, {
          limit: 48,
          minScore: scoreThreshold,
        });
        setData(res);
        setItems(res.items);
      } catch {
        toastError("Failed to compute tag suggestions");
      } finally {
        setLoading(false);
      }
    },
    [tagId, toastError],
  );

  useEffect(() => {
    if (!isOpen) return;
    setAcceptedTotal(0);
    void fetchSuggestions(minScore);
  }, [isOpen, minScore, fetchSuggestions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAccept = async (mediaIds: string[]) => {
    if (!canEdit || mediaIds.length === 0) return;
    const isBulk = mediaIds.length > 1;
    if (isBulk) {
      setBulkBusy(true);
    } else {
      setBusyIds((prev) => new Set(prev).add(mediaIds[0]));
    }
    try {
      const res = await api.tags.acceptSuggestions(tagId, { mediaIds });
      const idSet = new Set(mediaIds);
      setItems((prev) => prev.filter((item) => !idSet.has(item.media.id)));
      setData((prev) =>
        prev
          ? {
              ...prev,
              positiveExampleCount: prev.positiveExampleCount + res.affectedCount,
            }
          : prev,
      );
      setAcceptedTotal((n) => n + res.affectedCount);
      onAcceptedAny();
      toastSuccess(
        res.affectedCount === 1
          ? `Tagged photo with #${tagName}`
          : `Tagged ${res.affectedCount} photos with #${tagName}`,
      );
    } catch {
      toastError("Failed to apply tag");
    } finally {
      if (isBulk) {
        setBulkBusy(false);
      } else {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(mediaIds[0]);
          return next;
        });
      }
    }
  };

  const handleReject = async (mediaId: string) => {
    if (!canEdit) return;
    setBusyIds((prev) => new Set(prev).add(mediaId));
    try {
      await api.tags.rejectSuggestions(tagId, { mediaIds: [mediaId] });
      setItems((prev) => prev.filter((item) => item.media.id !== mediaId));
      setData((prev) =>
        prev
          ? {
              ...prev,
              rejectedExampleCount: prev.rejectedExampleCount + 1,
            }
          : prev,
      );
    } catch {
      toastError("Failed to save rejection feedback");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(mediaId);
        return next;
      });
    }
  };

  const notEnoughExamples =
    data !== null && data.positiveExampleCount < data.minExamplesRequired;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-3 sm:p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border-default bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-canvas/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-border bg-accent-subtle text-accent">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-content-primary">
                Find more #{tagName}
              </h2>
              <p className="text-xs text-content-muted">
                {data
                  ? `Based on ${data.positiveExampleCount} indexed ${data.positiveExampleCount === 1 ? "photo" : "photos"} · ${data.rejectedExampleCount} rejected`
                  : "Analyzing visual embeddings in this Space..."}
                {acceptedTotal > 0 ? ` · ${acceptedTotal} tagged this session` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Sensitivity selector */}
            <div className="inline-flex rounded-xl border border-border-default bg-surface p-0.5">
              {SENSITIVITY_PRESETS.map((preset) => {
                const active = minScore === preset.minScore;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={loading}
                    onClick={() => setMinScore(preset.minScore)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-content-secondary hover:text-content-primary"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <Button
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void fetchSuggestions(minScore)}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Re-scan</span>
            </Button>

            {canEdit && items.length > 0 && (
              <Button
                size="sm"
                variant="primary"
                isLoading={bulkBusy}
                disabled={loading}
                onClick={() => void handleAccept(items.map((i) => i.media.id))}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Approve All ({items.length})</span>
              </Button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-content-muted hover:bg-surface-hover hover:text-content-primary transition-colors cursor-pointer"
              title="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-canvas">
          {loading && items.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {Array.from({ length: 15 }).map((_, i) => (
                <Skeleton key={i} className="aspect-square rounded-xl" />
              ))}
            </div>
          ) : notEnoughExamples ? (
            <EmptyState
              icon={<Sparkles className="h-8 w-8 text-accent" />}
              title={`Need at least ${data.minExamplesRequired} indexed examples`}
              description={`#${tagName} currently has ${data.positiveExampleCount} photo${data.positiveExampleCount === 1 ? "" : "s"} with SigLIP embeddings. Tag a few more photos (and ensure Semantic Search ML indexing is enabled) so PrivateGL can match visually similar photos.`}
            />
          ) : items.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="h-8 w-8 text-content-muted" />}
              title="No matching suggestions right now"
              description="Try switching to Broad sensitivity, or click Re-scan after tagging a few more examples."
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {items.map((item) => {
                const isBusy = busyIds.has(item.media.id) || bulkBusy;
                const scorePct = Math.round(Math.min(Math.max(item.score, 0), 1) * 100);
                return (
                  <div
                    key={item.media.id}
                    className="group flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface transition-colors hover:border-border-hover"
                  >
                    <div
                      className={`relative aspect-square overflow-hidden bg-muted ${
                        onPreviewMedia ? "cursor-pointer" : ""
                      }`}
                      onClick={() => onPreviewMedia?.(item.media)}
                    >
                      <img
                        src={api.photos.getThumbnailUrl(item.media.id, "small")}
                        alt={item.media.filename}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                      />
                      <span className="absolute top-2 left-2 rounded-full border border-border-subtle bg-surface/90 px-2 py-0.5 text-[10px] font-semibold text-content-primary backdrop-blur-sm">
                        {scorePct}% match
                      </span>
                    </div>

                    {canEdit && (
                      <div className="grid grid-cols-2 gap-1.5 p-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReject(item.media.id)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-border-default bg-canvas px-2 py-1.5 text-xs font-medium text-content-secondary hover:border-danger-border hover:bg-danger-subtle hover:text-danger disabled:opacity-40 transition-colors cursor-pointer"
                          title="Not this tag (remember)"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAccept([item.media.id])}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-success-border bg-success-subtle px-2 py-1.5 text-xs font-semibold text-success hover:opacity-90 disabled:opacity-40 transition-colors cursor-pointer"
                          title={`Tag with #${tagName}`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Tag</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
