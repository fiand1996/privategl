import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Image as ImageIcon, MapPin, Sparkles, X } from "lucide-react";
import {
  MediaItemRecord,
  MediaTimelineGroup,
  MomentCoverSummary,
  MomentKind,
} from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { resolveBackNavigation } from "../../common/lib/navigation";
import { useToast } from "../../common/context/ToastContext";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { LightboxModal } from "../photos/LightboxModal";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "./components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import { JustifiedMediaGrid } from "../photos/components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "../photos/components/MediaDateGroupHeader";
import {
  MediaSelectionBar,
  mergeTimelineGroups,
  patchMediaInGroups,
  removeMediaIdsFromGroups,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { useMediaBulkActions } from "../photos/hooks/useMediaBulkActions";

interface MomentDetailViewState {
  key: string;
  moment: MomentCoverSummary | null;
  groups: MediaTimelineGroup[];
  totalItems: number;
  nextCursor: string | null;
  hasMore: boolean;
}

function getKindLabel(kind: MomentKind): string {
  switch (kind) {
    case MomentKind.ON_THIS_DAY:
      return "On This Day";
    case MomentKind.TRIP:
      return "Trip & Location";
    case MomentKind.MONTHLY_HIGHLIGHT:
      return "Monthly Highlights";
    case MomentKind.RECENT_HIGHLIGHT:
      return "Recent Captures";
  }
}

export const MomentDetailView: React.FC = () => {
  const { key } = useParams<{ key: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const backNav = resolveBackNavigation(location.state);
  const { error: toastError, success: toastSuccess } = useToast();

  const decodedKey = key ? decodeURIComponent(key) : "";

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<MomentDetailViewState, HTMLDivElement>({
    key: "",
    moment: null,
    groups: [],
    totalItems: 0,
    nextCursor: null,
    hasMore: false,
  });
  const { moment, groups, totalItems, nextCursor, hasMore } = viewState;
  usePageTitle(moment?.title || null);
  const setGroups = useCallback(
    (updater: React.SetStateAction<MediaTimelineGroup[]>) =>
      setViewState((prev) => ({
        ...prev,
        groups: typeof updater === "function" ? updater(prev.groups) : updater,
      })),
    [setViewState],
  );
  const setTotalItems = useCallback(
    (updater: React.SetStateAction<number>) =>
      setViewState((prev) => ({
        ...prev,
        totalItems: typeof updater === "function" ? updater(prev.totalItems) : updater,
      })),
    [setViewState],
  );
  const [loading, setLoading] = useState(
    !(isRestored && viewState.key === decodedKey && moment !== null),
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [tagPersonOpen, setTagPersonOpen] = useState(false);
  const [bulkMetaModal, setBulkMetaModal] = useState<BulkMetadataMode | null>(null);
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const {
    bulkBusy,
    handleBulkRate,
    handleBulkArchive,
    handleBulkTrash,
    handleBulkReindexMl,
  } = useMediaBulkActions({
      selectedIds,
      onClearSelection: clearSelection,
      onRatingUpdated: (ids, rating) =>
        setGroups((prev) => patchMediaInGroups(prev, ids, { rating })),
      onItemsRemoved: (ids, count) => {
        setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
        setTotalItems((n) => Math.max(0, n - count));
      },
    });

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const loadMomentDetail = useCallback(
    async (cursor?: string, silent = false) => {
      if (!decodedKey) return;
      if (cursor) {
        setLoadingMore(true);
      } else if (!silent) {
        setLoading(true);
      }

      try {
        const res = await api.moments.getDetail(decodedKey, { cursor, limit: 120 });
        setViewState((prev) => ({
          key: decodedKey,
          moment: res.moment,
          groups: cursor ? mergeTimelineGroups(prev.groups, res.groups) : res.groups,
          totalItems:
            !cursor || res.totalItems >= 0 ? res.totalItems : prev.totalItems,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
        }));
      } catch {
        toastError("Failed to load moment");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [decodedKey, setViewState, toastError],
  );

  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;

  useEffect(() => {
    const cached = viewStateRef.current;
    if (isRestored && cached.key === decodedKey && cached.moment !== null) {
      setLoading(false);
      return;
    }
    void loadMomentDetail();
  }, [decodedKey, isRestored, loadMomentDetail]);

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    if (
      el.scrollTop + el.clientHeight >= el.scrollHeight - 400 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void loadMomentDetail(nextCursor, true);
    }
  };

  const handleDismissMoment = async () => {
    if (!moment || dismissing) return;
    setDismissing(true);
    try {
      await api.moments.dismiss(moment.id);
      toastSuccess(`Dismissed "${moment.title}"`);
      navigate("/explore");
    } catch {
      toastError("Failed to dismiss moment");
    } finally {
      setDismissing(false);
    }
  };

  const toggleSelectPhoto = (photoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
  };

  const toggleFavorite = async (photo: MediaItemRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nextFav = !photo.isFavorite;
      await api.photos.update(photo.id, { isFavorite: nextFav });
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) =>
            i.id === photo.id ? { ...i, isFavorite: nextFav } : i,
          ),
        })),
      );
      toastSuccess(nextFav ? "Added to favorites" : "Removed from favorites");
    } catch {
      toastError("Failed to update favorite");
    }
  };

  if (loading && !moment) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
        <Skeleton className="h-6 w-32 rounded-md" />
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-[3px]" />
          ))}
        </div>
      </div>
    );
  }

  if (!moment) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto text-center py-20">
        <EmptyState
          icon={<Sparkles className="h-8 w-8 text-content-muted" />}
          title="Moment not found"
          description="This moment does not exist or no longer has media items."
          actionLabel="Back to Explore"
          onAction={() => navigate("/explore")}
        />
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      className="relative h-full overflow-y-auto bg-canvas"
    >
      {/* Header */}
      <div className="border-b border-border-default/60 bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto space-y-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => backNav.goBack(navigate)}
              className="flex items-center gap-1.5 text-xs font-semibold text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{backNav.label}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate("/explore/moments")}
              className="text-xs font-medium text-accent hover:underline cursor-pointer"
            >
              All Moments
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-content-primary">
                  {moment.title}
                </h1>
                <Badge variant="info">{getKindLabel(moment.kind)}</Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-content-muted">
                <span>{moment.subtitle}</span>
                <span>•</span>
                <span>
                  {totalItems.toLocaleString()}{" "}
                  {totalItems === 1 ? "item" : "items"}
                </span>
                {moment.locationLabel && (
                  <>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-content-secondary">
                      <MapPin className="h-3 w-3 text-accent" />
                      {moment.locationLabel}
                    </span>
                  </>
                )}
              </div>
            </div>

            {!moment.isDismissed && (
              <Button
                size="sm"
                variant="outline"
                isLoading={dismissing}
                onClick={() => void handleDismissMoment()}
                className="self-start sm:self-auto"
              >
                <X className="h-3.5 w-3.5" />
                <span>Dismiss</span>
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Media Grid */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {groups.length === 0 ? (
          <EmptyState
            icon={<ImageIcon className="h-8 w-8 text-content-muted" />}
            title="No items in this moment"
            description="Photos belonging to this moment were archived or removed."
          />
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <MediaDateGroupHeader
                  group={group}
                  selectedIds={selectedIds}
                  onToggleGroup={(grp) =>
                    setSelectedIds((prev) => toggleMediaGroupSelection(prev, grp))
                  }
                />

                <JustifiedMediaGrid
                  items={group.items}
                  selectedIds={selectedIds}
                  onClickItem={setLightboxPhoto}
                  onSelectItem={toggleSelectPhoto}
                  onToggleFavorite={toggleFavorite}
                />
              </div>
            ))}

            {hasMore && (
              <div className="flex justify-center pt-2 pb-4">
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={loadingMore}
                  onClick={() => {
                    if (nextCursor && !loadingMore) {
                      void loadMomentDetail(nextCursor, true);
                    }
                  }}
                >
                  {loadingMore ? "Loading more..." : "Load More"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selection Bar */}
      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={allPhotos.filter((p) => selectedIds.has(p.id))}
        totalLoadedCount={allPhotos.length}
        mode="library"
        busy={bulkBusy}
        onSelectAll={() => setSelectedIds(new Set(allPhotos.map((p) => p.id)))}
        onAddToAlbum={() => setAddToAlbumOpen(true)}
        onTagPerson={() => setTagPersonOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onDownloadZip={() =>
          triggerSelectedZipDownload(selectedIds, toastError, moment.title)
        }
        onRate={(rating) => void handleBulkRate(rating)}
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onArchive={() => void handleBulkArchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={clearSelection}
      />

      <AddToVirtualAlbumModal
        isOpen={addToAlbumOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setAddToAlbumOpen(false)}
        onAdded={() => setSelectedIds(new Set())}
      />

      <TagPersonModal
        isOpen={tagPersonOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setTagPersonOpen(false)}
        onTagged={() => setSelectedIds(new Set())}
      />

      <BulkTagsAndDateModal
        isOpen={bulkMetaModal !== null}
        mode={bulkMetaModal ?? "tags"}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setBulkMetaModal(null)}
        onUpdated={({ mode }) => {
          setSelectedIds(new Set());
          if (mode === "date") {
            void loadMomentDetail();
          }
        }}
      />

      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allPhotos}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={setLightboxPhoto}
          onPhotoUpdated={(updated) => {
            setGroups((prev) =>
              prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              })),
            );
            setLightboxPhoto(updated);
          }}
          onPhotoRemoved={(removedId) => {
            setGroups((prev) =>
              removeMediaIdsFromGroups(prev, new Set([removedId])),
            );
            setTotalItems((n) => Math.max(0, n - 1));
          }}
        />
      )}
    </div>
  );
};
