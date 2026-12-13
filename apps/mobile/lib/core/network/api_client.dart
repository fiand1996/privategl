import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../models/album_models.dart';
import '../models/auth_models.dart';
import '../models/enums.dart';
import '../models/explore_models.dart';
import '../models/folder_models.dart';
import '../models/library_models.dart';
import '../models/map_models.dart';
import '../models/media_models.dart';
import '../models/search_models.dart';
import '../models/space_models.dart';
import '../config/app_version.dart';
import '../storage/secure_store.dart';
import '../../common/widgets/paginated_directory_view.dart';
import 'api_exception.dart';

class PrivateGlApiClient {
  PrivateGlApiClient({
    required this.storage,
    this.onAuthExpired,
  }) {
    _dio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 60),
        sendTimeout: const Duration(minutes: 5),
        headers: {
          'Content-Type': 'application/json',
          'X-Client-Type': 'mobile',
          'User-Agent': _buildUserAgent(),
        },
      ),
    );
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: _handleRequest,
        onError: _handleError,
      ),
    );
  }

  final SecureTokenStorage storage;
  final void Function()? onAuthExpired;
  late final Dio _dio;

  String? _serverUrl;
  String? _accessToken;
  String? _refreshToken;
  String? _apiKey;
  String? _activeSpaceId;
  Completer<bool>? _refreshCompleter;

  String? get serverUrl => _serverUrl;
  String? get activeSpaceId => _activeSpaceId;
  bool get hasAuth =>
      (_accessToken != null && _accessToken!.isNotEmpty) ||
      (_apiKey != null && _apiKey!.isNotEmpty);
  bool get supportsSse =>
      _serverUrl != null && _serverUrl!.isNotEmpty && hasAuth;

  void configure({
    String? serverUrl,
    String? accessToken,
    String? refreshToken,
    String? apiKey,
    String? activeSpaceId,
  }) {
    _serverUrl = serverUrl != null ? normalizeServerUrl(serverUrl) : null;
    _accessToken = accessToken;
    _refreshToken = refreshToken;
    _apiKey = apiKey;
    _activeSpaceId = activeSpaceId;
  }

  void setActiveSpaceId(String? spaceId) {
    _activeSpaceId = spaceId;
  }

  static String _buildUserAgent() {
    if (Platform.isAndroid) return 'PrivateGL-Mobile/1.0 (Android)';
    if (Platform.isIOS) return 'PrivateGL-Mobile/1.0 (iOS)';
    return 'PrivateGL-Mobile/1.0 (${Platform.operatingSystem})';
  }

  static String normalizeServerUrl(String raw) {
    var trimmed = raw.trim();
    while (trimmed.endsWith('/')) {
      trimmed = trimmed.substring(0, trimmed.length - 1);
    }
    if (trimmed.endsWith('/api/v1')) {
      trimmed = trimmed.substring(0, trimmed.length - '/api/v1'.length);
    }
    return trimmed;
  }

  String get _apiBase {
    final base = serverUrl;
    if (base == null || base.isEmpty) {
      throw const ApiException(
        code: 'NO_SERVER',
        message: 'Server URL is not configured.',
      );
    }
    return '$base/api/v1';
  }

  Map<String, String> get authHeaders {
    final headers = <String, String>{};
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      headers['X-API-Key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      headers['Authorization'] = 'Bearer $_accessToken';
    }
    if (_activeSpaceId != null && _activeSpaceId!.isNotEmpty) {
      headers['X-Space-Id'] = _activeSpaceId!;
    }
    return headers;
  }

  String buildThumbnailUrl(
    String mediaId, {
    String size = 'medium',
    String? cacheKey,
  }) {
    final params = <String, String>{'size': size};
    if (cacheKey != null && cacheKey.isNotEmpty) params['v'] = cacheKey;
    if (_activeSpaceId != null && _activeSpaceId!.isNotEmpty) {
      params['space_id'] = _activeSpaceId!;
    }
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    return Uri.parse('$_apiBase/photos/$mediaId/thumbnail')
        .replace(queryParameters: params)
        .toString();
  }

  String buildFileUrl(
    String mediaId, {
    String? cacheKey,
    int? maxWidth,
  }) {
    final params = <String, String>{};
    if (cacheKey != null && cacheKey.isNotEmpty) params['v'] = cacheKey;
    if (maxWidth != null) params['maxWidth'] = '$maxWidth';
    if (_activeSpaceId != null && _activeSpaceId!.isNotEmpty) {
      params['space_id'] = _activeSpaceId!;
    }
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    return Uri.parse('$_apiBase/photos/$mediaId/file')
        .replace(queryParameters: params)
        .toString();
  }

  String buildThumbnailCacheKey(
    String mediaId, {
    String size = 'medium',
    String? cacheKey,
  }) =>
      'thumb:${_activeSpaceId ?? ''}:$mediaId:$size:${cacheKey ?? ''}';

  String buildFileCacheKey(
    String mediaId, {
    String? cacheKey,
    int? maxWidth,
  }) =>
      'file:${_activeSpaceId ?? ''}:$mediaId:${maxWidth ?? 'orig'}:${cacheKey ?? ''}';

  String buildPersonAvatarCacheKey(String personId, {String? cacheKey}) =>
      'avatar:${_activeSpaceId ?? ''}:$personId:${cacheKey ?? ''}';

  String buildFaceCropCacheKey(String faceId) =>
      'face_crop:${_activeSpaceId ?? ''}:$faceId';

  static bool _isAuthBypassPath(String path) =>
      path.contains('/auth/login') ||
      path.contains('/auth/2fa/verify') ||
      path.contains('/auth/refresh') ||
      path.contains('/auth/logout') ||
      path.contains('/health');

  static bool _isTokenExpiredOrExpiring(
    String? token, {
    Duration leeway = const Duration(seconds: 60),
  }) {
    if (token == null || token.isEmpty) return false;
    final parts = token.split('.');
    if (parts.length != 3) return false;
    try {
      final normalized = base64Url.normalize(parts[1]);
      final payloadJson = utf8.decode(base64Url.decode(normalized));
      final payload = jsonDecode(payloadJson);
      if (payload is! Map<String, dynamic>) return false;
      final exp = payload['exp'];
      if (exp is! num) return false;
      final expiryMs = (exp * 1000).round();
      final cutoffMs = DateTime.now().add(leeway).millisecondsSinceEpoch;
      return expiryMs <= cutoffMs;
    } catch (_) {
      return false;
    }
  }

  /// Proactively refreshes an expired or soon-to-expire JWT so image loaders
  /// (CachedNetworkImage, VideoPlayer, WebView) receive a valid token without 401s.
  Future<void> ensureFreshSession() async {
    if (_serverUrl == null || _serverUrl!.isEmpty) return;
    if ((_apiKey == null || _apiKey!.isEmpty) &&
        _refreshToken != null &&
        _refreshToken!.isNotEmpty &&
        _isTokenExpiredOrExpiring(_accessToken)) {
      await _refreshAccessToken();
    }
  }

  String _buildSpaceAuthAssetUrl(String endpointPath, {String? cacheKey}) {
    final params = <String, String>{};
    if (cacheKey != null && cacheKey.isNotEmpty) params['v'] = cacheKey;
    if (_activeSpaceId != null && _activeSpaceId!.isNotEmpty) {
      params['space_id'] = _activeSpaceId!;
    }
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      params['api_key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      params['token'] = _accessToken!;
    }
    return Uri.parse('$_apiBase$endpointPath')
        .replace(queryParameters: params)
        .toString();
  }

  String buildPersonAvatarUrl(String personId, {String? cacheKey}) =>
      _buildSpaceAuthAssetUrl('/people/$personId/avatar', cacheKey: cacheKey);

  String buildFaceCropUrl(String faceId) =>
      _buildSpaceAuthAssetUrl('/people/faces/$faceId/crop');

  Future<void> _handleRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    if (!_isAuthBypassPath(options.path)) {
      await ensureFreshSession();
    }
    options.headers['X-Client-Type'] = 'mobile';
    if (!options.uri.isAbsolute && _serverUrl != null) {
      options.baseUrl = _apiBase;
    }
    if (_apiKey != null && _apiKey!.isNotEmpty) {
      options.headers['X-API-Key'] = _apiKey!;
    } else if (_accessToken != null && _accessToken!.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $_accessToken';
    }
    if (_activeSpaceId != null && _activeSpaceId!.isNotEmpty) {
      options.headers['X-Space-Id'] = _activeSpaceId!;
    }
    handler.next(options);
  }

  Future<void> _handleError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final status = err.response?.statusCode;
    final path = err.requestOptions.path;
    final alreadyRetried = err.requestOptions.extra['_retried'] == true;
    final skipRefresh = _isAuthBypassPath(path);

    if (status == 401 &&
        !alreadyRetried &&
        !skipRefresh &&
        (_apiKey == null || _apiKey!.isEmpty) &&
        _refreshToken != null &&
        _refreshToken!.isNotEmpty) {
      final refreshed = await _refreshAccessToken();
      if (refreshed) {
        final opts = err.requestOptions;
        opts.extra['_retried'] = true;
        opts.headers['Authorization'] = 'Bearer $_accessToken';
        try {
          final response = await _dio.fetch<dynamic>(opts);
          handler.resolve(response);
          return;
        } on DioException catch (retryErr) {
          handler.next(retryErr);
          return;
        }
      }
    }
    handler.next(err);
  }

  Future<bool> _refreshAccessToken() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }
    final completer = Completer<bool>();
    _refreshCompleter = completer;

    try {
      final refreshDio = Dio(
        BaseOptions(
          baseUrl: _apiBase,
          connectTimeout: const Duration(seconds: 10),
          receiveTimeout: const Duration(seconds: 15),
          headers: {
            'Content-Type': 'application/json',
            'X-Client-Type': 'mobile',
          },
        ),
      );
      final res = await refreshDio.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': _refreshToken},
      );
      final data = _unwrapData<Map<String, dynamic>>(res.data);
      final nextToken = data['token'] as String?;
      final nextRefresh = data['refreshToken'] as String?;
      if (nextToken == null || nextToken.isEmpty) {
        await storage.clearAuth();
        onAuthExpired?.call();
        completer.complete(false);
        return false;
      }
      _accessToken = nextToken;
      if (nextRefresh != null && nextRefresh.isNotEmpty) {
        _refreshToken = nextRefresh;
      }
      await storage.saveTokens(
        accessToken: nextToken,
        refreshToken: _refreshToken,
      );
      completer.complete(true);
      return true;
    } on DioException catch (err) {
      final code = err.response?.statusCode;
      if (code == 401 || code == 403) {
        _accessToken = null;
        _refreshToken = null;
        await storage.clearAuth();
        onAuthExpired?.call();
      }
      completer.complete(false);
      return false;
    } catch (_) {
      completer.complete(false);
      return false;
    } finally {
      _refreshCompleter = null;
    }
  }

  T _unwrapData<T>(dynamic raw) {
    if (raw is Map<String, dynamic>) {
      if (raw['success'] == false) {
        final err = raw['error'] as Map<String, dynamic>? ?? const {};
        throw ApiException(
          code: err['code'] as String? ?? 'REQUEST_FAILED',
          message: err['message'] as String? ?? 'Request failed',
          details: err['details'] is Map<String, dynamic>
              ? err['details'] as Map<String, dynamic>
              : null,
        );
      }
      return raw['data'] as T;
    }
    throw const ApiException(
      code: 'INVALID_RESPONSE',
      message: 'Unexpected response format from server.',
    );
  }

  ApiException _mapDioError(DioException err) {
    final data = err.response?.data;
    if (data is Map<String, dynamic> && data['error'] is Map<String, dynamic>) {
      final errorMap = data['error'] as Map<String, dynamic>;
      return ApiException(
        code: errorMap['code'] as String? ?? 'REQUEST_FAILED',
        message: errorMap['message'] as String? ??
            err.message ??
            'Network request failed',
        statusCode: err.response?.statusCode,
        details: errorMap['details'] is Map<String, dynamic>
            ? errorMap['details'] as Map<String, dynamic>
            : null,
      );
    }
    if (err.type == DioExceptionType.connectionTimeout ||
        err.type == DioExceptionType.receiveTimeout) {
      return const ApiException(
        code: 'TIMEOUT',
        message: 'Connection timed out. Check your server URL or network.',
      );
    }
    return ApiException(
      code: 'NETWORK_ERROR',
      message: err.message ?? 'Failed to reach server.',
      statusCode: err.response?.statusCode,
    );
  }

  Future<T> _get<T>(
    String path, {
    Map<String, dynamic>? query,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        '$_apiBase$path',
        queryParameters: query,
      );
      return _unwrapData<T>(res.data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> _post<T>(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase$path',
        data: data,
        queryParameters: query,
      );
      return _unwrapData<T>(res.data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> _patch<T>(
    String path, {
    Object? data,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(
        '$_apiBase$path',
        data: data,
      );
      return _unwrapData<T>(res.data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> _delete<T>(
    String path, {
    Map<String, dynamic>? query,
  }) async {
    try {
      final res = await _dio.delete<Map<String, dynamic>>(
        '$_apiBase$path',
        queryParameters: query,
      );
      return _unwrapData<T>(res.data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ---- Endpoints ----

  Future<Stream<String>> openSseLines(CancelToken cancelToken) async {
    await ensureFreshSession();
    final query = <String, dynamic>{};
    if (_accessToken != null && _accessToken!.isNotEmpty) {
      query['token'] = _accessToken!;
    } else if (_apiKey != null && _apiKey!.isNotEmpty) {
      query['api_key'] = _apiKey!;
    }

    final res = await _dio.get<ResponseBody>(
      '$_apiBase/events',
      queryParameters: query.isEmpty ? null : query,
      cancelToken: cancelToken,
      options: Options(
        responseType: ResponseType.stream,
        receiveTimeout: Duration.zero,
        headers: const {
          'Accept': 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
      ),
    );
    final body = res.data;
    if (body == null) return const Stream<String>.empty();
    return body.stream
        .cast<List<int>>()
        .transform(utf8.decoder)
        .transform(const LineSplitter());
  }

  Future<HealthCheckStatus> checkHealth(String rawServerUrl) async {
    final normalized = normalizeServerUrl(rawServerUrl);
    final probeDio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 12),
        receiveTimeout: const Duration(seconds: 12),
      ),
    );
    try {
      final res =
          await probeDio.get<Map<String, dynamic>>('$normalized/api/v1/health');
      final data = _unwrapData<Map<String, dynamic>>(res.data);
      return HealthCheckStatus.fromJson(data);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<LoginOutcome> login({
    required String username,
    required String password,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/auth/login',
      data: {'username': username, 'password': password},
    );
    return LoginOutcome.fromJson(data);
  }

  Future<LoginOutcome> verifyTwoFactor({
    required String challengeToken,
    required String code,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/auth/2fa/verify',
      data: {'challengeToken': challengeToken, 'code': code},
    );
    return LoginOutcome.fromJson(data);
  }

  Future<OidcPublicConfig> getOidcPublicConfig() async {
    final data = await _get<Map<String, dynamic>>('/auth/oidc/config');
    return OidcPublicConfig.fromJson(data);
  }

  String buildOidcMobileLoginUrl() {
    final base = _serverUrl ?? '';
    return '$base/api/v1/auth/oidc/login?client=mobile';
  }

  Future<AuthUser> getMe() async {
    final data = await _get<Map<String, dynamic>>('/auth/me');
    return AuthUser.fromJson(data);
  }

  Future<AuthUser> updateProfile({
    String? username,
    String? email,
    String? currentPassword,
    String? newPassword,
    AppearanceSettingsModel? appearance,
  }) async {
    final body = <String, dynamic>{};
    if (username != null) body['username'] = username;
    if (email != null) body['email'] = email;
    if (currentPassword != null) body['currentPassword'] = currentPassword;
    if (newPassword != null) body['newPassword'] = newPassword;
    if (appearance != null) body['appearance'] = appearance.toJson();

    final data = await _patch<Map<String, dynamic>>('/auth/profile', data: body);
    return AuthUser.fromJson(data);
  }

  Future<List<UserSessionRecord>> listSessions() async {
    final data = await _get<List<dynamic>>('/auth/sessions');
    return data
        .whereType<Map<String, dynamic>>()
        .map(UserSessionRecord.fromJson)
        .toList();
  }

  Future<void> revokeSession(String sessionId) async {
    await _delete<Map<String, dynamic>>('/auth/sessions/$sessionId');
  }

  Future<void> revokeOtherSessions() async {
    await _delete<Map<String, dynamic>>('/auth/sessions');
  }

  Future<void> logout() async {
    try {
      await _post<Map<String, dynamic>>(
        '/auth/logout',
        data: _refreshToken != null ? {'refreshToken': _refreshToken} : const {},
      );
    } catch (_) {
      // Ignore logout errors while clearing local session
    }
  }

  Future<List<SpaceRecord>> listSpaces() async {
    final data = await _get<List<dynamic>>('/spaces');
    return data.whereType<Map<String, dynamic>>().map(SpaceRecord.fromJson).toList();
  }

  Future<SpaceRecord> createSpace({
    required String name,
    String? description,
    SpaceMlPreset mlPreset = SpaceMlPreset.photography,
    SpaceMlConfig? mlConfig,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/spaces',
      data: {
        'name': name,
        if (description != null && description.trim().isNotEmpty)
          'description': description.trim(),
        'mlPreset': mlPreset.value,
        if (mlConfig != null) 'mlConfig': mlConfig.toJson(),
      },
    );
    return SpaceRecord.fromJson(data);
  }

  Future<SpaceRecord> updateSpace(
    String id, {
    String? name,
    String? description,
    bool? isDefault,
    SpaceMlPreset? mlPreset,
    SpaceMlConfig? mlConfig,
  }) async {
    final body = <String, dynamic>{};
    if (name != null) body['name'] = name;
    if (description != null) body['description'] = description;
    if (isDefault != null) body['isDefault'] = isDefault;
    if (mlPreset != null) body['mlPreset'] = mlPreset.value;
    if (mlConfig != null) body['mlConfig'] = mlConfig.toJson();
    final data = await _patch<Map<String, dynamic>>('/spaces/$id', data: body);
    return SpaceRecord.fromJson(data);
  }

  Future<List<LibraryRecord>> listLibraries() async {
    final data = await _get<List<dynamic>>('/libraries');
    return data
        .whereType<Map<String, dynamic>>()
        .map(LibraryRecord.fromJson)
        .toList();
  }

  Future<BrowseFilesystemResponse> browseServerFilesystem({
    String? path,
  }) async {
    final query = <String, dynamic>{};
    if (path != null && path.trim().isNotEmpty) {
      query['path'] = path.trim();
    }
    final data = await _get<Map<String, dynamic>>(
      '/libraries/browse-fs',
      query: query.isEmpty ? null : query,
    );
    return BrowseFilesystemResponse.fromJson(data);
  }

  Future<LibraryRecord> createLibrary({
    required String name,
    String? path,
    bool autoScan = false,
  }) async {
    final body = <String, dynamic>{
      'name': name.trim(),
      'autoScan': autoScan,
    };
    if (path != null && path.trim().isNotEmpty) {
      body['path'] = path.trim();
    }
    final data = await _post<Map<String, dynamic>>('/libraries', data: body);
    return LibraryRecord.fromJson(data);
  }

  Future<LibraryRecord> updateLibrary(
    String id, {
    String? name,
    bool? isEnabled,
    bool? autoScan,
  }) async {
    final body = <String, dynamic>{};
    if (name != null) body['name'] = name;
    if (isEnabled != null) body['isEnabled'] = isEnabled;
    if (autoScan != null) body['autoScan'] = autoScan;
    final data = await _patch<Map<String, dynamic>>('/libraries/$id', data: body);
    return LibraryRecord.fromJson(data);
  }

  Future<void> triggerLibraryScan(
    String id, {
    ScanType scanType = ScanType.incremental,
  }) async {
    await _post<Map<String, dynamic>>(
      '/libraries/$id/scan',
      data: {'scanType': scanType.value},
    );
  }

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
    final query = <String, dynamic>{
      'limit': limit,
      'dateGrouping': dateGrouping.value,
      'view': view.value,
    };
    if (cursor != null && cursor.isNotEmpty) query['cursor'] = cursor;
    if (favoriteOnly == true) query['favoriteOnly'] = 'true';
    if (hasOcr == true) query['hasOcr'] = 'true';
    if (rating != null) query['rating'] = rating;
    if (minRating != null) query['minRating'] = minRating;
    if (mediaType != null) query['mediaType'] = mediaType.value;
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    if (searchType != null) query['searchType'] = searchType.value;
    if (similarToId != null && similarToId.isNotEmpty) {
      query['similarToId'] = similarToId;
    }
    if (albumId != null && albumId.isNotEmpty) query['albumId'] = albumId;
    if (topic != null) query['topic'] = topic.value;
    if (north != null) query['north'] = north;
    if (south != null) query['south'] = south;
    if (east != null) query['east'] = east;
    if (west != null) query['west'] = west;
    if (locationCity != null && locationCity.isNotEmpty) {
      query['locationCity'] = locationCity;
    }
    if (locationState != null && locationState.isNotEmpty) {
      query['locationState'] = locationState;
    }
    if (locationCountry != null && locationCountry.isNotEmpty) {
      query['locationCountry'] = locationCountry;
    }
    if (cameraMake != null && cameraMake.isNotEmpty) {
      query['cameraMake'] = cameraMake;
    }
    if (cameraModel != null && cameraModel.isNotEmpty) {
      query['cameraModel'] = cameraModel;
    }
    if (lensModel != null && lensModel.isNotEmpty) {
      query['lensModel'] = lensModel;
    }
    if (focalLength != null) query['focalLength'] = focalLength;
    if (aperture != null) query['aperture'] = aperture;
    if (iso != null) query['iso'] = iso;
    if (tagId != null && tagId.isNotEmpty) query['tagId'] = tagId;
    if (personId != null && personId.isNotEmpty) query['personId'] = personId;
    if (personIds != null && personIds.isNotEmpty) {
      query['personIds'] = personIds.join(',');
    }
    if (dateFrom != null && dateFrom.isNotEmpty) query['dateFrom'] = dateFrom;
    if (dateTo != null && dateTo.isNotEmpty) query['dateTo'] = dateTo;

    final data = await _get<Map<String, dynamic>>(
      '/photos/timeline',
      query: query,
    );
    return MediaTimelineResponse.fromJson(data);
  }

  Future<MediaGearFilterOptionsResponse> getGearFilterOptions({
    MediaTimelineView view = MediaTimelineView.library,
    bool favoriteOnly = false,
  }) async {
    final query = <String, dynamic>{'view': view.value};
    if (favoriteOnly) query['favoriteOnly'] = 'true';
    final data = await _get<Map<String, dynamic>>(
      '/photos/filter-options',
      query: query,
    );
    return MediaGearFilterOptionsResponse.fromJson(data);
  }

  Future<MediaLocationFilterOptionsResponse> getLocationFilterOptions() async {
    final data = await _get<Map<String, dynamic>>('/photos/location-options');
    return MediaLocationFilterOptionsResponse.fromJson(data);
  }

  Future<MlEngineStatusResponse> getMlStatus({bool refresh = false}) async {
    final data = await _get<Map<String, dynamic>>(
      '/ml/status',
      query: refresh ? const {'refresh': '1'} : null,
    );
    return MlEngineStatusResponse.fromJson(data);
  }

  Future<int> triggerMlIndex() async {
    final data = await _post<Map<String, dynamic>>('/ml/index');
    return (data['queuedCount'] as num?)?.toInt() ?? 0;
  }

  Future<MapClustersResponse> getMapClusters({
    int zoom = 3,
    double? north,
    double? south,
    double? east,
    double? west,
  }) async {
    final query = <String, dynamic>{'zoom': zoom};
    if (north != null) query['north'] = north;
    if (south != null) query['south'] = south;
    if (east != null) query['east'] = east;
    if (west != null) query['west'] = west;
    final data = await _get<Map<String, dynamic>>(
      '/photos/map-clusters',
      query: query,
    );
    return MapClustersResponse.fromJson(data);
  }

  Future<FolderBrowseResponse> browseFolders({
    required String libraryId,
    String? path,
    String? cursor,
    int limit = 120,
    FolderSortOption sort = FolderSortOption.nameAsc,
    String? search,
  }) async {
    final query = <String, dynamic>{
      'libraryId': libraryId,
      'limit': limit,
      'sort': sort.value,
    };
    if (path != null && path.isNotEmpty) query['path'] = path;
    if (cursor != null && cursor.isNotEmpty) query['cursor'] = cursor;
    if (search != null && search.trim().isNotEmpty) query['q'] = search.trim();
    final data = await _get<Map<String, dynamic>>('/folders/browse', query: query);
    return FolderBrowseResponse.fromJson(data);
  }

  Future<FolderEntryRecord> createFolder({
    required String libraryId,
    String? parentPath,
    required String name,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/folders/mkdir',
      data: {
        'libraryId': libraryId,
        if (parentPath != null && parentPath.isNotEmpty)
          'parentPath': parentPath,
        'name': name.trim(),
      },
    );
    return FolderEntryRecord.fromJson(data);
  }

  Future<RenameFileResult> renameFile({
    required String libraryId,
    required String mediaId,
    required String newFilename,
  }) async {
    final data = await _patch<Map<String, dynamic>>(
      '/folders/file/rename',
      data: {
        'libraryId': libraryId,
        'mediaId': mediaId,
        'newFilename': newFilename.trim(),
      },
    );
    return RenameFileResult.fromJson(data);
  }

  Future<RenameFolderResult> renameFolder({
    required String libraryId,
    required String path,
    required String newName,
  }) async {
    final data = await _patch<Map<String, dynamic>>(
      '/folders/rename',
      data: {
        'libraryId': libraryId,
        'path': path,
        'newName': newName.trim(),
      },
    );
    return RenameFolderResult.fromJson(data);
  }

  Future<MoveEntriesResult> moveFolderEntries({
    required String sourceLibraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    required String targetLibraryId,
    String? targetPath,
    String conflictStrategy = 'rename',
  }) async {
    final body = <String, dynamic>{
      'sourceLibraryId': sourceLibraryId,
      'folderPaths': folderPaths,
      'mediaIds': mediaIds,
      'targetLibraryId': targetLibraryId,
      'conflictStrategy': conflictStrategy,
    };
    if (targetPath != null && targetPath.isNotEmpty) {
      body['targetPath'] = targetPath;
    }
    final data =
        await _post<Map<String, dynamic>>('/folders/entries/move', data: body);
    return MoveEntriesResult.fromJson(data);
  }

  Future<CopyEntriesResult> copyFolderEntries({
    required String sourceLibraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    required String targetLibraryId,
    String? targetPath,
    String conflictStrategy = 'rename',
  }) async {
    final body = <String, dynamic>{
      'sourceLibraryId': sourceLibraryId,
      'folderPaths': folderPaths,
      'mediaIds': mediaIds,
      'targetLibraryId': targetLibraryId,
      'conflictStrategy': conflictStrategy,
    };
    if (targetPath != null && targetPath.isNotEmpty) {
      body['targetPath'] = targetPath;
    }
    final data =
        await _post<Map<String, dynamic>>('/folders/entries/copy', data: body);
    return CopyEntriesResult.fromJson(data);
  }

  Future<DeleteEntriesResult> deleteFolderEntries({
    required String libraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    bool deleteNonMedia = false,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/folders/entries/delete',
      data: {
        'libraryId': libraryId,
        'folderPaths': folderPaths,
        'mediaIds': mediaIds,
        'deleteNonMedia': deleteNonMedia,
      },
    );
    return DeleteEntriesResult.fromJson(data);
  }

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
    final body = <String, dynamic>{
      'libraryId': libraryId,
      'folderPaths': folderPaths,
      'mediaIds': mediaIds,
    };
    if (isFavorite != null) body['isFavorite'] = isFavorite;
    if (rating != null) body['rating'] = rating;
    if (tagsToAdd != null && tagsToAdd.isNotEmpty) {
      body['tagsToAdd'] = tagsToAdd;
    }
    if (tagsToRemove != null && tagsToRemove.isNotEmpty) {
      body['tagsToRemove'] = tagsToRemove;
    }
    if (peopleToAdd != null && peopleToAdd.isNotEmpty) {
      body['peopleToAdd'] = peopleToAdd;
    }
    if (peopleToRemove != null && peopleToRemove.isNotEmpty) {
      body['peopleToRemove'] = peopleToRemove;
    }
    final data = await _post<Map<String, dynamic>>(
      '/folders/entries/metadata',
      data: body,
    );
    return UpdateEntriesMetadataResult.fromJson(data);
  }

  Future<File> downloadFolderEntriesZip({
    required String libraryId,
    List<String> folderPaths = const [],
    List<String> mediaIds = const [],
    String? archiveName,
    void Function(int received, int total)? onProgress,
  }) async {
    final baseDir = await getTemporaryDirectory();
    final rawName = (archiveName?.trim().isNotEmpty ?? false)
        ? archiveName!.trim()
        : 'privategl-files-${DateTime.now().millisecondsSinceEpoch}.zip';
    final cleanBase = rawName.replaceAll(RegExp(r'[^\w.\-()]'), '_');
    final finalName = cleanBase.toLowerCase().endsWith('.zip')
        ? cleanBase
        : '$cleanBase.zip';
    final targetPath = p.join(baseDir.path, finalName);

    try {
      final res = await _dio.post<ResponseBody>(
        '$_apiBase/folders/entries/download-zip',
        data: {
          'libraryId': libraryId,
          'folderPaths': folderPaths,
          'mediaIds': mediaIds,
          'archiveName': finalName,
        },
        options: Options(
          responseType: ResponseType.stream,
          receiveTimeout: const Duration(minutes: 10),
          headers: {
            ...authHeaders,
            'X-Client-Type': 'mobile',
          },
        ),
        onReceiveProgress: onProgress,
      );
      final stream = res.data?.stream;
      if (stream == null) {
        throw const ApiException(
          code: 'EMPTY_ZIP',
          message: 'Downloaded ZIP archive is empty',
        );
      }
      final file = File(targetPath);
      final sink = file.openWrite();
      var totalBytes = 0;
      try {
        await for (final chunk in stream) {
          totalBytes += chunk.length;
          sink.add(chunk);
        }
        await sink.flush();
      } finally {
        await sink.close();
      }
      if (totalBytes == 0) {
        if (await file.exists()) await file.delete();
        throw const ApiException(
          code: 'EMPTY_ZIP',
          message: 'Downloaded ZIP archive is empty',
        );
      }
      return file;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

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
    final body = <String, dynamic>{'ids': ids};
    if (isFavorite != null) body['isFavorite'] = isFavorite;
    if (isArchived != null) body['isArchived'] = isArchived;
    if (isTrashed != null) body['isTrashed'] = isTrashed;
    if (rating != null) body['rating'] = rating;
    if (tagsToAdd != null && tagsToAdd.isNotEmpty) {
      body['tagsToAdd'] = tagsToAdd;
    }
    if (tagsToRemove != null && tagsToRemove.isNotEmpty) {
      body['tagsToRemove'] = tagsToRemove;
    }
    if (peopleToAdd != null && peopleToAdd.isNotEmpty) {
      body['peopleToAdd'] = peopleToAdd;
    }
    if (peopleToRemove != null && peopleToRemove.isNotEmpty) {
      body['peopleToRemove'] = peopleToRemove;
    }
    if (takenAt != null) body['takenAt'] = takenAt;
    await _post<dynamic>('/photos/bulk', data: body);
  }

  Future<void> deleteMediaPermanently(List<String> ids) async {
    await _post<dynamic>('/photos/delete', data: {'ids': ids});
  }

  Future<void> emptyTrash() async {
    await _delete<dynamic>('/photos/trash');
  }

  Future<MediaItemRecord> getMediaById(String id) async {
    final data = await _get<Map<String, dynamic>>('/photos/$id');
    return MediaItemRecord.fromJson(data);
  }

  Future<MediaItemRecord> updateMedia(
    String id, {
    bool? isFavorite,
    int? rating,
    String? title,
    String? description,
    List<String>? tagIds,
    bool? isArchived,
    bool? isTrashed,
    bool? isSphere360,
  }) async {
    final body = <String, dynamic>{};
    if (isFavorite != null) body['isFavorite'] = isFavorite;
    if (rating != null) body['rating'] = rating;
    if (title != null) body['title'] = title;
    if (description != null) body['description'] = description;
    if (tagIds != null) body['tagIds'] = tagIds;
    if (isArchived != null) body['isArchived'] = isArchived;
    if (isTrashed != null) body['isTrashed'] = isTrashed;
    if (isSphere360 != null) body['isSphere360'] = isSphere360;
    final data = await _patch<Map<String, dynamic>>('/photos/$id', data: body);
    return MediaItemRecord.fromJson(data);
  }

  Future<void> assignPersonFace(
    String mediaId, {
    String? personId,
    String? newPersonName,
  }) async {
    await _post<dynamic>(
      '/people/media/$mediaId/faces',
      data: {
        'personId': ?personId,
        if (newPersonName != null && newPersonName.trim().isNotEmpty)
          'newPersonName': newPersonName.trim(),
      },
    );
  }

  Future<void> unassignPersonFace(String faceId) async {
    await _post<dynamic>('/people/faces/$faceId/unassign');
  }

  Future<void> removePersonFace(String faceId) async {
    await _delete<dynamic>('/people/faces/$faceId');
  }

  Future<TagRecord> createTag(String name) async {
    final data = await _post<Map<String, dynamic>>(
      '/tags',
      data: {'name': name.trim()},
    );
    return TagRecord.fromJson(data);
  }

  Future<List<TagRecord>> getMediaTagSuggestions(
    String mediaId, {
    int limit = 12,
  }) async {
    final data = await _get<Map<String, dynamic>>(
      '/tags/media/$mediaId/suggestions',
      query: {'limit': limit},
    );
    final rawItems = data['items'] as List<dynamic>? ?? const [];
    final tags = <TagRecord>[];
    for (final entry in rawItems) {
      if (entry is Map<String, dynamic>) {
        final rawTag = entry['tag'];
        if (rawTag is Map<String, dynamic>) {
          tags.add(TagRecord.fromJson(rawTag));
        }
      }
    }
    return tags;
  }

  Future<TagSuggestionsResponse> getTagSuggestions(
    String tagId, {
    int limit = 48,
    double minScore = 0.52,
  }) async {
    final data = await _get<Map<String, dynamic>>(
      '/tags/$tagId/suggestions',
      query: {
        'limit': limit,
        'minScore': minScore,
      },
    );
    return TagSuggestionsResponse.fromJson(data);
  }

  Future<int> acceptTagSuggestions(
    String tagId,
    List<String> mediaIds,
  ) async {
    final data = await _post<Map<String, dynamic>>(
      '/tags/$tagId/suggestions/accept',
      data: {'mediaIds': mediaIds},
    );
    return (data['affectedCount'] as num?)?.toInt() ?? mediaIds.length;
  }

  Future<int> rejectTagSuggestions(
    String tagId,
    List<String> mediaIds,
  ) async {
    final data = await _post<Map<String, dynamic>>(
      '/tags/$tagId/suggestions/reject',
      data: {'mediaIds': mediaIds},
    );
    return (data['affectedCount'] as num?)?.toInt() ?? mediaIds.length;
  }

  Future<PersonSummaryRecord> createPerson(String name) async {
    final data = await _post<Map<String, dynamic>>(
      '/people',
      data: {'name': name.trim()},
    );
    return PersonSummaryRecord.fromJson(data);
  }

  Future<PersonSummaryRecord> updatePerson(
    String id, {
    String? name,
  }) async {
    final data = await _patch<Map<String, dynamic>>(
      '/people/$id',
      data: {
        if (name != null) 'name': name.trim(),
      },
    );
    return PersonSummaryRecord.fromJson(data);
  }

  Future<PersonSummaryRecord> mergePeople({
    required List<String> sourcePersonIds,
    required String targetPersonId,
  }) async {
    final data = await _post<Map<String, dynamic>>(
      '/people/merge',
      data: {
        'sourcePersonIds': sourcePersonIds,
        'targetPersonId': targetPersonId,
      },
    );
    return PersonSummaryRecord.fromJson(data);
  }

  Future<UnassignedFacesPage> listUnassignedFaces({
    int page = 1,
    int limit = 60,
  }) async {
    final data = await _get<Map<String, dynamic>>(
      '/people/unassigned',
      query: {'page': page, 'limit': limit},
    );
    final pagination = data['pagination'] as Map<String, dynamic>? ?? const {};
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(UnassignedFaceRecord.fromJson)
        .toList();
    return UnassignedFacesPage(
      items: items,
      total: (pagination['total'] as num?)?.toInt() ?? items.length,
      hasNext: pagination['hasNext'] as bool? ?? false,
    );
  }

  Future<void> assignExistingFace(
    String faceId, {
    String? personId,
    String? newPersonName,
  }) async {
    await _post<dynamic>(
      '/people/faces/$faceId/assign',
      data: {
        'personId': ?personId,
        if (newPersonName != null && newPersonName.trim().isNotEmpty)
          'newPersonName': newPersonName.trim(),
      },
    );
  }

  Future<DuplicatesResponse> getDuplicates() async {
    final data = await _get<Map<String, dynamic>>('/explore/duplicates');
    return DuplicatesResponse.fromJson(data);
  }

  Future<PixelDuplicatesResponse> getPixelDuplicates() async {
    final data = await _get<Map<String, dynamic>>('/explore/pixel-duplicates');
    return PixelDuplicatesResponse.fromJson(data);
  }

  Future<NearDuplicatesResponse> getNearDuplicates() async {
    final data = await _get<Map<String, dynamic>>('/explore/near-duplicates');
    return NearDuplicatesResponse.fromJson(data);
  }

  Future<BackfillHashesResult> backfillDuplicateHashes() async {
    final data =
        await _post<Map<String, dynamic>>('/explore/duplicates/backfill-hashes');
    return BackfillHashesResult.fromJson(data);
  }

  Future<BackfillPerceptualHashesResult> backfillPerceptualHashes() async {
    final data = await _post<Map<String, dynamic>>(
      '/explore/duplicates/backfill-perceptual-hashes',
    );
    return BackfillPerceptualHashesResult.fromJson(data);
  }

  Future<DismissDuplicateGroupResponse> dismissDuplicateGroup(
    List<String> mediaIds,
  ) async {
    final data = await _post<Map<String, dynamic>>(
      '/explore/duplicates/dismiss',
      data: {'mediaIds': mediaIds},
    );
    return DismissDuplicateGroupResponse.fromJson(data);
  }

  static const _mediaSaveChannel =
      MethodChannel('dev.privategl.mobile/media_save');

  Future<String> saveMediaToPublicFolder(
    String mediaId, {
    required String filename,
    required String mimeType,
    void Function(int received, int total)? onProgress,
  }) async {
    final safeName = p.basename(filename).replaceAll(RegExp(r'[^\w.\-()]'), '_');
    if (Platform.isAndroid) {
      final tempFile = await downloadMediaFile(
        mediaId,
        filename: safeName,
        saveToDownloads: false,
        onProgress: onProgress,
      );
      try {
        final savedLocation =
            await _mediaSaveChannel.invokeMethod<String>(
          'saveToPublicGallery',
          {
            'filePath': tempFile.path,
            'fileName': safeName,
            'mimeType': mimeType,
          },
        );
        return savedLocation ?? 'Pictures/PrivateGL/$safeName';
      } finally {
        try {
          if (await tempFile.exists()) {
            await tempFile.delete();
          }
        } catch (_) {
          // Best-effort temp cleanup
        }
      }
    }

    final saved = await downloadMediaFile(
      mediaId,
      filename: safeName,
      saveToDownloads: true,
      onProgress: onProgress,
    );
    return saved.path;
  }

  Future<File> downloadMediaFile(
    String mediaId, {
    required String filename,
    bool saveToDownloads = false,
    void Function(int received, int total)? onProgress,
  }) async {
    final baseDir = saveToDownloads
        ? (await getDownloadsDirectory() ??
            await getApplicationDocumentsDirectory())
        : await getTemporaryDirectory();
    final safeName = p.basename(filename).replaceAll(RegExp(r'[^\w.\-()]'), '_');
    final targetPath = p.join(baseDir.path, '${mediaId}_$safeName');
    try {
      await _dio.download(
        '$_apiBase/photos/$mediaId/file',
        targetPath,
        queryParameters: {'download': '1', 'original': '1'},
        onReceiveProgress: onProgress,
      );
      return File(targetPath);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<File> downloadMediaZip(
    List<String> ids, {
    String? filename,
    void Function(int received, int total)? onProgress,
  }) async {
    final baseDir = await getTemporaryDirectory();
    final rawName = (filename?.trim().isNotEmpty ?? false)
        ? filename!.trim()
        : 'privategl-${DateTime.now().millisecondsSinceEpoch}.zip';
    final cleanBase = rawName.replaceAll(RegExp(r'[^\w.\-()]'), '_');
    final finalName = cleanBase.toLowerCase().endsWith('.zip')
        ? cleanBase
        : '$cleanBase.zip';
    final targetPath = p.join(baseDir.path, finalName);

    try {
      final res = await _dio.post<ResponseBody>(
        '$_apiBase/photos/download-zip',
        data: {
          'ids': ids,
          'filename': finalName,
        },
        options: Options(
          responseType: ResponseType.stream,
          receiveTimeout: const Duration(minutes: 10),
          headers: {
            ...authHeaders,
            'X-Client-Type': 'mobile',
          },
        ),
        onReceiveProgress: onProgress,
      );
      final stream = res.data?.stream;
      if (stream == null) {
        throw const ApiException(
          code: 'EMPTY_ZIP',
          message: 'Downloaded ZIP archive is empty',
        );
      }
      final file = File(targetPath);
      final sink = file.openWrite();
      var totalBytes = 0;
      try {
        await for (final chunk in stream) {
          totalBytes += chunk.length;
          sink.add(chunk);
        }
        await sink.flush();
      } finally {
        await sink.close();
      }
      if (totalBytes == 0) {
        await file.delete().catchError((_) => file);
        throw const ApiException(
          code: 'EMPTY_ZIP',
          message: 'Downloaded ZIP archive is empty',
        );
      }
      return file;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<AlbumsListResponse> listAlbums({
    AlbumType? type,
    int page = 1,
    int limit = 48,
    String? search,
    AlbumSortBy sortBy = AlbumSortBy.createdAt,
    SortOrder sortOrder = SortOrder.desc,
  }) async {
    final query = <String, dynamic>{
      'page': page,
      'limit': limit,
      'sortBy': sortBy.value,
      'sortOrder': sortOrder.value,
    };
    if (type != null) query['type'] = type.value;
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    final data = await _get<Map<String, dynamic>>('/albums', query: query);
    return AlbumsListResponse.fromJson(data);
  }

  Future<AlbumRecord> createAlbum({
    required String name,
    String? description,
    List<String>? mediaIds,
    Map<String, dynamic>? smartQuery,
  }) async {
    final body = <String, dynamic>{'name': name};
    if (description != null && description.trim().isNotEmpty) {
      body['description'] = description.trim();
    }
    if (mediaIds != null && mediaIds.isNotEmpty) {
      body['mediaIds'] = mediaIds;
    }
    if (smartQuery != null) body['smartQuery'] = smartQuery;
    final data = await _post<Map<String, dynamic>>('/albums', data: body);
    return AlbumRecord.fromJson(data);
  }

  Future<AlbumRecord> updateAlbum(
    String id, {
    String? name,
    String? description,
    List<String>? addMediaIds,
    List<String>? removeMediaIds,
  }) async {
    final body = <String, dynamic>{};
    if (name != null) body['name'] = name;
    if (description != null) body['description'] = description;
    if (addMediaIds != null && addMediaIds.isNotEmpty) {
      body['addMediaIds'] = addMediaIds;
    }
    if (removeMediaIds != null && removeMediaIds.isNotEmpty) {
      body['removeMediaIds'] = removeMediaIds;
    }
    final data = await _patch<Map<String, dynamic>>('/albums/$id', data: body);
    return AlbumRecord.fromJson(data);
  }

  Future<void> deleteAlbum(String id) async {
    await _delete<dynamic>('/albums/$id');
  }

  Future<ExploreHighlightsResponse> getExploreHighlights() async {
    final data = await _get<Map<String, dynamic>>('/explore/highlights');
    return ExploreHighlightsResponse.fromJson(data);
  }

  Future<ExploreDuplicatesSummaryResponse> getExploreDuplicatesSummary() async {
    final data =
        await _get<Map<String, dynamic>>('/explore/duplicates/summary');
    return ExploreDuplicatesSummaryResponse.fromJson(data);
  }

  Future<ExplorePeopleSummaryResponse> getExplorePeopleSummary() async {
    final data = await _get<Map<String, dynamic>>('/explore/people-summary');
    return ExplorePeopleSummaryResponse.fromJson(data);
  }

  Future<GearStatsSummary> getExploreGear() async {
    final data = await _get<Map<String, dynamic>>('/explore/gear');
    return GearStatsSummary.fromJson(data);
  }

  Future<MomentsListResponse> listMoments() async {
    final now = DateTime.now();
    final localDate =
        '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
    final tzOffsetMinutes = -now.timeZoneOffset.inMinutes;
    final data = await _get<Map<String, dynamic>>(
      '/moments',
      query: {
        'localDate': localDate,
        'tzOffsetMinutes': tzOffsetMinutes,
      },
    );
    return MomentsListResponse.fromJson(data);
  }

  Future<MomentDetailResponse> getMomentDetail(
    String key, {
    String? cursor,
    int limit = 60,
  }) async {
    final tzOffsetMinutes = -DateTime.now().timeZoneOffset.inMinutes;
    final query = <String, dynamic>{
      'tzOffsetMinutes': tzOffsetMinutes,
      'limit': limit,
    };
    if (cursor != null && cursor.isNotEmpty) query['cursor'] = cursor;
    final data = await _get<Map<String, dynamic>>(
      '/moments/${Uri.encodeComponent(key)}',
      query: query,
    );
    return MomentDetailResponse.fromJson(data);
  }

  Future<void> dismissMoment(String key) async {
    await _post<dynamic>('/moments/${Uri.encodeComponent(key)}/dismiss');
  }

  Future<PaginatedDirectoryPage<PersonSummaryRecord>> listPeople({
    int page = 1,
    int limit = 60,
    String? search,
  }) async {
    final query = <String, dynamic>{'page': page, 'limit': limit};
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    final data = await _get<Map<String, dynamic>>('/people', query: query);
    final pagination = data['pagination'] as Map<String, dynamic>? ?? const {};
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PersonSummaryRecord.fromJson)
        .toList();
    return PaginatedDirectoryPage(
      items: items,
      hasNext: pagination['hasNext'] as bool? ?? false,
      total: (pagination['total'] as num?)?.toInt(),
    );
  }

  Future<PaginatedDirectoryPage<PlaceSummary>> listPlaces({
    int page = 1,
    int limit = 60,
    String? search,
  }) async {
    final query = <String, dynamic>{'page': page, 'limit': limit};
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    final data =
        await _get<Map<String, dynamic>>('/explore/places', query: query);
    final pagination = data['pagination'] as Map<String, dynamic>? ?? const {};
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PlaceSummary.fromJson)
        .toList();
    return PaginatedDirectoryPage(
      items: items,
      hasNext: pagination['hasNext'] as bool? ?? false,
      total: (pagination['total'] as num?)?.toInt(),
    );
  }

  Future<PaginatedDirectoryPage<TagRecord>> listTags({
    int page = 1,
    int limit = 60,
    String? search,
  }) async {
    final query = <String, dynamic>{'page': page, 'limit': limit};
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }
    final data = await _get<Map<String, dynamic>>('/tags', query: query);
    final pagination = data['pagination'] as Map<String, dynamic>? ?? const {};
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(TagRecord.fromJson)
        .toList();
    return PaginatedDirectoryPage(
      items: items,
      hasNext: pagination['hasNext'] as bool? ?? false,
      total: (pagination['total'] as num?)?.toInt(),
    );
  }

  Future<MediaItemRecord> uploadFile({
    required String libraryId,
    String? targetPath,
    required File file,
    required String filename,
    void Function(int sent, int total)? onProgress,
  }) async {
    final fileSize = await file.length();
    final query = <String, dynamic>{'libraryId': libraryId};
    if (targetPath != null && targetPath.isNotEmpty) {
      query['path'] = targetPath;
    }

    try {
      final res = await _dio.post<Map<String, dynamic>>(
        '$_apiBase/folders/upload',
        queryParameters: query,
        data: file.openRead(),
        options: Options(
          headers: {
            ...authHeaders,
            'X-Client-Type': 'mobile',
            'Content-Type': 'application/octet-stream',
            'Content-Length': fileSize,
            'X-File-Name': Uri.encodeComponent(filename),
          },
        ),
        onSendProgress: onProgress,
      );
      final data = _unwrapData<Map<String, dynamic>>(res.data);
      return MediaItemRecord.fromJson(data['item'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<MobileReleaseInfo?> fetchLatestMobileRelease() async {
    final githubDio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 6),
        receiveTimeout: const Duration(seconds: 6),
        headers: {
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'PrivateGL-Mobile/$kMobileAppVersion',
        },
      ),
    );
    try {
      final res = await githubDio.get<List<dynamic>>(
        'https://api.github.com/repos/$kGithubRepo/releases',
        queryParameters: {'per_page': 20},
      );
      final list = res.data;
      if (list == null) return null;
      for (final raw in list) {
        if (raw is! Map<String, dynamic>) continue;
        if (raw['draft'] == true || raw['prerelease'] == true) continue;
        final tag = (raw['tag_name'] as String?)?.trim() ?? '';
        if (!tag.toLowerCase().startsWith('mobile-v')) continue;
        final version = normalizeSemverString(tag);
        if (!isComparableVersion(version)) continue;

        String? preferredApkUrl;
        String? fallbackApkUrl;
        final assets = raw['assets'];
        if (assets is List) {
          for (final asset in assets) {
            if (asset is! Map<String, dynamic>) continue;
            final name = (asset['name'] as String?)?.toLowerCase() ?? '';
            final url = asset['browser_download_url'] as String?;
            if (!name.endsWith('.apk') || url == null || url.isEmpty) continue;
            if (name.contains('arm64-v8a')) {
              preferredApkUrl = url;
              break;
            }
            if (name.contains('universal')) {
              preferredApkUrl ??= url;
            } else {
              fallbackApkUrl ??= url;
            }
          }
        }

        return MobileReleaseInfo(
          tagName: tag,
          version: version,
          releaseUrl: (raw['html_url'] as String?) ??
              'https://github.com/$kGithubRepo/releases/tag/$tag',
          apkDownloadUrl: preferredApkUrl ?? fallbackApkUrl,
          releaseName: raw['name'] as String?,
          publishedAt: raw['published_at'] as String?,
        );
      }
    } catch (_) {
      // Silent degradation when offline or GitHub rate-limited.
    }
    return null;
  }
}
