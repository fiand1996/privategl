import 'package:material_ui/material_ui.dart';
import '../../../core/models/folder_models.dart';
import '../../../core/models/library_models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';

enum FolderDestinationMode { move, copy }

class FolderDestinationOutcome {
  const FolderDestinationOutcome({
    this.moveResult,
    this.copyResult,
  });

  final MoveEntriesResult? moveResult;
  final CopyEntriesResult? copyResult;
}

/// Interactive destination folder picker sheet for Owner-only batch Move/Copy
/// operations on folders and/or media files.
Future<FolderDestinationOutcome?> showFolderDestinationSheet(
  BuildContext context,
  PrivateGlApiClient api, {
  required FolderDestinationMode mode,
  required String sourceLibraryId,
  required String currentPath,
  List<String> folderPaths = const [],
  List<String> mediaIds = const [],
  VoidCallback? onFolderCreated,
}) {
  return showModalBottomSheet<FolderDestinationOutcome>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (ctx) => _FolderDestinationSheet(
      api: api,
      mode: mode,
      sourceLibraryId: sourceLibraryId,
      currentPath: currentPath,
      folderPaths: folderPaths,
      mediaIds: mediaIds,
      onFolderCreated: onFolderCreated,
    ),
  );
}

class _FolderDestinationSheet extends StatefulWidget {
  const _FolderDestinationSheet({
    required this.api,
    required this.mode,
    required this.sourceLibraryId,
    required this.currentPath,
    required this.folderPaths,
    required this.mediaIds,
    this.onFolderCreated,
  });

  final PrivateGlApiClient api;
  final FolderDestinationMode mode;
  final String sourceLibraryId;
  final String currentPath;
  final List<String> folderPaths;
  final List<String> mediaIds;
  final VoidCallback? onFolderCreated;

  @override
  State<_FolderDestinationSheet> createState() =>
      _FolderDestinationSheetState();
}

class _FolderDestinationSheetState extends State<_FolderDestinationSheet> {
  List<LibraryRecord> _libraries = const [];
  String? _targetLibraryId;
  String _targetPath = '';
  List<FolderBreadcrumb> _breadcrumbs = const [];
  List<FolderEntryRecord> _folders = const [];
  bool _loading = true;
  bool _submitting = false;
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
      final libId = widget.sourceLibraryId.isNotEmpty
          ? widget.sourceLibraryId
          : libs.firstOrNull?.id;
      setState(() {
        _libraries = libs;
        _targetLibraryId = libId;
        _targetPath = libId == widget.sourceLibraryId ? widget.currentPath : '';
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
      final created = await widget.api.createFolder(
        libraryId: libId,
        parentPath: _targetPath,
        name: name,
      );
      widget.onFolderCreated?.call();
      await _loadTarget(libId, created.path);
    } catch (e) {
      if (!mounted) return;
      setState(() => _error = e.toString());
    }
  }

  bool _isSameOrInsideSelectedSource(String candidatePath) {
    if (_targetLibraryId != widget.sourceLibraryId) return false;
    return widget.folderPaths.any(
      (fp) => candidatePath == fp || candidatePath.startsWith('$fp/'),
    );
  }

  Future<void> _confirmAction() async {
    final libId = _targetLibraryId;
    if (libId == null || _submitting) return;
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      if (widget.mode == FolderDestinationMode.copy) {
        final res = await widget.api.copyFolderEntries(
          sourceLibraryId: widget.sourceLibraryId,
          folderPaths: widget.folderPaths,
          mediaIds: widget.mediaIds,
          targetLibraryId: libId,
          targetPath: _targetPath,
        );
        if (!mounted) return;
        Navigator.of(context).pop(FolderDestinationOutcome(copyResult: res));
      } else {
        final res = await widget.api.moveFolderEntries(
          sourceLibraryId: widget.sourceLibraryId,
          folderPaths: widget.folderPaths,
          mediaIds: widget.mediaIds,
          targetLibraryId: libId,
          targetPath: _targetPath,
        );
        if (!mounted) return;
        Navigator.of(context).pop(FolderDestinationOutcome(moveResult: res));
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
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
      return '$fCount folder${fCount == 1 ? '' : 's'}';
    }
    return '$mCount file${mCount == 1 ? '' : 's'}';
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final isCopy = widget.mode == FolderDestinationMode.copy;
    final sameDirectory = _targetLibraryId == widget.sourceLibraryId &&
        _targetPath == widget.currentPath;
    final insideSelectedSource = _isSameOrInsideSelectedSource(_targetPath);
    final actionDisabled = _submitting ||
        _targetLibraryId == null ||
        insideSelectedSource ||
        (!isCopy && sameDirectory);

    final statusHint = insideSelectedSource
        ? 'Cannot target a selected folder or its subfolder'
        : (!isCopy && sameDirectory)
            ? 'Already in this folder — choose another destination'
            : 'Destination: ${_targetPath.isEmpty ? 'Root' : _targetPath}';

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
                Icon(
                  isCopy
                      ? Icons.copy_outlined
                      : Icons.drive_file_move_outlined,
                  size: 20,
                  color: p.accent,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '${isCopy ? 'Copy' : 'Move'} ${_summaryNoun()}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'New Folder Here',
                  icon: const Icon(Icons.create_new_folder_outlined),
                  onPressed: _submitting || _targetLibraryId == null
                      ? null
                      : _createSubfolder,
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
                    onSelected:
                        _submitting ? null : (_) => _loadTarget(lib.id, ''),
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
                          onPressed:
                              _targetPath.isEmpty || _targetLibraryId == null
                                  ? null
                                  : () => _loadTarget(_targetLibraryId!, ''),
                        ),
                        for (final crumb in _breadcrumbs)
                          if (crumb.path.isNotEmpty) ...[
                            const Padding(
                              padding: EdgeInsets.symmetric(horizontal: 4),
                              child: Icon(Icons.chevron_right, size: 16),
                            ),
                            ActionChip(
                              label: Text(crumb.name),
                              onPressed: crumb.path == _targetPath ||
                                      _targetLibraryId == null
                                  ? null
                                  : () => _loadTarget(
                                        _targetLibraryId!,
                                        crumb.path,
                                      ),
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
                          final isBlockedSource =
                              _isSameOrInsideSelectedSource(folder.path);
                          return ListTile(
                            enabled: !isBlockedSource && !_submitting,
                            leading: Icon(
                              Icons.folder_outlined,
                              color: isBlockedSource ? p.contentSubtle : p.accent,
                            ),
                            title: Text(
                              folder.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                            subtitle: Text(
                              isBlockedSource
                                  ? 'Selected'
                                  : '${folder.itemCount} item${folder.itemCount == 1 ? '' : 's'}',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: isBlockedSource ||
                                    _submitting ||
                                    _targetLibraryId == null
                                ? null
                                : () => _loadTarget(
                                      _targetLibraryId!,
                                      folder.path,
                                    ),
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
                    statusHint,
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
                  onPressed: actionDisabled ? null : _confirmAction,
                  child: _submitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text(isCopy ? 'Copy Here' : 'Move Here'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
