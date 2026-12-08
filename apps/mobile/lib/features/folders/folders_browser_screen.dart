import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';
import '../../common/widgets/bulk_action_sheets.dart';
import '../../core/models/enums.dart';
import '../../core/models/folder_models.dart';
import '../../core/models/library_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../lightbox/lightbox_screen.dart';
import '../spaces/space_provider.dart';
import '../timeline/timeline_provider.dart';
import 'folder_cache_provider.dart';
import 'widgets/folder_destination_sheet.dart';
import 'widgets/folder_explorer_items.dart';
import 'widgets/folder_organize_sheet.dart';
import 'widgets/folder_selection_bar.dart';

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
  static String _folderKey(String path) => 'folder:$path';
  static String _mediaKey(String id) => 'media:$id';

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
  int _totalMedia = 0;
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
  bool _actionBusy = false;
  final Set<String> _selectedKeys = {};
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
        _totalMedia = cachedEntry.totalMedia ?? cachedEntry.media.length;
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
    if (_selectionMode || _selectedKeys.isNotEmpty) {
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
            await _loadFolder(
              libraryId: selected,
              path: targetPath,
              silent: true,
            );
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
        _selectedKeys.clear();
        _selectionMode = false;
        _breadcrumbs = cached.breadcrumbs;
        _folders = cached.folders;
        _media = cached.media;
        _totalMedia = cached.totalMedia ?? cached.media.length;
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
          _selectedKeys.clear();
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
        if (!append) {
          _folders = res.folders;
        }
        if (append) {
          final seen = _media.map((m) => m.id).toSet();
          _media = [
            ..._media,
            ...res.media.where((m) => !seen.contains(m.id)),
          ];
          if (res.totalMedia >= 0) {
            _totalMedia = res.totalMedia;
          }
        } else {
          _media = res.media;
          _totalMedia =
              res.totalMedia >= 0 ? res.totalMedia : res.media.length;
          if (silent && _selectedKeys.isNotEmpty) {
            final validKeys = {
              ..._folders.map((f) => _folderKey(f.path)),
              ..._media.map((m) => _mediaKey(m.id)),
            };
            _selectedKeys.removeWhere((k) => !validKeys.contains(k));
            if (_selectedKeys.isEmpty) _selectionMode = false;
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
              folders: _folders,
              media: _media,
              totalMedia: _totalMedia,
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

  // ==========================================
  // Unified Selection (Folders + Media Files)
  // ==========================================

  List<String> get _selectedFolderPaths => _selectedKeys
      .where((k) => k.startsWith('folder:'))
      .map((k) => k.substring(7))
      .toList();

  List<String> get _selectedMediaIds => _selectedKeys
      .where((k) => k.startsWith('media:'))
      .map((k) => k.substring(6))
      .toList();

  bool get _isSelecting => _selectionMode || _selectedKeys.isNotEmpty;

  int get _totalLoadedEntries => _folders.length + _media.length;

  void _toggleEntryKey(String key) {
    setState(() {
      if (!_selectionMode) _selectionMode = true;
      if (_selectedKeys.contains(key)) {
        _selectedKeys.remove(key);
        if (_selectedKeys.isEmpty) _selectionMode = false;
      } else {
        _selectedKeys.add(key);
      }
    });
  }

  void _enterSelectionWithKey(String key) {
    HapticFeedback.selectionClick();
    setState(() {
      _selectionMode = true;
      _selectedKeys.add(key);
    });
  }

  void _toggleSelectMode() {
    setState(() {
      if (_selectionMode || _selectedKeys.isNotEmpty) {
        _selectionMode = false;
        _selectedKeys.clear();
      } else {
        _selectionMode = true;
      }
    });
  }

  void _selectAllVisible() {
    if (_totalLoadedEntries == 0) return;
    setState(() {
      _selectionMode = true;
      _selectedKeys
        ..clear()
        ..addAll(_folders.map((f) => _folderKey(f.path)))
        ..addAll(_media.map((m) => _mediaKey(m.id)));
    });
  }

  void _clearSelection() {
    setState(() {
      _selectionMode = false;
      _selectedKeys.clear();
    });
  }

  // ==========================================
  // File Manager Operations
  // ==========================================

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
          onSubmitted: (_) {
            if (nameCtrl.text.trim().isNotEmpty) Navigator.of(ctx).pop(true);
          },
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

  Future<void> _renameSelectedSingle() async {
    if (_selectedKeys.length != 1) return;
    final onlyKey = _selectedKeys.first;
    if (onlyKey.startsWith('folder:')) {
      final path = onlyKey.substring(7);
      final folder = _folders.where((f) => f.path == path).firstOrNull;
      if (folder != null) {
        await _showRenameDialog(folder: folder);
      }
      return;
    }
    if (onlyKey.startsWith('media:')) {
      final id = onlyKey.substring(6);
      final item = _media.where((m) => m.id == id).firstOrNull;
      if (item != null) {
        await _showRenameDialog(file: item);
      }
    }
  }

  Future<void> _showRenameDialog({
    FolderEntryRecord? folder,
    MediaItemRecord? file,
  }) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null || (folder == null && file == null)) return;

    final isFolder = folder != null;
    final initialValue = isFolder ? folder.name : file!.filename;
    final ctrl = TextEditingController(text: initialValue);

    final nextName = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isFolder ? 'Rename Folder' : 'Rename File'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: InputDecoration(
            labelText: isFolder ? 'Folder Name' : 'Filename',
          ),
          onSubmitted: (v) {
            if (v.trim().isNotEmpty) Navigator.of(ctx).pop(v.trim());
          },
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              final trimmed = ctrl.text.trim();
              if (trimmed.isNotEmpty) Navigator.of(ctx).pop(trimmed);
            },
            child: const Text('Rename'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (nextName == null ||
        nextName.isEmpty ||
        nextName == initialValue ||
        !mounted) {
      return;
    }

    setState(() => _actionBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      if (isFolder) {
        final res = await api.renameFolder(
          libraryId: libraryId,
          path: folder.path,
          newName: nextName,
        );
        if (!mounted) return;
        ref.read(folderCacheProvider.notifier).markAllDirty();
        _clearSelection();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Renamed folder to "${res.name}"')),
        );
        await _loadFolder(silent: true);
      } else {
        final res = await api.renameFile(
          libraryId: libraryId,
          mediaId: file!.id,
          newFilename: nextName,
        );
        if (!mounted) return;
        setState(() {
          _media =
              _media.map((m) => m.id == res.item.id ? res.item : m).toList();
        });
        ref.read(folderCacheProvider.notifier).patchMedia(res.item);
        ref.read(timelineProvider.notifier).patchItem(res.item);
        _clearSelection();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Renamed to "${res.item.filename}"')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _openDestinationSheet(
    FolderDestinationMode mode, {
    required List<String> folderPaths,
    required List<String> mediaIds,
  }) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null ||
        (folderPaths.isEmpty && mediaIds.isEmpty) ||
        _actionBusy) {
      return;
    }

    final outcome = await showFolderDestinationSheet(
      context,
      ref.read(apiClientProvider),
      mode: mode,
      sourceLibraryId: libraryId,
      currentPath: _currentPath,
      folderPaths: folderPaths,
      mediaIds: mediaIds,
      onFolderCreated: () {
        ref.read(folderCacheProvider.notifier).markAllDirty();
      },
    );
    if (outcome == null || !mounted) return;

    ref.read(folderCacheProvider.notifier).markAllDirty();
    _clearSelection();
    await _loadFolder(silent: true);
    await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    if (!mounted) return;

    final String message;
    if (outcome.moveResult != null) {
      final res = outcome.moveResult!;
      final parts = <String>[];
      if (res.movedFoldersCount > 0) {
        parts.add('${res.movedFoldersCount} folder(s)');
      }
      if (res.movedMediaCount > 0) {
        parts.add('${res.movedMediaCount} file(s)');
      }
      if (parts.isNotEmpty) {
        message = 'Moved ${parts.join(' & ')}';
      } else if (res.skippedCount > 0) {
        message = 'Skipped ${res.skippedCount} existing item(s)';
      } else if (res.errors.isNotEmpty) {
        message = res.errors.first;
      } else {
        message = 'No items moved';
      }
    } else if (outcome.copyResult != null) {
      final res = outcome.copyResult!;
      final parts = <String>[];
      if (res.copiedFoldersCount > 0) {
        parts.add('${res.copiedFoldersCount} folder(s)');
      }
      if (res.copiedMediaCount > 0) {
        parts.add('${res.copiedMediaCount} file(s)');
      }
      if (parts.isNotEmpty) {
        message = 'Copied ${parts.join(' & ')}';
      } else if (res.skippedCount > 0) {
        message = 'Skipped ${res.skippedCount} existing item(s)';
      } else if (res.errors.isNotEmpty) {
        message = res.errors.first;
      } else {
        message = 'No items copied';
      }
    } else {
      return;
    }

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _confirmDeleteEntries({
    required List<String> folderPaths,
    required List<String> mediaIds,
  }) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null ||
        (folderPaths.isEmpty && mediaIds.isEmpty) ||
        _actionBusy) {
      return;
    }

    final folderMap = {for (final f in _folders) f.path: f};
    final parts = <String>[];
    if (folderPaths.isNotEmpty) {
      final label = folderPaths.length == 1
          ? '"${folderMap[folderPaths.first]?.name ?? folderPaths.first.split('/').last}"'
          : '${folderPaths.length} folders';
      parts.add('$label (including any subfolders and files inside)');
    }
    if (mediaIds.isNotEmpty) {
      parts.add(
        '${mediaIds.length} file${mediaIds.length == 1 ? '' : 's'}',
      );
    }

    final p = context.palette;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Permanently Delete Selected?'),
        content: Text(
          'This will permanently delete ${parts.join(' and ')} from disk. This action cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: p.danger,
              foregroundColor: AppPalette.foregroundForAccent(p.danger),
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete Permanently'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    await _executeDeleteEntries(
      libraryId: libraryId,
      folderPaths: folderPaths,
      mediaIds: mediaIds,
      deleteNonMedia: false,
    );
  }

  Future<void> _executeDeleteEntries({
    required String libraryId,
    required List<String> folderPaths,
    required List<String> mediaIds,
    required bool deleteNonMedia,
  }) async {
    setState(() => _actionBusy = true);
    try {
      final res = await ref.read(apiClientProvider).deleteFolderEntries(
            libraryId: libraryId,
            folderPaths: folderPaths,
            mediaIds: mediaIds,
            deleteNonMedia: deleteNonMedia,
          );
      if (!mounted) return;

      ref.read(folderCacheProvider.notifier).markAllDirty();
      _clearSelection();
      await _loadFolder(silent: true);
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      if (!mounted) return;

      final parts = <String>[];
      if (res.deletedFoldersCount > 0) {
        parts.add('${res.deletedFoldersCount} folder(s)');
      }
      if (res.deletedMediaCount > 0) {
        parts.add('${res.deletedMediaCount} file(s)');
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            'Deleted ${parts.isNotEmpty ? parts.join(' & ') : 'selected items'}',
          ),
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      final nonMediaCount =
          (e.details?['nonMediaFilesCount'] as num?)?.toInt();
      if (e.statusCode == 409 && !deleteNonMedia && nonMediaCount != null) {
        setState(() => _actionBusy = false);
        final samples =
            (e.details?['sampleFiles'] as List<dynamic>? ?? const [])
                .whereType<String>()
                .toList();
        final sampleHint =
            samples.isNotEmpty ? ' (e.g. ${samples.join(', ')})' : '';
        final p = context.palette;
        final confirmForce = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Delete Non-Media Files Too?'),
            content: Text(
              'Selected folder(s) contain $nonMediaCount non-media file(s)$sampleHint. Confirm to permanently remove everything from disk.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: p.danger,
                  foregroundColor: AppPalette.foregroundForAccent(p.danger),
                ),
                onPressed: () => Navigator.of(ctx).pop(true),
                child: const Text('Delete Everything'),
              ),
            ],
          ),
        );
        if (confirmForce == true && mounted) {
          await _executeDeleteEntries(
            libraryId: libraryId,
            folderPaths: folderPaths,
            mediaIds: mediaIds,
            deleteNonMedia: true,
          );
        }
        return;
      }
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(e.message)));
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _exportEntries({
    required List<String> folderPaths,
    required List<String> mediaIds,
    String? archiveName,
  }) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null ||
        (folderPaths.isEmpty && mediaIds.isEmpty) ||
        _actionBusy) {
      return;
    }

    setState(() => _actionBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      // Single media file -> share original file directly without ZIP overhead
      if (folderPaths.isEmpty && mediaIds.length == 1) {
        final single =
            _media.where((m) => m.id == mediaIds.first).firstOrNull;
        if (single != null) {
          await shareSelectedMediaFiles(context, api, [single]);
          return;
        }
      }

      final zipFile = await api.downloadFolderEntriesZip(
        libraryId: libraryId,
        folderPaths: folderPaths,
        mediaIds: mediaIds,
        archiveName: archiveName ??
            (_breadcrumbs.isNotEmpty ? _breadcrumbs.last.name : 'files'),
      );
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(zipFile.path, mimeType: 'application/zip')],
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _openOrganizeSheet({
    required List<String> folderPaths,
    required List<String> mediaIds,
  }) async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null ||
        (folderPaths.isEmpty && mediaIds.isEmpty) ||
        _actionBusy) {
      return;
    }

    final outcome = await showFolderOrganizeSheet(
      context,
      ref.read(apiClientProvider),
      libraryId: libraryId,
      folderPaths: folderPaths,
      mediaIds: mediaIds,
    );
    if (outcome == null || !mounted) return;

    ref.read(folderCacheProvider.notifier).markAllDirty();
    _clearSelection();
    await _loadFolder(silent: true);
    await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(outcome.message)),
    );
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

  void _showFolderActions(
    FolderEntryRecord folder, {
    required bool isOwner,
    required bool canEdit,
  }) {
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
              title: Text(
                'Open "${folder.name}"',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              onTap: () {
                Navigator.of(ctx).pop();
                _navigateToPath(folder.path);
              },
            ),
            if (canEdit)
              ListTile(
                leading: Icon(Icons.auto_awesome_outlined, color: p.accent),
                title: const Text('Organize (Fav, ★, People, Tags)'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openOrganizeSheet(
                    folderPaths: [folder.path],
                    mediaIds: const [],
                  );
                },
              ),
            if (isOwner) ...[
              ListTile(
                leading: Icon(Icons.drive_file_rename_outline, color: p.accent),
                title: const Text('Rename Folder'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _showRenameDialog(folder: folder);
                },
              ),
              ListTile(
                leading: Icon(Icons.drive_file_move_outlined, color: p.accent),
                title: const Text('Move to...'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openDestinationSheet(
                    FolderDestinationMode.move,
                    folderPaths: [folder.path],
                    mediaIds: const [],
                  );
                },
              ),
              ListTile(
                leading: Icon(Icons.copy_outlined, color: p.accent),
                title: const Text('Copy to...'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openDestinationSheet(
                    FolderDestinationMode.copy,
                    folderPaths: [folder.path],
                    mediaIds: const [],
                  );
                },
              ),
            ],
            ListTile(
              leading: Icon(Icons.folder_zip_outlined, color: p.accent),
              title: const Text('Download / Share ZIP'),
              onTap: () {
                Navigator.of(ctx).pop();
                _exportEntries(
                  folderPaths: [folder.path],
                  mediaIds: const [],
                  archiveName: folder.name,
                );
              },
            ),
            if (isOwner)
              ListTile(
                leading: Icon(Icons.delete_forever_outlined, color: p.danger),
                title: Text(
                  'Delete Permanently',
                  style: TextStyle(color: p.danger),
                ),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _confirmDeleteEntries(
                    folderPaths: [folder.path],
                    mediaIds: const [],
                  );
                },
              ),
          ],
        ),
      ),
    );
  }

  void _showMediaActions(
    MediaItemRecord item, {
    required bool isOwner,
    required bool canEdit,
  }) {
    final p = context.palette;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: Icon(Icons.visibility_outlined, color: p.accent),
              title: Text(
                item.filename,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(FolderListRow.formatMediaSubtitle(item)),
              onTap: () {
                Navigator.of(ctx).pop();
                _openLightbox(_media.indexOf(item));
              },
            ),
            if (canEdit)
              ListTile(
                leading: Icon(Icons.auto_awesome_outlined, color: p.accent),
                title: const Text('Organize (Fav, ★, People, Tags)'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openOrganizeSheet(
                    folderPaths: const [],
                    mediaIds: [item.id],
                  );
                },
              ),
            if (isOwner) ...[
              ListTile(
                leading: Icon(Icons.drive_file_rename_outline, color: p.accent),
                title: const Text('Rename File'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _showRenameDialog(file: item);
                },
              ),
              ListTile(
                leading: Icon(Icons.drive_file_move_outlined, color: p.accent),
                title: const Text('Move to...'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openDestinationSheet(
                    FolderDestinationMode.move,
                    folderPaths: const [],
                    mediaIds: [item.id],
                  );
                },
              ),
              ListTile(
                leading: Icon(Icons.copy_outlined, color: p.accent),
                title: const Text('Copy to...'),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _openDestinationSheet(
                    FolderDestinationMode.copy,
                    folderPaths: const [],
                    mediaIds: [item.id],
                  );
                },
              ),
            ],
            ListTile(
              leading: Icon(Icons.share_outlined, color: p.accent),
              title: const Text('Share File'),
              onTap: () {
                Navigator.of(ctx).pop();
                _exportEntries(
                  folderPaths: const [],
                  mediaIds: [item.id],
                );
              },
            ),
            if (isOwner)
              ListTile(
                leading: Icon(Icons.delete_forever_outlined, color: p.danger),
                title: Text(
                  'Delete Permanently',
                  style: TextStyle(color: p.danger),
                ),
                onTap: () {
                  Navigator.of(ctx).pop();
                  _confirmDeleteEntries(
                    folderPaths: const [],
                    mediaIds: [item.id],
                  );
                },
              ),
          ],
        ),
      ),
    );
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
                _totalMedia = (_totalMedia - 1).clamp(0, _totalMedia);
              });
              ref
                  .read(folderCacheProvider.notifier)
                  .removeMediaIds([updated.id]);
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
              _totalMedia = (_totalMedia - 1).clamp(0, _totalMedia);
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
      _totalMedia = 0;
      _cursor = null;
      _hasMore = false;
      _error = null;
      _loading = true;
      _selectionMode = false;
      _selectedKeys.clear();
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
    final canUpload = role != null && role != SpaceRole.viewer;
    final totalVisible = _totalLoadedEntries;
    final selectedFolderPaths = _selectedFolderPaths;
    final selectedMediaIds = _selectedMediaIds;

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
                        for (final crumb in _breadcrumbs)
                          if (crumb.path.isNotEmpty) ...[
                            Padding(
                              padding:
                                  const EdgeInsets.symmetric(horizontal: 4),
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
                        if (canUpload)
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
          if (totalVisible > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 0, 12, 8),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      '${_folders.length} folder${_folders.length == 1 ? '' : 's'} · $_totalMedia file${_totalMedia == 1 ? '' : 's'}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        color: p.contentMuted,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  if (_isSelecting && _selectedKeys.length < totalVisible)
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
                      _isSelecting ? Icons.close : Icons.check_box_outlined,
                      size: 15,
                    ),
                    label: Text(_isSelecting ? 'Cancel' : 'Select'),
                    style: OutlinedButton.styleFrom(
                      visualDensity: VisualDensity.compact,
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                    ),
                  ),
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
                                              _selectedKeys.isNotEmpty
                                                  ? 96
                                                  : 16,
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
                                                    final key =
                                                        _folderKey(folder.path);
                                                    final isSelected =
                                                        _selectedKeys
                                                            .contains(key);
                                                    return FolderGridTileCard(
                                                      key: ValueKey(
                                                        'folder-grid-${folder.path}',
                                                      ),
                                                      folder: folder,
                                                      api: api,
                                                      selectionMode:
                                                          _isSelecting,
                                                      isSelected: isSelected,
                                                      onTap: _isSelecting
                                                          ? () =>
                                                              _toggleEntryKey(
                                                                key,
                                                              )
                                                          : () =>
                                                              _navigateToPath(
                                                                folder.path,
                                                              ),
                                                      onLongPress: () =>
                                                          _enterSelectionWithKey(
                                                        key,
                                                      ),
                                                      onSelectToggle: () =>
                                                          _toggleEntryKey(key),
                                                      onOpenMenu: () =>
                                                          _showFolderActions(
                                                        folder,
                                                        isOwner: isOwner,
                                                        canEdit: canUpload,
                                                      ),
                                                    );
                                                  }
                                                  final mediaIdx =
                                                      idx - _folders.length;
                                                  final item = _media[mediaIdx];
                                                  final key =
                                                      _mediaKey(item.id);
                                                  final isSelected =
                                                      _selectedKeys
                                                          .contains(key);
                                                  return FolderMediaGridCard(
                                                    key: ValueKey(
                                                      'media-grid-${item.id}',
                                                    ),
                                                    item: item,
                                                    api: api,
                                                    selectionMode: _isSelecting,
                                                    isSelected: isSelected,
                                                    onTap: _isSelecting
                                                        ? () => _toggleEntryKey(
                                                              key,
                                                            )
                                                        : () => _openLightbox(
                                                              mediaIdx,
                                                            ),
                                                    onLongPress: () =>
                                                        _enterSelectionWithKey(
                                                      key,
                                                    ),
                                                    onSelectToggle: () =>
                                                        _toggleEntryKey(key),
                                                    onOpenMenu: () =>
                                                        _showMediaActions(
                                                      item,
                                                      isOwner: isOwner,
                                                      canEdit: canUpload,
                                                    ),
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
                                          bottom: _selectedKeys.isNotEmpty
                                              ? 96
                                              : 16,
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
                                            final key =
                                                _folderKey(folder.path);
                                            final isSelected =
                                                _selectedKeys.contains(key);
                                            return FolderListRow(
                                              key: ValueKey(
                                                'folder-list-${folder.path}',
                                              ),
                                              title: folder.name,
                                              subtitle:
                                                  'Folder · ${folder.itemCount} item${folder.itemCount == 1 ? '' : 's'}',
                                              coverMediaId: folder.coverMediaId,
                                              isFolder: true,
                                              selectionMode: _isSelecting,
                                              isSelected: isSelected,
                                              api: api,
                                              onTap: _isSelecting
                                                  ? () => _toggleEntryKey(key)
                                                  : () => _navigateToPath(
                                                        folder.path,
                                                      ),
                                              onLongPress: () =>
                                                  _enterSelectionWithKey(key),
                                              trailing: _isSelecting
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
                                                          _toggleEntryKey(key),
                                                    )
                                                  : IconButton(
                                                      icon: Icon(
                                                        Icons.more_vert,
                                                        size: 18,
                                                        color: p.contentMuted,
                                                      ),
                                                      onPressed: () =>
                                                          _showFolderActions(
                                                        folder,
                                                        isOwner: isOwner,
                                                        canEdit: canUpload,
                                                      ),
                                                    ),
                                            );
                                          }
                                          final mediaIdx =
                                              idx - _folders.length;
                                          final item = _media[mediaIdx];
                                          final key = _mediaKey(item.id);
                                          final isSelected =
                                              _selectedKeys.contains(key);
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
                                            selectionMode: _isSelecting,
                                            isSelected: isSelected,
                                            onTap: _isSelecting
                                                ? () => _toggleEntryKey(key)
                                                : () => _openLightbox(mediaIdx),
                                            onLongPress: () =>
                                                _enterSelectionWithKey(key),
                                            trailing: _isSelecting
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
                                                        _toggleEntryKey(key),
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
                                                      isOwner: isOwner,
                                                      canEdit: canUpload,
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
        if (_selectedKeys.isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: FolderSelectionBar(
              selectedFoldersCount: selectedFolderPaths.length,
              selectedMediaCount: selectedMediaIds.length,
              totalLoadedEntriesCount: totalVisible,
              isOwner: isOwner,
              canEdit: canUpload,
              busy: _actionBusy,
              onDeselect: _clearSelection,
              onSelectAll: _selectAllVisible,
              onOrganize: () => _openOrganizeSheet(
                folderPaths: selectedFolderPaths,
                mediaIds: selectedMediaIds,
              ),
              onRename: _renameSelectedSingle,
              onMove: () => _openDestinationSheet(
                FolderDestinationMode.move,
                folderPaths: selectedFolderPaths,
                mediaIds: selectedMediaIds,
              ),
              onCopy: () => _openDestinationSheet(
                FolderDestinationMode.copy,
                folderPaths: selectedFolderPaths,
                mediaIds: selectedMediaIds,
              ),
              onExportZip: () => _exportEntries(
                folderPaths: selectedFolderPaths,
                mediaIds: selectedMediaIds,
              ),
              onDelete: () => _confirmDeleteEntries(
                folderPaths: selectedFolderPaths,
                mediaIds: selectedMediaIds,
              ),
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
