import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:privategl_mobile/common/widgets/media_selection_bar.dart';
import 'package:privategl_mobile/common/widgets/osm_mini_map.dart';
import 'package:privategl_mobile/common/widgets/paginated_directory_view.dart';
import 'package:privategl_mobile/features/folders/widgets/folder_explorer_items.dart';
import 'package:privategl_mobile/core/models/search_models.dart';
import 'package:privategl_mobile/features/search/search_screen.dart';
import 'package:privategl_mobile/core/models/album_models.dart';
import 'package:privategl_mobile/core/models/auth_models.dart';
import 'package:privategl_mobile/core/models/enums.dart';
import 'package:privategl_mobile/core/models/explore_models.dart';
import 'package:privategl_mobile/core/models/folder_models.dart';
import 'package:privategl_mobile/core/models/library_models.dart';
import 'package:privategl_mobile/core/models/map_models.dart';
import 'package:privategl_mobile/core/models/media_models.dart';
import 'package:privategl_mobile/core/models/space_models.dart';
import 'package:privategl_mobile/core/network/api_client.dart';
import 'package:privategl_mobile/core/providers.dart';
import 'package:privategl_mobile/core/storage/secure_store.dart';
import 'package:privategl_mobile/core/theme/app_theme.dart';
import 'package:privategl_mobile/core/upload/upload_queue_service.dart';
import 'package:privategl_mobile/core/utils/timeline_group_utils.dart';
import 'package:privategl_mobile/features/auth/auth_provider.dart';
import 'package:privategl_mobile/features/map/geo_math.dart';
import 'package:privategl_mobile/features/server_setup/server_setup_screen.dart';
import 'package:privategl_mobile/features/shell/home_shell_screen.dart';
import 'package:privategl_mobile/features/timeline/timeline_provider.dart';

class _MemoryTokenStorage extends SecureTokenStorage {
  String? savedSpaceId;

  @override
  Future<void> saveActiveSpaceId(String? spaceId) async {
    savedSpaceId = spaceId;
  }
}

class _FakeApiClient extends PrivateGlApiClient {
  _FakeApiClient({
    required super.storage,
    this.spaceName = 'Personal',
    this.dateLabel = 'Dec 1, 2026',
    this.locationLabel,
    this.includeItems = true,
  });

  final String spaceName;
  final String dateLabel;
  final String? locationLabel;
  final bool includeItems;

  int listSpacesCalls = 0;
  int getTimelineCalls = 0;
  int browseFoldersCalls = 0;
  String? lastBrowsePath;
  int bulkUpdateCalls = 0;
  List<String>? lastBulkIds;
  bool? lastBulkFavorite;
  int? lastBulkRating;
  bool? lastFavoriteOnly;
  MediaType? lastMediaType;
  int? lastMinRating;

  @override
  bool get hasAuth => true;

  @override
  String buildThumbnailUrl(
    String mediaId, {
    String size = 'medium',
    String? cacheKey,
  }) =>
      'http://localhost:3312/api/v1/photos/$mediaId/thumbnail?size=$size';

  @override
  Future<List<SpaceRecord>> listSpaces() async {
    listSpacesCalls++;
    return [
      SpaceRecord(
        id: 'sp_1',
        name: spaceName,
        isDefault: true,
        role: SpaceRole.owner,
        libraryCount: 1,
        memberCount: 1,
        mlConfig: const SpaceMlConfig(
          preset: SpaceMlPreset.off,
          enableSemanticSearch: false,
          enableOcr: false,
          enableFaceDetection: false,
          enableIllustrationTagger: false,
          enableAutoTags: false,
        ),
      ),
    ];
  }

  @override
  Future<ExploreSummaryResponse> getExploreSummary() async {
    return const ExploreSummaryResponse(
      totalPhotos: 10,
      totalVideos: 2,
      totalFavorites: 3,
      ratingDistribution: [(rating: 5, count: 4)],
      totalAlbums: 1,
      topics: [],
      places: [],
      topPeople: [
        PersonSummaryRecord(id: 'p1', name: 'Vian', mediaCount: 5),
      ],
      topTags: [
        TagRecord(id: 't1', name: 'travel', mediaCount: 8),
      ],
    );
  }

