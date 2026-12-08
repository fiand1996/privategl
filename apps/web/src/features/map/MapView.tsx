import {
  MapBounds,
  MapClusterItem,
  MediaItemRecord,
  MediaTimelineGroup,
  SseEventType,
} from "@repo/contracts";
import {
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  RefreshCw,
  ZoomIn,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useNavigationType } from "react-router-dom";
import {
  computeVisibleTiles,
  fitBoundsToCenterZoom,
  getViewportBounds,
  isResolvedDarkTheme,
  latLngToWorldPixel,
  MAX_ZOOM,
  MIN_ZOOM,
  TILE_SIZE,
  worldPixelToLatLng,
} from "../../common/components/map/geo-math";
import { Button } from "../../common/components/ui/Button";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useAppearance } from "../../common/context/AppearanceContext";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import {
  BoundedLruMap,
  registerRestorationClearListener,
} from "../../common/hooks/useViewRestoration";
import { api, getStoredSpaceId } from "../../common/lib/api-client";
import { useSpace } from "../../context/SpaceContext";
import { LightboxModal } from "../photos/LightboxModal";
import { JustifiedMediaGrid } from "../photos/components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "../photos/components/MediaDateGroupHeader";
import { mergeTimelineGroups } from "../photos/components/MediaSelectionBar";

