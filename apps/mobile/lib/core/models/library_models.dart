import 'enums.dart';

class LibraryRecord {
  const LibraryRecord({
    required this.id,
    required this.spaceId,
    required this.name,
    required this.path,
    required this.isEnabled,
    this.autoScan = false,
    this.lastScannedAt,
    required this.scanStatus,
    required this.itemCount,
    this.thumbnailCount = 0,
    this.coverMediaId,
  });

  final String id;
  final String spaceId;
  final String name;
  final String path;
  final bool isEnabled;
  final bool autoScan;
  final String? lastScannedAt;
  final ScanStatus scanStatus;
  final int itemCount;
  final int thumbnailCount;
  final String? coverMediaId;

  factory LibraryRecord.fromJson(Map<String, dynamic> json) {
    return LibraryRecord(
      id: json['id'] as String,
      spaceId: json['spaceId'] as String,
      name: json['name'] as String,
      path: json['path'] as String,
      isEnabled: json['isEnabled'] as bool? ?? true,
      autoScan: json['autoScan'] as bool? ?? false,
      lastScannedAt: json['lastScannedAt'] as String?,
      scanStatus: ScanStatus.fromValue(json['scanStatus'] as String?),
      itemCount: (json['itemCount'] as num?)?.toInt() ?? 0,
      thumbnailCount: (json['thumbnailCount'] as num?)?.toInt() ?? 0,
      coverMediaId: json['coverMediaId'] as String?,
    );
  }
}

class FilesystemDirectoryEntry {
  const FilesystemDirectoryEntry({
    required this.name,
    required this.path,
  });

  final String name;
  final String path;

  factory FilesystemDirectoryEntry.fromJson(Map<String, dynamic> json) {
    return FilesystemDirectoryEntry(
      name: json['name'] as String? ?? '',
      path: json['path'] as String? ?? '',
    );
  }
}

class FilesystemShortcut {
  const FilesystemShortcut({
    required this.label,
    required this.path,
  });

  final String label;
  final String path;

  factory FilesystemShortcut.fromJson(Map<String, dynamic> json) {
    return FilesystemShortcut(
      label: json['label'] as String? ?? '',
      path: json['path'] as String? ?? '',
    );
  }
}

class BrowseFilesystemBreadcrumb {
  const BrowseFilesystemBreadcrumb({
    required this.name,
    required this.path,
  });

  final String name;
  final String path;

  factory BrowseFilesystemBreadcrumb.fromJson(Map<String, dynamic> json) {
    return BrowseFilesystemBreadcrumb(
      name: json['name'] as String? ?? '',
      path: json['path'] as String? ?? '',
    );
  }
}

class BrowseFilesystemResponse {
  const BrowseFilesystemResponse({
    required this.currentPath,
    this.parentPath,
    this.breadcrumbs = const [],
    this.shortcuts = const [],
    this.directories = const [],
  });

  final String currentPath;
  final String? parentPath;
  final List<BrowseFilesystemBreadcrumb> breadcrumbs;
  final List<FilesystemShortcut> shortcuts;
  final List<FilesystemDirectoryEntry> directories;

  factory BrowseFilesystemResponse.fromJson(Map<String, dynamic> json) {
    return BrowseFilesystemResponse(
      currentPath: json['currentPath'] as String? ?? '',
      parentPath: json['parentPath'] as String?,
      breadcrumbs: (json['breadcrumbs'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(BrowseFilesystemBreadcrumb.fromJson)
          .toList(),
      shortcuts: (json['shortcuts'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FilesystemShortcut.fromJson)
          .toList(),
      directories: (json['directories'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(FilesystemDirectoryEntry.fromJson)
          .toList(),
    );
  }
}