  @override
  Future<MomentsListResponse> listMoments() async {
    return const MomentsListResponse(moments: [], dismissedCount: 0);
  }

  @override
  Future<AlbumsListResponse> listAlbums({
    AlbumType? type,
    int page = 1,
    int limit = 60,
    String? search,
    AlbumSortBy sortBy = AlbumSortBy.createdAt,
    SortOrder sortOrder = SortOrder.desc,
  }) async {
    return AlbumsListResponse(
      items: [
        if (type == AlbumType.smart)
          const AlbumRecord(
            id: 'alb_smart_1',
            name: 'Smart Favs',
            albumType: AlbumType.smart,
            smartQuery: {'favoriteOnly': true},
            itemCount: 3,
            updatedAt: '2026-12-01T10:00:00.000Z',
          ),
      ],
      hasNext: false,
      page: 1,
      counts: const AlbumTabCounts(directory: 4, virtual: 2, smart: 1),
    );
  }

  @override
  Future<List<LibraryRecord>> listLibraries() async => const [
        LibraryRecord(
          id: 'lib_1',
          spaceId: 'sp_1',
          name: 'Camera',
          path: '/photos',
          isEnabled: true,
          scanStatus: ScanStatus.completed,
          itemCount: 5,
        ),
      ];

  @override
  Future<void> bulkUpdateMedia({
    required List<String> ids,
    bool? isFavorite,
    bool? isArchived,
    bool? isTrashed,
    int? rating,
    List<String>? tagsToAdd,
    List<String>? tagsToRemove,
    List<String>? peopleToAdd,
    List<String>? peopleToRemove,
    String? takenAt,
  }) async {
    bulkUpdateCalls++;
    lastBulkIds = ids;
    lastBulkFavorite = isFavorite;
    lastBulkRating = rating;
  }

  @override
  Future<FolderBrowseResponse> browseFolders({
    required String libraryId,
    String? path,
    String? cursor,
    int limit = 120,
    FolderSortOption sort = FolderSortOption.nameAsc,
    String? search,
  }) async {
    browseFoldersCalls++;
    lastBrowsePath = path ?? '';
    return FolderBrowseResponse(
      libraryId: 'lib_1',
      libraryName: 'Camera',
      currentPath: '',
      breadcrumbs: const [],
      folders: const [
        FolderEntryRecord(name: 'Trips', path: 'Trips', itemCount: 5),
      ],
      media: includeItems
          ? [
              MediaItemRecord.fromJson({
                'id': 'm_folder_1',
                'libraryId': 'lib_1',
                'filename': 'beach.jpg',
                'mediaType': 'photo',
                'mimeType': 'image/jpeg',
                'sizeBytes': 2048,
                'fileCreatedAt': '2026-12-01T10:00:00.000Z',
                'hasThumbnail': false,
                'updatedAt': '2026-12-01T10:00:00.000Z',
              }),
              MediaItemRecord.fromJson({
                'id': 'm_folder_2',
                'libraryId': 'lib_1',
                'filename': 'sunset.jpg',
                'mediaType': 'photo',
                'mimeType': 'image/jpeg',
                'sizeBytes': 4096,
                'fileCreatedAt': '2026-12-01T11:00:00.000Z',
                'hasThumbnail': false,
                'updatedAt': '2026-12-01T11:00:00.000Z',
              }),
            ]
          : const [],
      totalFolders: 1,
      totalMedia: includeItems ? 2 : 0,
      hasMore: false,
    );
  }

  @override
  String buildPersonAvatarUrl(String personId, {String? cacheKey}) =>
      'http://localhost:3312/api/v1/people/$personId/avatar';

  @override
  Future<PaginatedDirectoryPage<PersonSummaryRecord>> listPeople({
    int page = 1,
    int limit = 60,
    String? search,
  }) async =>
      const PaginatedDirectoryPage(
        items: [PersonSummaryRecord(id: 'p1', name: 'Vian', mediaCount: 5)],
        hasNext: false,
      );

