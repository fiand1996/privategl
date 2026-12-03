import {
  LibraryRecord,
  MlEngineStatusResponse,
  MlReindexModule,
  MlTriggerIndexResponse,
  ScanProgressEventData,
  ScanStatus,
  ScanType,
  SpaceRole,
  SseEventType,
} from "@repo/contracts";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FolderPlus,
  FolderSync,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Pencil,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { ML_MODULES, ML_MODULE_BY_ID } from "../../common/constants/ml-modules";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import { api } from "../../common/lib/api-client";
import { useSpace } from "../../context/SpaceContext";

function formatMlQueueToast(res: MlTriggerIndexResponse): string {
  const parts: string[] = [];
  if (res.queuedCount > 0) {
    parts.push(
      `${res.queuedCount} ${ML_MODULE_BY_ID.semantic.label.toLowerCase()}`,
    );
  }
  if (res.facesQueuedCount > 0) {
    parts.push(
      `${res.facesQueuedCount} ${ML_MODULE_BY_ID.faces.label.toLowerCase()}`,
    );
  }
  if (res.ocrQueuedCount > 0) {
    parts.push(`${res.ocrQueuedCount} ${ML_MODULE_BY_ID.ocr.label}`);
  }
  if (res.illustrationTaggedQueuedCount > 0) {
    parts.push(
      `${res.illustrationTaggedQueuedCount} ${ML_MODULE_BY_ID.illustrationTagger.label.toLowerCase()}`,
    );
  }
  if (res.autoTagsQueuedCount > 0) {
    parts.push(
      `${res.autoTagsQueuedCount} ${ML_MODULE_BY_ID.autoTags.label.toLowerCase()}`,
    );
  }
  return parts.join(" + ");
}

