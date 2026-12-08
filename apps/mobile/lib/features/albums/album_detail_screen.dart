import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/media_selection_bar.dart';
import '../../common/widgets/paginated_timeline_view.dart';
import '../../core/models/album_models.dart';
import '../../core/models/enums.dart';
import '../../core/providers.dart';
import '../spaces/space_provider.dart';
import 'widgets/album_dialogs.dart';

class AlbumDetailScreen extends ConsumerStatefulWidget {
  const AlbumDetailScreen({super.key, required this.album});

  final AlbumRecord album;

  @override
  ConsumerState<AlbumDetailScreen> createState() => _AlbumDetailScreenState();
}

class _AlbumDetailScreenState extends ConsumerState<AlbumDetailScreen> {
  final _timelineKey = GlobalKey<PaginatedTimelineViewState>();
  late AlbumRecord _album;
  bool _mutated = false;
  bool _selecting = false;

  @override
  void initState() {
    super.initState();
    _album = widget.album;
  }

  Future<void> _rename() async {
    try {
      final updated = await showRenameAlbumDialog(
        context,
        ref.read(apiClientProvider),
        _album,
      );
      if (updated != null && mounted) {
        setState(() {
          _album = updated;
          _mutated = true;
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    }
  }

  Future<void> _delete() async {
    try {
      final deleted = await showDeleteAlbumDialog(
        context,
        ref.read(apiClientProvider),
        _album,
      );
      if (deleted && mounted) {
        Navigator.of(context).pop(true);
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
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final canMutate = role != null &&
        role != SpaceRole.viewer &&
        (_album.albumType == AlbumType.virtual ||
            _album.albumType == AlbumType.smart);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_timelineKey.currentState?.selectionMode == true) {
          _timelineKey.currentState?.clearSelection();
          return;
        }
        Navigator.of(context).pop(_mutated);
      },
      child: Scaffold(
        appBar: AppBar(
          title: Text(_album.name),
          actions: [
            IconButton(
              tooltip: _selecting ? 'Cancel selection' : 'Select items',
              icon: Icon(
                _selecting ? Icons.close : Icons.check_box_outlined,
              ),
              onPressed: () =>
                  _timelineKey.currentState?.toggleSelectionMode(),
            ),
            if (canMutate)
              PopupMenuButton<String>(
                onSelected: (action) {
                  if (action == 'rename') _rename();
                  if (action == 'delete') _delete();
                },
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'rename', child: Text('Rename / Edit')),
                  PopupMenuItem(value: 'delete', child: Text('Delete Album')),
                ],
              ),
          ],
        ),
        body: PaginatedTimelineView(
          key: _timelineKey,
          selectionScope: MediaSelectionScope.album,
          albumIdForRemoval: _album.albumType == AlbumType.virtual
              ? _album.id
              : null,
          onSelectionModeChanged: (val) {
            if (mounted && val != _selecting) {
              setState(() => _selecting = val);
            }
          },
          emptyTitle: 'Album is empty',
          emptyIcon: Icons.photo_album_outlined,
          fetchPage: (cursor) => ref.read(apiClientProvider).getTimeline(
                albumId: _album.id,
                cursor: cursor,
                limit: 60,
              ),
        ),
      ),
    );
  }
}
