import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/auth_shell.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../albums/albums_screen.dart';
import '../auth/auth_provider.dart';
import '../explore/explore_screen.dart';
import '../folders/folders_browser_screen.dart';
import '../libraries/libraries_screen.dart';
import '../search/search_screen.dart';
import '../settings/settings_screen.dart';
import '../spaces/space_provider.dart';
import '../spaces/space_switcher_sheet.dart';
import '../timeline/timeline_screen.dart';
import '../upload/upload_sheet.dart';

class HomeShellScreen extends ConsumerStatefulWidget {
  const HomeShellScreen({super.key});

  @override
  ConsumerState<HomeShellScreen> createState() => _HomeShellScreenState();
}

class _HomeShellScreenState extends ConsumerState<HomeShellScreen> {
  int _tabIndex = 0;
  final Set<int> _activatedTabs = {0};
  String? _lastSpaceId;

  Future<void> _showAvatarMenu(BuildContext shellContext) async {
    await showGeneralDialog<void>(
      context: shellContext,
      barrierDismissible: true,
      barrierLabel: 'Close account menu',
      barrierColor: shellContext.palette.canvas.withValues(alpha: 0.35),
      transitionDuration: const Duration(milliseconds: 140),
      pageBuilder: (dialogCtx, _, _) {
        return _AvatarDropdownOverlay(
          onSwitchSpace: () {
            Navigator.of(dialogCtx).pop();
            if (shellContext.mounted) {
              showSpaceSwitcherSheet(shellContext);
            }
          },
          onOpenSettings: () {
            Navigator.of(dialogCtx).pop();
            if (shellContext.mounted) {
              Navigator.of(shellContext).push(
                MaterialPageRoute<void>(
                  builder: (_) => const SettingsScreen(),
                ),
              );
            }
          },
          onSignOut: () async {
            Navigator.of(dialogCtx).pop();
            await ref.read(authProvider.notifier).logout();
          },
        );
      },
      transitionBuilder: (ctx, animation, _, child) {
        final curved = CurvedAnimation(
          parent: animation,
          curve: Curves.easeOutCubic,
        );
        return FadeTransition(
          opacity: curved,
          child: ScaleTransition(
            scale: Tween<double>(begin: 0.95, end: 1.0).animate(curved),
            alignment: Alignment.topRight,
            child: child,
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeSpace = ref.watch(spaceProvider).activeSpace;
    final activeSpaceId = activeSpace?.id;
    if (activeSpaceId != _lastSpaceId) {
      _lastSpaceId = activeSpaceId;
      _activatedTabs
        ..clear()
        ..add(_tabIndex);
    }
    final auth = ref.watch(authProvider);
    final uploadState = ref.watch(uploadQueueProvider);
    final activeScan =
        ref.watch(sseProvider).activeScanForSpace(activeSpaceId);
    final username = auth.user?.username.trim() ?? '';
    final avatarInitial =
        username.isNotEmpty ? username[0].toUpperCase() : 'A';

    final tabs = [
      const TimelineScreen(),
      _activatedTabs.contains(1)
          ? const ExploreScreen()
          : const SizedBox.shrink(),
      _activatedTabs.contains(2)
          ? const AlbumsScreen()
          : const SizedBox.shrink(),
      _activatedTabs.contains(3)
          ? const FoldersBrowserScreen(embedded: true)
          : const SizedBox.shrink(),
    ];

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        bottom: PreferredSize(
          preferredSize: const Size.fromHeight(1),
          child: Divider(height: 1, thickness: 1, color: p.borderSubtle),
        ),
        title: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: () {
            if (_tabIndex != 0) {
              setState(() {
                _tabIndex = 0;
                _activatedTabs.add(0);
              });
            }
          },
          child: const Padding(
            padding: EdgeInsets.all(4),
            child: PrivateGlPinwheelLogo(size: 30),
          ),
        ),
        actions: [
          if (activeScan != null)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Tooltip(
                message:
                    'Scanning ${activeScan.libraryName}: ${activeScan.filesScanned} items',
                child: Material(
                  color: p.accent.withValues(alpha: 0.14),
                  shape: const StadiumBorder(),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const LibrariesScreen(),
                        ),
                      );
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 6,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          SizedBox(
                            width: 12,
                            height: 12,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: p.accent,
                            ),
                          ),
                          const SizedBox(width: 6),
                          Text(
                            '${activeScan.filesScanned}',
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: p.accent,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          if (uploadState.isProcessing)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  value: uploadState.activeProgress > 0
                      ? uploadState.activeProgress
                      : null,
                ),
              ),
            ),
          _NavbarIconButton(
            tooltip: 'Search',
            icon: Icons.search,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const SearchPage()),
              );
            },
          ),
          const SizedBox(width: 8),
          _NavbarIconButton(
            tooltip: 'Upload Photos / Videos',
            icon: Icons.add_photo_alternate_outlined,
            onTap: () => showManualUploadSheet(context),
          ),
          const SizedBox(width: 8),
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Tooltip(
              message: 'Account menu',
              child: Material(
                color: p.accent,
                shape: const CircleBorder(),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => _showAvatarMenu(context),
                  child: SizedBox(
                    width: 36,
                    height: 36,
                    child: Center(
                      child: Text(
                        avatarInitial,
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: p.accentForeground,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
      body: KeyedSubtree(
        key: ValueKey('space-${activeSpaceId ?? 'none'}'),
        child: IndexedStack(
          index: _tabIndex,
          children: tabs,
        ),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() {
          _tabIndex = idx;
          _activatedTabs.add(idx);
        }),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.photo_library_outlined),
            selectedIcon: Icon(Icons.photo_library),
            label: 'Photos',
          ),
          NavigationDestination(
            icon: Icon(Icons.explore_outlined),
            selectedIcon: Icon(Icons.explore),
            label: 'Explore',
          ),
          NavigationDestination(
            icon: Icon(Icons.collections_bookmark_outlined),
            selectedIcon: Icon(Icons.collections_bookmark),
            label: 'Albums',
          ),
          NavigationDestination(
            icon: Icon(Icons.folder_outlined),
            selectedIcon: Icon(Icons.folder),
            label: 'Folders',
          ),
        ],
      ),
    );
  }
}

