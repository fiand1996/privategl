import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/models/space_models.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import 'space_provider.dart';

class SpacesManagementScreen extends ConsumerStatefulWidget {
  const SpacesManagementScreen({super.key});

  @override
  ConsumerState<SpacesManagementScreen> createState() =>
      _SpacesManagementScreenState();
}

class _SpacesManagementScreenState
    extends ConsumerState<SpacesManagementScreen> {
  Future<void> _showSpaceEditor({SpaceRecord? existing}) async {
    final nameCtrl = TextEditingController(text: existing?.name ?? '');
    final descCtrl = TextEditingController(text: existing?.description ?? '');
    var preset = existing?.mlConfig.preset ?? SpaceMlPreset.photography;
    if (preset == SpaceMlPreset.custom) {
      preset = SpaceMlPreset.photography;
    }

    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(existing == null ? 'Create Space' : 'Edit Space'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Space Name'),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: descCtrl,
                  maxLines: 2,
                  decoration: const InputDecoration(
                    labelText: 'Description (optional)',
                  ),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<SpaceMlPreset>(
                  initialValue: preset,
                  decoration: const InputDecoration(labelText: 'ML Profile'),
                  items: const [
                    DropdownMenuItem(
                      value: SpaceMlPreset.off,
                      child: Text('Off'),
                    ),
                    DropdownMenuItem(
                      value: SpaceMlPreset.photography,
                      child: Text('Photography'),
                    ),
                    DropdownMenuItem(
                      value: SpaceMlPreset.documents,
                      child: Text('Documents'),
                    ),
                    DropdownMenuItem(
                      value: SpaceMlPreset.illustration,
                      child: Text('Illustration'),
                    ),
                  ],
                  onChanged: (v) {
                    if (v != null) setDialogState(() => preset = v);
                  },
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
              child: Text(existing == null ? 'Create' : 'Save'),
            ),
          ],
        ),
      ),
    );

    final name = nameCtrl.text.trim();
    final desc = descCtrl.text.trim();
    nameCtrl.dispose();
    descCtrl.dispose();

    if (saved != true || !mounted || name.isEmpty) return;

    try {
      final api = ref.read(apiClientProvider);
      if (existing == null) {
        await api.createSpace(
          name: name,
          description: desc.isEmpty ? null : desc,
          mlPreset: preset,
        );
      } else {
        await api.updateSpace(
          existing.id,
          name: name,
          description: desc,
          mlPreset: preset,
        );
      }
      await ref.read(spaceProvider.notifier).loadSpaces();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              existing == null ? 'Space "$name" created' : 'Space updated',
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final spaceState = ref.watch(spaceProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Spaces'),
        actions: [
          IconButton(
            tooltip: 'Create Space',
            icon: const Icon(Icons.add),
            onPressed: () => _showSpaceEditor(),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.read(spaceProvider.notifier).loadSpaces(),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (spaceState.loading && spaceState.spaces.isEmpty)
              const Padding(
                padding: EdgeInsets.all(32),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (spaceState.spaces.isEmpty)
              Center(
                child: Padding(
                  padding: const EdgeInsets.all(32),
                  child: Text(
                    'No Spaces available',
                    style: TextStyle(color: p.contentMuted),
                  ),
                ),
              )
            else
              ...spaceState.spaces.map((space) {
                final isActive = space.id == spaceState.activeSpace?.id;
                final isOwner = space.role == SpaceRole.owner;
                return Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    leading: Icon(
                      Icons.workspaces_outline,
                      color: isActive ? p.accent : p.contentMuted,
                    ),
                    title: Row(
                      children: [
                        Flexible(
                          child: Text(
                            space.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              color: p.contentPrimary,
                            ),
                          ),
                        ),
                        if (isActive) ...[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: p.accent.withValues(alpha: 0.16),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              'Active',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                                color: p.accent,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                    subtitle: Text(
                      '${space.role.value.toUpperCase()} · ${space.libraryCount} libraries · ML: ${space.mlConfig.preset.value}',
                      style: TextStyle(fontSize: 12, color: p.contentMuted),
                    ),
                    trailing: isOwner
                        ? IconButton(
                            tooltip: 'Edit Space',
                            icon: const Icon(Icons.edit_outlined, size: 20),
                            onPressed: () => _showSpaceEditor(existing: space),
                          )
                        : null,
                    onTap: () =>
                        ref.read(spaceProvider.notifier).selectSpace(space),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }
}
