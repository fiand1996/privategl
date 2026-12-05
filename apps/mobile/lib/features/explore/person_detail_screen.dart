import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../common/widgets/paginated_timeline_view.dart';
import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../spaces/space_provider.dart';

class PersonDetailScreen extends ConsumerStatefulWidget {
  const PersonDetailScreen({super.key, required this.person});

  final PersonSummaryRecord person;

  @override
  ConsumerState<PersonDetailScreen> createState() => _PersonDetailScreenState();
}

class _PersonDetailScreenState extends ConsumerState<PersonDetailScreen> {
  final _timelineKey = GlobalKey<PaginatedTimelineViewState>();
  late PersonSummaryRecord _person;
  int _totalItems = 0;
  bool _selectionMode = false;
  bool _mutating = false;

  @override
  void initState() {
    super.initState();
    _person = widget.person;
    _totalItems = widget.person.mediaCount;
  }

  Future<void> _renamePerson() async {
    if (_mutating) return;
    final ctrl = TextEditingController(text: _person.name ?? '');
    final nextName = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Rename Person'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            labelText: 'Person Name',
            hintText: 'Enter name',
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
              if (trimmed.isEmpty) return;
              Navigator.of(ctx).pop(trimmed);
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
    ctrl.dispose();

    if (nextName == null || nextName == (_person.name ?? '') || !mounted) {
      return;
    }

    setState(() => _mutating = true);
    try {
      final updated = await ref
          .read(apiClientProvider)
          .updatePerson(_person.id, name: nextName);
      if (!mounted) return;
      setState(() => _person = updated);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Renamed to "${updated.name ?? nextName}"')),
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

  Future<void> _mergeIntoOther() async {
    if (_mutating) return;
    final target = await showModalBottomSheet<PersonSummaryRecord>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => _MergeTargetPickerSheet(excludePersonId: _person.id),
    );
    if (target == null || !mounted) return;

    final sourceLabel = _person.name ?? 'Unnamed';
    final targetLabel = target.name ?? 'Unnamed';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Merge People?'),
        content: Text(
          'Merge "$sourceLabel" into "$targetLabel"? All photos and faces from "$sourceLabel" will move into "$targetLabel".',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Merge'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _mutating = true);
    try {
      final merged = await ref.read(apiClientProvider).mergePeople(
            sourcePersonIds: [_person.id],
            targetPersonId: target.id,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Merged into "${merged.name ?? targetLabel}"'),
        ),
      );
      Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(
          builder: (_) => PersonDetailScreen(person: merged),
        ),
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
    final api = ref.read(apiClientProvider);
    final role = ref.watch(spaceProvider).activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;
    final title = _person.name ?? 'Unnamed';

    return Scaffold(
      appBar: AppBar(
        titleSpacing: 8,
        title: Row(
          children: [
            CircleAvatar(
              radius: 16,
              backgroundColor: p.muted,
              backgroundImage: _person.thumbnailMediaId != null
                  ? CachedNetworkImageProvider(
                      api.buildPersonAvatarUrl(
                        _person.id,
                        cacheKey:
                            _person.representativeFaceId ?? _person.updatedAt,
                      ),
                      cacheKey: api.buildPersonAvatarCacheKey(
                        _person.id,
                        cacheKey:
                            _person.representativeFaceId ?? _person.updatedAt,
                      ),
                      headers: api.authHeaders,
                    )
                  : null,
              child: _person.thumbnailMediaId == null
                  ? Icon(Icons.person_outline, size: 16, color: p.contentSubtle)
                  : null,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    '$_totalItems photo${_totalItems == 1 ? '' : 's'}',
                    style: TextStyle(fontSize: 11, color: p.contentMuted),
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          if (_totalItems > 0)
            TextButton(
              onPressed: () => _timelineKey.currentState?.toggleSelectionMode(),
              child: Text(_selectionMode ? 'Cancel' : 'Select'),
            ),
          if (canEdit)
            PopupMenuButton<String>(
              tooltip: 'Person actions',
              onSelected: (action) {
                switch (action) {
                  case 'rename':
                    _renamePerson();
                  case 'merge':
                    _mergeIntoOther();
                }
              },
              itemBuilder: (_) => const [
                PopupMenuItem(
                  value: 'rename',
                  child: ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.edit_outlined),
                    title: Text('Rename'),
                  ),
                ),
                PopupMenuItem(
                  value: 'merge',
                  child: ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.merge_type_outlined),
                    title: Text('Merge into...'),
                  ),
                ),
              ],
            ),
        ],
      ),
      body: PaginatedTimelineView(
        key: _timelineKey,
        fetchPage: (cursor) => api.getTimeline(
          cursor: cursor,
          limit: 60,
          personId: _person.id,
        ),
        shouldRemoveOnUpdate: (u) => u.isTrashed || u.isArchived,
        onTotalChanged: (total) {
          if (mounted && total >= 0) {
            setState(() => _totalItems = total);
          }
        },
        onSelectionModeChanged: (v) {
          if (mounted) setState(() => _selectionMode = v);
        },
        emptyTitle: 'No photos for $title',
      ),
    );
  }
}

