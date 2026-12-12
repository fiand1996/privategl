import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/web_underline_tab_bar.dart';
import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/media_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/api_client.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../lightbox/lightbox_screen.dart';
import '../spaces/space_provider.dart';
import '../timeline/timeline_provider.dart';

enum DuplicateTab { exact, pixel, near }

String formatDuplicateBytes(int bytes) {
  if (bytes >= 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }
  if (bytes >= 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  if (bytes >= 1024) {
    return '${(bytes / 1024).round()} KB';
  }
  return '$bytes B';
}

class DuplicatesScreen extends ConsumerStatefulWidget {
  const DuplicatesScreen({super.key, this.initialTab = DuplicateTab.exact});

  final DuplicateTab initialTab;

  @override
  ConsumerState<DuplicatesScreen> createState() => _DuplicatesScreenState();
}

class _DuplicatesScreenState extends ConsumerState<DuplicatesScreen> {
  late DuplicateTab _tab;
  DuplicatesResponse? _exactData;
  PixelDuplicatesResponse? _pixelData;
  NearDuplicatesResponse? _nearData;
  bool _loadingExact = false;
  bool _loadingPixel = false;
  bool _loadingNear = false;
  bool _hashing = false;
  bool _backfillingPhash = false;
  String? _dismissingGroupId;
  bool _busy = false;
  String? _errorExact;
  String? _errorPixel;
  String? _errorNear;
  final Set<String> _selectedIds = {};
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _sseTimer;

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
    _loadingExact = _tab == DuplicateTab.exact;
    _loadingPixel = _tab == DuplicateTab.pixel;
    _loadingNear = _tab == DuplicateTab.near;
    switch (_tab) {
      case DuplicateTab.exact:
        Future.microtask(_loadExact);
      case DuplicateTab.pixel:
        Future.microtask(_loadPixel);
      case DuplicateTab.near:
        Future.microtask(_loadNear);
    }
    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.mediaDeleted ||
          evt.event == SseEventType.mediaUpdated) {
        _sseTimer?.cancel();
        _sseTimer = Timer(const Duration(milliseconds: 300), () {
          if (mounted) _refreshActive(silent: true);
        });
      }
    });
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    _sseTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadExact({bool silent = false}) async {
    if (!silent || _exactData == null) {
      setState(() {
        _loadingExact = true;
        _errorExact = null;
      });
    }
    try {
      final res = await ref.read(apiClientProvider).getDuplicates();
      if (!mounted) return;
      setState(() {
        _exactData = res;
        _loadingExact = false;
        _errorExact = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent && _exactData != null) return;
      setState(() {
        _loadingExact = false;
        _errorExact = e.toString();
      });
    }
  }

  Future<void> _loadPixel({bool silent = false}) async {
    if (!silent || _pixelData == null) {
      setState(() {
        _loadingPixel = true;
        _errorPixel = null;
      });
    }
    try {
      final res = await ref.read(apiClientProvider).getPixelDuplicates();
      if (!mounted) return;
      setState(() {
        _pixelData = res;
        _loadingPixel = false;
        _errorPixel = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent && _pixelData != null) return;
      setState(() {
        _loadingPixel = false;
        _errorPixel = e.toString();
      });
    }
  }

  Future<void> _loadNear({bool silent = false}) async {
    if (!silent || _nearData == null) {
      setState(() {
        _loadingNear = true;
        _errorNear = null;
      });
    }
    try {
      final res = await ref.read(apiClientProvider).getNearDuplicates();
      if (!mounted) return;
      setState(() {
        _nearData = res;
        _loadingNear = false;
        _errorNear = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent && _nearData != null) return;
      setState(() {
        _loadingNear = false;
        _errorNear = e.toString();
      });
    }
  }

  Future<void> _refreshActive({bool silent = false}) async {
    switch (_tab) {
      case DuplicateTab.exact:
        _pixelData = null;
        _nearData = null;
        await _loadExact(silent: silent);
      case DuplicateTab.pixel:
        _exactData = null;
        _nearData = null;
        await _loadPixel(silent: silent);
      case DuplicateTab.near:
        _exactData = null;
        _pixelData = null;
        await _loadNear(silent: silent);
    }
  }

  void _switchTab(DuplicateTab next) {
    if (_tab == next) return;
    setState(() {
      _tab = next;
      _selectedIds.clear();
    });
    if (next == DuplicateTab.pixel && _pixelData == null) {
      _loadPixel();
    } else if (next == DuplicateTab.near && _nearData == null) {
      _loadNear();
    } else if (next == DuplicateTab.exact && _exactData == null) {
      _loadExact();
    }
  }

  void _toggleSelect(String id) {
    setState(() {
      if (_selectedIds.contains(id)) {
        _selectedIds.remove(id);
      } else {
        _selectedIds.add(id);
      }
    });
  }

  void _autoSelectExtras() {
    final next = <String>{};
    switch (_tab) {
      case DuplicateTab.exact:
        for (final group
            in _exactData?.groups ?? const <DuplicateGroupRecord>[]) {
          for (var i = 1; i < group.items.length; i++) {
            next.add(group.items[i].id);
          }
        }
      case DuplicateTab.pixel:
        for (final group
            in _pixelData?.groups ?? const <PixelDuplicateGroupRecord>[]) {
          for (var i = 1; i < group.items.length; i++) {
            next.add(group.items[i].id);
          }
        }
      case DuplicateTab.near:
        for (final group
            in _nearData?.groups ?? const <NearDuplicateGroupRecord>[]) {
          for (var i = 1; i < group.items.length; i++) {
            next.add(group.items[i].id);
          }
        }
    }
    setState(() {
      _selectedIds
        ..clear()
        ..addAll(next);
    });
  }

  Future<void> _backfillHashes() async {
    if (_hashing) return;
    setState(() => _hashing = true);
    try {
      final res = await ref.read(apiClientProvider).backfillDuplicateHashes();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Indexed hashes for ${res.updatedCount} item(s)'),
        ),
      );
      await _loadExact(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _hashing = false);
    }
  }

  Future<void> _backfillPerceptualHashes() async {
    if (_backfillingPhash) return;
    setState(() => _backfillingPhash = true);
    try {
      final res =
          await ref.read(apiClientProvider).backfillPerceptualHashes();
      if (!mounted) return;
      final summary = res.updatedCount > 0 || res.flatSkippedCount > 0
          ? 'Scanned ${res.scannedCount} image(s) (${res.updatedCount} indexed${res.flatSkippedCount > 0 ? ', ${res.flatSkippedCount} flat skipped' : ''})'
          : 'All photos already scanned';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(summary)),
      );
      await _loadPixel(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _backfillingPhash = false);
    }
  }

  Future<void> _dismissGroup(String groupId, List<String> mediaIds) async {
    if (_dismissingGroupId != null || _busy || mediaIds.length < 2) return;
    setState(() => _dismissingGroupId = groupId);
    try {
      await ref.read(apiClientProvider).dismissDuplicateGroup(mediaIds);
      if (!mounted) return;
      setState(() {
        _selectedIds.removeAll(mediaIds);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Marked as not a duplicate')),
      );
      await _refreshActive(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _dismissingGroupId = null);
    }
  }

  Future<void> _moveSelectedToTrash() async {
    if (_selectedIds.isEmpty || _busy) return;
    setState(() => _busy = true);
    final ids = _selectedIds.toList();
    try {
      await ref
          .read(apiClientProvider)
          .bulkUpdateMedia(ids: ids, isTrashed: true);
      if (!mounted) return;
      setState(() => _selectedIds.clear());
      ref.read(timelineProvider.notifier).loadInitial(silent: true);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Moved ${ids.length} item(s) to Trash')),
      );
      await _refreshActive(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _deleteSelectedForever() async {
    if (_selectedIds.isEmpty || _busy) return;
    final count = _selectedIds.length;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Delete $count duplicate(s) forever?'),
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

    setState(() => _busy = true);
    final ids = _selectedIds.toList();
    try {
      await ref.read(apiClientProvider).deleteMediaPermanently(ids);
      if (!mounted) return;
      setState(() => _selectedIds.clear());
      ref.read(timelineProvider.notifier).loadInitial(silent: true);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Permanently deleted $count item(s)')),
      );
      await _refreshActive(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;

    final loading = switch (_tab) {
      DuplicateTab.exact => _loadingExact && _exactData == null,
      DuplicateTab.pixel => _loadingPixel && _pixelData == null,
      DuplicateTab.near => _loadingNear && _nearData == null,
    };
    final error = switch (_tab) {
      DuplicateTab.exact => _errorExact,
      DuplicateTab.pixel => _errorPixel,
      DuplicateTab.near => _errorNear,
    };
    final groupCount = switch (_tab) {
      DuplicateTab.exact => _exactData?.totalGroups ?? 0,
      DuplicateTab.pixel => _pixelData?.totalGroups ?? 0,
      DuplicateTab.near => _nearData?.totalGroups ?? 0,
    };
    final extraCount = switch (_tab) {
      DuplicateTab.exact => _exactData?.totalDuplicateFiles ?? 0,
      DuplicateTab.pixel => _pixelData?.totalExtraItems ?? 0,
      DuplicateTab.near => _nearData?.totalExtraItems ?? 0,
    };
    final reclaimable = switch (_tab) {
      DuplicateTab.exact => _exactData?.totalReclaimableBytes ?? 0,
      DuplicateTab.pixel => _pixelData?.totalReclaimableBytes ?? 0,
      DuplicateTab.near => _nearData?.totalReclaimableBytes ?? 0,
    };
    final hasGroups = switch (_tab) {
      DuplicateTab.exact => _exactData?.groups.isNotEmpty ?? false,
      DuplicateTab.pixel => _pixelData?.groups.isNotEmpty ?? false,
      DuplicateTab.near => _nearData?.groups.isNotEmpty ?? false,
    };
    final emptySummaryText = switch (_tab) {
      DuplicateTab.exact => 'No exact duplicates found',
      DuplicateTab.pixel => 'No pixel-identical duplicates found',
      DuplicateTab.near => 'No near-duplicates or burst shots found',
    };
    final emptyBodyText = switch (_tab) {
      DuplicateTab.exact => 'Your gallery has no exact duplicate files.',
      DuplicateTab.pixel =>
        'No visually identical copies across different resolutions or formats were detected.',
      DuplicateTab.near => 'No burst or visual near-duplicates detected.',
    };

    return Scaffold(
      appBar: AppBar(
        title: const Text('Duplicate Cleaner'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: () => _refreshActive(silent: false),
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: p.surface.withValues(alpha: 0.5),
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: WebUnderlineTabBar<DuplicateTab>(
              selected: _tab,
              onChanged: _switchTab,
              items: const [
                WebUnderlineTabItem(
                  value: DuplicateTab.exact,
                  label: 'Exact',
                  icon: Icons.content_copy_outlined,
                ),
                WebUnderlineTabItem(
                  value: DuplicateTab.pixel,
                  label: 'Same Image',
                  icon: Icons.layers_outlined,
                ),
                WebUnderlineTabItem(
                  value: DuplicateTab.near,
                  label: 'Near & Burst',
                  icon: Icons.burst_mode_outlined,
                ),
              ],
            ),
          ),
          Expanded(
            child: loading
                ? const Center(child: CircularProgressIndicator())
                : error != null && !hasGroups
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(error, style: TextStyle(color: p.danger)),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: () => _refreshActive(silent: false),
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : RefreshIndicator(
                        onRefresh: () => _refreshActive(silent: true),
                        child: ListView(
                          padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                          children: [
                            Card(
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Icon(
                                          Icons.cleaning_services_outlined,
                                          size: 18,
                                          color: p.accent,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            groupCount > 0
                                                ? '$groupCount group(s) · $extraCount extra · ${formatDuplicateBytes(reclaimable)} reclaimable'
                                                : emptySummaryText,
                                            style: TextStyle(
                                              fontSize: 13,
                                              fontWeight: FontWeight.w700,
                                              color: p.contentPrimary,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                    if (_tab == DuplicateTab.exact &&
                                        (_exactData?.unhashedCount ?? 0) > 0 &&
                                        canEdit) ...[
                                      const SizedBox(height: 10),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 8,
                                        crossAxisAlignment:
                                            WrapCrossAlignment.center,
                                        children: [
                                          Text(
                                            '${_exactData!.unhashedCount} item(s) missing SHA-256 hash.',
                                            style: TextStyle(
                                              fontSize: 12,
                                              color: p.contentMuted,
                                            ),
                                          ),
                                          OutlinedButton(
                                            onPressed: _hashing
                                                ? null
                                                : _backfillHashes,
                                            child: Text(
                                              _hashing
                                                  ? 'Indexing...'
                                                  : 'Index Hashes',
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                    if (_tab == DuplicateTab.pixel) ...[
                                      const SizedBox(height: 6),
                                      Text(
                                        'Detects the same image saved at different resolutions, compression levels, or formats — no ML required.',
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          color: p.contentMuted,
                                        ),
                                      ),
                                      if ((_pixelData?.unhashedCount ?? 0) >
                                              0 &&
                                          canEdit) ...[
                                        const SizedBox(height: 10),
                                        Wrap(
                                          spacing: 8,
                                          runSpacing: 8,
                                          crossAxisAlignment:
                                              WrapCrossAlignment.center,
                                          children: [
                                            Text(
                                              '${_pixelData!.unhashedCount} photo(s) not yet scanned for pixel matching.',
                                              style: TextStyle(
                                                fontSize: 12,
                                                color: p.contentMuted,
                                              ),
                                            ),
                                            OutlinedButton(
                                              onPressed: _backfillingPhash
                                                  ? null
                                                  : _backfillPerceptualHashes,
                                              child: Text(
                                                _backfillingPhash
                                                    ? 'Scanning...'
                                                    : 'Scan Photos',
                                              ),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ],
                                    if (_tab == DuplicateTab.near &&
                                        !(_nearData?.hasEmbeddings ?? false)) ...[
                                      const SizedBox(height: 6),
                                      Text(
                                        'Showing rapid burst shots only. Enable Semantic Search embeddings to also detect visually similar copies.',
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          color: p.contentMuted,
                                        ),
                                      ),
                                    ],
                                    if (hasGroups && canEdit) ...[
                                      const SizedBox(height: 10),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 8,
                                        children: [
                                          FilledButton.tonalIcon(
                                            onPressed: _busy
                                                ? null
                                                : _autoSelectExtras,
                                            icon: const Icon(
                                              Icons.auto_fix_high_outlined,
                                              size: 16,
                                            ),
                                            label: const Text('Select Extras'),
                                          ),
                                          if (_selectedIds.isNotEmpty)
                                            OutlinedButton(
                                              onPressed: _busy
                                                  ? null
                                                  : () => setState(
                                                        _selectedIds.clear,
                                                      ),
                                              child: const Text('Clear'),
                                            ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            if (!hasGroups)
                              Padding(
                                padding: const EdgeInsets.symmetric(vertical: 36),
                                child: Center(
                                  child: Column(
                                    children: [
                                      Icon(
                                        Icons.check_circle_outline,
                                        size: 40,
                                        color: p.success,
                                      ),
                                      const SizedBox(height: 10),
                                      Text(
                                        emptyBodyText,
                                        textAlign: TextAlign.center,
                                        style: TextStyle(
                                          fontSize: 13,
                                          color: p.contentMuted,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              )
                            else if (_tab == DuplicateTab.exact)
                              ..._exactData!.groups.map(
                                (group) => _DuplicateGroupCard(
                                  api: api,
                                  title:
                                      '${formatDuplicateBytes(group.sizeBytes)} · ${group.count} copies',
                                  badge: 'EXACT',
                                  reclaimableBytes: group.reclaimableBytes,
                                  items: group.items,
                                  selectedIds: _selectedIds,
                                  canEdit: canEdit,
                                  onToggleSelect: _toggleSelect,
                                  onOpenItem: (idx) => _openLightbox(
                                    group.items,
                                    idx,
                                  ),
                                ),
                              )
                            else if (_tab == DuplicateTab.pixel)
                              ..._pixelData!.groups.map(
                                (group) => _DuplicateGroupCard(
                                  api: api,
                                  title: 'Pixel match · ${group.count} copies',
                                  badge:
                                      '${(group.similarity * 100).toStringAsFixed(1)}%',
                                  badgeColor: p.info,
                                  reclaimableBytes: group.reclaimableBytes,
                                  items: group.items,
                                  selectedIds: _selectedIds,
                                  canEdit: canEdit,
                                  dismissing: _dismissingGroupId == group.id,
                                  onDismiss: canEdit
                                      ? () => _dismissGroup(
                                            group.id,
                                            group.items
                                                .map((item) => item.id)
                                                .toList(),
                                          )
                                      : null,
                                  onToggleSelect: _toggleSelect,
                                  onOpenItem: (idx) => _openLightbox(
                                    group.items,
                                    idx,
                                  ),
                                ),
                              )
                            else
                              ..._nearData!.groups.map(
                                (group) => _DuplicateGroupCard(
                                  api: api,
                                  title: group.isVisual
                                      ? 'Visual match · ${group.count} items'
                                      : 'Burst shot · ${group.count} items',
                                  badge: group.isVisual &&
                                          group.similarity != null
                                      ? '${(group.similarity! * 100).round()}%'
                                      : 'BURST',
                                  reclaimableBytes: group.reclaimableBytes,
                                  items: group.items,
                                  selectedIds: _selectedIds,
                                  canEdit: canEdit,
                                  dismissing: _dismissingGroupId == group.id,
                                  onDismiss: canEdit
                                      ? () => _dismissGroup(
                                            group.id,
                                            group.items
                                                .map((item) => item.id)
                                                .toList(),
                                          )
                                      : null,
                                  onToggleSelect: _toggleSelect,
                                  onOpenItem: (idx) => _openLightbox(
                                    group.items,
                                    idx,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
          ),
        ],
      ),
      bottomNavigationBar: _selectedIds.isEmpty || !canEdit
          ? null
          : SafeArea(
              top: false,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                decoration: BoxDecoration(
                  color: p.elevated,
                  border: Border(top: BorderSide(color: p.borderDefault)),
                ),
                child: Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    Text(
                      '${_selectedIds.length} selected',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: p.contentPrimary,
                      ),
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        OutlinedButton.icon(
                          onPressed: _busy ? null : _moveSelectedToTrash,
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          icon: const Icon(Icons.delete_outline, size: 17),
                          label: const Text('Trash'),
                        ),
                        const SizedBox(width: 8),
                        FilledButton.icon(
                          onPressed: _busy ? null : _deleteSelectedForever,
                          style: FilledButton.styleFrom(
                            backgroundColor: p.danger,
                            foregroundColor:
                                AppPalette.foregroundForAccent(p.danger),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            minimumSize: Size.zero,
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          ),
                          icon: const Icon(
                            Icons.delete_forever_outlined,
                            size: 17,
                          ),
                          label: const Text('Delete'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
    );
  }

  void _openLightbox(List<MediaItemRecord> items, int idx) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LightboxScreen(
          items: items,
          initialIndex: idx,
          onItemRemoved: (_) => _refreshActive(silent: true),
          onItemUpdated: (_) => _refreshActive(silent: true),
        ),
      ),
    );
  }
}

class _DuplicateGroupCard extends StatelessWidget {
  const _DuplicateGroupCard({
    required this.api,
    required this.title,
    required this.badge,
    this.badgeColor,
    required this.reclaimableBytes,
    required this.items,
    required this.selectedIds,
    required this.canEdit,
    this.dismissing = false,
    this.onDismiss,
    required this.onToggleSelect,
    required this.onOpenItem,
  });

  final PrivateGlApiClient api;
  final String title;
  final String badge;
  final Color? badgeColor;
  final int reclaimableBytes;
  final List<MediaItemRecord> items;
  final Set<String> selectedIds;
  final bool canEdit;
  final bool dismissing;
  final VoidCallback? onDismiss;
  final ValueChanged<String> onToggleSelect;
  final ValueChanged<int> onOpenItem;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final effectiveBadgeColor = badgeColor ?? p.accent;

    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(
                    color: effectiveBadgeColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    badge,
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w700,
                      color: effectiveBadgeColor,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: p.contentPrimary,
                    ),
                  ),
                ),
                if (reclaimableBytes > 0)
                  Text(
                    '+${formatDuplicateBytes(reclaimableBytes)}',
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: p.warning,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              itemCount: items.length,
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 3,
                crossAxisSpacing: 8,
                mainAxisSpacing: 8,
                childAspectRatio: 0.76,
              ),
              itemBuilder: (ctx, idx) {
                final item = items[idx];
                final selected = selectedIds.contains(item.id);
                final dims = (item.width != null && item.height != null)
                    ? '${item.width}×${item.height} · ${formatDuplicateBytes(item.sizeBytes)}'
                    : formatDuplicateBytes(item.sizeBytes);

                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Expanded(
                      child: GestureDetector(
                        onTap: () => onOpenItem(idx),
                        onLongPress:
                            canEdit ? () => onToggleSelect(item.id) : null,
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(10),
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              CachedNetworkImage(
                                imageUrl: api.buildThumbnailUrl(
                                  item.id,
                                  size: 'small',
                                  cacheKey: item.visualCacheKey,
                                ),
                                cacheKey: api.buildThumbnailCacheKey(
                                  item.id,
                                  size: 'small',
                                  cacheKey: item.visualCacheKey,
                                ),
                                httpHeaders: api.authHeaders,
                                memCacheWidth: 360,
                                fit: BoxFit.cover,
                                placeholder: (_, _) =>
                                    Container(color: p.surface),
                                errorWidget: (_, _, _) => Container(
                                  color: p.surface,
                                  alignment: Alignment.center,
                                  child: Icon(
                                    Icons.broken_image_outlined,
                                    color: p.contentSubtle,
                                  ),
                                ),
                              ),
                              if (selected)
                                Container(
                                  decoration: BoxDecoration(
                                    color: p.danger.withValues(alpha: 0.25),
                                    border: Border.all(
                                      color: p.danger,
                                      width: 2.5,
                                    ),
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                ),
                              if (idx == 0 && !selected)
                                Positioned(
                                  top: 5,
                                  left: 5,
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: p.success,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      'Keep',
                                      style: TextStyle(
                                        fontSize: 9.5,
                                        fontWeight: FontWeight.w700,
                                        color: AppPalette.foregroundForAccent(
                                          p.success,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              if (canEdit)
                                Positioned(
                                  top: 4,
                                  right: 4,
                                  child: GestureDetector(
                                    onTap: () => onToggleSelect(item.id),
                                    child: Container(
                                      width: 22,
                                      height: 22,
                                      decoration: BoxDecoration(
                                        shape: BoxShape.circle,
                                        color: selected
                                            ? p.danger
                                            : p.canvas.withValues(alpha: 0.72),
                                        border: Border.all(
                                          color: selected
                                              ? p.danger
                                              : p.contentPrimary,
                                          width: 1.5,
                                        ),
                                      ),
                                      child: selected
                                          ? Icon(
                                              Icons.check,
                                              size: 13,
                                              color:
                                                  AppPalette.foregroundForAccent(
                                                p.danger,
                                              ),
                                            )
                                          : null,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      item.filename,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w600,
                        color: p.contentPrimary,
                      ),
                    ),
                    Text(
                      dims,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 9.5,
                        color: p.contentMuted,
                      ),
                    ),
                  ],
                );
              },
            ),
            if (canEdit && onDismiss != null) ...[
              const SizedBox(height: 8),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton.icon(
                  onPressed: dismissing ? null : onDismiss,
                  style: TextButton.styleFrom(
                    foregroundColor: p.contentSecondary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  icon: const Icon(Icons.visibility_off_outlined, size: 15),
                  label: Text(
                    dismissing ? 'Dismissing...' : 'Not a Duplicate',
                    style: const TextStyle(fontSize: 11.5),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
