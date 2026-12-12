import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../spaces/space_provider.dart';

class ExploreSessionState {
  const ExploreSessionState({
    this.spaceId,
    this.highlights,
    this.moments = const [],
    this.duplicates,
    this.people,
    this.places = const [],
    this.totalPlacesCount,
    this.gear = const GearStatsSummary(),
    this.topTags = const [],
    this.totalTagsCount,
  });

  final String? spaceId;
  final ExploreHighlightsResponse? highlights;
  final List<MomentCoverSummary> moments;
  final ExploreDuplicatesSummaryResponse? duplicates;
  final ExplorePeopleSummaryResponse? people;
  final List<PlaceSummary> places;
  final int? totalPlacesCount;
  final GearStatsSummary gear;
  final List<TagRecord> topTags;
  final int? totalTagsCount;

  bool get hasAnyData =>
      highlights != null ||
      moments.isNotEmpty ||
      duplicates != null ||
      people != null ||
      places.isNotEmpty ||
      topTags.isNotEmpty;

  ExploreSessionState copyWith({
    String? spaceId,
    ExploreHighlightsResponse? highlights,
    List<MomentCoverSummary>? moments,
    ExploreDuplicatesSummaryResponse? duplicates,
    ExplorePeopleSummaryResponse? people,
    List<PlaceSummary>? places,
    int? totalPlacesCount,
    GearStatsSummary? gear,
    List<TagRecord>? topTags,
    int? totalTagsCount,
  }) {
    return ExploreSessionState(
      spaceId: spaceId ?? this.spaceId,
      highlights: highlights ?? this.highlights,
      moments: moments ?? this.moments,
      duplicates: duplicates ?? this.duplicates,
      people: people ?? this.people,
      places: places ?? this.places,
      totalPlacesCount: totalPlacesCount ?? this.totalPlacesCount,
      gear: gear ?? this.gear,
      topTags: topTags ?? this.topTags,
      totalTagsCount: totalTagsCount ?? this.totalTagsCount,
    );
  }
}

final exploreSessionProvider =
    NotifierProvider<ExploreSessionNotifier, ExploreSessionState>(
  ExploreSessionNotifier.new,
);

/// Preserves loaded Explore sections per active Space so switching tabs back to
/// Explore renders instantaneously without a loading spinner while revalidating
/// in the background.
class ExploreSessionNotifier extends Notifier<ExploreSessionState> {
  @override
  ExploreSessionState build() {
    final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
    ref.listen<SpaceState>(spaceProvider, (prev, next) {
      final nextId = next.activeSpace?.id;
      if (nextId != state.spaceId) {
        state = ExploreSessionState(spaceId: nextId);
      }
    });
    return ExploreSessionState(spaceId: activeSpaceId);
  }

  void updateForSpace(
    String? spaceId,
    ExploreSessionState Function(ExploreSessionState current) updater,
  ) {
    final base = state.spaceId == spaceId
        ? state
        : ExploreSessionState(spaceId: spaceId);
    state = updater(base).copyWith(spaceId: spaceId);
  }
}
