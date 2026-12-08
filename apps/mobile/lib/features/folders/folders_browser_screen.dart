import 'dart:async';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/bulk_action_sheets.dart';
import '../../common/widgets/media_selection_bar.dart';
import '../../core/models/enums.dart';
import '../../core/models/folder_models.dart';
import '../../core/models/library_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../lightbox/lightbox_screen.dart';
import '../spaces/space_provider.dart';
import '../timeline/timeline_provider.dart';
import 'folder_cache_provider.dart';
import 'widgets/folder_explorer_items.dart';

class FoldersBrowserScreen extends ConsumerStatefulWidget {
  const FoldersBrowserScreen({
    super.key,
    this.initialLibraryId,
    this.initialPath,
    this.embedded = false,
  });

  final String? initialLibraryId;
  final String? initialPath;
  final bool embedded;

  @override
  ConsumerState<FoldersBrowserScreen> createState() =>
      FoldersBrowserScreenState();
}

class FoldersBrowserScreenState extends ConsumerState<FoldersBrowserScreen> {
  final _searchCtrl = TextEditingController();
  final _searchFocus = FocusNode();
  final List<({String libraryId, String path})> _pathHistory = [];
  late ScrollController _scrollCtrl;
  int _scrollEpoch = 0;
  Timer? _searchDebounce;
  bool _searchExpanded = false;

  List<LibraryRecord> _libraries = const [];
  String? _selectedLibraryId;
  String _currentPath = '';
  List<FolderBreadcrumb> _breadcrumbs = const [];
  List<FolderEntryRecord> _folders = const [];
  List<MediaItemRecord> _media = const [];
  String? _cursor;
  bool _hasMore = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;
  String? _lastSpaceId;
  bool _initialLoadDispatched = false;
  int _loadSeq = 0;

  late FolderSortOption _sortOption;
  late bool _gridView;
  bool _selectionMode = false;
  bool _bulkBusy = false;
  final Set<String> _selectedIds = {};
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _sseReloadTimer;

