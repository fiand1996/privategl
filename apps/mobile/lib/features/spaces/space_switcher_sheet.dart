import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/app_tokens.dart';
import 'space_provider.dart';
import 'spaces_management_screen.dart';

Future<void> showSpaceSwitcherSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (ctx) => const _SpaceSwitcherSheet(),
  );
}

class _SpaceSwitcherSheet extends ConsumerWidget {
  const _SpaceSwitcherSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final spaceState = ref.watch(spaceProvider);

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Spaces',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                    color: p.contentPrimary,
                  ),
            ),
            const SizedBox(height: 12),
            if (spaceState.loading && spaceState.spaces.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            else
              ...spaceState.spaces.map((space) {
                final active = space.id == spaceState.activeSpace?.id;
                return ListTile(
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                  selected: active,
                  selectedTileColor: p.accent.withValues(alpha: 0.14),
                  leading: Icon(
                    Icons.workspaces_outline,
                    color: active ? p.accent : p.contentMuted,
                  ),
                  title: Text(
                    space.name,
                    style: TextStyle(
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      color: p.contentPrimary,
                    ),
                  ),
                  subtitle: Text(
                    '${space.role.value.toUpperCase()} · ${space.libraryCount} libraries',
                    style: TextStyle(fontSize: 12, color: p.contentMuted),
                  ),
                  trailing: active
                      ? Icon(Icons.check_circle, color: p.accent)
                      : null,
                  onTap: () async {
                    await ref.read(spaceProvider.notifier).selectSpace(space);
                    if (context.mounted) Navigator.of(context).pop();
                  },
                );
              }),
            const Divider(height: 16),
            ListTile(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
              leading: Icon(Icons.tune_outlined, color: p.accent),
              title: const Text('Manage Spaces'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                final navigator = Navigator.of(context);
                navigator.pop();
                navigator.push(
                  MaterialPageRoute<void>(
                    builder: (_) => const SpacesManagementScreen(),
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}
