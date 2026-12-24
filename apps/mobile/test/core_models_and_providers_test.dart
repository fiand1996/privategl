import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:privategl/core/models/auth_models.dart';
import 'package:privategl/core/models/enums.dart';
import 'package:privategl/core/models/explore_models.dart';
import 'package:privategl/core/models/media_models.dart';
import 'package:privategl/core/models/search_models.dart';
import 'package:privategl/core/models/space_models.dart';
import 'package:privategl/core/network/api_client.dart';
import 'package:privategl/core/providers.dart';
import 'package:privategl/core/storage/secure_store.dart';
import 'package:privategl/core/theme/app_tokens.dart';
import 'package:privategl/features/auth/auth_provider.dart';
import 'package:privategl/features/explore/explore_provider.dart';
import 'package:privategl/features/spaces/space_provider.dart';
import 'package:privategl/features/timeline/timeline_provider.dart';

class _InMemoryStorage extends SecureTokenStorage {
  String? activeSpaceId;

  @override
  Future<void> saveActiveSpaceId(String? spaceId) async {
    activeSpaceId = spaceId;
  }
}

class _AuthenticatedAuthNotifier extends AuthNotifier {
  @override
  AuthState build() {
    return const AuthState(
      phase: AuthPhase.authenticated,
      user: AuthUser(
        id: 'u_test',
        username: 'tester',
        role: UserRole.admin,
        status: UserStatus.active,
      ),
    );
  }
}

MediaItemRecord _makeMedia(
  String id, {
  String filename = 'photo.jpg',
  bool isFavorite = false,
  int rating = 0,
  bool isArchived = false,
  String? trashedAt,
}) {
  return MediaItemRecord(
    id: id,
    libraryId: 'lib_1',
    filename: filename,
    mediaType: MediaType.photo,
    mimeType: 'image/jpeg',
    sizeBytes: 2048,
    width: 1200,
    height: 800,
    aspectRatio: 1.5,
    fileCreatedAt: '2026-12-20T10:00:00.000Z',
    isFavorite: isFavorite,
    rating: rating,
    hasThumbnail: true,
    isAnimated: false,
    isSphere360: false,
    isArchived: isArchived,
    trashedAt: trashedAt,
    updatedAt: '2026-12-20T10:00:00.000Z',
  );
}

class _PaginatedTimelineFakeApi extends PrivateGlApiClient {
  _PaginatedTimelineFakeApi({required super.storage});

  final List<SpaceRecord> spaces = [
    SpaceRecord(
      id: 'space_a',
      name: 'Personal',
      isDefault: true,
      role: SpaceRole.owner,
      libraryCount: 1,
      memberCount: 1,
      mlConfig: SpaceMlConfig.forPreset(SpaceMlPreset.photography),
    ),
    SpaceRecord(
      id: 'space_b',
      name: 'Artwork',
      isDefault: false,
      role: SpaceRole.editor,
      libraryCount: 1,
      memberCount: 2,
      mlConfig: SpaceMlConfig.forPreset(SpaceMlPreset.illustration),
    ),
  ];

  final List<
      ({
        String? cursor,
        bool? favoriteOnly,
        MediaType? mediaType,
        int? minRating,
      })> timelineCalls = [];

  @override
  bool get hasAuth => true;

  @override
  bool get supportsSse => false;

  @override
  String? get serverUrl => 'http://localhost:3312';

  @override
  Future<bool> ensureFreshSession() async => true;

  @override
  Future<List<SpaceRecord>> listSpaces() async => spaces;

