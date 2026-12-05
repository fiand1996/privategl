import 'package:material_ui/material_ui.dart';
import '../../../core/models/album_models.dart';
import '../../../core/network/api_client.dart';

class SmartAlbumPreset {
  const SmartAlbumPreset({
    required this.id,
    required this.label,
    required this.defaultName,
    required this.rule,
  });

  final String id;
  final String label;
  final String defaultName;
  final Map<String, dynamic> rule;
}

const List<SmartAlbumPreset> kSmartAlbumPresets = [
  SmartAlbumPreset(
    id: 'favorites',
    label: 'All Favorites',
    defaultName: 'Favorite Moments',
    rule: {'favoriteOnly': true},
  ),
  SmartAlbumPreset(
    id: 'ocr',
    label: 'Documents & Receipts (OCR)',
    defaultName: 'Documents & Text',
    rule: {'hasOcr': true},
  ),
  SmartAlbumPreset(
    id: 'videos',
    label: 'All Videos',
    defaultName: 'Video Clips',
    rule: {'mediaType': 'video'},
  ),
  SmartAlbumPreset(
    id: 'top-rated',
    label: '4+ Star Rated',
    defaultName: 'Top Rated Picks',
    rule: {'minRating': 4},
  ),
];

Future<AlbumRecord?> showCreateVirtualAlbumDialog(
  BuildContext context,
  PrivateGlApiClient api,
) async {
  final nameCtrl = TextEditingController();
  final descCtrl = TextEditingController();
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Create Virtual Album'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: nameCtrl,
            autofocus: true,
            decoration: const InputDecoration(labelText: 'Album Name'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: descCtrl,
            maxLines: 2,
            decoration: const InputDecoration(
              labelText: 'Description (optional)',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (nameCtrl.text.trim().isEmpty) return;
            Navigator.of(ctx).pop(true);
          },
          child: const Text('Create'),
        ),
      ],
    ),
  );
  final name = nameCtrl.text.trim();
  final desc = descCtrl.text.trim();
  nameCtrl.dispose();
  descCtrl.dispose();

  if (confirmed != true || name.isEmpty) return null;
  return api.createAlbum(name: name, description: desc);
}

Future<AlbumRecord?> showCreateSmartAlbumDialog(
  BuildContext context,
  PrivateGlApiClient api,
) async {
  var selectedPreset = kSmartAlbumPresets.first;
  final nameCtrl = TextEditingController(text: selectedPreset.defaultName);
  final descCtrl = TextEditingController();

  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setDialogState) => AlertDialog(
        title: const Text('New Smart Album'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<SmartAlbumPreset>(
                initialValue: selectedPreset,
                decoration: const InputDecoration(labelText: 'Rule Preset'),
                items: kSmartAlbumPresets
                    .map(
                      (p) => DropdownMenuItem(value: p, child: Text(p.label)),
                    )
                    .toList(),
                onChanged: (next) {
                  if (next == null) return;
                  final wasDefault = nameCtrl.text.trim().isEmpty ||
                      nameCtrl.text.trim() == selectedPreset.defaultName;
                  setDialogState(() {
                    selectedPreset = next;
                    if (wasDefault) nameCtrl.text = next.defaultName;
                  });
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Album Name'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: descCtrl,
                maxLines: 2,
                decoration: const InputDecoration(
                  labelText: 'Description (optional)',
                ),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              if (nameCtrl.text.trim().isEmpty) return;
              Navigator.of(ctx).pop(true);
            },
            child: const Text('Create'),
          ),
        ],
      ),
    ),
  );

  final name = nameCtrl.text.trim();
  final desc = descCtrl.text.trim();
  nameCtrl.dispose();
  descCtrl.dispose();

  if (confirmed != true || name.isEmpty) return null;
  return api.createAlbum(
    name: name,
    description: desc,
    smartQuery: selectedPreset.rule,
  );
}

Future<AlbumRecord?> showRenameAlbumDialog(
  BuildContext context,
  PrivateGlApiClient api,
  AlbumRecord album,
) async {
  final nameCtrl = TextEditingController(text: album.name);
  final descCtrl = TextEditingController(text: album.description ?? '');
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: const Text('Edit Album'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: nameCtrl,
            autofocus: true,
            decoration: const InputDecoration(labelText: 'Album Name'),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: descCtrl,
            maxLines: 2,
            decoration: const InputDecoration(
              labelText: 'Description (optional)',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (nameCtrl.text.trim().isEmpty) return;
            Navigator.of(ctx).pop(true);
          },
          child: const Text('Save'),
        ),
      ],
    ),
  );

  final name = nameCtrl.text.trim();
  final desc = descCtrl.text.trim();
  nameCtrl.dispose();
  descCtrl.dispose();

  if (confirmed != true || name.isEmpty) return null;
  return api.updateAlbum(album.id, name: name, description: desc);
}

Future<bool> showDeleteAlbumDialog(
  BuildContext context,
  PrivateGlApiClient api,
  AlbumRecord album,
) async {
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text('Delete "${album.name}"?'),
      content: const Text(
        'This only removes the album collection. Original photos and videos remain untouched.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(ctx).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(ctx).pop(true),
          child: const Text('Delete'),
        ),
      ],
    ),
  );
  if (confirmed != true) return false;
  await api.deleteAlbum(album.id);
  return true;
}
