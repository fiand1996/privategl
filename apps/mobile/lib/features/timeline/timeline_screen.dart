import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/bulk_action_sheets.dart';
import '../../common/widgets/grouped_media_timeline.dart';
import '../../common/widgets/media_selection_bar.dart';
import '../../core/models/enums.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../lightbox/lightbox_screen.dart';
import '../spaces/space_provider.dart';
import 'timeline_provider.dart';

class TimelineScreen extends ConsumerStatefulWidget {
  const TimelineScreen({super.key});

  @override
  ConsumerState<TimelineScreen> createState() => TimelineScreenState();
}

class TimelineScreenState extends ConsumerState<TimelineScreen> {
  final _scrollCtrl = ScrollController();
  bool _selectionMode = false;
  bool _bulkBusy = false;
  final Set<String> _selectedIds = {};

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScroll);
  }

  @override
  void dispose() {
    _scrollCtrl.removeListener(_onScroll);
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _onScroll() {
    if (!_scrollCtrl.hasClients) return;
    final pos = _scrollCtrl.position;
    if (pos.pixels >= pos.maxScrollExtent - 500) {
      ref.read(timelineProvider.notifier).loadMore();
    }
  }

  List<MediaItemRecord> _loadedItems(TimelineState state) =>
      state.groups.expand((g) => g.items).toList(growable: false);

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
  }

  void _enterSelectionWith(MediaItemRecord item) {
    HapticFeedback.selectionClick();
    setState(() {
      _selectionMode = true;
      _selectedIds.add(item.id);
    });
  }

  void _toggleSelectionMode() {
    setState(() {
      if (_selectionMode) {
        _selectionMode = false;
        _selectedIds.clear();
      } else {
        _selectionMode = true;
      }
    });
  }

  void _selectAllLoaded(TimelineState state) {
    final loaded = _loadedItems(state);
    if (loaded.isEmpty) return;
    setState(() {
      _selectionMode = true;
      _selectedIds
        ..clear()
        ..addAll(loaded.map((e) => e.id));
    });
  }

  void _clearSelection() {
    setState(() {
      _selectionMode = false;
      _selectedIds.clear();
    });
  }

  bool handleBackPress() {
    if (_selectionMode || _selectedIds.isNotEmpty) {
      _clearSelection();
      return true;
    }
    return false;
  }

  Future<void> _bulkFavorite(List<MediaItemRecord> selected) async {
    if (selected.isEmpty || _bulkBusy) return;
    final nextFav = !selected.every((e) => e.isFavorite);
    final ids = selected.map((e) => e.id).toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isFavorite: nextFav,
          );
      if (!mounted) return;
      final notifier = ref.read(timelineProvider.notifier);
      for (final item in selected) {
        notifier.patchItem(item.copyWith(isFavorite: nextFav));
      }
      _clearSelection();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkRate(List<MediaItemRecord> selected, int rating) async {
    if (selected.isEmpty || _bulkBusy) return;
    final ids = selected.map((e) => e.id).toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            rating: rating,
          );
      if (!mounted) return;
      final notifier = ref.read(timelineProvider.notifier);
      for (final item in selected) {
        notifier.patchItem(item.copyWith(rating: rating));
      }
      _clearSelection();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _bulkBusy = false);
    }
  }

  Future<void> _bulkArchiveOrTrash(
    List<MediaItemRecord> selected, {
    bool archive = false,
    bool trash = false,
  }) async {
    if (selected.isEmpty || _bulkBusy) return;
    final ids = selected.map((e) => e.id).toList();
    setState(() => _bulkBusy = true);
    try {
      await ref.read(apiClientProvider).bulkUpdateMedia(
            ids: ids,
            isArchived: archive ? true : null,
            isTrashed: trash ? true : null,
          );
      if (!mounted) return;
      final notifier = ref.read(timelineProvider.notifier);
      for (final id in ids) {
        notifier.removeItem(id);
      }
      _clearSelection();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            trash
                ? 'Moved ${ids.length} item(s) to Trash'
                : 'Moved ${ids.length} item(s) to Archive',
          ),
        ),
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
      _clearSelection();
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
      _clearSelection();
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Moved ${res.movedCount} item(s)')),
        );
      }
    }
  }

  Future<void> _bulkShare(List<MediaItemRecord> selected) async {
    if (selected.isEmpty || _bulkBusy) return;
    setState(() => _bulkBusy = true);
    try {
      await shareSelectedMediaFiles(
        context,
        ref.read(apiClientProvider),
        selected,
        archivePrefix: 'photos',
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

  Future<void> _openLightbox(
    List<MediaItemRecord> allItems,
    int initialIndex,
  ) async {
    await Navigator.of(context, rootNavigator: true).push<void>(
      MaterialPageRoute(
        builder: (_) => LightboxScreen(
          items: allItems,
          initialIndex: initialIndex,
          onItemUpdated: (updated) =>
              ref.read(timelineProvider.notifier).patchItem(updated),
          onItemRemoved: (id) =>
              ref.read(timelineProvider.notifier).removeItem(id),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final state = ref.watch(timelineProvider);
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final isOwner = role == SpaceRole.owner;
    final canEdit = role != null && role != SpaceRole.viewer;
    final loaded = _loadedItems(state);
    final selectedItems =
        loaded.where((e) => _selectedIds.contains(e.id)).toList();

    Widget content;
    if (state.loading && state.groups.isEmpty) {
      content = const Center(child: CircularProgressIndicator());
    } else if (state.error != null && state.groups.isEmpty) {
      content = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.cloud_off_outlined, size: 42, color: p.contentMuted),
              const SizedBox(height: 12),
              Text(
                state.error!,
                textAlign: TextAlign.center,
                style: TextStyle(color: p.contentSecondary),
              ),
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: () =>
                    ref.read(timelineProvider.notifier).loadInitial(),
                icon: const Icon(Icons.refresh),
                label: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    } else if (state.groups.isEmpty) {
      content = RefreshIndicator(
        onRefresh: () => ref.read(timelineProvider.notifier).loadInitial(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            SizedBox(
              height: MediaQuery.of(context).size.height * 0.55,
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.photo_library_outlined,
                      size: 48,
                      color: p.contentSubtle,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      state.hasActiveFilters
                          ? 'No matching media'
                          : 'No media in this Space yet',
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        color: p.contentPrimary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      state.hasActiveFilters
                          ? 'Try clearing or changing your active filters'
                          : 'Scan a library or tap + to upload photos',
                      style: TextStyle(color: p.contentMuted, fontSize: 13),
                    ),
                    if (state.hasActiveFilters) ...[
                      const SizedBox(height: 14),
                      FilledButton.tonal(
                        onPressed: () =>
                            ref.read(timelineProvider.notifier).clearFilters(),
                        child: const Text('Show All Photos'),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      );
    } else {
      content = GroupedMediaTimeline(
        groups: state.groups,
        controller: _scrollCtrl,
        loadingMore: state.loadingMore,
        selectionMode: _selectionMode,
        selectedIds: _selectedIds,
        onToggleSelect: _toggleSelect,
        onLongPressItem: _enterSelectionWith,
        bottomPadding: selectedItems.isNotEmpty ? 96 : 24,
        onRefresh: () => ref.read(timelineProvider.notifier).loadInitial(),
        onTapItem: _openLightbox,
      );
    }

    return Stack(
      children: [
        Column(
          children: [
            _PhotosFilterBar(
              state: state,
              selectionMode: _selectionMode,
              selectedCount: selectedItems.length,
              totalLoaded: loaded.length,
              onToggleSelectionMode: _toggleSelectionMode,
              onSelectAll: () => _selectAllLoaded(state),
            ),
            Expanded(child: content),
          ],
        ),
        if (selectedItems.isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MediaSelectionBar(
              selectedCount: selectedItems.length,
              totalLoadedCount: loaded.length,
              scope: MediaSelectionScope.library,
              busy: _bulkBusy,
              canEdit: canEdit,
              isOwner: isOwner,
              allSelectedAreFavorite: selectedItems.every((e) => e.isFavorite),
              onDeselect: _clearSelection,
              onSelectAll: () => _selectAllLoaded(state),
              onFavorite: () => _bulkFavorite(selectedItems),
              onRate: (r) => _bulkRate(selectedItems, r),
              onAddToAlbum: _bulkAddToAlbum,
              onPeople: _bulkPeople,
              onTags: _bulkTags,
              onMove: _bulkMove,
              onShare: () => _bulkShare(selectedItems),
              onArchive: () => _bulkArchiveOrTrash(selectedItems, archive: true),
              onTrash: () => _bulkArchiveOrTrash(selectedItems, trash: true),
            ),
          ),
      ],
    );
  }
}

class _PhotosFilterBar extends ConsumerWidget {
  const _PhotosFilterBar({
    required this.state,
    required this.selectionMode,
    required this.selectedCount,
    required this.totalLoaded,
    required this.onToggleSelectionMode,
    required this.onSelectAll,
  });

  final TimelineState state;
  final bool selectionMode;
  final int selectedCount;
  final int totalLoaded;
  final VoidCallback onToggleSelectionMode;
  final VoidCallback onSelectAll;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final notifier = ref.read(timelineProvider.notifier);
    final ratingLabel = switch (state.minRating) {
      5 => '5 Stars',
      int r => '$r+ Stars',
      null => 'All Ratings',
    };

    if (selectionMode) {
      return SizedBox(
        height: 46,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          child: Row(
            children: [
              _FilterPill(
                label: 'Cancel',
                icon: Icons.close,
                selected: true,
                onTap: onToggleSelectionMode,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  selectedCount == 0
                      ? 'Tap items to select'
                      : '$selectedCount selected',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: p.contentSecondary,
                  ),
                ),
              ),
              if (selectedCount < totalLoaded) ...[
                const SizedBox(width: 8),
                _FilterPill(
                  label: 'Select All',
                  icon: Icons.select_all,
                  selected: false,
                  onTap: onSelectAll,
                ),
              ],
            ],
          ),
        ),
      );
    }

    return SizedBox(
      height: 46,
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.fromLTRB(12, 6, 4, 6),
              child: Row(
                children: [
                  _FilterPill(
                    label: 'All Photos',
                    selected: !state.hasActiveFilters,
                    onTap: notifier.clearFilters,
                  ),
                  const SizedBox(width: 8),
                  _FilterPill(
                    label: 'Favorites',
                    icon: state.favoriteOnly
                        ? Icons.favorite
                        : Icons.favorite_border,
                    selected: state.favoriteOnly,
                    activeColor: p.danger,
                    onTap: notifier.toggleFavoriteFilter,
                  ),
                  const SizedBox(width: 8),
                  _FilterPill(
                    label: 'Videos',
                    icon: Icons.videocam_outlined,
                    selected: state.videoOnly,
                    onTap: notifier.toggleVideoFilter,
                  ),
                  const SizedBox(width: 8),
                  PopupMenuButton<int?>(
                    tooltip: 'Filter by rating',
                    onSelected: (val) => notifier.setMinRatingFilter(val),
                    itemBuilder: (ctx) => [
                      const PopupMenuItem<int?>(
                        value: null,
                        child: Text('All Ratings'),
                      ),
                      const PopupMenuItem<int?>(
                          value: 5, child: Text('5 Stars')),
                      const PopupMenuItem<int?>(
                          value: 4, child: Text('4+ Stars')),
                      const PopupMenuItem<int?>(
                          value: 3, child: Text('3+ Stars')),
                      const PopupMenuItem<int?>(
                          value: 2, child: Text('2+ Stars')),
                      const PopupMenuItem<int?>(
                          value: 1, child: Text('1+ Stars')),
                    ],
                    child: _FilterPill(
                      label: ratingLabel,
                      icon: state.minRating != null
                          ? Icons.star
                          : Icons.star_border,
                      trailingIcon: Icons.keyboard_arrow_down_rounded,
                      selected: state.minRating != null,
                      activeColor: p.warning,
                      onTap: null,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (totalLoaded > 0)
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 12, 6),
              child: _FilterPill(
                label: 'Select',
                icon: Icons.check_box_outlined,
                selected: false,
                onTap: onToggleSelectionMode,
              ),
            ),
        ],
      ),
    );
  }
}

class _FilterPill extends StatelessWidget {
  const _FilterPill({
    required this.label,
    this.icon,
    this.trailingIcon,
    required this.selected,
    this.activeColor,
    required this.onTap,
  });

  final String label;
  final IconData? icon;
  final IconData? trailingIcon;
  final bool selected;
  final Color? activeColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final tint = activeColor ?? p.accent;
    final bg = selected ? tint.withValues(alpha: 0.16) : p.surface;
    final fg = selected ? tint : p.contentSecondary;

    final body = Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: selected ? tint.withValues(alpha: 0.45) : p.borderDefault,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 15, color: fg),
            const SizedBox(width: 5),
          ],
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
              color: fg,
            ),
          ),
          if (trailingIcon != null) ...[
            const SizedBox(width: 2),
            Icon(trailingIcon, size: 15, color: fg),
          ],
        ],
      ),
    );

    if (onTap == null) return body;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: body,
    );
  }
}
