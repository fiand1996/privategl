import { useCallback, useState } from "react";
import { MlReindexModule } from "@repo/contracts";
import { api } from "../../../common/lib/api-client";
import { useToast } from "../../../common/context/ToastContext";
import { executeMlReindex } from "../utils/ml-reindex";

export interface UseMediaBulkActionsOptions {
  selectedIds: Set<string>;
  allSelectedAreFavorite?: boolean;
  onClearSelection: () => void;
  onFavoriteUpdated?: (ids: Set<string>, isFavorite: boolean) => void;
  onRatingUpdated: (ids: Set<string>, rating: number) => void;
  onItemsRemoved: (ids: Set<string>, count: number) => void;
}

/**
 * Shared bulk mutation handlers (favorite, rating, archive, trash)
 * used across timeline, detail, category, and folder views.
 */
export function useMediaBulkActions({
  selectedIds,
  allSelectedAreFavorite = false,
  onClearSelection,
  onFavoriteUpdated,
  onRatingUpdated,
  onItemsRemoved,
}: UseMediaBulkActionsOptions) {
  const { error: toastError, info: toastInfo, success: toastSuccess } = useToast();
  const [bulkBusy, setBulkBusy] = useState(false);

  const handleBulkFavorite = useCallback(async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const idSet = new Set(ids);
    const nextFav = !allSelectedAreFavorite;
    try {
      await api.photos.bulkUpdate({ ids, isFavorite: nextFav });
      onFavoriteUpdated?.(idSet, nextFav);
      onClearSelection();
      toastSuccess(
        nextFav
          ? `Added ${ids.length} item(s) to Favorites`
          : `Removed ${ids.length} item(s) from Favorites`,
      );
    } catch {
      toastError("Failed to update favorites");
    } finally {
      setBulkBusy(false);
    }
  }, [
    allSelectedAreFavorite,
    bulkBusy,
    onClearSelection,
    onFavoriteUpdated,
    selectedIds,
    toastError,
    toastSuccess,
  ]);

  const handleBulkRate = useCallback(
    async (rating: number) => {
      if (selectedIds.size === 0 || bulkBusy) return;
      setBulkBusy(true);
      const ids = Array.from(selectedIds);
      const idSet = new Set(ids);
      try {
        await api.photos.bulkUpdate({ ids, rating });
        onRatingUpdated(idSet, rating);
        onClearSelection();
        toastSuccess(
          rating > 0
            ? `Rated ${ids.length} item(s) ${rating} star${rating > 1 ? "s" : ""}`
            : `Cleared rating on ${ids.length} item(s)`,
        );
      } catch {
        toastError("Failed to update rating");
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkBusy, onClearSelection, onRatingUpdated, selectedIds, toastError, toastSuccess],
  );

  const handleBulkArchive = useCallback(async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const idSet = new Set(ids);
    try {
      await api.photos.bulkUpdate({ ids, isArchived: true });
      onItemsRemoved(idSet, ids.length);
      onClearSelection();
      toastSuccess(`Moved ${ids.length} item(s) to Archive`);
    } catch {
      toastError("Failed to archive selected items");
    } finally {
      setBulkBusy(false);
    }
  }, [bulkBusy, onClearSelection, onItemsRemoved, selectedIds, toastError, toastSuccess]);

  const handleBulkTrash = useCallback(async () => {
    if (selectedIds.size === 0 || bulkBusy) return;
    setBulkBusy(true);
    const ids = Array.from(selectedIds);
    const idSet = new Set(ids);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: true });
      onItemsRemoved(idSet, ids.length);
      onClearSelection();
      toastSuccess(`Moved ${ids.length} item(s) to Trash`);
    } catch {
      toastError("Failed to move selected items to Trash");
    } finally {
      setBulkBusy(false);
    }
  }, [bulkBusy, onClearSelection, onItemsRemoved, selectedIds, toastError, toastSuccess]);

  const handleBulkReindexMl = useCallback(
    async (modules?: MlReindexModule[]) => {
      if (selectedIds.size === 0 || bulkBusy) return;
      setBulkBusy(true);
      const ids = Array.from(selectedIds);
      try {
        const ok = await executeMlReindex(ids, modules, {
          success: toastSuccess,
          info: toastInfo,
          error: toastError,
        });
        if (ok) {
          onClearSelection();
        }
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkBusy, onClearSelection, selectedIds, toastError, toastInfo, toastSuccess],
  );

  return {
    bulkBusy,
    handleBulkFavorite,
    handleBulkRate,
    handleBulkArchive,
    handleBulkTrash,
    handleBulkReindexMl,
  };
}
