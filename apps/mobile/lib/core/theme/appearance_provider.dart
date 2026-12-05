import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../features/auth/auth_provider.dart';
import '../models/auth_models.dart';
import '../providers.dart';

final appearanceProvider =
    NotifierProvider<AppearanceNotifier, AppearanceSettingsModel>(
  AppearanceNotifier.new,
);

extension AppThemePreferenceX on AppThemePreference {
  ThemeMode toFlutterThemeMode() {
    switch (this) {
      case AppThemePreference.dark:
        return ThemeMode.dark;
      case AppThemePreference.light:
        return ThemeMode.light;
      case AppThemePreference.system:
        return ThemeMode.system;
    }
  }
}

class AppearanceNotifier extends Notifier<AppearanceSettingsModel> {
  String? _syncedUserId;
  Timer? _persistTimer;
  bool _userModifiedBeforeSync = false;

  @override
  AppearanceSettingsModel build() {
    ref.onDispose(() => _persistTimer?.cancel());

    ref.listen<AuthState>(authProvider, (prev, next) {
      if (next.phase != AuthPhase.authenticated) {
        _syncedUserId = null;
        _userModifiedBeforeSync = false;
        return;
      }

      final user = next.user;
      if (user == null) return;
      if (_syncedUserId == user.id) return;

      _syncedUserId = user.id;
      final remote = user.appearance;
      if (remote != null && !_userModifiedBeforeSync && remote != state) {
        state = remote;
        _saveLocal(remote);
      } else if (remote == null && state != AppearanceSettingsModel.defaults) {
        // First time syncing this account if local custom choices already exist.
        _scheduleRemotePersist(state);
      }
    });

    Future.microtask(_loadLocal);
    return AppearanceSettingsModel.defaults;
  }

  Future<void> _loadLocal() async {
    try {
      final storage = ref.read(secureStorageProvider);
      final raw = await storage.readAppearanceJson();
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        final parsed = AppearanceSettingsModel.fromJson(decoded);
        if (!_userModifiedBeforeSync && parsed != state) {
          state = parsed;
        }
      }
    } catch (_) {
      // Ignore corrupt or unavailable local appearance storage.
    }
  }

  Future<void> _saveLocal(AppearanceSettingsModel next) async {
    try {
      await ref
          .read(secureStorageProvider)
          .saveAppearanceJson(jsonEncode(next.toJson()));
    } catch (_) {
      // Best-effort local persistence.
    }
  }

  void _update(AppearanceSettingsModel next) {
    if (next == state) return;
    _userModifiedBeforeSync = true;
    state = next;
    _saveLocal(next);
    _scheduleRemotePersist(next);
  }

  void _scheduleRemotePersist(AppearanceSettingsModel next) {
    final auth = ref.read(authProvider);
    if (auth.phase != AuthPhase.authenticated || auth.user == null) return;

    _persistTimer?.cancel();
    _persistTimer = Timer(const Duration(milliseconds: 250), () async {
      try {
        final updatedUser = await ref
            .read(apiClientProvider)
            .updateProfile(appearance: next);
        ref.read(authProvider.notifier).updateCurrentUser(updatedUser);
      } catch (_) {
        // Non-blocking fallback: local preference stays applied.
      }
    });
  }

  void setTheme(AppThemePreference theme) {
    _update(state.copyWith(theme: theme));
  }

  void setAccent(AccentPresetOption accent) {
    _update(state.copyWith(accent: accent));
  }

  void setCustomAccent(String hexColor) {
    if (!RegExp(r'^#[\da-fA-F]{6}$').hasMatch(hexColor.trim())) return;
    _update(
      state.copyWith(
        accent: AccentPresetOption.custom,
        customAccent: hexColor.trim(),
      ),
    );
  }

  void setDensity(UiDensityOption density) {
    _update(state.copyWith(density: density));
  }

  void resetAppearance() {
    _update(AppearanceSettingsModel.defaults);
  }
}