  @override
  void initState() {
    super.initState();
    final cache = ref.read(folderCacheProvider.notifier);
    _sortOption = cache.preferredSort;
    _gridView = cache.preferredGridView;
    _scrollCtrl = _createScrollController(0);

    final spaceState = ref.read(spaceProvider);
    final initialSpaceId = spaceState.activeSpace?.id;
    final cachedLibs = cache.librariesForSpace(initialSpaceId);
    if (cachedLibs.isNotEmpty) {
      _libraries = cachedLibs;
      final selected = widget.initialLibraryId ?? cachedLibs.first.id;
      final targetPath = widget.initialPath ?? '';
      _selectedLibraryId = selected;
      _currentPath = targetPath;
      final key = FolderCacheNotifier.buildKey(
        spaceId: initialSpaceId ?? 'default',
        libraryId: selected,
        path: targetPath,
        sort: _sortOption,
        search: '',
      );
      final cachedEntry = cache.get(key);
      if (cachedEntry != null) {
        _breadcrumbs = cachedEntry.breadcrumbs;
        _folders = cachedEntry.folders;
        _media = cachedEntry.media;
        _cursor = cachedEntry.nextCursor;
        _hasMore = cachedEntry.hasMore;
        _loading = false;
        _scrollCtrl.dispose();
        _scrollCtrl = _createScrollController(cachedEntry.scrollOffset);
      }
    }

    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.mediaUpdated ||
          evt.event == SseEventType.mediaDeleted ||
          evt.event == SseEventType.scanCompleted ||
          evt.event == SseEventType.mediaScanned) {
        _sseReloadTimer?.cancel();
        _sseReloadTimer = Timer(
          const Duration(milliseconds: 350),
          () {
            if (mounted) _loadFolder(silent: true);
          },
        );
      }
    });
    if (initialSpaceId != null) {
      _lastSpaceId = initialSpaceId;
      _initialLoadDispatched = true;
      Future.microtask(_bootstrap);
    } else if (!spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_bootstrap);
    }
  }

  ScrollController _createScrollController(double initialOffset) {
    final ctrl = ScrollController(initialScrollOffset: initialOffset);
    ctrl.addListener(_onScrollChanged);
    return ctrl;
  }

  void _replaceScrollController(double targetOffset) {
    final prev = _scrollCtrl;
    prev.removeListener(_onScrollChanged);
    _scrollCtrl = _createScrollController(targetOffset);
    _scrollEpoch++;
    WidgetsBinding.instance.addPostFrameCallback((_) => prev.dispose());
  }

  @override
  void dispose() {
    _saveCurrentScrollOffset();
    _sseSub?.cancel();
    _sseReloadTimer?.cancel();
    _searchDebounce?.cancel();
    _scrollCtrl.removeListener(_onScrollChanged);
    _scrollCtrl.dispose();
    _searchFocus.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  ScrollController get _activeScrollCtrl => _scrollCtrl;

  String _cacheKeyFor({
    String? libraryId,
    String? path,
    FolderSortOption? sort,
    String? search,
  }) {
    final spaceId = ref.read(spaceProvider).activeSpace?.id ?? 'default';
    return FolderCacheNotifier.buildKey(
      spaceId: spaceId,
      libraryId: libraryId ?? _selectedLibraryId ?? '',
      path: path ?? _currentPath,
      sort: sort ?? _sortOption,
      search: search ?? _searchCtrl.text,
    );
  }

  void _onScrollChanged() {
    if (!_scrollCtrl.hasClients || _selectedLibraryId == null) return;
    ref
        .read(folderCacheProvider.notifier)
        .saveScrollOffset(_cacheKeyFor(), _scrollCtrl.offset);
  }

  void _saveCurrentScrollOffset() {
    if (!_scrollCtrl.hasClients || _selectedLibraryId == null) return;
    ref
        .read(folderCacheProvider.notifier)
        .saveScrollOffset(_cacheKeyFor(), _scrollCtrl.offset);
  }

  /// Handles hardware Back button / swipe-back inside Folders:
  /// 1) Close open search bar, 2) Exit multi-select, 3) Return to previous
  /// folder in session history or parent directory.
  bool handleBackPress() {
    if (_searchExpanded) {
      _closeSearch();
      return true;
    }
    if (_selectionMode || _selectedIds.isNotEmpty) {
      _clearSelection();
      return true;
    }
    if (_pathHistory.isNotEmpty) {
      final prev = _pathHistory.removeLast();
      _navigateToPath(
        prev.path,
        libraryId: prev.libraryId,
        recordHistory: false,
      );
      return true;
    }
    if (_currentPath.isNotEmpty) {
      _navigateUp(recordHistory: false);
      return true;
    }
    return false;
  }

  Future<void> _bootstrap() async {
    final seq = ++_loadSeq;
    final hasWarmData = _selectedLibraryId != null && !_loading;
    if (!hasWarmData) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final libs = await api.listLibraries();
      if (!mounted || seq != _loadSeq) return;
      final spaceId = ref.read(spaceProvider).activeSpace?.id;
      ref.read(folderCacheProvider.notifier).saveLibraries(spaceId, libs);

      final selected = widget.initialLibraryId ?? libs.firstOrNull?.id;
      final targetPath = hasWarmData ? _currentPath : (widget.initialPath ?? '');
      setState(() {
        _libraries = libs;
        _selectedLibraryId = selected;
        _currentPath = targetPath;
      });
      if (selected != null) {
        if (hasWarmData) {
          final key = _cacheKeyFor(libraryId: selected, path: targetPath);
          final cached = ref.read(folderCacheProvider.notifier).get(key);
          if (cached?.dirty ?? false) {
            await _loadFolder(libraryId: selected, path: targetPath, silent: true);
          }
        } else {
          await _navigateToPath(
            targetPath,
            libraryId: selected,
            recordHistory: false,
          );
        }
      } else {
        setState(() => _loading = false);
      }
    } catch (e) {
      if (!mounted || seq != _loadSeq) return;
      if (!hasWarmData) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _navigateToPath(
    String path, {
    String? libraryId,
    bool recordHistory = true,
    bool forceReload = false,
  }) async {
    final nextLibId = libraryId ?? _selectedLibraryId;
    if (nextLibId == null) return;

    _saveCurrentScrollOffset();

    final prevLibId = _selectedLibraryId;
    final prevPath = _currentPath;
    final locationChanged = prevLibId != nextLibId || prevPath != path;

    if (recordHistory && locationChanged && prevLibId != null) {
      _pathHistory.add((libraryId: prevLibId, path: prevPath));
      if (_pathHistory.length > 40) {
        _pathHistory.removeAt(0);
      }
    }

    if (locationChanged) {
      _searchDebounce?.cancel();
      _searchCtrl.clear();
    }

    final key = _cacheKeyFor(
      libraryId: nextLibId,
      path: path,
      search: locationChanged ? '' : _searchCtrl.text,
    );
    final cached = forceReload
        ? null
        : ref.read(folderCacheProvider.notifier).get(key);

    if (cached != null) {
      setState(() {
        _selectedLibraryId = nextLibId;
        _currentPath = path;
        if (locationChanged) _searchExpanded = false;
        _selectedIds.clear();
        _selectionMode = false;
        _breadcrumbs = cached.breadcrumbs;
        _folders = cached.folders;
        _media = cached.media;
        _cursor = cached.nextCursor;
        _hasMore = cached.hasMore;
        _loading = false;
        _loadingMore = false;
        _error = null;
        if (locationChanged) {
          _replaceScrollController(cached.scrollOffset);
        }
      });
      if (cached.dirty) {
        await _loadFolder(libraryId: nextLibId, path: path, silent: true);
      }
      return;
    }

    if (locationChanged) {
      _replaceScrollController(0);
    }
    if (prevLibId != nextLibId) {
      setState(() => _selectedLibraryId = nextLibId);
    }
    await _loadFolder(libraryId: nextLibId, path: path);
  }

  Future<void> _loadFolder({
    String? libraryId,
    String? path,
    bool append = false,
    bool silent = false,
  }) async {
    final targetLibraryId = libraryId ?? _selectedLibraryId;
    if (targetLibraryId == null) return;

    final nextPath = path ?? _currentPath;
    final int seq;
    if (append) {
      if (_loadingMore || !_hasMore || _cursor == null) return;
      seq = _loadSeq;
      setState(() => _loadingMore = true);
    } else {
      seq = ++_loadSeq;
      final pathChanged =
          nextPath != _currentPath || targetLibraryId != _selectedLibraryId;
      if (pathChanged) {
        _searchDebounce?.cancel();
        _searchCtrl.clear();
      }
      if (!silent || pathChanged) {
        setState(() {
          _selectedLibraryId = targetLibraryId;
          _currentPath = nextPath;
          if (pathChanged) _searchExpanded = false;
          _selectedIds.clear();
          _selectionMode = false;
          _loading = true;
          _error = null;
        });
      }
    }

    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final queryText = _searchCtrl.text.trim();
      final res = await api.browseFolders(
            libraryId: targetLibraryId,
            path: nextPath,
            cursor: append ? _cursor : null,
            sort: _sortOption,
            search: queryText,
          );
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _breadcrumbs = res.breadcrumbs;
        _folders = res.folders;
        if (append) {
          final seen = _media.map((m) => m.id).toSet();
          _media = [
            ..._media,
            ...res.media.where((m) => !seen.contains(m.id)),
          ];
        } else {
          _media = res.media;
          if (silent && _selectedIds.isNotEmpty) {
            final validIds = _media.map((m) => m.id).toSet();
            _selectedIds.removeWhere((id) => !validIds.contains(id));
            if (_selectedIds.isEmpty) _selectionMode = false;
          }
        }
        _cursor = res.nextCursor;
        _hasMore = res.hasMore;
        _loading = false;
        _loadingMore = false;
        _error = null;
      });
      final ctrl = _activeScrollCtrl;
      final offset = ctrl.hasClients ? ctrl.offset : 0.0;
      ref.read(folderCacheProvider.notifier).put(
            _cacheKeyFor(
              libraryId: targetLibraryId,
              path: nextPath,
              search: queryText,
            ),
            FolderCacheEntry(
              libraryId: targetLibraryId,
              path: nextPath,
              breadcrumbs: res.breadcrumbs,
              folders: res.folders,
              media: _media,
              nextCursor: res.nextCursor,
              hasMore: res.hasMore,
              scrollOffset: (append || silent) ? offset : 0.0,
              dirty: false,
            ),
          );
    } catch (e) {
      if (!mounted || seq != _loadSeq) return;
      if (silent && (_folders.isNotEmpty || _media.isNotEmpty)) {
        setState(() => _loadingMore = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
        return;
      }
      setState(() {
        _loading = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  void _navigateUp({bool recordHistory = true}) {
    if (_breadcrumbs.length <= 1) {
      _navigateToPath('', recordHistory: recordHistory);
      return;
    }
    _navigateToPath(
      _breadcrumbs[_breadcrumbs.length - 2].path,
      recordHistory: recordHistory,
    );
  }

  void _onSearchChanged(String _) {
    _searchDebounce?.cancel();
    _searchDebounce =
        Timer(const Duration(milliseconds: 280), () => _loadFolder());
  }

  void _openSearch() {
    setState(() => _searchExpanded = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _searchFocus.requestFocus();
    });
  }

  void _closeSearch() {
    _searchDebounce?.cancel();
    final hadQuery = _searchCtrl.text.trim().isNotEmpty;
    _searchCtrl.clear();
    _searchFocus.unfocus();
    setState(() => _searchExpanded = false);
    if (hadQuery) {
      _loadFolder();
    }
  }

  Future<void> _showCreateFolderDialog() async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null) return;
    final nameCtrl = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Folder'),
        content: TextField(
          controller: nameCtrl,
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Folder Name'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (nameCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop(true);
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
    final name = nameCtrl.text.trim();
    nameCtrl.dispose();
    if (confirmed != true || name.isEmpty || !mounted) return;

    try {
      await ref.read(apiClientProvider).createFolder(
            libraryId: libraryId,
            parentPath: _currentPath,
            name: name,
          );
      if (mounted) {
        ref.read(folderCacheProvider.notifier).markLibraryDirty(libraryId);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Created folder "$name"')),
        );
        await _loadFolder(silent: true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _confirmDeleteFolder(FolderEntryRecord folder) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete "${folder.name}"?'),
        content: const Text(
          'Only empty subdirectories can be deleted.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    try {
      await ref
          .read(apiClientProvider)
          .deleteFolder(libraryId: libraryId, path: folder.path);
      if (mounted) {
        ref.read(folderCacheProvider.notifier).markLibraryDirty(libraryId);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Deleted folder "${folder.name}"')),
        );
        await _loadFolder(silent: true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _uploadToCurrentFolder() async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null) return;
    try {
      final picked = await ImagePicker().pickMultipleMedia();
      if (picked.isEmpty || !mounted) return;
      final files = picked
          .map((f) => (path: f.path, assetId: null, name: f.name))
          .toList();
      await ref.read(uploadQueueProvider.notifier).enqueueFiles(
            libraryId: libraryId,
            targetPath: _currentPath.isEmpty ? null : _currentPath,
            files: files,
          );
      if (mounted) {
        ref.read(folderCacheProvider.notifier).markLibraryDirty(libraryId);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Uploaded ${files.length} file(s)')),
        );
        await _loadFolder(silent: true);
        await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _toggleFavorite(MediaItemRecord item) async {
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updateMedia(item.id, isFavorite: !item.isFavorite);
      if (!mounted) return;
      setState(() {
        _media = _media.map((e) => e.id == updated.id ? updated : e).toList();
      });
      ref.read(folderCacheProvider.notifier).patchMedia(updated);
      ref.read(timelineProvider.notifier).patchItem(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _moveMediaStatus(
    MediaItemRecord item, {
    bool? isArchived,
    bool? isTrashed,
  }) async {
    try {
      await ref.read(apiClientProvider).updateMedia(
            item.id,
            isArchived: isArchived,
            isTrashed: isTrashed,
          );
      if (!mounted) return;
      setState(() {
        _media = _media.where((e) => e.id != item.id).toList();
      });
      ref.read(folderCacheProvider.notifier).removeMediaIds([item.id]);
      ref.read(timelineProvider.notifier).removeItem(item.id);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isTrashed == true
                ? 'Moved "${item.filename}" to Trash'
                : 'Moved "${item.filename}" to Archive',
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  void _showFolderActions(FolderEntryRecord folder, bool isOwner) {
    if (!isOwner) return;
    final p = context.palette;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: Icon(Icons.folder_open_outlined, color: p.accent),
              title: Text('Open "${folder.name}"'),
              onTap: () {
                Navigator.of(ctx).pop();
                _navigateToPath(folder.path);
              },
            ),
            ListTile(
              leading: Icon(Icons.delete_outline, color: p.danger),
              title: Text(
                'Delete Empty Folder',
                style: TextStyle(color: p.danger),
              ),
              onTap: () {
                Navigator.of(ctx).pop();
                _confirmDeleteFolder(folder);
              },
            ),
          ],
        ),
      ),
    );
  }

  void _showMediaActions(MediaItemRecord item, bool canEdit) {
    final p = context.palette;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.open_in_full_outlined),
              title: Text(item.filename, maxLines: 1, overflow: TextOverflow.ellipsis),
              onTap: () {
                Navigator.of(ctx).pop();
                _openLightbox(_media.indexOf(item));
              },
            ),
            if (canEdit) ...[
              ListTile(
                leading: Icon(
                  item.isFavorite ? Icons.favorite : Icons.favorite_border,
                  color: p.danger,
                ),
                title: Text(
                  item.isFavorite ? 'Remove from Favorites' : 'Add to Favorites',
                ),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _toggleFavorite(item);
                },
              ),
              ListTile(
                leading: Icon(Icons.archive_outlined, color: p.warning),
                title: const Text('Move to Archive'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _moveMediaStatus(item, isArchived: true);
                },
              ),
              ListTile(
                leading: Icon(Icons.delete_outline, color: p.danger),
                title: Text('Move to Trash', style: TextStyle(color: p.danger)),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _moveMediaStatus(item, isTrashed: true);
                },
              ),
            ],
          ],
        ),
      ),
    );
  }

  void _toggleSelectItem(MediaItemRecord item) {
    setState(() {
      if (!_selectionMode) {
        _selectionMode = true;
      }
      if (_selectedIds.contains(item.id)) {
        _selectedIds.remove(item.id);
        if (_selectedIds.isEmpty) {
          _selectionMode = false;
        }
      } else {
        _selectedIds.add(item.id);
      }
    });
  }

  void _enterSelectionWith(MediaItemRecord item) {
    HapticFeedback.selectionClick();
    setState(() {
      _selectionMode = true;
      _selectedIds.add(item.id);
    });
  }

  void _toggleSelectMode() {
    setState(() {
      if (_selectionMode) {
        _selectionMode = false;
        _selectedIds.clear();
      } else {
        _selectionMode = true;
      }
    });
  }

  void _selectAllVisible() {
    if (_media.isEmpty) return;
    setState(() {
      _selectionMode = true;
      _selectedIds
        ..clear()
        ..addAll(_media.map((m) => m.id));
    });
  }

  void _clearSelection() {
    setState(() {
      _selectionMode = false;
      _selectedIds.clear();
    });
  }

  List<MediaItemRecord> get _selectedMedia =>
      _media.where((m) => _selectedIds.contains(m.id)).toList();

  bool get _allSelectedFavorite =>
      _selectedIds.isNotEmpty &&
      _selectedMedia.every((m) => m.isFavorite);

  Future<void> _bulkFavorite() async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final ids = _selectedIds.toList();
    final nextFav = !_allSelectedFavorite;
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isFavorite: nextFav,
          );
      if (!mounted) return;
      final idSet = ids.toSet();
      setState(() {
        _media = _media
            .map((e) => idSet.contains(e.id) ? e.copyWith(isFavorite: nextFav) : e)
            .toList();
        _clearSelection();
      });
      for (final item in _media.where((e) => idSet.contains(e.id))) {
        ref.read(folderCacheProvider.notifier).patchMedia(item);
      }
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkRate(int rating) async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final ids = _selectedIds.toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            rating: rating,
          );
      if (!mounted) return;
      final idSet = ids.toSet();
      setState(() {
        _media = _media
            .map((e) => idSet.contains(e.id) ? e.copyWith(rating: rating) : e)
            .toList();
        _clearSelection();
      });
      for (final item in _media.where((e) => idSet.contains(e.id))) {
        ref.read(folderCacheProvider.notifier).patchMedia(item);
      }
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkArchiveOrTrash({bool archive = false, bool trash = false}) async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final ids = _selectedIds.toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isArchived: archive ? true : null,
            isTrashed: trash ? true : null,
          );
      if (!mounted) return;
      final idSet = ids.toSet();
      setState(() {
        _media = _media.where((e) => !idSet.contains(e.id)).toList();
        _clearSelection();
      });
      ref.read(folderCacheProvider.notifier).removeMediaIds(ids);
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              trash
                  ? 'Moved ${ids.length} item(s) to Trash'
                  : 'Moved ${ids.length} item(s) to Archive',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkMove() async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final res = await showMoveToFolderSheet(
      context,
      ref.read(apiClientProvider),
      mediaIds: _selectedIds.toList(),
      currentLibraryId: _selectedLibraryId,
      currentPath: _currentPath,
    );
    if (res == null || !mounted) return;
    if (res.movedIds.isNotEmpty) {
      final movedSet = res.movedIds.toSet();
      setState(() {
        _media = _media.where((e) => !movedSet.contains(e.id)).toList();
        _clearSelection();
      });
      ref.read(folderCacheProvider.notifier).removeMediaIds(res.movedIds);
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      await _loadFolder(silent: true);
    }
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Moved ${res.movedCount} item(s)')),
      );
    }
  }

  Future<void> _bulkAddToAlbum() async {
    if (_selectedIds.isEmpty) return;
    final ok = await showAddToAlbumSheet(
      context,
      ref.read(apiClientProvider),
      _selectedIds.toList(),
    );
    if (ok && mounted) {
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Added selected items to album')),
      );
    }
  }

  Future<void> _bulkTags() async {
    if (_selectedIds.isEmpty) return;
    final ok = await showBulkTagsSheet(
      context,
      ref.read(apiClientProvider),
      _selectedIds.toList(),
    );
    if (ok && mounted) {
      _clearSelection();
      await _loadFolder();
    }
  }

  Future<void> _bulkPeople() async {
    if (_selectedIds.isEmpty) return;
    final ok = await showBulkPeopleSheet(
      context,
      ref.read(apiClientProvider),
      _selectedIds.toList(),
    );
    if (ok && mounted) {
      _clearSelection();
      await _loadFolder();
    }
  }

  Future<void> _bulkShare() async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    setState(() => _bulkBusy = true);
    try {
      await shareSelectedMediaFiles(
        context,
        ref.read(apiClientProvider),
        _selectedMedia,
        archivePrefix: _breadcrumbs.isNotEmpty
            ? _breadcrumbs.last.name
            : 'folder',
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  void _openLightbox(int index) {
    Navigator.of(context, rootNavigator: true).push<void>(
      MaterialPageRoute(
        builder: (_) => LightboxScreen(
          items: _media,
          initialIndex: index < 0 ? 0 : index,
          onItemUpdated: (updated) {
            if (updated.isArchived || updated.isTrashed) {
              setState(() {
                _media = _media.where((e) => e.id != updated.id).toList();
              });
              ref.read(folderCacheProvider.notifier).removeMediaIds([updated.id]);
              ref.read(timelineProvider.notifier).removeItem(updated.id);
              return;
            }
            setState(() {
              _media =
                  _media.map((e) => e.id == updated.id ? updated : e).toList();
            });
            ref.read(folderCacheProvider.notifier).patchMedia(updated);
            ref.read(timelineProvider.notifier).patchItem(updated);
          },
          onItemRemoved: (id) {
            setState(() {
              _media = _media.where((e) => e.id != id).toList();
            });
            ref.read(folderCacheProvider.notifier).removeMediaIds([id]);
            ref.read(timelineProvider.notifier).removeItem(id);
          },
        ),
      ),
    );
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
      _pathHistory.clear();
      _libraries = const [];
      _selectedLibraryId = null;
      _currentPath = '';
      _breadcrumbs = const [];
      _folders = const [];
      _media = const [];
      _cursor = null;
      _hasMore = false;
      _error = null;
      _loading = true;
      _selectionMode = false;
      _selectedIds.clear();
      _searchDebounce?.cancel();
      _searchExpanded = false;
      _searchCtrl.clear();
      Future.microtask(_bootstrap);
    } else if (!_initialLoadDispatched && !spaceState.loading) {
      _initialLoadDispatched = true;
      Future.microtask(_bootstrap);
    }
    final role = activeSpace?.role;
    final isOwner = role == SpaceRole.owner;
    final canEdit = role != null && role != SpaceRole.viewer;
    final totalVisible = _folders.length + _media.length;

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_libraries.length > 1)
          SizedBox(
            height: 46,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemCount: _libraries.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (ctx, idx) {
                final lib = _libraries[idx];
                return ChoiceChip(
                  label: Text(lib.name),
                  selected: lib.id == _selectedLibraryId,
                  onSelected: (_) {
                    if (lib.id == _selectedLibraryId) return;
                    _navigateToPath('', libraryId: lib.id);
                  },
                );
              },
            ),
          ),

        // Breadcrumbs + Toolbar (always rendered when a library exists)
        if (_selectedLibraryId != null) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 6, 8, 2),
            child: Row(
              children: [
                IconButton(
                  tooltip: 'Up one folder',
                  icon: const Icon(Icons.arrow_upward, size: 18),
                  onPressed:
                      _currentPath.isEmpty ? null : () => _navigateUp(),
                ),
                Expanded(
                  child: SizedBox(
                    height: 36,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: [
                        ActionChip(
                          avatar: const Icon(Icons.home_outlined, size: 15),
                          label: const Text('Root'),
                          onPressed: _currentPath.isEmpty
                              ? null
                              : () => _navigateToPath(''),
                        ),
                        for (final crumb in _breadcrumbs) ...[
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Icon(
                              Icons.chevron_right,
                              size: 16,
                              color: p.contentSubtle,
                            ),
                          ),
                          ActionChip(
                            label: Text(crumb.name),
                            onPressed: crumb.path == _currentPath
                                ? null
                                : () => _navigateToPath(crumb.path),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 2, 8, 6),
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 160),
              child: _searchExpanded
                  ? Padding(
                      key: const ValueKey('folder-search-open'),
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: TextField(
                        controller: _searchCtrl,
                        focusNode: _searchFocus,
                        onChanged: _onSearchChanged,
                        textInputAction: TextInputAction.search,
                        onSubmitted: (_) => _loadFolder(),
                        decoration: InputDecoration(
                          isDense: true,
                          hintText: 'Filter in folder...',
                          prefixIcon: const Icon(Icons.search, size: 18),
                          suffixIcon: IconButton(
                            tooltip: 'Close search',
                            icon: const Icon(Icons.close, size: 18),
                            onPressed: _closeSearch,
                          ),
                        ),
                      ),
                    )
                  : Row(
                      key: const ValueKey('folder-toolbar-icons'),
                      children: [
                        IconButton(
                          tooltip: 'Filter in folder',
                          icon: Icon(Icons.search, color: p.contentSecondary),
                          onPressed: _openSearch,
                        ),
                        const Spacer(),
                        PopupMenuButton<FolderSortOption>(
                          tooltip: 'Sort',
                          icon: Icon(Icons.sort, color: p.contentSecondary),
                          onSelected: (next) {
                            if (next == _sortOption) return;
                            ref
                                .read(folderCacheProvider.notifier)
                                .setPreferredSort(next);
                            setState(() {
                              _sortOption = next;
                              _replaceScrollController(0);
                            });
                            _loadFolder();
                          },
                          itemBuilder: (_) => FolderSortOption.values
                              .map(
                                (opt) => CheckedPopupMenuItem(
                                  value: opt,
                                  checked: _sortOption == opt,
                                  child: Text(opt.label),
                                ),
                              )
                              .toList(),
                        ),
                        IconButton(
                          tooltip: _gridView ? 'List View' : 'Grid View',
                          icon: Icon(
                            _gridView
                                ? Icons.view_list_outlined
                                : Icons.grid_view_outlined,
                            color: p.contentSecondary,
                          ),
                          onPressed: () {
                            final nextGrid = !_gridView;
                            _saveCurrentScrollOffset();
                            ref
                                .read(folderCacheProvider.notifier)
                                .setPreferredGridView(nextGrid);
                            setState(() {
                              _gridView = nextGrid;
                              _replaceScrollController(0);
                            });
                          },
                        ),
                        if (isOwner)
                          IconButton(
                            tooltip: 'New Folder',
                            icon: Icon(
                              Icons.create_new_folder_outlined,
                              color: p.contentSecondary,
                            ),
                            onPressed: _showCreateFolderDialog,
                          ),
                        if (canEdit)
                          IconButton(
                            tooltip: 'Upload to Folder',
                            icon: Icon(
                              Icons.upload_outlined,
                              color: p.accent,
                            ),
                            onPressed: _uploadToCurrentFolder,
                          ),
                      ],
                    ),
            ),
          ),
          if (_media.isNotEmpty || _folders.isNotEmpty)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '${_folders.length} folder${_folders.length == 1 ? '' : 's'} · ${_media.length} file${_media.length == 1 ? '' : 's'}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        color: p.contentMuted,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  if (_media.isNotEmpty) ...[
                    const SizedBox(width: 8),
                    if (_selectionMode && _selectedIds.length < _media.length)
                      TextButton(
                        onPressed: _selectAllVisible,
                        style: TextButton.styleFrom(
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                        ),
                        child: const Text('Select All'),
                      ),
                    OutlinedButton.icon(
                      onPressed: _toggleSelectMode,
                      icon: Icon(
                        _selectionMode
                            ? Icons.close
                            : Icons.check_box_outlined,
                        size: 15,
                      ),
                      label: Text(_selectionMode ? 'Cancel' : 'Select'),
                      style: OutlinedButton.styleFrom(
                        visualDensity: VisualDensity.compact,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
        ],

        const Divider(height: 1),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(_error!, style: TextStyle(color: p.danger)),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: _bootstrap,
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    )
                  : _libraries.isEmpty
                      ? Center(
                          child: Text(
                            'No libraries in this Space yet',
                            style: TextStyle(color: p.contentMuted),
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: () => _loadFolder(silent: true),
                          child: NotificationListener<ScrollNotification>(
                            onNotification: (n) {
                              if (n.metrics.pixels >=
                                  n.metrics.maxScrollExtent - 400) {
                                _loadFolder(append: true);
                              }
                              return false;
                            },
                            child: totalVisible == 0
                                ? ListView(
                                    physics:
                                        const AlwaysScrollableScrollPhysics(),
                                    children: [
                                      SizedBox(
                                        height:
                                            MediaQuery.of(context).size.height *
                                                0.45,
                                        child: Center(
                                          child: Text(
                                            _searchCtrl.text.trim().isNotEmpty
                                                ? 'No matching items in this folder'
                                                : 'This folder is empty',
                                            style: TextStyle(
                                              color: p.contentMuted,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  )
                                : _gridView
                                    ? CustomScrollView(
                                        key: ValueKey(
                                          'folder-grid-$_scrollEpoch',
                                        ),
                                        controller: _scrollCtrl,
                                        physics:
                                            const AlwaysScrollableScrollPhysics(),
                                        slivers: [
                                          SliverPadding(
                                            padding: EdgeInsets.fromLTRB(
                                              12,
                                              12,
                                              12,
                                              _selectedIds.isNotEmpty ? 96 : 16,
                                            ),
                                            sliver: SliverGrid(
                                              gridDelegate:
                                                  const SliverGridDelegateWithFixedCrossAxisCount(
                                                crossAxisCount: 2,
                                                mainAxisSpacing: 10,
                                                crossAxisSpacing: 10,
                                                childAspectRatio: 0.78,
                                              ),
                                              delegate:
                                                  SliverChildBuilderDelegate(
                                                (ctx, idx) {
                                                  if (idx < _folders.length) {
                                                    final folder =
                                                        _folders[idx];
                                                    final isSelecting =
                                                        _selectionMode ||
                                                            _selectedIds
                                                                .isNotEmpty;
                                                    return FolderGridTileCard(
                                                      key: ValueKey(
                                                        'folder-grid-${folder.path}',
                                                      ),
                                                      folder: folder,
                                                      api: api,
                                                      disabled: isSelecting,
                                                      onTap: isSelecting
                                                          ? null
                                                          : () => _navigateToPath(
                                                                folder.path,
                                                              ),
                                                      onLongPress: isSelecting
                                                          ? null
                                                          : () =>
                                                              _showFolderActions(
                                                                folder,
                                                                isOwner,
                                                              ),
                                                    );
                                                  }
                                                  final mediaIdx =
                                                      idx - _folders.length;
                                                  final item = _media[mediaIdx];
                                                  final isSelected =
                                                      _selectedIds
                                                          .contains(item.id);
                                                  return FolderMediaGridCard(
                                                    key: ValueKey(
                                                      'media-grid-${item.id}',
                                                    ),
                                                    item: item,
                                                    api: api,
                                                    selectionMode:
                                                        _selectionMode ||
                                                            _selectedIds
                                                                .isNotEmpty,
                                                    isSelected: isSelected,
                                                    onTap: (_selectionMode ||
                                                            _selectedIds
                                                                .isNotEmpty)
                                                        ? () =>
                                                            _toggleSelectItem(
                                                              item,
                                                            )
                                                        : () => _openLightbox(
                                                              mediaIdx,
                                                            ),
                                                    onLongPress: () =>
                                                        _enterSelectionWith(
                                                      item,
                                                    ),
                                                    onSelectToggle: () =>
                                                        _toggleSelectItem(item),
                                                    onToggleFavorite: canEdit
                                                        ? () => _toggleFavorite(
                                                              item,
                                                            )
                                                        : null,
                                                  );
                                                },
                                                childCount: totalVisible,
                                              ),
                                            ),
                                          ),
                                          if (_loadingMore)
                                            const SliverToBoxAdapter(
                                              child: Padding(
                                                padding: EdgeInsets.all(20),
                                                child: Center(
                                                  child:
                                                      CircularProgressIndicator(),
                                                ),
                                              ),
                                            ),
                                        ],
                                      )
                                    : ListView.separated(
                                        key: ValueKey(
                                          'folder-list-$_scrollEpoch',
                                        ),
                                        controller: _scrollCtrl,
                                        physics:
                                            const AlwaysScrollableScrollPhysics(),
                                        padding: EdgeInsets.only(
                                          top: 4,
                                          bottom:
                                              _selectedIds.isNotEmpty ? 96 : 16,
                                        ),
                                        itemCount: totalVisible +
                                            (_loadingMore ? 1 : 0),
                                        separatorBuilder: (_, _) =>
                                            const Divider(height: 1),
                                        itemBuilder: (ctx, idx) {
                                          if (idx >= totalVisible) {
                                            return const Padding(
                                              padding: EdgeInsets.all(20),
                                              child: Center(
                                                child:
                                                    CircularProgressIndicator(),
                                              ),
                                            );
                                          }
                                          if (idx < _folders.length) {
                                            final folder = _folders[idx];
                                            final isSelecting =
                                                _selectionMode ||
                                                    _selectedIds.isNotEmpty;
                                            return FolderListRow(
                                              key: ValueKey(
                                                'folder-list-${folder.path}',
                                              ),
                                              title: folder.name,
                                              subtitle:
                                                  'Folder · ${folder.itemCount} item${folder.itemCount == 1 ? '' : 's'}',
                                              coverMediaId: folder.coverMediaId,
                                              isFolder: true,
                                              disabled: isSelecting,
                                              api: api,
                                              onTap: isSelecting
                                                  ? null
                                                  : () => _navigateToPath(
                                                        folder.path,
                                                      ),
                                              onLongPress: isSelecting
                                                  ? null
                                                  : () => _showFolderActions(
                                                        folder,
                                                        isOwner,
                                                      ),
                                              trailing: Icon(
                                                Icons.chevron_right,
                                                size: 18,
                                                color: p.contentSubtle,
                                              ),
                                            );
                                          }
                                          final mediaIdx =
                                              idx - _folders.length;
                                          final item = _media[mediaIdx];
                                          final isSelected =
                                              _selectedIds.contains(item.id);
                                          return FolderListRow(
                                            key: ValueKey(
                                              'media-list-${item.id}',
                                            ),
                                            title: item.filename,
                                            subtitle:
                                                FolderListRow.formatMediaSubtitle(
                                              item,
                                            ),
                                            coverMediaId: item.id,
                                            cacheKey: item.visualCacheKey,
                                            api: api,
                                            selectionMode: _selectionMode ||
                                                _selectedIds.isNotEmpty,
                                            isSelected: isSelected,
                                            onTap: (_selectionMode ||
                                                    _selectedIds.isNotEmpty)
                                                ? () => _toggleSelectItem(item)
                                                : () => _openLightbox(mediaIdx),
                                            onLongPress: () =>
                                                _enterSelectionWith(item),
                                            trailing: (_selectionMode ||
                                                    _selectedIds.isNotEmpty)
                                                ? IconButton(
                                                    icon: Icon(
                                                      isSelected
                                                          ? Icons.check_circle
                                                          : Icons
                                                              .radio_button_unchecked,
                                                      color: isSelected
                                                          ? p.accent
                                                          : p.contentMuted,
                                                    ),
                                                    onPressed: () =>
                                                        _toggleSelectItem(item),
                                                  )
                                                : canEdit
                                                    ? IconButton(
                                                        icon: Icon(
                                                          item.isFavorite
                                                              ? Icons.favorite
                                                              : Icons
                                                                  .favorite_border,
                                                          size: 18,
                                                          color: item.isFavorite
                                                              ? p.danger
                                                              : p.contentMuted,
                                                        ),
                                                        onPressed: () =>
                                                            _toggleFavorite(
                                                                item),
                                                      )
                                                    : IconButton(
                                                        icon: Icon(
                                                          Icons.more_vert,
                                                          size: 18,
                                                          color: p.contentMuted,
                                                        ),
                                                        onPressed: () =>
                                                            _showMediaActions(
                                                          item,
                                                          canEdit,
                                                        ),
                                                      ),
                                          );
                                        },
                                      ),
                          ),
                        ),
        ),
      ],
    );

    final bodyContent = Stack(
      children: [
        content,
        if (_selectedIds.isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MediaSelectionBar(
              selectedCount: _selectedIds.length,
              totalLoadedCount: _media.length,
              scope: MediaSelectionScope.library,
              busy: _bulkBusy,
              canEdit: canEdit,
              isOwner: isOwner,
              allSelectedAreFavorite: _allSelectedFavorite,
              onDeselect: _clearSelection,
              onSelectAll: _selectAllVisible,
              onFavorite: _bulkFavorite,
              onRate: _bulkRate,
              onAddToAlbum: _bulkAddToAlbum,
              onPeople: _bulkPeople,
              onTags: _bulkTags,
              onMove: _bulkMove,
              onShare: _bulkShare,
              onArchive: () => _bulkArchiveOrTrash(archive: true),
              onTrash: () => _bulkArchiveOrTrash(trash: true),
            ),
          ),
      ],
    );

    if (widget.embedded) return bodyContent;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (handleBackPress()) return;
        Navigator.of(context).pop();
      },
      child: Scaffold(
        appBar: AppBar(title: const Text('Folders')),
        body: bodyContent,
      ),
    );
  }
}
