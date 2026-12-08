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

class RenameFileResult {
  const RenameFileResult({
    required this.item,
    required this.previousFilename,
  });

  final MediaItemRecord item;
  final String previousFilename;

  factory RenameFileResult.fromJson(Map<String, dynamic> json) {
    return RenameFileResult(
      item: MediaItemRecord.fromJson(json['item'] as Map<String, dynamic>),
      previousFilename: json['previousFilename'] as String? ?? '',
    );
  }
}

class RenameFolderResult {
  const RenameFolderResult({
    required this.previousPath,
    required this.newPath,
    required this.name,
    required this.updatedMediaCount,
  });

  final String previousPath;
  final String newPath;
  final String name;
  final int updatedMediaCount;

  factory RenameFolderResult.fromJson(Map<String, dynamic> json) {
    return RenameFolderResult(
      previousPath: json['previousPath'] as String? ?? '',
      newPath: json['newPath'] as String? ?? '',
      name: json['name'] as String? ?? '',
      updatedMediaCount: (json['updatedMediaCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class MoveEntriesResult {
  const MoveEntriesResult({
    required this.movedFoldersCount,
    required this.movedMediaCount,
    required this.skippedCount,
    required this.failedCount,
    required this.movedFolderPaths,
    required this.movedMediaIds,
    required this.errors,
  });

  final int movedFoldersCount;
  final int movedMediaCount;
  final int skippedCount;
  final int failedCount;
  final List<String> movedFolderPaths;
  final List<String> movedMediaIds;
  final List<String> errors;

  factory MoveEntriesResult.fromJson(Map<String, dynamic> json) {
    return MoveEntriesResult(
      movedFoldersCount: (json['movedFoldersCount'] as num?)?.toInt() ?? 0,
      movedMediaCount: (json['movedMediaCount'] as num?)?.toInt() ?? 0,
      skippedCount: (json['skippedCount'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      movedFolderPaths: (json['movedFolderPaths'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      movedMediaIds: (json['movedMediaIds'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      errors: (json['errors'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
    );
  }
}

class CopyEntriesResult {
  const CopyEntriesResult({
    required this.copiedFoldersCount,
    required this.copiedMediaCount,
    required this.skippedCount,
    required this.failedCount,
    required this.copiedFolderPaths,
    required this.copiedMediaIds,
    required this.errors,
  });

  final int copiedFoldersCount;
  final int copiedMediaCount;
  final int skippedCount;
  final int failedCount;
  final List<String> copiedFolderPaths;
  final List<String> copiedMediaIds;
  final List<String> errors;

  factory CopyEntriesResult.fromJson(Map<String, dynamic> json) {
    return CopyEntriesResult(
      copiedFoldersCount: (json['copiedFoldersCount'] as num?)?.toInt() ?? 0,
      copiedMediaCount: (json['copiedMediaCount'] as num?)?.toInt() ?? 0,
      skippedCount: (json['skippedCount'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      copiedFolderPaths:
          (json['copiedFolderPaths'] as List<dynamic>? ?? const [])
              .whereType<String>()
              .toList(),
      copiedMediaIds: (json['copiedMediaIds'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
      errors: (json['errors'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
    );
  }
}

class DeleteEntriesResult {
  const DeleteEntriesResult({
    required this.deletedFoldersCount,
    required this.deletedMediaCount,
    required this.deletedNonMediaCount,
    required this.deletedFolderPaths,
    required this.deletedMediaIds,
  });

  final int deletedFoldersCount;
  final int deletedMediaCount;
  final int deletedNonMediaCount;
  final List<String> deletedFolderPaths;
  final List<String> deletedMediaIds;

  factory DeleteEntriesResult.fromJson(Map<String, dynamic> json) {
    return DeleteEntriesResult(
      deletedFoldersCount: (json['deletedFoldersCount'] as num?)?.toInt() ?? 0,
      deletedMediaCount: (json['deletedMediaCount'] as num?)?.toInt() ?? 0,
      deletedNonMediaCount:
          (json['deletedNonMediaCount'] as num?)?.toInt() ?? 0,
      deletedFolderPaths:
          (json['deletedFolderPaths'] as List<dynamic>? ?? const [])
              .whereType<String>()
              .toList(),
      deletedMediaIds: (json['deletedMediaIds'] as List<dynamic>? ?? const [])
          .whereType<String>()
          .toList(),
    );
  }
}

class UpdateEntriesMetadataResult {
  const UpdateEntriesMetadataResult({
    required this.updatedCount,
    required this.affectedFoldersCount,
  });

  final int updatedCount;
  final int affectedFoldersCount;

  factory UpdateEntriesMetadataResult.fromJson(Map<String, dynamic> json) {
    return UpdateEntriesMetadataResult(
      updatedCount: (json['updatedCount'] as num?)?.toInt() ?? 0,
      affectedFoldersCount:
          (json['affectedFoldersCount'] as num?)?.toInt() ?? 0,
    );
  }
}
