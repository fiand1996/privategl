import 'package:material_ui/material_ui.dart';
import '../../core/theme/app_tokens.dart';

enum MediaSelectionScope { library, archive, trash, album }

/// Web-aligned floating bottom pill bar (`MediaSelectionBar.tsx`) displayed when
/// one or more media items are selected in Photos, Folders, Archive, Trash, or
/// Album views.
class MediaSelectionBar extends StatefulWidget {
  const MediaSelectionBar({
    super.key,
    required this.selectedCount,
    this.totalLoadedCount,
    this.scope = MediaSelectionScope.library,
    this.busy = false,
    this.canEdit = false,
    this.isOwner = false,
    this.allSelectedAreFavorite = false,
    required this.onDeselect,
    this.onSelectAll,
    this.onFavorite,
    this.onRate,
    this.onAddToAlbum,
    this.onRemoveFromAlbum,
    this.onPeople,
    this.onTags,
    this.onMove,
    this.onShare,
    this.onArchive,
    this.onUnarchive,
    this.onTrash,
    this.onRestore,
    this.onDeleteForever,
  });

  final int selectedCount;
  final int? totalLoadedCount;
  final MediaSelectionScope scope;
  final bool busy;
  final bool canEdit;
  final bool isOwner;
  final bool allSelectedAreFavorite;
  final VoidCallback onDeselect;
  final VoidCallback? onSelectAll;
  final VoidCallback? onFavorite;
  final ValueChanged<int>? onRate;
  final VoidCallback? onAddToAlbum;
  final VoidCallback? onRemoveFromAlbum;
  final VoidCallback? onPeople;
  final VoidCallback? onTags;
  final VoidCallback? onMove;
  final VoidCallback? onShare;
  final VoidCallback? onArchive;
  final VoidCallback? onUnarchive;
  final VoidCallback? onTrash;
  final VoidCallback? onRestore;
  final VoidCallback? onDeleteForever;

  @override
  State<MediaSelectionBar> createState() => _MediaSelectionBarState();
}

class _MediaSelectionBarState extends State<MediaSelectionBar> {
  bool _rateMenuOpen = false;

