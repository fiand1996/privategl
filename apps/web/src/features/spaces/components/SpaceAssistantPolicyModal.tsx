import React, { useEffect, useState } from "react";
import {
  AssistantProviderConfig,
  SpaceAssistantPolicy,
} from "@repo/contracts";
import { Bot } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

interface SpaceAssistantPolicyModalProps {
  isOpen: boolean;
  spaceId: string | null;
  spaceName?: string;
  onClose: () => void;
  onSaved?: (policy: SpaceAssistantPolicy) => void;
}

export const SpaceAssistantPolicyModal: React.FC<
  SpaceAssistantPolicyModalProps
> = ({ isOpen, spaceId, spaceName, onClose, onSaved }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [policy, setPolicy] = useState<SpaceAssistantPolicy>({
    enabled: true,
    preferredProviderId: null,
    allowExternalProviders: true,
    allowVisionImages: false,
    allowActionProposals: true,
  });
  const [providers, setProviders] = useState<AssistantProviderConfig[]>([]);

  useEffect(() => {
    if (!isOpen || !spaceId) return;
    let active = true;
    setLoading(true);

    Promise.all([
      api.assistant.getSpacePolicy(spaceId),
      api.assistant.getStatus().catch(() => null),
    ])
      .then(([pol, status]) => {
        if (!active) return;
        setPolicy(pol);
        setProviders(status?.availableProviders ?? []);
      })
      .catch((err) => {
        if (!active) return;
        toastError(
          "Failed to load Space assistant policy",
          err instanceof Error ? err.message : "Unknown error"
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, spaceId, toastError]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!spaceId) return;
    setSaving(true);
    try {
      const updated = await api.assistant.updateSpacePolicy(policy, spaceId);
      toastSuccess("Space AI Assistant policy updated");
      onSaved?.(updated);
      onClose();
    } catch (err) {
      toastError(
        "Failed to update policy",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`AI Assistant Policy${spaceName ? ` · ${spaceName}` : ""}`}
      description="Control whether this Space can use external AI providers, vision image sharing, and action proposals."
      maxWidth="md"
    >
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 rounded-xl" />
          <Skeleton className="h-24 rounded-xl" />
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="rounded-2xl border border-border-subtle bg-surface p-3.5 space-y-3">
            <label className="flex items-start gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={policy.enabled}
                onChange={(e) =>
                  setPolicy((p) => ({ ...p, enabled: e.target.checked }))
                }
                className="mt-0.5 accent-accent"
              />
              <div>
                <div className="font-semibold text-content-primary flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5 text-accent" />
                  Enable AI Assistant in this Space
                </div>
                <p className="text-[11px] text-content-muted mt-0.5">
                  Allow Space members to chat with the AI assistant using Space media.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={policy.allowExternalProviders}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    allowExternalProviders: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-accent"
              />
              <div>
                <div className="font-semibold text-content-primary">
                  Allow External Cloud Providers
                </div>
                <p className="text-[11px] text-content-muted mt-0.5">
                  Turn off to restrict this Space strictly to local/self-hosted AI servers.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={policy.allowVisionImages}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    allowVisionImages: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-accent"
              />
              <div>
                <div className="font-semibold text-content-primary">
                  Allow Vision Thumbnail Attachments
                </div>
                <p className="text-[11px] text-content-muted mt-0.5">
                  Allow sending small/medium thumbnails when asking visual questions about attached media.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={policy.allowActionProposals}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    allowActionProposals: e.target.checked,
                  }))
                }
                className="mt-0.5 accent-accent"
              />
              <div>
                <div className="font-semibold text-content-primary">
                  Allow Proposed Gallery Actions
                </div>
                <p className="text-[11px] text-content-muted mt-0.5">
                  Let the assistant propose creating albums, adding tags, or marking favorites (always requires user confirmation).
                </p>
              </div>
            </label>
          </div>

          {providers.length > 0 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-content-secondary">
                Preferred Provider (Optional)
              </label>
              <select
                value={policy.preferredProviderId ?? ""}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    preferredProviderId: e.target.value || null,
                  }))
                }
                className="w-full bg-muted/70 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-content-primary focus:outline-none focus:bg-canvas focus:border-accent"
              >
                <option value="">Use Server Default</option>
                {providers.map((prov) => (
                  <option key={prov.id} value={prov.id}>
                    {prov.name} ({prov.model})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saving}>
              Save Policy
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};
