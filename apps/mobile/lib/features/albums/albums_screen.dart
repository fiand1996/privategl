import 'dart:async';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/web_underline_tab_bar.dart';
import '../../core/models/album_models.dart';
import '../../core/models/enums.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../spaces/space_provider.dart';
import 'album_detail_screen.dart';
import 'widgets/album_dialogs.dart';
import 'widgets/album_grid_card.dart';

class AlbumsScreen extends ConsumerStatefulWidget {
  const AlbumsScreen({super.key});

  @override
  ConsumerState<AlbumsScreen> createState() => _AlbumsScreenState();
}

class _AlbumsScreenState extends ConsumerState<AlbumsScreen> {
  final _searchCtrl = TextEditingController();
  Timer? _searchDebounce;

  AlbumType _selectedType = AlbumType.directory;
  AlbumSortBy _sortBy = AlbumSortBy.createdAt;
  List<AlbumRecord> _albums = const [];
  AlbumTabCounts _counts = const AlbumTabCounts();
  int _page = 1;
  bool _hasNext = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;
  String? _lastSpaceId;
  bool _initialLoadDispatched = false;
  int _loadSeq = 0;
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _sseReloadTimer;

  @override
  void initState() {
    super.initState();
    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.albumUpdated ||
          evt.event == SseEventType.mediaDeleted ||
          evt.event == SseEventType.scanCompleted) {
        _sseReloadTimer?.cancel();
        _sseReloadTimer = Timer(
          const Duration(milliseconds: 350),
          () {
            if (mounted) _load(silent: true);
          },
        );
      }
    });
    final spaceState = ref.read(spaceProvider);
    final initialSpaceId = spaceState.activeSpace?.id;
    if (initialSpaceId != null) {
      _lastSpaceId = initialSpaceId;
      _initialLoadDispatched = true;
      Future.microtask(() => _load());
    } else if (!spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(() => _load());
    }
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    _sseReloadTimer?.cancel();
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load({bool append = false, bool silent = false}) async {
    final int seq;
    if (append) {
      if (_loadingMore || !_hasNext) return;
      seq = _loadSeq;
      setState(() => _loadingMore = true);
    } else {
      seq = ++_loadSeq;
      if (!silent || _albums.isEmpty) {
        setState(() {
          _loading = true;
          _error = null;
        });
      }
    }

    final nextPage = append ? _page + 1 : 1;
    final sortOrder =
        _sortBy == AlbumSortBy.name ? SortOrder.asc : SortOrder.desc;

    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final res = await api.listAlbums(
            type: _selectedType,
            page: nextPage,
            limit: 48,
            search: _searchCtrl.text.trim(),
            sortBy: _sortBy,
            sortOrder: sortOrder,
          );
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        if (append) {
          final seen = _albums.map((a) => a.id).toSet();
          _albums = [
            ..._albums,
            ...res.items.where((a) => !seen.contains(a.id)),
          ];
        } else {
          _albums = res.items;
        }
        _counts = res.counts;
        _page = res.page;
        _hasNext = res.hasNext;
        _loading = false;
        _loadingMore = false;
      });
    } catch (e) {
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  void _onSearchChanged(String _) {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 280), () => _load());
  }

  Future<void> _createAlbum() async {
    final api = ref.read(apiClientProvider);
    try {
      final created = _selectedType == AlbumType.smart
          ? await showCreateSmartAlbumDialog(context, api)
          : await showCreateVirtualAlbumDialog(context, api);
      if (created != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Created "${created.name}"')),
        );
        await _load();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _renameAlbum(AlbumRecord album) async {
    try {
      final updated = await showRenameAlbumDialog(
        context,
        ref.read(apiClientProvider),
        album,
      );
      if (updated != null && mounted) {
        await _load();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _deleteAlbum(AlbumRecord album) async {
    try {
      final deleted = await showDeleteAlbumDialog(
        context,
        ref.read(apiClientProvider),
        album,
      );
      if (deleted && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted "${album.name}"')),
        );
        await _load();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final spaceState = ref.watch(spaceProvider);
    final activeSpace = spaceState.activeSpace;
    if (activeSpace != null && activeSpace.id != _lastSpaceId) {
      _lastSpaceId = activeSpace.id;
      _initialLoadDispatched = true;
      _albums = const [];
      _counts = const AlbumTabCounts();
      _page = 1;
      _hasNext = false;
      _error = null;
      _loading = true;
      _searchCtrl.clear();
      Future.microtask(() => _load());
    } else if (!_initialLoadDispatched && !spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(() => _load());
    }
    final canMutate =
        activeSpace != null && activeSpace.role != SpaceRole.viewer;
    final showCreateAction = canMutate &&
        (_selectedType == AlbumType.virtual ||
            _selectedType == AlbumType.smart);

    return RefreshIndicator(
      onRefresh: () => _load(),
      child: NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.pixels >= n.metrics.maxScrollExtent - 400) {
            _load(append: true);
          }
          return false;
        },
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            // Web-style Albums header, filter/sort row & underline tabs
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Albums',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                        ),
                        if (showCreateAction)
                          FilledButton.tonalIcon(
                            onPressed: _createAlbum,
                            icon: Icon(
                              _selectedType == AlbumType.smart
                                  ? Icons.auto_awesome_outlined
                                  : Icons.add,
                              size: 16,
                            ),
                            label: Text(
                              _selectedType == AlbumType.smart
                                  ? 'New Smart'
                                  : 'Create Album',
                            ),
                            style: FilledButton.styleFrom(
                              visualDensity: VisualDensity.compact,
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _searchCtrl,
                            onChanged: _onSearchChanged,
                            textInputAction: TextInputAction.search,
                            onSubmitted: (_) => _load(),
                            decoration: InputDecoration(
                              isDense: true,
                              hintText: 'Filter albums...',
                              prefixIcon: const Icon(Icons.search, size: 18),
                              suffixIcon: _searchCtrl.text.isNotEmpty
                                  ? IconButton(
                                      icon: const Icon(Icons.close, size: 16),
                                      onPressed: () {
                                        _searchCtrl.clear();
                                        _load();
                                      },
                                    )
                                  : null,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        PopupMenuButton<AlbumSortBy>(
                          tooltip: 'Sort albums',
                          onSelected: (next) {
                            if (next == _sortBy) return;
                            setState(() => _sortBy = next);
                            _load();
                          },
                          itemBuilder: (_) => const [
                            PopupMenuItem(
                              value: AlbumSortBy.createdAt,
                              child: Text('Newest First'),
                            ),
                            PopupMenuItem(
                              value: AlbumSortBy.name,
                              child: Text('Name (A-Z)'),
                            ),
                          ],
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 10,
                            ),
                            decoration: BoxDecoration(
                              color: p.surface,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: p.borderDefault),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  Icons.sort,
                                  size: 16,
                                  color: p.contentSecondary,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  _sortBy == AlbumSortBy.name ? 'A-Z' : 'Newest',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w600,
                                    color: p.contentSecondary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    WebUnderlineTabBar<AlbumType>(
                      selected: _selectedType,
                      onChanged: (next) {
                        if (next == _selectedType) return;
                        setState(() => _selectedType = next);
                        _load();
                      },
                      items: [
                        WebUnderlineTabItem(
                          value: AlbumType.directory,
                          icon: Icons.folder_outlined,
                          label: 'Dir (${_counts.directory})',
                        ),
                        WebUnderlineTabItem(
                          value: AlbumType.virtual,
                          icon: Icons.collections_outlined,
                          label: 'Virtual (${_counts.virtual})',
                        ),
                        WebUnderlineTabItem(
                          value: AlbumType.smart,
                          icon: Icons.auto_awesome_outlined,
                          label: 'Smart (${_counts.smart})',
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),

            if (_loading && _albums.isEmpty)
              const SliverFillRemaining(
                hasScrollBody: false,
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_error != null && _albums.isEmpty)
              SliverFillRemaining(
                hasScrollBody: false,
                child: Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: TextStyle(color: p.danger)),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => _load(),
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
              )
            else if (_albums.isEmpty)
              SliverFillRemaining(
                hasScrollBody: false,
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          _selectedType == AlbumType.smart
                              ? Icons.auto_awesome_outlined
                              : Icons.photo_library_outlined,
                          size: 42,
                          color: p.contentSubtle,
                        ),
                        const SizedBox(height: 10),
                        Text(
                          _searchCtrl.text.trim().isNotEmpty
                              ? 'No matching albums'
                              : _selectedType == AlbumType.directory
                                  ? 'No directory albums yet'
                                  : _selectedType == AlbumType.smart
                                      ? 'No smart albums yet'
                                      : 'No virtual albums yet',
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            color: p.contentPrimary,
                          ),
                        ),
                        if (showCreateAction) ...[
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: _createAlbum,
                            child: Text(
                              _selectedType == AlbumType.smart
                                  ? 'New Smart Album'
                                  : 'Create Virtual Album',
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              )
            else
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(12, 4, 12, 24),
                sliver: SliverGrid(
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 16,
                    crossAxisSpacing: 12,
                    childAspectRatio: 0.78,
                  ),
                  delegate: SliverChildBuilderDelegate(
                    (ctx, idx) {
                      final album = _albums[idx];
                      return AlbumGridCard(
                        album: album,
                        api: api,
                        canMutate: canMutate,
                        onRename: () => _renameAlbum(album),
                        onDelete: () => _deleteAlbum(album),
                        onTap: () async {
                          final changed =
                              await Navigator.of(context).push<bool>(
                            MaterialPageRoute(
                              builder: (_) => AlbumDetailScreen(album: album),
                            ),
                          );
                          if (changed == true && mounted) {
                            await _load();
                          }
                        },
                      );
                    },
                    childCount: _albums.length,
                  ),
                ),
              ),

            if (_loadingMore)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.all(20),
                  child: Center(child: CircularProgressIndicator()),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