  @override
  Future<MediaGearFilterOptionsResponse> getGearFilterOptions({
    MediaTimelineView view = MediaTimelineView.library,
    bool favoriteOnly = false,
  }) async =>
      const MediaGearFilterOptionsResponse(
        makes: ['Fujifilm'],
        models: ['X-T5'],
        lenses: [
          'XF 23mm f/1.4 R LM WR Weather Sealed Prime Lens Extended Edition',
        ],
        combinations: [
          GearFilterCombination(
            make: 'Fujifilm',
            model: 'X-T5',
            lens:
                'XF 23mm f/1.4 R LM WR Weather Sealed Prime Lens Extended Edition',
          ),
        ],
      );

  @override
  Future<MediaLocationFilterOptionsResponse> getLocationFilterOptions() async =>
      const MediaLocationFilterOptionsResponse(
        countries: ['Indonesia'],
        states: ['DKI Jakarta'],
        cities: ['Jakarta'],
        combinations: [
          LocationFilterCombination(
            country: 'Indonesia',
            state: 'DKI Jakarta',
            city: 'Jakarta',
          ),
        ],
      );

  @override
  Future<MlEngineStatusResponse> getMlStatus() async =>
      const MlEngineStatusResponse(enabled: true, online: true);

  @override
  Future<MediaTimelineResponse> getTimeline({
    String? cursor,
    int limit = 60,
    DateGrouping dateGrouping = DateGrouping.day,
    MediaTimelineView view = MediaTimelineView.library,
    bool? favoriteOnly,
    bool? hasOcr,
    int? rating,
    int? minRating,
    MediaType? mediaType,
    String? search,
    MediaSearchType? searchType,
    String? similarToId,
    String? albumId,
    MediaTopic? topic,
    double? north,
    double? south,
    double? east,
    double? west,
    String? locationCity,
    String? locationState,
    String? locationCountry,
    String? cameraMake,
    String? cameraModel,
    String? lensModel,
    double? focalLength,
    double? aperture,
    int? iso,
    String? tagId,
    String? personId,
    List<String>? personIds,
    String? dateFrom,
    String? dateTo,
  }) async {
    getTimelineCalls++;
    lastFavoriteOnly = favoriteOnly;
    lastMediaType = mediaType;
    lastMinRating = minRating;
    return MediaTimelineResponse(
      groups: [
        MediaTimelineGroup(
          dateKey: '2026-12-01',
          dateLabel: dateLabel,
          locationLabel: locationLabel,
          items: includeItems
              ? [
                  MediaItemRecord.fromJson({
                    'id': 'm_auto_1',
                    'libraryId': 'lib_1',
                    'filename': 'photo.jpg',
                    'mediaType': 'photo',
                    'mimeType': 'image/jpeg',
                    'sizeBytes': 1024,
                    'fileCreatedAt': '2026-12-01T10:00:00.000Z',
                    'hasThumbnail': true,
                    'updatedAt': '2026-12-01T10:00:00.000Z',
                  }),
                ]
              : const [],
        ),
      ],
      hasMore: false,
      totalItems: includeItems ? 1 : 0,
    );
  }
}

class _IdleUploadQueueNotifier extends UploadQueueNotifier {
  @override
  UploadQueueState build() => const UploadQueueState();
}

class _AuthenticatedAuthNotifier extends AuthNotifier {
  @override
  AuthState build() => const AuthState(
        phase: AuthPhase.authenticated,
        serverUrl: 'http://localhost:3312',
      );
}

