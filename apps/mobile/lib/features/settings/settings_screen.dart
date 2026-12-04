import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/enums.dart';
import '../../core/providers.dart';
import '../../core/storage/local_database.dart';
import '../../core/theme/app_tokens.dart';
import '../auth/auth_provider.dart';
import '../collections/media_collection_screen.dart';
import '../libraries/libraries_screen.dart';
import '../spaces/space_provider.dart';
import '../spaces/space_switcher_sheet.dart';
import '../spaces/spaces_management_screen.dart';

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final spaceState = ref.watch(spaceProvider);
    final uploadState = ref.watch(uploadQueueProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: p.accent.withValues(alpha: 0.16),
                child: Icon(Icons.person_outline, color: p.accent),
              ),
              title: Text(
                auth.user?.username ?? 'Connected User',
                style: TextStyle(
                  fontWeight: FontWeight.w700,
                  color: p.contentPrimary,
                ),
              ),
              subtitle: Text(
                auth.usingApiKey
                    ? 'Authenticated via API Key'
                    : (auth.user?.role.value.toUpperCase() ?? 'Session active'),
                style: TextStyle(fontSize: 12, color: p.contentMuted),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: Icon(Icons.dns_outlined, color: p.accent),
                  title: const Text('Server'),
                  subtitle: Text(auth.serverUrl ?? 'Not set'),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: Icon(Icons.workspaces_outline, color: p.accent),
                  title: const Text('Active Space'),
                  subtitle: Text(spaceState.activeSpace?.name ?? 'None'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => showSpaceSwitcherSheet(context),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: Icon(Icons.layers_outlined, color: p.accent),
                  title: const Text('Manage Spaces'),
                  subtitle: Text('${spaceState.spaces.length} accessible'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const SpacesManagementScreen(),
                      ),
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: Icon(Icons.storage_outlined, color: p.accent),
                  title: const Text('Libraries & Scanning'),
                  subtitle: const Text('View libraries and trigger scans'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const LibrariesScreen(),
                      ),
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: Icon(Icons.devices_outlined, color: p.contentMuted),
                  title: const Text('Device ID'),
                  subtitle: Text(
                    auth.deviceId,
                    style: const TextStyle(fontFamily: 'monospace', fontSize: 11),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: Icon(Icons.archive_outlined, color: p.warning),
                  title: const Text('Archive'),
                  subtitle: const Text('Photos & videos hidden from main feed'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const MediaCollectionScreen(
                          title: 'Archive',
                          view: MediaTimelineView.archive,
                          emptyTitle: 'Archive is empty',
                          emptySubtitle:
                              'Archived items are hidden from your main Photos feed',
                          emptyIcon: Icons.archive_outlined,
                        ),
                      ),
                    );
                  },
                ),
                const Divider(height: 1),
                ListTile(
                  leading: Icon(Icons.delete_outline, color: p.danger),
                  title: const Text('Trash'),
                  subtitle: const Text('Restore or permanently delete items'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () {
                    Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const MediaCollectionScreen(
                          title: 'Trash',
                          view: MediaTimelineView.trash,
                          emptyTitle: 'Trash is empty',
                          emptySubtitle:
                              'Deleted photos and videos appear here',
                          emptyIcon: Icons.delete_outline,
                        ),
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Upload Queue (${uploadState.jobs.length})',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: p.contentSubtle,
                ),
              ),
              if (uploadState.jobs.any((j) => j.status == UploadJobStatus.completed))
                TextButton(
                  onPressed: () =>
                      ref.read(uploadQueueProvider.notifier).clearCompleted(),
                  child: const Text('Clear Completed'),
                ),
            ],
          ),
          if (uploadState.jobs.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  'No queued or recent uploads.',
                  style: TextStyle(color: p.contentMuted, fontSize: 13),
                ),
              ),
            )
          else
            Card(
              child: Column(
                children: uploadState.jobs.take(20).map((job) {
                  final statusColor = switch (job.status) {
                    UploadJobStatus.completed => p.success,
                    UploadJobStatus.failed => p.danger,
                    UploadJobStatus.uploading => p.accent,
                    UploadJobStatus.pending => p.warning,
                  };
                  return ListTile(
                    dense: true,
                    title: Text(
                      job.filename,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: Text(
                      job.errorMessage ?? job.status.value.toUpperCase(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11, color: statusColor),
                    ),
                    trailing: job.status == UploadJobStatus.uploading
                        ? SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              value: uploadState.activeProgress > 0
                                  ? uploadState.activeProgress
                                  : null,
                            ),
                          )
                        : null,
                  );
                }).toList(),
              ),
            ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            onPressed: () async {
              await ref.read(authProvider.notifier).logout();
              if (context.mounted) Navigator.of(context).pop();
            },
            icon: Icon(Icons.logout, color: p.danger),
            label: Text('Sign Out', style: TextStyle(color: p.danger)),
          ),
        ],
      ),
    );
  }
}
