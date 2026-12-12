import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Camera,
  Check,
  CopyCheck,
  EyeOff,
  FileSearch,
  Layers,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  DuplicatesResponse,
  MediaDeletedSseData,
  MediaItemRecord,
  MediaType,
  MediaUpdatedReason,
  MediaUpdatedSseData,
  NearDuplicateKind,
  NearDuplicatesResponse,
  PixelDuplicatesResponse,
  SpaceRole,
  SseEventType,
} from "@repo/contracts";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useSpace } from "../../context/SpaceContext";
import { api } from "../../common/lib/api-client";
import { LightboxModal } from "../photos/LightboxModal";
import {
  HoverMediaPreview,
  MediaTypeBadge,
  isAnimatedImage,
  useHoverPlay,
} from "../photos/components/HoverMediaPreview";

type DuplicateTab = "exact" | "pixel" | "near";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export const DuplicatesView: React.FC = () => {
  const navigate = useNavigate();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const canEdit =
    !activeSpace ||
    activeSpace.role === SpaceRole.OWNER ||
    activeSpace.role === SpaceRole.EDITOR;

  const [tab, setTab] = useState<DuplicateTab>("exact");
  const [exactData, setExactData] = useState<DuplicatesResponse | null>(null);
  const [pixelData, setPixelData] = useState<PixelDuplicatesResponse | null>(null);
  const [nearData, setNearData] = useState<NearDuplicatesResponse | null>(null);
  const [loadingExact, setLoadingExact] = useState(true);
  const [loadingPixel, setLoadingPixel] = useState(false);
  const [loadingNear, setLoadingNear] = useState(false);
  const [hashing, setHashing] = useState(false);
  const [backfillingPhash, setBackfillingPhash] = useState(false);
  const [dismissingGroupId, setDismissingGroupId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const loadExactDuplicates = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingExact(true);
      try {
        const exactRes = await api.explore.getDuplicates();
        setExactData(exactRes);
      } catch {
        toastError("Failed to load exact duplicates");
      } finally {
        setLoadingExact(false);
      }
    },
    [toastError],
  );

  const loadPixelDuplicates = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingPixel(true);
      try {
        const pixelRes = await api.explore.getPixelDuplicates();
        setPixelData(pixelRes);
      } catch {
        toastError("Failed to load pixel-identical duplicates");
      } finally {
        setLoadingPixel(false);
      }
    },
    [toastError],
  );

  const loadNearDuplicates = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingNear(true);
      try {
        const nearRes = await api.explore.getNearDuplicates();
        setNearData(nearRes);
      } catch {
        toastError("Failed to load near-duplicate media");
      } finally {
        setLoadingNear(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    void loadExactDuplicates();
  }, [loadExactDuplicates]);

  useEffect(() => {
    if (tab === "pixel" && pixelData === null) {
      void loadPixelDuplicates();
    } else if (tab === "near" && nearData === null) {
      void loadNearDuplicates();
    }
  }, [loadNearDuplicates, loadPixelDuplicates, nearData, pixelData, tab]);

  const loading =
    tab === "exact"
      ? loadingExact && !exactData
      : tab === "pixel"
        ? loadingPixel && !pixelData
        : loadingNear && !nearData;

  const activeGroups = useMemo(() => {
    if (tab === "exact") {
      return exactData?.groups ?? [];
    }
    if (tab === "pixel") {
      return pixelData?.groups ?? [];
    }
    return nearData?.groups ?? [];
  }, [exactData, nearData, pixelData, tab]);

  const allItems = useMemo(
    () => activeGroups.flatMap((g) => g.items),
    [activeGroups],
  );

  const handleTabChange = (nextTab: DuplicateTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAutoSelectExtras = () => {
    const extras = new Set<string>();
    for (const group of activeGroups) {
      // Keep item[0] (oldest exact copy or highest-res near-duplicate), select all others
      for (let i = 1; i < group.items.length; i++) {
        extras.add(group.items[i].id);
      }
    }
    setSelectedIds(extras);
  };

  const refreshAfterMutation = useCallback(async () => {
    if (tab === "exact") {
      setPixelData(null);
      setNearData(null);
      await loadExactDuplicates(true);
    } else if (tab === "pixel") {
      setExactData(null);
      setNearData(null);
      await loadPixelDuplicates(true);
    } else {
      setExactData(null);
      setPixelData(null);
      await loadNearDuplicates(true);
    }
  }, [loadExactDuplicates, loadNearDuplicates, loadPixelDuplicates, tab]);

  const sseRefreshTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (sseRefreshTimerRef.current !== null) {
        window.clearTimeout(sseRefreshTimerRef.current);
      }
    };
  }, []);

  const scheduleSseRefresh = useCallback(() => {
    if (sseRefreshTimerRef.current !== null) {
      window.clearTimeout(sseRefreshTimerRef.current);
    }
    sseRefreshTimerRef.current = window.setTimeout(() => {
      sseRefreshTimerRef.current = null;
      void refreshAfterMutation();
    }, 250);
  }, [refreshAfterMutation]);

  useSSE({
    onEvent: {
      [SseEventType.MEDIA_DELETED]: (raw: unknown) => {
        const data = (raw ?? {}) as MediaDeletedSseData;
        if (data.spaceId && activeSpace?.id && data.spaceId !== activeSpace.id) {
          return;
        }
        scheduleSseRefresh();
      },
      [SseEventType.MEDIA_UPDATED]: (raw: unknown) => {
        const data = (raw ?? {}) as MediaUpdatedSseData;
        if (data.spaceId && activeSpace?.id && data.spaceId !== activeSpace.id) {
          return;
        }
        const reasons = data.reasons ?? [];
        const affectsDuplicates =
          reasons.includes(MediaUpdatedReason.TRASH) ||
          reasons.includes(MediaUpdatedReason.ARCHIVE) ||
          reasons.includes(MediaUpdatedReason.EDIT);
        if (!affectsDuplicates) {
          const targetIds = data.mediaIds ?? (data.id ? [data.id] : []);
          const currentIds = new Set(allItems.map((i) => i.id));
          if (targetIds.length > 0 && !targetIds.some((id) => currentIds.has(id))) {
            return;
          }
        }
        scheduleSseRefresh();
      },
    },
  });

  const handleBackfillHashes = async () => {
    if (hashing) return;
    setHashing(true);
    try {
      const res = await api.explore.backfillHashes();
      toastSuccess(`Indexed hashes for ${res.updatedCount} item(s)`);
      await loadExactDuplicates(true);
    } catch {
      toastError("Failed to compute missing file hashes");
    } finally {
      setHashing(false);
    }
  };

  const handleBackfillPerceptualHashes = async () => {
    if (backfillingPhash) return;
    setBackfillingPhash(true);
    try {
      const res = await api.explore.backfillPerceptualHashes();
      toastSuccess(
        `Scanned ${res.scannedCount.toLocaleString()} photo(s) (${res.updatedCount.toLocaleString()} indexed)`,
      );
      await loadPixelDuplicates(true);
    } catch {
      toastError("Failed to scan perceptual hashes");
    } finally {
      setBackfillingPhash(false);
    }
  };

  const handleDismissGroup = async (groupId: string, mediaIds: string[]) => {
    if (dismissingGroupId || mediaIds.length < 2) return;
    setDismissingGroupId(groupId);
    try {
      await api.explore.dismissDuplicateGroup({ mediaIds });
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of mediaIds) next.delete(id);
        return next;
      });
      toastSuccess("Group dismissed as not duplicate");
      await refreshAfterMutation();
    } catch {
      toastError("Failed to dismiss duplicate group");
    } finally {
      setDismissingGroupId(null);
    }
  };

  const handleMoveSelectedToTrash = async () => {
    if (selectedIds.size === 0 || busy) return;
    setBusy(true);
    const ids = Array.from(selectedIds);
    try {
      await api.photos.bulkUpdate({ ids, isTrashed: true });
      setSelectedIds(new Set());
      toastSuccess(`Moved ${ids.length} item(s) to Trash`);
      await refreshAfterMutation();
    } catch {
      toastError("Failed to move selected items to Trash");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelectedForever = async () => {
    if (selectedIds.size === 0 || busy) return;
    setBusy(true);
    const ids = Array.from(selectedIds);
    try {
      const res = await api.photos.permanentlyDelete(ids);
      setConfirmDeleteOpen(false);
      setSelectedIds(new Set());
      toastSuccess(
        `Permanently deleted ${res.deletedCount} item(s) (${formatBytes(res.freedBytes)} freed)`,
      );
      await refreshAfterMutation();
    } catch {
      toastError("Failed to permanently delete selected items");
    } finally {
      setBusy(false);
    }
  };

  const summaryGroups =
    tab === "exact"
      ? (exactData?.totalGroups ?? 0)
      : tab === "pixel"
        ? (pixelData?.totalGroups ?? 0)
        : (nearData?.totalGroups ?? 0);
  const summaryExtras =
    tab === "exact"
      ? (exactData?.totalDuplicateFiles ?? 0)
      : tab === "pixel"
        ? (pixelData?.totalExtraItems ?? 0)
        : (nearData?.totalExtraItems ?? 0);
  const summaryBytes =
    tab === "exact"
      ? (exactData?.totalReclaimableBytes ?? 0)
      : tab === "pixel"
        ? (pixelData?.totalReclaimableBytes ?? 0)
        : (nearData?.totalReclaimableBytes ?? 0);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 pb-24">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate("/explore")}
            className="mt-0.5 h-9 w-9 shrink-0 rounded-full border border-border-default bg-surface hover:bg-surface-hover flex items-center justify-center text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
            title="Back to Explore"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2">
              <CopyCheck className="h-6 w-6 text-accent" />
              <span>Duplicate Finder</span>
            </h1>
            <p className="text-xs sm:text-sm text-content-muted mt-0.5">
              {tab === "exact"
                ? "Exact SHA-256 content duplicates across your active Space"
                : tab === "pixel"
                  ? "Pixel-identical photos across different resolutions, formats, or metadata (no ML required)"
                  : "Visually similar photos (ML) and rapid camera burst shots"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && tab === "exact" && exactData && exactData.unhashedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              isLoading={hashing}
              onClick={() => void handleBackfillHashes()}
            >
              <FileSearch className="h-3.5 w-3.5" />
              <span>Index {exactData.unhashedCount.toLocaleString()} Unhashed</span>
            </Button>
          )}

          {canEdit && tab === "pixel" && pixelData && pixelData.unhashedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              isLoading={backfillingPhash}
              onClick={() => void handleBackfillPerceptualHashes()}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Scan {pixelData.unhashedCount.toLocaleString()} Photos</span>
            </Button>
          )}

          {canEdit && activeGroups.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={handleAutoSelectExtras}
            >
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              <span>Auto-Select Extras</span>
            </Button>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => handleTabChange("exact")}
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "exact"
              ? "border-accent-border bg-accent-subtle text-accent"
              : "border-border-default bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
        >
          <CopyCheck className="h-3.5 w-3.5" />
          <span>Exact Duplicates</span>
          {exactData && (
            <span className="font-mono text-[11px] opacity-80">
              ({exactData.totalGroups})
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange("pixel")}
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "pixel"
              ? "border-accent-border bg-accent-subtle text-accent"
              : "border-border-default bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Same Image</span>
          {pixelData && (
            <span className="font-mono text-[11px] opacity-80">
              ({pixelData.totalGroups})
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleTabChange("near")}
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
            tab === "near"
              ? "border-accent-border bg-accent-subtle text-accent"
              : "border-border-default bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Near-Duplicates &amp; Burst</span>
          {nearData && (
            <span className="font-mono text-[11px] opacity-80">
              ({nearData.totalGroups})
            </span>
          )}
        </button>
      </div>

      {/* Summary Strip */}
      {!loading && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card className="p-4">
            <span className="text-[11px] font-medium text-content-muted uppercase tracking-wider">
              {tab === "exact"
                ? "Duplicate Groups"
                : tab === "pixel"
                  ? "Same Image Groups"
                  : "Similar / Burst Groups"}
            </span>
            <div className="text-xl font-bold text-content-primary mt-1">
              {summaryGroups.toLocaleString()}
            </div>
          </Card>
          <Card className="p-4">
            <span className="text-[11px] font-medium text-content-muted uppercase tracking-wider">
              Extra Copies
            </span>
            <div className="text-xl font-bold text-content-primary mt-1">
              {summaryExtras.toLocaleString()}
            </div>
          </Card>
          <Card className="p-4">
            <span className="text-[11px] font-medium text-content-muted uppercase tracking-wider">
              Reclaimable Space
            </span>
            <div className="text-xl font-bold text-accent mt-1">
              {formatBytes(summaryBytes)}
            </div>
          </Card>
        </div>
      )}

      {tab === "near" && nearData && !nearData.hasEmbeddings && (
        <div className="rounded-2xl border border-border-default bg-surface px-4 py-3 text-xs text-content-muted flex items-center gap-2">
          <Camera className="h-4 w-4 text-accent shrink-0" />
          <span>
            Showing timestamp-based burst shots only. Enable ML Visual Search embeddings to also detect visually similar or re-compressed duplicates.
          </span>
        </div>
      )}

      {/* Selection Bar */}
      {selectedIds.size > 0 && (
        <div className="sticky top-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-default bg-elevated/95 px-4 py-3 shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-2">
            <Badge variant="info">{selectedIds.size} selected</Badge>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-xs font-medium text-content-muted hover:text-content-primary cursor-pointer"
            >
              Clear
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void handleMoveSelectedToTrash()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Move to Trash</span>
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => setConfirmDeleteOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete Forever</span>
            </Button>
          </div>
        </div>
      )}

      {/* Body */}
      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-2xl" />
          ))}
        </div>
      ) : tab === "exact" ? (
        !exactData || exactData.groups.length === 0 ? (
          <EmptyState
            icon={<CopyCheck className="h-8 w-8 text-accent" />}
            title="No exact duplicates found"
            description={
              exactData && exactData.unhashedCount > 0
                ? `${exactData.unhashedCount.toLocaleString()} existing item(s) don't have a SHA-256 hash yet. Click "Index Unhashed" above to scan them.`
                : "All hashed media files in this Space are unique."
            }
          />
        ) : (
          <div className="space-y-5">
            {exactData.groups.map((group) => (
              <Card key={group.hash} className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Badge variant="default">{group.count} copies</Badge>
                    <span className="text-xs font-mono text-content-muted">
                      SHA-256: {group.hash.slice(0, 14)}…
                    </span>
                  </div>
                  <div className="text-xs text-content-secondary">
                    Each:{" "}
                    <strong className="text-content-primary">
                      {formatBytes(group.sizeBytes)}
                    </strong>{" "}
                    · Reclaimable:{" "}
                    <strong className="text-accent">
                      {formatBytes(group.reclaimableBytes)}
                    </strong>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {group.items.map((item, idx) => (
                    <DuplicateItemTile
                      key={item.id}
                      item={item}
                      keepLabel="Keep"
                      extraLabel="Duplicate"
                      isOriginal={idx === 0}
                      isSelected={selectedIds.has(item.id)}
                      onToggleSelect={() => toggleSelect(item.id)}
                      onPreview={() => setLightboxPhoto(item)}
                    />
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : tab === "pixel" ? (
        !pixelData || pixelData.groups.length === 0 ? (
          <EmptyState
            icon={<Layers className="h-8 w-8 text-accent" />}
            title="No pixel-identical duplicates found"
            description={
              pixelData && pixelData.unhashedCount > 0
                ? `${pixelData.unhashedCount.toLocaleString()} photo(s) haven't been perceptually scanned yet. Click "Scan Photos" above to detect different-resolution or re-compressed copies.`
                : "No different-resolution, re-compressed, or different-metadata copies of the same image were found in this Space."
            }
          />
        ) : (
          <div className="space-y-5">
            {pixelData.groups.map((group) => (
              <Card key={group.id} className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <Badge variant="info">
                      Pixel Match · {(group.similarity * 100).toFixed(1)}%
                    </Badge>
                    <span className="text-xs text-content-muted">
                      {group.count} copies
                    </span>
                    <span className="text-[11px] font-mono text-content-subtle">
                      pHash: {group.perceptualHash.slice(0, 12)}…
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-content-secondary">
                      Reclaimable:{" "}
                      <strong className="text-accent">
                        {formatBytes(group.reclaimableBytes)}
                      </strong>
                    </span>
                    {canEdit && (
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={dismissingGroupId === group.id}
                        disabled={Boolean(dismissingGroupId)}
                        title="Keep all items in this group and hide it from future scans"
                        onClick={() =>
                          void handleDismissGroup(
                            group.id,
                            group.items.map((item) => item.id),
                          )
                        }
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Not a Duplicate</span>
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {group.items.map((item, idx) => (
                    <DuplicateItemTile
                      key={item.id}
                      item={item}
                      keepLabel="Keep Best"
                      extraLabel="Copy"
                      isOriginal={idx === 0}
                      isSelected={selectedIds.has(item.id)}
                      onToggleSelect={() => toggleSelect(item.id)}
                      onPreview={() => setLightboxPhoto(item)}
                    />
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : !nearData || nearData.groups.length === 0 ? (
        <EmptyState
          icon={<Sparkles className="h-8 w-8 text-accent" />}
          title="No near-duplicates or burst shots found"
          description={
            nearData?.hasEmbeddings
              ? "No visually similar pairs or rapid burst shots detected in this Space."
              : "No rapid camera burst shots detected yet."
          }
        />
      ) : (
        <div className="space-y-5">
          {nearData.groups.map((group) => (
            <Card key={group.id} className="p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Badge
                    variant={
                      group.kind === NearDuplicateKind.VISUAL ? "info" : "default"
                    }
                  >
                    {group.kind === NearDuplicateKind.VISUAL
                      ? `Visual Match${group.similarity ? ` · ${Math.round(group.similarity * 100)}%` : ""}`
                      : "Burst Shot"}
                  </Badge>
                  <span className="text-xs text-content-muted">
                    {group.count} photos
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-content-secondary">
                    Reclaimable:{" "}
                    <strong className="text-accent">
                      {formatBytes(group.reclaimableBytes)}
                    </strong>
                  </span>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={dismissingGroupId === group.id}
                      disabled={Boolean(dismissingGroupId)}
                      title="Keep all items in this group and hide it from future scans"
                      onClick={() =>
                        void handleDismissGroup(
                          group.id,
                          group.items.map((item) => item.id),
                        )
                      }
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>Not a Duplicate</span>
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {group.items.map((item, idx) => (
                  <DuplicateItemTile
                    key={item.id}
                    item={item}
                    keepLabel="Keep Best"
                    extraLabel={
                      group.kind === NearDuplicateKind.VISUAL
                        ? "Similar"
                        : "Burst"
                    }
                    isOriginal={idx === 0}
                    isSelected={selectedIds.has(item.id)}
                    onToggleSelect={() => toggleSelect(item.id)}
                    onPreview={() => setLightboxPhoto(item)}
                  />
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={() => void handleDeleteSelectedForever()}
        title="Permanently Delete Selected Items?"
        description={`${selectedIds.size} selected file(s) will be permanently deleted from disk. This action cannot be undone.`}
        confirmLabel="Delete Forever"
        isDestructive={true}
        isLoading={busy}
      />

      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allItems}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(p) => setLightboxPhoto(p)}
          onPhotoUpdated={() => void refreshAfterMutation()}
          onPhotoRemoved={() => void refreshAfterMutation()}
        />
      )}
    </div>
  );
};

interface DuplicateItemTileProps {
  item: MediaItemRecord;
  keepLabel: string;
  extraLabel: string;
  isOriginal: boolean;
  isSelected: boolean;
  onToggleSelect: () => void;
  onPreview: () => void;
}

const DuplicateItemTile: React.FC<DuplicateItemTileProps> = ({
  item,
  keepLabel,
  extraLabel,
  isOriginal,
  isSelected,
  onToggleSelect,
  onPreview,
}) => {
  const canHoverPlay = item.mediaType === MediaType.VIDEO || isAnimatedImage(item);
  const { shouldPlay, onMouseEnter, onMouseLeave } = useHoverPlay(canHoverPlay);

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`group flex flex-col overflow-hidden rounded-xl border bg-surface transition-all ${
        isSelected
          ? "border-accent ring-2 ring-accent/70"
          : "border-border-subtle hover:border-border-hover"
      }`}
    >
      <div
        onClick={onPreview}
        className="relative aspect-square w-full overflow-hidden bg-muted cursor-pointer"
      >
        <HoverMediaPreview
          item={item}
          thumbnailSize="small"
          shouldPlay={shouldPlay}
          className="h-full w-full object-cover"
        />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect();
          }}
          aria-label={`Select ${item.filename}`}
          className={`absolute top-2 left-2 z-10 flex h-6 w-6 items-center justify-center rounded-full border transition-all cursor-pointer ${
            isSelected
              ? "border-accent bg-accent text-accent-foreground shadow-sm"
              : "border-border-strong bg-canvas/80 text-content-primary backdrop-blur-xs hover:border-accent"
          }`}
        >
          {isSelected && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
        </button>

        <div className="absolute top-2 right-2 z-10">
          <Badge variant={isOriginal ? "success" : "warning"}>
            {isOriginal ? keepLabel : extraLabel}
          </Badge>
        </div>

        <MediaTypeBadge item={item} variant="folder" />
      </div>

      <div className="p-2.5 space-y-0.5 bg-surface border-t border-border-subtle">
        <div
          className="text-xs font-medium text-content-primary truncate"
          title={item.filename}
        >
          {item.filename}
        </div>
        <div className="text-[10px] font-mono text-content-secondary truncate">
          {item.width && item.height ? `${item.width}×${item.height} · ` : ""}
          {formatBytes(item.sizeBytes)}
        </div>
        <div
          className="text-[10px] font-mono text-content-muted truncate"
          title={item.relativePath}
        >
          {item.relativePath}
        </div>
      </div>
    </div>
  );
};