void main() {
  test('normalizeServerUrl strips trailing slashes and /api/v1 suffix', () {
    expect(
      PrivateGlApiClient.normalizeServerUrl('http://192.168.1.10:3312/'),
      'http://192.168.1.10:3312',
    );
    expect(
      PrivateGlApiClient.normalizeServerUrl('https://photos.example.com/api/v1/'),
      'https://photos.example.com',
    );
  });

  test('MediaItemRecord parses 360 sphere and enum fields cleanly', () {
    final item = MediaItemRecord.fromJson({
      'id': 'm1',
      'libraryId': 'lib1',
      'filename': 'theta.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 2048000,
      'width': 5376,
      'height': 2688,
      'aspectRatio': 2.0,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'isFavorite': true,
      'rating': 5,
      'hasThumbnail': true,
      'isAnimated': false,
      'isSphere360': true,
      'isArchived': false,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });

    expect(item.mediaType, MediaType.photo);
    expect(item.isSphere360, isTrue);
    expect(item.isFavorite, isTrue);
    expect(item.rating, 5);
  });

  test('MediaItemRecord distinguishes GIF from other animated images', () {
    final gifItem = MediaItemRecord.fromJson({
      'id': 'm_gif',
      'libraryId': 'lib1',
      'filename': 'loop.gif',
      'mediaType': 'photo',
      'mimeType': 'image/gif',
      'sizeBytes': 512,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'isAnimated': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });
    final animWebpItem = MediaItemRecord.fromJson({
      'id': 'm_webp',
      'libraryId': 'lib1',
      'filename': 'sticker.webp',
      'mediaType': 'photo',
      'mimeType': 'image/webp',
      'sizeBytes': 512,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'isAnimated': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });

    expect(gifItem.isGif, isTrue);
    expect(gifItem.isAnimatedImage, isTrue);
    expect(animWebpItem.isGif, isFalse);
    expect(animWebpItem.isAnimatedImage, isTrue);
  });

  test('visualCacheKey stays unchanged when favorite or rating updates', () {
    final api = PrivateGlApiClient(storage: _MemoryTokenStorage())
      ..configure(serverUrl: 'http://localhost:3312', accessToken: 'tok');
    final original = MediaItemRecord.fromJson({
      'id': 'm1',
      'libraryId': 'lib1',
      'filename': 'photo.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 4096,
      'width': 1920,
      'height': 1080,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'isFavorite': false,
      'rating': 0,
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });

    final updated = original.copyWith(
      isFavorite: true,
      rating: 5,
      updatedAt: '2026-12-04T16:00:00.000Z',
    );

    expect(updated.visualCacheKey, original.visualCacheKey);
    expect(
      api.buildFileUrl(updated.id, cacheKey: updated.visualCacheKey, maxWidth: 4096),
      api.buildFileUrl(original.id, cacheKey: original.visualCacheKey, maxWidth: 4096),
    );
  });

  test('LoginOutcome parses mobile refreshToken and 2FA challenge', () {
    final challenge = LoginOutcome.fromJson({
      'requiresTwoFactor': true,
      'challengeToken': 'chg_123',
    });
    expect(challenge.requiresTwoFactor, isTrue);
    expect(challenge.challengeToken, 'chg_123');

    final success = LoginOutcome.fromJson({
      'requiresTwoFactor': false,
      'token': 'jwt_abc',
      'refreshToken': 'ref_xyz',
      'user': {
        'id': 'u1',
        'username': 'vian',
        'role': 'admin',
        'status': 'active',
      },
    });
    expect(success.requiresTwoFactor, isFalse);
    expect(success.token, 'jwt_abc');
    expect(success.refreshToken, 'ref_xyz');
    expect(success.user?.role, UserRole.admin);
  });

  testWidgets('ServerSetupScreen renders URL input and connect button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const ServerSetupScreen(),
        ),
      ),
    );

    expect(find.text('Connect to PrivateGL'), findsOneWidget);
    expect(find.text('Verify & Continue'), findsOneWidget);
  });

  test('timeline auto-loads when authProvider is already authenticated',
      () async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);
    final container = ProviderContainer(
      overrides: [
        secureStorageProvider.overrideWithValue(storage),
        apiClientProvider.overrideWithValue(api),
        authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
      ],
    );
    addTearDown(container.dispose);

    // Initially before microtasks flush, timeline is loading.
    container.listen(timelineProvider, (_, _) {});
    expect(container.read(timelineProvider).loading, isTrue);

    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);

    final state = container.read(timelineProvider);
    expect(api.listSpacesCalls, 1);
    expect(api.getTimelineCalls, 1);
    expect(storage.savedSpaceId, 'sp_1');
    expect(state.loading, isFalse);
    expect(state.allItems.map((e) => e.id).toList(), ['m_auto_1']);
  });

  testWidgets(
      'HomeShellScreen renders long space name and timeline location without overflow',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      spaceName: 'Very Long Space Name Photography Archive Collection 2026',
      dateLabel: 'Wednesday, December 4, 2026',
      locationLabel: 'Kecamatan Kebayoran Baru, Jakarta Selatan, Indonesia',
      includeItems: false,
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const HomeShellScreen(),
        ),
      ),
    );

    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(
      find.text('Very Long Space Name Photography Archive Collection 2026'),
      findsOneWidget,
    );
    expect(
      find.text('Kecamatan Kebayoran Baru, Jakarta Selatan, Indonesia'),
      findsOneWidget,
    );

    // Photos filter pills are visible right away on Photos tab.
    expect(find.text('All Photos'), findsOneWidget);
    expect(find.text('Favorites'), findsOneWidget);
    expect(find.text('Videos'), findsOneWidget);
    expect(find.text('All Ratings'), findsOneWidget);

    await tester.tap(find.text('Favorites').first);
    await tester.pumpAndSettle();
    expect(api.lastFavoriteOnly, isTrue);

    await tester.tap(find.text('All Photos'));
    await tester.pumpAndSettle();
    expect(api.lastFavoriteOnly, isNull);

    // Switch to Explore tab and verify Web-aligned highlight cards.
    await tester.tap(find.text('Explore'));
    await tester.pumpAndSettle();
    expect(find.text('Top Rated (5 Stars)'), findsOneWidget);
    expect(find.text('Motion & Videos'), findsOneWidget);

    // AppBar has Search action button + BottomBar has 4 tabs.
    expect(find.byIcon(Icons.search), findsOneWidget);
    expect(find.text('Folders'), findsOneWidget);

    // Switch to Albums tab and verify Web-style Album tabs without clutter.
    await tester.tap(find.text('Albums'));
    await tester.pumpAndSettle();
    expect(find.text('Archive'), findsNothing);
    expect(find.text('Trash'), findsNothing);
    expect(find.text('Favorites'), findsNothing);
    expect(find.text('Dir (4)'), findsOneWidget);
    expect(find.text('Virtual (2)'), findsOneWidget);
    expect(find.text('Smart (1)'), findsOneWidget);

    // Switch to Folders tab cleanly inside bottom bar.
    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();
    expect(find.text('Trips'), findsOneWidget);
    expect(find.byIcon(Icons.create_new_folder_outlined), findsOneWidget);

    // Switch Folders view from Grid to List cleanly without overflow.
    await tester.tap(find.byIcon(Icons.view_list_outlined));
    await tester.pumpAndSettle();
    expect(find.text('Trips'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('geo_math projection roundtrips and parses map/folder models cleanly',
      () {
    final pt = latLngToWorldPixel(-6.2088, 106.8456, 10);
    final back = worldPixelToLatLng(pt.x, pt.y, 10);
    expect(back.latitude, closeTo(-6.2088, 0.001));
    expect(back.longitude, closeTo(106.8456, 0.001));

    final clusters = MapClustersResponse.fromJson({
      'totalGeotagged': 12,
      'bounds': {'north': -6.1, 'south': -6.3, 'east': 106.9, 'west': 106.7},
      'clusters': [
        {
          'clusterId': 'c1',
          'latitude': -6.2,
          'longitude': 106.8,
          'count': 5,
          'coverMediaId': 'm1',
          'mediaId': null,
          'bounds': {
            'north': -6.15,
            'south': -6.25,
            'east': 106.85,
            'west': 106.75,
          },
        },
      ],
    });
    expect(clusters.totalGeotagged, 12);
    expect(clusters.clusters.first.count, 5);

    final folders = FolderBrowseResponse.fromJson({
      'libraryId': 'lib1',
      'libraryName': 'Camera',
      'currentPath': '2026',
      'breadcrumbs': [
        {'name': '2026', 'path': '2026'},
      ],
      'folders': [
        {
          'name': 'December',
          'path': '2026/December',
          'itemCount': 14,
          'coverMediaId': 'm2',
        },
      ],
      'media': [],
      'totalFolders': 1,
      'totalMedia': 0,
      'nextCursor': null,
      'hasMore': false,
    });
    expect(folders.folders.first.name, 'December');
    expect(folders.breadcrumbs.first.path, '2026');
  });

  test('timeline_group_utils merges, patches, and prunes empty date groups',
      () {
    MediaItemRecord makeItem(String id, {bool archived = false}) =>
        MediaItemRecord.fromJson({
          'id': id,
          'libraryId': 'lib1',
          'filename': '$id.jpg',
          'mediaType': 'photo',
          'mimeType': 'image/jpeg',
          'sizeBytes': 100,
          'fileCreatedAt': '2026-12-01T10:00:00.000Z',
          'hasThumbnail': true,
          'isArchived': archived,
          'updatedAt': '2026-12-01T10:00:00.000Z',
        });

    final page1 = [
      MediaTimelineGroup(
        dateKey: '2026-12-02',
        dateLabel: 'Dec 2',
        items: [makeItem('a')],
      ),
    ];
    final page2 = [
      MediaTimelineGroup(
        dateKey: '2026-12-02',
        dateLabel: 'Dec 2',
        items: [makeItem('a'), makeItem('b')],
      ),
      MediaTimelineGroup(
        dateKey: '2026-12-01',
        dateLabel: 'Dec 1',
        items: [makeItem('c')],
      ),
    ];

    final merged = mergeTimelineGroups(page1, page2);
    expect(merged.length, 2);
    expect(merged.first.items.map((e) => e.id).toList(), ['a', 'b']);

    final patched = patchTimelineGroups(
      merged,
      makeItem('c', archived: true),
      shouldRemove: (item) => item.isArchived,
    );
    expect(patched.length, 1);

    final afterRemove = removeTimelineItemFromGroups(patched, 'a');
    expect(afterRemove.first.items.map((e) => e.id).toList(), ['b']);
  });

  test('MediaItemRecord parses Lightbox info fields (OCR, GPS, path)', () {
    final full = MediaItemRecord.fromJson({
      'id': 'm_info',
      'libraryId': 'lib1',
      'filename': 'receipt.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 123456,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'ocrText': 'TOTAL Rp 50.000',
      'latitude': -6.2088,
      'longitude': 106.8456,
      'absolutePath': '/photos/2026/receipt.jpg',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });

    expect(full.ocrText, 'TOTAL Rp 50.000');
    expect(full.latitude, closeTo(-6.2088, 0.0001));
    expect(full.longitude, closeTo(106.8456, 0.0001));
    expect(full.absolutePath, '/photos/2026/receipt.jpg');
  });

  testWidgets('OsmMiniMap renders pin, Open Map pill, and zoom controls cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: buildAppTheme(Brightness.dark),
        home: const Scaffold(
          body: Padding(
            padding: EdgeInsets.all(16),
            child: OsmMiniMap(latitude: -6.2088, longitude: 106.8456),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(tester.takeException(), isNull);
    expect(find.text('Open Map'), findsOneWidget);
    expect(find.byIcon(Icons.location_on), findsOneWidget);
    expect(find.byIcon(Icons.add), findsOneWidget);
    expect(find.byIcon(Icons.remove), findsOneWidget);
  });

  testWidgets(
      'MediaSelectionBar renders scope-aware bulk actions and rating submenu',
      (WidgetTester tester) async {
    var favorited = false;
    int? pickedRating;
    var deselected = false;

    await tester.pumpWidget(
      MaterialApp(
        theme: buildAppTheme(Brightness.dark),
        home: Scaffold(
          body: Align(
            alignment: Alignment.bottomCenter,
            child: MediaSelectionBar(
              selectedCount: 2,
              totalLoadedCount: 5,
              scope: MediaSelectionScope.library,
              canEdit: true,
              isOwner: true,
              onDeselect: () => deselected = true,
              onSelectAll: () {},
              onFavorite: () => favorited = true,
              onRate: (r) => pickedRating = r,
              onAddToAlbum: () {},
              onPeople: () {},
              onTags: () {},
              onMove: () {},
              onShare: () {},
              onArchive: () {},
              onTrash: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('2 selected'), findsOneWidget);
    expect(find.text('Select All'), findsOneWidget);
    expect(find.text('Favorite'), findsOneWidget);
    expect(find.text('Rate'), findsOneWidget);
    expect(find.text('Move'), findsOneWidget);

    await tester.tap(find.text('Favorite'));
    expect(favorited, isTrue);

    await tester.tap(find.text('Rate'));
    await tester.pumpAndSettle();
    expect(find.text('5'), findsOneWidget);
    await tester.tap(find.text('5'));
    await tester.pumpAndSettle();
    expect(pickedRating, 5);

    await tester.tap(find.byIcon(Icons.close));
    expect(deselected, isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets('FoldersBrowserScreen supports multi-select and bulk favorite',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      spaceName: 'Family Space',
      dateLabel: 'Dec 4, 2026',
      includeItems: true,
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const HomeShellScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Photos timeline also supports Select -> Select All -> MediaSelectionBar.
    expect(find.text('Select'), findsOneWidget);
    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();
    expect(find.text('Select All'), findsOneWidget);
    await tester.tap(find.text('Select All'));
    await tester.pumpAndSettle();
    expect(find.text('All 1'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.close).last);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();

    expect(find.text('1 folder · 2 files'), findsOneWidget);
    final browseBeforeSelect = api.browseFoldersCalls;
    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();

    // Tapping a subdirectory while in Select mode is disabled and does not navigate.
    await tester.ensureVisible(find.byType(FolderGridTileCard).first);
    await tester.tap(find.byType(FolderGridTileCard).first);
    await tester.pumpAndSettle();
    expect(api.browseFoldersCalls, browseBeforeSelect);

    expect(find.text('Select All'), findsOneWidget);
    await tester.tap(find.text('Select All'));
    await tester.pumpAndSettle();

    expect(find.text('All 2'), findsOneWidget);
    await tester.tap(find.text('Favorite'));
    await tester.pumpAndSettle();

    expect(api.bulkUpdateCalls, 1);
    expect(api.lastBulkIds, ['m_folder_1', 'm_folder_2']);
    expect(api.lastBulkFavorite, isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'SearchPage renders Web-aligned Discovery Landing, 6 filter pills, and results',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      spaceName: 'Family Space',
      dateLabel: 'Dec 4, 2026',
      includeItems: true,
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const SearchPage(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Web-aligned Discovery Landing sections & filter pills
    expect(find.text('QUICK FILTERS'), findsOneWidget);
    expect(find.text('Search Type'), findsOneWidget);
    expect(find.text('Place'), findsOneWidget);
    expect(find.text('People'), findsOneWidget);
    expect(find.text('Date'), findsOneWidget);
    expect(find.text('Media'), findsOneWidget);
    expect(find.text('More'), findsOneWidget);
    expect(find.text('X-T5'), findsOneWidget);

    // Opening "More" advanced sheet with long lens name must not overflow on 320px width.
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.tap(find.text('More'));
    await tester.pumpAndSettle();
    expect(find.text('Advanced Filters'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Apply Filters'));
    await tester.pumpAndSettle();

    // Tapping a quick filter runs search and transitions to results header + grid
    await tester.tap(find.text('Favorites'));
    await tester.pumpAndSettle();
    expect(api.lastFavoriteOnly, isTrue);
    expect(find.text('Found 1 item'), findsOneWidget);
    expect(find.text('Save Smart'), findsOneWidget);

    // Resetting clears criteria back to Discovery Landing
    await tester.tap(find.text('Reset'));
    await tester.pumpAndSettle();
    expect(find.text('QUICK FILTERS'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Explore pull-to-refresh retains visible content without flicker',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      spaceName: 'Family Space',
      dateLabel: 'Dec 4, 2026',
      includeItems: true,
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const HomeShellScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Explore'));
    await tester.pumpAndSettle();
    expect(find.text('Top Rated (5 Stars)'), findsOneWidget);

    await tester.fling(find.byType(ListView).first, const Offset(0, 300), 1000);
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.text('Top Rated (5 Stars)'), findsOneWidget);

    await tester.pumpAndSettle();
    expect(find.text('Top Rated (5 Stars)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
