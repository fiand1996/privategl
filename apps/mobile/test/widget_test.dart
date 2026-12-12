import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:privategl/common/widgets/media_selection_bar.dart';
import 'package:privategl/common/widgets/osm_mini_map.dart';
import 'package:privategl/common/widgets/paginated_directory_view.dart';
import 'package:privategl/features/folders/widgets/folder_explorer_items.dart';
import 'package:privategl/core/config/app_version.dart';
import 'package:privategl/core/models/search_models.dart';
import 'package:privategl/features/search/search_screen.dart';
import 'package:privategl/core/models/album_models.dart';
import 'package:privategl/core/models/auth_models.dart';
import 'package:privategl/core/models/enums.dart';
import 'package:privategl/core/models/explore_models.dart';
import 'package:privategl/core/models/folder_models.dart';
import 'package:privategl/core/models/library_models.dart';
import 'package:privategl/core/models/map_models.dart';
import 'package:privategl/core/models/media_models.dart';
import 'package:privategl/core/models/space_models.dart';
import 'package:privategl/core/models/sse_models.dart';
import 'package:privategl/core/network/api_client.dart';
import 'package:privategl/core/network/api_exception.dart';
import 'package:privategl/core/network/sse_service.dart';
import 'package:privategl/core/providers.dart';
import 'package:privategl/core/storage/secure_store.dart';
import 'package:privategl/core/theme/app_theme.dart';
import 'package:privategl/core/theme/app_tokens.dart';
import 'package:privategl/features/auth/login_screen.dart';
import 'package:privategl/features/explore/duplicates_screen.dart';
import 'package:privategl/features/explore/person_detail_screen.dart';
import 'package:privategl/features/explore/unassigned_faces_screen.dart';
import 'package:privategl/features/libraries/libraries_screen.dart';
import 'package:privategl/features/lightbox/lightbox_screen.dart';
import 'package:privategl/features/lightbox/widgets/video_seek_controls.dart';
import 'package:privategl/features/settings/settings_screen.dart';
import 'package:privategl/features/settings/widgets/workspace_tab.dart';
import 'package:privategl/features/spaces/spaces_management_screen.dart';
import 'package:privategl/core/upload/upload_queue_service.dart';
import 'package:privategl/core/utils/timeline_group_utils.dart';
import 'package:privategl/features/auth/auth_provider.dart';
import 'package:privategl/features/map/geo_math.dart';
import 'package:privategl/features/server_setup/server_setup_screen.dart';
import 'package:privategl/features/folders/folder_cache_provider.dart';
import 'package:privategl/features/shell/home_shell_screen.dart';
import 'package:privategl/features/timeline/timeline_provider.dart';

class _MemoryTokenStorage extends SecureTokenStorage {
  String? savedSpaceId;
  String? savedAppearanceJson;
  String? ignoredMobileVersion;
  int? mobileRemindUntilMs;
  String? mobileUpdateCacheJson;

  @override
  Future<void> saveActiveSpaceId(String? spaceId) async {
    savedSpaceId = spaceId;
  }

  @override
  Future<String?> readAppearanceJson() async => savedAppearanceJson;

  @override
  Future<void> saveAppearanceJson(String json) async {
    savedAppearanceJson = json;
  }

  @override
  Future<String?> readIgnoredMobileUpdateVersion() async =>
      ignoredMobileVersion;

  @override
  Future<void> saveIgnoredMobileUpdateVersion(String? version) async {
    ignoredMobileVersion = version;
  }

  @override
  Future<int?> readMobileUpdateRemindUntilMs() async => mobileRemindUntilMs;

  @override
  Future<void> saveMobileUpdateRemindUntilMs(int? timestampMs) async {
    mobileRemindUntilMs = timestampMs;
  }

  @override
  Future<String?> readMobileUpdateCacheJson() async => mobileUpdateCacheJson;

  @override
  Future<void> saveMobileUpdateCacheJson(String json) async {
    mobileUpdateCacheJson = json;
  }
}

class _FakeApiClient extends PrivateGlApiClient {
  _FakeApiClient({
    required super.storage,
    this.spaceName = 'Personal',
    this.dateLabel = 'Dec 1, 2026',
    this.locationLabel,
    this.includeItems = true,
    this.oidcEnabled = false,
    this.oidcDisplayName = 'SSO',
    this.fakeHealth,
    this.fakeMobileRelease,
  });

  final String spaceName;
  final String dateLabel;
  final String? locationLabel;
  final bool includeItems;
  final bool oidcEnabled;
  final String oidcDisplayName;
  final HealthCheckStatus? fakeHealth;
  final MobileReleaseInfo? fakeMobileRelease;

  int listSpacesCalls = 0;
  int getTimelineCalls = 0;
  int browseFoldersCalls = 0;
  String? lastBrowsePath;
  int deleteEntriesCalls = 0;
  List<String>? lastDeletedFolderPaths;
  List<String>? lastDeletedMediaIds;
  bool? lastDeleteNonMedia;
  bool simulateNonMediaDeleteConflict = false;
  int updateMetadataCalls = 0;
  List<String>? lastMetadataFolderPaths;
  List<String>? lastMetadataMediaIds;
  bool? lastMetadataFavorite;
  int? lastMetadataRating;
  List<String>? lastMetadataPeopleToAdd;
  int bulkUpdateCalls = 0;
  int backfillPerceptualHashesCalls = 0;
  List<String>? lastDismissedDuplicateIds;
  bool _pixelGroupDismissed = false;
  int _pixelUnhashedCount = 3;
  List<String>? lastBulkIds;
  bool? lastBulkFavorite;
  int? lastBulkRating;
  bool? lastFavoriteOnly;
  MediaType? lastMediaType;
  int? lastMinRating;
  String? lastSimilarToId;

  @override
  bool get hasAuth => true;

  @override
  bool get supportsSse => false;

  @override
  String? get serverUrl => 'http://localhost:3312';

  @override
  String buildThumbnailUrl(
    String mediaId, {
    String size = 'medium',
    String? cacheKey,
  }) =>
      'http://localhost:3312/api/v1/photos/$mediaId/thumbnail?size=$size';

  @override
  String buildFileUrl(
    String mediaId, {
    String? cacheKey,
    int? maxWidth,
  }) =>
      'http://localhost:3312/api/v1/photos/$mediaId/file';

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
  Future<ExploreHighlightsResponse> getExploreHighlights() async {
    return const ExploreHighlightsResponse(
      totalPhotos: 10,
      totalVideos: 2,
      totalFavorites: 3,
      ratingDistribution: [(rating: 5, count: 4)],
      totalAlbums: 1,
      topics: [],
    );
  }

