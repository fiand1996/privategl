class MapBoundsRecord {
  const MapBoundsRecord({
    required this.north,
    required this.south,
    required this.east,
    required this.west,
  });

  final double north;
  final double south;
  final double east;
  final double west;

  factory MapBoundsRecord.fromJson(Map<String, dynamic> json) {
    return MapBoundsRecord(
      north: (json['north'] as num).toDouble(),
      south: (json['south'] as num).toDouble(),
      east: (json['east'] as num).toDouble(),
      west: (json['west'] as num).toDouble(),
    );
  }
}

class MapClusterItem {
  const MapClusterItem({
    required this.clusterId,
    required this.latitude,
    required this.longitude,
    required this.count,
    required this.coverMediaId,
    this.mediaId,
    required this.bounds,
  });

  final String clusterId;
  final double latitude;
  final double longitude;
  final int count;
  final String coverMediaId;
  final String? mediaId;
  final MapBoundsRecord bounds;

  factory MapClusterItem.fromJson(Map<String, dynamic> json) {
    return MapClusterItem(
      clusterId: json['clusterId'] as String,
      latitude: (json['latitude'] as num).toDouble(),
      longitude: (json['longitude'] as num).toDouble(),
      count: (json['count'] as num).toInt(),
      coverMediaId: json['coverMediaId'] as String,
      mediaId: json['mediaId'] as String?,
      bounds: MapBoundsRecord.fromJson(json['bounds'] as Map<String, dynamic>),
    );
  }
}

class MapClustersResponse {
  const MapClustersResponse({
    required this.clusters,
    required this.totalGeotagged,
    this.bounds,
  });

  final List<MapClusterItem> clusters;
  final int totalGeotagged;
  final MapBoundsRecord? bounds;

  factory MapClustersResponse.fromJson(Map<String, dynamic> json) {
    return MapClustersResponse(
      clusters: (json['clusters'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MapClusterItem.fromJson)
          .toList(),
      totalGeotagged: (json['totalGeotagged'] as num?)?.toInt() ?? 0,
      bounds: json['bounds'] is Map<String, dynamic>
          ? MapBoundsRecord.fromJson(json['bounds'] as Map<String, dynamic>)
          : null,
    );
  }
}
