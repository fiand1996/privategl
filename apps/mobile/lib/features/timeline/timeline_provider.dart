import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/utils/timeline_group_utils.dart';
import '../spaces/space_provider.dart';

class TimelineState {
  const TimelineState({
    this.groups = const [],
    this.nextCursor,
    this.hasMore = false,
    this.totalItems = 0,
    this.loading = false,
    this.loadingMore = false,
    this.favoriteOnly = false,
    this.videoOnly = false,
    this.minRating,
    this.error,
  });

  final List<MediaTimelineGroup> groups;
  final String? nextCursor;
  final bool hasMore;
  final int totalItems;
  final bool loading;
  final bool loadingMore;
  final bool favoriteOnly;
  final bool videoOnly;
  final int? minRating;
  final String? error;

  bool get hasActiveFilters => favoriteOnly || videoOnly || minRating != null;

  List<MediaItemRecord> get allItems =>
      groups.expand((g) => g.items).toList(growable: false);

  TimelineState copyWith({
    List<MediaTimelineGroup>? groups,
    String? nextCursor,
    bool clearCursor = false,
    bool? hasMore,
    int? totalItems,
    bool? loading,
    bool? loadingMore,
    bool? favoriteOnly,
    bool? videoOnly,
    int? minRating,
    bool clearMinRating = false,
    String? error,
    bool clearError = false,
  }) {
    return TimelineState(
      groups: groups ?? this.groups,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      hasMore: hasMore ?? this.hasMore,
      totalItems: totalItems ?? this.totalItems,
      loading: loading ?? this.loading,
      loadingMore: loadingMore ?? this.loadingMore,
      favoriteOnly: favoriteOnly ?? this.favoriteOnly,
      videoOnly: videoOnly ?? this.videoOnly,
      minRating: clearMinRating ? null : (minRating ?? this.minRating),
      error: clearError ? null : (error ?? this.error),
    );
  }
}

final timelineProvider = NotifierProvider<TimelineNotifier, TimelineState>(
  TimelineNotifier.new,
);

class TimelineNotifier extends Notifier<TimelineState> {
  String? _loadedSpaceId;
  int _loadSeq = 0;
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _sseReloadTimer;
  Timer? _ssePatchTimer;
  final Set<String> _pendingPatchIds = {};

  @override
  TimelineState build() {
    _sseSub?.cancel();
    _sseSub = ref.read(sseProvider.notifier).events.listen(_handleSseEvent);
    ref.onDispose(() {
      _sseSub?.cancel();
      _sseSub = null;
      _sseReloadTimer?.cancel();
      _ssePatchTimer?.cancel();
      _pendingPatchIds.clear();
    });

    ref.listen<SpaceState>(spaceProvider, (prev, next) {
      final spaceId = next.activeSpace?.id;
      if (spaceId != null && spaceId != _loadedSpaceId) {
        _loadedSpaceId = spaceId;
        _loadSeq++;
        ref.read(apiClientProvider).setActiveSpaceId(spaceId);
        state = const TimelineState(loading: true);
        Future.microtask(() => loadInitial());
      } else if (spaceId == null && !next.loading) {
        _loadedSpaceId = null;
        _loadSeq++;
        state = const TimelineState();
      }
    });

    final spaceState = ref.read(spaceProvider);
    final initialSpace = spaceState.activeSpace?.id;
    if (initialSpace != null) {
      _loadedSpaceId = initialSpace;
      Future.microtask(() => loadInitial());
      return const TimelineState(loading: true);
    }
    if (spaceState.loading) {
      return const TimelineState(loading: true);
    }
    return const TimelineState();
  }

  Future<void> clearFilters() async {
    if (!state.hasActiveFilters) return;
    state = state.copyWith(
      favoriteOnly: false,
      videoOnly: false,
      clearMinRating: true,
      clearCursor: true,
    );
    await loadInitial();
  }

  Future<void> toggleFavoriteFilter() async {
    state = state.copyWith(
      favoriteOnly: !state.favoriteOnly,
      clearCursor: true,
    );
    await loadInitial();
  }

  Future<void> toggleVideoFilter() async {
    state = state.copyWith(
      videoOnly: !state.videoOnly,
      clearCursor: true,
    );
    await loadInitial();
  }

  Future<void> setMinRatingFilter(int? rating) async {
    if (rating == state.minRating) return;
    state = state.copyWith(
      minRating: rating,
      clearMinRating: rating == null,
      clearCursor: true,
    );
    await loadInitial();
  }

