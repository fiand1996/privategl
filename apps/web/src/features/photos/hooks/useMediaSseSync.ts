import { useCallback, useEffect, useRef } from "react";
import {
  AlbumUpdatedSseData,
  MediaDeletedSseData,
  MediaItemRecord,
  MediaUpdatedReason,
  MediaUpdatedSseData,
  SseEventType,
} from "@repo/contracts";
import { api } from "../../../common/lib/api-client";
import { useSSE } from "../../../common/hooks/useSSE";

export type MediaSseViewMode = "library" | "archive" | "trash" | "collection";

interface UseMediaSseSyncOptions {
  enabled?: boolean;
  activeSpaceId?: string | null;
  items: MediaItemRecord[];
  viewMode: MediaSseViewMode;
  listenScanEvents?: boolean;
  onPatchItems: (updatedItems: MediaItemRecord[]) => void;
  onRemoveIds: (ids: Set<string>) => void;
  onReload: () => void;
  onAlbumUpdated?: (data: AlbumUpdatedSseData) => void;
}

const MAX_INPLACE_FETCH = 20;

export function useMediaSseSync({
  enabled = true,
  activeSpaceId,
  items,
  viewMode,
  listenScanEvents = false,
  onPatchItems,
  onRemoveIds,
  onReload,
  onAlbumUpdated,
}: UseMediaSseSyncOptions) {
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const reloadTimerRef = useRef<number | null>(null);
  const pendingPatchIdsRef = useRef<Set<string>>(new Set());
  const patchTimerRef = useRef<number | null>(null);

  const onPatchRef = useRef(onPatchItems);
  onPatchRef.current = onPatchItems;
  const onRemoveRef = useRef(onRemoveIds);
  onRemoveRef.current = onRemoveIds;
  const onReloadRef = useRef(onReload);
  onReloadRef.current = onReload;
  const onAlbumUpdatedRef = useRef(onAlbumUpdated);
  onAlbumUpdatedRef.current = onAlbumUpdated;

  const scheduleReload = useCallback(() => {
    if (reloadTimerRef.current !== null) {
      window.clearTimeout(reloadTimerRef.current);
    }
    reloadTimerRef.current = window.setTimeout(() => {
      reloadTimerRef.current = null;
      onReloadRef.current();
    }, 250);
  }, []);

  const flushPatchIds = useCallback(async () => {
    const ids = Array.from(pendingPatchIdsRef.current);
    pendingPatchIdsRef.current.clear();
    if (ids.length === 0) return;

    if (ids.length > MAX_INPLACE_FETCH) {
      scheduleReload();
      return;
    }

    const settled = await Promise.allSettled(
      ids.map((id) => api.photos.getById(id)),
    );

    const toPatch: MediaItemRecord[] = [];
    const toRemove = new Set<string>();

    for (let i = 0; i < settled.length; i++) {
      const result = settled[i];
      const id = ids[i];
      if (!result || !id) continue;

      if (result.status !== "fulfilled") {
        // Item may have been deleted/moved out of view
        continue;
      }

      const item = result.value;
      if (viewMode === "library" && (item.trashedAt || item.isArchived)) {
        toRemove.add(id);
      } else if (
        viewMode === "archive" &&
        (!item.isArchived || Boolean(item.trashedAt))
      ) {
        toRemove.add(id);
      } else if (viewMode === "trash" && !item.trashedAt) {
        toRemove.add(id);
      } else {
        toPatch.push(item);
      }
    }

    if (toRemove.size > 0) {
      onRemoveRef.current(toRemove);
    }
    if (toPatch.length > 0) {
      onPatchRef.current(toPatch);
    }
  }, [scheduleReload, viewMode]);

  const schedulePatchIds = useCallback(
    (ids: string[]) => {
      for (const id of ids) {
        pendingPatchIdsRef.current.add(id);
      }
      if (patchTimerRef.current !== null) {
        window.clearTimeout(patchTimerRef.current);
      }
      patchTimerRef.current = window.setTimeout(() => {
        patchTimerRef.current = null;
        void flushPatchIds();
      }, 150);
    },
    [flushPatchIds],
  );

  useEffect(() => {
    return () => {
      if (reloadTimerRef.current !== null) {
        window.clearTimeout(reloadTimerRef.current);
      }
      if (patchTimerRef.current !== null) {
        window.clearTimeout(patchTimerRef.current);
      }
    };
  }, []);

  const isSameSpace = useCallback(
    (spaceId?: string) =>
      !spaceId || !activeSpaceId || spaceId === activeSpaceId,
    [activeSpaceId],
  );

  useSSE({
    enabled,
    onEvent: {
      ...(listenScanEvents
        ? {
            [SseEventType.SCAN_COMPLETED]: (raw: unknown) => {
              const data = raw as { spaceId?: string } | undefined;
              if (!isSameSpace(data?.spaceId)) return;
              scheduleReload();
            },
            [SseEventType.MEDIA_SCANNED]: (raw: unknown) => {
              const data = raw as { spaceId?: string } | undefined;
              if (!isSameSpace(data?.spaceId)) return;
              scheduleReload();
            },
          }
        : {}),
      [SseEventType.MEDIA_DELETED]: (raw: unknown) => {
        const data = (raw ?? {}) as MediaDeletedSseData;
        if (!isSameSpace(data.spaceId)) return;
        const targetIds = data.mediaIds ?? [];
        if (targetIds.length === 0) {
          scheduleReload();
          return;
        }
        const loadedIds = new Set(itemsRef.current.map((item) => item.id));
        const matching = targetIds.filter((id) => loadedIds.has(id));
        if (matching.length > 0) {
          onRemoveRef.current(new Set(matching));
        }
      },
      [SseEventType.MEDIA_UPDATED]: (raw: unknown) => {
        const data = (raw ?? {}) as MediaUpdatedSseData;
        if (!isSameSpace(data.spaceId)) return;

        const targetIds = data.mediaIds ?? (data.id ? [data.id] : []);
        const reasons = data.reasons ?? [];

        if (targetIds.length === 0) {
          scheduleReload();
          return;
        }

        const hasDateChange = reasons.includes(MediaUpdatedReason.TAKEN_AT);
        if (hasDateChange) {
          scheduleReload();
          return;
        }

        const loadedIds = new Set(itemsRef.current.map((item) => item.id));
        const matchingIds = targetIds.filter((id) => loadedIds.has(id));

        const mayEnterView =
          viewMode !== "collection" &&
          (reasons.includes(MediaUpdatedReason.ARCHIVE) ||
            reasons.includes(MediaUpdatedReason.TRASH));

        if (matchingIds.length === 0) {
          if (mayEnterView) {
            scheduleReload();
          }
          return;
        }

        if (matchingIds.length > MAX_INPLACE_FETCH) {
          scheduleReload();
          return;
        }

        schedulePatchIds(matchingIds);
      },
      [SseEventType.ALBUM_UPDATED]: (raw: unknown) => {
        const data = (raw ?? {}) as AlbumUpdatedSseData;
        if (!isSameSpace(data.spaceId)) return;
        onAlbumUpdatedRef.current?.(data);
      },
    },
  });
}
