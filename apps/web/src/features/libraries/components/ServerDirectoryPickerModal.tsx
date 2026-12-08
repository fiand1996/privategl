import { BrowseFilesystemResponse } from "@repo/contracts";
import {
  ArrowUp,
  Check,
  ChevronRight,
  Folder,
  HardDrive,
  Search,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { api } from "../../../common/lib/api-client";

interface ServerDirectoryPickerModalProps {
  isOpen: boolean;
  initialPath?: string;
  onClose: () => void;
  onSelect: (selectedPath: string) => void;
}

/**
 * Admin-only modal for browsing server/container directories when registering an external Library path.
 */
export const ServerDirectoryPickerModal: React.FC<
  ServerDirectoryPickerModalProps
> = ({ isOpen, initialPath, onClose, onSelect }) => {
  const [browseData, setBrowseData] = useState<BrowseFilesystemResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");

  const loadDirectory = useCallback(async (targetPath?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.libraries.browseFilesystem(targetPath);
      setBrowseData(data);
      setFilterQuery("");
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to browse server directory",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const trimmed = initialPath?.trim();
    if (trimmed) {
      void api.libraries
        .browseFilesystem(trimmed)
        .then((data) => {
          setBrowseData(data);
          setErrorMsg(null);
          setFilterQuery("");
        })
        .catch(() => {
          void loadDirectory(undefined);
        });
    } else {
      void loadDirectory(undefined);
    }
  }, [isOpen, initialPath, loadDirectory]);

  const currentPath = browseData?.currentPath ?? "";
  const parentPath = browseData?.parentPath ?? null;
  const breadcrumbs = browseData?.breadcrumbs ?? [];
  const shortcuts = browseData?.shortcuts ?? [];
  const directories = browseData?.directories ?? [];

  const needle = filterQuery.trim().toLowerCase();
  const visibleDirectories = needle
    ? directories.filter((dir) => dir.name.toLowerCase().includes(needle))
    : directories;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Browse Server Directory"
      description="Select a mounted folder on the server host or container filesystem."
      maxWidth="xl"
    >
      <div className="space-y-3.5">
        {/* Quick Access Mounts / Roots */}
        {shortcuts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {shortcuts.map((sc) => {
              const active = sc.path === currentPath;
              return (
                <button
                  key={sc.path}
                  type="button"
                  onClick={() => void loadDirectory(sc.path)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    active
                      ? "border-accent-border bg-accent-subtle text-accent"
                      : "border-border-subtle bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                  }`}
                >
                  {sc.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Navigator Bar */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={parentPath === null || loading}
            onClick={() => {
              if (parentPath !== null) void loadDirectory(parentPath);
            }}
            title="Up one level"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowUp className="h-4 w-4" />
          </button>

          <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-border-subtle bg-canvas px-3 py-1.5 text-xs">
            {breadcrumbs.length === 0 ? (
              <span className="text-content-muted">Computer Drives</span>
            ) : (
              breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.path}>
                    {idx > 0 && (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-subtle" />
                    )}
                    <button
                      type="button"
                      onClick={() => void loadDirectory(crumb.path)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 transition-colors cursor-pointer ${
                        isLast
                          ? "bg-elevated text-content-primary font-semibold"
                          : "text-content-muted hover:text-content-primary hover:bg-surface-hover"
                      }`}
                    >
                      {idx === 0 && (
                        <HardDrive className="h-3.5 w-3.5 text-accent" />
                      )}
                      <span>{crumb.name}</span>
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </nav>
        </div>

        {/* Quick Filter */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-content-subtle" />
          <Input
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter subfolders..."
            className="pl-8 h-9 text-xs"
          />
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-danger-border bg-danger-subtle px-3 py-2 text-xs text-danger">
            {errorMsg}
          </div>
        )}

        {/* Directory List */}
        <div className="max-h-64 overflow-y-auto rounded-2xl border border-border-subtle bg-surface/60 divide-y divide-border-subtle">
          {loading ? (
            <div className="p-3 space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full rounded-xl" />
              ))}
            </div>
          ) : visibleDirectories.length === 0 ? (
            <div className="py-10 text-center text-xs text-content-muted">
              {needle
                ? "No matching subdirectories found."
                : "No subdirectories inside this path."}
            </div>
          ) : (
            visibleDirectories.map((dir) => (
              <button
                key={dir.path}
                type="button"
                onClick={() => void loadDirectory(dir.path)}
                className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-hover transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Folder className="h-4 w-4 text-accent shrink-0" />
                  <span className="truncate text-xs font-medium text-content-primary group-hover:text-accent transition-colors">
                    {dir.name}
                  </span>
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-content-subtle shrink-0" />
              </button>
            ))
          )}
        </div>

        {/* Selected Path Preview & Actions */}
        <div className="rounded-xl border border-border-subtle bg-canvas/70 px-3 py-2 text-[11px] font-mono text-content-secondary truncate">
          {currentPath || "Select a directory..."}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!currentPath || loading}
            onClick={() => {
              if (!currentPath) return;
              onSelect(currentPath);
              onClose();
            }}
          >
            <Check className="h-4 w-4" />
            <span>Use This Directory</span>
          </Button>
        </div>
      </div>
    </Modal>
  );
};