  Future<void> loadInitial({bool silent = false}) async {
    final api = ref.read(apiClientProvider);
    if (!api.hasAuth) return;
    final seq = ++_loadSeq;
    if (!silent) {
      state = state.copyWith(loading: true, clearError: true);
    }
    try {
      await api.ensureFreshSession();
      final res = await api.getTimeline(
        limit: 60,
        dateGrouping: DateGrouping.day,
        view: MediaTimelineView.library,
        favoriteOnly: state.favoriteOnly ? true : null,
        mediaType: state.videoOnly ? MediaType.video : null,
        minRating: state.minRating,
      );
      if (seq != _loadSeq) return;
      state = state.copyWith(
        groups: res.groups,
        nextCursor: res.nextCursor,
        clearCursor: res.nextCursor == null,
        hasMore: res.hasMore,
        totalItems: res.totalItems >= 0 ? res.totalItems : state.totalItems,
        loading: false,
        loadingMore: false,
        clearError: true,
      );
    } catch (e) {
      if (seq != _loadSeq) return;
      state = state.copyWith(loading: false, error: e.toString());
    }
  }

  Future<void> loadMore() async {
    if (state.loadingMore || !state.hasMore || state.nextCursor == null) return;
    final api = ref.read(apiClientProvider);
    final seq = _loadSeq;
    state = state.copyWith(loadingMore: true, clearError: true);
    try {
      final res = await api.getTimeline(
        cursor: state.nextCursor,
        limit: 60,
        dateGrouping: DateGrouping.day,
        view: MediaTimelineView.library,
        favoriteOnly: state.favoriteOnly ? true : null,
        mediaType: state.videoOnly ? MediaType.video : null,
        minRating: state.minRating,
      );
      if (seq != _loadSeq) return;
      final merged = mergeTimelineGroups(state.groups, res.groups);
      state = state.copyWith(
        groups: merged,
        nextCursor: res.nextCursor,
        clearCursor: res.nextCursor == null,
        hasMore: res.hasMore,
        totalItems: res.totalItems >= 0 ? res.totalItems : state.totalItems,
        loadingMore: false,
      );
    } catch (e) {
      if (seq != _loadSeq) return;
      state = state.copyWith(loadingMore: false, error: e.toString());
    }
  }

  void patchItem(MediaItemRecord updated) {
    final shouldRemove = updated.isArchived ||
        updated.isTrashed ||
        (state.favoriteOnly && !updated.isFavorite) ||
        (state.minRating != null && updated.rating < state.minRating!);
    final nextGroups = patchTimelineGroups(
      state.groups,
      updated,
      shouldRemove: (_) => shouldRemove,
    );
    state = state.copyWith(
      groups: nextGroups,
      totalItems: shouldRemove && state.totalItems > 0
          ? state.totalItems - 1
          : state.totalItems,
    );
  }

  void removeItem(String id) {
    final nextGroups = removeTimelineItemFromGroups(state.groups, id);
    state = state.copyWith(
      groups: nextGroups,
      totalItems: state.totalItems > 0 ? state.totalItems - 1 : 0,
    );
  }

  void _handleSseEvent(SseEvent evt) {
    final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
    if (evt.spaceId != null &&
        activeSpaceId != null &&
        evt.spaceId != activeSpaceId) {
      return;
    }

    switch (evt.event) {
      case SseEventType.scanCompleted:
      case SseEventType.mediaScanned:
        _scheduleSseReload();
      case SseEventType.mediaDeleted:
        final ids = evt.mediaIds;
        if (ids.isEmpty) {
          _scheduleSseReload();
          return;
        }
        final loadedIds = state.allItems.map((m) => m.id).toSet();
        for (final id in ids) {
          if (loadedIds.contains(id)) removeItem(id);
        }
      case SseEventType.mediaUpdated:
        final ids = evt.mediaIds;
        final reasons = evt.reasons;
        if (ids.isEmpty || reasons.contains('taken_at')) {
          _scheduleSseReload();
          return;
        }
        final loadedIds = state.allItems.map((m) => m.id).toSet();
        final matching = ids.where(loadedIds.contains).toList();
        final mayEnterView =
            reasons.contains('archive') || reasons.contains('trash');
        if (matching.isEmpty) {
          if (mayEnterView) _scheduleSseReload();
          return;
        }
        if (matching.length > 20) {
          _scheduleSseReload();
          return;
        }
        _pendingPatchIds.addAll(matching);
        _ssePatchTimer?.cancel();
        _ssePatchTimer =
            Timer(const Duration(milliseconds: 180), _flushPatchIds);
      default:
        break;
    }
  }

  void _scheduleSseReload() {
    _sseReloadTimer?.cancel();
    _sseReloadTimer = Timer(
      const Duration(milliseconds: 300),
      () => loadInitial(silent: true),
    );
  }

  Future<void> _flushPatchIds() async {
    final ids = _pendingPatchIds.toList();
    _pendingPatchIds.clear();
    if (ids.isEmpty) return;

    final api = ref.read(apiClientProvider);
    if (!api.hasAuth) return;

    final fetched = await Future.wait(
      ids.map((id) async {
        try {
          return await api.getMediaById(id);
        } catch (_) {
          return null;
        }
      }),
    );
    for (final item in fetched) {
      if (item != null) patchItem(item);
    }
  }
}
