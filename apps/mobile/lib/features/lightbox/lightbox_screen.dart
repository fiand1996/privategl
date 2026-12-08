import 'dart:async';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:share_plus/share_plus.dart';
import 'package:video_player/video_player.dart';
import '../../common/widgets/bulk_action_sheets.dart';
import '../../core/models/enums.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../folders/folders_browser_screen.dart';
import '../search/search_filter_state.dart';
import '../search/search_screen.dart';
import '../spaces/space_provider.dart';
import 'panorama_360_view.dart';
import 'widgets/lightbox_info_sheet.dart';
import 'widgets/video_seek_controls.dart';

class LightboxScreen extends ConsumerStatefulWidget {
  const LightboxScreen({
    super.key,
    required this.items,
    required this.initialIndex,
    this.onItemUpdated,
    this.onItemRemoved,
  });

  final List<MediaItemRecord> items;
  final int initialIndex;
  final void Function(MediaItemRecord updated)? onItemUpdated;
  final void Function(String removedId)? onItemRemoved;

  @override
  ConsumerState<LightboxScreen> createState() => _LightboxScreenState();
}

class _LightboxScreenState extends ConsumerState<LightboxScreen> {
  late final PageController _pageCtrl;
  late List<MediaItemRecord> _items;
  late int _currentIndex;
  bool _showOverlay = true;
  bool? _view360Override;
  bool _isZoomed = false;
  bool _isMultiTouch = false;
  bool _isVideoScrubbing = false;
  bool _busy = false;
  bool _transferring = false;
  bool _slideshowPlaying = false;
  int _slideshowIntervalSec = 5;
  Timer? _slideshowTimer;
  final Set<String> _fetchedDetailIds = {};
  final Set<String> _precachedIds = {};

  @override
  void initState() {
    super.initState();
    _items = List.of(widget.items);
    _currentIndex =
        widget.initialIndex.clamp(0, (_items.length - 1).clamp(0, 100000));
    _pageCtrl = PageController(initialPage: _currentIndex);
    _fetchDetails(_items[_currentIndex].id);
    _schedulePrecacheAdjacent(_currentIndex);
  }

  void _schedulePrecacheAdjacent(int centerIndex) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final api = ref.read(apiClientProvider);
      if (!api.hasAuth || api.serverUrl == null) return;