class _MergeTargetPickerSheet extends ConsumerStatefulWidget {
  const _MergeTargetPickerSheet({required this.excludePersonId});

  final String excludePersonId;

  @override
  ConsumerState<_MergeTargetPickerSheet> createState() =>
      _MergeTargetPickerSheetState();
}

class _MergeTargetPickerSheetState
    extends ConsumerState<_MergeTargetPickerSheet> {
  final _searchCtrl = TextEditingController();
  Timer? _debounce;
  List<PersonSummaryRecord> _targets = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref.read(apiClientProvider).listPeople(
            page: 1,
            limit: 60,
            search: _searchCtrl.text.trim(),
          );
      if (!mounted) return;
      setState(() {
        _targets = page.items
            .where((e) => e.id != widget.excludePersonId)
            .toList();
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _loading = false;
          _error = e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    return SizedBox(
      height: MediaQuery.sizeOf(context).height * 0.72,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Merge into Person',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _searchCtrl,
                  onChanged: (_) {
                    _debounce?.cancel();
                    _debounce =
                        Timer(const Duration(milliseconds: 250), _load);
                  },
                  decoration: const InputDecoration(
                    isDense: true,
                    hintText: 'Search people...',
                    prefixIcon: Icon(Icons.search, size: 18),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Text(_error!, style: TextStyle(color: p.danger)),
                      )
                    : _targets.isEmpty
                        ? Center(
                            child: Text(
                              'No other people profiles found',
                              style: TextStyle(color: p.contentMuted),
                            ),
                          )
                        : ListView.separated(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 8,
                            ),
                            itemCount: _targets.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (ctx, idx) {
                              final person = _targets[idx];
                              final label = person.name ?? 'Unnamed';
                              return ListTile(
                                leading: CircleAvatar(
                                  backgroundColor: p.muted,
                                  backgroundImage: person.thumbnailMediaId !=
                                          null
                                      ? CachedNetworkImageProvider(
                                          api.buildPersonAvatarUrl(
                                            person.id,
                                            cacheKey:
                                                person.representativeFaceId ??
                                                    person.updatedAt,
                                          ),
                                          cacheKey:
                                              api.buildPersonAvatarCacheKey(
                                            person.id,
                                            cacheKey:
                                                person.representativeFaceId ??
                                                    person.updatedAt,
                                          ),
                                          headers: api.authHeaders,
                                        )
                                      : null,
                                  child: person.thumbnailMediaId == null
                                      ? Icon(
                                          Icons.person_outline,
                                          color: p.contentSubtle,
                                        )
                                      : null,
                                ),
                                title: Text(label),
                                subtitle: Text('${person.mediaCount} photos'),
                                onTap: () => Navigator.of(context).pop(person),
                              );
                            },
                          ),
          ),
        ],
      ),
    );
  }
}