  @override
  Widget build(BuildContext context) {
    if (widget.selectedCount <= 0) return const SizedBox.shrink();
    final p = context.palette;
    final total = widget.totalLoadedCount;
    final allLoaded =
        total != null && total > 0 && widget.selectedCount >= total;
    final allowLibraryMutations =
        widget.scope == MediaSelectionScope.library ||
            widget.scope == MediaSelectionScope.album;

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_rateMenuOpen &&
                allowLibraryMutations &&
                widget.canEdit &&
                widget.onRate != null)
              Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: p.elevated,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: p.borderDefault),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.28),
                      blurRadius: 16,
                      offset: const Offset(0, 6),
                    ),
                  ],
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: widget.busy
                          ? null
                          : () {
                              setState(() => _rateMenuOpen = false);
                              widget.onRate!(0);
                            },
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        child: Text(
                          'Clear',
                          style: TextStyle(
                            fontSize: 12,
                            color: p.contentMuted,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ),
                    for (var stars = 1; stars <= 5; stars++)
                      InkWell(
                        borderRadius: BorderRadius.circular(999),
                        onTap: widget.busy
                            ? null
                            : () {
                                setState(() => _rateMenuOpen = false);
                                widget.onRate!(stars);
                              },
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 4,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.star, size: 15, color: p.warning),
                              const SizedBox(width: 2),
                              Text(
                                '$stars',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: p.warning,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            Container(
              constraints: const BoxConstraints(maxWidth: 680),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              decoration: BoxDecoration(
                color: p.elevated,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: p.borderDefault),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.32),
                    blurRadius: 18,
                    offset: const Offset(0, 6),
                  ),
                ],
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: 'Clear selection',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(Icons.close, size: 18, color: p.contentSecondary),
                    onPressed: widget.busy
                        ? null
                        : () {
                            setState(() => _rateMenuOpen = false);
                            widget.onDeselect();
                          },
                  ),
                  Text(
                    allLoaded
                        ? 'All ${widget.selectedCount}'
                        : '${widget.selectedCount} selected',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                  Container(
                    width: 1,
                    height: 20,
                    margin: const EdgeInsets.symmetric(horizontal: 8),
                    color: p.borderSubtle,
                  ),
                  Expanded(
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          if (widget.onSelectAll != null && !allLoaded)
                            _SelectionPillAction(
                              icon: Icons.select_all,
                              label: 'Select All',
                              color: p.contentSecondary,
                              busy: widget.busy,
                              onTap: widget.onSelectAll!,
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onFavorite != null)
                            _SelectionPillAction(
                              icon: widget.allSelectedAreFavorite
                                  ? Icons.heart_broken_outlined
                                  : Icons.favorite_border,
                              label: widget.allSelectedAreFavorite
                                  ? 'Unfavorite'
                                  : 'Favorite',
                              color: p.danger,
                              busy: widget.busy,
                              onTap: widget.onFavorite!,
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onRate != null)
                            _SelectionPillAction(
                              icon: _rateMenuOpen
                                  ? Icons.star
                                  : Icons.star_border,
                              label: 'Rate',
                              color: p.warning,
                              busy: widget.busy,
                              onTap: () =>
                                  setState(() => _rateMenuOpen = !_rateMenuOpen),
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onAddToAlbum != null)
                            _SelectionPillAction(
                              icon: Icons.collections_bookmark_outlined,
                              label: 'Album',
                              color: p.accent,
                              busy: widget.busy,
                              onTap: widget.onAddToAlbum!,
                            ),
                          if (widget.scope == MediaSelectionScope.album &&
                              widget.canEdit &&
                              widget.onRemoveFromAlbum != null)
                            _SelectionPillAction(
                              icon: Icons.playlist_remove_outlined,
                              label: 'Remove',
                              color: p.warning,
                              busy: widget.busy,
                              onTap: widget.onRemoveFromAlbum!,
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onPeople != null)
                            _SelectionPillAction(
                              icon: Icons.person_add_outlined,
                              label: 'People',
                              color: p.contentSecondary,
                              busy: widget.busy,
                              onTap: widget.onPeople!,
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onTags != null)
                            _SelectionPillAction(
                              icon: Icons.label_outline,
                              label: 'Tags',
                              color: p.contentSecondary,
                              busy: widget.busy,
                              onTap: widget.onTags!,
                            ),
                          if (widget.scope == MediaSelectionScope.library &&
                              widget.isOwner &&
                              widget.onMove != null)
                            _SelectionPillAction(
                              icon: Icons.drive_file_move_outlined,
                              label: 'Move',
                              color: p.contentSecondary,
                              busy: widget.busy,
                              onTap: widget.onMove!,
                            ),
                          if (widget.scope != MediaSelectionScope.trash &&
                              widget.onShare != null)
                            _SelectionPillAction(
                              icon: widget.selectedCount > 1
                                  ? Icons.archive_outlined
                                  : Icons.share_outlined,
                              label: widget.selectedCount > 1 ? 'ZIP' : 'Share',
                              color: p.accent,
                              busy: widget.busy,
                              onTap: widget.onShare!,
                            ),
                          if (allowLibraryMutations &&
                              widget.canEdit &&
                              widget.onArchive != null)
                            _SelectionPillAction(
                              icon: Icons.inventory_2_outlined,
                              label: 'Archive',
                              color: p.contentSecondary,
                              busy: widget.busy,
                              onTap: widget.onArchive!,
                            ),
                          if (widget.scope == MediaSelectionScope.archive &&
                              widget.canEdit &&
                              widget.onUnarchive != null)
                            _SelectionPillAction(
                              icon: Icons.unarchive_outlined,
                              label: 'Unarchive',
                              color: p.accent,
                              busy: widget.busy,
                              onTap: widget.onUnarchive!,
                            ),
                          if ((allowLibraryMutations ||
                                  widget.scope ==
                                      MediaSelectionScope.archive) &&
                              widget.canEdit &&
                              widget.onTrash != null)
                            _SelectionPillAction(
                              icon: Icons.delete_outline,
                              label: 'Trash',
                              color: p.danger,
                              busy: widget.busy,
                              onTap: widget.onTrash!,
                            ),
                          if (widget.scope == MediaSelectionScope.trash &&
                              widget.canEdit &&
                              widget.onRestore != null)
                            _SelectionPillAction(
                              icon: Icons.restore_from_trash_outlined,
                              label: 'Restore',
                              color: p.accent,
                              busy: widget.busy,
                              onTap: widget.onRestore!,
                            ),
                          if (widget.scope == MediaSelectionScope.trash &&
                              widget.isOwner &&
                              widget.onDeleteForever != null)
                            _SelectionPillAction(
                              icon: Icons.delete_forever_outlined,
                              label: 'Delete Forever',
                              color: p.danger,
                              busy: widget.busy,
                              onTap: widget.onDeleteForever!,
                            ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SelectionPillAction extends StatelessWidget {
  const _SelectionPillAction({
    required this.icon,
    required this.label,
    required this.color,
    required this.busy,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final Color color;
  final bool busy;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 4),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: busy ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 16, color: busy ? color.withValues(alpha: 0.45) : color),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: busy ? color.withValues(alpha: 0.45) : color,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
