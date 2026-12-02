import React, { useCallback, useEffect, useState } from "react";
import {
  CreateImageEditProviderInput,
  ImageEditProviderConfig,
  ImageEditProviderPreset,
  ImageEditProviderProtocol,
  TestImageEditProviderResult,
} from "@repo/contracts";
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Wand2,
  XCircle,
} from "lucide-react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { api } from "../../common/lib/api-client";

interface ImageEditPresetTemplate {
  preset: ImageEditProviderPreset;
  label: string;
  protocol: ImageEditProviderProtocol;
  baseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
}

const PRESET_TEMPLATES: ImageEditPresetTemplate[] = [
  {
    preset: ImageEditProviderPreset.GEMINI,
    label: "Google Gemini",
    protocol: ImageEditProviderProtocol.GEMINI,
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash-image",
    requiresKey: true,
  },
  {
    preset: ImageEditProviderPreset.FAL,
    label: "fal.ai",
    protocol: ImageEditProviderProtocol.FAL,
    baseUrl: "https://fal.run",
    defaultModel: "fal-ai/flux-pro/kontext",
    requiresKey: true,
  },
  {
    preset: ImageEditProviderPreset.OPENAI,
    label: "OpenAI Images",
    protocol: ImageEditProviderProtocol.OPENAI_IMAGES,
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-image-1",
    requiresKey: true,
  },
  {
    preset: ImageEditProviderPreset.OPENROUTER,
    label: "OpenRouter Image",
    protocol: ImageEditProviderProtocol.OPENROUTER_IMAGE,
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "",
    requiresKey: true,
  },
  {
    preset: ImageEditProviderPreset.CUSTOM,
    label: "Custom Endpoint",
    protocol: ImageEditProviderProtocol.OPENAI_IMAGES,
    baseUrl: "http://127.0.0.1:8080/v1",
    defaultModel: "",
    requiresKey: false,
  },
];

const PROTOCOL_LABELS: Record<ImageEditProviderProtocol, string> = {
  [ImageEditProviderProtocol.GEMINI]: "Gemini Native",
  [ImageEditProviderProtocol.FAL]: "fal.ai",
  [ImageEditProviderProtocol.OPENAI_IMAGES]: "OpenAI Images",
  [ImageEditProviderProtocol.OPENROUTER_IMAGE]: "OpenRouter Image",
};

interface ProviderFormState {
  name: string;
  preset: ImageEditProviderPreset;
  protocol: ImageEditProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  clearApiKey: boolean;
  isEnabled: boolean;
  isDefault: boolean;
}

function createInitialFormState(
  existing?: ImageEditProviderConfig | null,
): ProviderFormState {
  if (existing) {
    return {
      name: existing.name,
      preset: existing.preset,
      protocol: existing.protocol,
      baseUrl: existing.baseUrl,
      model: existing.model,
      apiKey: "",
      clearApiKey: false,
      isEnabled: existing.isEnabled,
      isDefault: existing.isDefault,
    };
  }

  const tpl = PRESET_TEMPLATES[0];
  return {
    name: tpl.label,
    preset: tpl.preset,
    protocol: tpl.protocol,
    baseUrl: tpl.baseUrl,
    model: tpl.defaultModel,
    apiKey: "",
    clearApiKey: false,
    isEnabled: true,
    isDefault: true,
  };
}