      for (final offset in const [-1, 1]) {
        final idx = centerIndex + offset;
        if (idx < 0 || idx >= _items.length) continue;
        final neighbor = _items[idx];
        if (neighbor.isVideo || _precachedIds.contains(neighbor.id)) continue;
        _precachedIds.add(neighbor.id);

        final provider = ResizeImage.resizeIfNeeded(
          2048,
          null,
          CachedNetworkImageProvider(
            api.buildFileUrl(
              neighbor.id,
              cacheKey: neighbor.visualCacheKey,
              maxWidth: 2048,
            ),
            cacheKey: api.buildFileCacheKey(
              neighbor.id,
              cacheKey: neighbor.visualCacheKey,
              maxWidth: 2048,
            ),
            headers: api.authHeaders,
          ),
        );
        precacheImage(provider, context, onError: (_, _) {
          _precachedIds.remove(neighbor.id);
        });
      }
    });
  }

  @override
  void dispose() {
    _slideshowTimer?.cancel();
    _pageCtrl.dispose();
    super.dispose();
  }

  MediaItemRecord get _current => _items[_currentIndex];

  bool get _canToggle360 =>
      !_current.isVideo &&
      (_current.isSphere360 ||
          _current.aspectRatio == null ||
          _current.aspectRatio! >= 1.8);

  bool get _is360Active =>
      !_current.isVideo && (_view360Override ?? _current.isSphere360);

  Future<void> _fetchDetails(String id) async {
    if (_fetchedDetailIds.contains(id)) return;
    _fetchedDetailIds.add(id);
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final full = await api.getMediaById(id);
      if (!mounted) return;
      final idx = _items.indexWhere((e) => e.id == id);
      if (idx >= 0) {
        setState(() => _items[idx] = full);
        widget.onItemUpdated?.call(full);
      }
    } catch (_) {
      _fetchedDetailIds.remove(id);
      // Keep list projection cleanly on transient failure
    }
  }

  Future<void> _toggleFavorite() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final updated = await ref.read(apiClientProvider).updateMedia(
            _current.id,
            isFavorite: !_current.isFavorite,
          );
      if (!mounted) return;
      setState(() => _items[_currentIndex] = updated);
      widget.onItemUpdated?.call(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _setRating(int stars) async {
    if (_busy) return;
    final next = _current.rating == stars ? 0 : stars;
    setState(() => _busy = true);
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updateMedia(_current.id, rating: next);
      if (!mounted) return;
      setState(() => _items[_currentIndex] = updated);
      widget.onItemUpdated?.call(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleSphere360Flag() async {
    if (_busy || _current.isVideo) return;
    setState(() => _busy = true);
    try {
      final next = !_current.isSphere360;
      final updated = await ref
          .read(apiClientProvider)
          .updateMedia(_current.id, isSphere360: next);
      if (!mounted) return;
      setState(() {
        _items[_currentIndex] = updated;
        _view360Override = next;
      });
      widget.onItemUpdated?.call(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _toggleArchive() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final updated = await ref.read(apiClientProvider).updateMedia(
            _current.id,
            isArchived: !_current.isArchived,
          );
      if (!mounted) return;
      setState(() => _items[_currentIndex] = updated);
      widget.onItemUpdated?.call(updated);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            updated.isArchived ? 'Moved to Archive' : 'Restored from Archive',
          ),
        ),
      );
      if (updated.isArchived) {
        _advanceOrPopAfterRemoval();
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _restoreFromTrash() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final updated = await ref.read(apiClientProvider).updateMedia(
            _current.id,
            isTrashed: false,
          );
      if (!mounted) return;
      widget.onItemUpdated?.call(updated);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Restored from Trash')),
      );
      _advanceOrPopAfterRemoval();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deletePermanently() async {
    if (_busy) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Forever?'),
        content: const Text(
          'This file will be permanently deleted from disk. This cannot be undone.',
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

    setState(() => _busy = true);
    final removedId = _current.id;
    try {
      await ref.read(apiClientProvider).deleteMediaPermanently([removedId]);
      if (!mounted) return;
      widget.onItemRemoved?.call(removedId);
      _advanceOrPopAfterRemoval();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _advanceOrPopAfterRemoval() {
    if (_items.length <= 1) {
      Navigator.of(context).pop();
      return;
    }
    setState(() {
      _items.removeAt(_currentIndex);
      if (_currentIndex >= _items.length) {
        _currentIndex = _items.length - 1;
      }
      _view360Override = null;
    });
  }

  Future<void> _moveToTrash() async {
    if (_busy) return;
    setState(() => _busy = true);
    final removedId = _current.id;
    try {
      await ref
          .read(apiClientProvider)
          .updateMedia(removedId, isTrashed: true);
      if (!mounted) return;
      widget.onItemRemoved?.call(removedId);
      _advanceOrPopAfterRemoval();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toggleSlideshow() {
    if (_items.length <= 1) return;
    if (_slideshowPlaying) {
      _slideshowTimer?.cancel();
      _slideshowTimer = null;
      setState(() => _slideshowPlaying = false);
      return;
    }
    setState(() => _slideshowPlaying = true);
    _startSlideshowTimer();
  }

  void _cycleSlideshowInterval() {
    const intervals = [3, 5, 10];
    final idx = intervals.indexOf(_slideshowIntervalSec);
    final next = intervals[(idx + 1) % intervals.length];
    setState(() => _slideshowIntervalSec = next);
    if (_slideshowPlaying) {
      _slideshowTimer?.cancel();
      _startSlideshowTimer();
    }
  }

  void _startSlideshowTimer() {
    _slideshowTimer?.cancel();
    _slideshowTimer = Timer.periodic(
      Duration(seconds: _slideshowIntervalSec),
      (_) {
        if (!mounted || !_slideshowPlaying || _items.length <= 1) return;
        final next = (_currentIndex + 1) % _items.length;
        _pageCtrl.animateToPage(
          next,
          duration: const Duration(milliseconds: 350),
          curve: Curves.easeOutCubic,
        );
      },
    );
  }

  Future<void> _shareCurrent() async {
    if (_transferring) return;
    setState(() => _transferring = true);
    try {
      final file = await ref.read(apiClientProvider).downloadMediaFile(
            _current.id,
            filename: _current.filename,
          );
      if (!mounted) return;
      await SharePlus.instance.share(
        ShareParams(
          files: [XFile(file.path, mimeType: _current.mimeType)],
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _transferring = false);
    }
  }

  Future<void> _downloadCurrent() async {
    if (_transferring) return;
    setState(() => _transferring = true);
    try {
      final savedLocation =
          await ref.read(apiClientProvider).saveMediaToPublicFolder(
                _current.id,
                filename: _current.filename,
                mimeType: _current.mimeType,
              );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Saved to $savedLocation')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _transferring = false);
    }
  }

  void _openSimilar() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SearchPage(
          initialFilters: SearchFilterState(
            similarToId: _current.id,
            similarToName: _current.title ?? _current.filename,
          ),
        ),
      ),
    );
  }

  void _openInFolders() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => FoldersBrowserScreen(
          initialLibraryId: _current.libraryId,
          initialPath: _current.parentFolderPath,
        ),
      ),
    );
  }

  Future<void> _addToAlbum() async {
    final added = await showAddToAlbumSheet(
      context,
      ref.read(apiClientProvider),
      [_current.id],
    );
    if (added && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Added to album')),
      );
    }
  }

  Future<void> _moveToFolder() async {
    final res = await showMoveToFolderSheet(
      context,
      ref.read(apiClientProvider),
      mediaIds: [_current.id],
      currentLibraryId: _current.libraryId,
    );
    if (res == null || !mounted) return;
    if (res.movedCount > 0) {
      _fetchedDetailIds.remove(_current.id);
      await _fetchDetails(_current.id);
    }
    if (!mounted) return;
    final msg = res.movedCount > 0
        ? 'Moved ${res.movedCount} item(s)'
        : (res.errors.isNotEmpty
            ? res.errors.first
            : 'Skipped ${res.skippedCount} item(s)');
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _showInfoSheet() async {
    final role = ref.read(spaceProvider).activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;
    await showLightboxInfoSheet(
      context: context,
      item: _current,
      canEdit: canEdit,
      canToggle360: _canToggle360,
      onItemUpdated: (updated) {
        if (!mounted) return;
        setState(() => _items[_currentIndex] = updated);
        widget.onItemUpdated?.call(updated);
      },
      onToggleSphere360: _toggleSphere360Flag,
      onOpenInFolders: _openInFolders,
    );
  }

  String _formatHeaderDate(MediaItemRecord item) {
    final parsed = DateTime.tryParse(item.takenAt ?? item.fileCreatedAt)?.toLocal();
    if (parsed == null) return 'No capture date';
    return DateFormat('MMM d, y · HH:mm').format(parsed);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;
    final isOwner = role == SpaceRole.owner;

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          PageView.builder(
            controller: _pageCtrl,
            physics: (_is360Active || _isZoomed || _isMultiTouch || _isVideoScrubbing)
                ? const NeverScrollableScrollPhysics()
                : const PageScrollPhysics(),
            itemCount: _items.length,
            onPageChanged: (index) {
              setState(() {
                _currentIndex = index;
                _view360Override = null;
                _isZoomed = false;
                _isMultiTouch = false;
                _isVideoScrubbing = false;
              });
              _fetchDetails(_items[index].id);
              _schedulePrecacheAdjacent(index);
            },
            itemBuilder: (ctx, index) {
              final item = _items[index];
              final isCurrent = index == _currentIndex;
              if (item.isVideo) {
                return _VideoStage(
                  videoUrl:
                      api.buildFileUrl(item.id, cacheKey: item.visualCacheKey),
                  isActive: isCurrent,
                  showOverlay: _showOverlay,
                  bottomOverlayPadding: MediaQuery.of(context).padding.bottom + 64,
                  onTap: () => setState(() => _showOverlay = !_showOverlay),
                  onScrubbingChanged: (scrubbing) {
                    if (_isVideoScrubbing != scrubbing) {
                      setState(() => _isVideoScrubbing = scrubbing);
                    }
                  },
                );
              }

              if (isCurrent && _is360Active) {
                return Panorama360View(
                  baseUrl: api.serverUrl,
                  imageUrl4k: api.buildFileUrl(
                    item.id,
                    cacheKey: item.visualCacheKey,
                    maxWidth: 4096,
                  ),
                  imageUrl2k: api.buildFileUrl(
                    item.id,
                    cacheKey: item.visualCacheKey,
                    maxWidth: 2048,
                  ),
                );
              }

              return _ZoomablePhotoStage(
                item: item,
                imageUrl: api.buildFileUrl(
                  item.id,
                  cacheKey: item.visualCacheKey,
                  maxWidth: 2048,
                ),
                cacheKey: api.buildFileCacheKey(
                  item.id,
                  cacheKey: item.visualCacheKey,
                  maxWidth: 2048,
                ),
                thumbUrl: api.buildThumbnailUrl(
                  item.id,
                  size: 'small',
                  cacheKey: item.visualCacheKey,
                ),
                thumbCacheKey: api.buildThumbnailCacheKey(
                  item.id,
                  size: 'small',
                  cacheKey: item.visualCacheKey,
                ),
                authHeaders: api.authHeaders,
                onTap: () => setState(() => _showOverlay = !_showOverlay),
                onSwipeUp: _showInfoSheet,
                onZoomChanged: (zoomed) {
                  if (_isZoomed != zoomed) {
                    setState(() => _isZoomed = zoomed);
                  }
                },
                onMultiTouchChanged: (multi) {
                  if (_isMultiTouch != multi) {
                    setState(() => _isMultiTouch = multi);
                  }
                },
              );
            },
          ),
          if (_showOverlay)
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: Container(
                padding: EdgeInsets.only(
                  top: MediaQuery.of(context).padding.top + 4,
                  left: 8,
                  right: 8,
                  bottom: 10,
                ),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Colors.black.withValues(alpha: 0.72),
                      Colors.transparent,
                    ],
                  ),
                ),
                child: Row(
                  children: [
                    IconButton(
                      icon: const Icon(Icons.arrow_back, color: Colors.white),
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Row(
                            children: [
                              Flexible(
                                child: Text(
                                  _current.title ?? _current.filename,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 14,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              if (_current.isTrashed || _current.isArchived) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 1,
                                  ),
                                  decoration: BoxDecoration(
                                    color: (_current.isTrashed
                                            ? p.danger
                                            : p.warning)
                                        .withValues(alpha: 0.22),
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Text(
                                    _current.isTrashed ? 'Trash' : 'Archived',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700,
                                      color: _current.isTrashed
                                          ? p.danger
                                          : p.warning,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                          Text(
                            _formatHeaderDate(_current),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (_slideshowPlaying)
                      Padding(
                        padding: const EdgeInsets.only(right: 4),
                        child: FilledButton.tonalIcon(
                          onPressed: _toggleSlideshow,
                          icon: const Icon(Icons.pause, size: 15),
                          label: Text('${_slideshowIntervalSec}s'),
                          style: FilledButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                            minimumSize: const Size(0, 34),
                          ),
                        ),
                      ),
                    if (_canToggle360)
                      Padding(
                        padding: const EdgeInsets.only(right: 4),
                        child: FilledButton.tonalIcon(
                          onPressed: () => setState(
                            () => _view360Override = !_is360Active,
                          ),
                          icon: const Icon(Icons.explore_outlined, size: 16),
                          label: Text(_is360Active ? '2D' : '360°'),
                          style: FilledButton.styleFrom(
                            padding: const EdgeInsets.symmetric(horizontal: 10),
                            minimumSize: const Size(0, 34),
                          ),
                        ),
                      ),
                    IconButton(
                      tooltip: 'Info',
                      icon: const Icon(Icons.info_outline, color: Colors.white),
                      onPressed: _showInfoSheet,
                    ),
                    PopupMenuButton<String>(
                      tooltip: 'More actions',
                      icon: const Icon(Icons.more_vert, color: Colors.white),
                      onSelected: (action) {
                        switch (action) {
                          case 'album':
                            _addToAlbum();
                          case 'move':
                            _moveToFolder();
                          case 'slideshow':
                            _toggleSlideshow();
                          case 'interval':
                            _cycleSlideshowInterval();
                          case 'folders':
                            _openInFolders();
                          case 'similar':
                            _openSimilar();
                          case 'share':
                            _shareCurrent();
                          case 'download':
                            _downloadCurrent();
                        }
                      },
                      itemBuilder: (_) => [
                        if (!_current.isTrashed && canEdit)
                          const PopupMenuItem(
                            value: 'album',
                            child: ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              leading: Icon(Icons.collections_bookmark_outlined),
                              title: Text('Add to Album'),
                            ),
                          ),
                        if (!_current.isTrashed && isOwner)
                          const PopupMenuItem(
                            value: 'move',
                            child: ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              leading: Icon(Icons.drive_file_move_outlined),
                              title: Text('Move to Folder'),
                            ),
                          ),
                        if (_items.length > 1)
                          PopupMenuItem(
                            value: 'slideshow',
                            child: ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              leading: Icon(
                                _slideshowPlaying
                                    ? Icons.pause
                                    : Icons.play_arrow,
                              ),
                              title: Text(
                                _slideshowPlaying
                                    ? 'Pause Slideshow'
                                    : 'Start Slideshow',
                              ),
                            ),
                          ),
                        if (_items.length > 1)
                          PopupMenuItem(
                            value: 'interval',
                            child: ListTile(
                              dense: true,
                              contentPadding: EdgeInsets.zero,
                              leading: const Icon(Icons.timer_outlined),
                              title: Text(
                                'Slideshow Speed (${_slideshowIntervalSec}s)',
                              ),
                            ),
                          ),
                        const PopupMenuItem(
                          value: 'folders',
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(Icons.folder_open_outlined),
                            title: Text('Open in Folders'),
                          ),
                        ),
                        const PopupMenuItem(
                          value: 'similar',
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(Icons.image_search_outlined),
                            title: Text('Find Visually Similar'),
                          ),
                        ),
                        const PopupMenuItem(
                          value: 'share',
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(Icons.share_outlined),
                            title: Text('Share File'),
                          ),
                        ),
                        const PopupMenuItem(
                          value: 'download',
                          child: ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            leading: Icon(Icons.download_outlined),
                            title: Text('Save Original'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          if (_showOverlay)
            Positioned(
              bottom: 0,
              left: 0,
              right: 0,
              child: Container(
                padding: EdgeInsets.only(
                  bottom: MediaQuery.of(context).padding.bottom + 8,
                  top: 12,
                  left: 16,
                  right: 16,
                ),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.bottomCenter,
                    end: Alignment.topCenter,
                    colors: [
                      Colors.black.withValues(alpha: 0.76),
                      Colors.transparent,
                    ],
                  ),
                ),
                child: _current.isTrashed
                    ? Row(
                        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                        children: [
                          TextButton.icon(
                            onPressed: _restoreFromTrash,
                            icon: const Icon(
                              Icons.restore_from_trash,
                              color: Colors.white,
                            ),
                            label: const Text(
                              'Restore',
                              style: TextStyle(color: Colors.white),
                            ),
                          ),
                          TextButton.icon(
                            onPressed: _deletePermanently,
                            icon: Icon(
                              Icons.delete_forever_outlined,
                              color: p.danger,
                            ),
                            label: Text(
                              'Delete Forever',
                              style: TextStyle(color: p.danger),
                            ),
                          ),
                        ],
                      )
                    : Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: [
                          IconButton(
                            tooltip: 'Favorite',
                            onPressed: _toggleFavorite,
                            icon: Icon(
                              _current.isFavorite
                                  ? Icons.favorite
                                  : Icons.favorite_border,
                              color: _current.isFavorite
                                  ? p.danger
                                  : Colors.white,
                            ),
                          ),
                          PopupMenuButton<int>(
                            tooltip: 'Rate',
                            onSelected: _setRating,
                            itemBuilder: (ctx) => [1, 2, 3, 4, 5]
                                .map(
                                  (s) => PopupMenuItem<int>(
                                    value: s,
                                    child: Row(
                                      children: [
                                        Icon(
                                          Icons.star,
                                          size: 16,
                                          color: p.warning,
                                        ),
                                        const SizedBox(width: 8),
                                        Text('$s Star${s > 1 ? 's' : ''}'),
                                      ],
                                    ),
                                  ),
                                )
                                .toList(),
                            child: Padding(
                              padding: const EdgeInsets.all(8),
                              child: Row(
                                children: [
                                  Icon(
                                    _current.rating > 0
                                        ? Icons.star
                                        : Icons.star_border,
                                    color: _current.rating > 0
                                        ? p.warning
                                        : Colors.white,
                                  ),
                                  if (_current.rating > 0) ...[
                                    const SizedBox(width: 4),
                                    Text(
                                      '${_current.rating}',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                          IconButton(
                            tooltip: 'Share',
                            onPressed: _transferring ? null : _shareCurrent,
                            icon: _transferring
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(
                                    Icons.share_outlined,
                                    color: Colors.white,
                                  ),
                          ),
                          IconButton(
                            tooltip:
                                _current.isArchived ? 'Unarchive' : 'Archive',
                            onPressed: _toggleArchive,
                            icon: Icon(
                              _current.isArchived
                                  ? Icons.unarchive_outlined
                                  : Icons.archive_outlined,
                              color: _current.isArchived
                                  ? p.warning
                                  : Colors.white,
                            ),
                          ),
                          IconButton(
                            tooltip: 'Move to Trash',
                            onPressed: _moveToTrash,
                            icon: const Icon(
                              Icons.delete_outline,
                              color: Colors.white,
                            ),
                          ),
                        ],
                      ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ZoomablePhotoStage extends StatefulWidget {
  const _ZoomablePhotoStage({
    required this.item,
    required this.imageUrl,
    required this.cacheKey,
    required this.thumbUrl,
    required this.thumbCacheKey,
    required this.authHeaders,
    required this.onTap,
    required this.onSwipeUp,
    required this.onZoomChanged,
    required this.onMultiTouchChanged,
  });

  final MediaItemRecord item;
  final String imageUrl;
  final String cacheKey;
  final String thumbUrl;
  final String thumbCacheKey;
  final Map<String, String> authHeaders;
  final VoidCallback onTap;
  final VoidCallback onSwipeUp;
  final ValueChanged<bool> onZoomChanged;
  final ValueChanged<bool> onMultiTouchChanged;

  @override
  State<_ZoomablePhotoStage> createState() => _ZoomablePhotoStageState();
}

class _ZoomablePhotoStageState extends State<_ZoomablePhotoStage>
    with SingleTickerProviderStateMixin {
  final TransformationController _transformCtrl = TransformationController();
  late final AnimationController _animCtrl;
  Animation<Matrix4>? _matrixAnim;
  TapDownDetails? _doubleTapDetails;
  final Set<int> _activePointers = <int>{};
  bool _zoomed = false;
  bool _multiTouch = false;

  @override
  void initState() {
    super.initState();
    _animCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 180),
    )..addListener(_onAnimateTick);
    _transformCtrl.addListener(_onTransformChanged);
  }

  @override
  void didUpdateWidget(covariant _ZoomablePhotoStage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.item.id != widget.item.id) {
      _animCtrl.stop();
      _transformCtrl.value = Matrix4.identity();
      _activePointers.clear();
      _zoomed = false;
      _multiTouch = false;
    }
  }

  @override
  void dispose() {
    _animCtrl.removeListener(_onAnimateTick);
    _animCtrl.dispose();
    _transformCtrl.removeListener(_onTransformChanged);
    _transformCtrl.dispose();
    super.dispose();
  }

  void _onAnimateTick() {
    if (_matrixAnim != null) {
      _transformCtrl.value = _matrixAnim!.value;
    }
  }

  void _onTransformChanged() {
    final scale = _transformCtrl.value.getMaxScaleOnAxis();
    final nextZoomed = scale > 1.05;
    if (nextZoomed != _zoomed) {
      setState(() => _zoomed = nextZoomed);
      widget.onZoomChanged(nextZoomed);
    }
  }

  void _syncMultiTouch() {
    final nextMulti = _activePointers.length >= 2;
    if (nextMulti != _multiTouch) {
      _multiTouch = nextMulti;
      widget.onMultiTouchChanged(nextMulti);
    }
  }

  void _handleDoubleTap(BoxConstraints constraints) {
    final currentScale = _transformCtrl.value.getMaxScaleOnAxis();
    final Matrix4 target;
    if (currentScale > 1.05) {
      target = Matrix4.identity();
    } else {
      const double targetScale = 2.5;
      final tapPos = _doubleTapDetails?.localPosition ??
          Offset(constraints.maxWidth / 2, constraints.maxHeight / 2);
      final maxDx = constraints.maxWidth * (targetScale - 1);
      final maxDy = constraints.maxHeight * (targetScale - 1);
      final dx = (tapPos.dx * (targetScale - 1)).clamp(0.0, maxDx);
      final dy = (tapPos.dy * (targetScale - 1)).clamp(0.0, maxDy);
      target = Matrix4.diagonal3Values(targetScale, targetScale, 1.0)
        ..setTranslationRaw(-dx, -dy, 0.0);
    }

    _matrixAnim = Matrix4Tween(
      begin: _transformCtrl.value,
      end: target,
    ).animate(
      CurvedAnimation(parent: _animCtrl, curve: Curves.easeOutCubic),
    );
    _animCtrl.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return LayoutBuilder(
      builder: (context, constraints) => Listener(
        onPointerDown: (event) {
          _activePointers.add(event.pointer);
          _syncMultiTouch();
        },
        onPointerUp: (event) {
          _activePointers.remove(event.pointer);
          _syncMultiTouch();
        },
        onPointerCancel: (event) {
          _activePointers.remove(event.pointer);
          _syncMultiTouch();
        },
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          onDoubleTapDown: (details) => _doubleTapDetails = details,
          onDoubleTap: () => _handleDoubleTap(constraints),
          onVerticalDragEnd: _zoomed
              ? null
              : (details) {
                  if ((details.primaryVelocity ?? 0) < -350) {
                    widget.onSwipeUp();
                  }
                },
          child: InteractiveViewer(
            transformationController: _transformCtrl,
            clipBehavior: Clip.none,
            minScale: 1.0,
            maxScale: 4.5,
            child: SizedBox(
              width: constraints.maxWidth,
              height: constraints.maxHeight,
              child: Center(
                child: CachedNetworkImage(
                  key: ValueKey('lightbox-img-${widget.item.id}'),
                  imageUrl: widget.imageUrl,
                  cacheKey: widget.cacheKey,
                  httpHeaders: widget.authHeaders,
                  memCacheWidth: 2048,
                  useOldImageOnUrlChange: true,
                  fadeInDuration: Duration.zero,
                  fadeOutDuration: Duration.zero,
                  placeholderFadeInDuration: Duration.zero,
                  fit: BoxFit.contain,
                  placeholder: (ctx, url) => CachedNetworkImage(
                    imageUrl: widget.thumbUrl,
                    cacheKey: widget.thumbCacheKey,
                    httpHeaders: widget.authHeaders,
                    memCacheWidth: 360,
                    fadeInDuration: Duration.zero,
                    fadeOutDuration: Duration.zero,
                    placeholderFadeInDuration: Duration.zero,
                    fit: BoxFit.contain,
                    placeholder: (ctx, url) => const SizedBox.shrink(),
                  ),
                  errorWidget: (ctx, url, err) => Icon(
                    Icons.broken_image_outlined,
                    color: p.contentMuted,
                    size: 40,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _VideoStage extends StatefulWidget {
  const _VideoStage({
    required this.videoUrl,
    required this.isActive,
    required this.showOverlay,
    required this.bottomOverlayPadding,
    required this.onTap,
    required this.onScrubbingChanged,
  });

  final String videoUrl;
  final bool isActive;
  final bool showOverlay;
  final double bottomOverlayPadding;
  final VoidCallback onTap;
  final ValueChanged<bool> onScrubbingChanged;

  @override
  State<_VideoStage> createState() => _VideoStageState();
}

class _VideoStageState extends State<_VideoStage> {
  VideoPlayerController? _ctrl;
  bool _initialized = false;
  String? _error;
  bool _isScrubbing = false;
  double _scrubPositionMs = 0;
  bool _wasPlayingBeforeScrub = false;
  bool _muted = false;

  @override
  void initState() {
    super.initState();
    if (widget.isActive) _initPlayer();
  }

  @override
  void didUpdateWidget(covariant _VideoStage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.isActive && _ctrl == null) {
      _initPlayer();
    } else if (!widget.isActive && _ctrl != null) {
      _ctrl!.pause();
      if (_isScrubbing) {
        _isScrubbing = false;
      }
    }
  }

  Future<void> _initPlayer() async {
    final controller =
        VideoPlayerController.networkUrl(Uri.parse(widget.videoUrl));
    _ctrl = controller;
    try {
      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() => _initialized = true);
      await controller.play();
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _togglePlayPause() async {
    final ctrl = _ctrl;
    if (ctrl == null) return;
    final val = ctrl.value;
    if (val.isPlaying) {
      await ctrl.pause();
    } else {
      if (val.duration > Duration.zero && val.position >= val.duration) {
        await ctrl.seekTo(Duration.zero);
      }
      await ctrl.play();
    }
  }

  Future<void> _toggleMute() async {
    final ctrl = _ctrl;
    if (ctrl == null) return;
    final nextMuted = !_muted;
    await ctrl.setVolume(nextMuted ? 0.0 : 1.0);
    if (mounted) {
      setState(() => _muted = nextMuted);
    }
  }

  Future<void> _finishScrub(Duration target) async {
    final ctrl = _ctrl;
    if (ctrl != null) {
      await ctrl.seekTo(target);
      if (mounted && _wasPlayingBeforeScrub) {
        await ctrl.play();
      }
    }
    if (mounted) {
      setState(() => _isScrubbing = false);
      widget.onScrubbingChanged(false);
    }
  }

  @override
  void dispose() {
    _ctrl?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Center(
        child: Text(
          'Video playback error: $_error',
          style: const TextStyle(color: Colors.white70),
          textAlign: TextAlign.center,
        ),
      );
    }
    if (!_initialized || _ctrl == null) {
      return const Center(child: CircularProgressIndicator());
    }
    return Stack(
      children: [
        GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Center(
            child: AspectRatio(
              aspectRatio: _ctrl!.value.aspectRatio > 0
                  ? _ctrl!.value.aspectRatio
                  : 16 / 9,
              child: VideoPlayer(_ctrl!),
            ),
          ),
        ),
        ValueListenableBuilder<VideoPlayerValue>(
          valueListenable: _ctrl!,
          builder: (context, value, _) {
            final displayedPosition = _isScrubbing
                ? Duration(milliseconds: _scrubPositionMs.round())
                : value.position;
            final showCenterPlay = !value.isPlaying;
            return Stack(
              children: [
                if (showCenterPlay)
                  Center(
                    child: Material(
                      color: Colors.transparent,
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: _togglePlayPause,
                        child: Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.55),
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.play_arrow,
                            size: 40,
                            color: Colors.white,
                          ),
                        ),
                      ),
                    ),
                  ),
                Positioned(
                  left: 12,
                  right: 12,
                  bottom: widget.bottomOverlayPadding + 8,
                  child: IgnorePointer(
                    ignoring: !widget.showOverlay,
                    child: AnimatedOpacity(
                      duration: const Duration(milliseconds: 180),
                      opacity: widget.showOverlay ? 1.0 : 0.0,
                      child: Listener(
                        onPointerDown: (_) => widget.onScrubbingChanged(true),
                        onPointerUp: (_) {
                          if (!_isScrubbing) widget.onScrubbingChanged(false);
                        },
                        onPointerCancel: (_) {
                          if (!_isScrubbing) widget.onScrubbingChanged(false);
                        },
                        child: VideoSeekControls(
                          position: displayedPosition,
                          duration: value.duration,
                          isPlaying: value.isPlaying,
                          isMuted: _muted,
                          onPlayPause: _togglePlayPause,
                          onToggleMute: _toggleMute,
                          onSeekStart: (ms) {
                            _wasPlayingBeforeScrub = value.isPlaying;
                            if (value.isPlaying) {
                              _ctrl?.pause();
                            }
                            setState(() {
                              _isScrubbing = true;
                              _scrubPositionMs = ms;
                            });
                            widget.onScrubbingChanged(true);
                          },
                          onSeekChanged: (ms) {
                            setState(() => _scrubPositionMs = ms);
                          },
                          onSeekEnd: (ms) {
                            _finishScrub(Duration(milliseconds: ms.round()));
                          },
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ],
    );
  }
}
