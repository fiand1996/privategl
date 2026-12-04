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
