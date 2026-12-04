import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/models/library_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../timeline/timeline_provider.dart';

Future<void> showManualUploadSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (ctx) => const _ManualUploadSheet(),
  );
}

class _ManualUploadSheet extends ConsumerStatefulWidget {
  const _ManualUploadSheet();

  @override
  ConsumerState<_ManualUploadSheet> createState() => _ManualUploadSheetState();
}

class _ManualUploadSheetState extends ConsumerState<_ManualUploadSheet> {
  List<LibraryRecord> _libraries = const [];
  String? _selectedLibraryId;
  bool _loading = true;
  bool _picking = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_loadLibraries);
  }

  Future<void> _loadLibraries() async {
    try {
      final libs = await ref.read(apiClientProvider).listLibraries();
      if (!mounted) return;
      setState(() {
        _libraries = libs;
        _selectedLibraryId = libs.firstOrNull?.id;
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

  Future<void> _pickAndQueue() async {
    final libraryId = _selectedLibraryId;
    if (libraryId == null || _picking) return;

    setState(() => _picking = true);
    try {
      final picker = ImagePicker();
      final media = await picker.pickMultipleMedia();
      if (media.isEmpty || !mounted) return;

      final files = media
          .map((f) => (path: f.path, assetId: null, name: f.name))
          .toList();

      Navigator.of(context).pop();
      await ref.read(uploadQueueProvider.notifier).enqueueFiles(
            libraryId: libraryId,
            files: files,
          );
      await ref.read(timelineProvider.notifier).loadInitial(silent: true);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Upload to Library',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
            ),
            const SizedBox(height: 6),
            Text(
              'Selected files are queued locally with SHA-256 tracking and uploaded to your active Space.',
              style: TextStyle(fontSize: 12, color: p.contentMuted),
            ),
            const SizedBox(height: 16),
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(20),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (_libraries.isEmpty)
              Text(
                'No libraries available in this Space.',
                style: TextStyle(color: p.contentMuted),
              )
            else ...[
              DropdownButtonFormField<String>(
                initialValue: _selectedLibraryId,
                decoration: const InputDecoration(
                  labelText: 'Destination Library',
                ),
                items: _libraries
                    .map(
                      (lib) => DropdownMenuItem(
                        value: lib.id,
                        child: Text(lib.name),
                      ),
                    )
                    .toList(),
                onChanged: (val) => setState(() => _selectedLibraryId = val),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                Text(_error!, style: TextStyle(color: p.danger, fontSize: 12)),
              ],
              const SizedBox(height: 16),
              FilledButton.icon(
                onPressed: _picking ? null : _pickAndQueue,
                icon: const Icon(Icons.add_photo_alternate_outlined),
                label: Text(_picking ? 'Opening Picker...' : 'Choose Photos / Videos'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
