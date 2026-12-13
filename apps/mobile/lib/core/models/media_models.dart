import 'enums.dart';

class TagRecord {
  const TagRecord({
    required this.id,
    required this.name,
    this.color,
    this.mediaCount = 0,
  });

  final String id;
  final String name;
  final String? color;
  final int mediaCount;

  factory TagRecord.fromJson(Map<String, dynamic> json) {
    return TagRecord(
      id: json['id'] as String,
      name: json['name'] as String,
      color: json['color'] as String?,
      mediaCount: (json['mediaCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class TagSuggestionItem {
  const TagSuggestionItem({
    required this.media,
    required this.score,
  });

  final MediaItemRecord media;
  final double score;

  factory TagSuggestionItem.fromJson(Map<String, dynamic> json) {
    return TagSuggestionItem(
      media: MediaItemRecord.fromJson(
        json['media'] as Map<String, dynamic>? ?? const {},
      ),
      score: (json['score'] as num?)?.toDouble() ?? 0,
    );
  }
}

class TagSuggestionsResponse {
  const TagSuggestionsResponse({
    required this.tagId,
    required this.tagName,
    required this.positiveExampleCount,
    required this.rejectedExampleCount,
    required this.minExamplesRequired,
    required this.items,
  });

  final String tagId;
  final String tagName;
  final int positiveExampleCount;
  final int rejectedExampleCount;
  final int minExamplesRequired;
  final List<TagSuggestionItem> items;

  factory TagSuggestionsResponse.fromJson(Map<String, dynamic> json) {
    final rawItems = json['items'] as List<dynamic>? ?? const [];
    return TagSuggestionsResponse(
      tagId: json['tagId'] as String? ?? '',
      tagName: json['tagName'] as String? ?? '',
      positiveExampleCount:
          (json['positiveExampleCount'] as num?)?.toInt() ?? 0,
      rejectedExampleCount:
          (json['rejectedExampleCount'] as num?)?.toInt() ?? 0,
      minExamplesRequired: (json['minExamplesRequired'] as num?)?.toInt() ?? 3,
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(TagSuggestionItem.fromJson)
          .toList(),
    );
  }
}

class MediaFaceRecord {
  const MediaFaceRecord({
    required this.id,
    this.personId,
    this.personName,
    this.detectionSource,
  });

  final String id;
  final String? personId;
  final String? personName;
  final String? detectionSource;

  factory MediaFaceRecord.fromJson(Map<String, dynamic> json) {
    return MediaFaceRecord(
      id: json['id'] as String,
      personId: json['personId'] as String?,
      personName: json['personName'] as String?,
      detectionSource: json['detectionSource'] as String?,
    );
  }
}

class MediaItemRecord {
  const MediaItemRecord({
    required this.id,
    required this.libraryId,
    required this.filename,
    required this.mediaType,
    required this.mimeType,
    required this.sizeBytes,
    this.width,
    this.height,
    this.aspectRatio,
    this.durationSeconds,
    this.takenAt,
    required this.fileCreatedAt,
    required this.isFavorite,
    required this.rating,
    this.title,
    this.description,
    this.ocrText,
    this.latitude,
    this.longitude,
    this.directoryPath,
    this.relativePath,
    this.absolutePath,
    this.locationCity,
    this.locationState,
    this.locationCountry,
    this.locationName,
    this.cameraMake,
    this.cameraModel,
    this.lensModel,
    this.focalLength,
    this.aperture,
    this.iso,
    this.shutterSpeed,
    required this.hasThumbnail,
    required this.isAnimated,
    required this.isSphere360,
    required this.isArchived,
    this.trashedAt,
    this.tags = const [],
    this.faces = const [],
    required this.updatedAt,
  });

  final String id;
  final String libraryId;
  final String filename;
  final MediaType mediaType;
  final String mimeType;
  final int sizeBytes;
  final int? width;
  final int? height;
  final double? aspectRatio;
  final double? durationSeconds;
  final String? takenAt;
  final String fileCreatedAt;
  final bool isFavorite;
  final int rating;
  final String? title;
  final String? description;
  final String? ocrText;
  final double? latitude;
  final double? longitude;
  final String? directoryPath;
  final String? relativePath;
  final String? absolutePath;
  final String? locationCity;
  final String? locationState;
  final String? locationCountry;
  final String? locationName;
  final String? cameraMake;
  final String? cameraModel;
  final String? lensModel;
  final double? focalLength;
  final double? aperture;
  final int? iso;
  final String? shutterSpeed;
  final bool hasThumbnail;
  final bool isAnimated;
  final bool isSphere360;
  final bool isArchived;
  final String? trashedAt;
  final List<TagRecord> tags;
  final List<MediaFaceRecord> faces;
  final String updatedAt;

  bool get isVideo => mediaType == MediaType.video;
  bool get isTrashed => trashedAt != null && trashedAt!.isNotEmpty;
  bool get isGif =>
      mimeType.toLowerCase() == 'image/gif' ||
      filename.toLowerCase().endsWith('.gif');
  bool get isAnimatedImage => !isVideo && (isAnimated || isGif);
  String get visualCacheKey => '${sizeBytes}_${width ?? 0}x${height ?? 0}';
  String get parentFolderPath {
    final rel = relativePath;
    if (rel != null && rel.isNotEmpty) {
      final parts = rel.split(RegExp(r'[\\/]'));
      if (parts.length > 1) {
        return parts.sublist(0, parts.length - 1).join('/');
      }
      return '';
    }
    return directoryPath ?? '';
  }

  MediaItemRecord copyWith({
    bool? isFavorite,
    int? rating,
    String? title,
    String? description,
    bool? isSphere360,
    bool? isArchived,
    String? trashedAt,
    String? updatedAt,
  }) {
    return MediaItemRecord(
      id: id,
      libraryId: libraryId,
      filename: filename,
      mediaType: mediaType,
      mimeType: mimeType,
      sizeBytes: sizeBytes,
      width: width,
      height: height,
      aspectRatio: aspectRatio,
      durationSeconds: durationSeconds,
      takenAt: takenAt,
      fileCreatedAt: fileCreatedAt,
      isFavorite: isFavorite ?? this.isFavorite,
      rating: rating ?? this.rating,
      title: title ?? this.title,
      description: description ?? this.description,
      ocrText: ocrText,
      latitude: latitude,
      longitude: longitude,
      directoryPath: directoryPath,
      relativePath: relativePath,
      absolutePath: absolutePath,
      locationCity: locationCity,
      locationState: locationState,
      locationCountry: locationCountry,
      locationName: locationName,
      cameraMake: cameraMake,
      cameraModel: cameraModel,
      lensModel: lensModel,
      focalLength: focalLength,
      aperture: aperture,
      iso: iso,
      shutterSpeed: shutterSpeed,
      hasThumbnail: hasThumbnail,
      isAnimated: isAnimated,
      isSphere360: isSphere360 ?? this.isSphere360,
      isArchived: isArchived ?? this.isArchived,
      trashedAt: trashedAt ?? this.trashedAt,
      tags: tags,
      faces: faces,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  factory MediaItemRecord.fromJson(Map<String, dynamic> json) {
    return MediaItemRecord(
      id: json['id'] as String,
      libraryId: json['libraryId'] as String,
      filename: json['filename'] as String,
      mediaType: MediaType.fromValue(json['mediaType'] as String?),
      mimeType: json['mimeType'] as String? ?? 'application/octet-stream',
      sizeBytes: (json['sizeBytes'] as num?)?.toInt() ?? 0,
      width: (json['width'] as num?)?.toInt(),
      height: (json['height'] as num?)?.toInt(),
      aspectRatio: (json['aspectRatio'] as num?)?.toDouble(),
      durationSeconds: (json['durationSeconds'] as num?)?.toDouble(),
      takenAt: json['takenAt'] as String?,
      fileCreatedAt: json['fileCreatedAt'] as String? ?? '',
      isFavorite: json['isFavorite'] as bool? ?? false,
      rating: (json['rating'] as num?)?.toInt() ?? 0,
      title: json['title'] as String?,
      description: json['description'] as String?,
      ocrText: json['ocrText'] as String?,
      latitude: (json['latitude'] as num?)?.toDouble(),
      longitude: (json['longitude'] as num?)?.toDouble(),
      directoryPath: json['directoryPath'] as String?,
      relativePath: json['relativePath'] as String?,
      absolutePath: json['absolutePath'] as String?,
      locationCity: json['locationCity'] as String?,
      locationState: json['locationState'] as String?,
      locationCountry: json['locationCountry'] as String?,
      locationName: json['locationName'] as String?,
      cameraMake: json['cameraMake'] as String?,
      cameraModel: json['cameraModel'] as String?,
      lensModel: json['lensModel'] as String?,
      focalLength: (json['focalLength'] as num?)?.toDouble(),
      aperture: (json['aperture'] as num?)?.toDouble(),
      iso: (json['iso'] as num?)?.toInt(),
      shutterSpeed: json['shutterSpeed'] as String?,
      hasThumbnail: json['hasThumbnail'] as bool? ?? false,
      isAnimated: json['isAnimated'] as bool? ?? false,
      isSphere360: json['isSphere360'] as bool? ?? false,
      isArchived: json['isArchived'] as bool? ?? false,
      trashedAt: json['trashedAt'] as String?,
      tags: (json['tags'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(TagRecord.fromJson)
          .toList(),
      faces: (json['faces'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaFaceRecord.fromJson)
          .toList(),
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }
}

class MediaTimelineGroup {
  const MediaTimelineGroup({
    required this.dateKey,
    required this.dateLabel,
    this.locationLabel,
    required this.items,
  });

  final String dateKey;
  final String dateLabel;
  final String? locationLabel;
  final List<MediaItemRecord> items;

  factory MediaTimelineGroup.fromJson(Map<String, dynamic> json) {
    return MediaTimelineGroup(
      dateKey: json['dateKey'] as String,
      dateLabel: json['dateLabel'] as String,
      locationLabel: json['locationLabel'] as String?,
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaItemRecord.fromJson)
          .toList(),
    );
  }
}

class MediaTimelineResponse {
  const MediaTimelineResponse({
    required this.groups,
    this.nextCursor,
    required this.hasMore,
    required this.totalItems,
  });

  final List<MediaTimelineGroup> groups;
  final String? nextCursor;
  final bool hasMore;
  final int totalItems;

  factory MediaTimelineResponse.fromJson(Map<String, dynamic> json) {
    return MediaTimelineResponse(
      groups: (json['groups'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaTimelineGroup.fromJson)
          .toList(),
      nextCursor: json['nextCursor'] as String?,
      hasMore: json['hasMore'] as bool? ?? false,
      totalItems: (json['totalItems'] as num?)?.toInt() ?? 0,
    );
  }
}
