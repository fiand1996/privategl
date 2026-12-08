import {
  CopyEntriesResult,
  FolderBrowseResponse,
  LibraryRecord,
  MoveConflictStrategy,
  MoveEntriesResult,
} from "@repo/contracts";
import {
  ArrowUp,
  ChevronRight,
  Folder,
  FolderPlus,
  HardDrive,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

export type DestinationPickerMode = "move" | "copy";

interface MoveToFolderModalProps {
  isOpen: boolean;
  mode: DestinationPickerMode;
  folderPaths: string[];
  mediaIds: string[];
  libraries: LibraryRecord[];
  currentLibraryId: string;
  currentPath: string;
  onClose: () => void;
  onFolderCreated?: () => void;
  onCompleted: (result: MoveEntriesResult | CopyEntriesResult) => void;
}

export const MoveToFolderModal: React.FC<MoveToFolderModalProps> = ({
  isOpen,
  mode,
  folderPaths,
  mediaIds,
  libraries,
  currentLibraryId,
  currentPath,
  onClose,
  onFolderCreated,
  onCompleted,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();

  const [targetLibraryId, setTargetLibraryId] = useState(currentLibraryId);
  const [targetPath, setTargetPath] = useState(currentPath);
  const [browseData, setBrowseData] = useState<FolderBrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Inline create folder inside destination picker
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setTargetLibraryId(currentLibraryId);
      setTargetPath(currentPath);
      setCreatingFolder(false);
      setNewFolderName("");
    }
  }, [isOpen, currentLibraryId, currentPath]);

  const loadTargetFolder = useCallback(
    async (libId: string, path: string) => {
      if (!libId) return;
      setLoading(true);
      try {
        const res = await api.folders.browse(libId, path, { limit: 1 });
        setBrowseData(res);
      } catch {
        toastError("Failed to inspect target directory");
      } finally {
        setLoading(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    if (!isOpen || !targetLibraryId) return;
    void loadTargetFolder(targetLibraryId, targetPath);
  }, [isOpen, targetLibraryId, targetPath, loadTargetFolder]);

  const handleUpLevel = () => {
    const crumbs = browseData?.breadcrumbs || [];
    if (crumbs.length <= 1) return;
    const parent = crumbs[crumbs.length - 2];
    setTargetPath(parent?.path || "");
  };

  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || !targetLibraryId || creatingBusy) return;
    setCreatingBusy(true);
    try {
      const created = await api.folders.createFolder({
        libraryId: targetLibraryId,
        parentPath: targetPath,
        name: trimmed,
      });
      setNewFolderName("");
      setCreatingFolder(false);
      setTargetPath(created.path);
      onFolderCreated?.();
      toastSuccess(`Created folder "${created.name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create folder";
      toastError(msg);
    } finally {
      setCreatingBusy(false);
    }
  };

  const totalCount = folderPaths.length + mediaIds.length;
  const isSameDirectory =
    targetLibraryId === currentLibraryId && targetPath === currentPath;

  const isInsideSelectedSource =
    targetLibraryId === currentLibraryId &&
    folderPaths.some(
      (fp) => targetPath === fp || targetPath.startsWith(`${fp}/`),
    );

  const actionDisabled =
    totalCount === 0 ||
    isInsideSelectedSource ||
    (mode === "move" && isSameDirectory);

  const handleConfirm = async () => {
    if (actionDisabled || submitting) return;
    setSubmitting(true);
    try {
      if (mode === "copy") {
        const res = await api.folders.copyEntries({
          sourceLibraryId: currentLibraryId,
          folderPaths,
          mediaIds,
          targetLibraryId,
          targetPath,
          conflictStrategy: MoveConflictStrategy.RENAME,
        });
        const parts: string[] = [];
        if (res.copiedFoldersCount > 0) {
          parts.push(`${res.copiedFoldersCount} folder(s)`);
        }
        if (res.copiedMediaCount > 0) {
          parts.push(`${res.copiedMediaCount} file(s)`);
        }
        if (parts.length > 0) {
          toastSuccess(`Copied ${parts.join(" & ")}`);
        } else if (res.skippedCount > 0) {
          toastSuccess(`Skipped ${res.skippedCount} existing item(s)`);
        }
        if (res.failedCount > 0) {
          toastError(`Failed to copy ${res.failedCount} item(s)`, res.errors[0]);
        }
        onCompleted(res);
        onClose();
        return;
      }

      const res = await api.folders.moveEntries({
        sourceLibraryId: currentLibraryId,
        folderPaths,
        mediaIds,
        targetLibraryId,
        targetPath,
        conflictStrategy: MoveConflictStrategy.RENAME,
      });
      const parts: string[] = [];
      if (res.movedFoldersCount > 0) {
        parts.push(`${res.movedFoldersCount} folder(s)`);
      }
      if (res.movedMediaCount > 0) {
        parts.push(`${res.movedMediaCount} file(s)`);
      }
      if (parts.length > 0) {
        toastSuccess(`Moved ${parts.join(" & ")}`);
      } else if (res.skippedCount > 0) {
        toastSuccess(`Skipped ${res.skippedCount} existing item(s)`);
      }
      if (res.failedCount > 0) {
        toastError(`Failed to move ${res.failedCount} item(s)`, res.errors[0]);
      }
      onCompleted(res);
      onClose();
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Destination action failed");
    } finally {
      setSubmitting(false);
    }
  };

  const breadcrumbs = browseData?.breadcrumbs || [];
  const folders = browseData?.folders || [];

  const summaryNoun =
    folderPaths.length > 0 && mediaIds.length > 0
      ? `${folderPaths.length} folder(s) & ${mediaIds.length} file(s)`
      : folderPaths.length > 0
        ? `${folderPaths.length} folder(s)`
        : `${mediaIds.length} file(s)`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === "copy" ? "Copy to Destination" : "Move to Destination"}
      description={
        mode === "copy"
          ? `Choose a destination folder to copy ${summaryNoun}.`
          : `Choose a destination folder to move ${summaryNoun}.`
      }
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Library Switcher if >1 Library */}
        {libraries.length > 1 && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-content-muted">
              Target Library
            </span>
            <select
              value={targetLibraryId}
              onChange={(e) => {
                setTargetLibraryId(e.target.value);
                setTargetPath("");
              }}
              className="h-9 rounded-xl border border-border-default bg-surface px-3 text-xs font-medium text-content-primary focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {libraries.map((lib) => (
                <option key={lib.id} value={lib.id}>
                  {lib.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Destination Navigator Bar */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={breadcrumbs.length <= 1 || submitting}
            onClick={handleUpLevel}
            title="Up one level"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowUp className="h-4 w-4" />
          </button>

          <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-canvas px-3 py-1.5 text-xs">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.path || "__root__"}>
                  {idx > 0 && (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-subtle" />
                  )}
                  <button
                    type="button"
                    onClick={() => setTargetPath(crumb.path)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                      isLast
                        ? "bg-elevated text-content-primary font-semibold"
                        : "text-content-muted hover:text-content-primary hover:bg-surface-hover"
                    }`}
                  >
                    {idx === 0 && <HardDrive className="h-3.5 w-3.5 text-accent" />}
                    <span>{crumb.name}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setCreatingFolder((o) => !o)}
            title="Create new subfolder here"
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border-subtle bg-surface px-3 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5 text-accent" />
            <span className="hidden sm:inline">New</span>
          </button>
        </div>

        {/* Inline New Subfolder Form */}
        {creatingFolder && (
          <form
            onSubmit={handleCreateSubfolder}
            className="flex items-center gap-2 rounded-xl border border-border-default bg-surface p-2.5"
          >
            <Input
              placeholder="New folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              autoFocus
              className="h-8 text-xs"
            />
            <Button
              type="submit"
              size="sm"
              isLoading={creatingBusy}
              disabled={!newFolderName.trim()}
            >
              Create
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setCreatingFolder(false);
                setNewFolderName("");
              }}
            >
              Cancel
            </Button>
          </form>
        )}

        {/* Subfolders List */}
        <div className="max-h-64 overflow-y-auto rounded-2xl border border-border-subtle bg-surface/60 divide-y divide-border-subtle">
          {loading ? (
            <div className="p-3 space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          ) : folders.length === 0 ? (
            <div className="py-10 text-center text-xs text-content-muted">
              No subfolders inside this directory.
            </div>
          ) : (
            folders.map((folder) => {
              const isSelectedSource =
                targetLibraryId === currentLibraryId &&
                folderPaths.some(
                  (fp) => folder.path === fp || folder.path.startsWith(`${fp}/`),
                );
              return (
                <button
                  key={folder.path}
                  type="button"
                  disabled={isSelectedSource}
                  onClick={() => setTargetPath(folder.path)}
                  className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-hover transition-colors cursor-pointer group disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Folder className="h-4 w-4 text-accent shrink-0" />
                    <span className="truncate text-xs font-medium text-content-primary group-hover:text-accent transition-colors">
                      {folder.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] text-content-muted">
                    {isSelectedSource ? "Selected" : `${folder.itemCount} items`}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-content-muted truncate">
            {isInsideSelectedSource
              ? "Cannot target a selected folder or its subfolder"
              : mode === "move" && isSameDirectory
                ? "Already in this folder — choose another destination"
                : actionDisabled
                  ? "Select a valid destination folder"
                  : `Destination: ${breadcrumbs.map((b) => b.name).join(" / ")}`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              isLoading={submitting}
              disabled={actionDisabled}
              onClick={() => void handleConfirm()}
            >
              {mode === "copy" ? "Copy Here" : "Move Here"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
