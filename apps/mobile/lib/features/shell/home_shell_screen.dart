import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/auth_shell.dart';
import '../../core/config/app_version.dart';
import '../../core/models/auth_models.dart';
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
import '../version/version_provider.dart';

class HomeShellScreen extends ConsumerStatefulWidget {
  const HomeShellScreen({super.key});

  @override
  ConsumerState<HomeShellScreen> createState() => _HomeShellScreenState();
}

class _HomeShellScreenState extends ConsumerState<HomeShellScreen>
    with WidgetsBindingObserver {
  final _timelineKey = GlobalKey<TimelineScreenState>();
  final _foldersKey = GlobalKey<FoldersBrowserScreenState>();
  int _tabIndex = 0;
  final Set<int> _activatedTabs = {0};
  String? _lastSpaceId;
  DateTime _lastHealthCheckAt = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    Future.microtask(_refreshHealthIfDue);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _refreshHealthIfDue();
    }
  }

  void _refreshHealthIfDue() {
    final now = DateTime.now();
    if (now.difference(_lastHealthCheckAt) < const Duration(seconds: 60)) {
      return;
    }
    _lastHealthCheckAt = now;
    ref.read(authProvider.notifier).refreshServerHealth();
  }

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
    final versionState = ref.watch(appVersionProvider);
    final uploadState = ref.watch(uploadQueueProvider);
    final activeScan =
        ref.watch(sseProvider).activeScanForSpace(activeSpaceId);
    final username = auth.user?.username.trim() ?? '';
    final avatarInitial =
        username.isNotEmpty ? username[0].toUpperCase() : 'A';

    final tabs = [
      TimelineScreen(key: _timelineKey),
      _activatedTabs.contains(1)
          ? const ExploreScreen()
          : const SizedBox.shrink(),
      _activatedTabs.contains(2)
          ? const AlbumsScreen()
          : const SizedBox.shrink(),
      _activatedTabs.contains(3)
          ? FoldersBrowserScreen(key: _foldersKey, embedded: true)
          : const SizedBox.shrink(),
    ];

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_tabIndex == 0 &&
            (_timelineKey.currentState?.handleBackPress() ?? false)) {
          return;
        }
        if (_tabIndex == 3 &&
            (_foldersKey.currentState?.handleBackPress() ?? false)) {
          return;
        }
        if (_tabIndex != 0) {
          setState(() {
            _tabIndex = 0;
            _activatedTabs.add(0);
          });
          return;
        }
        SystemNavigator.pop();
      },
      child: Scaffold(
      appBar: AppBar(
        titleSpacing: 12,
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
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const PrivateGlPinwheelLogo(size: 28),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    'PrivateGL',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.3,
                      color: p.contentPrimary,
                    ),
                  ),
                ),
              ],
            ),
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
      body: Column(
        children: [
          if (versionState.shouldShowBanner)
            _VersionNoticeBanner(
              versionState: versionState,
              serverHealth: auth.serverHealth,
              onDownload: () {
                final url = versionState.latestRelease?.apkDownloadUrl ??
                    versionState.latestRelease?.releaseUrl ??
                    'https://github.com/$kGithubRepo/releases';
                openExternalReleaseUrl(context, url);
              },
              onSnooze: () =>
                  ref.read(appVersionProvider.notifier).snoozeBanner(),
              onDismiss: () =>
                  ref.read(appVersionProvider.notifier).dismissForSession(),
            ),
          Expanded(
            child: KeyedSubtree(
              key: ValueKey('space-${activeSpaceId ?? 'none'}'),
              child: IndexedStack(
                index: _tabIndex,
                children: tabs,
              ),
            ),
          ),
        ],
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

class _VersionNoticeBanner extends StatelessWidget {
  const _VersionNoticeBanner({
    required this.versionState,
    required this.serverHealth,
    required this.onDownload,
    required this.onSnooze,
    required this.onDismiss,
  });

  final AppVersionState versionState;
  final HealthCheckStatus? serverHealth;
  final VoidCallback onDownload;
  final VoidCallback onSnooze;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final compat = versionState.compatibility;
    final latestVer = versionState.latestRelease?.version;
    final serverVer = serverHealth?.version;

    final Color tone;
    final IconData icon;
    final String title;
    final String detail;
    final bool canDismiss;
    final bool showUpdateAction;

    switch (compat) {
      case CompatibilityLevel.mobileUpdateRequired:
        tone = p.danger;
        icon = Icons.system_update_alt_rounded;
        title = 'Mobile update required';
        detail = serverHealth?.minMobileVersion != null
            ? 'Server v${normalizeSemverString(serverVer ?? '0.0.0')} requires Mobile v${normalizeSemverString(serverHealth!.minMobileVersion!)}+.'
            : 'Please update PrivateGL Mobile to match this server.';
        canDismiss = false;
        showUpdateAction = true;
      case CompatibilityLevel.serverTooOld:
        tone = p.warning;
        icon = Icons.dns_outlined;
        title = 'Server update recommended';
        detail =
            'Server v${normalizeSemverString(serverVer ?? '0.0.0')} is older than v$kMinSupportedServerVersion+. Some features may be limited.';
        canDismiss = true;
        showUpdateAction = false;
      case CompatibilityLevel.compatible:
      case CompatibilityLevel.unknown:
        tone = p.info;
        icon = Icons.new_releases_outlined;
        title = 'PrivateGL Mobile v$latestVer ready';
        detail = 'Installed v${versionState.appVersion}. Tap Update to download.';
        canDismiss = true;
        showUpdateAction = true;
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(14, 8, 12, 8),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.12),
        border: Border(
          bottom: BorderSide(color: tone.withValues(alpha: 0.35)),
        ),
      ),
      child: Row(
        children: [
          Icon(icon, size: 18, color: tone),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                Text(
                  detail,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11,
                    color: p.contentSecondary,
                  ),
                ),
              ],
            ),
          ),
          if (showUpdateAction) ...[
            const SizedBox(width: 6),
            TextButton(
              onPressed: onDownload,
              style: TextButton.styleFrom(
                foregroundColor: tone,
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text(
                'Update',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
              ),
            ),
          ],
          if (canDismiss)
            IconButton(
              tooltip: 'Dismiss notice',
              onPressed: showUpdateAction ? onSnooze : onDismiss,
              style: IconButton.styleFrom(
                padding: const EdgeInsets.all(4),
                minimumSize: const Size(28, 28),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              icon: Icon(Icons.close, size: 16, color: p.contentMuted),
            ),
        ],
      ),
    );
  }
}
