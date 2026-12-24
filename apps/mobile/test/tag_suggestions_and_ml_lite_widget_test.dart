import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:privategl/common/widgets/ml_status_card.dart';
import 'package:privategl/core/models/auth_models.dart';
import 'package:privategl/core/models/enums.dart';
import 'package:privategl/core/models/media_models.dart';
import 'package:privategl/core/models/search_models.dart';
import 'package:privategl/core/models/space_models.dart';
import 'package:privategl/core/network/api_client.dart';
import 'package:privategl/core/providers.dart';
import 'package:privategl/core/storage/secure_store.dart';
import 'package:privategl/core/theme/app_theme.dart';
import 'package:privategl/features/auth/auth_provider.dart';
import 'package:privategl/features/explore/tag_suggestions_screen.dart';

class _MemStorage extends SecureTokenStorage {
  @override
  Future<void> saveActiveSpaceId(String? spaceId) async {}
}

class _AuthedNotifier extends AuthNotifier {
  @override
  AuthState build() {
    return const AuthState(
      phase: AuthPhase.authenticated,
      user: AuthUser(
        id: 'u_1',
        username: 'owner',
        role: UserRole.admin,
        status: UserStatus.active,
      ),
    );
  }
}

MediaItemRecord _samplePhoto(String id, String filename) {
  return MediaItemRecord(
    id: id,
    libraryId: 'lib_1',
    filename: filename,
    mediaType: MediaType.photo,
    mimeType: 'image/jpeg',
    sizeBytes: 3000,
    fileCreatedAt: '2026-12-20T00:00:00.000Z',
    isFavorite: false,
    rating: 0,
    hasThumbnail: false,
    isAnimated: false,
    isSphere360: false,
    isArchived: false,
    updatedAt: '2026-12-20T00:00:00.000Z',
  );
}

class _TagAndMlFakeApi extends PrivateGlApiClient {
  _TagAndMlFakeApi({
    required super.storage,
    required this.spaceRole,
    required this.suggestionsResponse,
    this.mlStatus,
  });

  final SpaceRole spaceRole;
  TagSuggestionsResponse suggestionsResponse;
  MlEngineStatusResponse? mlStatus;

  final List<double> requestedMinScores = [];
  final List<List<String>> acceptedBatches = [];
  final List<List<String>> rejectedBatches = [];

  @override
  bool get hasAuth => true;

  @override
  bool get supportsSse => false;

  @override
  String? get serverUrl => 'http://localhost:3312';

  @override
  Future<bool> ensureFreshSession() async => true;

  @override
  Future<List<SpaceRecord>> listSpaces() async => [
        SpaceRecord(
          id: 'space_1',
          name: 'Personal',
          isDefault: true,
          role: spaceRole,
          libraryCount: 1,
          memberCount: 1,
          mlConfig: SpaceMlConfig.forPreset(SpaceMlPreset.photography),
        ),
      ];

  @override
  Future<TagSuggestionsResponse> getTagSuggestions(
    String tagId, {
    int limit = 48,
    double minScore = 0.52,
  }) async {
    requestedMinScores.add(minScore);
    return suggestionsResponse;
  }

  @override
  Future<int> acceptTagSuggestions(
    String tagId,
    List<String> mediaIds,
  ) async {
    acceptedBatches.add(List<String>.from(mediaIds));
    return mediaIds.length;
  }

  @override
  Future<int> rejectTagSuggestions(
    String tagId,
    List<String> mediaIds,
  ) async {
    rejectedBatches.add(List<String>.from(mediaIds));
    return mediaIds.length;
  }

  @override
  Future<MlEngineStatusResponse> getMlStatus({bool refresh = false}) async {
    return mlStatus ?? const MlEngineStatusResponse();
  }
}

