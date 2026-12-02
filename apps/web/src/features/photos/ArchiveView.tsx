import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Archive } from "lucide-react";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Button } from "../../common/components/ui/Button";
import { LightboxModal } from "./LightboxModal";
import { JustifiedMediaGrid } from "./components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "./components/MediaDateGroupHeader";
import {
  MediaSelectionBar,
  mergeTimelineGroups,
  removeMediaIdsFromGroups,
  replaceMediaItemsInGroups,
  triggerSelectedZipDownload,
} from "./components/MediaSelectionBar";
import { useMediaSseSync } from "./hooks/useMediaSseSync";
import {
  MediaItemRecord,
  MediaTimelineGroup,
  MediaTimelineView,
  MlReindexModule,
} from "@repo/contracts";
import { executeMlReindex } from "./utils/ml-reindex";

interface ArchiveViewState {
  groups: MediaTimelineGroup[];
  totalItems: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export const ArchiveView: React.FC = () => {
  const { error: toastError, info: toastInfo, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<ArchiveViewState, HTMLDivElement>({
    groups: [],
    totalItems: 0,
    nextCursor: null,
    hasMore: false,
  });
  const { groups, totalItems, nextCursor, hasMore } = viewState;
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
  const [loading, setLoading] = useState(!isRestored);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionBusy, setActionBusy] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const loadArchive = useCallback(
    async (cursor?: string, silent = false) => {
      if (!cursor && !silent) setLoading(true);
      if (cursor) setLoadingMore(true);

      try {
        const res = await api.photos.getTimeline({
          view: MediaTimelineView.ARCHIVE,
          cursor,
          limit: 80,
        });

        setViewState((prev) => ({
          groups: cursor ? mergeTimelineGroups(prev.groups, res.groups) : res.groups,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
          totalItems:
            !cursor || res.totalItems >= 0 ? res.totalItems : prev.totalItems,
        }));
      } catch {
        toastError("Failed to load archive");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [setViewState, toastError]
  );

  useEffect(() => {
    if (!isRestored) {
      void loadArchive();
    } else {
      setLoading(false);
    }
  }, [isRestored, loadArchive]);

  useMediaSseSync({
    activeSpaceId: activeSpace?.id,
    items: allPhotos,
    viewMode: "archive",
    onPatchItems: (updatedItems) => {
      setGroups((prev) => replaceMediaItemsInGroups(prev, updatedItems));
    },
    onRemoveIds: (ids) => {
      setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
      setTotalItems((n) => Math.max(0, n - ids.size));
    },
    onReload: () => {
      void loadArchive(undefined, true);
    },
  });

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    if (
      el.scrollTop + el.clientHeight >= el.scrollHeight - 400 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void loadArchive(nextCursor);
    }
  };

  const toggleSelectPhoto = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkUnarchive = async () => {
    if (selectedIds.size === 0 || actionBusy) return;
    setActionBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isArchived: false });
      const removed = new Set(ids);
      setGroups((prev) => removeMediaIdsFromGroups(prev, removed));
      setTotalItems((n) => Math.max(0, n - ids.length));
      setSelectedIds(new Set());
      toastSuccess(`Restored ${ids.length} item(s) to Photos`);
    } catch {
      toastError("Failed to unarchive selected items");
    } finally {
      setActionBusy(false);
    }
  };

  const handleBulkTrash = async () => {
    if (selectedIds.size === 0 || actionBusy) return;
    setActionBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: true });
      const removed = new Set(ids);
      setGroups((prev) => removeMediaIdsFromGroups(prev, removed));
      setTotalItems((n) => Math.max(0, n - ids.length));
      setSelectedIds(new Set());
      toastSuccess(`Moved ${ids.length} item(s) to Trash`);
    } catch {
      toastError("Failed to move selected items to Trash");
    } finally {
      setActionBusy(false);
    }
  };

  const handleBulkReindexMl = async (modules?: MlReindexModule[]) => {
    if (selectedIds.size === 0 || actionBusy) return;
    setActionBusy(true);
    try {
      const ok = await executeMlReindex(Array.from(selectedIds), modules, {
        success: toastSuccess,
        info: toastInfo,
        error: toastError,
      });
      if (ok) setSelectedIds(new Set());
    } finally {
      setActionBusy(false);
    }
  };

  const handleSelectAll = () => {
    if (selectedIds.size === allPhotos.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allPhotos.map((p) => p.id)));
    }
  };

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      className="relative h-full overflow-y-auto bg-canvas"
    >
      {/* Header */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 bg-canvas/90 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-accent-subtle text-accent flex items-center justify-center">
            <Archive className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-base font-bold text-content-primary leading-tight">
              Archive
            </h1>
            <p className="text-[11px] text-content-muted">
              Hidden from Photos, Albums, Folders & Explore ({totalItems} items)
            </p>
          </div>
        </div>

        {allPhotos.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleSelectAll}
            className="text-xs cursor-pointer"
          >
            {selectedIds.size === allPhotos.length ? "Deselect All" : "Select All"}
          </Button>
        )}
      </div>

      {/* Content */}
      <div className="px-2 pt-3 pb-24 sm:px-6">
        {loading && groups.length === 0 ? (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1">
            {Array.from({ length: 18 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square rounded-[3px]" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="pt-20">
            <EmptyState
              icon={<Archive className="h-7 w-7 text-content-muted" />}
              title="Archive is empty"
              description="Archived photos and videos are hidden across your main timeline, albums, and folders."
            />
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.dateKey} className="mb-6">
              <MediaDateGroupHeader
                group={group}
                selectedIds={selectedIds}
                onToggleGroup={(grp) =>
                  setSelectedIds((prev) => toggleMediaGroupSelection(prev, grp))
                }
                className="sticky top-15.5 z-10 py-2 px-1 bg-canvas/90 backdrop-blur-sm"
              />

              <JustifiedMediaGrid
                items={group.items}
                selectedIds={selectedIds}
                onClickItem={setLightboxPhoto}
                onSelectItem={toggleSelectPhoto}
              />
            </section>
          ))
        )}

        {loadingMore && (
          <div className="flex justify-center py-6">
            <Skeleton className="h-8 w-32 rounded-full" />
          </div>
        )}
      </div>

      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={allPhotos.filter((p) => selectedIds.has(p.id))}
        totalLoadedCount={allPhotos.length}
        mode="archive"
        busy={actionBusy}
        onSelectAll={() => setSelectedIds(new Set(allPhotos.map((p) => p.id)))}
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onDownloadZip={() =>
          triggerSelectedZipDownload(selectedIds, toastError, "archive")
        }
        onUnarchive={() => void handleBulkUnarchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={() => setSelectedIds(new Set())}
      />

      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allPhotos}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            setGroups((prev) =>
              prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              }))
            );
            setLightboxPhoto(updated);
          }}
          onPhotoRemoved={(removedId) => {
            const removed = new Set([removedId]);
            setGroups((prev) => removeMediaIdsFromGroups(prev, removed));
            setTotalItems((n) => Math.max(0, n - 1));
          }}
        />
      )}
    </div>
  );
};
