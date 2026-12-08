import 'package:material_ui/material_ui.dart';
import '../../../core/models/explore_models.dart';
import '../../../core/models/folder_models.dart';
import '../../../core/models/media_models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';

class FolderOrganizeOutcome {
  const FolderOrganizeOutcome({
    required this.result,
    required this.message,
  });

  final UpdateEntriesMetadataResult result;
  final String message;
}

/// Modal bottom sheet to apply Favorite, Rating, People, or Tags recursively
/// across selected folders and/or media files in the Folders File Manager.
Future<FolderOrganizeOutcome?> showFolderOrganizeSheet(
  BuildContext context,
  PrivateGlApiClient api, {
  required String libraryId,
  List<String> folderPaths = const [],
  List<String> mediaIds = const [],
}) {
  return showModalBottomSheet<FolderOrganizeOutcome>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _FolderOrganizeSheet(
      api: api,
      libraryId: libraryId,
      folderPaths: folderPaths,
      mediaIds: mediaIds,
    ),
  );
}

enum _OrganizeTab { people, tags }

class _FolderOrganizeSheet extends StatefulWidget {
  const _FolderOrganizeSheet({
    required this.api,
    required this.libraryId,
    required this.folderPaths,
    required this.mediaIds,
  });

  final PrivateGlApiClient api;
  final String libraryId;
  final List<String> folderPaths;
  final List<String> mediaIds;

  @override
  State<_FolderOrganizeSheet> createState() => _FolderOrganizeSheetState();
}

class _FolderOrganizeSheetState extends State<_FolderOrganizeSheet> {
  final _searchCtrl = TextEditingController();
  _OrganizeTab _tab = _OrganizeTab.people;
  bool _removeMode = false;
  bool _saving = false;
  String? _error;

  List<PersonSummaryRecord> _people = const [];
  bool _loadingPeople = true;
  final Set<String> _pickedPeopleIds = {};

  List<TagRecord> _tags = const [];
  bool _loadingTags = false;
  bool _tagsLoaded = false;
  final Set<String> _pickedTagIds = {};

