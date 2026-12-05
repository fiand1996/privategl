import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/config/app_version.dart';
import '../../core/models/auth_models.dart';
import '../../core/providers.dart';
import '../auth/auth_provider.dart';

const Duration _kMobileUpdateCacheTtl = Duration(hours: 12);
const Duration _kUpdateRemindLaterDuration = Duration(days: 3);

class AppVersionState {
  const AppVersionState({
    this.appVersion = kMobileAppVersion,
    this.buildNumber = kMobileBuildNumber,
    this.compatibility = CompatibilityLevel.unknown,
    this.latestRelease,
    this.checkingUpdate = false,
    this.lastCheckedAt,
    this.bannerDismissed = false,
    this.ignoredVersion,
    this.remindUntilMs,
  });

  final String appVersion;
  final String buildNumber;
  final CompatibilityLevel compatibility;
  final MobileReleaseInfo? latestRelease;
  final bool checkingUpdate;
  final DateTime? lastCheckedAt;
  final bool bannerDismissed;
  final String? ignoredVersion;
  final int? remindUntilMs;

  bool get hasMobileUpdate {
    final release = latestRelease;
    if (release == null) return false;
    return isComparableVersion(appVersion) &&
        isComparableVersion(release.version) &&
        compareSemver(release.version, appVersion) > 0;
  }

  bool get isReleaseDismissed {
    final release = latestRelease;
    if (release != null &&
        ignoredVersion != null &&
        normalizeSemverString(ignoredVersion!) ==
            normalizeSemverString(release.version)) {
      return true;
    }
    if (remindUntilMs != null &&
        DateTime.now().millisecondsSinceEpoch < remindUntilMs!) {
      return true;
    }
    return false;
  }

  bool get shouldShowBanner {
    switch (compatibility) {
      case CompatibilityLevel.mobileUpdateRequired:
        return true;
      case CompatibilityLevel.serverTooOld:
        return !bannerDismissed;
      case CompatibilityLevel.mobileUpdateRecommended:
        return !bannerDismissed && !isReleaseDismissed;
      case CompatibilityLevel.compatible:
      case CompatibilityLevel.unknown:
        return hasMobileUpdate && !bannerDismissed && !isReleaseDismissed;
    }
  }

  AppVersionState copyWith({
    String? appVersion,
    String? buildNumber,
    CompatibilityLevel? compatibility,
    MobileReleaseInfo? latestRelease,
    bool clearLatestRelease = false,
    bool? checkingUpdate,
    DateTime? lastCheckedAt,
    bool? bannerDismissed,
    String? ignoredVersion,
    int? remindUntilMs,
    bool clearRemindUntil = false,
  }) {
    return AppVersionState(
      appVersion: appVersion ?? this.appVersion,
      buildNumber: buildNumber ?? this.buildNumber,
      compatibility: compatibility ?? this.compatibility,
      latestRelease:
          clearLatestRelease ? null : (latestRelease ?? this.latestRelease),
      checkingUpdate: checkingUpdate ?? this.checkingUpdate,
      lastCheckedAt: lastCheckedAt ?? this.lastCheckedAt,
      bannerDismissed: bannerDismissed ?? this.bannerDismissed,
      ignoredVersion: ignoredVersion ?? this.ignoredVersion,
      remindUntilMs:
          clearRemindUntil ? null : (remindUntilMs ?? this.remindUntilMs),
    );
  }
}

final appVersionProvider =
    NotifierProvider<AppVersionNotifier, AppVersionState>(
  AppVersionNotifier.new,
);

class AppVersionNotifier extends Notifier<AppVersionState> {
  bool _initialized = false;

  @override
  AppVersionState build() {
    ref.listen<AuthState>(authProvider, (prev, next) {
      if (prev?.serverHealth != next.serverHealth || prev?.phase != next.phase) {
        final nextCompat = evaluateVersionCompatibility(
          appVersion: state.appVersion,
          serverHealth: next.serverHealth,
        );
        state = state.copyWith(compatibility: nextCompat);
      }
      if (next.phase == AuthPhase.authenticated &&
          prev?.phase != AuthPhase.authenticated) {
        Future.microtask(() => checkForUpdates(forceRefresh: false));
      }
    });

    final auth = ref.read(authProvider);
    final initialCompat = evaluateVersionCompatibility(
      appVersion: kMobileAppVersion,
      serverHealth: auth.serverHealth,
    );

    if (!_initialized) {
      _initialized = true;
      Future.microtask(_bootstrap);
    }

    return AppVersionState(
      appVersion: kMobileAppVersion,
      buildNumber: kMobileBuildNumber,
      compatibility: initialCompat,
    );
  }