void main() {
  testWidgets('TagSuggestionsScreen shows minimum-examples guidance when fewer than 3 examples exist',
      (WidgetTester tester) async {
    final storage = _MemStorage();
    final api = _TagAndMlFakeApi(
      storage: storage,
      spaceRole: SpaceRole.owner,
      suggestionsResponse: const TagSuggestionsResponse(
        tagId: 'tag_1',
        tagName: 'sunset',
        positiveExampleCount: 2,
        rejectedExampleCount: 0,
        minExamplesRequired: 3,
        items: [],
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const TagSuggestionsScreen(
            tagId: 'tag_1',
            tagTitle: '#sunset',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Need at least 3 indexed examples'), findsOneWidget);
    expect(find.textContaining('Trained on 2 indexed photos'), findsOneWidget);
    expect(find.textContaining('Tag All'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('TagSuggestionsScreen supports sensitivity presets, single accept, reject, and Tag All for Editors/Owners',
      (WidgetTester tester) async {
    final storage = _MemStorage();
    final api = _TagAndMlFakeApi(
      storage: storage,
      spaceRole: SpaceRole.editor,
      suggestionsResponse: TagSuggestionsResponse(
        tagId: 'tag_1',
        tagName: 'sunset',
        positiveExampleCount: 4,
        rejectedExampleCount: 1,
        minExamplesRequired: 3,
        items: [
          TagSuggestionItem(media: _samplePhoto('m_1', 's1.jpg'), score: 0.88),
          TagSuggestionItem(media: _samplePhoto('m_2', 's2.jpg'), score: 0.74),
          TagSuggestionItem(media: _samplePhoto('m_3', 's3.jpg'), score: 0.65),
        ],
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const TagSuggestionsScreen(
            tagId: 'tag_1',
            tagTitle: '#sunset',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(api.requestedMinScores, [0.52]);
    expect(find.text('88%'), findsOneWidget);
    expect(find.text('74%'), findsOneWidget);
    expect(find.text('Tag All (3)'), findsOneWidget);

    // Switch sensitivity preset to Broad -> refetches with minScore 0.42
    await tester.tap(find.text('Broad'));
    await tester.pumpAndSettle();
    expect(api.requestedMinScores.last, 0.42);

    // Reject first candidate (m_1)
    await tester.ensureVisible(find.byIcon(Icons.close).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.close).first);
    await tester.pumpAndSettle();
    expect(api.rejectedBatches, [
      ['m_1'],
    ]);
    expect(find.text('88%'), findsNothing);
    expect(find.text('Tag All (2)'), findsOneWidget);
    expect(find.textContaining('2 rejected'), findsOneWidget);

    // Accept next candidate (m_2)
    await tester.ensureVisible(find.byIcon(Icons.check).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.check).first);
    await tester.pumpAndSettle();
    expect(api.acceptedBatches, [
      ['m_2'],
    ]);
    expect(find.text('74%'), findsNothing);
    expect(find.text('Tag All (1)'), findsOneWidget);
    expect(find.textContaining('Trained on 5 indexed photos'), findsOneWidget);

    // Tap Tag All for remaining candidate (m_3)
    await tester.tap(find.text('Tag All (1)'));
    await tester.pumpAndSettle();
    expect(api.acceptedBatches.last, ['m_3']);
    expect(find.textContaining('No matching suggestions right now'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('TagSuggestionsScreen hides accept/reject controls for Space Viewers',
      (WidgetTester tester) async {
    final storage = _MemStorage();
    final api = _TagAndMlFakeApi(
      storage: storage,
      spaceRole: SpaceRole.viewer,
      suggestionsResponse: TagSuggestionsResponse(
        tagId: 'tag_1',
        tagName: 'sunset',
        positiveExampleCount: 4,
        rejectedExampleCount: 0,
        minExamplesRequired: 3,
        items: [
          TagSuggestionItem(media: _samplePhoto('m_1', 's1.jpg'), score: 0.91),
        ],
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const TagSuggestionsScreen(
            tagId: 'tag_1',
            tagTitle: '#sunset',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('91%'), findsOneWidget);
    expect(find.textContaining('Tag All'), findsNothing);
    expect(find.byIcon(Icons.check), findsNothing);
    expect(find.byIcon(Icons.close), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('MlStatusCard renders ml-lite Text Fallback banner cleanly when primary ML is offline',
      (WidgetTester tester) async {
    final storage = _MemStorage();
    final api = _TagAndMlFakeApi(
      storage: storage,
      spaceRole: SpaceRole.owner,
      suggestionsResponse: const TagSuggestionsResponse(
        tagId: 't',
        tagName: 't',
        positiveExampleCount: 0,
        rejectedExampleCount: 0,
        minExamplesRequired: 3,
        items: [],
      ),
      mlStatus: const MlEngineStatusResponse(
        enabled: true,
        online: false,
        semanticSearchAvailable: true,
        textFallback: MlTextFallbackStatus(
          configured: true,
          online: true,
          active: true,
          device: 'cpu',
          model: 'siglip-base-onnx',
          compatibleWithSpace: true,
        ),
        spaceStats: MlSpaceStats(
          semanticEnabledInSpace: true,
          totalActiveMedia: 50,
          embeddedCount: 40,
          pendingCount: 10,
        ),
      ),
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          secureStorageProvider.overrideWithValue(storage),
          apiClientProvider.overrideWithValue(api),
          authProvider.overrideWith(_AuthedNotifier.new),
        ],
        child: MaterialApp(
          theme: buildAppTheme(Brightness.dark),
          home: const Scaffold(body: SingleChildScrollView(child: MlStatusCard())),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Offline'), findsOneWidget);
    expect(find.text('Text Fallback · CPU'), findsOneWidget);
    expect(
      find.textContaining('Semantic text search is active via Lite CPU fallback'),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });
}