export const LibrariesView: React.FC = () => {
  const {
    error: toastError,
    success: toastSuccess,
    info: toastInfo,
  } = useToast();
  const { activeSpace, activeSpaceId, refreshSpaces } = useSpace();
  const canManage = !activeSpace || activeSpace.role === SpaceRole.OWNER;
  const canRunMl =
    !activeSpace ||
    activeSpace.role === SpaceRole.OWNER ||
    activeSpace.role === SpaceRole.EDITOR;

  const [libraries, setLibraries] = useState<LibraryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeScan, setActiveScan] = useState<ScanProgressEventData | null>(
    null,
  );
  const [mlStatus, setMlStatus] = useState<MlEngineStatusResponse | null>(null);
  const [mlBusy, setMlBusy] = useState(false);
  const [refreshingMl, setRefreshingMl] = useState(false);
  const [reindexModalOpen, setReindexModalOpen] = useState(false);
  const [selectedReindexModules, setSelectedReindexModules] = useState<
    MlReindexModule[]
  >([]);

  // Add / Edit Modal State
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<LibraryRecord | null>(
    null,
  );
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [autoScan, setAutoScan] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Delete & Regenerate State
  const [deleteTarget, setDeleteTarget] = useState<LibraryRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [regenTarget, setRegenTarget] = useState<LibraryRecord | null>(null);
  const [isRegenerating, setIsRegenerating] = useState(false);

  const loadLibraries = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.libraries.list();
        setLibraries(data);
      } catch {
        toastError("Failed to load library directories");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toastError],
  );

  const mlRefreshTimerRef = useRef<number | null>(null);
  const libRefreshTimerRef = useRef<number | null>(null);

  const scheduleLibraryRefresh = useCallback(() => {
    if (libRefreshTimerRef.current !== null) {
      window.clearTimeout(libRefreshTimerRef.current);
    }
    libRefreshTimerRef.current = window.setTimeout(() => {
      libRefreshTimerRef.current = null;
      void loadLibraries(true);
    }, 1500);
  }, [loadLibraries]);

  const loadMlStatus = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) setRefreshingMl(true);
      try {
        const status = await api.ml.getStatus(forceRefresh);
        setMlStatus(status);
      } catch {
        if (forceRefresh) {
          toastError("Failed to refresh ML processing status");
        }
      } finally {
        if (forceRefresh) setRefreshingMl(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    return () => {
      if (mlRefreshTimerRef.current !== null) {
        window.clearTimeout(mlRefreshTimerRef.current);
      }
      if (libRefreshTimerRef.current !== null) {
        window.clearTimeout(libRefreshTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    loadLibraries();
  }, [loadLibraries]);

  useEffect(() => {
    void loadMlStatus();
  }, [loadMlStatus, activeSpace?.updatedAt]);

  // Real-time SSE Scan & ML Listener (scoped to active Space)
  useSSE({
    onEvent: {
      [SseEventType.SCAN_PROGRESS]: (data: unknown) => {
        const scan = data as ScanProgressEventData;
        if (scan.spaceId && activeSpaceId && scan.spaceId !== activeSpaceId)
          return;
        setActiveScan(scan);
      },
      [SseEventType.SCAN_COMPLETED]: (data: unknown) => {
        const scanData = data as ScanProgressEventData;
        if (
          scanData.spaceId &&
          activeSpaceId &&
          scanData.spaceId !== activeSpaceId
        )
          return;
        setActiveScan({ ...scanData, isFinished: true });
        toastSuccess(
          `Scan completed for ${scanData.libraryName}! Indexed ${scanData.newItemsIndexed} new items.`,
        );
        loadLibraries(true);
        void loadMlStatus();
        window.dispatchEvent(new Event("privategl:stats-dirty"));
        setTimeout(() => setActiveScan(null), 5000);
      },
      [SseEventType.SCAN_FAILED]: (data: unknown) => {
        const scanData = data as ScanProgressEventData & { error?: string };
        if (
          scanData.spaceId &&
          activeSpaceId &&
          scanData.spaceId !== activeSpaceId
        )
          return;
        setActiveScan(null);
        toastError(
          `Scan failed for ${scanData?.libraryName || "library"}: ${scanData?.error || "Unknown error"}`,
        );
        loadLibraries(true);
      },
      [SseEventType.MEDIA_SCANNED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt?.spaceId && activeSpaceId && evt.spaceId !== activeSpaceId)
          return;
        scheduleLibraryRefresh();
      },
      [SseEventType.MEDIA_UPDATED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt?.spaceId && activeSpaceId && evt.spaceId !== activeSpaceId)
          return;
        scheduleLibraryRefresh();
      },
      [SseEventType.ML_UPDATED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt.spaceId && activeSpaceId && evt.spaceId !== activeSpaceId)
          return;
        if (mlRefreshTimerRef.current !== null) {
          window.clearTimeout(mlRefreshTimerRef.current);
        }
        mlRefreshTimerRef.current = window.setTimeout(() => {
          mlRefreshTimerRef.current = null;
          void loadMlStatus();
        }, 1500);
      },
    },
  });

  const openAddModal = () => {
    setEditingTarget(null);
    setName("");
    setPath("");
    setAutoScan(false);
    setLibraryModalOpen(true);
  };

  const openEditModal = (lib: LibraryRecord) => {
    setEditingTarget(lib);
    setName(lib.name);
    setPath(lib.path);
    setAutoScan(lib.autoScan);
    setLibraryModalOpen(true);
  };

  const handleSaveLibrary = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || (!editingTarget && !path.trim())) {
      toastError(
        editingTarget
          ? "Please provide a library name"
          : "Please provide both name and filesystem path",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingTarget) {
        const updated = await api.libraries.update(editingTarget.id, {
          name: trimmedName,
          autoScan,
        });
        setLibraries((prev) =>
          prev.map((item) => (item.id === editingTarget.id ? updated : item)),
        );
        toastSuccess(`Library "${updated.name}" updated`);
        setLibraryModalOpen(false);
        setEditingTarget(null);
      } else {
        await api.libraries.create({
          name: trimmedName,
          path: path.trim(),
          autoScan,
        });
        toastSuccess("Library path registered successfully");
        setLibraryModalOpen(false);
        setName("");
        setPath("");
        setAutoScan(false);
        loadLibraries();
        void refreshSpaces();
        window.dispatchEvent(new Event("privategl:stats-dirty"));
      }
    } catch (err: unknown) {
      toastError(
        err instanceof Error
          ? err.message
          : editingTarget
            ? "Failed to update library"
            : "Failed to register directory",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTriggerScan = async (
    lib: LibraryRecord,
    scanType: ScanType = ScanType.INCREMENTAL,
  ) => {
    try {
      await api.libraries.triggerScan(lib.id, { scanType });
      toastInfo(`Scan started for "${lib.name}" (${scanType})`);
      loadLibraries(true);
    } catch (err: unknown) {
      toastError(err instanceof Error ? err.message : "Failed to start scan");
    }
  };

  const handleToggleAutoScan = async (lib: LibraryRecord) => {
    const nextAutoScan = !lib.autoScan;
    try {
      const updated = await api.libraries.update(lib.id, {
        autoScan: nextAutoScan,
      });
      setLibraries((prev) =>
        prev.map((item) => (item.id === lib.id ? updated : item)),
      );
      toastSuccess(
        nextAutoScan
          ? `Auto-scan enabled for "${lib.name}"`
          : `Auto-scan disabled for "${lib.name}"`,
      );
    } catch (err: unknown) {
      toastError(
        err instanceof Error ? err.message : "Failed to update auto-scan",
      );
    }
  };

  const handleDeleteLibrary = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await api.libraries.delete(deleteTarget.id);
      toastSuccess("Library path removed (files on disk preserved)");
      setDeleteTarget(null);
      loadLibraries();
      void refreshSpaces();
      window.dispatchEvent(new Event("privategl:stats-dirty"));
    } catch {
      toastError("Failed to remove library");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRegenerateThumbnails = async () => {
    if (!regenTarget) return;
    setIsRegenerating(true);
    try {
      const res = await api.libraries.regenerateThumbnails(regenTarget.id);
      toastSuccess(
        `Regenerating thumbnails for "${regenTarget.name}": ${res.deletedCount} cached removed, ${res.queuedCount} queued.`,
      );
      setRegenTarget(null);
      void loadLibraries(true);
    } catch (err: unknown) {
      toastError(
        err instanceof Error ? err.message : "Failed to regenerate thumbnails",
      );
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
              <HardDrive className="h-6 w-6 text-accent" />
              Space Libraries
            </h1>
            {activeSpace && (
              <Badge variant="outline" className="font-semibold">
                {activeSpace.name}
              </Badge>
            )}
            {activeSpace && !canManage && (
              <Badge variant="warning" className="capitalize">
                {activeSpace.role} (Read-Only)
              </Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-content-secondary mt-1">
            Manage filesystem directories scoped to this Space. Files stay
            untouched in their original folders on disk.
          </p>
        </div>

        {canManage && (
          <Button onClick={openAddModal} className="self-start sm:self-auto">
            <FolderPlus className="h-4 w-4" />
            <span>Add Library Path</span>
          </Button>
        )}
      </div>

      {/* Real-time Scan Progress Banner */}
      {activeScan && (
        <Card className="border border-accent-border bg-accent-subtle/50 p-4 sm:p-5 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-accent/20 border border-accent-border flex items-center justify-center text-accent shrink-0">
                <RefreshCw
                  className={`h-5 w-5 ${activeScan.isFinished ? "" : "animate-spin"}`}
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-content-primary text-sm">
                    {activeScan.isFinished
                      ? "Scan Completed"
                      : `Scanning ${activeScan.libraryName}`}
                  </span>
                  <Badge variant={activeScan.isFinished ? "success" : "info"}>
                    {activeScan.scanType}
                  </Badge>
                </div>
                <p className="text-xs text-content-muted mt-0.5 truncate max-w-md">
                  {activeScan.currentFile
                    ? `Processing: ${activeScan.currentFile}`
                    : "Inspecting directories and reading EXIF..."}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs font-medium text-content-secondary self-end sm:self-center">
              <div className="flex items-center gap-1.5" title="Files scanned">
                <Layers className="h-3.5 w-3.5 text-content-subtle" />
                <span>{activeScan.filesScanned} scanned</span>
              </div>
              <div
                className="flex items-center gap-1.5"
                title="New items indexed"
              >
                <ImageIcon className="h-3.5 w-3.5 text-success" />
                <span className="text-success">
                  {activeScan.newItemsIndexed} new
                </span>
              </div>
              <div
                className="flex items-center gap-1.5"
                title="Thumbnails generated"
              >
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                <span>{activeScan.thumbnailsGenerated} thumbs</span>
              </div>
              <div className="flex items-center gap-1.5" title="Elapsed time">
                <Clock className="h-3.5 w-3.5 text-content-subtle" />
                <span>{activeScan.elapsedSeconds}s</span>
              </div>
            </div>
          </div>

          {!activeScan.isFinished && (
            <div className="w-full bg-border-default h-1.5 rounded-full overflow-hidden mt-4">
              <div className="h-full bg-accent rounded-full animate-pulse w-full" />
            </div>
          )}
        </Card>
      )}

      {/* Libraries List */}
      {loading && libraries.length === 0 ? (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      ) : libraries.length === 0 ? (
        <EmptyState
          icon={<HardDrive className="h-6 w-6" />}
          title="No library paths registered yet"
          description="Add your first local photo/video directory path (e.g. /Users/name/Pictures) to begin indexing."
          actionLabel="Add Library Path"
          onAction={openAddModal}
        />
      ) : (
        <div className="space-y-4">
          {libraries.map((lib) => {
            const isScanningThis =
              lib.scanStatus === ScanStatus.SCANNING ||
              (activeScan?.libraryId === lib.id && !activeScan.isFinished);
            const thumbCount = lib.thumbnailCount ?? 0;
            const thumbPct =
              lib.itemCount > 0
                ? Math.min(100, Math.round((thumbCount / lib.itemCount) * 100))
                : 0;
            const coverUrl = lib.coverMediaId
              ? api.photos.getThumbnailUrl(lib.coverMediaId, "small")
              : null;

            return (
              <Card
                key={lib.id}
                className="p-4 sm:p-5 space-y-3.5 transition-colors hover:border-border-hover"
              >
                {/* Top Row: Cover, Identity, Path & Delete */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div className="h-14 w-14 rounded-xl bg-elevated border border-border-default overflow-hidden flex items-center justify-center text-accent shrink-0">
                      {coverUrl ? (
                        <img
                          src={coverUrl}
                          alt={lib.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <HardDrive className="h-5 w-5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-content-primary text-sm sm:text-base truncate max-w-full">
                          {lib.name}
                        </span>
                        {isScanningThis ? (
                          <Badge
                            variant="info"
                            className="flex items-center gap-1 shrink-0"
                          >
                            <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                            Scanning...
                          </Badge>
                        ) : lib.scanStatus === ScanStatus.COMPLETED ? (
                          <Badge
                            variant="success"
                            className="flex items-center gap-1 shrink-0"
                          >
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Indexed
                          </Badge>
                        ) : lib.scanStatus === ScanStatus.FAILED ? (
                          <Badge
                            variant="danger"
                            className="flex items-center gap-1 shrink-0"
                          >
                            <AlertCircle className="h-2.5 w-2.5" />
                            Scan Failed
                          </Badge>
                        ) : (
                          <Badge variant="default" className="shrink-0">
                            Idle
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs font-mono text-content-secondary bg-canvas/60 px-2.5 py-1 rounded-md border border-border-subtle w-full min-w-0">
                        <span className="text-content-subtle select-none shrink-0">
                          PATH:
                        </span>
                        <span className="truncate min-w-0">{lib.path}</span>
                      </div>
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(lib)}
                        className="h-8 w-8 rounded-full flex items-center justify-center text-content-subtle hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                        title="Edit library"
                        aria-label={`Edit library ${lib.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isScanningThis}
                        onClick={() => setDeleteTarget(lib)}
                        className="h-8 w-8 rounded-full flex items-center justify-center text-content-subtle hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                        title="Remove library registration"
                        aria-label={`Remove library ${lib.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Bottom Strip: Metrics & Actions */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-3 border-t border-border-subtle">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-content-muted">
                    <span className="font-medium text-content-secondary whitespace-nowrap">
                      {lib.itemCount.toLocaleString()}{" "}
                      {lib.itemCount === 1 ? "item" : "items"}
                    </span>
                    {lib.itemCount > 0 && (
                      <span
                        className={`inline-flex items-center gap-1 whitespace-nowrap ${
                          thumbCount >= lib.itemCount
                            ? "text-success"
                            : "text-content-muted"
                        }`}
                        title={`${thumbCount.toLocaleString()} of ${lib.itemCount.toLocaleString()} items have cached thumbnails (${thumbPct}%)`}
                      >
                        <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {thumbCount.toLocaleString()} /{" "}
                          {lib.itemCount.toLocaleString()} thumbs ({thumbPct}%)
                        </span>
                      </span>
                    )}
                    <span className="text-[11px] text-content-subtle whitespace-nowrap">
                      Last scanned:{" "}
                      {lib.lastScannedAt
                        ? new Date(lib.lastScannedAt).toLocaleString()
                        : "Never"}
                    </span>
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isScanningThis}
                        onClick={() =>
                          handleTriggerScan(lib, ScanType.INCREMENTAL)
                        }
                        className="h-8 whitespace-nowrap text-xs cursor-pointer"
                        title="Incremental scan (new or modified files only)"
                      >
                        <FolderSync className="h-3.5 w-3.5" />
                        <span>Scan</span>
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isScanningThis}
                        onClick={() => handleTriggerScan(lib, ScanType.FULL)}
                        className="h-8 whitespace-nowrap text-xs text-content-muted hover:text-content-primary cursor-pointer"
                        title="Re-scan all files, EXIF metadata, and missing thumbnails"
                      >
                        <Play className="h-3 w-3" />
                        <span>Full Scan</span>
                      </Button>

                      <Button
                        variant={lib.autoScan ? "subtle" : "ghost"}
                        size="sm"
                        onClick={() => void handleToggleAutoScan(lib)}
                        className="h-8 whitespace-nowrap text-xs cursor-pointer"
                        title={
                          lib.autoScan
                            ? "Disable automatic background scanning"
                            : "Enable automatic background scanning"
                        }
                      >
                        <Clock className="h-3.5 w-3.5" />
                        <span>
                          {lib.autoScan ? "Auto-Scan: On" : "Auto-Scan: Off"}
                        </span>
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isScanningThis}
                        onClick={() => setRegenTarget(lib)}
                        className="h-8 whitespace-nowrap text-xs text-content-muted hover:text-accent cursor-pointer"
                        title="Delete cached WebP thumbnails and regenerate them"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Rebuild Thumbs</span>
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Space ML Indexing Card (only shown when server ML integration is enabled) */}
      {mlStatus?.enabled && (
        <Card className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-accent-subtle text-accent flex items-center justify-center shrink-0">
                <Sparkles className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-content-primary">
                  ML Processing
                </h2>
                <p className="text-xs text-content-muted">
                  Visual search, face grouping, OCR text, and auto-tagging for{" "}
                  <span className="font-medium text-content-primary">
                    {activeSpace?.name || "Active Space"}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge variant={mlStatus.online ? "success" : "warning"}>
                {mlStatus.online
                  ? `ML Online · ${mlStatus.gpuName || mlStatus.device?.toUpperCase() || "Ready"}`
                  : "ML Offline"}
              </Badge>
              <button
                type="button"
                onClick={() => void loadMlStatus(true)}
                disabled={refreshingMl}
                title="Refresh ML processing status"
                className="h-7 w-7 rounded-full border border-border-subtle bg-canvas flex items-center justify-center text-content-muted hover:text-content-primary cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshingMl ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                {ML_MODULE_BY_ID.semantic.label}
              </span>
              <span className="font-mono font-semibold text-content-primary">
                {mlStatus.spaceStats.semanticEnabledInSpace
                  ? `${mlStatus.spaceStats.embeddedCount.toLocaleString()} / ${mlStatus.spaceStats.totalActiveMedia.toLocaleString()}`
                  : "Off in Space"}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                Semantic Pending
              </span>
              <span className="font-mono font-semibold text-accent">
                {mlStatus.spaceStats.semanticEnabledInSpace
                  ? mlStatus.spaceStats.pendingCount.toLocaleString()
                  : "Off in Space"}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                {ML_MODULE_BY_ID.faces.label}
              </span>
              <span className="font-mono font-semibold text-content-primary block">
                {mlStatus.spaceStats.facesEnabledInSpace
                  ? `${mlStatus.spaceStats.facesScannedCount.toLocaleString()} / ${mlStatus.spaceStats.totalPhotosInSpace.toLocaleString()}`
                  : "Off in Space"}
              </span>
              {mlStatus.spaceStats.facesEnabledInSpace && (
                <>
                  <span className="text-[10px] text-content-subtle block mt-0.5">
                    {mlStatus.spaceStats.peopleClustersCount.toLocaleString()} people
                  </span>
                  {mlStatus.spaceStats.unassignedFacesCount > 0 && (
                    <span className="text-[10px] text-content-subtle block">
                      {mlStatus.spaceStats.unassignedFacesCount.toLocaleString()}{" "}
                      single/unassigned
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                {ML_MODULE_BY_ID.ocr.label}
              </span>
              <span className="font-mono font-semibold text-content-primary">
                {mlStatus.spaceStats.ocrEnabledInSpace
                  ? `${mlStatus.spaceStats.ocrScannedCount.toLocaleString()} / ${mlStatus.spaceStats.totalPhotosInSpace.toLocaleString()}`
                  : "Off in Space"}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                {ML_MODULE_BY_ID.illustrationTagger.label}
              </span>
              <span className="font-mono font-semibold text-content-primary">
                {mlStatus.spaceStats.illustrationTaggerEnabledInSpace
                  ? `${mlStatus.spaceStats.illustrationTaggedCount.toLocaleString()} / ${mlStatus.spaceStats.totalPhotosInSpace.toLocaleString()}`
                  : "Off in Space"}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-canvas border border-border-subtle">
              <span className="text-[10px] text-content-muted block">
                {ML_MODULE_BY_ID.autoTags.label}
              </span>
              <span className="font-mono font-semibold text-content-primary">
                {mlStatus.spaceStats.autoTagsEnabledInSpace
                  ? `${mlStatus.spaceStats.autoTaggedCount.toLocaleString()} / ${mlStatus.spaceStats.totalActiveMedia.toLocaleString()}`
                  : "Off in Space"}
              </span>
            </div>
          </div>

          {canRunMl && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={mlBusy || !mlStatus.online}
                  title="Run enabled ML modules only on media that has not been processed yet"
                  onClick={async () => {
                    setMlBusy(true);
                    try {
                      const res = await api.ml.triggerIndex();
                      if (res.skippedDisabled) {
                        toastError(
                          "Enable an ML profile in this Space's settings first",
                        );
                      } else if (
                        res.queuedCount === 0 &&
                        res.facesQueuedCount === 0 &&
                        res.ocrQueuedCount === 0 &&
                        res.illustrationTaggedQueuedCount === 0 &&
                        res.autoTagsQueuedCount === 0
                      ) {
                        toastSuccess(
                          "All active media in this Space are already indexed",
                        );
                      } else {
                        toastSuccess(`Queued ${formatMlQueueToast(res)} items`);
                      }
                      await loadMlStatus();
                    } catch {
                      toastError("Failed to trigger ML indexing");
                    } finally {
                      setMlBusy(false);
                    }
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Index Pending</span>
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={mlBusy || !mlStatus.online}
                  title="Choose specific ML modules to force re-process across all active media"
                  onClick={() => {
                    const enabled: MlReindexModule[] = [];
                    if (mlStatus.spaceStats.semanticEnabledInSpace)
                      enabled.push("semantic");
                    if (mlStatus.spaceStats.autoTagsEnabledInSpace)
                      enabled.push("autoTags");
                    if (mlStatus.spaceStats.ocrEnabledInSpace)
                      enabled.push("ocr");
                    if (mlStatus.spaceStats.facesEnabledInSpace)
                      enabled.push("faces");
                    if (mlStatus.spaceStats.illustrationTaggerEnabledInSpace) {
                      enabled.push("illustrationTagger");
                    }
                    setSelectedReindexModules(enabled);
                    setReindexModalOpen(true);
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-index...</span>
                </Button>

                {mlStatus.spaceStats.facesEnabledInSpace && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={mlBusy}
                    title="Group similar unnamed or unassigned faces into People"
                    onClick={async () => {
                      setMlBusy(true);
                      try {
                        const res = await api.ml.clusterFaces();
                        toastSuccess(
                          `Grouped ${res.assignedCount} faces into ${res.newClustersCount} new group(s)`,
                        );
                        await loadMlStatus();
                      } catch {
                        toastError("Failed to group faces");
                      } finally {
                        setMlBusy(false);
                      }
                    }}
                  >
                    <span>Auto-Group Faces</span>
                  </Button>
                )}
              </div>

              {mlStatus.queueCounts.waiting > 0 ||
              mlStatus.queueCounts.active > 0 ? (
                <span className="text-[11px] font-mono text-content-muted">
                  Queue: {mlStatus.queueCounts.active} active ·{" "}
                  {mlStatus.queueCounts.waiting} waiting
                  {mlStatus.queuePaused ? " (Paused)" : ""}
                </span>
              ) : null}
            </div>
          )}
        </Card>
      )}

      {/* Add / Edit Library Modal */}
      <Modal
        isOpen={libraryModalOpen}
        onClose={() => {
          if (!isSubmitting) setLibraryModalOpen(false);
        }}
        title={editingTarget ? "Edit Library" : "Add Local Library Directory"}
        description={
          editingTarget
            ? "Rename this library or toggle automatic scanning. Directory path cannot be changed after registration."
            : undefined
        }
      >
        <form onSubmit={handleSaveLibrary} className="space-y-4">
          <Input
            label="Library Name"
            placeholder="e.g. Personal Photos, Sony A7IV Raw, Family Trips"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <Input
            label="Filesystem Directory Path (Absolute)"
            placeholder="e.g. /Users/vian/Pictures or /Volumes/Photos"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            disabled={Boolean(editingTarget)}
            required={!editingTarget}
            className={
              editingTarget ? "font-mono text-xs cursor-not-allowed" : undefined
            }
            helperText={
              editingTarget
                ? "Read-only after creation so indexed media, thumbnails, and albums stay intact."
                : undefined
            }
          />

          <div className="flex items-center gap-2 text-xs text-content-secondary pt-1">
            <input
              type="checkbox"
              id="autoScan"
              checked={autoScan}
              onChange={(e) => setAutoScan(e.target.checked)}
              className="rounded border-border-default bg-canvas text-accent focus:ring-accent"
            />
            <label htmlFor="autoScan" className="cursor-pointer select-none">
              Enable Auto-Scan (startup, live watcher & scheduled sync)
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-border-subtle">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLibraryModalOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {editingTarget
                ? isSubmitting
                  ? "Saving..."
                  : "Save Changes"
                : isSubmitting
                  ? "Registering..."
                  : "Add & Save"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteLibrary}
        title="Remove Library Registration?"
        description={`Are you sure you want to remove "${deleteTarget?.name}"? Your original photos and videos on disk will NOT be deleted or moved.`}
        confirmLabel="Remove"
        isLoading={isDeleting}
      />

      {/* Regenerate Thumbnails Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(regenTarget)}
        onClose={() => setRegenTarget(null)}
        onConfirm={handleRegenerateThumbnails}
        title="Regenerate Library Thumbnails?"
        description={`Delete cached WebP thumbnails for "${regenTarget?.name}" and queue fresh regeneration? Original files on disk, tags, albums, and ratings remain untouched.`}
        confirmLabel="Regenerate"
        isLoading={isRegenerating}
      />

      {/* Re-index ML Modal */}
      <Modal
        isOpen={reindexModalOpen}
        onClose={() => {
          if (!mlBusy) setReindexModalOpen(false);
        }}
        title="Re-index Space ML"
        description={`Select which active ML modules to reset and re-queue for "${activeSpace?.name || "Active Space"}". Original files and existing People names remain preserved.`}
      >
        <div className="space-y-4">
          {mlStatus && (
            <div className="space-y-2">
              {ML_MODULES.filter((opt) => {
                if (opt.module === "semantic")
                  return mlStatus.spaceStats.semanticEnabledInSpace;
                if (opt.module === "autoTags")
                  return mlStatus.spaceStats.autoTagsEnabledInSpace;
                if (opt.module === "ocr")
                  return mlStatus.spaceStats.ocrEnabledInSpace;
                if (opt.module === "faces")
                  return mlStatus.spaceStats.facesEnabledInSpace;
                return mlStatus.spaceStats.illustrationTaggerEnabledInSpace;
              }).map((opt) => {
                const checked = selectedReindexModules.includes(opt.module);
                return (
                  <label
                    key={opt.module}
                    className="flex items-start gap-3 rounded-xl border border-border-subtle bg-canvas p-3 text-xs cursor-pointer hover:border-border-hover transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedReindexModules((prev) =>
                          e.target.checked
                            ? Array.from(new Set([...prev, opt.module]))
                            : prev.filter((id) => id !== opt.module),
                        );
                      }}
                      className="mt-0.5 rounded border-border-default bg-surface text-accent focus:ring-accent"
                    />
                    <div>
                      <span className="font-semibold text-content-primary block">
                        {opt.label}
                      </span>
                      <span className="text-[11px] text-content-muted">
                        {opt.description}
                      </span>
                    </div>
                  </label>
                );
              })}

              {!mlStatus.spaceStats.semanticEnabledInSpace &&
                !mlStatus.spaceStats.autoTagsEnabledInSpace &&
                !mlStatus.spaceStats.ocrEnabledInSpace &&
                !mlStatus.spaceStats.facesEnabledInSpace &&
                !mlStatus.spaceStats.illustrationTaggerEnabledInSpace && (
                  <p className="text-xs text-content-muted py-2">
                    No ML modules are currently enabled in this Space&apos;s
                    settings.
                  </p>
                )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="outline"
              disabled={mlBusy}
              onClick={() => setReindexModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              isLoading={mlBusy}
              disabled={mlBusy || selectedReindexModules.length === 0}
              onClick={async () => {
                setMlBusy(true);
                try {
                  const res = await api.ml.reindex({
                    modules: selectedReindexModules,
                  });
                  if (res.skippedDisabled) {
                    toastError(
                      "Enable at least one ML module in Space settings first",
                    );
                  } else {
                    const summary = formatMlQueueToast(res);
                    toastSuccess(
                      summary
                        ? `Re-indexing queued: ${summary}`
                        : "ML status reset; no active items to queue",
                    );
                  }
                  setReindexModalOpen(false);
                  await loadMlStatus();
                } catch {
                  toastError("Failed to start ML re-indexing");
                } finally {
                  setMlBusy(false);
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Start Re-index</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
