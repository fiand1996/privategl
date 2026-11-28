import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import { basename, dirname, resolve, sep } from "node:path";
import type {
  DatabaseBackupListResponse,
  DatabaseBackupRecord,
} from "@repo/contracts";
import { CONFIG, resolveDataDir } from "../../../common/config/index.js";
import { sqlite } from "../../../common/db/index.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../../common/errors/index.js";
import { createScopedLogger } from "../../../common/logger/index.js";
import { BackupFilenameSchema } from "../dto/backup.dto.js";

const log = createScopedLogger("BackupService");

function formatTimestampSlug(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function resolveDatabaseFilePath(): string {
  return CONFIG.DATABASE_URL === ":memory:"
    ? ":memory:"
    : resolve(CONFIG.DATABASE_URL);
}

export class BackupService {
  private static isBackingUp = false;

  static resolveBackupDir(): string {
    const dbPath = resolveDatabaseFilePath();
    if (dbPath !== ":memory:") {
      return resolve(dirname(dbPath), "backups");
    }
    return resolveDataDir("data/backups");
  }

  private static async resolveSafeBackupPath(
    rawFilename: string,
  ): Promise<{ filename: string; filePath: string }> {
    const parsed = BackupFilenameSchema.safeParse(rawFilename);
    if (!parsed.success) {
      throw new BadRequestError(
        parsed.error.issues[0]?.message ?? "Invalid backup filename",
      );
    }

    const filename = parsed.data;
    if (basename(filename) !== filename) {
      throw new BadRequestError("Invalid backup filename");
    }

    const dir = this.resolveBackupDir();
    const filePath = resolve(dir, filename);
    if (!filePath.startsWith(`${dir}${sep}`)) {
      throw new BadRequestError("Invalid backup path");
    }

    return { filename, filePath };
  }

  static async listBackups(): Promise<DatabaseBackupListResponse> {
    const dir = this.resolveBackupDir();
    await mkdir(dir, { recursive: true });

    const dbPath = resolveDatabaseFilePath();
    let databaseSizeBytes = 0;
    if (dbPath !== ":memory:") {
      for (const suffix of ["", "-wal", "-shm"]) {
        try {
          const s = await stat(`${dbPath}${suffix}`);
          databaseSizeBytes += s.size;
        } catch {
          // Optional WAL/SHM sidecar absent
        }
      }
    }

    const entries = await readdir(dir, { withFileTypes: true });
    const backups: DatabaseBackupRecord[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.endsWith(".db") || entry.name.startsWith(".")) continue;

      const filePath = resolve(dir, entry.name);
      try {
        const info = await stat(filePath);
        backups.push({
          filename: entry.name,
          sizeBytes: info.size,
          createdAt: info.mtime.toISOString(),
        });
      } catch {
        // File removed concurrently
      }
    }

    backups.sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );

    return {
      directory: dir,
      databasePath: dbPath,
      databaseSizeBytes,
      backups,
    };
  }

  static async createBackup(label?: string): Promise<DatabaseBackupRecord> {
    if (this.isBackingUp) {
      throw new ConflictError("A database backup is already in progress");
    }

    this.isBackingUp = true;
    const dir = this.resolveBackupDir();
    await mkdir(dir, { recursive: true });

    const cleanLabel = label?.trim();
    const suffix = cleanLabel ? `-${cleanLabel}` : "";
    let filename = `privategl-backup-${formatTimestampSlug(new Date())}${suffix}.db`;
    if (existsSync(resolve(dir, filename))) {
      filename = `privategl-backup-${formatTimestampSlug(new Date())}${suffix}-${randomUUID().slice(0, 6)}.db`;
    }

    const finalPath = resolve(dir, filename);
    const tmpPath = resolve(dir, `.${filename}.${randomUUID()}.tmp`);

    try {
      const startedAt = Date.now();
      await sqlite.backup(tmpPath);
      await rename(tmpPath, finalPath);
      const info = await stat(finalPath);

      log.info(
        {
          filename,
          sizeBytes: info.size,
          durationMs: Date.now() - startedAt,
        },
        "SQLite database backup created",
      );

      return {
        filename,
        sizeBytes: info.size,
        createdAt: info.mtime.toISOString(),
      };
    } catch (err) {
      await unlink(tmpPath).catch(() => {});
      throw err;
    } finally {
      this.isBackingUp = false;
    }
  }

  static async getBackupFile(
    rawFilename: string,
  ): Promise<{ filename: string; filePath: string; sizeBytes: number }> {
    const { filename, filePath } =
      await this.resolveSafeBackupPath(rawFilename);

    try {
      const info = await stat(filePath);
      if (!info.isFile()) {
        throw new NotFoundError("Backup file not found");
      }
      return { filename, filePath, sizeBytes: info.size };
    } catch (err: unknown) {
      if (err instanceof NotFoundError) throw err;
      throw new NotFoundError("Backup file not found");
    }
  }

  static async deleteBackup(rawFilename: string): Promise<{ deleted: true; filename: string }> {
    const { filename, filePath } = await this.getBackupFile(rawFilename);
    await unlink(filePath);
    log.info({ filename }, "SQLite database backup deleted");
    return { deleted: true, filename };
  }
}