  @override
  void initState() {
    super.initState();
    _loadPeople();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadPeople() async {
    setState(() => _loadingPeople = true);
    try {
      final res = await widget.api.listPeople(limit: 120);
      if (!mounted) return;
      setState(() {
        _people = res.items;
        _loadingPeople = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loadingPeople = false;
      });
    }
  }

  Future<void> _loadTags() async {
    setState(() => _loadingTags = true);
    try {
      final res = await widget.api.listTags(limit: 120);
      if (!mounted) return;
      setState(() {
        _tags = res.items;
        _tagsLoaded = true;
        _loadingTags = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loadingTags = false;
      });
    }
  }

  Future<void> _createInlineEntry() async {
    final trimmed = _searchCtrl.text.trim();
    if (trimmed.isEmpty || _saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      if (_tab == _OrganizeTab.people) {
        final created = await widget.api.createPerson(trimmed);
        if (!mounted) return;
        setState(() {
          if (!_people.any((p) => p.id == created.id)) {
            _people = [created, ..._people];
          }
          _pickedPeopleIds.add(created.id);
          _searchCtrl.clear();
          _saving = false;
        });
      } else {
        final created = await widget.api.createTag(trimmed);
        if (!mounted) return;
        setState(() {
          if (!_tags.any((t) => t.id == created.id)) {
            _tags = [created, ..._tags];
          }
          _pickedTagIds.add(created.id);
          _searchCtrl.clear();
          _saving = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _applyMetadata({
    bool? isFavorite,
    int? rating,
    List<String>? peopleToAdd,
    List<String>? peopleToRemove,
    List<String>? tagsToAdd,
    List<String>? tagsToRemove,
    required String Function(int count) messageBuilder,
  }) async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final res = await widget.api.updateFolderEntriesMetadata(
        libraryId: widget.libraryId,
        folderPaths: widget.folderPaths,
        mediaIds: widget.mediaIds,
        isFavorite: isFavorite,
        rating: rating,
        peopleToAdd: peopleToAdd,
        peopleToRemove: peopleToRemove,
        tagsToAdd: tagsToAdd,
        tagsToRemove: tagsToRemove,
      );
      if (!mounted) return;
      final message = res.updatedCount == 0
          ? 'No active media items found in selection'
          : messageBuilder(res.updatedCount);
      Navigator.of(context).pop(
        FolderOrganizeOutcome(result: res, message: message),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  String _summaryNoun() {
    final fCount = widget.folderPaths.length;
    final mCount = widget.mediaIds.length;
    if (fCount > 0 && mCount > 0) {
      return '$fCount folder${fCount == 1 ? '' : 's'} & '
          '$mCount file${mCount == 1 ? '' : 's'}';
    }
    if (fCount > 0) {
      return '$fCount folder${fCount == 1 ? '' : 's'} (recursive)';
    }
    return '$mCount file${mCount == 1 ? '' : 's'}';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final query = _searchCtrl.text.trim().toLowerCase();
    final filteredPeople = query.isEmpty
        ? _people
        : _people
            .where((person) =>
                (person.name ?? 'unnamed').toLowerCase().contains(query))
            .toList();
    final filteredTags = query.isEmpty
        ? _tags
        : _tags
            .where((tag) => tag.name.toLowerCase().contains(query))
            .toList();

    final pickedCount = _tab == _OrganizeTab.people
        ? _pickedPeopleIds.length
        : _pickedTagIds.length;

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.78,
      maxChildSize: 0.94,
      minChildSize: 0.55,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
            child: Row(
              children: [
                Icon(Icons.auto_awesome_outlined, size: 20, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Organize Metadata',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        _summaryNoun(),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 12,
                          color: p.contentMuted,
                        ),
                      ),
                    ],
                  ),
                ),
                if (pickedCount > 0)
                  FilledButton(
                    style: _removeMode
                        ? FilledButton.styleFrom(
                            backgroundColor: p.danger,
                            foregroundColor:
                                AppPalette.foregroundForAccent(p.danger),
                          )
                        : null,
                    onPressed: _saving
                        ? null
                        : () {
                            if (_tab == _OrganizeTab.people) {
                              final ids = _pickedPeopleIds.toList();
                              _applyMetadata(
                                peopleToAdd: _removeMode ? null : ids,
                                peopleToRemove: _removeMode ? ids : null,
                                messageBuilder: (count) => _removeMode
                                    ? 'Removed ${ids.length} person(s) from $count item(s)'
                                    : 'Tagged ${ids.length} person(s) on $count item(s)',
                              );
                            } else {
                              final ids = _pickedTagIds.toList();
                              _applyMetadata(
                                tagsToAdd: _removeMode ? null : ids,
                                tagsToRemove: _removeMode ? ids : null,
                                messageBuilder: (count) => _removeMode
                                    ? 'Removed ${ids.length} tag(s) from $count item(s)'
                                    : 'Added ${ids.length} tag(s) to $count item(s)',
                              );
                            }
                          },
                    child: Text(
                      _removeMode
                          ? 'Remove ($pickedCount)'
                          : 'Apply ($pickedCount)',
                    ),
                  ),
              ],
            ),
          ),

          // Quick Favorite & Rating Row
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
            child: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: p.surface,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: p.borderSubtle),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ActionChip(
                          avatar: Icon(Icons.favorite, size: 15, color: p.danger),
                          label: const Text('Favorite'),
                          onPressed: _saving
                              ? null
                              : () => _applyMetadata(
                                    isFavorite: true,
                                    messageBuilder: (count) =>
                                        'Marked $count item(s) as favorite',
                                  ),
                        ),
                        const SizedBox(width: 8),
                        ActionChip(
                          avatar: Icon(
                            Icons.heart_broken_outlined,
                            size: 15,
                            color: p.contentMuted,
                          ),
                          label: const Text('Unfavorite'),
                          onPressed: _saving
                              ? null
                              : () => _applyMetadata(
                                    isFavorite: false,
                                    messageBuilder: (count) =>
                                        'Removed favorite from $count item(s)',
                                  ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ActionChip(
                          label: const Text('Clear ★'),
                          onPressed: _saving
                              ? null
                              : () => _applyMetadata(
                                    rating: 0,
                                    messageBuilder: (count) =>
                                        'Cleared rating on $count item(s)',
                                  ),
                        ),
                        for (var stars = 1; stars <= 5; stars++) ...[
                          const SizedBox(width: 6),
                          ActionChip(
                            avatar: Icon(
                              Icons.star,
                              size: 14,
                              color: p.warning,
                            ),
                            label: Text('$stars'),
                            onPressed: _saving
                                ? null
                                : () => _applyMetadata(
                                      rating: stars,
                                      messageBuilder: (count) =>
                                          'Rated $count item(s) $stars★',
                                    ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),

          // People / Tags + Add / Remove Toggles
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: SegmentedButton<_OrganizeTab>(
                    segments: const [
                      ButtonSegment(
                        value: _OrganizeTab.people,
                        icon: Icon(Icons.people_outline, size: 16),
                        label: Text('People'),
                      ),
                      ButtonSegment(
                        value: _OrganizeTab.tags,
                        icon: Icon(Icons.label_outline, size: 16),
                        label: Text('Tags'),
                      ),
                    ],
                    selected: {_tab},
                    onSelectionChanged: (sel) {
                      final next = sel.first;
                      setState(() {
                        _tab = next;
                        _searchCtrl.clear();
                      });
                      if (next == _OrganizeTab.tags && !_tagsLoaded) {
                        _loadTags();
                      }
                    },
                  ),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: Text(_removeMode ? 'Remove' : 'Add'),
                  selected: _removeMode,
                  onSelected: (v) => setState(() => _removeMode = v),
                ),
              ],
            ),
          ),

          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _searchCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      isDense: true,
                      hintText: _tab == _OrganizeTab.people
                          ? 'Filter or create person...'
                          : 'Filter or create tag...',
                      prefixIcon: const Icon(Icons.search, size: 18),
                    ),
                    onSubmitted: (_) {
                      if (!_removeMode) _createInlineEntry();
                    },
                  ),
                ),
                if (!_removeMode && _searchCtrl.text.trim().isNotEmpty) ...[
                  const SizedBox(width: 8),
                  FilledButton.tonal(
                    onPressed: _saving ? null : _createInlineEntry,
                    child: const Text('Create'),
                  ),
                ],
              ],
            ),
          ),

          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Text(
                _error!,
                style: TextStyle(color: p.danger, fontSize: 12),
              ),
            ),

          const Divider(height: 1),

          Expanded(
            child: _tab == _OrganizeTab.people
                ? (_loadingPeople
                    ? const Center(child: CircularProgressIndicator())
                    : filteredPeople.isEmpty
                        ? Center(
                            child: Text(
                              'No matching people',
                              style: TextStyle(color: p.contentMuted),
                            ),
                          )
                        : ListView.separated(
                            controller: scrollCtrl,
                            itemCount: filteredPeople.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (ctx, idx) {
                              final person = filteredPeople[idx];
                              final selected =
                                  _pickedPeopleIds.contains(person.id);
                              return CheckboxListTile(
                                value: selected,
                                onChanged: (val) {
                                  setState(() {
                                    if (val == true) {
                                      _pickedPeopleIds.add(person.id);
                                    } else {
                                      _pickedPeopleIds.remove(person.id);
                                    }
                                  });
                                },
                                title: Text(
                                  person.name ?? 'Unnamed Person',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                subtitle: Text(
                                  '${person.mediaCount} item${person.mediaCount == 1 ? '' : 's'}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: p.contentMuted,
                                  ),
                                ),
                              );
                            },
                          ))
                : (_loadingTags
                    ? const Center(child: CircularProgressIndicator())
                    : filteredTags.isEmpty
                        ? Center(
                            child: Text(
                              'No matching tags',
                              style: TextStyle(color: p.contentMuted),
                            ),
                          )
                        : ListView.separated(
                            controller: scrollCtrl,
                            itemCount: filteredTags.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (ctx, idx) {
                              final tag = filteredTags[idx];
                              final selected = _pickedTagIds.contains(tag.id);
                              return CheckboxListTile(
                                value: selected,
                                onChanged: (val) {
                                  setState(() {
                                    if (val == true) {
                                      _pickedTagIds.add(tag.id);
                                    } else {
                                      _pickedTagIds.remove(tag.id);
                                    }
                                  });
                                },
                                title: Text(
                                  tag.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                subtitle: Text(
                                  '${tag.mediaCount} item${tag.mediaCount == 1 ? '' : 's'}',
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: p.contentMuted,
                                  ),
                                ),
                              );
                            },
                          )),
          ),
        ],
      ),
    );
  }
}
