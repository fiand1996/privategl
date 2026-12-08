import {
  CopyMediaResult,
  FolderBrowseResponse,
  FolderSubdirectory,
  LibraryRecord,
  MoveConflictStrategy,
  MoveFolderResult,
  MoveMediaResult,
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

export type DestinationPickerMode = "move-media" | "copy-media" | "move-folder";

interface MoveToFolderModalProps {
  isOpen: boolean;
  mode?: DestinationPickerMode;
  mediaIds: string[];
  sourceFolder?: FolderSubdirectory | null;
  libraries: LibraryRecord[];
  currentLibraryId: string;
  currentPath: string;
  onClose: () => void;
  onMoved?: (result: MoveMediaResult) => void;
  onCopied?: (result: CopyMediaResult) => void;
  onFolderMoved?: (result: MoveFolderResult) => void;
}

function getParentSubpath(path: string): string {
  const parts = path.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

export const MoveToFolderModal: React.FC<MoveToFolderModalProps> = ({
  isOpen,
  mode = "move-media",
  mediaIds,
  sourceFolder = null,
  libraries,
  currentLibraryId,
  currentPath,
  onClose,
  onMoved,
  onCopied,
  onFolderMoved,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();

  const [targetLibraryId, setTargetLibraryId] = useState(currentLibraryId);
  const [targetPath, setTargetPath] = useState(currentPath);
  const [browseData, setBrowseData] = useState<FolderBrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [moving, setMoving] = useState(false);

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
      toastSuccess(`Created folder "${created.name}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create folder";
      toastError(msg);
    } finally {
      setCreatingBusy(false);
    }
  };

  const isSameDirectory =
    targetLibraryId === currentLibraryId && targetPath === currentPath;

  const isInvalidFolderTarget =
    mode === "move-folder" &&
    Boolean(sourceFolder) &&
    targetLibraryId === currentLibraryId &&
    (targetPath === sourceFolder!.path ||
      targetPath.startsWith(`${sourceFolder!.path}/`) ||
      targetPath === getParentSubpath(sourceFolder!.path));

  const actionDisabled =
    mode === "move-folder"
      ? !sourceFolder || isInvalidFolderTarget
      : mode === "copy-media"
        ? mediaIds.length === 0
        : isSameDirectory || mediaIds.length === 0;

  const handleConfirmMove = async () => {
    if (actionDisabled || moving) return;
    setMoving(true);
    try {
      if (mode === "move-folder" && sourceFolder) {
        const res = await api.folders.moveFolder({
          sourceLibraryId: currentLibraryId,
          sourcePath: sourceFolder.path,
          targetLibraryId,
          targetParentPath: targetPath,
        });
        toastSuccess(`Moved folder "${res.name}"`);
        onFolderMoved?.(res);
        onClose();
        return;
      }

      if (mode === "copy-media") {
        const res = await api.folders.copy({
          mediaIds,
          targetLibraryId,
          targetPath,
          conflictStrategy: MoveConflictStrategy.RENAME,
        });
        if (res.copiedCount > 0) {
          toastSuccess(`Copied ${res.copiedCount} file(s)`);
        }
        if (res.failedCount > 0) {
          toastError(`Failed to copy ${res.failedCount} file(s)`, res.errors[0]);
        }
        onCopied?.(res);
        onClose();
        return;
      }

      const res = await api.folders.move({
        mediaIds,
        targetLibraryId,
        targetPath,
        conflictStrategy: MoveConflictStrategy.RENAME,
      });

      if (res.movedCount > 0) {
        toastSuccess(`Moved ${res.movedCount} file(s)`);
      }
      if (res.failedCount > 0) {
        toastError(
          `Failed to move ${res.failedCount} file(s)`,
          res.errors[0],
        );
      }
      onMoved?.(res);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Destination action failed";
      toastError(msg);
    } finally {
      setMoving(false);
    }
  };

  const breadcrumbs = browseData?.breadcrumbs || [];
  const folders = browseData?.folders || [];

  const modalTitle =
    mode === "move-folder"
      ? `Move Folder "${sourceFolder?.name ?? ""}"`
      : mode === "copy-media"
        ? "Copy Selected Files"
        : "Move Selected Files";

  const modalDescription =
    mode === "move-folder"
      ? "Choose a destination parent folder or another library. All nested media paths and directory albums update automatically."
      : mode === "copy-media"
        ? `Choose a destination folder to duplicate ${mediaIds.length} item(s).`
        : `Choose a destination folder for ${mediaIds.length} item(s). Originals on disk and database records will move together.`;

  const confirmLabel =
    mode === "move-folder"
      ? "Move Folder Here"
      : mode === "copy-media"
        ? `Copy ${mediaIds.length} Here`
        : `Move ${mediaIds.length} Here`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={modalTitle}
      description={modalDescription}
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
            disabled={breadcrumbs.length <= 1 || moving}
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
              const isSelfOrChild =
                mode === "move-folder" &&
                Boolean(sourceFolder) &&
                targetLibraryId === currentLibraryId &&
                (folder.path === sourceFolder!.path ||
                  folder.path.startsWith(`${sourceFolder!.path}/`));
              return (
                <button
                  key={folder.path}
                  type="button"
                  disabled={isSelfOrChild}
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
                    {isSelfOrChild ? "Current" : `${folder.itemCount} items`}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-content-muted truncate">
            {actionDisabled
              ? "Select a valid destination folder"
              : `Destination: ${breadcrumbs.map((b) => b.name).join(" / ")}`}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={moving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              isLoading={moving}
              disabled={actionDisabled}
              onClick={() => void handleConfirmMove()}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
