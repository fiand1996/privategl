import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/space_models.dart';
import '../../core/providers.dart';
import '../auth/auth_provider.dart';

class SpaceState {
  const SpaceState({
    this.spaces = const [],
    this.activeSpace,
    this.loading = false,
  });

  final List<SpaceRecord> spaces;
  final SpaceRecord? activeSpace;
  final bool loading;

  SpaceState copyWith({
    List<SpaceRecord>? spaces,
    SpaceRecord? activeSpace,
    bool? loading,
  }) {
    return SpaceState(
      spaces: spaces ?? this.spaces,
      activeSpace: activeSpace ?? this.activeSpace,
      loading: loading ?? this.loading,
    );
  }
}

final spaceProvider = NotifierProvider<SpaceNotifier, SpaceState>(
  SpaceNotifier.new,
);

class SpaceNotifier extends Notifier<SpaceState> {
  @override
  SpaceState build() {
    ref.listen<AuthState>(authProvider, (prev, next) {
      if (next.phase == AuthPhase.authenticated &&
          prev?.phase != AuthPhase.authenticated) {
        Future.microtask(loadSpaces);
      } else if (next.phase != AuthPhase.authenticated) {
        state = const SpaceState();
      }
    });
    if (ref.read(authProvider).phase == AuthPhase.authenticated) {
      Future.microtask(loadSpaces);
      return const SpaceState(loading: true);
    }
    return const SpaceState();
  }

  Future<void> loadSpaces() async {
    final api = ref.read(apiClientProvider);
    final storage = ref.read(secureStorageProvider);
    if (!api.hasAuth) {
      state = const SpaceState();
      return;
    }

    state = state.copyWith(loading: true);
    try {
      final list = await api.listSpaces();
      if (!ref.mounted) return;
      final storedId = api.activeSpaceId;
      SpaceRecord? active;
      if (storedId != null) {
        for (final s in list) {
          if (s.id == storedId) {
            active = s;
            break;
          }
        }
      }
      active ??= list.where((s) => s.isDefault).firstOrNull ?? list.firstOrNull;
      if (active != null) {
        api.setActiveSpaceId(active.id);
        await storage.saveActiveSpaceId(active.id);
        if (!ref.mounted) return;
      }
      state = SpaceState(spaces: list, activeSpace: active, loading: false);
    } catch (_) {
      if (!ref.mounted) return;
      state = state.copyWith(loading: false);
    }
  }

  Future<void> selectSpace(SpaceRecord space) async {
    if (state.activeSpace?.id == space.id) return;
    final api = ref.read(apiClientProvider);
    final storage = ref.read(secureStorageProvider);
    api.setActiveSpaceId(space.id);
    state = state.copyWith(activeSpace: space);
    await storage.saveActiveSpaceId(space.id);
  }
}
