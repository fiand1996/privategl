import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import '../../core/models/enums.dart';
import '../../core/models/media_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../spaces/space_provider.dart';

class TagSuggestionsScreen extends ConsumerStatefulWidget {
  const TagSuggestionsScreen({
    super.key,
    required this.tagId,
    required this.tagTitle,
  });

  final String tagId;
  final String tagTitle;

  @override
  ConsumerState<TagSuggestionsScreen> createState() =>
      _TagSuggestionsScreenState();
}

class _TagSuggestionsScreenState extends ConsumerState<TagSuggestionsScreen> {
  static const _presets = <({String label, double minScore})>[
    (label: 'Strict', minScore: 0.60),
    (label: 'Balanced', minScore: 0.52),
    (label: 'Broad', minScore: 0.42),
  ];

  double _minScore = 0.52;
  bool _loading = true;
  bool _bulkBusy = false;
  String? _error;
  TagSuggestionsResponse? _response;
  List<TagSuggestionItem> _items = const [];
  final Set<String> _busyIds = <String>{};
  int _acceptedTotal = 0;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = ref.read(apiClientProvider);
      await api.ensureFreshSession();
      final res = await api.getTagSuggestions(
        widget.tagId,
        limit: 48,
        minScore: _minScore,
      );
      if (!mounted) return;
      setState(() {
        _response = res;
        _items = res.items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _accept(List<String> mediaIds) async {
    if (mediaIds.isEmpty) return;
    final isBulk = mediaIds.length > 1;
    setState(() {
      if (isBulk) {
        _bulkBusy = true;
      } else {
        _busyIds.add(mediaIds.first);
      }
    });
    try {
      final api = ref.read(apiClientProvider);
      final count = await api.acceptTagSuggestions(widget.tagId, mediaIds);
      if (!mounted) return;
      final idSet = mediaIds.toSet();
      setState(() {
        _items = _items.where((i) => !idSet.contains(i.media.id)).toList();
        _acceptedTotal += count;
        final prev = _response;
        if (prev != null) {
          _response = TagSuggestionsResponse(
            tagId: prev.tagId,
            tagName: prev.tagName,
            positiveExampleCount: prev.positiveExampleCount + count,
            rejectedExampleCount: prev.rejectedExampleCount,
            minExamplesRequired: prev.minExamplesRequired,
            items: _items,
          );
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            count == 1
                ? 'Tagged photo with ${widget.tagTitle}'
                : 'Tagged $count photos with ${widget.tagTitle}',
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) {
        setState(() {
          if (isBulk) {
            _bulkBusy = false;
          } else {
            _busyIds.remove(mediaIds.first);
          }
        });
      }
    }
  }

  Future<void> _reject(String mediaId) async {
    setState(() => _busyIds.add(mediaId));
    try {
      final api = ref.read(apiClientProvider);
      await api.rejectTagSuggestions(widget.tagId, [mediaId]);
      if (!mounted) return;
      setState(() {
        _items = _items.where((i) => i.media.id != mediaId).toList();
        final prev = _response;
        if (prev != null) {
          _response = TagSuggestionsResponse(
            tagId: prev.tagId,
            tagName: prev.tagName,
            positiveExampleCount: prev.positiveExampleCount,
            rejectedExampleCount: prev.rejectedExampleCount + 1,
            minExamplesRequired: prev.minExamplesRequired,
            items: _items,
          );
        }
      });
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) {
        setState(() => _busyIds.remove(mediaId));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final canEdit = role == SpaceRole.owner || role == SpaceRole.editor;
    final res = _response;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        Navigator.of(context).pop(_acceptedTotal > 0);
      },
      child: Scaffold(
        appBar: AppBar(
          leading: IconButton(
            icon: const Icon(Icons.arrow_back),
            onPressed: () => Navigator.of(context).pop(_acceptedTotal > 0),
          ),
          title: Text(
            'Find more ${widget.tagTitle}',
            overflow: TextOverflow.ellipsis,
          ),
          actions: [
            IconButton(
              tooltip: 'Re-scan',
              icon: const Icon(Icons.refresh),
              onPressed: _loading ? null : _load,
            ),
            if (canEdit && _items.isNotEmpty)
              TextButton(
                onPressed: _loading || _bulkBusy
                    ? null
                    : () => _accept(_items.map((i) => i.media.id).toList()),
                child: Text(
                  'Tag All (${_items.length})',
                  style: TextStyle(
                    color: p.accent,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
          ],
        ),
        body: Column(
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
              decoration: BoxDecoration(
                color: p.surface,
                border: Border(bottom: BorderSide(color: p.borderSubtle)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    res != null
                        ? 'Based on ${res.positiveExampleCount} indexed photos · ${res.rejectedExampleCount} rejected'
                        : 'Analyzing visual embeddings...',
                    style: TextStyle(fontSize: 12, color: p.contentMuted),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: _presets.map((preset) {
                      final selected = _minScore == preset.minScore;
                      return ChoiceChip(
                        label: Text(preset.label),
                        selected: selected,
                        onSelected: _loading
                            ? null
                            : (_) {
                                if (_minScore == preset.minScore) return;
                                setState(() => _minScore = preset.minScore);
                                _load();
                              },
                      );
                    }).toList(),
                  ),
                ],
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                      ? Center(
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
                                  onPressed: _load,
                                  child: const Text('Retry'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : (res != null &&
                              res.positiveExampleCount <
                                  res.minExamplesRequired)
                          ? Center(
                              child: Padding(
                                padding: const EdgeInsets.all(24),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      Icons.auto_awesome_outlined,
                                      size: 40,
                                      color: p.accent,
                                    ),
                                    const SizedBox(height: 12),
                                    Text(
                                      'Need at least ${res.minExamplesRequired} indexed examples',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.w600,
                                        color: p.contentPrimary,
                                      ),
                                    ),
                                    const SizedBox(height: 6),
                                    Text(
                                      '${widget.tagTitle} has ${res.positiveExampleCount} photo(s) with SigLIP embeddings. Tag a few more photos so PrivateGL can match visually similar photos.',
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
                          : _items.isEmpty
                              ? Center(
                                  child: Padding(
                                    padding: const EdgeInsets.all(24),
                                    child: Text(
                                      'No matching suggestions right now. Try Broad sensitivity or Re-scan after tagging more photos.',
                                      textAlign: TextAlign.center,
                                      style: TextStyle(color: p.contentMuted),
                                    ),
                                  ),
                                )
                              : GridView.builder(
                                  padding: const EdgeInsets.all(12),
                                  gridDelegate:
                                      const SliverGridDelegateWithFixedCrossAxisCount(
                                    crossAxisCount: 2,
                                    mainAxisSpacing: 10,
                                    crossAxisSpacing: 10,
                                    childAspectRatio: 0.78,
                                  ),
                                  itemCount: _items.length,
                                  itemBuilder: (ctx, idx) {
                                    final item = _items[idx];
                                    final isBusy =
                                        _busyIds.contains(item.media.id) ||
                                            _bulkBusy;
                                    final scorePct =
                                        (item.score.clamp(0.0, 1.0) * 100)
                                            .round();
                                    return Container(
                                      decoration: BoxDecoration(
                                        color: p.surface,
                                        borderRadius: BorderRadius.circular(14),
                                        border:
                                            Border.all(color: p.borderSubtle),
                                      ),
                                      clipBehavior: Clip.antiAlias,
                                      child: Column(
                                        children: [
                                          Expanded(
                                            child: Stack(
                                              fit: StackFit.expand,
                                              children: [
                                                CachedNetworkImage(
                                                  imageUrl:
                                                      api.buildThumbnailUrl(
                                                    item.media.id,
                                                    size: 'small',
                                                  ),
                                                  cacheKey: api
                                                      .buildThumbnailCacheKey(
                                                    item.media.id,
                                                    size: 'small',
                                                  ),
                                                  httpHeaders: api.authHeaders,
                                                  fit: BoxFit.cover,
                                                  placeholder: (_, _) =>
                                                      ColoredBox(
                                                    color: p.muted,
                                                  ),
                                                  errorWidget: (_, _, _) =>
                                                      ColoredBox(
                                                    color: p.muted,
                                                    child: Icon(
                                                      Icons
                                                          .broken_image_outlined,
                                                      color: p.contentMuted,
                                                    ),
                                                  ),
                                                ),
                                                Positioned(
                                                  top: 8,
                                                  left: 8,
                                                  child: Container(
                                                    padding: const EdgeInsets
                                                        .symmetric(
                                                      horizontal: 8,
                                                      vertical: 3,
                                                    ),
                                                    decoration: BoxDecoration(
                                                      color: p.surface
                                                          .withValues(
                                                        alpha: 0.9,
                                                      ),
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                        999,
                                                      ),
                                                    ),
                                                    child: Text(
                                                      '$scorePct%',
                                                      style: TextStyle(
                                                        fontSize: 11,
                                                        fontWeight:
                                                            FontWeight.w600,
                                                        color: p.contentPrimary,
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                          if (canEdit)
                                            Padding(
                                              padding: const EdgeInsets.all(6),
                                              child: Row(
                                                children: [
                                                  Expanded(
                                                    child: OutlinedButton(
                                                      style: OutlinedButton
                                                          .styleFrom(
                                                        padding:
                                                            const EdgeInsets
                                                                .symmetric(
                                                          vertical: 6,
                                                        ),
                                                        minimumSize: Size.zero,
                                                      ),
                                                      onPressed: isBusy
                                                          ? null
                                                          : () => _reject(
                                                              item.media.id),
                                                      child: Icon(
                                                        Icons.close,
                                                        size: 16,
                                                        color: p.danger,
                                                      ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: FilledButton(
                                                      style: FilledButton
                                                          .styleFrom(
                                                        padding:
                                                            const EdgeInsets
                                                                .symmetric(
                                                          vertical: 6,
                                                        ),
                                                        minimumSize: Size.zero,
                                                        backgroundColor:
                                                            p.success,
                                                      ),
                                                      onPressed: isBusy
                                                          ? null
                                                          : () => _accept(
                                                              [item.media.id]),
                                                      child: Icon(
                                                        Icons.check,
                                                        size: 16,
                                                        color: AppPalette
                                                            .foregroundForAccent(
                                                          p.success,
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                        ],
                                      ),
                                    );
                                  },
                                ),
            ),
          ],
        ),
      ),
    );
  }
}
