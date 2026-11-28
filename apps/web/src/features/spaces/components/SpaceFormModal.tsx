import React, { useEffect, useState } from "react";
import {
  CreateSpaceInput,
  SpaceMlConfig,
  SpaceMlPreset,
  SpaceRecord,
  UpdateSpaceInput,
} from "@repo/contracts";
import { Sparkles } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import {
  ML_MODULES,
  SPACE_ML_PRESET_OPTIONS,
  presetToMlConfig,
} from "../../../common/constants/ml-modules";
import { useToast } from "../../../common/context/ToastContext";

interface SpaceFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingSpace?: SpaceRecord | null;
  onCreateSpace: (input: CreateSpaceInput) => Promise<SpaceRecord>;
  onUpdateSpace: (id: string, input: UpdateSpaceInput) => Promise<SpaceRecord>;
}

export const SpaceFormModal: React.FC<SpaceFormModalProps> = ({
  isOpen,
  onClose,
  editingSpace,
  onCreateSpace,
  onUpdateSpace,
}) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const isEditing = Boolean(editingSpace);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [mlConfig, setMlConfig] = useState<SpaceMlConfig>(() =>
    presetToMlConfig(SpaceMlPreset.OFF),
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (editingSpace) {
      setName(editingSpace.name);
      setDescription(editingSpace.description || "");
      setMlConfig(editingSpace.mlConfig ?? presetToMlConfig(SpaceMlPreset.OFF));
    } else {
      setName("");
      setDescription("");
      setMlConfig(presetToMlConfig(SpaceMlPreset.OFF));
    }
  }, [isOpen, editingSpace]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      if (editingSpace) {
        await onUpdateSpace(editingSpace.id, {
          name: name.trim(),
          description: description.trim() || null,
          mlPreset: mlConfig.preset,
          mlConfig,
        });
        toastSuccess(`Space "${name.trim()}" updated`);
      } else {
        const created = await onCreateSpace({
          name: name.trim(),
          description: description.trim() || null,
          mlPreset: mlConfig.preset,
          mlConfig,
        });
        toastSuccess(`Space "${created.name}" created and selected`);
      }
      onClose();
    } catch (err: unknown) {
      toastError(
        err instanceof Error
          ? err.message
          : isEditing
            ? "Failed to update Space"
            : "Failed to create Space",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title={isEditing ? `Edit "${editingSpace?.name}"` : "Create New Space"}
      description="Each Space isolates its libraries, albums, people, tags, and ML indexing profile. Original files on disk are never moved."
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Space Name"
          placeholder="e.g., Photography, Work Archive, Illustrations"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoFocus
        />

        <Input
          label="Description (optional)"
          placeholder="Short note about what belongs in this Space"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div className="space-y-2.5 pt-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-content-primary">
            <Sparkles className="h-3.5 w-3.5 text-accent" />
            <span>ML Indexing Profile</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SPACE_ML_PRESET_OPTIONS.map((opt) => {
              const active = mlConfig.preset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMlConfig((prev) => presetToMlConfig(opt.id, prev))}
                  className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? "border-accent bg-accent-subtle/60"
                      : "border-border-subtle bg-canvas hover:border-border-hover hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold ${
                        active ? "text-accent" : "text-content-primary"
                      }`}
                    >
                      {opt.label}
                    </span>
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        active ? "bg-accent" : "bg-border-default"
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-content-muted mt-0.5 leading-snug">
                    {opt.hint}
                  </p>
                </button>
              );
            })}
          </div>

          {mlConfig.preset === SpaceMlPreset.CUSTOM && (
            <div className="rounded-xl border border-border-subtle bg-canvas p-3 space-y-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-content-muted block">
                Custom ML Modules
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-content-secondary">
                {ML_MODULES.map(({ configKey, label }) => (
                  <label
                    key={configKey}
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-surface-hover cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={mlConfig[configKey]}
                      onChange={(e) =>
                        setMlConfig((prev) => ({
                          ...prev,
                          [configKey]: e.target.checked,
                        }))
                      }
                      className="rounded border-border-default bg-surface text-accent focus:ring-accent"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={submitting}
            className="cursor-pointer"
          >
            Cancel
          </Button>
          <Button type="submit" isLoading={submitting} className="cursor-pointer">
            {isEditing ? "Save Changes" : "Create Space"}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
