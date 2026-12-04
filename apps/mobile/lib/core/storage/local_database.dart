import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';

enum UploadJobStatus {
  pending('pending'),
  uploading('uploading'),
  completed('completed'),
  failed('failed');

  const UploadJobStatus(this.value);
  final String value;

  static UploadJobStatus fromValue(String? raw) => values.firstWhere(
        (e) => e.value == raw,
        orElse: () => UploadJobStatus.pending,
      );
}

class UploadQueueRecord {
  const UploadQueueRecord({
    required this.id,
    required this.localPath,
    this.localAssetId,
    required this.libraryId,
    this.targetPath,
    required this.filename,
    required this.sizeBytes,
    this.sha256Hash,
    required this.status,
    this.remoteMediaId,
    this.errorMessage,
    required this.attempts,
    required this.createdAt,
    required this.updatedAt,
  });

  final String id;
  final String localPath;
  final String? localAssetId;
  final String libraryId;
  final String? targetPath;
  final String filename;
  final int sizeBytes;
  final String? sha256Hash;
  final UploadJobStatus status;
  final String? remoteMediaId;
  final String? errorMessage;
  final int attempts;
  final int createdAt;
  final int updatedAt;

  factory UploadQueueRecord.fromRow(Map<String, Object?> row) {
    return UploadQueueRecord(
      id: row['id'] as String,
      localPath: row['local_path'] as String,
      localAssetId: row['local_asset_id'] as String?,
      libraryId: row['library_id'] as String,
      targetPath: row['target_path'] as String?,
      filename: row['filename'] as String,
      sizeBytes: (row['size_bytes'] as int?) ?? 0,
      sha256Hash: row['sha256_hash'] as String?,
      status: UploadJobStatus.fromValue(row['status'] as String?),
      remoteMediaId: row['remote_media_id'] as String?,
      errorMessage: row['error_message'] as String?,
      attempts: (row['attempts'] as int?) ?? 0,
      createdAt: (row['created_at'] as int?) ?? 0,
      updatedAt: (row['updated_at'] as int?) ?? 0,
    );
  }
}

/// Local SQLite store designed for both manual uploads today and
/// future background auto-backup sync tracking without schema rewrites.
class LocalDatabase {
  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dir = await getApplicationSupportDirectory();
    final dbPath = p.join(dir.path, 'privategl_mobile.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE upload_queue (
            id TEXT PRIMARY KEY,
            local_path TEXT NOT NULL,
            local_asset_id TEXT,
            library_id TEXT NOT NULL,
            target_path TEXT,
            filename TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            sha256_hash TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            remote_media_id TEXT,
            error_message TEXT,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          )
        ''');
        await db.execute(
          'CREATE INDEX idx_upload_queue_status ON upload_queue(status, created_at)',
        );
        await db.execute('''
          CREATE TABLE synced_assets (
            local_asset_id TEXT PRIMARY KEY,
            sha256_hash TEXT NOT NULL,
            remote_media_id TEXT,
            library_id TEXT NOT NULL,
            synced_at INTEGER NOT NULL
          )
        ''');
        await db.execute(
          'CREATE INDEX idx_synced_assets_hash ON synced_assets(sha256_hash)',
        );
      },
    );
    return _db!;
  }

  Future<void> insertUploadJob(UploadQueueRecord job) async {
    final db = await database;
    await db.insert(
      'upload_queue',
      {
        'id': job.id,
        'local_path': job.localPath,
        'local_asset_id': job.localAssetId,
        'library_id': job.libraryId,
        'target_path': job.targetPath,
        'filename': job.filename,
        'size_bytes': job.sizeBytes,
        'sha256_hash': job.sha256Hash,
        'status': job.status.value,
        'remote_media_id': job.remoteMediaId,
        'error_message': job.errorMessage,
        'attempts': job.attempts,
        'created_at': job.createdAt,
        'updated_at': job.updatedAt,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<UploadQueueRecord>> listJobs({int limit = 100}) async {
    final db = await database;
    final rows = await db.query(
      'upload_queue',
      orderBy: 'created_at DESC',
      limit: limit,
    );
    return rows.map(UploadQueueRecord.fromRow).toList();
  }

  Future<List<UploadQueueRecord>> listPendingJobs() async {
    final db = await database;
    final rows = await db.query(
      'upload_queue',
      where: 'status IN (?, ?)',
      whereArgs: [UploadJobStatus.pending.value, UploadJobStatus.uploading.value],
      orderBy: 'created_at ASC',
    );
    return rows.map(UploadQueueRecord.fromRow).toList();
  }

  Future<void> updateJobStatus(
    String id, {
    required UploadJobStatus status,
    String? sha256Hash,
    String? remoteMediaId,
    String? errorMessage,
    int? attempts,
  }) async {
    final db = await database;
    final values = <String, Object?>{
      'status': status.value,
      'updated_at': DateTime.now().millisecondsSinceEpoch,
    };
    if (sha256Hash != null) values['sha256_hash'] = sha256Hash;
    if (remoteMediaId != null) values['remote_media_id'] = remoteMediaId;
    if (errorMessage != null || status == UploadJobStatus.completed) {
      values['error_message'] = errorMessage;
    }
    if (attempts != null) values['attempts'] = attempts;

    await db.update('upload_queue', values, where: 'id = ?', whereArgs: [id]);
  }

  Future<void> markAssetSynced({
    required String localAssetId,
    required String sha256Hash,
    required String libraryId,
    String? remoteMediaId,
  }) async {
    final db = await database;
    await db.insert(
      'synced_assets',
      {
        'local_asset_id': localAssetId,
        'sha256_hash': sha256Hash,
        'remote_media_id': remoteMediaId,
        'library_id': libraryId,
        'synced_at': DateTime.now().millisecondsSinceEpoch,
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<void> clearCompletedJobs() async {
    final db = await database;
    await db.delete(
      'upload_queue',
      where: 'status = ?',
      whereArgs: [UploadJobStatus.completed.value],
    );
  }
}