function formatClusterCount(count: number): string {
  if (count >= 1000) {
    return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1)}k`;
  }
  return String(count);
}

interface MapViewCache {
  center: { latitude: number; longitude: number };
  zoom: number;
  hasAutoFitted: boolean;
  clusters: MapClusterItem[];
  totalGeotagged: number;
  overallBounds: MapBounds | null;
  activeCluster: MapClusterItem | null;
  clusterGroups: MediaTimelineGroup[];
  clusterTotal: number;
  clusterCursor: string | null;
  clusterHasMore: boolean;
}

const mapViewCache = new BoundedLruMap<MapViewCache>(4);

registerRestorationClearListener(() => {
  mapViewCache.clear();
});

export const MapView: React.FC = () => {
  const navigate = useNavigate();
  const navType = useNavigationType();
  const { settings } = useAppearance();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace, activeSpaceId } = useSpace();
  const spaceScope = activeSpaceId || getStoredSpaceId() || "default";
  const cachedMap = navType === "POP" ? mapViewCache.get(spaceScope) : undefined;
  const isDark = isResolvedDarkTheme(settings.theme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1024, height: 680 });

  const [center, setCenter] = useState(
    () => cachedMap?.center ?? { latitude: 0, longitude: 10 },
  );
  const [zoom, setZoom] = useState(() => cachedMap?.zoom ?? 3);
  const [hasAutoFitted, setHasAutoFitted] = useState(
    () => cachedMap?.hasAutoFitted ?? false,
  );

  const [clusters, setClusters] = useState<MapClusterItem[]>(
    () => cachedMap?.clusters ?? [],
  );
  const [totalGeotagged, setTotalGeotagged] = useState(
    () => cachedMap?.totalGeotagged ?? 0,
  );
  const [overallBounds, setOverallBounds] = useState<MapBounds | null>(
    () => cachedMap?.overallBounds ?? null,
  );
  const [loading, setLoading] = useState(() => !cachedMap);
  const [failedTiles, setFailedTiles] = useState<Set<string>>(new Set());

  // Cluster Photos Modal state
  const [activeCluster, setActiveCluster] = useState<MapClusterItem | null>(
    () => cachedMap?.activeCluster ?? null,
  );
  const [clusterGroups, setClusterGroups] = useState<MediaTimelineGroup[]>(
    () => cachedMap?.clusterGroups ?? [],
  );
  const [clusterTotal, setClusterTotal] = useState(
    () => cachedMap?.clusterTotal ?? 0,
  );
  const [clusterCursor, setClusterCursor] = useState<string | null>(
    () => cachedMap?.clusterCursor ?? null,
  );
  const [clusterHasMore, setClusterHasMore] = useState(
    () => cachedMap?.clusterHasMore ?? false,
  );
  const skipInitialClusterFetchRef = useRef(Boolean(cachedMap));
  const [clusterLoading, setClusterLoading] = useState(false);
  const [clusterLoadingMore, setClusterLoadingMore] = useState(false);
  const [clusterSelectedIds, setClusterSelectedIds] = useState<Set<string>>(new Set());

  // Lightbox Modal state
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  // Panning state
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originWorldX: number;
    originWorldY: number;
    moved: boolean;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const requestSeqRef = useRef(0);

  // Track exact container pixel dimensions for tile projection & bounds
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fetchClusters = useCallback(
    async (targetZoom: number, bounds?: MapBounds) => {
      const seq = ++requestSeqRef.current;
      try {
        const res = await api.photos.getMapClusters({
          zoom: targetZoom,
          ...(bounds
            ? {
                north: bounds.north,
                south: bounds.south,
                east: bounds.east,
                west: bounds.west,
              }
            : {}),
        });
        if (seq !== requestSeqRef.current) return;

        setClusters(res.clusters);
        if (!bounds || res.bounds !== null) {
          setTotalGeotagged(res.totalGeotagged);
          setOverallBounds(res.bounds);
        }

        if (!hasAutoFitted && res.bounds) {
          const fitted = fitBoundsToCenterZoom(
            res.bounds,
            viewportSize.width,
            viewportSize.height
          );
          setCenter({ latitude: fitted.latitude, longitude: fitted.longitude });
          setZoom(fitted.zoom);
          setHasAutoFitted(true);
        }
      } catch {
        if (seq === requestSeqRef.current) {
          toastError("Failed to load geotagged map clusters");
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [hasAutoFitted, toastError, viewportSize.height, viewportSize.width]
  );

  // Persist map viewport & open cluster state into Space-scoped cache
  useEffect(() => {
    if (loading) return;
    mapViewCache.set(spaceScope, {
      center,
      zoom,
      hasAutoFitted,
      clusters,
      totalGeotagged,
      overallBounds,
      activeCluster,
      clusterGroups,
      clusterTotal,
      clusterCursor,
      clusterHasMore,
    });
  }, [
    activeCluster,
    center,
    clusterCursor,
    clusterGroups,
    clusterHasMore,
    clusterTotal,
    clusters,
    hasAutoFitted,
    loading,
    overallBounds,
    spaceScope,
    totalGeotagged,
    zoom,
  ]);

  // Initial load & debounced reload on pan/zoom
  useEffect(() => {
    if (skipInitialClusterFetchRef.current) {
      skipInitialClusterFetchRef.current = false;
      return;
    }
    if (!hasAutoFitted) {
      void fetchClusters(zoom);
      return;
    }

    const timer = window.setTimeout(() => {
      const bounds = getViewportBounds(
        center.latitude,
        center.longitude,
        zoom,
        viewportSize.width,
        viewportSize.height
      );
      void fetchClusters(zoom, bounds);
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    center.latitude,
    center.longitude,
    zoom,
    viewportSize.width,
    viewportSize.height,
    hasAutoFitted,
    fetchClusters,
  ]);

  useSSE({
    onEvent: {
      [SseEventType.SCAN_COMPLETED]: (data: unknown) => {
        const scan = data as { spaceId?: string };
        if (scan?.spaceId && activeSpaceId && scan.spaceId !== activeSpaceId) return;
        const bounds = getViewportBounds(
          center.latitude,
          center.longitude,
          zoom,
          viewportSize.width,
          viewportSize.height
        );
        void fetchClusters(zoom, hasAutoFitted ? bounds : undefined);
      },
    },
  });

  const { centerWorld, tiles } = useMemo(
    () =>
      computeVisibleTiles(
        center.latitude,
        center.longitude,
        zoom,
        viewportSize.width,
        viewportSize.height
      ),
    [center.latitude, center.longitude, zoom, viewportSize.width, viewportSize.height]
  );

  const loadClusterPhotos = useCallback(
    async (cluster: MapClusterItem, cursor?: string) => {
      const appending = Boolean(cursor);
      if (appending) setClusterLoadingMore(true);
      else setClusterLoading(true);

      try {
        const res = await api.photos.getTimeline({
          cursor,
          limit: 60,
          north: cluster.bounds.north,
          south: cluster.bounds.south,
          east: cluster.bounds.east,
          west: cluster.bounds.west,
        });

        if (appending) {
          setClusterGroups((prev) => mergeTimelineGroups(prev, res.groups));
        } else {
          setClusterGroups(res.groups);
        }
        if (!appending || res.totalItems >= 0) {
          setClusterTotal(res.totalItems);
        }
        setClusterCursor(res.nextCursor);
        setClusterHasMore(res.hasMore);
      } catch {
        toastError("Failed to load cluster photos");
      } finally {
        setClusterLoading(false);
        setClusterLoadingMore(false);
      }
    },
    [toastError]
  );

  const handleClusterClick = async (cluster: MapClusterItem) => {
    if (cluster.count === 1 && cluster.mediaId) {
      try {
        const photo = await api.photos.getById(cluster.mediaId);
        setClusterGroups([]);
        setLightboxPhoto(photo);
      } catch {
        toastError("Failed to load photo");
      }
      return;
    }

    setActiveCluster(cluster);
    setClusterGroups([]);
    setClusterSelectedIds(new Set());
    setClusterTotal(cluster.count);
    setClusterCursor(null);
    setClusterHasMore(false);
    void loadClusterPhotos(cluster);
  };

  const toggleSelectClusterPhoto = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setClusterSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleFitAll = () => {
    if (!overallBounds) return;
    const fitted = fitBoundsToCenterZoom(
      overallBounds,
      viewportSize.width,
      viewportSize.height
    );
    setCenter({ latitude: fitted.latitude, longitude: fitted.longitude });
    setZoom(fitted.zoom);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const origin = latLngToWorldPixel(center.latitude, center.longitude, zoom);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originWorldX: origin.x,
      originWorldY: origin.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    const next = worldPixelToLatLng(drag.originWorldX - dx, drag.originWorldY - dy, zoom);
    setCenter(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      setIsDragging(false);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 4) return;
    const delta = e.deltaY < 0 ? 1 : -1;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + delta));
    if (nextZoom === zoom) return;

    const el = containerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const offsetX = e.clientX - rect.left - rect.width / 2;
      const offsetY = e.clientY - rect.top - rect.height / 2;
      const anchorLatLng = worldPixelToLatLng(
        centerWorld.x + offsetX,
        centerWorld.y + offsetY,
        zoom
      );
      const anchorWorldNext = latLngToWorldPixel(
        anchorLatLng.latitude,
        anchorLatLng.longitude,
        nextZoom
      );
      const nextCenter = worldPixelToLatLng(
        anchorWorldNext.x - offsetX,
        anchorWorldNext.y - offsetY,
        nextZoom
      );
      setCenter(nextCenter);
    }
    setZoom(nextZoom);
  };

  const clusterFlatPhotos = useMemo(
    () => clusterGroups.flatMap((g) => g.items),
    [clusterGroups]
  );

  const handleToggleFavorite = async (photo: MediaItemRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nextFav = !photo.isFavorite;
      await api.photos.update(photo.id, { isFavorite: nextFav });
      setClusterGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) =>
            i.id === photo.id ? { ...i, isFavorite: nextFav } : i
          ),
        }))
      );
      toastSuccess(nextFav ? "Added to favorites" : "Removed from favorites");
    } catch {
      toastError("Failed to update favorite");
    }
  };

  const clusterLocationSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of clusterGroups) {
      for (const item of group.items) {
        if (item.locationName) {
          counts.set(item.locationName, (counts.get(item.locationName) || 0) + 1);
        }
      }
    }
    if (counts.size === 0) return null;
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([name]) => name)
      .join(" · ");
  }, [clusterGroups]);

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative h-full w-full overflow-hidden bg-canvas select-none touch-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {/* Interactive OpenStreetMap Tile Layer */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2"
        style={
          isDark
            ? {
                filter:
                  "brightness(0.88) invert(1) contrast(0.92) hue-rotate(180deg) saturate(0.75)",
              }
            : undefined
        }
      >
        {tiles.map((tile) =>
          failedTiles.has(tile.key) ? null : (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              width={TILE_SIZE}
              height={TILE_SIZE}
              draggable={false}
              onError={() => {
                setFailedTiles((prev) => {
                  if (prev.has(tile.key)) return prev;
                  const next = new Set(prev);
                  next.add(tile.key);
                  return next;
                });
              }}
              className="absolute max-w-none"
              style={{
                left: `${tile.left}px`,
                top: `${tile.top}px`,
                width: `${TILE_SIZE}px`,
                height: `${TILE_SIZE}px`,
              }}
            />
          )
        )}
      </div>

      {/* Photo Cluster Markers Overlay */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 z-10">
        {clusters.map((cluster) => {
          const markerWorld = latLngToWorldPixel(
            cluster.latitude,
            cluster.longitude,
            zoom
          );
          const dx = markerWorld.x - centerWorld.x;
          const dy = markerWorld.y - centerWorld.y;

          // Skip markers well outside viewport for smooth pan performance
          if (
            Math.abs(dx) > viewportSize.width / 2 + 120 ||
            Math.abs(dy) > viewportSize.height / 2 + 120
          ) {
            return null;
          }

          return (
            <button
              key={cluster.clusterId}
              type="button"
              onClick={() => void handleClusterClick(cluster)}
              style={{
                transform: `translate(${dx}px, ${dy}px) translate(-50%, -50%)`,
              }}
              title={
                cluster.count === 1
                  ? "View photo"
                  : `${cluster.count} geotagged photos here — click to open`
              }
              className="pointer-events-auto absolute left-0 top-0 group cursor-pointer focus:outline-none"
            >
              <div
                className={`relative overflow-hidden rounded-2xl border-2 border-elevated bg-surface shadow-xl transition-transform duration-150 group-hover:scale-110 group-hover:border-accent ${
                  cluster.count > 1 ? "h-14 w-14" : "h-12 w-12"
                }`}
              >
                <img
                  src={api.photos.getThumbnailUrl(cluster.coverMediaId, "small")}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              </div>

              {cluster.count > 1 && (
                <span className="absolute -right-2 -top-2 rounded-full border-2 border-elevated bg-accent px-1.5 py-0.5 text-[10px] font-bold leading-none text-accent-foreground shadow-md tabular-nums">
                  {formatClusterCount(cluster.count)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Floating Header Pill */}
      <div className="pointer-events-none absolute left-4 top-4 right-16 z-20 flex flex-wrap items-center gap-2">
        <div className="pointer-events-auto inline-flex items-center gap-2.5 rounded-2xl border border-border-default bg-elevated/92 px-3.5 py-2 shadow-xl backdrop-blur-md">
          <MapPin className="h-4 w-4 text-accent shrink-0" />
          <div className="text-xs">
            <span className="font-semibold text-content-primary">
              {activeSpace ? `${activeSpace.name} Map` : "Map"}
            </span>
            <span className="text-content-muted ml-2 tabular-nums">
              {loading
                ? "Loading..."
                : `${totalGeotagged.toLocaleString()} geotagged`}
            </span>
          </div>
        </div>
      </div>

      {/* Map Controls (Top-Right) */}
      <div className="absolute right-4 top-4 z-20 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom in"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-border-default bg-elevated/92 text-content-primary shadow-xl backdrop-blur-md hover:bg-surface-hover disabled:opacity-40 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
          disabled={zoom <= MIN_ZOOM}
          title="Zoom out"
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-border-default bg-elevated/92 text-content-primary shadow-xl backdrop-blur-md hover:bg-surface-hover disabled:opacity-40 cursor-pointer"
        >
          <Minus className="h-4 w-4" />
        </button>
        {overallBounds && (
          <button
            type="button"
            onClick={handleFitAll}
            title="Fit all geotagged photos"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-border-default bg-elevated/92 text-accent shadow-xl backdrop-blur-md hover:bg-surface-hover cursor-pointer"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Bottom Zoom + Attribution */}
      <div className="absolute left-4 bottom-4 z-20 rounded-lg border border-border-subtle bg-elevated/85 px-2 py-1 text-[11px] font-mono text-content-muted backdrop-blur-md">
        Zoom {zoom}
      </div>

      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute right-4 bottom-4 z-20 rounded-lg border border-border-subtle bg-elevated/85 px-2 py-1 text-[11px] text-content-muted hover:text-accent backdrop-blur-md transition-colors"
      >
        © OpenStreetMap contributors
      </a>

      {/* Empty State Overlay when active Space has no geotagged media */}
      {!loading && totalGeotagged === 0 && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-6 pointer-events-none">
          <div className="pointer-events-auto max-w-md w-full rounded-3xl border border-border-default bg-elevated/95 p-6 shadow-2xl backdrop-blur-xl">
            <EmptyState
              icon={<MapPin className="h-6 w-6 text-accent" />}
              title="No geotagged photos in this Space"
              description="Photos and videos containing GPS EXIF coordinates will automatically appear as grouped pins on the map after scanning."
              actionLabel="Go to Libraries"
              onAction={() => navigate("/libraries")}
            />
          </div>
        </div>
      )}

      {/* Cluster Photos Modal */}
      <Modal
        isOpen={Boolean(activeCluster)}
        onClose={() => setActiveCluster(null)}
        title={
          clusterLocationSummary
            ? `${clusterLocationSummary} (${clusterTotal.toLocaleString()})`
            : `Photos at Location (${clusterTotal.toLocaleString()})`
        }
        description={
          activeCluster
            ? `GPS area around ${activeCluster.latitude.toFixed(4)}, ${activeCluster.longitude.toFixed(4)}`
            : undefined
        }
        maxWidth="4xl"
      >
        <div className="space-y-4">
          {activeCluster && (
            <div className="flex items-center justify-between gap-2 pb-1">
              <span className="text-xs text-content-muted">
                Click any photo to inspect full details, or zoom closer on the map to split this cluster.
              </span>
              {zoom < MAX_ZOOM && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const target = activeCluster;
                    setActiveCluster(null);
                    setCenter({
                      latitude: target.latitude,
                      longitude: target.longitude,
                    });
                    setZoom((z) => Math.min(MAX_ZOOM, z + 3));
                  }}
                  className="flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  Zoom Closer
                </Button>
              )}
            </div>
          )}

          <div
            onScroll={(e) => {
              const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
              if (
                scrollHeight - scrollTop - clientHeight < 300 &&
                clusterHasMore &&
                !clusterLoadingMore &&
                clusterCursor &&
                activeCluster
              ) {
                void loadClusterPhotos(activeCluster, clusterCursor);
              }
            }}
            className="max-h-[65vh] overflow-y-auto pr-1 space-y-5"
          >
            {clusterLoading && clusterGroups.length === 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {Array.from({ length: 10 }).map((_, i) => (
                  <Skeleton key={i} className="aspect-square rounded-lg" />
                ))}
              </div>
            ) : clusterGroups.length === 0 ? (
              <div className="py-10 text-center text-xs text-content-muted">
                No active photos found in this cluster.
              </div>
            ) : (
              clusterGroups.map((group) => (
                <section key={group.dateKey} className="space-y-2">
                  <MediaDateGroupHeader
                    group={group}
                    selectedIds={clusterSelectedIds}
                    onToggleGroup={(g) =>
                      setClusterSelectedIds((prev) => toggleMediaGroupSelection(prev, g))
                    }
                  />
                  <JustifiedMediaGrid
                    items={group.items}
                    selectedIds={clusterSelectedIds}
                    onSelectItem={toggleSelectClusterPhoto}
                    onClickItem={(photo) => setLightboxPhoto(photo)}
                    onToggleFavorite={handleToggleFavorite}
                  />
                </section>
              ))
            )}

            {clusterLoadingMore && (
              <div className="flex justify-center py-3 text-xs text-content-muted">
                <RefreshCw className="h-4 w-4 animate-spin text-accent" />
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* Lightbox Viewer */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={
            clusterFlatPhotos.length > 0 ? clusterFlatPhotos : [lightboxPhoto]
          }
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(p) => setLightboxPhoto(p)}
          onPhotoUpdated={(updated) => {
            setClusterGroups((prev) =>
              prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              }))
            );
            setLightboxPhoto(updated);
          }}
          onPhotoRemoved={(removedId) => {
            setClusterGroups((prev) =>
              prev
                .map((g) => ({
                  ...g,
                  items: g.items.filter((i) => i.id !== removedId),
                }))
                .filter((g) => g.items.length > 0)
            );
            setLightboxPhoto(null);
            if (activeCluster) {
              setClusterTotal((n) => Math.max(0, n - 1));
            }
          }}
        />
      )}
    </div>
  );
};
