import 'package:material_ui/material_ui.dart';
import 'package:share_plus/share_plus.dart';
import '../../core/models/album_models.dart';
import '../../core/models/enums.dart';
import '../../core/models/explore_models.dart';
import '../../core/models/folder_models.dart';
import '../../core/models/library_models.dart';
import '../../core/models/media_models.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_tokens.dart';

/// Downloads a single original file or a ZIP bundle for multiple items and
/// presents the platform Share / Save sheet.
Future<void> shareSelectedMediaFiles(
  BuildContext context,
  PrivateGlApiClient api,
  List<MediaItemRecord> items, {
  String archivePrefix = 'privategl-selected',
}) async {
  if (items.isEmpty) return;

  if (items.length == 1) {
    final single = items.first;
    final file = await api.downloadMediaFile(
      single.id,
      filename: single.filename,
    );
    if (!context.mounted) return;
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: single.mimeType)],
      ),
    );
    return;
  }

  final file = await api.downloadMediaZip(
    items.map((e) => e.id).toList(),
    filename: '$archivePrefix-${items.length}.zip',
  );
  if (!context.mounted) return;
  await SharePlus.instance.share(
    ShareParams(
      files: [XFile(file.path, mimeType: 'application/zip')],
    ),
  );
}

/// Modal sheet to add selected media IDs to an existing Virtual Album or create
/// a new Virtual Album populated with them.
Future<bool> showAddToAlbumSheet(
  BuildContext context,
  PrivateGlApiClient api,
  List<String> mediaIds,
) async {
  final result = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _AddToAlbumSheet(api: api, mediaIds: mediaIds),
  );
  return result == true;
}

class _AddToAlbumSheet extends StatefulWidget {
  const _AddToAlbumSheet({required this.api, required this.mediaIds});

  final PrivateGlApiClient api;
  final List<String> mediaIds;

  @override
  State<_AddToAlbumSheet> createState() => _AddToAlbumSheetState();
}

class _AddToAlbumSheetState extends State<_AddToAlbumSheet> {
  final _searchCtrl = TextEditingController();
  List<AlbumRecord> _albums = const [];
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.listAlbums(
        type: AlbumType.virtual,
        limit: 100,
      );
      if (!mounted) return;
      setState(() {
        _albums = res.items;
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

  Future<void> _addToAlbum(AlbumRecord album) async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      await widget.api.updateAlbum(
        album.id,
        addMediaIds: widget.mediaIds,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _createAndAdd() async {
    final nameCtrl = TextEditingController();
    final createdName = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Album'),
        content: TextField(
          controller: nameCtrl,
          autofocus: true,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            labelText: 'Album name',
            hintText: 'e.g. Summer Highlights',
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
              final trimmed = nameCtrl.text.trim();
              if (trimmed.isNotEmpty) Navigator.of(ctx).pop(trimmed);
            },
            child: const Text('Create & Add'),
          ),
        ],
      ),
    );
    nameCtrl.dispose();
    if (createdName == null || createdName.isEmpty || !mounted) return;

