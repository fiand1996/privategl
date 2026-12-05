import 'dart:async';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/grouped_media_timeline.dart';
import '../../core/models/map_models.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../../core/utils/timeline_group_utils.dart';
import '../lightbox/lightbox_screen.dart';
import 'geo_math.dart';

class MapScreen extends ConsumerStatefulWidget {
  const MapScreen({
    super.key,
    this.initialLatitude,
    this.initialLongitude,
    this.initialZoom,
  });

  final double? initialLatitude;
  final double? initialLongitude;
  final int? initialZoom;

  @override
  ConsumerState<MapScreen> createState() => _MapScreenState();
}

class _MapScreenState extends ConsumerState<MapScreen> {
  double _centerLat = 0;
  double _centerLng = 10;
  int _zoom = 3;
  bool _hasAutoFitted = false;

  List<MapClusterItem> _clusters = const [];
  int _totalGeotagged = 0;
  MapBoundsRecord? _overallBounds;
  bool _loading = true;
  String? _error;

  Size _viewportSize = const Size(360, 640);
  Offset? _lastFocalPoint;
  double _lastScale = 1.0;
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    if (widget.initialLatitude != null && widget.initialLongitude != null) {
      _centerLat = widget.initialLatitude!;
      _centerLng = widget.initialLongitude!;
      _zoom = (widget.initialZoom ?? 15).clamp(kMapMinZoom, kMapMaxZoom);
      _hasAutoFitted = true;
      Future.microtask(_scheduleFetch);
    } else {
      Future.microtask(() => _fetchClusters(initialFit: true));
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  void _scheduleFetch() {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 220), () {
      final bounds = getViewportBounds(
        _centerLat,
        _centerLng,
        _zoom,
        _viewportSize.width,
        _viewportSize.height,
      );
      _fetchClusters(bounds: bounds);
    });
  }

  Future<void> _fetchClusters({
    MapBoundsRecord? bounds,
    bool initialFit = false,
  }) async {
    try {
      final res = await ref.read(apiClientProvider).getMapClusters(
            zoom: _zoom,
            north: bounds?.north,
            south: bounds?.south,
            east: bounds?.east,
            west: bounds?.west,
          );
      if (!mounted) return;
      setState(() {
        _clusters = res.clusters;
        _totalGeotagged = res.totalGeotagged;
        _overallBounds = res.bounds;
        _loading = false;
        _error = null;
      });
      if (initialFit && !_hasAutoFitted && res.bounds != null) {
        final fitted = fitBoundsToCenterZoom(
          res.bounds!,
          _viewportSize.width,
          _viewportSize.height,
        );
        setState(() {
          _hasAutoFitted = true;
          _centerLat = fitted.latitude;
          _centerLng = fitted.longitude;
          _zoom = fitted.zoom;
        });
        final nextBounds = getViewportBounds(
          fitted.latitude,
          fitted.longitude,
          fitted.zoom,
          _viewportSize.width,
          _viewportSize.height,
        );
        await _fetchClusters(bounds: nextBounds);
      } else {
        _hasAutoFitted = true;
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  void _setZoom(int nextZoom) {
    final clamped = nextZoom.clamp(kMapMinZoom, kMapMaxZoom);
    if (clamped == _zoom) return;
    setState(() => _zoom = clamped);
    _scheduleFetch();
  }

  void _fitAllBounds() {
    final bounds = _overallBounds;
    if (bounds == null) return;
    final fitted = fitBoundsToCenterZoom(
      bounds,
      _viewportSize.width,
      _viewportSize.height,
    );
    setState(() {
      _centerLat = fitted.latitude;
      _centerLng = fitted.longitude;
      _zoom = fitted.zoom;
    });
    _scheduleFetch();
  }

  Future<void> _onClusterTap(MapClusterItem cluster) async {
    final api = ref.read(apiClientProvider);
    if (cluster.count == 1 && cluster.mediaId != null) {
      try {
        final item = await api.getMediaById(cluster.mediaId!);
        if (!mounted) return;
        await Navigator.of(context, rootNavigator: true).push<void>(
          MaterialPageRoute(
            builder: (_) => LightboxScreen(
              items: [item],
              initialIndex: 0,
            ),
          ),
        );
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
      }
      return;
    }

    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ClusterPhotosSheet(cluster: cluster),
    );
  }

  String _formatCount(int count) {
    if (count >= 1000) {
      return '${(count / 1000).toStringAsFixed(count >= 10000 ? 0 : 1)}k';
    }
    return '$count';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Photo Map'),
        actions: [
          if (_overallBounds != null)
            IconButton(
              tooltip: 'Fit all photos',
              icon: const Icon(Icons.my_location_outlined),
              onPressed: _fitAllBounds,
            ),
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: () => _scheduleFetch(),
          ),
        ],
      ),
      body: LayoutBuilder(
        builder: (context, constraints) {
          _viewportSize = Size(constraints.maxWidth, constraints.maxHeight);
          final tileData = computeVisibleTiles(
            _centerLat,
            _centerLng,
            _zoom,
            _viewportSize.width,
            _viewportSize.height,
          );

          Widget tileLayer = Stack(
            children: tileData.tiles.map((tile) {
              return Positioned(
                key: ValueKey(tile.key),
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
            children: [
              GestureDetector(
                onScaleStart: (details) {
                  _lastFocalPoint = details.focalPoint;
                  _lastScale = 1.0;
                },
                onScaleUpdate: (details) {
                  final prev = _lastFocalPoint;
                  if (prev != null) {
                    final delta = details.focalPoint - prev;
                    final centerWorld =
                        latLngToWorldPixel(_centerLat, _centerLng, _zoom);
                    final nextCenter = worldPixelToLatLng(
                      centerWorld.x - delta.dx,
                      centerWorld.y - delta.dy,
                      _zoom,
                    );
                    setState(() {
                      _centerLat = nextCenter.latitude;
                      _centerLng = nextCenter.longitude;
                    });
                  }
                  _lastFocalPoint = details.focalPoint;

                  if (details.scale > _lastScale * 1.45 && _zoom < kMapMaxZoom) {
                    _lastScale = details.scale;
                    setState(() => _zoom++);
                  } else if (details.scale < _lastScale * 0.68 &&
                      _zoom > kMapMinZoom) {
                    _lastScale = details.scale;
                    setState(() => _zoom--);
                  }
                },
                onScaleEnd: (_) {
                  _lastFocalPoint = null;
                  _scheduleFetch();
                },
                child: Stack(
                  clipBehavior: Clip.hardEdge,
                  children: [
                    Positioned.fill(
                      child: Container(color: p.canvas),
                    ),
                    Positioned.fill(child: tileLayer),
                    for (final cluster in _clusters) ...[
                      Builder(
                        builder: (ctx) {
                          final worldPt = latLngToWorldPixel(
                            cluster.latitude,
                            cluster.longitude,
                            _zoom,
                          );
                          final dx = worldPt.x - tileData.centerWorld.x;
                          final dy = worldPt.y - tileData.centerWorld.y;
                          if (dx.abs() > _viewportSize.width / 2 + 80 ||
                              dy.abs() > _viewportSize.height / 2 + 80) {
                            return const SizedBox.shrink();
                          }
                          final size = cluster.count > 1 ? 52.0 : 44.0;
                          return Positioned(
                            key: ValueKey(cluster.clusterId),
                            left: _viewportSize.width / 2 + dx - size / 2,
                            top: _viewportSize.height / 2 + dy - size / 2,
                            child: GestureDetector(
                              onTap: () => _onClusterTap(cluster),
                              child: Stack(
                                clipBehavior: Clip.none,
                                children: [
                                  Container(
                                    width: size,
                                    height: size,
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(14),
                                      border: Border.all(
                                        color: p.elevated,
                                        width: 2.5,
                                      ),
                                      boxShadow: const [
                                        BoxShadow(
                                          color: Colors.black38,
                                          blurRadius: 8,
                                          offset: Offset(0, 3),
                                        ),
                                      ],
                                    ),
                                    child: ClipRRect(
                                      borderRadius: BorderRadius.circular(11),
                                      child: CachedNetworkImage(
                                        imageUrl: api.buildThumbnailUrl(
                                          cluster.coverMediaId,
                                          size: 'small',
                                        ),
                                        cacheKey: api.buildThumbnailCacheKey(
                                          cluster.coverMediaId,
                                          size: 'small',
                                        ),
                                        httpHeaders: api.authHeaders,
                                        memCacheWidth: 160,
                                        fit: BoxFit.cover,
                                      ),
                                    ),
                                  ),
                                  if (cluster.count > 1)
                                    Positioned(
                                      right: -6,
                                      top: -6,
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 6,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.accent,
                                          borderRadius:
                                              BorderRadius.circular(999),
                                          border: Border.all(
                                            color: p.elevated,
                                            width: 1.5,
                                          ),
                                        ),
                                        child: Text(
                                          _formatCount(cluster.count),
                                          style: TextStyle(
                                            color: Theme.of(context)
                                                .colorScheme
                                                .onPrimary,
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ],
                  ],
                ),
              ),
              Positioned(
                top: 12,
                left: 12,
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.pin_drop_outlined, size: 16, color: p.accent),
                        const SizedBox(width: 6),
                        Text(
                          _loading
                              ? 'Loading map...'
                              : '$_totalGeotagged geotagged',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: p.contentPrimary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              if (_error != null)
                Positioned(
                  bottom: 16,
                  left: 16,
                  right: 76,
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Text(
                        _error!,
                        style: TextStyle(color: p.danger, fontSize: 12),
                      ),
                    ),
                  ),
                ),
              Positioned(
                right: 12,
                bottom: 20,
                child: Column(
                  children: [
                    FloatingActionButton.small(
                      heroTag: 'map_zoom_in',
                      onPressed: () => _setZoom(_zoom + 1),
                      child: const Icon(Icons.add),
                    ),
                    const SizedBox(height: 8),
                    FloatingActionButton.small(
                      heroTag: 'map_zoom_out',
                      onPressed: () => _setZoom(_zoom - 1),
                      child: const Icon(Icons.remove),
                    ),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _ClusterPhotosSheet extends ConsumerStatefulWidget {
  const _ClusterPhotosSheet({required this.cluster});

  final MapClusterItem cluster;

  @override
  ConsumerState<_ClusterPhotosSheet> createState() =>
      _ClusterPhotosSheetState();
}

class _ClusterPhotosSheetState extends ConsumerState<_ClusterPhotosSheet> {
  List<MediaTimelineGroup> _groups = const [];
  String? _cursor;
  bool _hasMore = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(() => _load());
  }

  Future<void> _load({bool append = false}) async {
    if (append) {
      if (_loadingMore || !_hasMore || _cursor == null) return;
      setState(() => _loadingMore = true);
    }
    try {
      final b = widget.cluster.bounds;
      final res = await ref.read(apiClientProvider).getTimeline(
            cursor: append ? _cursor : null,
            limit: 60,
            north: b.north,
            south: b.south,
            east: b.east,
            west: b.west,
          );
      if (!mounted) return;
      setState(() {
        _groups =
            append ? mergeTimelineGroups(_groups, res.groups) : res.groups;
        _cursor = res.nextCursor;
        _hasMore = res.hasMore;
        _loading = false;
        _loadingMore = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.6,
      minChildSize: 0.35,
      maxChildSize: 0.92,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: Row(
              children: [
                Icon(Icons.place_outlined, color: p.accent, size: 18),
                const SizedBox(width: 8),
                Text(
                  '${widget.cluster.count} photos at this location',
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Text(_error!, style: TextStyle(color: p.danger)),
                      )
                    : GroupedMediaTimeline(
                        groups: _groups,
                        controller: scrollCtrl,
                        loadingMore: _loadingMore,
                        onLoadMore: () => _load(append: true),
                        onItemUpdated: (updated) {
                          setState(() {
                            _groups = patchTimelineGroups(_groups, updated);
                          });
                        },
                        onItemRemoved: (id) {
                          setState(() {
                            _groups =
                                removeTimelineItemFromGroups(_groups, id);
                          });
                        },
                      ),
          ),
        ],
      ),
    );
  }
}
