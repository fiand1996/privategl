import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SpaceMlPreset, SpaceRecord, SpaceRole } from "@repo/contracts";
import {
  Bot,
  CheckCircle2,
  FolderSync,
  HardDrive,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import {
  ML_MODULES,
  SPACE_ML_PRESET_BY_ID,
} from "../../common/constants/ml-modules";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { SpaceFormModal } from "./components/SpaceFormModal";
import { SpaceAssistantPolicyModal } from "./components/SpaceAssistantPolicyModal";

export const SpacesView: React.FC = () => {
  const navigate = useNavigate();
  const { success: toastSuccess, error: toastError } = useToast();
  const {
    spaces,
    activeSpaceId,
    isLoading,
    selectSpace,
    createSpace,
    updateSpace,
    deleteSpace,
  } = useSpace();

  const [formOpen, setFormOpen] = useState(false);
  const [editingSpace, setEditingSpace] = useState<SpaceRecord | null>(null);
  const [policySpace, setPolicySpace] = useState<SpaceRecord | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SpaceRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const ownedSpacesCount = useMemo(
    () => spaces.filter((s) => s.role === SpaceRole.OWNER).length,
    [spaces],
  );

  const openCreateModal = () => {
    setEditingSpace(null);
    setFormOpen(true);
  };

  const openEditModal = (space: SpaceRecord) => {
    setEditingSpace(space);
    setFormOpen(true);
  };

  const handleSetDefault = async (space: SpaceRecord) => {
    if (savingId) return;
    setSavingId(space.id);
    try {
      await updateSpace(space.id, { isDefault: true });
      toastSuccess(`"${space.name}" is now your default Space`);
    } catch (err: unknown) {
      toastError(
        err instanceof Error ? err.message : "Failed to set default Space",
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteSpace(deleteTarget.id);
      toastSuccess(`Space "${deleteTarget.name}" removed (disk files preserved)`);
      setDeleteTarget(null);
    } catch (err: unknown) {
      toastError(err instanceof Error ? err.message : "Failed to delete Space");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-content-primary flex items-center gap-2.5">
              <Layers className="h-6 w-6 text-accent" />
              Spaces
            </h1>
            <Badge variant="outline" className="font-semibold">
              {spaces.length} {spaces.length === 1 ? "space" : "spaces"}
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-content-secondary mt-1">
            Switch between isolated Spaces, organize media domains, and configure ML indexing profiles. Original files on disk are never touched.
          </p>
        </div>

        <Button
          onClick={openCreateModal}
          className="flex items-center gap-2 self-start sm:self-auto cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Space
        </Button>
      </div>

      {/* Spaces Grid */}
      {isLoading && spaces.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-52 w-full rounded-2xl" />
          <Skeleton className="h-52 w-full rounded-2xl" />
        </div>
      ) : spaces.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="No Spaces found"
          description="Create your first Space to register libraries and organize media collections."
          actionLabel="New Space"
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {spaces.map((space) => {
            const isActive = space.id === activeSpaceId;
            const isOwner = space.role === SpaceRole.OWNER;
            const canDelete = isOwner && ownedSpacesCount > 1;
            const preset = space.mlConfig?.preset ?? SpaceMlPreset.OFF;
            const presetMeta = SPACE_ML_PRESET_BY_ID[preset];
            const enabledModules = ML_MODULES.filter((mod) =>
              Boolean(space.mlConfig?.[mod.configKey]),
            );

            return (
              <Card
                key={space.id}
                className={`flex flex-col justify-between gap-4 transition-colors ${
                  isActive
                    ? "border-accent bg-accent-subtle/20"
                    : "border-border-subtle bg-surface hover:border-border-hover"
                }`}
              >
                <div className="space-y-3.5">
                  {/* Card Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 border ${
                          isActive
                            ? "bg-accent/15 text-accent border-accent-border"
                            : "bg-canvas text-content-muted border-border-subtle"
                        }`}
                      >
                        <Layers className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h2 className="text-base font-semibold text-content-primary truncate">
                            {space.name}
                          </h2>
                          {isActive && <Badge variant="success">Active</Badge>}
                          {space.isDefault && <Badge variant="outline">Default</Badge>}
                          <Badge variant="default" className="capitalize">
                            {space.role}
                          </Badge>
                        </div>
                        {space.description ? (
                          <p className="text-xs text-content-muted mt-1 line-clamp-2">
                            {space.description}
                          </p>
                        ) : (
                          <p className="text-xs text-content-subtle mt-1 italic">
                            No description
                          </p>
                        )}
                      </div>
                    </div>

                    {isOwner && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!space.isDefault && (
                          <button
                            type="button"
                            onClick={() => void handleSetDefault(space)}
                            disabled={savingId === space.id}
                            className="p-1.5 rounded-lg text-content-muted hover:text-warning hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50"
                            title="Set as default Space"
                          >
                            <Star className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPolicySpace(space)}
                          className="p-1.5 rounded-lg text-content-muted hover:text-accent hover:bg-surface-hover transition-colors cursor-pointer"
                          title="AI Assistant Policy"
                        >
                          <Bot className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(space)}
                          className="p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                          title="Edit Space"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!canDelete}
                          onClick={() => setDeleteTarget(space)}
                          className="p-1.5 rounded-lg text-content-muted hover:text-danger hover:bg-danger-subtle disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                          title={
                            canDelete
                              ? "Delete Space (disk files remain untouched)"
                              : "Cannot delete your last owned Space"
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* ML Profile Breakdown */}
                  <div className="rounded-xl border border-border-subtle bg-canvas p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-content-secondary">
                        <Sparkles className="h-3.5 w-3.5 text-accent" />
                        ML Profile
                      </span>
                      <Badge
                        variant={preset === SpaceMlPreset.OFF ? "outline" : "info"}
                      >
                        {presetMeta?.label ?? preset}
                      </Badge>
                    </div>

                    {enabledModules.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {enabledModules.map((mod) => (
                          <span
                            key={mod.module}
                            className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-[11px] font-medium text-content-secondary"
                          >
                            {mod.label}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-content-subtle">
                        Manual organization & FTS5 text search only
                      </p>
                    )}
                  </div>
                </div>

                {/* Footer Stats & Actions */}
                <div className="pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4 text-xs text-content-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <HardDrive className="h-3.5 w-3.5 text-content-subtle" />
                      <strong className="font-semibold text-content-primary tabular-nums">
                        {space.libraryCount}
                      </strong>{" "}
                      {space.libraryCount === 1 ? "library" : "libraries"}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-content-subtle" />
                      <strong className="font-semibold text-content-primary tabular-nums">
                        {space.memberCount}
                      </strong>{" "}
                      {space.memberCount === 1 ? "member" : "members"}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isActive ? (
                      <>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-success mr-1">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Selected
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => navigate("/libraries")}
                          className="cursor-pointer"
                        >
                          <FolderSync className="h-3.5 w-3.5" />
                          Libraries
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          selectSpace(space.id);
                          toastSuccess(`Switched to "${space.name}"`);
                        }}
                        className="cursor-pointer"
                      >
                        Switch to Space
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <SpaceFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        editingSpace={editingSpace}
        onCreateSpace={createSpace}
        onUpdateSpace={updateSpace}
      />

      {/* Space AI Assistant Policy Modal */}
      <SpaceAssistantPolicyModal
        isOpen={Boolean(policySpace)}
        spaceId={policySpace?.id ?? null}
        spaceName={policySpace?.name}
        onClose={() => setPolicySpace(null)}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete Space?"
        description={`Remove "${deleteTarget?.name}" from PrivateGL? Original media files on disk will NOT be deleted or modified.`}
        confirmLabel="Delete Space"
        isDestructive
        isLoading={deleting}
      />
    </div>
  );
};
