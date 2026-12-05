import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/appearance_provider.dart';
import 'features/auth/auth_provider.dart';
import 'features/auth/login_screen.dart';
import 'features/server_setup/server_setup_screen.dart';
import 'features/shell/home_shell_screen.dart';

class _RouterRefreshNotifier extends ChangeNotifier {
  void trigger() => notifyListeners();
}

final _routerProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _RouterRefreshNotifier();
  ref.listen<AuthState>(authProvider, (_, _) => refreshNotifier.trigger());
  ref.onDispose(refreshNotifier.dispose);

  return GoRouter(
    initialLocation: '/boot',
    refreshListenable: refreshNotifier,
    redirect: (ctx, state) {
      final phase = ref.read(authProvider).phase;
      final loc = state.matchedLocation;

      switch (phase) {
        case AuthPhase.booting:
          return loc == '/boot' ? null : '/boot';
        case AuthPhase.needsServer:
          return loc == '/server' ? null : '/server';
        case AuthPhase.unauthenticated:
          return loc == '/login' ? null : '/login';
        case AuthPhase.authenticated:
          return loc == '/' ? null : '/';
      }
    },
    routes: [
      GoRoute(
        path: '/boot',
        builder: (ctx, state) => const Scaffold(
          body: Center(child: CircularProgressIndicator()),
        ),
      ),
      GoRoute(
        path: '/server',
        builder: (ctx, state) => const ServerSetupScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (ctx, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/',
        builder: (ctx, state) => const HomeShellScreen(),
      ),
    ],
  );
});

class PrivateGlMobileApp extends ConsumerWidget {
  const PrivateGlMobileApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final router = ref.watch(_routerProvider);
    final appearance = ref.watch(appearanceProvider);
    return MaterialApp.router(
      title: 'PrivateGL',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(Brightness.light, appearance: appearance),
      darkTheme: buildAppTheme(Brightness.dark, appearance: appearance),
      themeMode: appearance.theme.toFlutterThemeMode(),
      routerConfig: router,
    );
  }
}
