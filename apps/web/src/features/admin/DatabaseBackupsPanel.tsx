import type {
  DatabaseBackupListResponse,
  DatabaseBackupRecord,
} from "@repo/contracts";
import {
  Database,
  Download,
  FolderArchive,
  HardDrive,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { ApiError, api } from "../../common/lib/api-client";
import { formatBytes } from "../../common/lib/utils";
import { AdminTabHeader } from "./AdminTabHeader";

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export const DatabaseBackupsPanel: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();

  const [data, setData] = useState<DatabaseBackupListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [labelInput, setLabelInput] = useState("");
  const [deletingTarget, setDeletingTarget] =
    useState<DatabaseBackupRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadBackups = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.backups.list();
        setData(res);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : "Failed to load database backups";
        toastError(msg);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    void loadBackups(false);
  }, [loadBackups]);

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await api.backups.create(labelInput);
      setLabelInput("");
      toastSuccess(`Backup created: ${created.filename}`);
      await loadBackups(true);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to create database backup";
      toastError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTarget) return;
    setDeletingBusy(true);
    try {
      await api.backups.delete(deletingTarget.filename);
      toastSuccess(`Deleted backup ${deletingTarget.filename}`);
      setDeletingTarget(null);
      await loadBackups(true);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to delete backup";
      toastError(msg);
    } finally {
      setDeletingBusy(false);
    }
  };

  const backups = data?.backups ?? [];
  const totalBackupBytes = backups.reduce((sum, b) => sum + b.sizeBytes, 0);

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <Database className="h-5 w-5 text-accent" />
            <span>Database Backups</span>
          </>
        }
        description="Create consistent SQLite snapshots (.db) stored on the server and download or prune old backups."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadBackups(false)}
            isLoading={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </Button>
        }
      />

      {/* Overview Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card variant="default" className="p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">
              Active SQLite Database
            </span>
            <Database className="h-4 w-4 text-accent" />
          </div>
          {loading && !data ? (
            <Skeleton className="h-6 w-24" />
          ) : (
            <div className="text-lg font-semibold text-content-primary">
              {data?.databaseSizeBytes
                ? formatBytes(data.databaseSizeBytes)
                : "In-Memory"}
            </div>
          )}
          <p className="text-[11px] text-content-muted font-mono truncate">
            {data?.databasePath ?? "—"}
          </p>
        </Card>

        <Card variant="default" className="p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">
              Saved Snapshots
            </span>
            <FolderArchive className="h-4 w-4 text-accent" />
          </div>
          {loading && !data ? (
            <Skeleton className="h-6 w-20" />
          ) : (
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-semibold text-content-primary">
                {backups.length}
              </span>
              <span className="text-xs text-content-muted">
                ({formatBytes(totalBackupBytes)} total)
              </span>
            </div>
          )}
          <p className="text-[11px] text-content-muted">
            Standard standalone `.db` files
          </p>
        </Card>

        <Card variant="default" className="p-4 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-content-secondary">
              Server Backup Directory
            </span>
            <HardDrive className="h-4 w-4 text-accent" />
          </div>
          {loading && !data ? (
            <Skeleton className="h-6 w-40" />
          ) : (
            <div className="text-xs font-mono text-content-primary break-all line-clamp-2">
              {data?.directory ?? "—"}
            </div>
          )}
          <p className="text-[11px] text-content-muted">
            Metadata only (media & thumbnails excluded)
          </p>
        </Card>
      </div>

      {/* Create Backup Form */}
      <Card variant="default" className="p-5">
        <form
          onSubmit={handleCreateBackup}
          className="flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1 min-w-0">
            <Input
              label="Create New Snapshot"
              placeholder="Optional label (e.g. before-upgrade)"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              maxLength={40}
              pattern="[a-zA-Z0-9_-]*"
              title="Only letters, numbers, hyphens, and underscores are allowed"
            />
          </div>
          <Button type="submit" isLoading={creating} className="shrink-0">
            <Plus className="h-4 w-4" />
            <span>Create Backup (.db)</span>
          </Button>
        </form>
      </Card>

      {/* Saved Backups List */}
      {loading && !data ? (
        <Card variant="default" className="p-4 space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </Card>
      ) : backups.length === 0 ? (
        <EmptyState
          icon={<Database className="h-6 w-6" />}
          title="No database backups yet"
          description="Create your first SQLite snapshot above to save a consistent copy on the server and download it anytime."
        />
      ) : (
        <Card variant="default" className="overflow-hidden">
          <div className="divide-y divide-border-subtle">
            {backups.map((backup, idx) => (
              <div
                key={backup.filename}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 hover:bg-surface-hover/50 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-mono font-semibold text-content-primary break-all">
                      {backup.filename}
                    </span>
                    {idx === 0 && <Badge variant="success">Latest</Badge>}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-content-muted">
                    <span>{formatBytes(backup.sizeBytes)}</span>
                    <span>•</span>
                    <span>{formatTimestamp(backup.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={api.backups.getDownloadUrl(backup.filename)}
                    download={backup.filename}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-default bg-surface px-3 py-1.5 text-xs font-medium text-content-primary hover:bg-surface-hover hover:border-border-hover transition-colors"
                  >
                    <Download className="h-3.5 w-3.5 text-accent" />
                    <span>Download</span>
                  </a>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDeletingTarget(backup)}
                    className="text-danger hover:bg-danger-subtle"
                    title="Delete backup"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="sr-only sm:not-sr-only">Delete</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingTarget)}
        onClose={() => {
          if (!deletingBusy) setDeletingTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete database backup?"
        description={
          deletingTarget
            ? `Permanently delete "${deletingTarget.filename}" (${formatBytes(deletingTarget.sizeBytes)}) from the server? Your live database is untouched.`
            : ""
        }
        confirmLabel="Delete Backup"
        isDestructive
        isLoading={deletingBusy}
      />
    </div>
  );
};