  @override
  Future<MediaTimelineResponse> getTimeline({
    String? cursor,
    int limit = 60,
    DateGrouping dateGrouping = DateGrouping.day,
    MediaTimelineView view = MediaTimelineView.library,
    String? search,
    MediaSearchType? searchType,
    bool? favoriteOnly,
    MediaType? mediaType,
    MediaTopic? topic,
    int? rating,
    int? minRating,
    String? albumId,
    String? tagId,
    String? personId,
    List<String>? personIds,
    String? dateFrom,
    String? dateTo,
    String? cameraMake,
    String? cameraModel,
    String? lensModel,
    double? focalLength,
    double? aperture,
    int? iso,
    String? locationCity,
    String? locationState,
    String? locationCountry,
    bool? hasOcr,
    String? similarToId,
    double? north,
    double? south,
    double? east,
    double? west,
  }) async {
    timelineCalls.add((
      cursor: cursor,
      favoriteOnly: favoriteOnly,
      mediaType: mediaType,
      minRating: minRating,
    ));

    if (cursor == null) {
      return MediaTimelineResponse(
        groups: [
          MediaTimelineGroup(
            dateKey: '2026-12-20',
            dateLabel: 'Dec 20, 2026',
            items: [
              _makeMedia('m_1', filename: 'a.jpg', isFavorite: true, rating: 5),
              _makeMedia('m_2', filename: 'b.jpg', isFavorite: false, rating: 3),
            ],
          ),
        ],
        nextCursor: 'cursor_page_2',
        hasMore: true,
        totalItems: 250,
      );
    }

    // Cursor-paginated API responses intentionally return totalItems: -1
    // and may overlap the boundary item m_2.
    return MediaTimelineResponse(
      groups: [
        MediaTimelineGroup(
          dateKey: '2026-12-20',
          dateLabel: 'Dec 20, 2026',
          locationLabel: 'Tokyo, Japan',
          items: [
            _makeMedia('m_2', filename: 'b.jpg', isFavorite: false, rating: 3),
            _makeMedia('m_3', filename: 'c.jpg', isFavorite: true, rating: 4),
          ],
        ),
        MediaTimelineGroup(
          dateKey: '2026-12-19',
          dateLabel: 'Dec 19, 2026',
          items: [
            _makeMedia('m_4', filename: 'd.jpg', isFavorite: false, rating: 1),
          ],
        ),
      ],
      nextCursor: null,
      hasMore: false,
      totalItems: -1,
    );
  }
}

