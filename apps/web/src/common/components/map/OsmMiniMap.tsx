import { LocateFixed, Minus, Plus } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAppearance } from "../../context/AppearanceContext";
import {
  isResolvedDarkTheme,
  latLngToWorldPixel,
  MAX_ZOOM,
  TILE_SIZE,
} from "./geo-math";

interface OsmMiniMapProps {
  latitude: number;
  longitude: number;
  initialZoom?: number;
  className?: string;
}

const MINI_MIN_ZOOM = 3;

export const OsmMiniMap: React.FC<OsmMiniMapProps> = ({
  latitude,
  longitude,
  initialZoom = 15,
  className = "",
}) => {
  const { settings } = useAppearance();
  const [zoom, setZoom] = useState(initialZoom);
  const [panPx, setPanPx] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [failedTiles, setFailedTiles] = useState<Set<string>>(new Set());
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    setZoom(initialZoom);
    setPanPx({ x: 0, y: 0 });
    setFailedTiles(new Set());
  }, [latitude, longitude, initialZoom]);

  const isDark = isResolvedDarkTheme(settings.theme);

  const pinWorld = useMemo(
    () => latLngToWorldPixel(latitude, longitude, zoom),
    [latitude, longitude, zoom]
  );

  const viewCenterWorld = useMemo(
    () => ({
      x: pinWorld.x - panPx.x,
      y: pinWorld.y - panPx.y,
    }),
    [pinWorld, panPx]
  );

  const tiles = useMemo(() => {
    const n = Math.pow(2, zoom);
    const centerTileX = Math.floor(viewCenterWorld.x / TILE_SIZE);
    const centerTileY = Math.floor(viewCenterWorld.y / TILE_SIZE);
    const offsetInCenterTileX = viewCenterWorld.x - centerTileX * TILE_SIZE;
    const offsetInCenterTileY = viewCenterWorld.y - centerTileY * TILE_SIZE;

    const list: {
      key: string;
      url: string;
      left: number;
      top: number;
    }[] = [];

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const rawX = centerTileX + dx;
        const rawY = centerTileY + dy;
        if (rawY < 0 || rawY >= n) continue;

        const wrappedX = ((rawX % n) + n) % n;
        const key = `${zoom}/${wrappedX}/${rawY}`;
        list.push({
          key,
          url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${rawY}.png`,
          left: dx * TILE_SIZE - offsetInCenterTileX,
          top: dy * TILE_SIZE - offsetInCenterTileY,
        });
      }
    }
    return list;
  }, [viewCenterWorld, zoom]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originPanX: panPx.x,
      originPanY: panPx.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    setPanPx({
      x: drag.originPanX + (e.clientX - drag.startX),
      y: drag.originPanY + (e.clientY - drag.startY),
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      setIsDragging(false);
    }
  };

  const handleZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.max(MINI_MIN_ZOOM, Math.min(MAX_ZOOM, prev + delta));
      if (next !== prev) {
        const factor = Math.pow(2, next - prev);
        setPanPx((p) => ({ x: p.x * factor, y: p.y * factor }));
      }
      return next;
    });
  };

  const isPanned = Math.abs(panPx.x) > 4 || Math.abs(panPx.y) > 4;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      className={`relative h-44 w-full overflow-hidden rounded-2xl border border-border-default bg-surface select-none touch-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      } ${className}`}
      aria-label={`OpenStreetMap preview at ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`}
    >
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
              loading="lazy"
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

      <div
        className="pointer-events-none absolute left-1/2 top-1/2 z-10"
        style={{
          transform: `translate(${panPx.x}px, ${panPx.y}px) translate(-50%, -50%)`,
        }}
      >
        <span className="absolute -inset-2 rounded-full bg-accent/25 animate-ping" />
        <span className="relative block h-4 w-4 rounded-full border-2 border-elevated bg-accent shadow-lg" />
      </div>

      <div className="absolute right-2 top-2 z-20 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => handleZoom(1)}
          disabled={zoom >= MAX_ZOOM}
          title="Zoom in"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-elevated/90 text-content-primary backdrop-blur-md hover:bg-surface-hover disabled:opacity-40 cursor-pointer shadow-sm"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoom(-1)}
          disabled={zoom <= MINI_MIN_ZOOM}
          title="Zoom out"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-elevated/90 text-content-primary backdrop-blur-md hover:bg-surface-hover disabled:opacity-40 cursor-pointer shadow-sm"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        {isPanned && (
          <button
            type="button"
            onClick={() => setPanPx({ x: 0, y: 0 })}
            title="Center on photo pin"
            className="flex h-7 w-7 items-center justify-center rounded-lg border border-border-default bg-elevated/90 text-accent backdrop-blur-md hover:bg-surface-hover cursor-pointer shadow-sm"
          >
            <LocateFixed className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="absolute left-2 bottom-2 z-20 rounded-md bg-elevated/85 px-1.5 py-0.5 text-[10px] font-mono text-content-muted backdrop-blur-md border border-border-subtle">
        z{zoom}
      </div>

      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute right-2 bottom-2 z-20 rounded-md bg-elevated/85 px-1.5 py-0.5 text-[10px] text-content-muted hover:text-accent backdrop-blur-md border border-border-subtle transition-colors"
      >
        © OpenStreetMap
      </a>
    </div>
  );
};
