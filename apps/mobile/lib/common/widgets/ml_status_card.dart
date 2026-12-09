import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/models/enums.dart';
import '../../core/models/search_models.dart';
import '../../core/models/sse_models.dart';
import '../../core/network/sse_service.dart';
import '../../core/providers.dart';
import '../../core/theme/app_tokens.dart';
import '../../features/spaces/space_provider.dart';

class MlStatusCard extends ConsumerStatefulWidget {
  const MlStatusCard({super.key});

  @override
  ConsumerState<MlStatusCard> createState() => _MlStatusCardState();
}

class _MlStatusCardState extends ConsumerState<MlStatusCard> {
  MlEngineStatusResponse? _status;
  bool _loading = true;
  bool _indexing = false;
  String? _error;
  String? _lastSpaceId;
  StreamSubscription<SseEvent>? _sseSub;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _lastSpaceId = ref.read(spaceProvider).activeSpace?.id;
    Future.microtask(() => _load());
    _sseSub = ref.read(sseProvider.notifier).events.listen((evt) {
      if (!mounted) return;
      final activeSpaceId = ref.read(spaceProvider).activeSpace?.id;
      if (evt.spaceId != null &&
          activeSpaceId != null &&
          evt.spaceId != activeSpaceId) {
        return;
      }
      if (evt.event == SseEventType.mlUpdated ||
          evt.event == SseEventType.scanCompleted) {
        _refreshTimer?.cancel();
        _refreshTimer = Timer(
          const Duration(milliseconds: 500),
          () {
            if (mounted) _load(silent: true);
          },
        );
      }
    });
  }

  @override
  void dispose() {
    _sseSub?.cancel();
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool refresh = false, bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final api = ref.read(apiClientProvider);
      if (!api.hasAuth) return;
      final res = await api.getMlStatus(refresh: refresh);
      if (!mounted) return;
      setState(() {
        _status = res;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      if (silent && _status != null) return;
      setState(() {
        _loading = false;
        _error = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _triggerIndexPending() async {
    if (_indexing) return;
    setState(() => _indexing = true);
    try {
      final queued = await ref.read(apiClientProvider).triggerMlIndex();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            queued > 0
                ? 'Queued $queued pending item(s) for ML indexing'
                : 'No pending items needed indexing',
          ),
        ),
      );
      await _load(refresh: true, silent: true);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString())),
      );
    } finally {
      if (mounted) setState(() => _indexing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final spaceState = ref.watch(spaceProvider);
    final activeSpace = spaceState.activeSpace;
    if (activeSpace?.id != _lastSpaceId) {
      _lastSpaceId = activeSpace?.id;
      Future.microtask(() => _load(silent: false));
    }

    final role = activeSpace?.role;
    final canEdit = role != null && role != SpaceRole.viewer;
    final status = _status;

    final String statusLabel;
    final Color statusColor;
    if (status == null) {
      statusLabel = _loading ? 'Checking' : 'Unavailable';
      statusColor = p.contentMuted;
    } else if (!status.enabled) {
      statusLabel = 'Disabled';
      statusColor = p.contentMuted;
    } else if (!status.online) {
      statusLabel = 'Offline';
      statusColor = p.danger;
    } else if (status.queuePaused) {
      statusLabel = 'Paused';
      statusColor = p.warning;
    } else {
      statusLabel = 'Online';
      statusColor = p.success;
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.auto_awesome_outlined, size: 19, color: p.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'ML Engine & Indexing',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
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
                    color: statusColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    statusLabel,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: statusColor,
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                IconButton(
                  tooltip: 'Refresh ML status',
                  visualDensity: VisualDensity.compact,
                  onPressed: _loading ? null : () => _load(refresh: true),
                  icon: _loading
                      ? const SizedBox(
                          width: 15,
                          height: 15,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.refresh, size: 18),
                ),
              ],
            ),
            if (_error != null && status == null) ...[
              const SizedBox(height: 6),
              Text(
                _error!,
                style: TextStyle(fontSize: 12, color: p.danger),
              ),
            ] else if (status != null && !status.enabled) ...[
              const SizedBox(height: 6),
              Text(
                'ML service is disabled on the server.',
                style: TextStyle(fontSize: 12, color: p.contentMuted),
              ),
            ] else if (status != null) ...[
              const SizedBox(height: 6),
              if (status.online)
                Text(
                  [
                    if (status.gpuName != null && status.gpuName!.isNotEmpty)
                      status.gpuName!
                    else if (status.device != null && status.device!.isNotEmpty)
                      'Device: ${status.device}',
                    if (status.vramAllocatedMb != null &&
                        status.vramTotalMb != null)
                      'VRAM ${status.vramAllocatedMb}/${status.vramTotalMb} MB',
                    if (status.model != null && status.model!.isNotEmpty)
                      status.model!,
                  ].join(' · '),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: p.contentSecondary),
                )
              else if (status.textFallback?.active == true) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: p.info.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: p.info.withValues(alpha: 0.3),
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Text Fallback · ${(status.textFallback?.device ?? 'CPU').toUpperCase()}',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w700,
                          color: p.info,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Semantic text search is active via Lite CPU fallback. Indexing new media requires the primary ML service online.',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: p.contentSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ] else if (status.textFallback?.online == true &&
                  !(status.textFallback?.compatibleWithSpace ?? true)) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: p.warning.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: p.warning.withValues(alpha: 0.35),
                    ),
                  ),
                  child: Text(
                    'Text fallback model does not match indexed Space embeddings — semantic search is unavailable while primary ML is offline.',
                    style: TextStyle(
                      fontSize: 11.5,
                      color: p.warning,
                    ),
                  ),
                ),
              ] else
                Text(
                  'ML worker is unreachable. Core gallery remains unaffected.',
                  style: TextStyle(fontSize: 12, color: p.contentMuted),
                ),
              if (status.online && (status.textFallback?.configured ?? false)) ...[
                const SizedBox(height: 6),
                Text(
                  status.textFallback?.online == true
                      ? 'Text Fallback · ${(status.textFallback?.device ?? 'CPU').toUpperCase()} (Standby)'
                      : 'Text Fallback · Offline',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11.5, color: p.contentMuted),
                ),
              ],
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  _MetricChip(
                    label: 'Waiting',
                    value: '${status.queueCounts.waiting}',
                  ),
                  _MetricChip(
                    label: 'Active',
                    value: '${status.queueCounts.active}',
                    highlight: status.queueCounts.active > 0,
                  ),
                  if (status.queueCounts.failed > 0)
                    _MetricChip(
                      label: 'Failed',
                      value: '${status.queueCounts.failed}',
                      danger: true,
                    ),
                ],
              ),
              if (activeSpace != null) ...[
                const SizedBox(height: 10),
                Text(
                  'Space profile: ${activeSpace.mlConfig.preset.value.toUpperCase()}',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w600,
                    color: p.contentMuted,
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  children: [
                    if (status.spaceStats.semanticEnabledInSpace)
                      _MetricChip(
                        label: 'Semantic',
                        value:
                            '${status.spaceStats.embeddedCount}/${status.spaceStats.totalActiveMedia}',
                      ),
                    if (status.spaceStats.facesEnabledInSpace)
                      _MetricChip(
                        label: 'Faces',
                        value:
                            '${status.spaceStats.facesScannedCount}/${status.spaceStats.totalPhotosInSpace}',
                      ),
                    if (status.spaceStats.ocrEnabledInSpace)
                      _MetricChip(
                        label: 'OCR',
                        value:
                            '${status.spaceStats.ocrScannedCount}/${status.spaceStats.totalPhotosInSpace}',
                      ),
                    if (status.spaceStats.illustrationTaggerEnabledInSpace)
                      _MetricChip(
                        label: 'Tagger',
                        value:
                            '${status.spaceStats.illustrationTaggedCount}/${status.spaceStats.totalActiveMedia}',
                      ),
                    if (status.spaceStats.autoTagsEnabledInSpace)
                      _MetricChip(
                        label: 'Auto Tags',
                        value:
                            '${status.spaceStats.autoTaggedCount}/${status.spaceStats.totalActiveMedia}',
                      ),
                  ],
                ),
              ],
              if (canEdit &&
                  status.online &&
                  status.spaceStats.totalPending > 0) ...[
                const SizedBox(height: 10),
                Align(
                  alignment: Alignment.centerLeft,
                  child: FilledButton.tonalIcon(
                    onPressed: _indexing ? null : _triggerIndexPending,
                    icon: _indexing
                        ? const SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.play_arrow_outlined, size: 17),
                    label: Text(
                      'Queue ${status.spaceStats.totalPending} Pending',
                    ),
                  ),
                ),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

class _MetricChip extends StatelessWidget {
  const _MetricChip({
    required this.label,
    required this.value,
    this.highlight = false,
    this.danger = false,
  });

  final String label;
  final String value;
  final bool highlight;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final accentColor = danger ? p.danger : (highlight ? p.accent : null);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
      decoration: BoxDecoration(
        color: accentColor?.withValues(alpha: 0.14) ??
            p.canvas.withValues(alpha: 0.5),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: accentColor?.withValues(alpha: 0.35) ?? p.borderSubtle,
        ),
      ),
      child: Text(
        '$label: $value',
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: accentColor ?? p.contentSecondary,
        ),
      ),
    );
  }
}