void main() {
  group('Granular Explore, ml-lite & Appearance Models', () {
    test('ExploreHighlightsResponse parses ratingDistribution, fiveStarCount, OCR, and topics', () {
      final res = ExploreHighlightsResponse.fromJson({
        'totalPhotos': 120,
        'totalVideos': 15,
        'totalFavorites': 18,
        'totalWithOcr': 9,
        'favoriteCoverId': 'm_fav',
        'topRatedCoverId': 'm_top',
        'videoCoverId': 'm_vid',
        'totalAlbums': 6,
        'ratingDistribution': [
          {'rating': 4, 'count': 11},
          {'rating': 5, 'count': 7},
        ],
        'topics': [
          {
            'id': 'panoramas',
            'title': 'Panoramas',
            'description': 'Wide shots',
            'count': 4,
          },
        ],
        'geotaggedPendingPlacesCount': 3,
      });

      expect(res.totalPhotos, 120);
      expect(res.totalVideos, 15);
      expect(res.totalWithOcr, 9);
      expect(res.fiveStarCount, 7);
      expect(res.topics.length, 1);
      expect(res.topics.first.id, MediaTopic.panoramas);
      expect(res.geotaggedPendingPlacesCount, 3);
    });

    test('MlEngineStatusResponse resolves ml-lite fallback availability and enabled-only totalPending', () {
      final liteActive = MlEngineStatusResponse.fromJson({
        'enabled': true,
        'online': false,
        'textFallback': {
          'configured': true,
          'online': true,
          'active': true,
          'device': 'cpu',
          'compatibleWithSpace': true,
        },
        'spaceStats': {
          'semanticEnabledInSpace': true,
          'pendingCount': 12,
          'facesEnabledInSpace': false,
          'facesPendingCount': 99,
          'ocrEnabledInSpace': true,
          'ocrPendingCount': 5,
          'illustrationTaggerEnabledInSpace': false,
          'illustrationPendingCount': 40,
          'autoTagsEnabledInSpace': true,
          'autoTagsPendingCount': 3,
        },
      });

      expect(liteActive.online, isFalse);
      expect(liteActive.textFallback?.active, isTrue);
      expect(liteActive.semanticSearchAvailable, isTrue);
      // Only enabled modules (12 + 5 + 3 = 20) count toward totalPending.
      expect(liteActive.spaceStats.totalPending, 20);

      final liteInactive = MlEngineStatusResponse.fromJson({
        'enabled': true,
        'online': false,
        'textFallback': {
          'configured': true,
          'online': true,
          'active': false,
          'compatibleWithSpace': false,
        },
      });

      expect(liteInactive.semanticSearchAvailable, isFalse);
      expect(liteInactive.textFallback?.compatibleWithSpace, isFalse);
    });

    test('TagSuggestionsResponse parses candidates and falls back cleanly on missing fields', () {
      final parsed = TagSuggestionsResponse.fromJson({
        'tagId': 't_sunset',
        'tagName': 'sunset',
        'positiveExampleCount': 5,
        'rejectedExampleCount': 2,
        'minExamplesRequired': 3,
        'items': [
          {
            'score': 0.875,
            'media': {
              'id': 'm_9',
              'libraryId': 'lib_1',
              'filename': 'sky.jpg',
              'mediaType': 'photo',
              'mimeType': 'image/jpeg',
              'sizeBytes': 4096,
              'fileCreatedAt': '2026-12-20T00:00:00.000Z',
              'hasThumbnail': true,
              'updatedAt': '2026-12-20T00:00:00.000Z',
            },
          },
        ],
      });

      expect(parsed.tagId, 't_sunset');
      expect(parsed.positiveExampleCount, 5);
      expect(parsed.rejectedExampleCount, 2);
      expect(parsed.items.length, 1);
      expect(parsed.items.first.media.id, 'm_9');
      expect(parsed.items.first.score, 0.875);

      final emptyFallback = TagSuggestionsResponse.fromJson(const {});
      expect(emptyFallback.minExamplesRequired, 3);
      expect(emptyFallback.items, isEmpty);
    });

    test('AppearanceSettingsModel validates customAccent hex and AppPalette ensures readable contrast', () {
      final valid = AppearanceSettingsModel.fromJson({
        'theme': 'light',
        'accent': 'custom',
        'customAccent': '#Ab12Ef',
        'density': 'compact',
      });
      final sameLower = valid.copyWith(customAccent: '#ab12ef');
      expect(valid, equals(sameLower));
      expect(valid.hashCode, sameLower.hashCode);

      final invalidHex = AppearanceSettingsModel.fromJson({
        'customAccent': 'not-a-hex',
      });
      expect(invalidHex.customAccent, AppearanceSettingsModel.defaults.customAccent);

      // Light accents get dark foreground; dark accents get light foreground
      expect(
        AppPalette.foregroundForAccent(const Color(0xFFFCD34D)).computeLuminance(),
        lessThan(0.2),
      );
      expect(
        AppPalette.foregroundForAccent(const Color(0xFF4250AF)).computeLuminance(),
        greaterThan(0.8),
      );
    });
  });

  group('TimelineNotifier cursor pagination & eviction guards', () {
    test('loadMore preserves page-1 totalItems when cursor page returns totalItems: -1 and deduplicates boundary items', () async {
      final storage = _InMemoryStorage();
      final api = _PaginatedTimelineFakeApi(storage: storage);
      final container = ProviderContainer(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
        ],
      );
      addTearDown(container.dispose);

      // Kick off space & timeline bootstrap
      container.read(spaceProvider);
      container.read(timelineProvider);
      await Future<void>.delayed(const Duration(milliseconds: 20));

      final page1 = container.read(timelineProvider);
      expect(page1.totalItems, 250);
      expect(page1.hasMore, isTrue);
      expect(page1.nextCursor, 'cursor_page_2');
      expect(page1.allItems.map((m) => m.id), ['m_1', 'm_2']);

      // Load page 2 (returns totalItems: -1 and overlapping m_2)
      await container.read(timelineProvider.notifier).loadMore();

      final page2 = container.read(timelineProvider);
      expect(
        page2.totalItems,
        250,
        reason: 'Cursor pages returning totalItems: -1 must never overwrite page-1 totalItems',
      );
      expect(page2.hasMore, isFalse);
      expect(page2.nextCursor, isNull);
      expect(page2.allItems.map((m) => m.id), ['m_1', 'm_2', 'm_3', 'm_4']);
      expect(page2.groups.first.locationLabel, 'Tokyo, Japan');

      // Archiving an item via patchItem evicts it from timeline and decrements totalItems
      container.read(timelineProvider.notifier).patchItem(
            _makeMedia('m_4', filename: 'd.jpg', isArchived: true),
          );
      final afterArchive = container.read(timelineProvider);
      expect(afterArchive.allItems.map((m) => m.id), ['m_1', 'm_2', 'm_3']);
      expect(afterArchive.groups.length, 1, reason: 'Empty date group 2026-12-19 must be pruned');
      expect(afterArchive.totalItems, 249);

      // Toggling favorite filter clears cursor and passes favoriteOnly: true
      await container.read(timelineProvider.notifier).toggleFavoriteFilter();
      expect(api.timelineCalls.last.cursor, isNull);
      expect(api.timelineCalls.last.favoriteOnly, isTrue);

      // Un-favoriting while favoriteOnly is active evicts item immediately
      container.read(timelineProvider.notifier).patchItem(
            _makeMedia('m_1', filename: 'a.jpg', isFavorite: false, rating: 5),
          );
      expect(
        container.read(timelineProvider).allItems.any((m) => m.id == 'm_1'),
        isFalse,
      );

      await container.read(timelineProvider.notifier).clearFilters();
      expect(container.read(timelineProvider).hasActiveFilters, isFalse);
      expect(api.timelineCalls.last.favoriteOnly, isNull);
    });
  });

  group('ExploreSessionNotifier Space isolation', () {
    test('stores granular sections per Space and resets cleanly when switching active Space', () async {
      final storage = _InMemoryStorage();
      final api = _PaginatedTimelineFakeApi(storage: storage);
      final container = ProviderContainer(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
        ],
      );
      addTearDown(container.dispose);

      container.read(spaceProvider);
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(container.read(spaceProvider).activeSpace?.id, 'space_a');

      final exploreNotifier = container.read(exploreSessionProvider.notifier);
      exploreNotifier.updateForSpace(
        'space_a',
        (cur) => cur.copyWith(
          highlights: const ExploreHighlightsResponse(
            totalPhotos: 42,
            totalVideos: 3,
            totalFavorites: 5,
            totalAlbums: 2,
            topics: [],
          ),
          duplicates: const ExploreDuplicatesSummaryResponse(
            duplicateGroupsCount: 2,
            duplicateReclaimableBytes: 102400,
          ),
        ),
      );

      final cachedA = container.read(exploreSessionProvider);
      expect(cachedA.spaceId, 'space_a');
      expect(cachedA.hasAnyData, isTrue);
      expect(cachedA.highlights?.totalPhotos, 42);
      expect(cachedA.duplicates?.duplicateGroupsCount, 2);

      // Switch to space_b -> Explore session must clear immediately (zero cross-Space leak)
      await container.read(spaceProvider.notifier).selectSpace(api.spaces[1]);
      final afterSwitch = container.read(exploreSessionProvider);
      expect(afterSwitch.spaceId, 'space_b');
      expect(afterSwitch.hasAnyData, isFalse);
      expect(afterSwitch.highlights, isNull);
      expect(afterSwitch.duplicates, isNull);
    });
  });
}
