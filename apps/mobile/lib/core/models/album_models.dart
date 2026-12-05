import 'enums.dart';
import 'media_models.dart';

class AlbumTabCounts {
  const AlbumTabCounts({
    this.directory = 0,
    this.virtual = 0,
    this.smart = 0,
  });

  final int directory;
  final int virtual;
  final int smart;

  factory AlbumTabCounts.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const AlbumTabCounts();
    return AlbumTabCounts(
      directory: (json['directory'] as num?)?.toInt() ?? 0,
      virtual: (json['virtual'] as num?)?.toInt() ?? 0,
      smart: (json['smart'] as num?)?.toInt() ?? 0,
    );
  }
}

class AlbumRecord {
  const AlbumRecord({
    required this.id,
    required this.name,
    this.description,
    required this.albumType,
    this.coverMediaId,
    this.coverItem,
    this.smartQuery,
    required this.itemCount,
    required this.updatedAt,
  });

  final String id;
  final String name;
  final String? description;
  final AlbumType albumType;
  final String? coverMediaId;
  final MediaItemRecord? coverItem;
  final Map<String, dynamic>? smartQuery;
  final int itemCount;
  final String updatedAt;

  String? get resolvedCoverId => coverMediaId ?? coverItem?.id;

  String? get smartRuleSummary {
    final q = smartQuery;
    if (q == null || q.isEmpty) return null;
    if (q['favoriteOnly'] == true) return 'Favorites';
    if (q['hasOcr'] == true) return 'Documents (OCR)';
    if (q['mediaType'] == 'video') return 'Videos';
    final minRating = (q['minRating'] as num?)?.toInt();
    if (minRating != null) return '$minRating+ Stars';
    final search = q['search'] as String?;
    if (search != null && search.trim().isNotEmpty) return '"${search.trim()}"';
    return 'Dynamic rule';
  }

  factory AlbumRecord.fromJson(Map<String, dynamic> json) {
    return AlbumRecord(
      id: json['id'] as String,
      name: json['name'] as String,
      description: json['description'] as String?,
      albumType: AlbumType.fromValue(json['albumType'] as String?),
      coverMediaId: json['coverMediaId'] as String?,
      coverItem: json['coverItem'] is Map<String, dynamic>
          ? MediaItemRecord.fromJson(json['coverItem'] as Map<String, dynamic>)
          : null,
      smartQuery: json['smartQuery'] is Map<String, dynamic>
          ? Map<String, dynamic>.from(json['smartQuery'] as Map<String, dynamic>)
          : null,
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

class AlbumsListResponse {
  const AlbumsListResponse({
    required this.items,
    required this.hasNext,
    required this.page,
    this.counts = const AlbumTabCounts(),
  });

  final List<AlbumRecord> items;
  final bool hasNext;
  final int page;
  final AlbumTabCounts counts;

  factory AlbumsListResponse.fromJson(Map<String, dynamic> json) {
    final pagination = json['pagination'] as Map<String, dynamic>? ?? const {};
    return AlbumsListResponse(
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(AlbumRecord.fromJson)
          .toList(),
      hasNext: pagination['hasNext'] as bool? ?? false,
      page: (pagination['page'] as num?)?.toInt() ?? 1,
      counts: AlbumTabCounts.fromJson(json['counts'] as Map<String, dynamic>?),
    );
  }
}
