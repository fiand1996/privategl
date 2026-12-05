import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../common/widgets/ml_status_card.dart';
import '../../core/models/enums.dart';
import '../../core/models/library_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../folders/folders_browser_screen.dart';
import '../spaces/space_provider.dart';

class LibrariesScreen extends ConsumerStatefulWidget {
  const LibrariesScreen({super.key});

  @override
  ConsumerState<LibrariesScreen> createState() => _LibrariesScreenState();
}

class _LibrariesScreenState extends ConsumerState<LibrariesScreen> {
  List<LibraryRecord> _libraries = const [];
  bool _loading = true;
  String? _error;
  final Set<String> _busyIds = {};
  StreamSubscription<SseEvent>? _sseSub;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.scanCompleted ||
          evt.event == SseEventType.scanFailed) {
        _load(silent: true);
      }
    });
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent || _libraries.isEmpty) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final list = await ref.read(apiClientProvider).listLibraries();
      if (!mounted) return;
      setState(() {
        _libraries = list;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent && _libraries.isNotEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
        return;
      }
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _triggerScan(LibraryRecord lib, ScanType scanType) async {
    setState(() => _busyIds.add(lib.id));
    try {
      await ref
          .read(apiClientProvider)
          .triggerLibraryScan(lib.id, scanType: scanType);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Started ${scanType.value} scan for "${lib.name}"',
            ),
          ),
        );
      }
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busyIds.remove(lib.id));
    }
  }

  Future<void> _toggleAutoScan(LibraryRecord lib, bool value) async {
    setState(() => _busyIds.add(lib.id));
    try {
      await ref.read(apiClientProvider).updateLibrary(lib.id, autoScan: value);
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _busyIds.remove(lib.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final activeSpace = ref.watch(spaceProvider).activeSpace;
    final isOwner = activeSpace?.role == SpaceRole.owner;
    final activeScans = ref.watch(sseProvider).activeScans;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          activeSpace != null ? '${activeSpace.name} Libraries' : 'Libraries',
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            icon: const Icon(Icons.refresh),
            onPressed: _load,
          ),
        ],
      ),
      body: _loading && _libraries.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : _error != null && _libraries.isEmpty
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!, style: TextStyle(color: p.danger)),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _load,
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                )
              : _libraries.isEmpty
                  ? Center(
                      child: Text(
                        'No libraries configured in this Space',
                        style: TextStyle(color: p.contentMuted),
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: () => _load(silent: true),
                      child: ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: _libraries.length + 1,
                        itemBuilder: (ctx, idx) {
                          if (idx == 0) {
                            return const Padding(
                              padding: EdgeInsets.only(bottom: 12),
                              child: MlStatusCard(),
                            );
                          }
                          final lib = _libraries[idx - 1];
                          final liveScan = activeScans[lib.id];
                          final isBusy = _busyIds.contains(lib.id);
                          final isScanning = (liveScan != null &&
                                  !liveScan.isFinished) ||
                              lib.scanStatus == ScanStatus.scanning;
                          final effectiveStatus =
                              (liveScan != null && !liveScan.isFinished)
                                  ? ScanStatus.scanning
                                  : lib.scanStatus;
                          final statusColor = switch (effectiveStatus) {
                            ScanStatus.scanning => p.accent,
                            ScanStatus.completed => p.success,
                            ScanStatus.failed => p.danger,
                            ScanStatus.idle => p.contentMuted,
                          };
                          return Card(
                            margin: const EdgeInsets.only(bottom: 12),
                            child: Padding(
                              padding: const EdgeInsets.all(14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Icon(
                                        Icons.storage_outlined,
                                        size: 20,
                                        color: p.accent,
                                      ),
                                      const SizedBox(width: 8),
                                      Expanded(
                                        child: Text(
                                          lib.name,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 15,
                                            fontWeight: FontWeight.w700,
                                            color: p.contentPrimary,
                                          ),
                                        ),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                          vertical: 3,
                                        ),
                                        decoration: BoxDecoration(
                                          color:
                                              statusColor.withValues(alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(999),
                                        ),
                                        child: Text(
                                          liveScan != null && !liveScan.isFinished
                                              ? 'SCANNING · ${liveScan.filesScanned}'
                                              : effectiveStatus.value
                                                  .toUpperCase(),
                                          style: TextStyle(
                                            fontSize: 10,
                                            fontWeight: FontWeight.w700,
                                            color: statusColor,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    lib.path,
                                    style: TextStyle(
                                      fontFamily: 'monospace',
                                      fontSize: 11,
                                      color: p.contentMuted,
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    '${lib.itemCount} items · ${lib.isEnabled ? 'Enabled' : 'Disabled'}',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: p.contentSecondary,
                                    ),
                                  ),
                                  if (isOwner) ...[
                                    const SizedBox(height: 6),
                                    SwitchListTile(
                                      contentPadding: EdgeInsets.zero,
                                      dense: true,
                                      title: const Text('Auto-scan watcher'),
                                      value: lib.autoScan,
                                      onChanged: isBusy
                                          ? null
                                          : (v) => _toggleAutoScan(lib, v),
                                    ),
                                  ],
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    children: [
                                      OutlinedButton.icon(
                                        onPressed: () {
                                          Navigator.of(context).push(
                                            MaterialPageRoute<void>(
                                              builder: (_) =>
                                                  FoldersBrowserScreen(
                                                initialLibraryId: lib.id,
                                              ),
                                            ),
                                          );
                                        },
                                        icon: const Icon(
                                          Icons.folder_open_outlined,
                                          size: 16,
                                        ),
                                        label: const Text('Browse'),
                                      ),
                                      if (isOwner)
                                        FilledButton.tonalIcon(
                                          onPressed: isBusy || isScanning
                                              ? null
                                              : () => _triggerScan(
                                                    lib,
                                                    ScanType.incremental,
                                                  ),
                                          icon: const Icon(
                                            Icons.sync_outlined,
                                            size: 16,
                                          ),
                                          label: Text(
                                            isScanning
                                                ? 'Scanning...'
                                                : 'Scan',
                                          ),
                                        ),
                                      if (isOwner)
                                        TextButton(
                                          onPressed: isBusy || isScanning
                                              ? null
                                              : () => _triggerScan(
                                                    lib,
                                                    ScanType.full,
                                                  ),
                                          child: const Text('Full Rescan'),
                                        ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}
