import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../albums/albums_screen.dart';
import '../explore/explore_screen.dart';
import '../folders/folders_browser_screen.dart';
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

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeSpace = ref.watch(spaceProvider).activeSpace;
    final uploadState = ref.watch(uploadQueueProvider);

    const tabs = [
      TimelineScreen(),
      ExploreScreen(),
      AlbumsScreen(),
      FoldersBrowserScreen(embedded: true),
    ];

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 16,
        title: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: () => showSpaceSwitcherSheet(context),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Text(
                  activeSpace?.name ?? 'PrivateGL',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 4),
              Icon(
                Icons.keyboard_arrow_down_rounded,
                size: 20,
                color: p.contentMuted,
              ),
            ],
          ),
        ),
        actions: [
          if (uploadState.isProcessing)
            Padding(
              padding: const EdgeInsets.only(right: 6),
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
          IconButton(
            tooltip: 'Search',
            icon: const Icon(Icons.search),
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const SearchPage()),
              );
            },
          ),
          IconButton(
            tooltip: 'Upload Photos / Videos',
            icon: const Icon(Icons.add_photo_alternate_outlined),
            onPressed: () => showManualUploadSheet(context),
          ),
          IconButton(
            tooltip: 'Settings',
            icon: const Icon(Icons.settings_outlined),
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const SettingsScreen()),
              );
            },
          ),
        ],
      ),
      body: IndexedStack(
        index: _tabIndex,
        children: tabs,
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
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
