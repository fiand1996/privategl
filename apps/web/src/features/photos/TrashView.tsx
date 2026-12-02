import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Trash2, Clock, Settings } from "lucide-react";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Button } from "../../common/components/ui/Button";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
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
} from "./components/MediaSelectionBar";
import { useMediaSseSync } from "./hooks/useMediaSseSync";
import {
  MediaItemRecord,
  MediaTimelineGroup,
  MediaTimelineView,
} from "@repo/contracts";

function getRemainingDays(trashedAtIso: string | null, retentionDays: number): number | null {
  if (!trashedAtIso || retentionDays <= 0) return null;
  const trashedMs = new Date(trashedAtIso).getTime();
  const expiresMs = trashedMs + retentionDays * 24 * 60 * 60 * 1000;
  return Math.max(0, Math.ceil((expiresMs - Date.now()) / (24 * 60 * 60 * 1000)));
}

interface TrashViewState {
  groups: MediaTimelineGroup[];
  totalItems: number;
  nextCursor: string | null;
  hasMore: boolean;
  retentionDays: number;
}

export const TrashView: React.FC = () => {
  const navigate = useNavigate();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<TrashViewState, HTMLDivElement>({
    groups: [],
    totalItems: 0,
    nextCursor: null,
    hasMore: false,
    retentionDays: 30,
  });
  const { groups, totalItems, nextCursor, hasMore, retentionDays } = viewState;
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
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false);
  const [confirmDeleteSelectedOpen, setConfirmDeleteSelectedOpen] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const loadTrash = useCallback(
    async (cursor?: string, silent = false) => {
      if (!cursor && !silent) setLoading(true);
      if (cursor) setLoadingMore(true);

      try {
        const [res, settings] = await Promise.all([
          api.photos.getTimeline({
            view: MediaTimelineView.TRASH,
            cursor,
            limit: 80,
          }),
          cursor ? Promise.resolve(null) : api.settings.get().catch(() => null),
        ]);

        setViewState((prev) => ({
          groups: cursor ? mergeTimelineGroups(prev.groups, res.groups) : res.groups,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
          totalItems:
            !cursor || res.totalItems >= 0 ? res.totalItems : prev.totalItems,
          retentionDays: settings ? settings.trashRetentionDays : prev.retentionDays,
        }));
      } catch {
        toastError("Failed to load Trash");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [setViewState, toastError]
  );

  useEffect(() => {
    if (!isRestored) {
      void loadTrash();
    } else {
      setLoading(false);
    }
  }, [isRestored, loadTrash]);

  useMediaSseSync({
    activeSpaceId: activeSpace?.id,
    items: allPhotos,
    viewMode: "trash",
    onPatchItems: (updatedItems) => {
      setGroups((prev) => replaceMediaItemsInGroups(prev, updatedItems));
    },
    onRemoveIds: (ids) => {
      setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
      setTotalItems((n) => Math.max(0, n - ids.size));
    },
    onReload: () => {
      void loadTrash(undefined, true);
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
      void loadTrash(nextCursor);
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

  const handleBulkRestore = async () => {
    if (selectedIds.size === 0 || actionBusy) return;
    setActionBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: false });
      const removed = new Set(ids);
      setGroups((prev) => removeMediaIdsFromGroups(prev, removed));
      setTotalItems((n) => Math.max(0, n - ids.length));
      setSelectedIds(new Set());
      toastSuccess(`Restored ${ids.length} item(s)`);
    } catch {
      toastError("Failed to restore selected items");
    } finally {
      setActionBusy(false);
    }
  };

  const handleBulkPermanentDelete = async () => {
    if (selectedIds.size === 0 || actionBusy) return;
    setActionBusy(true);
    const ids = Array.from(selectedIds);
    try {
      const res = await api.photos.permanentlyDelete(ids);
      const removed = new Set(ids);
      setGroups((prev) => removeMediaIdsFromGroups(prev, removed));
      setTotalItems((n) => Math.max(0, n - res.deletedCount));
      setSelectedIds(new Set());
      setConfirmDeleteSelectedOpen(false);
      toastSuccess(
        `Permanently deleted ${res.deletedCount} item(s) (${(res.freedBytes / (1024 * 1024)).toFixed(2)} MB freed)`
      );
    } catch {
      toastError("Failed to delete selected items");
    } finally {
      setActionBusy(false);
    }
  };

  const handleEmptyTrash = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const res = await api.photos.emptyTrash();
      setGroups([]);
      setTotalItems(0);
      setSelectedIds(new Set());
      setConfirmEmptyOpen(false);
      toastSuccess(
        `Emptied Trash: ${res.deletedCount} file(s) permanently removed (${(res.freedBytes / (1024 * 1024)).toFixed(2)} MB freed)`
      );
    } catch {
      toastError("Failed to empty Trash");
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
          <div className="h-9 w-9 rounded-xl bg-danger-subtle text-danger flex items-center justify-center">
            <Trash2 className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-base font-bold text-content-primary leading-tight">
              Trash
            </h1>
            <p className="text-[11px] text-content-muted flex items-center gap-1.5">
              <Clock className="h-3 w-3" />
              <span>
                {retentionDays > 0
                  ? `Items are permanently deleted from disk after ${retentionDays} days`
                  : "Manual cleanup only (auto-purge disabled)"}
              </span>
              <span>• {totalItems} items</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate("/admin?tab=settings")}
            className="text-xs text-content-secondary cursor-pointer"
            title="Configure Trash retention policy"
          >
            <Settings className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Retention Policy</span>
          </Button>

          {allPhotos.length > 0 && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={handleSelectAll}
                className="text-xs cursor-pointer"
              >
                {selectedIds.size === allPhotos.length ? "Deselect All" : "Select All"}
              </Button>

              <Button
                size="sm"
                variant="danger"
                onClick={() => setConfirmEmptyOpen(true)}
                className="text-xs cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Empty Trash</span>
              </Button>
            </>
          )}
        </div>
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
              icon={<Trash2 className="h-7 w-7 text-content-muted" />}
              title="Trash is empty"
              description="Items you move to Trash can be restored or permanently deleted from disk here."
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
                labelPrefix="Trashed "
                className="sticky top-15.5 z-10 py-2 px-1 bg-canvas/90 backdrop-blur-sm"
              />

              <JustifiedMediaGrid
                items={group.items}
                selectedIds={selectedIds}
                onClickItem={setLightboxPhoto}
                onSelectItem={toggleSelectPhoto}
                renderBottomLeftBadge={(item) => {
                  const remainingDays = getRemainingDays(item.trashedAt, retentionDays);
                  if (remainingDays === null) return null;
                  return (
                    <div className="absolute bottom-1.5 left-1.5 z-10 rounded bg-overlay/85 px-1.5 py-0.5 text-[10px] font-medium text-warning backdrop-blur-xs">
                      {remainingDays === 0 ? "Expires today" : `${remainingDays}d left`}
                    </div>
                  );
                }}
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
        totalLoadedCount={allPhotos.length}
        mode="trash"
        busy={actionBusy}
        onSelectAll={() => setSelectedIds(new Set(allPhotos.map((p) => p.id)))}
        onRestore={() => void handleBulkRestore()}
        onDeleteForever={() => setConfirmDeleteSelectedOpen(true)}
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

      {/* Confirm Empty All Trash */}
      <ConfirmDialog
        isOpen={confirmEmptyOpen}
        onClose={() => setConfirmEmptyOpen(false)}
        onConfirm={() => void handleEmptyTrash()}
        title={`Empty Trash (${totalItems} items)?`}
        description="All items in Trash will be permanently deleted from your disk along with their cached thumbnails. This action cannot be undone."
        confirmLabel="Empty Trash Forever"
        isDestructive={true}
        isLoading={actionBusy}
      />

      {/* Confirm Delete Selected */}
      <ConfirmDialog
        isOpen={confirmDeleteSelectedOpen}
        onClose={() => setConfirmDeleteSelectedOpen(false)}
        onConfirm={() => void handleBulkPermanentDelete()}
        title={`Permanently Delete ${selectedIds.size} File(s)?`}
        description="The selected original files on your disk and their cached thumbnails will be permanently deleted. This action cannot be undone."
        confirmLabel="Delete Forever"
        isDestructive={true}
        isLoading={actionBusy}
      />
    </div>
  );
};