class _NavbarIconButton extends StatelessWidget {
  const _NavbarIconButton({
    required this.tooltip,
    required this.icon,
    required this.onTap,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Tooltip(
      message: tooltip,
      child: Material(
        color: p.surface,
        shape: CircleBorder(side: BorderSide(color: p.borderDefault)),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: 36,
            height: 36,
            child: Icon(icon, size: 18, color: p.contentSecondary),
          ),
        ),
      ),
    );
  }
}

class _AvatarDropdownOverlay extends ConsumerWidget {
  const _AvatarDropdownOverlay({
    required this.onSwitchSpace,
    required this.onOpenSettings,
    required this.onSignOut,
  });

  final VoidCallback onSwitchSpace;
  final VoidCallback onOpenSettings;
  final VoidCallback onSignOut;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final spaceState = ref.watch(spaceProvider);
    final activeSpace = spaceState.activeSpace;
    final roleLabel = auth.usingApiKey
        ? 'API Key session'
        : '${auth.user?.role.value ?? 'user'} account';

    return SafeArea(
      child: Align(
        alignment: Alignment.topRight,
        child: Padding(
          padding: const EdgeInsets.only(top: kToolbarHeight + 6, right: 12),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: (MediaQuery.sizeOf(context).width - 24).clamp(180.0, 276.0),
            ),
            child: Material(
              color: p.elevated,
              elevation: 16,
              shadowColor: p.canvas.withValues(alpha: 0.65),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(22),
                side: BorderSide(color: p.borderDefault),
              ),
              clipBehavior: Clip.antiAlias,
              child: Padding(
                padding: const EdgeInsets.all(8),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: p.surface,
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            auth.user?.username ?? 'Connected User',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            roleLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              color: p.contentMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 6),
                    _MenuActionTile(
                      icon: Icons.workspaces_outlined,
                      label: activeSpace?.name ?? 'Switch Space',
                      subtitle: 'Active space · Tap to switch',
                      trailing: Icon(
                        Icons.swap_horiz_rounded,
                        size: 16,
                        color: p.accent,
                      ),
                      onTap: onSwitchSpace,
                    ),
                    _MenuActionTile(
                      icon: Icons.settings_outlined,
                      label: 'Settings',
                      onTap: onOpenSettings,
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Divider(
                        height: 1,
                        thickness: 1,
                        color: p.borderSubtle,
                      ),
                    ),
                    _MenuActionTile(
                      icon: Icons.logout,
                      label: 'Sign out',
                      color: p.danger,
                      onTap: onSignOut,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MenuActionTile extends StatelessWidget {
  const _MenuActionTile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.subtitle,
    this.trailing,
    this.color,
  });

  final IconData icon;
  final String label;
  final String? subtitle;
  final Widget? trailing;
  final Color? color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final fg = color ?? p.contentSecondary;

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        child: Row(
          children: [
            Icon(icon, size: 18, color: fg),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: color ?? p.contentPrimary,
                    ),
                  ),
                  if (subtitle != null) ...[
                    const SizedBox(height: 1),
                    Text(
                      subtitle!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 11,
                        color: p.contentMuted,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (trailing != null) ...[
              const SizedBox(width: 8),
              trailing!,
            ],
          ],
        ),
      ),
    );
  }
}
