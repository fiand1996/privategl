import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../../core/utils/timeline_group_utils.dart';
import '../../features/spaces/space_provider.dart';
import '../../features/timeline/timeline_provider.dart';
import 'bulk_action_sheets.dart';
import 'grouped_media_timeline.dart';
import 'media_selection_bar.dart';

/// Stateful paginated timeline feed backed by [GroupedMediaTimeline], handling
/// initial load, cursor pagination, pull-to-refresh, multi-select bulk actions,
/// empty/error states, and syncing mutations back to [timelineProvider].
class PaginatedTimelineView extends ConsumerStatefulWidget {
  const PaginatedTimelineView({
    super.key,
    required this.fetchPage,
    this.shouldRemoveOnUpdate,
    this.onTotalChanged,
    this.enableSelection = true,
    this.selectionScope = MediaSelectionScope.library,
    this.albumIdForRemoval,
    this.onSelectionModeChanged,
    this.emptyTitle = 'No media found',
    this.emptySubtitle,
    this.emptyIcon = Icons.photo_library_outlined,
  });

  final Future<MediaTimelineResponse> Function(String? cursor) fetchPage;
  final bool Function(MediaItemRecord item)? shouldRemoveOnUpdate;
  final void Function(int totalItems)? onTotalChanged;
  final bool enableSelection;
  final MediaSelectionScope selectionScope;
  final String? albumIdForRemoval;
  final ValueChanged<bool>? onSelectionModeChanged;
  final String emptyTitle;
  final String? emptySubtitle;
  final IconData emptyIcon;

  @override
  ConsumerState<PaginatedTimelineView> createState() =>
      PaginatedTimelineViewState();
}

class PaginatedTimelineViewState extends ConsumerState<PaginatedTimelineView> {
  final _scrollCtrl = ScrollController();
  List<MediaTimelineGroup> _groups = const [];
  String? _cursor;
  bool _hasMore = false;
  int _totalItems = 0;
  bool _loading = true;
  bool _loadingMore = false;
  bool _selectionMode = false;
  bool _bulkBusy = false;
  final Set<String> _selectedIds = {};
  String? _error;

  bool get selectionMode => _selectionMode;
  int get selectedCount => _selectedIds.length;
  bool get hasItems => _groups.any((g) => g.items.isNotEmpty);

  List<MediaItemRecord> get _loadedItems =>
      _groups.expand((g) => g.items).toList(growable: false);

  void toggleSelectionMode() {
    setState(() {
      if (_selectionMode) {
        _selectionMode = false;
        _selectedIds.clear();
      } else {
        _selectionMode = true;
      }
    });
    widget.onSelectionModeChanged?.call(_selectionMode);
  }

  void clearSelection() {
    setState(() {
      _selectionMode = false;
      _selectedIds.clear();
    });
    widget.onSelectionModeChanged?.call(false);
  }

  void selectAllLoaded() {
    final loaded = _loadedItems;
    if (loaded.isEmpty) return;
    setState(() {
      _selectionMode = true;
      _selectedIds
        ..clear()
        ..addAll(loaded.map((e) => e.id));
    });
    widget.onSelectionModeChanged?.call(true);
  }

  void _toggleSelect(MediaItemRecord item) {
    setState(() {
      if (!_selectionMode) _selectionMode = true;
      if (_selectedIds.contains(item.id)) {
        _selectedIds.remove(item.id);
        if (_selectedIds.isEmpty) _selectionMode = false;
      } else {
        _selectedIds.add(item.id);
      }
    });
    widget.onSelectionModeChanged?.call(_selectionMode);
  }

  void _enterSelectionWith(MediaItemRecord item) {
    if (!widget.enableSelection) return;
    HapticFeedback.selectionClick();
    setState(() {
      _selectionMode = true;
      _selectedIds.add(item.id);
    });
    widget.onSelectionModeChanged?.call(true);
  }

  @override
  void initState() {
    super.initState();
    Future.microtask(() => reload());
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> reload() => _load(append: false);

  void clearAll() {
    setState(() {
      _groups = const [];
      _cursor = null;
      _hasMore = false;
      _totalItems = 0;
      _selectionMode = false;
      _selectedIds.clear();
    });
    widget.onSelectionModeChanged?.call(false);
    widget.onTotalChanged?.call(0);
  }

  Future<void> _load({required bool append}) async {
    if (append) {
      if (_loadingMore || !_hasMore || _cursor == null) return;
      setState(() => _loadingMore = true);
    } else {
      setState(() {
        _loading = true;
        _error = null;
      });
    }

    try {
      final res = await widget.fetchPage(append ? _cursor : null);
      if (!mounted) return;
      setState(() {
        _groups =
            append ? mergeTimelineGroups(_groups, res.groups) : res.groups;
        _cursor = res.nextCursor;
        _hasMore = res.hasMore;
        if (!append || res.totalItems >= 0) {
          _totalItems = res.totalItems;
        }
        _loading = false;
        _loadingMore = false;
      });
      if (!append || res.totalItems >= 0) {
        widget.onTotalChanged?.call(_totalItems);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        if (!append) _error = e.toString();
      });
    }
  }