export const ImageEditProvidersPanel: React.FC = () => {
  const { success: toastSuccess, warning: toastWarning, error: toastError } =
    useToast();
  const [providers, setProviders] = useState<ImageEditProviderConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ImageEditProviderConfig | null>(null);
  const [form, setForm] = useState<ProviderFormState>(() =>
    createInitialFormState(),
  );
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [modalTestResult, setModalTestResult] =
    useState<TestImageEditProviderResult | null>(null);
  const [modalTesting, setModalTesting] = useState(false);
  const [modelFilter, setModelFilter] = useState("");
  const [deleteTarget, setDeleteTarget] =
    useState<ImageEditProviderConfig | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.photos.listEditProviders();
      setProviders(list);
    } catch (err) {
      toastError(
        "Failed to load image edit providers",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setLoading(false);
    }
  }, [toastError]);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const openCreateModal = () => {
    setEditing(null);
    setForm(createInitialFormState(null));
    setModalTestResult(null);
    setModelFilter("");
    setModalOpen(true);
  };

  const openEditModal = (provider: ImageEditProviderConfig) => {
    setEditing(provider);
    setForm(createInitialFormState(provider));
    setModalTestResult(null);
    setModelFilter("");
    setModalOpen(true);
  };

  const applyPreset = (presetId: ImageEditProviderPreset) => {
    const tpl = PRESET_TEMPLATES.find((p) => p.preset === presetId);
    if (!tpl) return;
    setForm((prev) => ({
      ...prev,
      preset: tpl.preset,
      name: editing ? prev.name : tpl.label,
      protocol: tpl.protocol,
      baseUrl: tpl.baseUrl,
      model:
        tpl.preset === ImageEditProviderPreset.CUSTOM
          ? prev.model
          : tpl.defaultModel,
    }));
    setModalTestResult(null);
    setModelFilter("");
  };

  const handleTestInModal = async () => {
    setModalTesting(true);
    setModalTestResult(null);
    setModelFilter("");
    try {
      const res = await api.photos.testEditProvider({
        providerId: editing?.id,
        protocol: form.protocol,
        baseUrl: form.baseUrl.trim(),
        model: form.model.trim() || undefined,
        apiKey: form.clearApiKey
          ? null
          : form.apiKey.trim().length > 0
            ? form.apiKey.trim()
            : undefined,
      });
      setModalTestResult(res);
    } catch (err) {
      setModalTestResult({
        reachable: false,
        latencyMs: null,
        message: err instanceof Error ? err.message : "Connection test failed",
      });
    } finally {
      setModalTesting(false);
    }
  };

  const handleTestExisting = async (provider: ImageEditProviderConfig) => {
    setTestingId(provider.id);
    try {
      const res = await api.photos.testEditProvider({ providerId: provider.id });
      if (res.reachable && res.modelValid === false) {
        toastWarning(`${provider.name}: model not found`, res.message);
      } else if (res.reachable) {
        toastSuccess(
          res.modelValid === true
            ? `${provider.name} is ready`
            : `${provider.name} is reachable`,
          res.latencyMs !== null
            ? `${res.message || "Connected"} (${res.latencyMs}ms)`
            : res.message,
        );
      } else {
        toastError(`${provider.name} unreachable`, res.message);
      }
    } catch (err) {
      toastError(
        `Failed to test ${provider.name}`,
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setTestingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.baseUrl.trim() || !form.model.trim()) {
      toastError("Name, Base URL, and Model are required");
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        const updated = await api.photos.updateEditProvider(editing.id, {
          name: form.name.trim(),
          preset: form.preset,
          protocol: form.protocol,
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          apiKey: form.apiKey.trim().length > 0 ? form.apiKey.trim() : undefined,
          clearApiKey: form.clearApiKey,
          isEnabled: form.isEnabled,
          isDefault: form.isDefault,
        });
        toastSuccess(`Updated provider "${updated.name}"`);
      } else {
        const payload: CreateImageEditProviderInput = {
          name: form.name.trim(),
          preset: form.preset,
          protocol: form.protocol,
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          apiKey: form.apiKey.trim().length > 0 ? form.apiKey.trim() : null,
          isEnabled: form.isEnabled,
          isDefault: form.isDefault,
        };
        const created = await api.photos.createEditProvider(payload);
        toastSuccess(`Created provider "${created.name}"`);
      }
      setModalOpen(false);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to save image edit provider",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSetDefault = async (provider: ImageEditProviderConfig) => {
    try {
      await api.photos.updateEditProvider(provider.id, {
        isDefault: true,
        isEnabled: true,
      });
      toastSuccess(`${provider.name} is now the default image edit provider`);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to update default provider",
        err instanceof Error ? err.message : "Unknown error",
      );
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.photos.deleteEditProvider(deleteTarget.id);
      toastSuccess(`Deleted provider "${deleteTarget.name}"`);
      setDeleteTarget(null);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to delete provider",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-content-primary tracking-tight flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-accent" />
            <span>AI Image Edit Providers</span>
          </h2>
          <p className="text-xs text-content-muted mt-1">
            Configure prompt-based image editing providers for the Lightbox photo
            editor (Google Gemini, fal.ai, OpenAI Images, or OpenRouter). API keys
            are encrypted at rest.
          </p>
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={openCreateModal}
          className="shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Provider
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : providers.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<ImageIcon className="h-7 w-7" />}
            title="No Image Edit Providers Configured"
            description="Add a Gemini, fal.ai, OpenAI Images, or OpenRouter image model so editors can run prompt-based edits in the Lightbox."
            actionLabel="Configure First Provider"
            onAction={openCreateModal}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((provider) => (
            <Card key={provider.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-content-primary truncate">
                        {provider.name}
                      </h3>
                      {provider.isDefault && (
                        <Badge variant="info">
                          <Sparkles className="h-3 w-3" />
                          Default
                        </Badge>
                      )}
                      {!provider.isEnabled && (
                        <Badge variant="outline">Disabled</Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <Badge variant="outline">
                        {PROTOCOL_LABELS[provider.protocol] ?? provider.protocol}
                      </Badge>
                      <Badge variant="outline">{provider.preset}</Badge>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!provider.isDefault && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Set as default"
                        onClick={() => void handleSetDefault(provider)}
                      >
                        <Star className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Edit provider"
                      onClick={() => openEditModal(provider)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Delete provider"
                      onClick={() => setDeleteTarget(provider)}
                    >
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-border-subtle bg-canvas p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-content-muted">Model</span>
                    <span className="font-mono font-medium text-content-primary truncate">
                      {provider.model}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-content-muted">Endpoint</span>
                    <span
                      className="font-mono text-[11px] text-content-secondary truncate max-w-[230px]"
                      title={provider.baseUrl}
                    >
                      {provider.baseUrl}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {provider.hasApiKey && (
                    <Badge variant="outline">
                      <KeyRound className="h-3 w-3" />
                      API Key Saved
                    </Badge>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-border-subtle flex items-center justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  isLoading={testingId === provider.id}
                  onClick={() => void handleTestExisting(provider)}
                >
                  <PlugZap className="h-3.5 w-3.5" />
                  Test Connection
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Provider Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit Image Edit Provider" : "Add Image Edit Provider"}
        description="Configure an external or compatible image editing endpoint for the Lightbox photo editor."
        maxWidth="2xl"
      >
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 max-h-[75vh] overflow-y-auto pr-1"
        >
          {/* Presets */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-content-secondary">
              Preset
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_TEMPLATES.map((tpl) => {
                const selected = form.preset === tpl.preset;
                return (
                  <button
                    key={tpl.preset}
                    type="button"
                    onClick={() => applyPreset(tpl.preset)}
                    className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors cursor-pointer ${
                      selected
                        ? "bg-accent-subtle border-accent text-accent"
                        : "bg-surface border-border-subtle text-content-secondary hover:border-border-hover hover:text-content-primary"
                    }`}
                  >
                    {tpl.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Display Name"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="e.g. Gemini Flash Image"
              required
            />
            <Input
              label="Model Name / Slug"
              value={form.model}
              onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
              placeholder="e.g. gemini-2.5-flash-image or fal-ai/flux-pro/kontext"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-content-secondary">
              Protocol
            </label>
            <select
              value={form.protocol}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  protocol: e.target.value as ImageEditProviderProtocol,
                }))
              }
              className="w-full bg-muted/70 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-content-primary focus:outline-none focus:bg-canvas focus:border-accent"
            >
              <option value={ImageEditProviderProtocol.GEMINI}>
                Google Gemini Native (:generateContent)
              </option>
              <option value={ImageEditProviderProtocol.FAL}>
                fal.ai (fal.run/&lt;model&gt;)
              </option>
              <option value={ImageEditProviderProtocol.OPENAI_IMAGES}>
                OpenAI-Compatible Images (/images/edits)
              </option>
              <option value={ImageEditProviderProtocol.OPENROUTER_IMAGE}>
                OpenRouter / Multimodal Chat Image (/chat/completions)
              </option>
            </select>
          </div>

          <Input
            label="Base URL"
            value={form.baseUrl}
            onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
            placeholder="https://generativelanguage.googleapis.com/v1beta"
            required
          />

          <div className="space-y-2">
            <Input
              label={
                editing?.hasApiKey
                  ? "API Key (leave blank to keep saved key)"
                  : "API Key"
              }
              type="password"
              value={form.apiKey}
              disabled={form.clearApiKey}
              onChange={(e) =>
                setForm((p) => ({ ...p, apiKey: e.target.value }))
              }
              placeholder="AIza..., sk-..., or fal key"
            />
            {editing?.hasApiKey && (
              <label className="inline-flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.clearApiKey}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, clearApiKey: e.target.checked }))
                  }
                  className="rounded border-border-default accent-accent"
                />
                Clear saved API key
              </label>
            )}
          </div>

          {/* Connection & Model Check */}
          <div className="rounded-2xl border border-border-subtle bg-surface p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-content-primary">
                Connection & Model Check
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={modalTesting}
                onClick={() => void handleTestInModal()}
              >
                <PlugZap className="h-3.5 w-3.5" />
                Test Now
              </Button>
            </div>

            {modalTestResult && (
              <div className="space-y-2 text-xs">
                <div
                  className={`flex items-start gap-2 font-medium ${
                    !modalTestResult.reachable
                      ? "text-danger"
                      : modalTestResult.modelValid === false
                        ? "text-warning"
                        : "text-success"
                  }`}
                >
                  {!modalTestResult.reachable ? (
                    <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : modalTestResult.modelValid === false ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  )}
                  <span>
                    {modalTestResult.message ||
                      (modalTestResult.reachable ? "Connected" : "Failed")}
                    {modalTestResult.latencyMs !== null &&
                      ` (${modalTestResult.latencyMs}ms)`}
                  </span>
                </div>

                {modalTestResult.checkedModel &&
                  form.model.trim().toLowerCase() !==
                    modalTestResult.checkedModel.toLowerCase() && (
                    <p className="text-[11px] text-content-muted">
                      Model input changed — click Test Now to re-verify{" "}
                      <span className="font-mono text-content-secondary">
                        {form.model.trim() || "(empty)"}
                      </span>
                      .
                    </p>
                  )}

                {modalTestResult.detectedModels &&
                  modalTestResult.detectedModels.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-content-muted">
                          Click a discovered model to select:
                        </span>
                        {modalTestResult.detectedModels.length > 12 && (
                          <input
                            type="text"
                            value={modelFilter}
                            onChange={(e) => setModelFilter(e.target.value)}
                            placeholder="Filter models..."
                            className="w-40 rounded-lg border border-border-subtle bg-canvas px-2 py-0.5 text-[11px] text-content-primary placeholder:text-content-subtle focus:border-accent focus:outline-none"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {modalTestResult.detectedModels
                          .filter((m) =>
                            modelFilter.trim()
                              ? m
                                  .toLowerCase()
                                  .includes(modelFilter.trim().toLowerCase())
                              : true,
                          )
                          .map((m) => {
                            const isSelected =
                              form.model.trim().toLowerCase() === m.toLowerCase();
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => {
                                  setForm((p) => ({ ...p, model: m }));
                                  setModalTestResult((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          modelValid: true,
                                          checkedModel: m,
                                          message: `Connection succeeded — selected "${m}"`,
                                        }
                                      : prev,
                                  );
                                }}
                                className={`rounded-lg border px-2 py-0.5 text-[11px] font-mono cursor-pointer transition-colors ${
                                  isSelected
                                    ? "border-accent bg-accent-subtle text-accent"
                                    : "border-border-subtle bg-canvas text-content-secondary hover:border-accent hover:text-accent"
                                }`}
                              >
                                {m}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-content-primary cursor-pointer">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) =>
                  setForm((p) => ({ ...p, isEnabled: e.target.checked }))
                }
                className="rounded border-border-default accent-accent"
              />
              Enabled
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-content-primary cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) =>
                  setForm((p) => ({ ...p, isDefault: e.target.checked }))
                }
                className="rounded border-border-default accent-accent"
              />
              Set as default provider
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={saving}>
              {editing ? "Save Changes" : "Create Provider"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
        isLoading={deleting}
        title="Delete Image Edit Provider"
        description={`Remove "${deleteTarget?.name ?? ""}"? Lightbox prompt-based edits will no longer be able to use this provider.`}
        confirmLabel="Delete Provider"
        isDestructive
      />
    </div>
  );
};
