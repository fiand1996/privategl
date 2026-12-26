import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/search_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/utils/timeline_group_utils.dart';
import '../spaces/space_provider.dart';
import 'search_filter_state.dart';

class SearchSessionState {
  const SearchSessionState({
    this.spaceId,
    this.filters = const SearchFilterState(),
    this.groups = const [],
    this.totalItems = 0,
    this.nextCursor,
    this.hasMore = false,
    this.scrollOffset = 0,
    this.dirty = false,
    this.highlights,
    this.places = const [],
    this.people = const [],
    this.gearOptions = const MediaGearFilterOptionsResponse(),
    this.locationOptions = const MediaLocationFilterOptionsResponse(),
    this.mlStatus,
    this.hasMetadata = false,
  });

  final String? spaceId;
  final SearchFilterState filters;
  final List<MediaTimelineGroup> groups;
  final int totalItems;
  final String? nextCursor;
  final bool hasMore;
  final double scrollOffset;
  final bool dirty;

  final ExploreHighlightsResponse? highlights;
  final List<PlaceSummary> places;
  final List<PersonSummaryRecord> people;
  final MediaGearFilterOptionsResponse gearOptions;
  final MediaLocationFilterOptionsResponse locationOptions;
  final MlEngineStatusResponse? mlStatus;
  final bool hasMetadata;

  SearchSessionState copyWith({
    String? spaceId,
    SearchFilterState? filters,
    List<MediaTimelineGroup>? groups,
    int? totalItems,
    String? nextCursor,
    bool clearCursor = false,
    bool? hasMore,
    double? scrollOffset,
    bool? dirty,
    ExploreHighlightsResponse? highlights,
    List<PlaceSummary>? places,
    List<PersonSummaryRecord>? people,
    MediaGearFilterOptionsResponse? gearOptions,
    MediaLocationFilterOptionsResponse? locationOptions,
    MlEngineStatusResponse? mlStatus,
    bool? hasMetadata,
  }) {
    return SearchSessionState(
      spaceId: spaceId ?? this.spaceId,
      filters: filters ?? this.filters,
      groups: groups ?? this.groups,
      totalItems: totalItems ?? this.totalItems,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      hasMore: hasMore ?? this.hasMore,
      scrollOffset: scrollOffset ?? this.scrollOffset,
      dirty: dirty ?? this.dirty,
      highlights: highlights ?? this.highlights,
      places: places ?? this.places,
      people: people ?? this.people,
      gearOptions: gearOptions ?? this.gearOptions,
      locationOptions: locationOptions ?? this.locationOptions,
      mlStatus: mlStatus ?? this.mlStatus,
      hasMetadata: hasMetadata ?? this.hasMetadata,
    );
  }
}

final searchSessionProvider =
    NotifierProvider<SearchSessionNotifier, SearchSessionState>(
  SearchSessionNotifier.new,
);

/// Preserves the last general Search filters, loaded timeline groups,
/// metadata, and scroll offset within the active Space so closing and
/// returning to Search restores immediately while staying synced via SSE.
class SearchSessionNotifier extends Notifier<SearchSessionState> {
  StreamSubscription<SseEvent>? _sseSub;

  @override
  SearchSessionState build() {
    final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
    _sseSub?.cancel();
    _sseSub = ref.read(sseProvider.notifier).events.listen(_onSseEvent);

    ref.listen<SpaceState>(spaceProvider, (prev, next) {
      final nextId = next.activeSpace?.id;
      if (nextId != state.spaceId) {
        state = SearchSessionState(spaceId: nextId);
      }
    });

    ref.onDispose(() {
      _sseSub?.cancel();
      _sseSub = null;
    });

    return SearchSessionState(spaceId: activeSpaceId);
  }

  void _onSseEvent(SseEvent evt) {
    final spaceId = state.spaceId;
    if (evt.spaceId != null && spaceId != null && evt.spaceId != spaceId) {
      return;
    }

    switch (evt.event) {
      case SseEventType.mediaDeleted:
        if (evt.mediaIds.isEmpty) return;
        var nextGroups = state.groups;
        var removedCount = 0;
        for (final id in evt.mediaIds) {
          final before = nextGroups.fold<int>(0, (s, g) => s + g.items.length);
          nextGroups = removeTimelineItemFromGroups(nextGroups, id);
          final after = nextGroups.fold<int>(0, (s, g) => s + g.items.length);
          if (after < before) removedCount += (before - after);
        }
        state = state.copyWith(
          groups: nextGroups,
          totalItems: (state.totalItems - removedCount).clamp(0, 1 << 30),
          dirty: true,
        );
      case SseEventType.mediaUpdated:
      case SseEventType.scanCompleted:
      case SseEventType.tagUpdated:
      case SseEventType.peopleUpdated:
        state = state.copyWith(dirty: true);
      default:
        break;
    }
  }

  void saveMetadata({
    required String? spaceId,
    required ExploreHighlightsResponse highlights,
    required List<PlaceSummary> places,
    required List<PersonSummaryRecord> people,
    required MediaGearFilterOptionsResponse gearOptions,
    required MediaLocationFilterOptionsResponse locationOptions,
    required MlEngineStatusResponse? mlStatus,
  }) {
    state = state.copyWith(
      spaceId: spaceId,
      highlights: highlights,
      places: places,
      people: people,
      gearOptions: gearOptions,
      locationOptions: locationOptions,
      mlStatus: mlStatus,
      hasMetadata: true,
    );
  }

  void saveResults({
    required String? spaceId,
    required SearchFilterState filters,
    required List<MediaTimelineGroup> groups,
    required int totalItems,
    required String? nextCursor,
    required bool hasMore,
    double? scrollOffset,
  }) {
    state = state.copyWith(
      spaceId: spaceId,
      filters: filters,
      groups: groups,
      totalItems: totalItems,
      nextCursor: nextCursor,
      clearCursor: nextCursor == null,
      hasMore: hasMore,
      scrollOffset: scrollOffset ?? state.scrollOffset,
      dirty: false,
    );
  }

  void saveScrollOffset(double offset) {
    if ((offset - state.scrollOffset).abs() < 1) return;
    state = state.copyWith(scrollOffset: offset);
  }

  void clearCriteria() {
    state = state.copyWith(
      filters: const SearchFilterState(),
      groups: const [],
      totalItems: 0,
      clearCursor: true,
      hasMore: false,
      scrollOffset: 0,
      dirty: false,
    );
  }
}
