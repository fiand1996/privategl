import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../common/widgets/osm_mini_map.dart';
import '../../../core/models/explore_models.dart';
import '../../../core/models/media_models.dart';
import '../../../core/providers.dart';
import '../../../core/theme/app_tokens.dart';
import '../../collections/media_collection_screen.dart';

Future<void> showLightboxInfoSheet({
  required BuildContext context,
  required MediaItemRecord item,
  required bool canEdit,
  required bool canToggle360,
  required ValueChanged<MediaItemRecord> onItemUpdated,
  required VoidCallback onToggleSphere360,
  VoidCallback? onOpenInFolders,
}) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (ctx) => _LightboxInfoSheet(
      item: item,
      canEdit: canEdit,
      canToggle360: canToggle360,
      onItemUpdated: onItemUpdated,
      onToggleSphere360: onToggleSphere360,
      onOpenInFolders: onOpenInFolders,
    ),
  );
}

class _LightboxInfoSheet extends ConsumerStatefulWidget {
  const _LightboxInfoSheet({
    required this.item,
    required this.canEdit,
    required this.canToggle360,
    required this.onItemUpdated,
    required this.onToggleSphere360,
    this.onOpenInFolders,
  });

  final MediaItemRecord item;
  final bool canEdit;
  final bool canToggle360;
  final ValueChanged<MediaItemRecord> onItemUpdated;
  final VoidCallback onToggleSphere360;
  final VoidCallback? onOpenInFolders;

  @override
  ConsumerState<_LightboxInfoSheet> createState() => _LightboxInfoSheetState();
}

class _LightboxInfoSheetState extends ConsumerState<_LightboxInfoSheet> {
  late MediaItemRecord _item;
  late TextEditingController _titleCtrl;
  late TextEditingController _descCtrl;
  final _personCtrl = TextEditingController();
  final _tagCtrl = TextEditingController();

  bool _savingMeta = false;
  bool _addingPerson = false;
  bool _personBusy = false;
  List<PersonSummaryRecord> _peopleOptions = const [];

  bool _addingTag = false;
  bool _tagBusy = false;
  List<TagRecord> _tagOptions = const [];
  List<TagRecord> _suggestedTags = const [];
  bool _loadedSuggestedTags = false;

  @override
  void initState() {
    super.initState();
    _item = widget.item;
    _titleCtrl = TextEditingController(text: _item.title ?? '');
    _descCtrl = TextEditingController(text: _item.description ?? '');
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _descCtrl.dispose();
    _personCtrl.dispose();
    _tagCtrl.dispose();
    super.dispose();
  }

  Future<void> _toggleAddPerson() async {
    final next = !_addingPerson;
    setState(() => _addingPerson = next);
    if (next && _peopleOptions.isEmpty) {
      try {
        final res = await ref.read(apiClientProvider).listPeople(limit: 50);
        if (mounted) setState(() => _peopleOptions = res.items);
      } catch (_) {}
    }
  }

