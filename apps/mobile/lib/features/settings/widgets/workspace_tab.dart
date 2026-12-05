import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../../common/widgets/ml_status_card.dart';
import '../../../core/config/app_version.dart';
import '../../../core/models/auth_models.dart';
import '../../../core/models/enums.dart';
import '../../../core/providers.dart';
import '../../../core/storage/local_database.dart';
import '../../../core/theme/app_tokens.dart';
import '../../auth/auth_provider.dart';
import '../../collections/media_collection_screen.dart';
import '../../libraries/libraries_screen.dart';
import '../../spaces/space_provider.dart';
import '../../spaces/space_switcher_sheet.dart';
import '../../spaces/spaces_management_screen.dart';
import '../../version/version_provider.dart';

class WorkspaceTab extends ConsumerWidget {
  const WorkspaceTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final p = context.palette;
    final auth = ref.watch(authProvider);
    final versionState = ref.watch(appVersionProvider);
    final spaceState = ref.watch(spaceProvider);
    final uploadState = ref.watch(uploadQueueProvider);

    final compatBadge = switch (versionState.compatibility) {
      CompatibilityLevel.compatible => (
          label: 'Compatible',
          color: p.success,
        ),
      CompatibilityLevel.mobileUpdateRecommended => (
          label: 'Update advised',
          color: p.info,
        ),
      CompatibilityLevel.mobileUpdateRequired => (
          label: 'Update required',
          color: p.danger,
        ),
      CompatibilityLevel.serverTooOld => (
          label: 'Server outdated',
          color: p.warning,
        ),
      CompatibilityLevel.unknown => null,
    };

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Column(
            children: [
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
            ],
          ),
        ),
        const SizedBox(height: 12),
        const MlStatusCard(),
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
                        emptySubtitle: 'Deleted photos and videos appear here',
                        emptyIcon: Icons.delete_outline,
                      ),
                    ),
                  );
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Card(
          child: Column(
            children: [
              ListTile(
                leading: Icon(Icons.dns_outlined, color: p.accent),
                title: const Text('Server'),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      auth.serverVersion != null &&
                              auth.serverVersion!.isNotEmpty
                          ? '${auth.serverUrl ?? 'Not set'} · v${normalizeSemverString(auth.serverVersion!)}'
                          : (auth.serverUrl ?? 'Not set'),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (compatBadge != null) ...[
                      const SizedBox(height: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: compatBadge.color.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          compatBadge.label,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w700,
                            color: compatBadge.color,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: Icon(Icons.phone_android_outlined, color: p.accent),
                title: Text(
                  'Mobile App · v${versionState.appVersion} (${versionState.buildNumber})',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                subtitle: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      versionState.checkingUpdate
                          ? 'Checking GitHub releases...'
                          : versionState.hasMobileUpdate
                              ? 'New version v${versionState.latestRelease!.version} available'
                              : versionState.lastCheckedAt != null
                                  ? 'Up to date'
                                  : 'Tap Check to look for Mobile updates',
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: versionState.hasMobileUpdate
                          ? TextStyle(
                              color: p.info,
                              fontWeight: FontWeight.w600,
                            )
                          : null,
                    ),
                    const SizedBox(height: 6),
                    if (versionState.checkingUpdate)
                      const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else if (versionState.hasMobileUpdate)
                      FilledButton.tonal(
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () {
                          final url =
                              versionState.latestRelease!.apkDownloadUrl ??
                                  versionState.latestRelease!.releaseUrl;
                          openExternalReleaseUrl(context, url);
                        },
                        child: const Text('Download'),
                      )
                    else
                      OutlinedButton(
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 6,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () => ref
                            .read(appVersionProvider.notifier)
                            .checkForUpdates(forceRefresh: true),
                        child: const Text('Check'),
                      ),
                  ],
                ),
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
            if (uploadState.jobs.any(
              (j) => j.status == UploadJobStatus.completed,
            ))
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
      ],
    );
  }
}
