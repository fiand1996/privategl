import 'dart:math' as math;
import '../../core/models/map_models.dart';

const double kMapTileSize = 256.0;
const int kMapMinZoom = 2;
const int kMapMaxZoom = 18;

const List<double> kDarkTileInvertMatrix = [
  -0.86, 0, 0, 0, 232,
  0, -0.86, 0, 0, 232,
  0, 0, -0.82, 0, 238,
  0, 0, 0, 1, 0,
];

class MapTileSpec {
  const MapTileSpec({
    required this.key,
    required this.url,
    required this.left,
    required this.top,
  });

  final String key;
  final String url;
  final double left;
  final double top;
}

double clampLatitude(double lat) => lat.clamp(-85.05112878, 85.05112878);

double normalizeLongitude(double lng) {
  var wrapped = ((lng + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
  if (wrapped == -180.0 && lng > 0) wrapped = 180.0;
  return wrapped;
}

math.Point<double> latLngToWorldPixel(double lat, double lng, int zoom) {
  final n = math.pow(2, zoom).toDouble();
  final clampedLat = clampLatitude(lat);
  final latRad = clampedLat * math.pi / 180.0;
  final x = ((lng + 180.0) / 360.0) * n * kMapTileSize;
  final y = ((1.0 -
              math.log(math.tan(latRad) + 1.0 / math.cos(latRad)) / math.pi) /
          2.0) *
      n *
      kMapTileSize;
  return math.Point<double>(x, y);
}

({double latitude, double longitude}) worldPixelToLatLng(
  double x,
  double y,
  int zoom,
) {
  final worldPxSize = kMapTileSize * math.pow(2, zoom).toDouble();
  final clampedY = y.clamp(0.0, worldPxSize);
  final lng = normalizeLongitude((x / worldPxSize) * 360.0 - 180.0);
  final n = math.pi - (2.0 * math.pi * clampedY) / worldPxSize;
  final sinhN = 0.5 * (math.exp(n) - math.exp(-n));
  final lat = (180.0 / math.pi) * math.atan(sinhN);
  return (latitude: clampLatitude(lat), longitude: lng);
}

MapBoundsRecord getViewportBounds(
  double centerLat,
  double centerLng,
  int zoom,
  double width,
  double height,
) {
  final centerWorld = latLngToWorldPixel(centerLat, centerLng, zoom);
  final halfW = math.max(100.0, width) / 2.0;
  final halfH = math.max(100.0, height) / 2.0;
  final topLeft =
      worldPixelToLatLng(centerWorld.x - halfW, centerWorld.y - halfH, zoom);
  final bottomRight =
      worldPixelToLatLng(centerWorld.x + halfW, centerWorld.y + halfH, zoom);
  final fullWorld = kMapTileSize * math.pow(2, zoom).toDouble();

  if (width >= fullWorld * 0.92) {
    return MapBoundsRecord(
      north: math.min(90.0, topLeft.latitude),
      south: math.max(-90.0, bottomRight.latitude),
      east: 180.0,
      west: -180.0,
    );
  }

  return MapBoundsRecord(
    north: math.min(90.0, topLeft.latitude),
    south: math.max(-90.0, bottomRight.latitude),
    east: bottomRight.longitude,
    west: topLeft.longitude,
  );
}

({double latitude, double longitude, int zoom}) fitBoundsToCenterZoom(
  MapBoundsRecord bounds,
  double width,
  double height,
) {
  final centerLat = (bounds.north + bounds.south) / 2.0;
  final centerLng = (bounds.east + bounds.west) / 2.0;

  for (var z = 15; z >= kMapMinZoom; z--) {
    final nw = latLngToWorldPixel(bounds.north, bounds.west, z);
    final se = latLngToWorldPixel(bounds.south, bounds.east, z);
    final spanX = (se.x - nw.x).abs();
    final spanY = (se.y - nw.y).abs();
    if (spanX <= math.max(180.0, width - 80.0) &&
        spanY <= math.max(180.0, height - 140.0)) {
      return (latitude: centerLat, longitude: centerLng, zoom: z);
    }
  }
  return (latitude: centerLat, longitude: centerLng, zoom: kMapMinZoom);
}

({math.Point<double> centerWorld, List<MapTileSpec> tiles}) computeVisibleTiles(
  double centerLat,
  double centerLng,
  int zoom,
  double width,
  double height,
) {
  final centerWorld = latLngToWorldPixel(centerLat, centerLng, zoom);
  final n = math.pow(2, zoom).toInt();

  final minTileX = ((centerWorld.x - width / 2.0) / kMapTileSize).floor();
  final maxTileX = ((centerWorld.x + width / 2.0) / kMapTileSize).floor();
  final minTileY =
      math.max(0, ((centerWorld.y - height / 2.0) / kMapTileSize).floor());
  final maxTileY = math.min(
    n - 1,
    ((centerWorld.y + height / 2.0) / kMapTileSize).floor(),
  );

  final tiles = <MapTileSpec>[];
  for (var ty = minTileY; ty <= maxTileY; ty++) {
    for (var tx = minTileX; tx <= maxTileX; tx++) {
      final wrappedX = ((tx % n) + n) % n;
      tiles.add(
        MapTileSpec(
          key: '$zoom/$wrappedX/$ty/$tx',
          url: 'https://tile.openstreetmap.org/$zoom/$wrappedX/$ty.png',
          left: width / 2.0 + tx * kMapTileSize - centerWorld.x,
          top: height / 2.0 + ty * kMapTileSize - centerWorld.y,
        ),
      );
    }
  }
  return (centerWorld: centerWorld, tiles: tiles);
}
