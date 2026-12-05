import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import '../../core/theme/app_tokens.dart';
import '../../features/map/geo_math.dart';
import '../../features/map/map_screen.dart';

/// Embedded OpenStreetMap preview for a geotagged photo inside bottom sheets.
/// Intentionally avoids drag-panning so parent vertical scrolling stays smooth;
/// supports +/- zoom and opening full-screen [MapScreen] centered on the pin.
class OsmMiniMap extends StatefulWidget {
  const OsmMiniMap({
    super.key,
    required this.latitude,
    required this.longitude,
    this.initialZoom = 15,
    this.height = 172,
  });

  final double latitude;
  final double longitude;
  final int initialZoom;
  final double height;

  @override
  State<OsmMiniMap> createState() => _OsmMiniMapState();
}

class _OsmMiniMapState extends State<OsmMiniMap> {
  late int _zoom;

  @override
  void initState() {
    super.initState();
    _zoom = widget.initialZoom.clamp(kMapMinZoom, kMapMaxZoom);
  }

  @override
  void didUpdateWidget(covariant OsmMiniMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.latitude != widget.latitude ||
        oldWidget.longitude != widget.longitude ||
        oldWidget.initialZoom != widget.initialZoom) {
      _zoom = widget.initialZoom.clamp(kMapMinZoom, kMapMaxZoom);
    }
  }

  void _setZoom(int next) {
    final clamped = next.clamp(kMapMinZoom, kMapMaxZoom);
    if (clamped == _zoom) return;
    setState(() => _zoom = clamped);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: Container(
        height: widget.height,
        decoration: BoxDecoration(
          color: p.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: p.borderSubtle),
        ),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final tileData = computeVisibleTiles(
              widget.latitude,
              widget.longitude,
              _zoom,
              constraints.maxWidth,
              constraints.maxHeight,
            );

            Widget tileLayer = Stack(
              children: tileData.tiles.map((tile) {
                return Positioned(
                  key: ValueKey('mini-${tile.key}'),
                  left: tile.left,
                  top: tile.top,
                  width: kMapTileSize,
                  height: kMapTileSize,
                  child: CachedNetworkImage(
                    imageUrl: tile.url,
                    httpHeaders: const {'User-Agent': 'PrivateGL-Mobile/1.0'},
                    fit: BoxFit.cover,
                    placeholder: (_, _) => Container(color: p.surface),
                    errorWidget: (_, _, _) => Container(color: p.surface),
                  ),
                );
              }).toList(),
            );

            if (isDark) {
              tileLayer = ColorFiltered(
                colorFilter: const ColorFilter.matrix(kDarkTileInvertMatrix),
                child: tileLayer,
              );
            }

            return Stack(
              fit: StackFit.expand,
              children: [
                tileLayer,
                // Center pin marker
                Center(
                  child: Transform.translate(
                    offset: const Offset(0, -14),
                    child: Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(
                        color: p.elevated.withValues(alpha: 0.9),
                        shape: BoxShape.circle,
                        boxShadow: const [
                          BoxShadow(
                            color: Colors.black38,
                            blurRadius: 8,
                            offset: Offset(0, 3),
                          ),
                        ],
                      ),
                      child: Icon(
                        Icons.location_on,
                        size: 24,
                        color: p.danger,
                      ),
                    ),
                  ),
                ),
                // Open Full Map pill
                Positioned(
                  top: 8,
                  right: 8,
                  child: InkWell(
                    borderRadius: BorderRadius.circular(999),
                    onTap: () {
                      Navigator.of(context, rootNavigator: true).push<void>(
                        MaterialPageRoute(
                          builder: (_) => MapScreen(
                            initialLatitude: widget.latitude,
                            initialLongitude: widget.longitude,
                            initialZoom: _zoom,
                          ),
                        ),
                      );
                    },
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: p.elevated.withValues(alpha: 0.9),
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.open_in_full, size: 12, color: p.accent),
                          const SizedBox(width: 5),
                          Text(
                            'Open Map',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: p.contentPrimary,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                // Compact +/- zoom buttons
                Positioned(
                  right: 8,
                  bottom: 8,
                  child: Container(
                    decoration: BoxDecoration(
                      color: p.elevated.withValues(alpha: 0.9),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: p.borderDefault),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.all(6),
                          constraints: const BoxConstraints(),
                          icon: Icon(
                            Icons.remove,
                            size: 16,
                            color: _zoom <= kMapMinZoom
                                ? p.contentSubtle
                                : p.contentPrimary,
                          ),
                          onPressed: _zoom <= kMapMinZoom
                              ? null
                              : () => _setZoom(_zoom - 1),
                        ),
                        Container(
                          width: 1,
                          height: 16,
                          color: p.borderSubtle,
                        ),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.all(6),
                          constraints: const BoxConstraints(),
                          icon: Icon(
                            Icons.add,
                            size: 16,
                            color: _zoom >= kMapMaxZoom
                                ? p.contentSubtle
                                : p.contentPrimary,
                          ),
                          onPressed: _zoom >= kMapMaxZoom
                              ? null
                              : () => _setZoom(_zoom + 1),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