  Future<void> _assignPerson({String? personId, String? newPersonName}) async {
    if (_personBusy) return;
    setState(() => _personBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      await api.assignPersonFace(
        _item.id,
        personId: personId,
        newPersonName: newPersonName,
      );
      final refreshed = await api.getMediaById(_item.id);
      if (!mounted) return;
      setState(() {
        _item = refreshed;
        _personCtrl.clear();
        _addingPerson = false;
      });
      widget.onItemUpdated(refreshed);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _personBusy = false);
    }
  }

  Future<void> _unassignFace(String faceId) async {
    if (_personBusy) return;
    setState(() => _personBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      await api.unassignPersonFace(faceId);
      final refreshed = await api.getMediaById(_item.id);
      if (!mounted) return;
      setState(() => _item = refreshed);
      widget.onItemUpdated(refreshed);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Marked as not this person — clustering will remember',
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _personBusy = false);
    }
  }

  Future<void> _promptFaceRemoval(MediaFaceRecord face) async {
    final label = face.personName ?? 'Unnamed';
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetCtx) {
        final p = sheetCtx.palette;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ListTile(
                  leading: Icon(Icons.person_off_outlined, color: p.warning),
                  title: Text(
                    'Not $label',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: p.contentPrimary,
                    ),
                  ),
                  subtitle: Text(
                    'Move to Unassigned Faces and remember not to match this person again',
                    style: TextStyle(fontSize: 12, color: p.contentMuted),
                  ),
                  onTap: () => Navigator.of(sheetCtx).pop('unassign'),
                ),
                ListTile(
                  leading: Icon(Icons.delete_outline, color: p.danger),
                  title: Text(
                    'Delete face detection',
                    style: TextStyle(
                      fontWeight: FontWeight.w600,
                      color: p.danger,
                    ),
                  ),
                  subtitle: Text(
                    'Permanently remove a false detection (e.g. poster or statue)',
                    style: TextStyle(fontSize: 12, color: p.contentMuted),
                  ),
                  onTap: () => Navigator.of(sheetCtx).pop('delete'),
                ),
              ],
            ),
          ),
        );
      },
    );
    if (!mounted || action == null) return;
    if (action == 'unassign') {
      await _unassignFace(face.id);
    } else if (action == 'delete') {
      await _removeFace(face.id);
    }
  }

  Future<void> _removeFace(String faceId) async {
    if (_personBusy) return;
    setState(() => _personBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      await api.removePersonFace(faceId);
      final refreshed = await api.getMediaById(_item.id);
      if (!mounted) return;
      setState(() => _item = refreshed);
      widget.onItemUpdated(refreshed);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _personBusy = false);
    }
  }

  Future<void> _loadSuggestedTags() async {
    try {
      final suggested = await ref
          .read(apiClientProvider)
          .getMediaTagSuggestions(_item.id, limit: 12);
      if (mounted) setState(() => _suggestedTags = suggested);
    } catch (_) {
      // Optional visual tag suggestions fail silently
    }
  }

  Future<void> _toggleAddTag() async {
    final next = !_addingTag;
    setState(() => _addingTag = next);
    if (!next) return;
    final api = ref.read(apiClientProvider);
    if (!_loadedSuggestedTags) {
      _loadedSuggestedTags = true;
      _loadSuggestedTags();
    }
    if (_tagOptions.isEmpty) {
      try {
        final res = await api.listTags(limit: 60);
        if (mounted) setState(() => _tagOptions = res.items);
      } catch (_) {}
    }
  }

  Future<void> _assignTag({String? tagId, String? newTagName}) async {
    if (_tagBusy) return;
    setState(() => _tagBusy = true);
    try {
      final api = ref.read(apiClientProvider);
      var targetTagId = tagId;
      if (targetTagId == null && newTagName != null) {
        final trimmed = newTagName.trim();
        for (final existing in _tagOptions) {
          if (existing.name.toLowerCase() == trimmed.toLowerCase()) {
            targetTagId = existing.id;
            break;
          }
        }
        if (targetTagId == null) {
          try {
            final created = await api.createTag(trimmed);
            _tagOptions = [created, ..._tagOptions];
            targetTagId = created.id;
          } catch (_) {
            final searched = await api.listTags(limit: 20, search: trimmed);
            for (final t in searched.items) {
              if (t.name.toLowerCase() == trimmed.toLowerCase()) {
                targetTagId = t.id;
                break;
              }
            }
          }
        }
      }

      if (targetTagId == null) return;
      final currentIds = _item.tags.map((t) => t.id).toList();
      if (currentIds.contains(targetTagId)) {
        if (mounted) {
          setState(() {
            _tagCtrl.clear();
            _addingTag = false;
          });
        }
        return;
      }

      final updated = await api.updateMedia(
        _item.id,
        tagIds: [...currentIds, targetTagId],
      );
      if (!mounted) return;
      setState(() {
        _item = updated;
        _tagCtrl.clear();
        _addingTag = false;
      });
      widget.onItemUpdated(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _tagBusy = false);
    }
  }

  Future<void> _removeTag(String tagId) async {
    if (_tagBusy) return;
    setState(() => _tagBusy = true);
    try {
      final nextIds =
          _item.tags.map((t) => t.id).where((id) => id != tagId).toList();
      final updated = await ref.read(apiClientProvider).updateMedia(
            _item.id,
            tagIds: nextIds,
          );
      if (!mounted) return;
      setState(() => _item = updated);
      widget.onItemUpdated(updated);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.toString())));
      }
    } finally {
      if (mounted) setState(() => _tagBusy = false);
    }
  }

  bool get _hasMetaChanges =>
      _titleCtrl.text.trim() != (_item.title ?? '') ||
      _descCtrl.text.trim() != (_item.description ?? '');

  Future<void> _saveMetadata() async {
    if (_savingMeta) return;
    setState(() => _savingMeta = true);
    try {
      final updated = await ref.read(apiClientProvider).updateMedia(
            _item.id,
            title: _titleCtrl.text.trim(),
            description: _descCtrl.text.trim(),
          );
      if (!mounted) return;
      setState(() => _item = updated);
      widget.onItemUpdated(updated);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Details saved')),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _savingMeta = false);
    }
  }

  Future<void> _copyText(String value, String label) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$label copied')),
      );
    }
  }

  String _formatBytes(int bytes) {
    if (bytes >= 1024 * 1024 * 1024) {
      return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
    }
    if (bytes >= 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(2)} MB';
    }
    return '${(bytes / 1024).toStringAsFixed(1)} KB';
  }

  String _formatDuration(double? seconds) {
    if (seconds == null || seconds <= 0) return '';
    final total = seconds.floor();
    final mins = total ~/ 60;
    final secs = total % 60;
    return '$mins:${secs.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final api = ref.read(apiClientProvider);

    final rawDate = _item.takenAt ?? _item.fileCreatedAt;
    final parsedDate = DateTime.tryParse(rawDate)?.toLocal();
    final dateTitle = parsedDate != null
        ? DateFormat('EEE, MMM d, y').format(parsedDate)
        : 'Unknown date';
    final dateSub = parsedDate != null
        ? '${DateFormat.Hm().format(parsedDate)} · ${_item.takenAt != null ? 'Captured date' : 'File timestamp'}'
        : _item.fileCreatedAt;

    final megapixels = (_item.width != null && _item.height != null)
        ? ((_item.width! * _item.height!) / 1000000).toStringAsFixed(1)
        : null;
    final duration = _formatDuration(_item.durationSeconds);
    final hasCamera = _item.cameraModel != null ||
        _item.lensModel != null ||
        _item.focalLength != null ||
        _item.aperture != null ||
        _item.shutterSpeed != null ||
        _item.iso != null;
    final hasGps = _item.latitude != null && _item.longitude != null;
    final namedFaces =
        _item.faces.where((f) => f.personId != null).toList(growable: false);

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.58,
      minChildSize: 0.35,
      maxChildSize: 0.92,
      builder: (ctx, scrollCtrl) => Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 12, 10),
            child: Row(
              children: [
                Icon(Icons.info_outline, size: 18, color: p.accent),
                const SizedBox(width: 8),
                Text(
                  'Info',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView(
              controller: scrollCtrl,
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
              children: [
                if (widget.canEdit) ...[
                  TextField(
                    controller: _titleCtrl,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      labelText: 'Title',
                      hintText: 'Add a title...',
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _descCtrl,
                    minLines: 2,
                    maxLines: 3,
                    onChanged: (_) => setState(() {}),
                    decoration: const InputDecoration(
                      labelText: 'Description',
                      hintText: 'Add a description...',
                      isDense: true,
                    ),
                  ),
                  if (_hasMetaChanges) ...[
                    const SizedBox(height: 10),
                    FilledButton(
                      onPressed: _savingMeta ? null : _saveMetadata,
                      child: Text(_savingMeta ? 'Saving...' : 'Save Changes'),
                    ),
                  ],
                  const SizedBox(height: 20),
                ] else ...[
                  Text(
                    _item.title ?? _item.filename,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                  if (_item.description != null &&
                      _item.description!.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      _item.description!,
                      style: TextStyle(fontSize: 13, color: p.contentSecondary),
                    ),
                  ],
                  const SizedBox(height: 18),
                ],

                _SectionTitle('DETAILS'),
                const SizedBox(height: 10),

                // Date & Time
                _DetailRow(
                  icon: Icons.calendar_today_outlined,
                  title: dateTitle,
                  subtitle: dateSub,
                ),
                const SizedBox(height: 14),

                // File & Resolution
                _DetailRow(
                  icon: _item.isVideo
                      ? Icons.videocam_outlined
                      : Icons.image_outlined,
                  title: _item.filename,
                  subtitle: [
                    if (megapixels != null) '$megapixels MP',
                    if (_item.width != null && _item.height != null)
                      '${_item.width} × ${_item.height}',
                    if (duration.isNotEmpty) duration,
                    _formatBytes(_item.sizeBytes),
                  ].join(' · '),
                  extra: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (widget.canToggle360) ...[
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            widget.onToggleSphere360();
                          },
                          icon: const Icon(Icons.explore_outlined, size: 16),
                          label: Text(
                            _item.isSphere360
                                ? 'Unmark 360° Sphere'
                                : 'Mark as 360° Sphere',
                          ),
                        ),
                      ],
                      if (_item.absolutePath != null &&
                          _item.absolutePath!.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: p.canvas,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: p.borderSubtle),
                          ),
                          child: Row(
                            children: [
                              Expanded(
                                child: Text(
                                  _item.absolutePath!,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontFamily: 'monospace',
                                    fontSize: 11,
                                    color: p.contentMuted,
                                  ),
                                ),
                              ),
                              IconButton(
                                visualDensity: VisualDensity.compact,
                                tooltip: 'Copy file path',
                                icon: const Icon(Icons.copy, size: 15),
                                onPressed: () =>
                                    _copyText(_item.absolutePath!, 'File path'),
                              ),
                              if (widget.onOpenInFolders != null)
                                IconButton(
                                  visualDensity: VisualDensity.compact,
                                  tooltip: 'Open in Folders',
                                  icon: const Icon(
                                    Icons.folder_open_outlined,
                                    size: 17,
                                  ),
                                  onPressed: () {
                                    Navigator.of(context).pop();
                                    widget.onOpenInFolders!();
                                  },
                                ),
                            ],
                          ),
                        ),
                      ] else if (widget.onOpenInFolders != null) ...[
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: () {
                            Navigator.of(context).pop();
                            widget.onOpenInFolders!();
                          },
                          icon: const Icon(Icons.folder_open_outlined, size: 16),
                          label: const Text('Open in Folders'),
                        ),
                      ],
                    ],
                  ),
                ),

                // Camera & Exposure
                if (hasCamera) ...[
                  const SizedBox(height: 16),
                  _DetailRow(
                    icon: Icons.camera_alt_outlined,
                    title: _item.cameraModel != null
                        ? '${_item.cameraMake ?? ''} ${_item.cameraModel!}'.trim()
                        : 'Camera Settings',
                    subtitle: _item.lensModel,
                    extra: Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: p.canvas,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: p.borderSubtle),
                        ),
                        child: Row(
                          children: [
                            _ExposureStat(
                              label: 'Focal',
                              value: _item.focalLength != null
                                  ? '${_item.focalLength!.toStringAsFixed(0)}mm'
                                  : '—',
                            ),
                            _ExposureStat(
                              label: 'Aperture',
                              value: _item.aperture != null
                                  ? 'f/${_item.aperture}'
                                  : '—',
                            ),
                            _ExposureStat(
                              label: 'Shutter',
                              value: _item.shutterSpeed ?? '—',
                            ),
                            _ExposureStat(
                              label: 'ISO',
                              value: _item.iso != null ? '${_item.iso}' : '—',
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],

                // GPS Location
                if (hasGps || _item.locationName != null) ...[
                  const SizedBox(height: 16),
                  _DetailRow(
                    icon: Icons.location_on_outlined,
                    title: _item.locationName ??
                        (_item.locationCity != null
                            ? '${_item.locationCity}, ${_item.locationCountry ?? ''}'
                            : 'Location (GPS)'),
                    subtitle: hasGps
                        ? '${_item.latitude!.toStringAsFixed(5)}, ${_item.longitude!.toStringAsFixed(5)}'
                        : null,
                    onTap: (_item.locationCity != null &&
                            _item.locationCountry != null)
                        ? () {
                            final nav = Navigator.of(context);
                            nav.pop();
                            nav.push(
                              MaterialPageRoute<void>(
                                builder: (_) => MediaCollectionScreen(
                                  title: _item.locationName ?? _item.locationCity!,
                                  locationCity: _item.locationCity,
                                  locationCountry: _item.locationCountry,
                                ),
                              ),
                            );
                          }
                        : null,
                  ),
                  if (hasGps) ...[
                    const SizedBox(height: 12),
                    OsmMiniMap(
                      latitude: _item.latitude!,
                      longitude: _item.longitude!,
                    ),
                  ],
                ],

                // People
                if (namedFaces.isNotEmpty || widget.canEdit) ...[
                  const SizedBox(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const _SectionTitle('PEOPLE'),
                      if (widget.canEdit)
                        TextButton.icon(
                          onPressed: _toggleAddPerson,
                          icon: Icon(
                            _addingPerson
                                ? Icons.close
                                : Icons.person_add_alt_1_outlined,
                            size: 15,
                          ),
                          label: Text(_addingPerson ? 'Close' : 'Add'),
                        ),
                    ],
                  ),
                  if (_addingPerson) ...[
                    const SizedBox(height: 6),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: p.canvas,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _personCtrl,
                                  onChanged: (_) => setState(() {}),
                                  decoration: const InputDecoration(
                                    hintText: 'Type name or pick below...',
                                    isDense: true,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              IconButton.filled(
                                onPressed: (_personCtrl.text.trim().isEmpty ||
                                        _personBusy)
                                    ? null
                                    : () {
                                        final trimmed = _personCtrl.text.trim();
                                        PersonSummaryRecord? match;
                                        for (final cand in _peopleOptions) {
                                          if (cand.name?.toLowerCase() ==
                                              trimmed.toLowerCase()) {
                                            match = cand;
                                            break;
                                          }
                                        }
                                        if (match != null) {
                                          _assignPerson(personId: match.id);
                                        } else {
                                          _assignPerson(newPersonName: trimmed);
                                        }
                                      },
                                icon: const Icon(Icons.add, size: 18),
                              ),
                            ],
                          ),
                          if (_peopleOptions.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: _peopleOptions
                                  .where((person) {
                                    final alreadyTagged = _item.faces.any(
                                      (f) => f.personId == person.id,
                                    );
                                    if (alreadyTagged) return false;
                                    final q = _personCtrl.text.trim().toLowerCase();
                                    return q.isEmpty ||
                                        (person.name ?? '')
                                            .toLowerCase()
                                            .contains(q);
                                  })
                                  .take(10)
                                  .map(
                                    (person) => ActionChip(
                                      label: Text(person.name ?? 'Unnamed'),
                                      onPressed: _personBusy
                                          ? null
                                          : () => _assignPerson(
                                                personId: person.id,
                                              ),
                                    ),
                                  )
                                  .toList(),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  if (namedFaces.isEmpty && !_addingPerson)
                    Text(
                      'No people tagged in this media yet.',
                      style: TextStyle(fontSize: 12, color: p.contentMuted),
                    )
                  else
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: namedFaces.map((face) {
                        final label = face.personName ?? 'Unnamed';
                        return _RemovableInfoChip(
                          avatar: CircleAvatar(
                            radius: 11,
                            backgroundColor: p.muted,
                            backgroundImage: CachedNetworkImageProvider(
                              api.buildPersonAvatarUrl(face.personId!),
                              cacheKey:
                                  api.buildPersonAvatarCacheKey(face.personId!),
                              headers: api.authHeaders,
                            ),
                          ),
                          label: label,
                          onTap: () {
                            final nav = Navigator.of(context);
                            nav.pop();
                            nav.push(
                              MaterialPageRoute<void>(
                                builder: (_) => MediaCollectionScreen(
                                  title: label,
                                  personId: face.personId,
                                ),
                              ),
                            );
                          },
                          onRemove: widget.canEdit && !_personBusy
                              ? () {
                                  if (face.detectionSource == 'ml') {
                                    _promptFaceRemoval(face);
                                  } else {
                                    _removeFace(face.id);
                                  }
                                }
                              : null,
                        );
                      }).toList(),
                    ),
                ],

                // Tags
                if (_item.tags.isNotEmpty || widget.canEdit) ...[
                  const SizedBox(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const _SectionTitle('TAGS'),
                      if (widget.canEdit)
                        TextButton.icon(
                          onPressed: _toggleAddTag,
                          icon: Icon(
                            _addingTag ? Icons.close : Icons.add,
                            size: 15,
                          ),
                          label: Text(_addingTag ? 'Close' : 'Add'),
                        ),
                    ],
                  ),
                  if (_addingTag) ...[
                    const SizedBox(height: 6),
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: p.canvas,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: p.borderDefault),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: TextField(
                                  controller: _tagCtrl,
                                  onChanged: (_) => setState(() {}),
                                  decoration: const InputDecoration(
                                    hintText: 'Type tag name or pick below...',
                                    isDense: true,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              IconButton.filled(
                                onPressed:
                                    (_tagCtrl.text.trim().isEmpty || _tagBusy)
                                        ? null
                                        : () => _assignTag(
                                              newTagName: _tagCtrl.text.trim(),
                                            ),
                                icon: const Icon(Icons.add, size: 18),
                              ),
                            ],
                          ),
                          if (_suggestedTags.isNotEmpty ||
                              _tagOptions.isNotEmpty) ...[
                            Builder(
                              builder: (ctx) {
                                final q = _tagCtrl.text.trim().toLowerCase();
                                final existingIds =
                                    _item.tags.map((t) => t.id).toSet();
                                final existingNames = _item.tags
                                    .map((t) => t.name.trim().toLowerCase())
                                    .toSet();
                                final visibleSuggested = _suggestedTags
                                    .where((t) {
                                      if (existingIds.contains(t.id)) {
                                        return false;
                                      }
                                      if (existingNames.contains(
                                        t.name.trim().toLowerCase(),
                                      )) {
                                        return false;
                                      }
                                      return q.isEmpty ||
                                          t.name.toLowerCase().contains(q);
                                    })
                                    .take(10)
                                    .toList();
                                final suggestedIds =
                                    visibleSuggested.map((t) => t.id).toSet();
                                final visiblePopular = _tagOptions
                                    .where((t) {
                                      if (existingIds.contains(t.id) ||
                                          suggestedIds.contains(t.id)) {
                                        return false;
                                      }
                                      return q.isEmpty ||
                                          t.name.toLowerCase().contains(q);
                                    })
                                    .take(visibleSuggested.isNotEmpty ? 8 : 12)
                                    .toList();

                                if (visibleSuggested.isEmpty &&
                                    visiblePopular.isEmpty) {
                                  return const SizedBox.shrink();
                                }

                                return Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (visibleSuggested.isNotEmpty) ...[
                                      const SizedBox(height: 8),
                                      Row(
                                        children: [
                                          Icon(
                                            Icons.auto_awesome_outlined,
                                            size: 13,
                                            color: p.accent,
                                          ),
                                          const SizedBox(width: 4),
                                          Text(
                                            'SUGGESTED FOR THIS PHOTO',
                                            style: TextStyle(
                                              fontSize: 10,
                                              fontWeight: FontWeight.w700,
                                              letterSpacing: 0.6,
                                              color: p.accent,
                                            ),
                                          ),
                                        ],
                                      ),
                                      const SizedBox(height: 6),
                                      Wrap(
                                        spacing: 6,
                                        runSpacing: 6,
                                        children: visibleSuggested
                                            .map(
                                              (t) => ActionChip(
                                                backgroundColor: p.accent
                                                    .withValues(alpha: 0.12),
                                                side: BorderSide(
                                                  color: p.accent
                                                      .withValues(alpha: 0.35),
                                                ),
                                                label: Text(
                                                  '#${t.name}',
                                                  style: TextStyle(
                                                    color: p.accent,
                                                    fontWeight: FontWeight.w600,
                                                  ),
                                                ),
                                                onPressed: _tagBusy
                                                    ? null
                                                    : () => _assignTag(
                                                          tagId: t.id,
                                                        ),
                                              ),
                                            )
                                            .toList(),
                                      ),
                                    ],
                                    if (visiblePopular.isNotEmpty) ...[
                                      const SizedBox(height: 8),
                                      if (visibleSuggested.isNotEmpty) ...[
                                        Text(
                                          q.isNotEmpty
                                              ? 'MATCHING IN SPACE'
                                              : 'POPULAR IN SPACE',
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                            letterSpacing: 0.6,
                                            color: p.contentSubtle,
                                          ),
                                        ),
                                        const SizedBox(height: 6),
                                      ],
                                      Wrap(
                                        spacing: 6,
                                        runSpacing: 6,
                                        children: visiblePopular
                                            .map(
                                              (t) => ActionChip(
                                                label: Text('#${t.name}'),
                                                onPressed: _tagBusy
                                                    ? null
                                                    : () => _assignTag(
                                                          tagId: t.id,
                                                        ),
                                              ),
                                            )
                                            .toList(),
                                      ),
                                    ],
                                  ],
                                );
                              },
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 8),
                  if (_item.tags.isEmpty && !_addingTag)
                    Text(
                      'No tags added yet.',
                      style: TextStyle(fontSize: 12, color: p.contentMuted),
                    )
                  else
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: _item.tags.map((tag) {
                        return _RemovableInfoChip(
                          avatar: Icon(Icons.tag, size: 14, color: p.accent),
                          label: '#${tag.name}',
                          onTap: () {
                            final nav = Navigator.of(context);
                            nav.pop();
                            nav.push(
                              MaterialPageRoute<void>(
                                builder: (_) => MediaCollectionScreen(
                                  title: '#${tag.name}',
                                  tagId: tag.id,
                                ),
                              ),
                            );
                          },
                          onRemove: widget.canEdit && !_tagBusy
                              ? () => _removeTag(tag.id)
                              : null,
                        );
                      }).toList(),
                    ),
                ],

                // OCR Text
                if (_item.ocrText != null &&
                    _item.ocrText!.trim().isNotEmpty) ...[
                  const SizedBox(height: 20),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const _SectionTitle('DETECTED TEXT (OCR)'),
                      TextButton.icon(
                        onPressed: () =>
                            _copyText(_item.ocrText!, 'Detected text'),
                        icon: const Icon(Icons.copy, size: 14),
                        label: const Text('Copy'),
                      ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: p.canvas,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: p.borderDefault),
                    ),
                    child: SelectableText(
                      _item.ocrText!,
                      style: TextStyle(
                        fontSize: 12,
                        color: p.contentSecondary,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Text(
      text,
      style: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w700,
        letterSpacing: 0.7,
        color: p.contentSubtle,
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({
    required this.icon,
    required this.title,
    this.subtitle,
    this.extra,
    this.onTap,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? extra;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final row = Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: p.muted,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, size: 18, color: p.contentSecondary),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: onTap != null ? p.accent : p.contentPrimary,
                ),
              ),
              if (subtitle != null && subtitle!.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  subtitle!,
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
              ],
              ?extra,
            ],
          ),
        ),
      ],
    );

    if (onTap == null) return row;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: row,
      ),
    );
  }
}

class _ExposureStat extends StatelessWidget {
  const _ExposureStat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Expanded(
      child: Column(
        children: [
          Text(
            label,
            style: TextStyle(fontSize: 10, color: p.contentSubtle),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              fontFamily: 'monospace',
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: p.contentPrimary,
            ),
          ),
        ],
      ),
    );
  }
}

class _RemovableInfoChip extends StatelessWidget {
  const _RemovableInfoChip({
    required this.avatar,
    required this.label,
    required this.onTap,
    this.onRemove,
  });

  final Widget avatar;
  final String label;
  final VoidCallback onTap;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      decoration: BoxDecoration(
        color: p.accent.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: p.accent.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(999),
            onTap: onTap,
            child: Padding(
              padding: EdgeInsets.fromLTRB(8, 5, onRemove != null ? 4 : 10, 5),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  avatar,
                  const SizedBox(width: 6),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 140),
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: p.accent,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (onRemove != null)
            InkWell(
              borderRadius: BorderRadius.circular(999),
              onTap: onRemove,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(2, 5, 8, 5),
                child: Icon(
                  Icons.close,
                  size: 14,
                  color: p.accent.withValues(alpha: 0.85),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
