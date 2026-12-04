import 'dart:io';
import 'dart:isolate';
import 'package:crypto/crypto.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:uuid/uuid.dart';
import '../providers.dart';
import '../storage/local_database.dart';

class UploadQueueState {
  const UploadQueueState({
    this.jobs = const [],
    this.isProcessing = false,
    this.activeProgress = 0,
  });

  final List<UploadQueueRecord> jobs;
  final bool isProcessing;
  final double activeProgress;

  int get pendingCount => jobs
      .where(
        (j) =>
            j.status == UploadJobStatus.pending ||
            j.status == UploadJobStatus.uploading,
      )
      .length;

  UploadQueueState copyWith({
    List<UploadQueueRecord>? jobs,
    bool? isProcessing,
    double? activeProgress,
  }) {
    return UploadQueueState(
      jobs: jobs ?? this.jobs,
      isProcessing: isProcessing ?? this.isProcessing,
      activeProgress: activeProgress ?? this.activeProgress,
    );
  }
}

Future<String> _computeFileSha256(String path) async {
  return Isolate.run(() async {
    final file = File(path);
    final digest = await sha256.bind(file.openRead()).first;
    return digest.toString();
  });
}

class UploadQueueNotifier extends Notifier<UploadQueueState> {
  bool _running = false;

  @override
  UploadQueueState build() {
    Future.microtask(refreshJobs);
    return const UploadQueueState();
  }

  Future<void> refreshJobs() async {
    final localDb = ref.read(localDatabaseProvider);
    final jobs = await localDb.listJobs();
    state = state.copyWith(jobs: jobs);
  }

  Future<void> enqueueFiles({
    required String libraryId,
    String? targetPath,
    required List<({String path, String? assetId, String? name})> files,
  }) async {
    final localDb = ref.read(localDatabaseProvider);
    final now = DateTime.now().millisecondsSinceEpoch;
    for (final entry in files) {
      final file = File(entry.path);
      if (!await file.exists()) continue;
      final size = await file.length();
      final filename = entry.name ?? p.basename(entry.path);
      final job = UploadQueueRecord(
        id: const Uuid().v4(),
        localPath: entry.path,
        localAssetId: entry.assetId,
        libraryId: libraryId,
        targetPath: targetPath,
        filename: filename,
        sizeBytes: size,
        status: UploadJobStatus.pending,
        attempts: 0,
        createdAt: now,
        updatedAt: now,
      );
      await localDb.insertUploadJob(job);
    }
    await refreshJobs();
    await processQueue();
  }

  Future<void> processQueue() async {
    final api = ref.read(apiClientProvider);
    final localDb = ref.read(localDatabaseProvider);
    if (_running || !api.hasAuth) return;
    _running = true;
    state = state.copyWith(isProcessing: true, activeProgress: 0);

    try {
      while (true) {
        final pending = await localDb.listPendingJobs();
        if (pending.isEmpty) break;

        for (final job in pending) {
          final file = File(job.localPath);
          if (!await file.exists()) {
            await localDb.updateJobStatus(
              job.id,
              status: UploadJobStatus.failed,
              errorMessage: 'Source file no longer exists on device',
              attempts: job.attempts + 1,
            );
            await refreshJobs();
            continue;
          }

          await localDb.updateJobStatus(
            job.id,
            status: UploadJobStatus.uploading,
            attempts: job.attempts + 1,
          );
          await refreshJobs();

          try {
            final hash =
                job.sha256Hash ?? await _computeFileSha256(job.localPath);
            final uploaded = await api.uploadFile(
              libraryId: job.libraryId,
              targetPath: job.targetPath,
              file: file,
              filename: job.filename,
              onProgress: (sent, total) {
                if (total > 0) {
                  state = state.copyWith(
                    activeProgress: (sent / total).clamp(0.0, 1.0),
                  );
                }
              },
            );

            await localDb.updateJobStatus(
              job.id,
              status: UploadJobStatus.completed,
              sha256Hash: hash,
              remoteMediaId: uploaded.id,
            );
            if (job.localAssetId != null && job.localAssetId!.isNotEmpty) {
              await localDb.markAssetSynced(
                localAssetId: job.localAssetId!,
                sha256Hash: hash,
                libraryId: job.libraryId,
                remoteMediaId: uploaded.id,
              );
            }
          } catch (err) {
            await localDb.updateJobStatus(
              job.id,
              status: UploadJobStatus.failed,
              errorMessage: err.toString(),
            );
          }

          state = state.copyWith(activeProgress: 0);
          await refreshJobs();
        }
      }
    } finally {
      _running = false;
      state = state.copyWith(isProcessing: false, activeProgress: 0);
    }
  }

  Future<void> clearCompleted() async {
    final localDb = ref.read(localDatabaseProvider);
    await localDb.clearCompletedJobs();
    await refreshJobs();
  }
}
