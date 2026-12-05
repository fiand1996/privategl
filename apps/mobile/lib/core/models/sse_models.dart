import 'dart:convert';

import 'enums.dart';

enum SseEventType {
  ping('ping'),
  systemNotice('system_notice'),
  userUpdated('user_updated'),
  userDeleted('user_deleted'),
  mediaScanned('media_scanned'),
  scanProgress('scan_progress'),
  scanCompleted('scan_completed'),
  scanFailed('scan_failed'),
  mediaUpdated('media_updated'),
  mediaDeleted('media_deleted'),
  albumUpdated('album_updated'),
  tagUpdated('tag_updated'),
  peopleUpdated('people_updated'),
  mlUpdated('ml_updated'),
  unknown('unknown');

  const SseEventType(this.value);
  final String value;

  static SseEventType fromValue(String? raw) {
    return SseEventType.values.firstWhere(
      (e) => e.value == raw,
      orElse: () => SseEventType.unknown,
    );
  }
}

class SseEvent {
  const SseEvent({
    this.id,
    required this.event,
    required this.data,
    this.timestamp,
  });

  final String? id;
  final SseEventType event;
  final Map<String, dynamic> data;
  final String? timestamp;

  String? get spaceId {
    final v = data['spaceId'];
    return v is String && v.isNotEmpty ? v : null;
  }

  List<String> get mediaIds {
    final rawList = data['mediaIds'];
    if (rawList is List) {
      return rawList.whereType<String>().where((e) => e.isNotEmpty).toList();
    }
    final single = data['id'];
    if (single is String && single.isNotEmpty) {
      return [single];
    }
    return const [];
  }

  List<String> get reasons {
    final raw = data['reasons'];
    if (raw is List) {
      return raw.whereType<String>().toList();
    }
    return const [];
  }
}

class ScanProgressSnapshot {
  const ScanProgressSnapshot({
    required this.libraryId,
    required this.libraryName,
    this.spaceId,
    required this.status,
    this.filesScanned = 0,
    this.newItemsIndexed = 0,
    this.updatedItems = 0,
    this.isFinished = false,
    this.error,
  });

  final String libraryId;
  final String libraryName;
  final String? spaceId;
  final ScanStatus status;
  final int filesScanned;
  final int newItemsIndexed;
  final int updatedItems;
  final bool isFinished;
  final String? error;

  factory ScanProgressSnapshot.fromJson(Map<String, dynamic> json) {
    return ScanProgressSnapshot(
      libraryId: json['libraryId'] as String? ?? '',
      libraryName: json['libraryName'] as String? ?? 'Library',
      spaceId: json['spaceId'] as String?,
      status: ScanStatus.fromValue(json['status'] as String?),
      filesScanned: (json['filesScanned'] as num?)?.toInt() ?? 0,
      newItemsIndexed: (json['newItemsIndexed'] as num?)?.toInt() ?? 0,
      updatedItems: (json['updatedItems'] as num?)?.toInt() ?? 0,
      isFinished: json['isFinished'] as bool? ?? false,
      error: json['error'] as String?,
    );
  }
}

/// Stateful parser for standard SSE text/event-stream frames (`id:`, `event:`,
/// `data:`, separated by blank lines).
class SseFrameParser {
  String? _eventId;
  String? _eventName;
  final List<String> _dataLines = [];

  SseEvent? addLine(String rawLine) {
    final line = rawLine.endsWith('\r')
        ? rawLine.substring(0, rawLine.length - 1)
        : rawLine;

    if (line.isEmpty) {
      return _flush();
    }

    if (line.startsWith(':')) {
      return null;
    }

    final colonIdx = line.indexOf(':');
    final field = colonIdx == -1 ? line : line.substring(0, colonIdx);
    var value = colonIdx == -1 ? '' : line.substring(colonIdx + 1);
    if (value.startsWith(' ')) {
      value = value.substring(1);
    }

    switch (field) {
      case 'id':
        _eventId = value;
      case 'event':
        _eventName = value;
      case 'data':
        _dataLines.add(value);
    }
    return null;
  }

  SseEvent? _flush() {
    final id = _eventId;
    final eventName = _eventName;
    final joinedData = _dataLines.join('\n');
    _eventId = null;
    _eventName = null;
    _dataLines.clear();

    if (joinedData.isEmpty) return null;

    try {
      final decoded = jsonDecode(joinedData);
      if (decoded is! Map<String, dynamic>) return null;

      // API wraps SSE payloads in `{ id, event, data, timestamp }`.
      final envelopeEvent = decoded['event'] as String?;
      final resolvedType = SseEventType.fromValue(eventName ?? envelopeEvent);
      final innerData = decoded['data'] is Map<String, dynamic>
          ? decoded['data'] as Map<String, dynamic>
          : decoded;

      return SseEvent(
        id: id ?? (decoded['id'] as String?),
        event: resolvedType,
        data: innerData,
        timestamp: decoded['timestamp'] as String?,
      );
    } catch (_) {
      return null;
    }
  }
}
