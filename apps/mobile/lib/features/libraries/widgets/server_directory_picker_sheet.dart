import 'package:material_ui/material_ui.dart';

import '../../../core/models/library_models.dart';
import '../../../core/network/api_client.dart';
import '../../../core/theme/app_tokens.dart';

Future<String?> showServerDirectoryPickerSheet(
  BuildContext context,
  PrivateGlApiClient api, {
  String? initialPath,
}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (ctx) => _ServerDirectoryPickerSheet(
      api: api,
      initialPath: initialPath,
    ),
  );
}

class _ServerDirectoryPickerSheet extends StatefulWidget {
  const _ServerDirectoryPickerSheet({
    required this.api,
    this.initialPath,
  });

  final PrivateGlApiClient api;
  final String? initialPath;

  @override
  State<_ServerDirectoryPickerSheet> createState() =>
      _ServerDirectoryPickerSheetState();
}

class _ServerDirectoryPickerSheetState
    extends State<_ServerDirectoryPickerSheet> {
  final _filterCtrl = TextEditingController();
  BrowseFilesystemResponse? _data;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadInitial();
  }

  @override
  void dispose() {
    _filterCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadInitial() async {
    final initial = widget.initialPath?.trim();
    if (initial != null && initial.isNotEmpty) {
      try {
        final res = await widget.api.browseServerFilesystem(path: initial);
        if (!mounted) return;
        setState(() {
          _data = res;
          _loading = false;
          _error = null;
        });
        return;
      } catch (_) {
        // Fall back to server root if typed path doesn't exist yet.
      }
    }
    await _loadDir(null);
  }

  Future<void> _loadDir(String? path) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await widget.api.browseServerFilesystem(path: path);
      if (!mounted) return;
      setState(() {
        _data = res;
        _loading = false;
        _filterCtrl.clear();
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final data = _data;
    final currentPath = data?.currentPath ?? '';
    final parentPath = data?.parentPath;
    final shortcuts = data?.shortcuts ?? const <FilesystemShortcut>[];
    final breadcrumbs =
        data?.breadcrumbs ?? const <BrowseFilesystemBreadcrumb>[];
    final needle = _filterCtrl.text.trim().toLowerCase();
    final dirs = (data?.directories ?? const <FilesystemDirectoryEntry>[])
        .where((d) => needle.isEmpty || d.name.toLowerCase().contains(needle))
        .toList();

    return SafeArea(
      child: SizedBox(
        height: MediaQuery.of(context).size.height * 0.78,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Browse Server Directory',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: p.contentPrimary,
                ),
              ),
              const SizedBox(height: 10),
              if (shortcuts.isNotEmpty) ...[
                SizedBox(
                  height: 40,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: shortcuts.length,
                    separatorBuilder: (_, _) => const SizedBox(width: 6),
                    itemBuilder: (_, idx) {
                      final sc = shortcuts[idx];
                      final selected = sc.path == currentPath;
                      return ChoiceChip(
                        materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        label: Text(
                          sc.label,
                          style: const TextStyle(fontSize: 11),
                        ),
                        selected: selected,
                        onSelected: (_) => _loadDir(sc.path),
                        visualDensity: VisualDensity.compact,
                      );
                    },
                  ),
                ),
                const SizedBox(height: 10),
              ],
              Row(
                children: [
                  IconButton(
                    tooltip: 'Up one level',
                    onPressed:
                        parentPath != null && !_loading ? () => _loadDir(parentPath) : null,
                    icon: const Icon(Icons.arrow_upward_rounded, size: 20),
                  ),
                  Expanded(
                    child: Container(
                      height: 36,
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      decoration: BoxDecoration(
                        color: p.canvas,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: p.borderSubtle),
                      ),
                      child: breadcrumbs.isEmpty
                          ? Align(
                              alignment: Alignment.centerLeft,
                              child: Text(
                                currentPath.isEmpty ? 'Computer Drives' : currentPath,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 12,
                                  color: p.contentMuted,
                                ),
                              ),
                            )
                          : ListView.separated(
                              scrollDirection: Axis.horizontal,
                              itemCount: breadcrumbs.length,
                              separatorBuilder: (_, _) => Icon(
                                Icons.chevron_right,
                                size: 14,
                                color: p.contentSubtle,
                              ),
                              itemBuilder: (_, idx) {
                                final crumb = breadcrumbs[idx];
                                final isLast = idx == breadcrumbs.length - 1;
                                return Center(
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(6),
                                    onTap: () => _loadDir(crumb.path),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 4,
                                      ),
                                      child: Text(
                                        crumb.name,
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: isLast
                                              ? FontWeight.w700
                                              : FontWeight.w500,
                                          color: isLast
                                              ? p.contentPrimary
                                              : p.contentMuted,
                                        ),
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _filterCtrl,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  isDense: true,
                  prefixIcon: Icon(Icons.search, size: 18),
                  hintText: 'Filter subfolders...',
                  border: OutlineInputBorder(),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                Text(
                  _error!,
                  style: TextStyle(fontSize: 12, color: p.danger),
                ),
              ],
              const SizedBox(height: 10),
              Expanded(
                child: _loading
                    ? const Center(child: CircularProgressIndicator())
                    : dirs.isEmpty
                        ? Center(
                            child: Text(
                              needle.isNotEmpty
                                  ? 'No matching subdirectories found.'
                                  : 'No subdirectories inside this path.',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.contentMuted,
                              ),
                            ),
                          )
                        : ListView.separated(
                            itemCount: dirs.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (_, idx) {
                              final dir = dirs[idx];
                              return ListTile(
                                dense: true,
                                leading: Icon(
                                  Icons.folder_outlined,
                                  color: p.accent,
                                ),
                                title: Text(
                                  dir.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                trailing: Icon(
                                  Icons.chevron_right,
                                  size: 18,
                                  color: p.contentSubtle,
                                ),
                                onTap: () => _loadDir(dir.path),
                              );
                            },
                          ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: p.borderSubtle),
                ),
                child: Text(
                  currentPath.isEmpty ? 'Select a directory...' : currentPath,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontFamily: 'monospace',
                    fontSize: 11,
                    color: p.contentSecondary,
                  ),
                ),
              ),
              const SizedBox(height: 10),
              Wrap(
                alignment: WrapAlignment.end,
                spacing: 8,
                runSpacing: 8,
                children: [
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Cancel'),
                  ),
                  FilledButton.icon(
                    onPressed: currentPath.isEmpty || _loading
                        ? null
                        : () => Navigator.of(context).pop(currentPath),
                    icon: const Icon(Icons.check, size: 16),
                    label: const Text('Use This Directory'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