    setState(() => _saving = true);
    try {
      await widget.api.createAlbum(
        name: createdName,
        mediaIds: widget.mediaIds,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final query = _searchCtrl.text.trim().toLowerCase();
    final filtered = query.isEmpty
        ? _albums
        : _albums
            .where((a) => a.name.toLowerCase().contains(query))
            .toList();

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.65,
      maxChildSize: 0.9,
      minChildSize: 0.4,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Row(
              children: [
                Icon(Icons.collections_bookmark_outlined,
                    size: 20, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Add ${widget.mediaIds.length} to Album',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                TextButton.icon(
                  onPressed: _saving ? null : _createAndAdd,
                  icon: const Icon(Icons.add, size: 18),
                  label: const Text('New'),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: TextField(
              controller: _searchCtrl,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                isDense: true,
                hintText: 'Search virtual albums...',
                prefixIcon: Icon(Icons.search, size: 18),
              ),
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
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : filtered.isEmpty
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'No virtual albums yet',
                              style: TextStyle(color: p.contentMuted),
                            ),
                            const SizedBox(height: 10),
                            FilledButton.tonalIcon(
                              onPressed: _saving ? null : _createAndAdd,
                              icon: const Icon(Icons.add),
                              label: const Text('Create New Album'),
                            ),
                          ],
                        ),
                      )
                    : ListView.separated(
                        controller: scrollCtrl,
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (ctx, idx) {
                          final album = filtered[idx];
                          return ListTile(
                            enabled: !_saving,
                            leading: Icon(
                              Icons.photo_album_outlined,
                              color: p.accent,
                            ),
                            title: Text(album.name),
                            subtitle: Text(
                              '${album.itemCount} item${album.itemCount == 1 ? '' : 's'}',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                            trailing: _saving
                                ? const SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.chevron_right),
                            onTap: () => _addToAlbum(album),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

/// Modal sheet for adding/removing tags across all selected media IDs.
Future<bool> showBulkTagsSheet(
  BuildContext context,
  PrivateGlApiClient api,
  List<String> mediaIds,
) async {
  final result = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _BulkTagsSheet(api: api, mediaIds: mediaIds),
  );
  return result == true;
}

class _BulkTagsSheet extends StatefulWidget {
  const _BulkTagsSheet({required this.api, required this.mediaIds});

  final PrivateGlApiClient api;
  final List<String> mediaIds;

  @override
  State<_BulkTagsSheet> createState() => _BulkTagsSheetState();
}

class _BulkTagsSheetState extends State<_BulkTagsSheet> {
  final _inputCtrl = TextEditingController();
  List<TagRecord> _tags = const [];
  final Set<String> _pickedTagIds = {};
  bool _removeMode = false;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await widget.api.listTags(limit: 120);
      if (!mounted) return;
      setState(() {
        _tags = res.items;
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

  Future<void> _createNewTag() async {
    final trimmed = _inputCtrl.text.trim();
    if (trimmed.isEmpty || _saving) return;
    setState(() => _saving = true);
    try {
      final created = await widget.api.createTag(trimmed);
      if (!mounted) return;
      setState(() {
        if (!_tags.any((t) => t.id == created.id)) {
          _tags = [created, ..._tags];
        }
        _pickedTagIds.add(created.id);
        _inputCtrl.clear();
        _saving = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _apply() async {
    if (_pickedTagIds.isEmpty || _saving) return;
    setState(() => _saving = true);
    try {
      final ids = _pickedTagIds.toList();
      await widget.api.bulkUpdateMedia(
        ids: widget.mediaIds,
        tagsToAdd: _removeMode ? null : ids,
        tagsToRemove: _removeMode ? ids : null,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final query = _inputCtrl.text.trim().toLowerCase();
    final filtered = query.isEmpty
        ? _tags
        : _tags.where((t) => t.name.toLowerCase().contains(query)).toList();

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.65,
      maxChildSize: 0.9,
      minChildSize: 0.45,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Icon(Icons.label_outline, size: 20, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Tags (${widget.mediaIds.length} items)',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                FilledButton(
                  onPressed:
                      _pickedTagIds.isEmpty || _saving ? null : _apply,
                  child: Text(
                    _removeMode
                        ? 'Remove (${_pickedTagIds.length})'
                        : 'Add (${_pickedTagIds.length})',
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: SegmentedButton<bool>(
              segments: const [
                ButtonSegment(value: false, label: Text('Add Tags')),
                ButtonSegment(value: true, label: Text('Remove Tags')),
              ],
              selected: {_removeMode},
              onSelectionChanged: (sel) =>
                  setState(() => _removeMode = sel.first),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      isDense: true,
                      hintText: 'Filter or create tag...',
                      prefixIcon: Icon(Icons.search, size: 18),
                    ),
                    onSubmitted: (_) => _createNewTag(),
                  ),
                ),
                if (!_removeMode && _inputCtrl.text.trim().isNotEmpty) ...[
                  const SizedBox(width: 8),
                  FilledButton.tonal(
                    onPressed: _saving ? null : _createNewTag,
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
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : SingleChildScrollView(
                    controller: scrollCtrl,
                    padding: const EdgeInsets.all(16),
                    child: filtered.isEmpty
                        ? Center(
                            child: Text(
                              'No matching tags',
                              style: TextStyle(color: p.contentMuted),
                            ),
                          )
                        : Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: filtered.map((tag) {
                              final selected = _pickedTagIds.contains(tag.id);
                              return FilterChip(
                                label: Text(tag.name),
                                selected: selected,
                                onSelected: (val) {
                                  setState(() {
                                    if (val) {
                                      _pickedTagIds.add(tag.id);
                                    } else {
                                      _pickedTagIds.remove(tag.id);
                                    }
                                  });
                                },
                              );
                            }).toList(),
                          ),
                  ),
          ),
        ],
      ),
    );
  }
}

/// Modal sheet for bulk-tagging or removing people across selected media IDs.
Future<bool> showBulkPeopleSheet(
  BuildContext context,
  PrivateGlApiClient api,
  List<String> mediaIds,
) async {
  final result = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _BulkPeopleSheet(api: api, mediaIds: mediaIds),
  );
  return result == true;
}

class _BulkPeopleSheet extends StatefulWidget {
  const _BulkPeopleSheet({required this.api, required this.mediaIds});

  final PrivateGlApiClient api;
  final List<String> mediaIds;

  @override
  State<_BulkPeopleSheet> createState() => _BulkPeopleSheetState();
}

class _BulkPeopleSheetState extends State<_BulkPeopleSheet> {
  final _inputCtrl = TextEditingController();
  List<PersonSummaryRecord> _people = const [];
  final Set<String> _pickedPersonIds = {};
  bool _removeMode = false;
  bool _loading = true;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _inputCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await widget.api.listPeople(limit: 120);
      if (!mounted) return;
      setState(() {
        _people = res.items;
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

  Future<void> _createNewPerson() async {
    final trimmed = _inputCtrl.text.trim();
    if (trimmed.isEmpty || _saving) return;
    setState(() => _saving = true);
    try {
      final created = await widget.api.createPerson(trimmed);
      if (!mounted) return;
      setState(() {
        if (!_people.any((p) => p.id == created.id)) {
          _people = [created, ..._people];
        }
        _pickedPersonIds.add(created.id);
        _inputCtrl.clear();
        _saving = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  Future<void> _apply() async {
    if (_pickedPersonIds.isEmpty || _saving) return;
    setState(() => _saving = true);
    try {
      final ids = _pickedPersonIds.toList();
      await widget.api.bulkUpdateMedia(
        ids: widget.mediaIds,
        peopleToAdd: _removeMode ? null : ids,
        peopleToRemove: _removeMode ? ids : null,
      );
      if (!mounted) return;
      Navigator.of(context).pop(true);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final query = _inputCtrl.text.trim().toLowerCase();
    final filtered = query.isEmpty
        ? _people
        : _people
            .where((person) =>
                (person.name ?? 'unnamed').toLowerCase().contains(query))
            .toList();

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.65,
      maxChildSize: 0.9,
      minChildSize: 0.45,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Icon(Icons.person_add_outlined, size: 20, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'People (${widget.mediaIds.length} items)',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                FilledButton(
                  onPressed:
                      _pickedPersonIds.isEmpty || _saving ? null : _apply,
                  child: Text(
                    _removeMode
                        ? 'Remove (${_pickedPersonIds.length})'
                        : 'Add (${_pickedPersonIds.length})',
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: SegmentedButton<bool>(
              segments: const [
                ButtonSegment(value: false, label: Text('Tag People')),
                ButtonSegment(value: true, label: Text('Remove People')),
              ],
              selected: {_removeMode},
              onSelectionChanged: (sel) =>
                  setState(() => _removeMode = sel.first),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      isDense: true,
                      hintText: 'Filter or add person name...',
                      prefixIcon: Icon(Icons.search, size: 18),
                    ),
                    onSubmitted: (_) => _createNewPerson(),
                  ),
                ),
                if (!_removeMode && _inputCtrl.text.trim().isNotEmpty) ...[
                  const SizedBox(width: 8),
                  FilledButton.tonal(
                    onPressed: _saving ? null : _createNewPerson,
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
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : filtered.isEmpty
                    ? Center(
                        child: Text(
                          'No matching people',
                          style: TextStyle(color: p.contentMuted),
                        ),
                      )
                    : ListView.separated(
                        controller: scrollCtrl,
                        itemCount: filtered.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (ctx, idx) {
                          final person = filtered[idx];
                          final selected = _pickedPersonIds.contains(person.id);
                          return CheckboxListTile(
                            value: selected,
                            onChanged: (val) {
                              setState(() {
                                if (val == true) {
                                  _pickedPersonIds.add(person.id);
                                } else {
                                  _pickedPersonIds.remove(person.id);
                                }
                              });
                            },
                            title: Text(person.name ?? 'Unnamed Person'),
                            subtitle: Text(
                              '${person.mediaCount} item${person.mediaCount == 1 ? '' : 's'}',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                          );
                        },
                      ),
          ),
        ],
      ),
    );
  }
}

/// Interactive destination folder picker sheet for Owner-only physical moves.
Future<MoveMediaResult?> showMoveToFolderSheet(
  BuildContext context,
  PrivateGlApiClient api, {
  required List<String> mediaIds,
  String? currentLibraryId,
  String currentPath = '',
}) {
  return showModalBottomSheet<MoveMediaResult>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _MoveToFolderSheet(
      api: api,
      mediaIds: mediaIds,
      currentLibraryId: currentLibraryId,
      currentPath: currentPath,
    ),
  );
}

class _MoveToFolderSheet extends StatefulWidget {
  const _MoveToFolderSheet({
    required this.api,
    required this.mediaIds,
    this.currentLibraryId,
    required this.currentPath,
  });

  final PrivateGlApiClient api;
  final List<String> mediaIds;
  final String? currentLibraryId;
  final String currentPath;

  @override
  State<_MoveToFolderSheet> createState() => _MoveToFolderSheetState();
}

class _MoveToFolderSheetState extends State<_MoveToFolderSheet> {
  List<LibraryRecord> _libraries = const [];
  String? _targetLibraryId;
  String _targetPath = '';
  List<FolderBreadcrumb> _breadcrumbs = const [];
  List<FolderEntryRecord> _folders = const [];
  bool _loading = true;
  bool _moving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    setState(() => _loading = true);
    try {
      final libs = await widget.api.listLibraries();
      if (!mounted) return;
      final libId = widget.currentLibraryId ?? libs.firstOrNull?.id;
      setState(() {
        _libraries = libs;
        _targetLibraryId = libId;
        _targetPath =
            widget.currentLibraryId == libId ? widget.currentPath : '';
      });
      if (libId != null) {
        await _loadTarget(libId, _targetPath);
      } else {
        setState(() => _loading = false);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _loadTarget(String libId, String path) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.browseFolders(
        libraryId: libId,
        path: path,
        limit: 1,
      );
      if (!mounted) return;
      setState(() {
        _targetLibraryId = libId;
        _targetPath = res.currentPath;
        _breadcrumbs = res.breadcrumbs;
        _folders = res.folders;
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

  Future<void> _createSubfolder() async {
    final libId = _targetLibraryId;
    if (libId == null) return;
    final ctrl = TextEditingController();
    final name = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Folder'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(hintText: 'Folder name'),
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
              if (trimmed.isNotEmpty) Navigator.of(ctx).pop(trimmed);
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (name == null || name.isEmpty || !mounted) return;

    try {
      await widget.api.createFolder(
        libraryId: libId,
        parentPath: _targetPath,
        name: name,
      );
      final nextPath = _targetPath.isEmpty ? name : '$_targetPath/$name';
      await _loadTarget(libId, nextPath);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    }
  }

  Future<void> _confirmMove() async {
    final libId = _targetLibraryId;
    if (libId == null || _moving) return;
    setState(() {
      _moving = true;
      _error = null;
    });
    try {
      final res = await widget.api.moveMediaToFolder(
        mediaIds: widget.mediaIds,
        targetLibraryId: libId,
        targetPath: _targetPath,
      );
      if (!mounted) return;
      Navigator.of(context).pop(res);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _moving = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final sameDestination = _targetLibraryId == widget.currentLibraryId &&
        _targetPath == widget.currentPath &&
        widget.currentLibraryId != null;

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.72,
      maxChildSize: 0.92,
      minChildSize: 0.5,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 12, 8),
            child: Row(
              children: [
                Icon(Icons.drive_file_move_outlined,
                    size: 20, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Move ${widget.mediaIds.length} Item${widget.mediaIds.length == 1 ? '' : 's'}',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'New Folder Here',
                  icon: const Icon(Icons.create_new_folder_outlined),
                  onPressed:
                      _moving || _targetLibraryId == null ? null : _createSubfolder,
                ),
              ],
            ),
          ),
          if (_libraries.length > 1)
            SizedBox(
              height: 44,
              child: ListView.separated(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                scrollDirection: Axis.horizontal,
                itemCount: _libraries.length,
                separatorBuilder: (_, _) => const SizedBox(width: 8),
                itemBuilder: (ctx, idx) {
                  final lib = _libraries[idx];
                  return ChoiceChip(
                    label: Text(lib.name),
                    selected: lib.id == _targetLibraryId,
                    onSelected: _moving ? null : (_) => _loadTarget(lib.id, ''),
                  );
                },
              ),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 4, 12, 4),
            child: Row(
              children: [
                IconButton(
                  icon: const Icon(Icons.arrow_upward, size: 18),
                  onPressed: _targetPath.isEmpty || _targetLibraryId == null
                      ? null
                      : () {
                          final parent = _breadcrumbs.length >= 2
                              ? _breadcrumbs[_breadcrumbs.length - 2].path
                              : '';
                          _loadTarget(_targetLibraryId!, parent);
                        },
                ),
                Expanded(
                  child: SizedBox(
                    height: 34,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: [
                        ActionChip(
                          label: const Text('Root'),
                          onPressed: _targetPath.isEmpty || _targetLibraryId == null
                              ? null
                              : () => _loadTarget(_targetLibraryId!, ''),
                        ),
                        for (final crumb in _breadcrumbs) ...[
                          const Padding(
                            padding: EdgeInsets.symmetric(horizontal: 4),
                            child: Icon(Icons.chevron_right, size: 16),
                          ),
                          ActionChip(
                            label: Text(crumb.name),
                            onPressed: crumb.path == _targetPath ||
                                    _targetLibraryId == null
                                ? null
                                : () =>
                                    _loadTarget(_targetLibraryId!, crumb.path),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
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
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _folders.isEmpty
                    ? Center(
                        child: Text(
                          'No subfolders here',
                          style: TextStyle(color: p.contentMuted),
                        ),
                      )
                    : ListView.separated(
                        controller: scrollCtrl,
                        itemCount: _folders.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (ctx, idx) {
                          final folder = _folders[idx];
                          return ListTile(
                            leading: Icon(Icons.folder_outlined, color: p.accent),
                            title: Text(folder.name),
                            subtitle: Text(
                              '${folder.itemCount} item${folder.itemCount == 1 ? '' : 's'}',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: _moving || _targetLibraryId == null
                                ? null
                                : () =>
                                    _loadTarget(_targetLibraryId!, folder.path),
                          );
                        },
                      ),
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    sameDestination
                        ? 'Select a different destination folder'
                        : 'Destination: ${_targetPath.isEmpty ? 'Root' : _targetPath}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      color: p.contentSecondary,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                FilledButton(
                  onPressed: _moving ||
                          _targetLibraryId == null ||
                          sameDestination
                      ? null
                      : _confirmMove,
                  child: _moving
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Move Here'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
