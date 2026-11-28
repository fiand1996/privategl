import type { MapBounds } from "@repo/contracts";

export const TILE_SIZE = 256;
export const MIN_ZOOM = 2;
export const MAX_ZOOM = 18;

export function clampLatitude(lat: number): number {
  return Math.max(-85.05112878, Math.min(85.05112878, lat));
}

export function normalizeLongitude(lng: number): number {
  let wrapped = ((lng + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && lng > 0) wrapped = 180;
  return wrapped;
}

export function latLngToWorldPixel(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = clampLatitude(lat);
  const latRad = (clampedLat * Math.PI) / 180;
  const x = ((lng + 180) / 360) * n * TILE_SIZE;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    n *
    TILE_SIZE;
  return { x, y };
}

export function worldPixelToLatLng(
  x: number,
  y: number,
  zoom: number
): { latitude: number; longitude: number } {
  const worldPxSize = TILE_SIZE * Math.pow(2, zoom);
  const clampedY = Math.max(0, Math.min(worldPxSize, y));
  const lng = normalizeLongitude((x / worldPxSize) * 360 - 180);
  const n = Math.PI - (2 * Math.PI * clampedY) / worldPxSize;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    latitude: clampLatitude(lat),
    longitude: lng,
  };
}

export function getViewportBounds(
  centerLat: number,
  centerLng: number,
  zoom: number,
  width: number,
  height: number
): MapBounds {
  const centerWorld = latLngToWorldPixel(centerLat, centerLng, zoom);
  const halfW = Math.max(100, width) / 2;
  const halfH = Math.max(100, height) / 2;
  const topLeft = worldPixelToLatLng(centerWorld.x - halfW, centerWorld.y - halfH, zoom);
  const bottomRight = worldPixelToLatLng(centerWorld.x + halfW, centerWorld.y + halfH, zoom);
  const fullWorld = TILE_SIZE * Math.pow(2, zoom);

  if (width >= fullWorld * 0.92) {
    return {
      north: Math.min(90, topLeft.latitude),
      south: Math.max(-90, bottomRight.latitude),
      east: 180,
      west: -180,
    };
  }

  return {
    north: Math.min(90, topLeft.latitude),
    south: Math.max(-90, bottomRight.latitude),
    east: bottomRight.longitude,
    west: topLeft.longitude,
  };
}

export function fitBoundsToCenterZoom(
  bounds: MapBounds,
  width: number,
  height: number
): { latitude: number; longitude: number; zoom: number } {
  const centerLat = (bounds.north + bounds.south) / 2;
  const centerLng = (bounds.east + bounds.west) / 2;

  for (let z = 15; z >= MIN_ZOOM; z--) {
    const nw = latLngToWorldPixel(bounds.north, bounds.west, z);
    const se = latLngToWorldPixel(bounds.south, bounds.east, z);
    const spanX = Math.abs(se.x - nw.x);
    const spanY = Math.abs(se.y - nw.y);
    if (spanX <= Math.max(180, width - 96) && spanY <= Math.max(180, height - 96)) {
      return { latitude: centerLat, longitude: centerLng, zoom: z };
    }
  }

  return { latitude: centerLat, longitude: centerLng, zoom: MIN_ZOOM };
}

export function computeVisibleTiles(
  centerLat: number,
  centerLng: number,
  zoom: number,
  width: number,
  height: number
): {
  centerWorld: { x: number; y: number };
  tiles: { key: string; url: string; left: number; top: number }[];
} {
  const centerWorld = latLngToWorldPixel(centerLat, centerLng, zoom);
  const n = Math.pow(2, zoom);

  const minTileX = Math.floor((centerWorld.x - width / 2) / TILE_SIZE);
  const maxTileX = Math.floor((centerWorld.x + width / 2) / TILE_SIZE);
  const minTileY = Math.max(0, Math.floor((centerWorld.y - height / 2) / TILE_SIZE));
  const maxTileY = Math.min(n - 1, Math.floor((centerWorld.y + height / 2) / TILE_SIZE));

  const tiles: { key: string; url: string; left: number; top: number }[] = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % n) + n) % n;
      tiles.push({
        key: `${zoom}/${wrappedX}/${ty}/${tx}`,
        url: `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`,
        left: tx * TILE_SIZE - centerWorld.x,
        top: ty * TILE_SIZE - centerWorld.y,
      });
    }
  }

  return { centerWorld, tiles };
}

export function isResolvedDarkTheme(theme: string): boolean {
  if (theme === "dark") return true;
  if (theme === "system" && typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
}