  @override
  Future<ExploreDuplicatesSummaryResponse> getExploreDuplicatesSummary() async {
    return const ExploreDuplicatesSummaryResponse();
  }

  @override
  Future<ExplorePeopleSummaryResponse> getExplorePeopleSummary() async {
    return const ExplorePeopleSummaryResponse(
      topPeople: [
        PersonSummaryRecord(id: 'p1', name: 'Vian', mediaCount: 5),
      ],
      totalPeopleCount: 1,
      unassignedFacesCount: 0,
    );
  }

  @override
  Future<GearStatsSummary> getExploreGear() async {
    return const GearStatsSummary();
  }

  @override
  Future<PaginatedDirectoryPage<PlaceSummary>> listPlaces({
    int page = 1,
    int limit = 60,
    String? search,
  }) async {
    return const PaginatedDirectoryPage<PlaceSummary>(
      items: [],
      hasNext: false,
      total: 0,
    );
  }

  @override
  Future<PaginatedDirectoryPage<TagRecord>> listTags({
    int page = 1,
    int limit = 60,
    String? search,
  }) async {
    return const PaginatedDirectoryPage<TagRecord>(
      items: [
        TagRecord(id: 't1', name: 'travel', mediaCount: 8),
      ],
      hasNext: false,
      total: 1,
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

  String? lastCreatedLibraryName;
  String? lastCreatedLibraryPath;

  @override
  Future<BrowseFilesystemResponse> browseServerFilesystem({
    String? path,
  }) async {
    return const BrowseFilesystemResponse(
      currentPath: '/photos',
      parentPath: '/',
      breadcrumbs: [
        BrowseFilesystemBreadcrumb(name: '/', path: '/'),
        BrowseFilesystemBreadcrumb(name: 'photos', path: '/photos'),
      ],
      shortcuts: [
        FilesystemShortcut(label: 'Root (/)', path: '/'),
        FilesystemShortcut(label: '/photos', path: '/photos'),
      ],
      directories: [
        FilesystemDirectoryEntry(name: 'Family', path: '/photos/Family'),
      ],
    );
  }

  @override
  Future<LibraryRecord> createLibrary({
    required String name,
    String? path,
    bool autoScan = false,
  }) async {
    lastCreatedLibraryName = name;
    lastCreatedLibraryPath = path;
    return LibraryRecord(
      id: 'lib_new',
      spaceId: 'sp_1',
      name: name,
      path: path ?? '/app/data/libraries/sp_1/lib_new',
      isEnabled: true,
      autoScan: autoScan,
      scanStatus: ScanStatus.idle,
      itemCount: 0,
    );
  }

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
  Future<DeleteEntriesResult> deleteFolderEntries({
    required String libraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    bool deleteNonMedia = false,
  }) async {
    deleteEntriesCalls++;
    lastDeletedFolderPaths = List<String>.from(folderPaths);
    lastDeletedMediaIds = List<String>.from(mediaIds);
    lastDeleteNonMedia = deleteNonMedia;
    if (simulateNonMediaDeleteConflict && !deleteNonMedia) {
      throw const ApiException(
        code: 'CONFLICT',
        message: 'Folder contains non-media files',
        statusCode: 409,
        details: {
          'nonMediaFilesCount': 2,
          'sampleFiles': ['Trips/notes.txt'],
        },
      );
    }
    return DeleteEntriesResult(
      deletedFoldersCount: folderPaths.length,
      deletedMediaCount: mediaIds.length,
      deletedNonMediaCount: 0,
      deletedFolderPaths: folderPaths,
      deletedMediaIds: mediaIds,
    );
  }

  @override
  Future<UpdateEntriesMetadataResult> updateFolderEntriesMetadata({
    required String libraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    bool? isFavorite,
    int? rating,
    List<String>? tagsToAdd,
    List<String>? tagsToRemove,
    List<String>? peopleToAdd,
    List<String>? peopleToRemove,
  }) async {
    updateMetadataCalls++;
    lastMetadataFolderPaths = List<String>.from(folderPaths);
    lastMetadataMediaIds = List<String>.from(mediaIds);
    lastMetadataFavorite = isFavorite;
    lastMetadataRating = rating;
    lastMetadataPeopleToAdd = peopleToAdd == null ? null : List<String>.from(peopleToAdd);
    return UpdateEntriesMetadataResult(
      updatedCount: folderPaths.length * 5 + mediaIds.length,
      affectedFoldersCount: folderPaths.length,
    );
  }

  @override
  String buildPersonAvatarUrl(String personId, {String? cacheKey}) =>
      'http://localhost:3312/api/v1/people/$personId/avatar';

  @override
  String buildFaceCropUrl(String faceId) =>
      'http://localhost:3312/api/v1/people/faces/$faceId/crop';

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
  Future<MlEngineStatusResponse> getMlStatus({bool refresh = false}) async =>
      const MlEngineStatusResponse(
        enabled: true,
        online: true,
        device: 'cuda',
        gpuName: 'RTX 4070',
        vramAllocatedMb: 1200,
        vramTotalMb: 12288,
        queueCounts: MlQueueCounts(waiting: 2, active: 1, failed: 0),
      );

  @override
  Future<MediaItemRecord> getMediaById(String id) async {
    return MediaItemRecord.fromJson({
      'id': id,
      'libraryId': 'lib_1',
      'filename': 'sunset.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 2048,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });
  }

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
    lastSimilarToId = similarToId;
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

  @override
  Future<OidcPublicConfig> getOidcPublicConfig() async => OidcPublicConfig(
        enabled: oidcEnabled,
        displayName: oidcDisplayName,
      );

  @override
  Future<DuplicatesResponse> getDuplicates() async => DuplicatesResponse(
        groups: [
          DuplicateGroupRecord(
            hash: 'abc123',
            sizeBytes: 2048,
            reclaimableBytes: 2048,
            count: 2,
            items: [
              MediaItemRecord.fromJson({
                'id': 'dup_1',
                'libraryId': 'lib_1',
                'filename': 'IMG_001.jpg',
                'mediaType': 'photo',
                'mimeType': 'image/jpeg',
                'sizeBytes': 2048,
                'fileCreatedAt': '2026-12-01T10:00:00.000Z',
                'hasThumbnail': true,
                'updatedAt': '2026-12-01T10:00:00.000Z',
              }),
              MediaItemRecord.fromJson({
                'id': 'dup_2',
                'libraryId': 'lib_1',
                'filename': 'IMG_001_copy.jpg',
                'mediaType': 'photo',
                'mimeType': 'image/jpeg',
                'sizeBytes': 2048,
                'fileCreatedAt': '2026-12-01T10:01:00.000Z',
                'hasThumbnail': true,
                'updatedAt': '2026-12-01T10:01:00.000Z',
              }),
            ],
          ),
        ],
        totalGroups: 1,
        totalDuplicateFiles: 1,
        totalReclaimableBytes: 2048,
      );

  @override
  Future<PixelDuplicatesResponse> getPixelDuplicates() async =>
      PixelDuplicatesResponse(
        groups: _pixelGroupDismissed
            ? const []
            : [
                PixelDuplicateGroupRecord(
                  id: 'px_group_1',
                  perceptualHash: '0123456789abcdef',
                  similarity: 0.984,
                  hammingDistance: 1,
                  reclaimableBytes: 524288,
                  count: 2,
                  items: [
                    MediaItemRecord.fromJson({
                      'id': 'px_1',
                      'libraryId': 'lib_1',
                      'filename': 'hero_4k.png',
                      'mediaType': 'photo',
                      'mimeType': 'image/png',
                      'width': 4000,
                      'height': 3000,
                      'sizeBytes': 4194304,
                      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
                      'hasThumbnail': true,
                      'updatedAt': '2026-12-01T10:00:00.000Z',
                    }),
                    MediaItemRecord.fromJson({
                      'id': 'px_2',
                      'libraryId': 'lib_1',
                      'filename': 'hero_web.jpg',
                      'mediaType': 'photo',
                      'mimeType': 'image/jpeg',
                      'width': 1024,
                      'height': 768,
                      'sizeBytes': 524288,
                      'fileCreatedAt': '2026-12-01T10:05:00.000Z',
                      'hasThumbnail': true,
                      'updatedAt': '2026-12-01T10:05:00.000Z',
                    }),
                  ],
                ),
              ],
        totalGroups: _pixelGroupDismissed ? 0 : 1,
        totalExtraItems: _pixelGroupDismissed ? 0 : 1,
        totalReclaimableBytes: _pixelGroupDismissed ? 0 : 524288,
        unhashedCount: _pixelUnhashedCount,
      );

  @override
  Future<BackfillPerceptualHashesResult> backfillPerceptualHashes() async {
    backfillPerceptualHashesCalls++;
    final scanned = _pixelUnhashedCount;
    _pixelUnhashedCount = 0;
    return BackfillPerceptualHashesResult(
      scannedCount: scanned,
      updatedCount: scanned,
      flatSkippedCount: 0,
      errorsCount: 0,
    );
  }

  @override
  Future<DismissDuplicateGroupResponse> dismissDuplicateGroup(
    List<String> mediaIds,
  ) async {
    lastDismissedDuplicateIds = List<String>.from(mediaIds);
    _pixelGroupDismissed = true;
    return const DismissDuplicateGroupResponse(dismissedPairsCount: 1);
  }

  @override
  Future<NearDuplicatesResponse> getNearDuplicates() async =>
      const NearDuplicatesResponse(hasEmbeddings: true);

  @override
  Future<UnassignedFacesPage> listUnassignedFaces({
    int page = 1,
    int limit = 60,
  }) async =>
      const UnassignedFacesPage(
        items: [
          UnassignedFaceRecord(
            id: 'face_1',
            mediaId: 'm_1',
            filename: 'portrait.jpg',
            confidence: 0.98,
          ),
        ],
        total: 1,
        hasNext: false,
      );

  @override
  Future<List<UserSessionRecord>> listSessions() async => const [];

  @override
  Future<HealthCheckStatus> checkHealth(String rawServerUrl) async =>
      fakeHealth ??
      const HealthCheckStatus(
        status: 'ok',
        version: '0.10.0',
        apiVersion: 1,
        minMobileVersion: '0.3.0',
      );

  @override
  Future<MobileReleaseInfo?> fetchLatestMobileRelease() async =>
      fakeMobileRelease;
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
        user: AuthUser(
          id: 'u1',
          username: 'vian',
          email: 'vian@example.com',
          role: UserRole.admin,
          status: UserStatus.active,
        ),
      );
}

class _NonAdminAuthNotifier extends AuthNotifier {
  @override
  AuthState build() => const AuthState(
        phase: AuthPhase.authenticated,
        serverUrl: 'http://localhost:3312',
        user: AuthUser(
          id: 'u2',
          username: 'member',
          email: 'member@example.com',
          role: UserRole.user,
          status: UserStatus.active,
        ),
      );
}

class _UnauthenticatedAuthNotifier extends AuthNotifier {
  @override
  AuthState build() => const AuthState(
        phase: AuthPhase.unauthenticated,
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
    expect(find.byTooltip('Account menu'), findsOneWidget);

    // Open Avatar dropdown and check Space Switcher / Settings / Sign out without overflow.
    await tester.tap(find.byTooltip('Account menu'));
    await tester.pumpAndSettle();
    expect(
      find.text('Very Long Space Name Photography Archive Collection 2026'),
      findsOneWidget,
    );
    expect(find.text('Settings'), findsOneWidget);
    expect(find.text('Sign out'), findsOneWidget);

    // Dismiss avatar dropdown before interacting with timeline filters.
    await tester.tapAt(const Offset(20, 300));
    await tester.pumpAndSettle();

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
    expect(find.text('Move'), findsNothing);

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

  testWidgets(
      'FoldersBrowserScreen supports unified folder + file selection and batch delete',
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

    // Tapping a subdirectory while in Select mode selects it (does not navigate)
    // and exposes single-entry File Manager actions including Rename.
    await tester.ensureVisible(find.byType(FolderGridTileCard).first);
    await tester.tap(find.byType(FolderGridTileCard).first);
    await tester.pumpAndSettle();
    expect(api.browseFoldersCalls, browseBeforeSelect);
    expect(find.text('1 folder'), findsOneWidget);
    expect(find.text('Rename'), findsOneWidget);
    expect(find.text('Move'), findsOneWidget);
    expect(find.text('Copy'), findsOneWidget);

    // Select All covers BOTH folders and media files (1 folder + 2 files = All 3)
    // and hides Rename while keeping batch Delete/Move/Copy/ZIP.
    expect(find.text('Select All').first, findsOneWidget);
    await tester.tap(find.text('Select All').first);
    await tester.pumpAndSettle();

    expect(find.text('All 3'), findsOneWidget);
    expect(find.text('Rename'), findsNothing);
    expect(find.text('Favorite'), findsNothing);

    await tester.ensureVisible(find.text('Delete'));
    await tester.tap(find.text('Delete'));
    await tester.pumpAndSettle();
    expect(find.text('Permanently Delete Selected?'), findsOneWidget);
    await tester.tap(find.text('Delete Permanently'));
    await tester.pumpAndSettle();

    expect(api.deleteEntriesCalls, 1);
    expect(api.lastDeletedFolderPaths, ['Trips']);
    expect(api.lastDeletedMediaIds, ['m_folder_1', 'm_folder_2']);
    expect(api.lastDeleteNonMedia, isFalse);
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

  testWidgets('SettingsScreen renders 3 horizontal tabs and switches cleanly',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);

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
          home: const SettingsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Profile'), findsOneWidget);
    expect(find.text('Appearance'), findsOneWidget);
    expect(find.text('Workspace'), findsOneWidget);
    expect(find.text('Account Identity'), findsOneWidget);

    await tester.tap(find.text('Appearance'));
    await tester.pumpAndSettle();
    expect(find.text('COLOR THEME'), findsOneWidget);
    expect(find.text('ACCENT COLOR'), findsOneWidget);

    await tester.tap(find.text('Workspace'));
    await tester.pumpAndSettle();
    expect(find.text('Libraries & Scanning'), findsOneWidget);
    expect(find.text('ML Engine & Indexing'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  test('AppPalette.fromAppearance maps Web accent presets per brightness', () {
    final emeraldDark = AppPalette.fromAppearance(
      Brightness.dark,
      const AppearanceSettingsModel(
        theme: AppThemePreference.dark,
        accent: AccentPresetOption.emerald,
      ),
    );
    expect(emeraldDark.accent, AppPalette.accentPresetPairs[AccentPresetOption.emerald]!.dark);

    final emeraldLight = AppPalette.fromAppearance(
      Brightness.light,
      const AppearanceSettingsModel(
        theme: AppThemePreference.light,
        accent: AccentPresetOption.emerald,
      ),
    );
    expect(emeraldLight.accent, AppPalette.accentPresetPairs[AccentPresetOption.emerald]!.light);
  });

  testWidgets(
      'Folders toolbar starts with search icon and hides actions when expanded',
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

    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();

    expect(find.byTooltip('Filter in folder'), findsOneWidget);
    expect(find.byTooltip('Sort'), findsOneWidget);
    expect(find.byTooltip('New Folder'), findsOneWidget);
    expect(find.byTooltip('Upload to Folder'), findsOneWidget);
    expect(find.text('Filter in folder...'), findsNothing);

    await tester.tap(find.byTooltip('Filter in folder'));
    await tester.pumpAndSettle();

    expect(find.text('Filter in folder...'), findsOneWidget);
    expect(find.byTooltip('Sort'), findsNothing);
    expect(find.byTooltip('New Folder'), findsNothing);
    expect(find.byTooltip('Upload to Folder'), findsNothing);

    await tester.tap(find.byTooltip('Close search'));
    await tester.pumpAndSettle();

    expect(find.text('Filter in folder...'), findsNothing);
    expect(find.byTooltip('Sort'), findsOneWidget);
    expect(find.byTooltip('New Folder'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'FoldersBrowserScreen prompts second confirmation on 409 non-media delete conflict',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      spaceName: 'Family Space',
      dateLabel: 'Dec 4, 2026',
      includeItems: true,
    )..simulateNonMediaDeleteConflict = true;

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

    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byType(FolderGridTileCard).first);
    await tester.tap(find.byType(FolderGridTileCard).first);
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Delete'));
    await tester.tap(find.text('Delete'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Delete Permanently'));
    await tester.pumpAndSettle();

    expect(api.deleteEntriesCalls, 1);
    expect(api.lastDeleteNonMedia, isFalse);
    expect(find.text('Delete Non-Media Files Too?'), findsOneWidget);
    expect(find.textContaining('Trips/notes.txt'), findsOneWidget);

    await tester.tap(find.text('Delete Everything'));
    await tester.pumpAndSettle();

    expect(api.deleteEntriesCalls, 2);
    expect(api.lastDeleteNonMedia, isTrue);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'FoldersBrowserScreen Organize sheet applies recursive favorite and people across selected folder and files',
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

    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Select All'));
    await tester.pumpAndSettle();

    expect(find.text('Organize'), findsOneWidget);
    await tester.tap(find.text('Organize'));
    await tester.pumpAndSettle();

    expect(find.text('Organize Metadata'), findsOneWidget);
    expect(find.text('1 folder & 2 files'), findsOneWidget);

    await tester.tap(find.text('Favorite'));
    await tester.pumpAndSettle();

    expect(api.updateMetadataCalls, 1);
    expect(api.lastMetadataFolderPaths, ['Trips']);
    expect(api.lastMetadataMediaIds, ['m_folder_1', 'm_folder_2']);
    expect(api.lastMetadataFavorite, isTrue);

    // Let SnackBar dismiss so it does not obscure the folder grid tile
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();

    // Re-select Trips folder only and tag a Person recursively
    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byType(FolderGridTileCard).first);
    await tester.tap(find.byType(FolderGridTileCard).first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('Organize'));
    await tester.pumpAndSettle();
    expect(find.text('Vian'), findsOneWidget);
    await tester.tap(find.text('Vian'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Apply (1)'));
    await tester.pumpAndSettle();

    expect(api.updateMetadataCalls, 2);
    expect(api.lastMetadataFolderPaths, ['Trips']);
    expect(api.lastMetadataMediaIds, isEmpty);
    expect(api.lastMetadataPeopleToAdd, ['p1']);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'Lightbox more menu shows Add to Album, Open in Folders, and SearchPage Similar',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);
    final item = MediaItemRecord.fromJson({
      'id': 'm_lb_1',
      'libraryId': 'lib_1',
      'filename': 'sunset.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 2048,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });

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
          home: LightboxScreen(items: [item], initialIndex: 0),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('More actions'));
    await tester.pumpAndSettle();

    expect(find.text('Add to Album'), findsOneWidget);
    expect(find.text('Open in Folders'), findsOneWidget);
    expect(find.text('Move to Folder'), findsNothing);
    expect(find.text('Find Visually Similar'), findsOneWidget);

    await tester.tap(find.text('Find Visually Similar'));
    await tester.pumpAndSettle();

    expect(find.byType(SearchPage), findsOneWidget);
    expect(api.lastSimilarToId, 'm_lb_1');
    expect(tester.takeException(), isNull);
  });

  testWidgets('LoginScreen displays OIDC SSO button when enabled on server',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      oidcEnabled: true,
      oidcDisplayName: 'Authentik',
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_UnauthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const LoginScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Continue with Authentik'), findsOneWidget);
    expect(find.text('Sign In to Gallery'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('SseFrameParser parses multi-line SSE frames and ignores comments', () {
    final parser = SseFrameParser();
    expect(parser.addLine(': keepalive'), isNull);
    expect(parser.addLine('id: 100-1'), isNull);
    expect(parser.addLine('event: media_updated'), isNull);
    expect(
      parser.addLine(
        'data: {"id":"100-1","event":"media_updated","data":{"spaceId":"sp_1","mediaIds":["m1","m2"],"reasons":["favorite"]},"timestamp":"2026-12-05T00:00:00Z"}',
      ),
      isNull,
    );
    final evt = parser.addLine('');
    expect(evt, isNotNull);
    expect(evt!.event, SseEventType.mediaUpdated);
    expect(evt.spaceId, 'sp_1');
    expect(evt.mediaIds, ['m1', 'm2']);
    expect(evt.reasons, ['favorite']);

    final scanSnap = ScanProgressSnapshot.fromJson({
      'libraryId': 'lib_1',
      'libraryName': 'Main Library',
      'spaceId': 'sp_1',
      'status': 'scanning',
      'filesScanned': 42,
      'isFinished': false,
    });
    final sseState = SseState(
      connected: true,
      activeScans: {'lib_1': scanSnap},
    );
    expect(sseState.activeScanForSpace('sp_1')?.filesScanned, 42);
    expect(sseState.activeScanForSpace('sp_other'), isNull);
  });

  test('SpaceMlConfig.forPreset and MlEngineStatusResponse.fromJson parse details',
      () {
    final docs = SpaceMlConfig.forPreset(SpaceMlPreset.documents);
    expect(docs.enableSemanticSearch, isTrue);
    expect(docs.enableOcr, isTrue);
    expect(docs.enableFaceDetection, isFalse);
    expect(docs.enableAutoTags, isTrue);

    final status = MlEngineStatusResponse.fromJson({
      'enabled': true,
      'autoProcess': true,
      'online': true,
      'device': 'cuda',
      'gpuName': 'RTX 4070',
      'vramAllocatedMb': 2048,
      'vramTotalMb': 12288,
      'model': 'siglip-base',
      'queuePaused': false,
      'queueCounts': {'waiting': 5, 'active': 1, 'failed': 0},
      'spaceStats': {
        'semanticEnabledInSpace': true,
        'totalActiveMedia': 100,
        'embeddedCount': 80,
        'pendingCount': 20,
      },
    });
    expect(status.gpuName, 'RTX 4070');
    expect(status.queueCounts.waiting, 5);
    expect(status.spaceStats.embeddedCount, 80);
    expect(status.spaceStats.totalPending, 20);
    expect(status.semanticSearchAvailable, isTrue);

    final liteStatus = MlEngineStatusResponse.fromJson({
      'enabled': true,
      'autoProcess': true,
      'online': false,
      'semanticSearchAvailable': true,
      'textFallback': {
        'configured': true,
        'serviceUrl': 'http://ml-lite:8001',
        'online': true,
        'device': 'cpu',
        'model': 'google/siglip-base-patch16-256-multilingual',
        'modelLoaded': true,
        'active': true,
        'compatibleWithSpace': true,
      },
    });
    expect(liteStatus.online, isFalse);
    expect(liteStatus.semanticSearchAvailable, isTrue);
    expect(liteStatus.textFallback?.active, isTrue);
    expect(liteStatus.textFallback?.device, 'cpu');
    expect(liteStatus.textFallback?.compatibleWithSpace, isTrue);
  });

  testWidgets('SpacesManagementScreen supports Custom ML profile and switches',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);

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
          home: const SpacesManagementScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Edit Space'));
    await tester.pumpAndSettle();

    expect(find.text('Semantic Search'), findsOneWidget);
    expect(find.text('OCR Text'), findsOneWidget);
    expect(find.text('Face Recognition'), findsOneWidget);
    expect(find.text('Illustration Tagger'), findsOneWidget);
    expect(find.text('Auto Tags'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  test('Duplicates and UnassignedFace models parse cleanly', () {
    final dups = DuplicatesResponse.fromJson({
      'totalGroups': 2,
      'totalDuplicateFiles': 3,
      'totalReclaimableBytes': 5242880,
      'unhashedCount': 1,
      'groups': [
        {
          'hash': 'h1',
          'sizeBytes': 1048576,
          'reclaimableBytes': 2097152,
          'count': 3,
          'items': const [],
        },
      ],
    });
    expect(dups.totalGroups, 2);
    expect(dups.unhashedCount, 1);
    expect(dups.groups.first.reclaimableBytes, 2097152);
    expect(formatDuplicateBytes(5242880), '5.0 MB');

    final face = UnassignedFaceRecord.fromJson({
      'id': 'f1',
      'mediaId': 'm1',
      'filename': 'trip.jpg',
      'confidence': 0.95,
    });
    expect(face.id, 'f1');
    expect(face.filename, 'trip.jpg');

    final pixelDups = PixelDuplicatesResponse.fromJson({
      'totalGroups': 1,
      'totalExtraItems': 1,
      'totalReclaimableBytes': 524288,
      'unhashedCount': 4,
      'groups': [
        {
          'id': 'pg_1',
          'perceptualHash': 'a1b2c3d4e5f60708',
          'similarity': 0.984,
          'hammingDistance': 1,
          'reclaimableBytes': 524288,
          'count': 2,
          'items': const [],
        },
      ],
    });
    expect(pixelDups.totalGroups, 1);
    expect(pixelDups.totalExtraItems, 1);
    expect(pixelDups.unhashedCount, 4);
    expect(pixelDups.groups.first.id, 'pg_1');
    expect(pixelDups.groups.first.similarity, closeTo(0.984, 0.0001));
    expect(pixelDups.groups.first.hammingDistance, 1);

    final phashBackfill = BackfillPerceptualHashesResult.fromJson({
      'scannedCount': 12,
      'updatedCount': 10,
      'flatSkippedCount': 2,
      'errorsCount': 0,
    });
    expect(phashBackfill.scannedCount, 12);
    expect(phashBackfill.updatedCount, 10);
    expect(phashBackfill.flatSkippedCount, 2);

    final dismissRes = DismissDuplicateGroupResponse.fromJson({
      'dismissedPairsCount': 3,
    });
    expect(dismissRes.dismissedPairsCount, 3);
  });

  testWidgets(
      'DuplicatesScreen renders group, Keep badge, and Select Extras action bar',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);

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
          home: const DuplicatesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Exact'), findsOneWidget);
    expect(find.text('Same Image'), findsOneWidget);
    expect(find.text('Near & Burst'), findsOneWidget);
    expect(find.text('Keep'), findsOneWidget);
    expect(find.text('Select Extras'), findsOneWidget);

    await tester.tap(find.text('Select Extras'));
    await tester.pumpAndSettle();

    expect(find.text('1 selected'), findsOneWidget);
    expect(find.text('Trash'), findsOneWidget);
    expect(find.text('Delete'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'DuplicatesScreen Same Image tab supports Scan Photos and Not a Duplicate dismiss',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);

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
          home: const DuplicatesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Same Image'));
    await tester.pumpAndSettle();

    expect(find.text('Scan Photos'), findsOneWidget);
    await tester.ensureVisible(find.text('Scan Photos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Scan Photos'));
    await tester.pumpAndSettle();
    expect(api.backfillPerceptualHashesCalls, 1);
    expect(find.text('Scan Photos'), findsNothing);

    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.text('Not a Duplicate'),
      100,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();

    expect(find.text('98.4%'), findsOneWidget);
    expect(find.text('Pixel match · 2 copies'), findsOneWidget);
    expect(find.text('Not a Duplicate'), findsOneWidget);

    await tester.tap(find.text('Not a Duplicate'));
    await tester.pumpAndSettle();
    expect(api.lastDismissedDuplicateIds, ['px_1', 'px_2']);
    expect(find.text('No pixel-identical duplicates found'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'PersonDetailScreen shows Rename/Merge menu and UnassignedFacesScreen renders queue',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);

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
          home: const PersonDetailScreen(
            person: PersonSummaryRecord(
              id: 'p1',
              name: 'Vian',
              mediaCount: 5,
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Vian'), findsOneWidget);
    await tester.tap(find.byTooltip('Person actions'));
    await tester.pumpAndSettle();
    expect(find.text('Rename'), findsOneWidget);
    expect(find.text('Merge into...'), findsOneWidget);
    await tester.tapAt(const Offset(20, 300));
    await tester.pumpAndSettle();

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
          home: const UnassignedFacesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('1 awaiting review'), findsOneWidget);
    expect(find.text('portrait.jpg'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'Lightbox double-tap zoom locks PageView swiping until unzoomed',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);
    final first = MediaItemRecord.fromJson({
      'id': 'm_lb_z1',
      'libraryId': 'lib_1',
      'filename': 'first.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 2048,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });
    final second = MediaItemRecord.fromJson({
      'id': 'm_lb_z2',
      'libraryId': 'lib_1',
      'filename': 'second.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 2048,
      'fileCreatedAt': '2026-12-01T10:05:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:05:00.000Z',
    });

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
          home: LightboxScreen(items: [first, second], initialIndex: 0),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      tester.widget<PageView>(find.byType(PageView)).physics,
      isA<PageScrollPhysics>(),
    );

    final center = tester.getCenter(find.byType(InteractiveViewer));
    await tester.tapAt(center);
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tapAt(center);
    await tester.pumpAndSettle();

    expect(
      tester.widget<PageView>(find.byType(PageView)).physics,
      isA<NeverScrollableScrollPhysics>(),
    );

    await tester.tapAt(center);
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tapAt(center);
    await tester.pumpAndSettle();

    expect(
      tester.widget<PageView>(find.byType(PageView)).physics,
      isA<PageScrollPhysics>(),
    );
    expect(tester.takeException(), isNull);
  });

  test('SemVer helpers and evaluateVersionCompatibility check API compatibility',
      () {
    expect(normalizeSemverString('mobile-v1.2.3'), '1.2.3');
    expect(compareSemver('1.2.0', '1.1.9') > 0, isTrue);
    expect(compareSemver('1.0.0', '1.0.0-rc.1') > 0, isTrue);
    expect(isComparableVersion('0.0.0'), isFalse);

    expect(
      evaluateVersionCompatibility(
        appVersion: '0.3.0',
        serverHealth: const HealthCheckStatus(
          status: 'ok',
          version: '0.10.0',
          minMobileVersion: '0.3.0',
        ),
      ),
      CompatibilityLevel.compatible,
    );

    expect(
      evaluateVersionCompatibility(
        appVersion: '0.2.3',
        serverHealth: const HealthCheckStatus(
          status: 'ok',
          version: '0.10.0',
          minMobileVersion: '0.3.0',
        ),
      ),
      CompatibilityLevel.mobileUpdateRequired,
    );

    expect(
      evaluateVersionCompatibility(
        appVersion: '0.3.0',
        serverHealth: const HealthCheckStatus(
          status: 'ok',
          version: '0.9.0',
          minMobileVersion: '0.3.0',
        ),
      ),
      CompatibilityLevel.serverTooOld,
    );

    expect(
      evaluateVersionCompatibility(
        appVersion: '1.0.0',
        serverHealth: const HealthCheckStatus(
          status: 'ok',
          version: '0.0.0',
        ),
      ),
      CompatibilityLevel.compatible,
    );
  });

  testWidgets(
      'HomeShellScreen shows update notice banner when newer mobile release exists',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      includeItems: false,
      fakeMobileRelease: const MobileReleaseInfo(
        tagName: 'mobile-v1.2.0',
        version: '1.2.0',
        releaseUrl:
            'https://github.com/fiand1996/privategl/releases/tag/mobile-v1.2.0',
      ),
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

    expect(find.text('PrivateGL Mobile v1.2.0 ready'), findsOneWidget);
    expect(find.text('Update'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'SettingsScreen Workspace tab shows server compatibility and mobile update',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      includeItems: false,
      fakeMobileRelease: const MobileReleaseInfo(
        tagName: 'mobile-v1.2.0',
        version: '1.2.0',
        releaseUrl:
            'https://github.com/fiand1996/privategl/releases/tag/mobile-v1.2.0',
      ),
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
          home: const SettingsScreen(initialTab: SettingsTab.workspace),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.drag(
      find.descendant(
        of: find.byType(WorkspaceTab),
        matching: find.byType(Scrollable),
      ),
      const Offset(0, -450),
    );
    await tester.pumpAndSettle();

    expect(find.text('Compatible'), findsOneWidget);
    expect(find.text('New version v1.2.0 available'), findsOneWidget);
    expect(find.text('Download'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'HomeShellScreen shows non-dismissible banner when minMobileVersion is higher',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(
      storage: storage,
      includeItems: false,
      fakeHealth: const HealthCheckStatus(
        status: 'ok',
        version: '0.9.0',
        apiVersion: 2,
        minMobileVersion: '2.0.0',
      ),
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

    expect(find.text('Mobile update required'), findsOneWidget);
    expect(find.text('Update'), findsOneWidget);
    expect(find.byTooltip('Dismiss notice'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'VideoSeekControls formats duration, seeks without overflow, and handles controls',
      (WidgetTester tester) async {
    expect(formatVideoDuration(Duration.zero), '0:00');
    expect(formatVideoDuration(const Duration(seconds: 65)), '1:05');
    expect(
      formatVideoDuration(const Duration(hours: 1, minutes: 2, seconds: 3)),
      '1:02:03',
    );

    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    var playPauseCount = 0;
    var muteCount = 0;
    double? lastChangedMs;
    double? lastSeekEndMs;

    await tester.pumpWidget(
      MaterialApp(
        theme: buildAppTheme(Brightness.dark),
        home: Scaffold(
          body: Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: VideoSeekControls(
                position: const Duration(seconds: 15),
                duration: const Duration(minutes: 2),
                isPlaying: true,
                isMuted: false,
                onPlayPause: () => playPauseCount++,
                onToggleMute: () => muteCount++,
                onSeekStart: (_) {},
                onSeekChanged: (v) => lastChangedMs = v,
                onSeekEnd: (v) => lastSeekEndMs = v,
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('0:15'), findsOneWidget);
    expect(find.text('2:00'), findsOneWidget);
    expect(find.byType(Slider), findsOneWidget);

    await tester.tap(find.byTooltip('Pause'));
    await tester.pump();
    expect(playPauseCount, 1);

    await tester.tap(find.byTooltip('Mute'));
    await tester.pump();
    expect(muteCount, 1);

    await tester.drag(find.byType(Slider), const Offset(40, 0));
    await tester.pumpAndSettle();
    expect(lastChangedMs, isNotNull);
    expect(lastSeekEndMs, isNotNull);
    expect(tester.takeException(), isNull);
  });

  test('MediaItemRecord.parentFolderPath extracts parent directory cleanly', () {
    final nested = MediaItemRecord.fromJson({
      'id': 'm_nested',
      'libraryId': 'lib_1',
      'filename': 'cake.png',
      'relativePath': '誕生日パーティ/2026 🎉/cake.png',
      'directoryPath': '/photos/誕生日パーティ/2026 🎉',
      'mediaType': 'photo',
      'mimeType': 'image/png',
      'sizeBytes': 1024,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });
    expect(nested.parentFolderPath, '誕生日パーティ/2026 🎉');

    final rootItem = MediaItemRecord.fromJson({
      'id': 'm_root',
      'libraryId': 'lib_1',
      'filename': 'cover.jpg',
      'relativePath': 'cover.jpg',
      'mediaType': 'photo',
      'mimeType': 'image/jpeg',
      'sizeBytes': 1024,
      'fileCreatedAt': '2026-12-01T10:00:00.000Z',
      'hasThumbnail': true,
      'updatedAt': '2026-12-01T10:00:00.000Z',
    });
    expect(rootItem.parentFolderPath, '');
  });

  testWidgets(
      'LibrariesScreen shows server path & Browse picker for Admin',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final adminApi = _FakeApiClient(storage: storage);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(adminApi),
          authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const LibrariesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('/photos'), findsOneWidget);
    await tester.tap(find.byTooltip('Add Library Path'));
    await tester.pumpAndSettle();

    expect(find.text('Add Library Path'), findsOneWidget);
    final browseInDialog = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.text('Browse'),
    );
    expect(browseInDialog, findsOneWidget);

    await tester.tap(browseInDialog);
    await tester.pumpAndSettle();
    expect(find.text('Browse Server Directory'), findsOneWidget);
    expect(find.text('Family'), findsOneWidget);

    await tester.tap(find.text('Use This Directory'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(adminApi.lastCreatedLibraryPath, '/photos');
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'LibrariesScreen masks server path & creates managed library for Non-Admin',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final storage = _MemoryTokenStorage();
    final userApi = _FakeApiClient(storage: storage);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(userApi),
          authProvider.overrideWith(_NonAdminAuthNotifier.new),
          uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const LibrariesScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Space Managed Library'), findsOneWidget);
    expect(find.text('/photos'), findsNothing);

    await tester.tap(find.byTooltip('Create Library'));
    await tester.pumpAndSettle();
    expect(find.text('Create Space Library'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Browse'),
      ),
      findsNothing,
    );

    await tester.enterText(find.byType(TextField).first, 'Phone Uploads');
    await tester.tap(find.text('Create'));
    await tester.pumpAndSettle();
    expect(userApi.lastCreatedLibraryName, 'Phone Uploads');
    expect(userApi.lastCreatedLibraryPath, isNull);
    expect(tester.takeException(), isNull);
  });

  test('FolderCacheNotifier enforces bounded LRU eviction and syncs mutations',
      () async {
    final storage = _MemoryTokenStorage();
    final api = _FakeApiClient(storage: storage);
    final container = ProviderContainer(
      overrides: [
        secureStorageProvider.overrideWithValue(storage),
        apiClientProvider.overrideWithValue(api),
        authProvider.overrideWith(_AuthenticatedAuthNotifier.new),
        uploadQueueProvider.overrideWith(_IdleUploadQueueNotifier.new),
      ],
    );
    addTearDown(container.dispose);

    final cache = container.read(folderCacheProvider.notifier);
    MediaItemRecord makeItem(String id, {bool fav = false}) =>
        MediaItemRecord.fromJson({
          'id': id,
          'libraryId': 'lib_1',
          'filename': '$id.jpg',
          'mediaType': 'photo',
          'mimeType': 'image/jpeg',
          'sizeBytes': 1024,
          'fileCreatedAt': '2026-12-01T10:00:00.000Z',
          'hasThumbnail': false,
          'isFavorite': fav,
          'updatedAt': '2026-12-01T10:00:00.000Z',
        });

    for (var i = 0; i < FolderCacheNotifier.maxEntries + 2; i++) {
      final key = FolderCacheNotifier.buildKey(
        spaceId: 'sp_1',
        libraryId: 'lib_1',
        path: 'dir_$i',
        sort: FolderSortOption.nameAsc,
      );
      cache.put(
        key,
        FolderCacheEntry(
          libraryId: 'lib_1',
          path: 'dir_$i',
          breadcrumbs: const [],
          folders: const [],
          media: [makeItem('m_$i')],
          nextCursor: null,
          hasMore: false,
        ),
      );
    }

    // Oldest 2 entries evicted beyond maxEntries (16)
    expect(
      cache.get(
        FolderCacheNotifier.buildKey(
          spaceId: 'sp_1',
          libraryId: 'lib_1',
          path: 'dir_0',
          sort: FolderSortOption.nameAsc,
        ),
      ),
      isNull,
    );
    expect(
      cache.get(
        FolderCacheNotifier.buildKey(
          spaceId: 'sp_1',
          libraryId: 'lib_1',
          path: 'dir_1',
          sort: FolderSortOption.nameAsc,
        ),
      ),
      isNull,
    );

    // Touch dir_2 so dir_3 becomes LRU, then insert dir_extra
    final key2 = FolderCacheNotifier.buildKey(
      spaceId: 'sp_1',
      libraryId: 'lib_1',
      path: 'dir_2',
      sort: FolderSortOption.nameAsc,
    );
    expect(cache.get(key2), isNotNull);

    cache.put(
      FolderCacheNotifier.buildKey(
        spaceId: 'sp_1',
        libraryId: 'lib_1',
        path: 'dir_extra',
        sort: FolderSortOption.nameAsc,
      ),
      FolderCacheEntry(
        libraryId: 'lib_1',
        path: 'dir_extra',
        breadcrumbs: const [],
        folders: const [],
        media: [makeItem('m_extra')],
        nextCursor: null,
        hasMore: false,
      ),
    );
    expect(cache.get(key2), isNotNull);
    expect(
      cache.get(
        FolderCacheNotifier.buildKey(
          spaceId: 'sp_1',
          libraryId: 'lib_1',
          path: 'dir_3',
          sort: FolderSortOption.nameAsc,
        ),
      ),
      isNull,
    );

    // Patch and remove propagate across remaining cached entries
    cache.patchMedia(makeItem('m_2', fav: true));
    expect(cache.get(key2)!.media.single.isFavorite, isTrue);

    cache.removeMediaIds(['m_2']);
    expect(cache.get(key2)!.media, isEmpty);
    await Future<void>.delayed(Duration.zero);
  });

  testWidgets(
      'HomeShell Back clears folder selection, pops cached folder without refetch, and switches back to Photos',
      (WidgetTester tester) async {
    final storage = _MemoryTokenStorage();
    final api = _FolderFlowFakeApiClient(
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

    await tester.tap(find.text('Folders'));
    await tester.pumpAndSettle();
    expect(api.browseFoldersCalls, 1);
    expect(find.text('Trips'), findsOneWidget);

    // Navigate into Trips subfolder
    await tester.ensureVisible(find.byType(FolderGridTileCard).first);
    await tester.tap(find.byType(FolderGridTileCard).first);
    await tester.pumpAndSettle();
    expect(api.browseFoldersCalls, 2);
    expect(api.lastBrowsePath, 'Trips');
    expect(find.text('tokyo.jpg'), findsOneWidget);

    // Enable selection mode in subfolder
    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();
    expect(find.text('Select All'), findsOneWidget);

    // 1st Back: clears selection without navigating or fetching
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Select All'), findsNothing);
    expect(find.text('tokyo.jpg'), findsOneWidget);
    expect(api.browseFoldersCalls, 2);

    // 2nd Back: restores Root folder instantaneously from LRU cache (0 requests)
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Trips'), findsOneWidget);
    expect(find.text('tokyo.jpg'), findsNothing);
    expect(api.browseFoldersCalls, 2);

    // 3rd Back: switches from Folders tab back to Photos tab
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(
      tester.widget<NavigationBar>(find.byType(NavigationBar)).selectedIndex,
      0,
    );
    expect(find.text('Dec 4, 2026'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
      'SearchPage preserves criteria and results via searchSessionProvider across close and reopen',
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
          home: Scaffold(
            body: Builder(
              builder: (ctx) => Center(
                child: ElevatedButton(
                  onPressed: () {
                    Navigator.of(ctx).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const SearchPage(),
                      ),
                    );
                  },
                  child: const Text('Open Search'),
                ),
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Open Search and trigger a Favorites search
    await tester.tap(find.text('Open Search'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Favorites'));
    await tester.pumpAndSettle();
    expect(api.getTimelineCalls, 1);
    expect(find.text('Found 1 item'), findsOneWidget);

    // Close Search back to home route
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Open Search'), findsOneWidget);

    // Reopen Search: cached session results appear without a redundant network call
    await tester.tap(find.text('Open Search'));
    await tester.pumpAndSettle();
    expect(find.text('Found 1 item'), findsOneWidget);
    expect(api.getTimelineCalls, 1);
    expect(tester.takeException(), isNull);
  });
}

class _FolderFlowFakeApiClient extends _FakeApiClient {
  _FolderFlowFakeApiClient({
    required super.storage,
    super.spaceName,
    super.dateLabel,
    super.includeItems,
  });

  @override
  Future<FolderBrowseResponse> browseFolders({
    required String libraryId,
    String? path,
    String? cursor,
    int limit = 120,
    FolderSortOption sort = FolderSortOption.nameAsc,
    String? search,
  }) async {
    if ((path ?? '') == 'Trips') {
      browseFoldersCalls++;
      lastBrowsePath = 'Trips';
      return FolderBrowseResponse(
        libraryId: 'lib_1',
        libraryName: 'Camera',
        currentPath: 'Trips',
        breadcrumbs: const [FolderBreadcrumb(name: 'Trips', path: 'Trips')],
        folders: const [],
        media: [
          MediaItemRecord.fromJson({
            'id': 'm_trip_1',
            'libraryId': 'lib_1',
            'filename': 'tokyo.jpg',
            'mediaType': 'photo',
            'mimeType': 'image/jpeg',
            'sizeBytes': 4096,
            'fileCreatedAt': '2026-12-02T10:00:00.000Z',
            'hasThumbnail': false,
            'updatedAt': '2026-12-02T10:00:00.000Z',
          }),
        ],
        totalFolders: 0,
        totalMedia: 1,
        hasMore: false,
      );
    }
    return super.browseFolders(
      libraryId: libraryId,
      path: path,
      cursor: cursor,
      limit: limit,
      sort: sort,
      search: search,
    );
  }
}