  void _handleUpdated(MediaItemRecord updated) {
    final shouldRemove = widget.shouldRemoveOnUpdate?.call(updated) ??
        (updated.isArchived || updated.isTrashed);
    setState(() {
      _groups = patchTimelineGroups(
        _groups,
        updated,
        shouldRemove: (_) => shouldRemove,
      );
      if (shouldRemove && _totalItems > 0) {
        _totalItems--;
      }
    });
    if (shouldRemove) {
      widget.onTotalChanged?.call(_totalItems);
      if (!updated.isTrashed && !updated.isArchived) {
        ref.read(timelineProvider.notifier).loadInitial(silent: true);
      }
    }
    ref.read(timelineProvider.notifier).patchItem(updated);
  }

  void _handleRemoved(String removedId) {
    setState(() {
      _groups = removeTimelineItemFromGroups(_groups, removedId);
      _selectedIds.remove(removedId);
      if (_totalItems > 0) _totalItems--;
    });
    widget.onTotalChanged?.call(_totalItems);
    ref.read(timelineProvider.notifier).removeItem(removedId);
  }

  Future<void> _runBulkUpdate({
    bool? isFavorite,
    int? rating,
    bool? isArchived,
    bool? isTrashed,
    bool removeFromList = false,
    String? snackMessage,
  }) async {
    final selected =
        _loadedItems.where((e) => _selectedIds.contains(e.id)).toList();
    if (selected.isEmpty || _bulkBusy) return;
    final ids = selected.map((e) => e.id).toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isFavorite: isFavorite,
            rating: rating,
            isArchived: isArchived,
            isTrashed: isTrashed,
          );
      if (!mounted) return;
      if (removeFromList) {
        for (final id in ids) {
          _groups = removeTimelineItemFromGroups(_groups, id);
          if (_totalItems > 0) _totalItems--;
          if (isTrashed == true || isArchived == true) {
            ref.read(timelineProvider.notifier).removeItem(id);
          }
        }
        widget.onTotalChanged?.call(_totalItems);
        if (isArchived == false || isTrashed == false) {
          await ref.read(timelineProvider.notifier).loadInitial(silent: true);
        }
      } else {
        for (final item in selected) {
          final updated = item.copyWith(
            isFavorite: isFavorite ?? item.isFavorite,
            rating: rating ?? item.rating,
          );
          final shouldRemove = widget.shouldRemoveOnUpdate?.call(updated) ?? false;
          _groups = patchTimelineGroups(
            _groups,
            updated,
            shouldRemove: (_) => shouldRemove,
          );
          if (shouldRemove && _totalItems > 0) _totalItems--;
          ref.read(timelineProvider.notifier).patchItem(updated);
        }
        widget.onTotalChanged?.call(_totalItems);
      }
      clearSelection();
      if (snackMessage != null && mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(snackMessage)));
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

  Future<void> _bulkRemoveFromAlbum() async {
    final albumId = widget.albumIdForRemoval;
    if (albumId == null || _selectedIds.isEmpty || _bulkBusy) return;
    final ids = _selectedIds.toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).updateAlbum(
            albumId,
            removeMediaIds: ids,
          );
      if (!mounted) return;
      for (final id in ids) {
        _groups = removeTimelineItemFromGroups(_groups, id);
        if (_totalItems > 0) _totalItems--;
      }
      widget.onTotalChanged?.call(_totalItems);
      clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Removed ${ids.length} item(s) from album')),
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

  Future<void> _bulkDeleteForever() async {
    if (_selectedIds.isEmpty || _bulkBusy) return;
    final count = _selectedIds.length;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete $count item${count == 1 ? '' : 's'} forever?'),
        content: const Text(
          'Selected files will be permanently deleted from disk. This cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete Forever'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final ids = _selectedIds.toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).deleteMediaPermanently(ids);
      if (!mounted) return;
      for (final id in ids) {
        _groups = removeTimelineItemFromGroups(_groups, id);
        if (_totalItems > 0) _totalItems--;
      }
      widget.onTotalChanged?.call(_totalItems);
      clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Deleted ${ids.length} item(s) permanently')),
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

  Future<void> _bulkAddToAlbum() async {
    if (_selectedIds.isEmpty) return;
    final ok = await showAddToAlbumSheet(
      context,
      ref.read(apiClientProvider),
      _selectedIds.toList(),
    );
    if (ok && mounted) {
      clearSelection();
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
      clearSelection();
      await reload();
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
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
      clearSelection();
      await reload();
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    }
  }

  Future<void> _bulkMove() async {
    if (_selectedIds.isEmpty) return;
    final res = await showMoveToFolderSheet(
      context,
      ref.read(apiClientProvider),
      mediaIds: _selectedIds.toList(),
    );
    if (res != null && mounted) {
      clearSelection();
      await reload();
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Moved ${res.movedCount} item(s)')),
        );
      }
    }
  }

  Future<void> _bulkShare() async {
    final selected =
        _loadedItems.where((e) => _selectedIds.contains(e.id)).toList();
    if (selected.isEmpty || _bulkBusy) return;
    setState(() => _bulkBusy = true);
    try {
      await shareSelectedMediaFiles(
        context,
        ref.read(apiClientProvider),
        selected,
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

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    if (_loading && _groups.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null && _groups.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                _error!,
                textAlign: TextAlign.center,
                style: TextStyle(color: p.danger),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: reload,
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (_groups.isEmpty) {
      return RefreshIndicator(
        onRefresh: reload,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            SizedBox(
              height: MediaQuery.of(context).size.height * 0.55,
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(widget.emptyIcon, size: 46, color: p.contentSubtle),
                      const SizedBox(height: 12),
                      Text(
                        widget.emptyTitle,
                        style: TextStyle(
                          fontWeight: FontWeight.w600,
                          color: p.contentPrimary,
                        ),
                      ),
                      if (widget.emptySubtitle != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          widget.emptySubtitle!,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: 13,
                            color: p.contentMuted,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }

    final role = ref.watch(spaceProvider).activeSpace?.role;
    final isOwner = role == SpaceRole.owner;
    final canEdit = role != null && role != SpaceRole.viewer;
    final loaded = _loadedItems;
    final selectedItems =
        loaded.where((e) => _selectedIds.contains(e.id)).toList();

    return Stack(
      children: [
        GroupedMediaTimeline(
          groups: _groups,
          controller: _scrollCtrl,
          loadingMore: _loadingMore,
          selectionMode: widget.enableSelection && _selectionMode,
          selectedIds: widget.enableSelection ? _selectedIds : const {},
          onToggleSelect: widget.enableSelection ? _toggleSelect : null,
          onLongPressItem:
              widget.enableSelection ? _enterSelectionWith : null,
          bottomPadding: selectedItems.isNotEmpty ? 96 : 24,
          onLoadMore: () => _load(append: true),
          onRefresh: reload,
          onItemUpdated: _handleUpdated,
          onItemRemoved: _handleRemoved,
        ),
        if (widget.enableSelection && selectedItems.isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MediaSelectionBar(
              selectedCount: selectedItems.length,
              totalLoadedCount: loaded.length,
              scope: widget.selectionScope,
              busy: _bulkBusy,
              canEdit: canEdit,
              isOwner: isOwner,
              allSelectedAreFavorite: selectedItems.every((e) => e.isFavorite),
              onDeselect: clearSelection,
              onSelectAll: selectAllLoaded,
              onFavorite: () => _runBulkUpdate(
                isFavorite: !selectedItems.every((e) => e.isFavorite),
              ),
              onRate: (r) => _runBulkUpdate(rating: r),
              onAddToAlbum: _bulkAddToAlbum,
              onRemoveFromAlbum: widget.albumIdForRemoval != null
                  ? _bulkRemoveFromAlbum
                  : null,
              onPeople: _bulkPeople,
              onTags: _bulkTags,
              onMove: _bulkMove,
              onShare: _bulkShare,
              onArchive: () => _runBulkUpdate(
                isArchived: true,
                removeFromList: true,
                snackMessage: 'Moved ${selectedItems.length} item(s) to Archive',
              ),
              onUnarchive: () => _runBulkUpdate(
                isArchived: false,
                removeFromList: true,
                snackMessage:
                    'Restored ${selectedItems.length} item(s) to Photos',
              ),
              onTrash: () => _runBulkUpdate(
                isTrashed: true,
                removeFromList: true,
                snackMessage: 'Moved ${selectedItems.length} item(s) to Trash',
              ),
              onRestore: () => _runBulkUpdate(
                isTrashed: false,
                removeFromList: true,
                snackMessage:
                    'Restored ${selectedItems.length} item(s) from Trash',
              ),
              onDeleteForever: _bulkDeleteForever,
            ),
          ),
      ],
    );
  }
}
