import 'media_models.dart';

class FolderBreadcrumb {
  const FolderBreadcrumb({
    required this.name,
    required this.path,
  });

  final String name;
  final String path;

  factory FolderBreadcrumb.fromJson(Map<String, dynamic> json) {
    return FolderBreadcrumb(
      name: json['name'] as String,
      path: json['path'] as String,
    );
  }
}

class FolderEntryRecord {
  const FolderEntryRecord({
    required this.name,
    required this.path,
    required this.itemCount,
    this.coverMediaId,
  });

  final String name;
  final String path;
  final int itemCount;
  final String? coverMediaId;

  factory FolderEntryRecord.fromJson(Map<String, dynamic> json) {
    return FolderEntryRecord(
      name: json['name'] as String,
      path: json['path'] as String,
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      coverMediaId: json['coverMediaId'] as String?,
    );
  }
}

class FolderBrowseResponse {
  const FolderBrowseResponse({
    required this.libraryId,
    required this.libraryName,
    required this.currentPath,
    required this.breadcrumbs,
    required this.folders,
    required this.media,
    required this.totalFolders,
    required this.totalMedia,
    this.nextCursor,
    required this.hasMore,
  });

  final String libraryId;
  final String libraryName;
  final String currentPath;
  final List<FolderBreadcrumb> breadcrumbs;
  final List<FolderEntryRecord> folders;
  final List<MediaItemRecord> media;
  final int totalFolders;
  final int totalMedia;
  final String? nextCursor;
  final bool hasMore;

  factory FolderBrowseResponse.fromJson(Map<String, dynamic> json) {
    return FolderBrowseResponse(
      libraryId: json['libraryId'] as String,
      libraryName: json['libraryName'] as String,
      currentPath: json['currentPath'] as String? ?? '',
      breadcrumbs: (json['breadcrumbs'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FolderBreadcrumb.fromJson)
          .toList(),
      folders: (json['folders'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FolderEntryRecord.fromJson)
          .toList(),
      media: (json['media'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(MediaItemRecord.fromJson)
          .toList(),
      totalFolders: (json['totalFolders'] as num?)?.toInt() ?? 0,
      totalMedia: (json['totalMedia'] as num?)?.toInt() ?? 0,
      nextCursor: json['nextCursor'] as String?,
      hasMore: json['hasMore'] as bool? ?? false,
    );
  }
}

class MoveMediaResult {
  const MoveMediaResult({
    required this.movedCount,
    required this.skippedCount,
    required this.failedCount,
    required this.movedIds,
    required this.errors,
  });

  final int movedCount;
  final int skippedCount;
  final int failedCount;
  final List<String> movedIds;
  final List<String> errors;

  factory MoveMediaResult.fromJson(Map<String, dynamic> json) {
    return MoveMediaResult(
      movedCount: (json['movedCount'] as num?)?.toInt() ?? 0,
      skippedCount: (json['skippedCount'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      movedIds: (json['movedIds'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      errors: (json['errors'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
    );
  }
}