  Future<void> _bootstrap() async {
    final storage = ref.read(secureStorageProvider);
    final native = await readNativeAppVersion();
    final storageResults = await Future.wait<Object?>([
      storage.readIgnoredMobileUpdateVersion(),
      storage.readMobileUpdateRemindUntilMs(),
      storage.readMobileUpdateCacheJson(),
    ]);
    final ignored = storageResults[0] as String?;
    final remindUntil = storageResults[1] as int?;
    final cachedRaw = storageResults[2] as String?;

    MobileReleaseInfo? cachedRelease;
    DateTime? cachedAt;
    if (cachedRaw != null && cachedRaw.isNotEmpty) {
      try {
        final decoded = jsonDecode(cachedRaw);
        if (decoded is Map<String, dynamic>) {
          final checkedAtMs = (decoded['checkedAtMs'] as num?)?.toInt();
          if (checkedAtMs != null) {
            cachedAt = DateTime.fromMillisecondsSinceEpoch(checkedAtMs);
          }
          final rel = decoded['release'];
          if (rel is Map<String, dynamic>) {
            cachedRelease = MobileReleaseInfo.fromJson(rel);
          }
        }
      } catch (_) {
        // Ignore corrupted cache entries.
      }
    }

    final auth = ref.read(authProvider);
    state = state.copyWith(
      appVersion: native.version,
      buildNumber: native.buildNumber,
      compatibility: evaluateVersionCompatibility(
        appVersion: native.version,
        serverHealth: auth.serverHealth,
      ),
      latestRelease: cachedRelease,
      lastCheckedAt: cachedAt,
      ignoredVersion: ignored,
      remindUntilMs: remindUntil,
    );

    if (auth.phase == AuthPhase.authenticated) {
      if (auth.serverHealth == null) {
        await ref.read(authProvider.notifier).refreshServerHealth();
      }
      await checkForUpdates(forceRefresh: false);
    }
  }

  Future<void> checkForUpdates({bool forceRefresh = false}) async {
    if (state.checkingUpdate) return;
    final last = state.lastCheckedAt;
    if (!forceRefresh &&
        last != null &&
        DateTime.now().difference(last) < _kMobileUpdateCacheTtl) {
      return;
    }

    state = state.copyWith(checkingUpdate: true);
    try {
      final api = ref.read(apiClientProvider);
      final storage = ref.read(secureStorageProvider);
      final latest = await api.fetchLatestMobileRelease();
      final now = DateTime.now();

      await storage.saveMobileUpdateCacheJson(
        jsonEncode({
          'checkedAtMs': now.millisecondsSinceEpoch,
          'release': latest?.toJson(),
        }),
      );

      state = state.copyWith(
        latestRelease: latest,
        clearLatestRelease: latest == null,
        lastCheckedAt: now,
        checkingUpdate: false,
      );
    } catch (_) {
      state = state.copyWith(checkingUpdate: false);
    }
  }

  void dismissForSession() {
    state = state.copyWith(bannerDismissed: true);
  }

  Future<void> snoozeBanner() async {
    final until =
        DateTime.now().add(_kUpdateRemindLaterDuration).millisecondsSinceEpoch;
    await ref.read(secureStorageProvider).saveMobileUpdateRemindUntilMs(until);
    state = state.copyWith(remindUntilMs: until, bannerDismissed: true);
  }

  Future<void> ignoreLatestVersion() async {
    final version = state.latestRelease?.version;
    if (version == null || version.isEmpty) {
      dismissForSession();
      return;
    }
    final normalized = normalizeSemverString(version);
    final storage = ref.read(secureStorageProvider);
    await storage.saveIgnoredMobileUpdateVersion(normalized);
    await storage.saveMobileUpdateRemindUntilMs(null);
    state = state.copyWith(
      ignoredVersion: normalized,
      clearRemindUntil: true,
      bannerDismissed: true,
    );
  }
}
