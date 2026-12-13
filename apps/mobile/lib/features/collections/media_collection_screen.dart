import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/media_selection_bar.dart';
import '../../common/widgets/paginated_timeline_view.dart';
import '../../core/models/enums.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../explore/tag_suggestions_screen.dart';
import '../spaces/space_provider.dart';

class MediaCollectionScreen extends ConsumerStatefulWidget {
  const MediaCollectionScreen({
    super.key,
    required this.title,
    this.view = MediaTimelineView.library,
    this.favoriteOnly,
    this.rating,
    this.minRating,
    this.locationCity,
    this.locationCountry,
    this.cameraModel,
    this.lensModel,
    this.focalLength,
    this.aperture,
    this.iso,
    this.tagId,
    this.personId,
    this.similarToId,
    this.emptyTitle = 'No media found',
    this.emptySubtitle,
    this.emptyIcon = Icons.photo_library_outlined,
  });

  final String title;
  final MediaTimelineView view;
  final bool? favoriteOnly;
  final int? rating;
  final int? minRating;
  final String? locationCity;
  final String? locationCountry;
  final String? cameraModel;
  final String? lensModel;
  final double? focalLength;
  final double? aperture;
  final int? iso;
  final String? tagId;
  final String? personId;
  final String? similarToId;
  final String emptyTitle;
  final String? emptySubtitle;
  final IconData emptyIcon;

  @override
  ConsumerState<MediaCollectionScreen> createState() =>
      _MediaCollectionScreenState();
}

class _MediaCollectionScreenState extends ConsumerState<MediaCollectionScreen> {
  final _timelineKey = GlobalKey<PaginatedTimelineViewState>();
  int _totalItems = 0;
  bool _mutating = false;
  bool _selecting = false;

  Future<void> _confirmEmptyTrash() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Empty Trash?'),
        content: const Text(
          'All trashed photos and videos in this Space will be permanently deleted from disk. This cannot be undone.',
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

    setState(() => _mutating = true);
    try {
      await ref.read(apiClientProvider).emptyTrash();
      if (!mounted) return;
      _timelineKey.currentState?.clearAll();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Trash emptied')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _mutating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeSpace = ref.watch(spaceProvider).activeSpace;
    final isOwner = activeSpace?.role == SpaceRole.owner;
    final isTrash = widget.view == MediaTimelineView.trash;

    return PopScope(
      canPop: !_selecting,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_selecting) {
          _timelineKey.currentState?.clearSelection();
        }
      },
      child: Scaffold(
      appBar: AppBar(
        title: Text(
          _totalItems > 0 ? '${widget.title} ($_totalItems)' : widget.title,
        ),
        actions: [
          if (widget.tagId != null)
            IconButton(
              tooltip: 'Find more like this tag',
              icon: const Icon(Icons.auto_awesome_outlined),
              onPressed: () async {
                final acceptedAny = await Navigator.of(context).push<bool>(
                  MaterialPageRoute<bool>(
                    builder: (_) => TagSuggestionsScreen(
                      tagId: widget.tagId!,
                      tagTitle: widget.title,
                    ),
                  ),
                );
                if (acceptedAny == true && mounted) {
                  await _timelineKey.currentState?.reload();
                }
              },
            ),
          if (_totalItems > 0)
            IconButton(
              tooltip: _selecting ? 'Cancel selection' : 'Select items',
              icon: Icon(
                _selecting ? Icons.close : Icons.check_box_outlined,
              ),
              onPressed: () =>
                  _timelineKey.currentState?.toggleSelectionMode(),
            ),
          if (isTrash && isOwner && _totalItems > 0)
            TextButton(
              onPressed: _mutating ? null : _confirmEmptyTrash,
              child: Text(
                'Empty',
                style: TextStyle(color: p.danger, fontWeight: FontWeight.w600),
              ),
            ),
        ],
      ),
      body: PaginatedTimelineView(
        key: _timelineKey,
        selectionScope: widget.view == MediaTimelineView.archive
            ? MediaSelectionScope.archive
            : widget.view == MediaTimelineView.trash
                ? MediaSelectionScope.trash
                : MediaSelectionScope.library,
        onSelectionModeChanged: (val) {
          if (mounted && val != _selecting) {
            setState(() => _selecting = val);
          }
        },
        emptyTitle: widget.emptyTitle,
        emptySubtitle: widget.emptySubtitle,
        emptyIcon: widget.emptyIcon,
        onTotalChanged: (total) {
          if (mounted && total != _totalItems) {
            setState(() => _totalItems = total);
          }
        },
        shouldRemoveOnUpdate: (updated) =>
            (widget.view == MediaTimelineView.trash && !updated.isTrashed) ||
            (widget.view == MediaTimelineView.archive &&
                (!updated.isArchived || updated.isTrashed)) ||
            (widget.view == MediaTimelineView.library &&
                (updated.isArchived || updated.isTrashed)) ||
            (widget.favoriteOnly == true && !updated.isFavorite) ||
            (widget.rating != null && updated.rating != widget.rating) ||
            (widget.minRating != null && updated.rating < widget.minRating!),
        fetchPage: (cursor) => ref.read(apiClientProvider).getTimeline(
              cursor: cursor,
              limit: 60,
              view: widget.view,
              favoriteOnly: widget.favoriteOnly,
              rating: widget.rating,
              minRating: widget.minRating,
              locationCity: widget.locationCity,
              locationCountry: widget.locationCountry,
              cameraModel: widget.cameraModel,
              lensModel: widget.lensModel,
              focalLength: widget.focalLength,
              aperture: widget.aperture,
              iso: widget.iso,
              tagId: widget.tagId,
              personId: widget.personId,
              similarToId: widget.similarToId,
            ),
      ),
      ),
    );
  }
}
