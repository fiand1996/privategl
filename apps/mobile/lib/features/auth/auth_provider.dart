import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/auth_models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/api_exception.dart';
import '../../core/providers.dart';

enum AuthPhase {
  booting,
  needsServer,
  unauthenticated,
  authenticated,
}

class AuthState {
  const AuthState({
    required this.phase,
    this.serverUrl,
    this.serverVersion,
    this.serverHealth,
    this.user,
    this.deviceId = '',
    this.usingApiKey = false,
  });

  final AuthPhase phase;
  final String? serverUrl;
  final String? serverVersion;
  final HealthCheckStatus? serverHealth;
  final AuthUser? user;
  final String deviceId;
  final bool usingApiKey;

  AuthState copyWith({
    AuthPhase? phase,
    String? serverUrl,
    String? serverVersion,
    HealthCheckStatus? serverHealth,
    AuthUser? user,
    bool clearUser = false,
    String? deviceId,
    bool? usingApiKey,
  }) {
    return AuthState(
      phase: phase ?? this.phase,
      serverUrl: serverUrl ?? this.serverUrl,
      serverVersion: serverVersion ?? this.serverVersion,
      serverHealth: serverHealth ?? this.serverHealth,
      user: clearUser ? null : (user ?? this.user),
      deviceId: deviceId ?? this.deviceId,
      usingApiKey: usingApiKey ?? this.usingApiKey,
    );
  }
}

final authProvider = NotifierProvider<AuthNotifier, AuthState>(
  AuthNotifier.new,
);

class AuthNotifier extends Notifier<AuthState> {
  @override
  AuthState build() {
    ref.listen<int>(authExpiredSignalProvider, (_, next) {
      if (next > 0 && state.phase == AuthPhase.authenticated) {
        state = state.copyWith(
          phase: AuthPhase.unauthenticated,
          clearUser: true,
          usingApiKey: false,
        );
      }
    });
    Future.microtask(bootstrap);
    return const AuthState(phase: AuthPhase.booting);
  }

  Future<void> bootstrap() async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    final creds = await storage.readAll();

    if (!creds.hasServerUrl) {
      state = AuthState(
        phase: AuthPhase.needsServer,
        deviceId: creds.deviceId,
      );
      return;
    }

    api.configure(
      serverUrl: creds.serverUrl,
      accessToken: creds.accessToken,
      refreshToken: creds.refreshToken,
      apiKey: creds.apiKey,
      activeSpaceId: creds.activeSpaceId,
    );

    if (!creds.hasCredentials) {
      state = AuthState(
        phase: AuthPhase.unauthenticated,
        serverUrl: creds.serverUrl,
        deviceId: creds.deviceId,
      );
      return;
    }

    try {
      final user = await api.getMe();
      state = AuthState(
        phase: AuthPhase.authenticated,
        serverUrl: creds.serverUrl,
        user: user,
        deviceId: creds.deviceId,
        usingApiKey: creds.apiKey != null && creds.apiKey!.isNotEmpty,
      );
      Future.microtask(refreshServerHealth);
    } on ApiException catch (e) {
      if (e.statusCode == 401 || e.statusCode == 403) {
        await storage.clearAuth();
        state = AuthState(
          phase: AuthPhase.unauthenticated,
          serverUrl: creds.serverUrl,
          deviceId: creds.deviceId,
        );
      } else {
        // Offline / transient network error: preserve session if token exists
        state = AuthState(
          phase: AuthPhase.authenticated,
          serverUrl: creds.serverUrl,
          deviceId: creds.deviceId,
          usingApiKey: creds.apiKey != null && creds.apiKey!.isNotEmpty,
        );
      }
    }
  }

  Future<HealthCheckStatus> connectServer(String rawUrl) async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    final normalized = PrivateGlApiClient.normalizeServerUrl(rawUrl);
    final health = await api.checkHealth(normalized);
    await storage.saveServerUrl(normalized);
    api.configure(serverUrl: normalized);
    state = state.copyWith(
      phase: AuthPhase.unauthenticated,
      serverUrl: normalized,
      serverVersion: health.version,
      serverHealth: health,
      clearUser: true,
    );
    return health;
  }

  Future<void> refreshServerHealth() async {
    final url = state.serverUrl;
    if (url == null || url.isEmpty) return;
    final api = ref.read(apiClientProvider);
    try {
      final health = await api.checkHealth(url);
      if (state.serverUrl != url) return;
      state = state.copyWith(
        serverVersion: health.version,
        serverHealth: health,
      );
    } catch (_) {
      // Preserve session and existing health metadata when server is unreachable.
    }
  }

  Future<LoginOutcome> loginWithPassword({
    required String username,
    required String password,
  }) async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    final outcome = await api.login(username: username, password: password);
    if (outcome.requiresTwoFactor) {
      return outcome;
    }
    await _finishTokenLogin(storage, api, outcome);
    return outcome;
  }

  Future<void> verifyTwoFactor({
    required String challengeToken,
    required String code,
  }) async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    final outcome = await api.verifyTwoFactor(
      challengeToken: challengeToken,
      code: code,
    );
    await _finishTokenLogin(storage, api, outcome);
  }

  Future<void> completeOidcLogin(LoginOutcome outcome) async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    await _finishTokenLogin(storage, api, outcome);
  }

  Future<void> _finishTokenLogin(
    dynamic storage,
    PrivateGlApiClient api,
    LoginOutcome outcome,
  ) async {
    final token = outcome.token;
    if (token == null || token.isEmpty) {
      throw const ApiException(
        code: 'AUTH_FAILED',
        message: 'Server did not return an access token.',
      );
    }
    await storage.saveTokens(
      accessToken: token,
      refreshToken: outcome.refreshToken,
    );
    api.configure(
      serverUrl: state.serverUrl,
      accessToken: token,
      refreshToken: outcome.refreshToken,
    );
    state = state.copyWith(
      phase: AuthPhase.authenticated,
      user: outcome.user,
      usingApiKey: false,
    );
  }

  Future<void> loginWithApiKey(String rawApiKey) async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    final key = rawApiKey.trim();
    api.configure(serverUrl: state.serverUrl, apiKey: key);
    final user = await api.getMe();
    await storage.saveApiKey(key);
    state = state.copyWith(
      phase: AuthPhase.authenticated,
      user: user,
      usingApiKey: true,
    );
  }

  Future<void> resetServer() async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    await storage.clearAll();
    api.configure();
    state = AuthState(
      phase: AuthPhase.needsServer,
      deviceId: state.deviceId,
    );
  }

  void updateCurrentUser(AuthUser user) {
    state = state.copyWith(user: user);
  }

  void setServerHealth(HealthCheckStatus health) {
    state = state.copyWith(
      serverVersion: health.version,
      serverHealth: health,
    );
  }

  Future<void> logout() async {
    final storage = ref.read(secureStorageProvider);
    final api = ref.read(apiClientProvider);
    if (!state.usingApiKey) {
      await api.logout();
    }
    await storage.clearAuth();
    api.configure(serverUrl: state.serverUrl);
    state = state.copyWith(
      phase: AuthPhase.unauthenticated,
      clearUser: true,
      usingApiKey: false,
    );
  }
}
