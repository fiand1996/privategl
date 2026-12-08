import 'dart:async';
import 'dart:collection';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/models/folder_models.dart';
import '../../core/models/library_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../spaces/space_provider.dart';

class FolderCacheEntry {
  const FolderCacheEntry({
    required this.libraryId,
    required this.path,
    required this.breadcrumbs,
    required this.folders,
    required this.media,
    this.totalMedia,
    required this.nextCursor,
    required this.hasMore,
    this.scrollOffset = 0,
    this.dirty = false,
  });

  final String libraryId;
  final String path;
  final List<FolderBreadcrumb> breadcrumbs;
  final List<FolderEntryRecord> folders;
  final List<MediaItemRecord> media;
  final int? totalMedia;
  final String? nextCursor;
  final bool hasMore;
  final double scrollOffset;
  final bool dirty;

  FolderCacheEntry copyWith({
    List<FolderBreadcrumb>? breadcrumbs,
    List<FolderEntryRecord>? folders,
    List<MediaItemRecord>? media,
    int? totalMedia,
    String? nextCursor,
    bool clearCursor = false,
    bool? hasMore,
    double? scrollOffset,
    bool? dirty,
  }) {
    return FolderCacheEntry(
      libraryId: libraryId,
      path: path,
      breadcrumbs: breadcrumbs ?? this.breadcrumbs,
      folders: folders ?? this.folders,
      media: media ?? this.media,
      totalMedia: totalMedia ?? this.totalMedia,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      hasMore: hasMore ?? this.hasMore,
      scrollOffset: scrollOffset ?? this.scrollOffset,
      dirty: dirty ?? this.dirty,
    );
  }
}

final folderCacheProvider = NotifierProvider<FolderCacheNotifier, int>(
  FolderCacheNotifier.new,
);

/// Bounded LRU in-memory cache for `FoldersBrowserScreen` snapshots so Back/Up
/// navigation restores folder contents and scroll position instantaneously with
/// zero unnecessary requests to the server while staying synced with local
/// mutations and SSE events.
class FolderCacheNotifier extends Notifier<int> {
  static const int maxEntries = 16;
  static const int maxMediaPerEntry = 360;

  final LinkedHashMap<String, FolderCacheEntry> _entries =
      LinkedHashMap<String, FolderCacheEntry>();
  String? _activeSpaceId;
  StreamSubscription<SseEvent>? _sseSub;
  List<LibraryRecord> _cachedLibraries = const [];
  String? _cachedLibrariesSpaceId;
  FolderSortOption preferredSort = FolderSortOption.nameAsc;
  bool preferredGridView = true;

  List<LibraryRecord> librariesForSpace(String? spaceId) =>
      _cachedLibrariesSpaceId == spaceId ? _cachedLibraries : const [];

  void saveLibraries(String? spaceId, List<LibraryRecord> libs) {
    _cachedLibrariesSpaceId = spaceId;
    _cachedLibraries = libs;
  }

  void setPreferredSort(FolderSortOption sort) {
    preferredSort = sort;
  }

  void setPreferredGridView(bool grid) {
    preferredGridView = grid;
  }

  static String buildKey({
    required String spaceId,
    required String libraryId,
    required String path,
    required FolderSortOption sort,
    String search = '',
  }) {
    return '$spaceId::$libraryId::$path::${sort.value}::${search.trim()}';
  }

  @override
  int build() {
    _activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
    _sseSub?.cancel();
    _sseSub = ref.read(sseProvider.notifier).events.listen(_onSseEvent);

    ref.listen<SpaceState>(spaceProvider, (prev, next) {
      final nextId = next.activeSpace?.id;
      if (nextId != _activeSpaceId) {
        _activeSpaceId = nextId;
        clear();
      }
    });

    ref.onDispose(() {
      _sseSub?.cancel();
      _sseSub = null;
      _entries.clear();
    });

    return 0;
  }

  void _onSseEvent(SseEvent evt) {
    final spaceId = _activeSpaceId;
    if (evt.spaceId != null && spaceId != null && evt.spaceId != spaceId) {
      return;
    }

    switch (evt.event) {
      case SseEventType.mediaDeleted:
        if (evt.mediaIds.isNotEmpty) {
          removeMediaIds(evt.mediaIds);
        }
      case SseEventType.mediaUpdated:
        final ids = evt.mediaIds.toSet();
        if (ids.isEmpty) {
          markAllDirty();
          return;
        }
        for (final key in _entries.keys.toList()) {
          final entry = _entries[key]!;
          if (entry.media.any((m) => ids.contains(m.id))) {
            _entries[key] = entry.copyWith(dirty: true);
          }
        }
      case SseEventType.scanCompleted:
      case SseEventType.mediaScanned:
        markAllDirty();
      default:
        break;
    }
  }

  FolderCacheEntry? get(String key) {
    final existing = _entries.remove(key);
    if (existing == null) return null;
    _entries[key] = existing;
    return existing;
  }

  void put(String key, FolderCacheEntry entry) {
    final cappedMedia = entry.media.length > maxMediaPerEntry
        ? entry.media.take(maxMediaPerEntry).toList(growable: false)
        : entry.media;
    final stored = entry.media.length > maxMediaPerEntry
        ? entry.copyWith(media: cappedMedia, hasMore: true)
        : entry;

    _entries.remove(key);
    _entries[key] = stored;
    while (_entries.length > maxEntries) {
      _entries.remove(_entries.keys.first);
    }
  }

  void saveScrollOffset(String key, double offset) {
    final existing = _entries[key];
    if (existing == null) return;
    _entries[key] = existing.copyWith(scrollOffset: offset);
  }

  void patchMedia(MediaItemRecord updated) {
    if (updated.isArchived || updated.isTrashed) {
      removeMediaIds([updated.id]);
      return;
    }
    for (final key in _entries.keys.toList()) {
      final entry = _entries[key]!;
      var changed = false;
      final nextMedia = entry.media.map((item) {
        if (item.id == updated.id) {
          changed = true;
          return updated;
        }
        return item;
      }).toList();
      if (changed) {
        _entries[key] = entry.copyWith(media: nextMedia);
      }
    }
  }

  void removeMediaIds(Iterable<String> ids) {
    final idSet = ids.toSet();
    if (idSet.isEmpty) return;
    for (final key in _entries.keys.toList()) {
      final entry = _entries[key]!;
      final filtered = entry.media.where((m) => !idSet.contains(m.id)).toList();
      if (filtered.length != entry.media.length) {
        _entries[key] = entry.copyWith(media: filtered, dirty: true);
      } else {
        // Folder counts / subfolder covers might have changed.
        _entries[key] = entry.copyWith(dirty: true);
      }
    }
  }

  void markLibraryDirty(String libraryId) {
    for (final key in _entries.keys.toList()) {
      final entry = _entries[key]!;
      if (entry.libraryId == libraryId) {
        _entries[key] = entry.copyWith(dirty: true);
      }
    }
  }

  void markAllDirty() {
    for (final key in _entries.keys.toList()) {
      _entries[key] = _entries[key]!.copyWith(dirty: true);
    }
  }

  void clear() {
    _entries.clear();
    _cachedLibraries = const [];
    _cachedLibrariesSpaceId = null;
  }
}
