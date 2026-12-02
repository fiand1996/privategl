import React, { useCallback, useEffect, useState } from "react";
import {
  AssistantDeploymentMode,
  AssistantProviderConfig,
  AssistantProviderPreset,
  AssistantProviderProtocol,
  AssistantVisionImageSize,
  CreateAssistantProviderInput,
  TestAssistantProviderResult,
} from "@repo/contracts";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cloud,
  Cpu,
  Eye,
  KeyRound,
  Pencil,
  PlugZap,
  Plus,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Wrench,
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

interface PresetTemplate {
  preset: AssistantProviderPreset;
  label: string;
  protocol: AssistantProviderProtocol;
  deploymentMode: AssistantDeploymentMode;
  baseUrl: string;
  defaultModel: string;
  requiresKey: boolean;
}

const PRESET_TEMPLATES: PresetTemplate[] = [
  {
    preset: AssistantProviderPreset.OLLAMA,
    label: "Ollama (Local)",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.LOCAL,
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen2.5:7b",
    requiresKey: false,
  },
  {
    preset: AssistantProviderPreset.LM_STUDIO,
    label: "LM Studio (Local)",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.LOCAL,
    baseUrl: "http://127.0.0.1:1234/v1",
    defaultModel: "local-model",
    requiresKey: false,
  },
  {
    preset: AssistantProviderPreset.VLLM,
    label: "vLLM (Local / LAN)",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.LOCAL,
    baseUrl: "http://127.0.0.1:8001/v1",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    requiresKey: false,
  },
  {
    preset: AssistantProviderPreset.LLAMA_CPP,
    label: "llama.cpp Server",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.LOCAL,
    baseUrl: "http://127.0.0.1:8080/v1",
    defaultModel: "default",
    requiresKey: false,
  },
  {
    preset: AssistantProviderPreset.OPENAI,
    label: "OpenAI",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.EXTERNAL,
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    requiresKey: true,
  },
  {
    preset: AssistantProviderPreset.OPENROUTER,
    label: "OpenRouter",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.EXTERNAL,
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "",
    requiresKey: true,
  },
  {
    preset: AssistantProviderPreset.GEMINI,
    label: "Google Gemini",
    protocol: AssistantProviderProtocol.GEMINI,
    deploymentMode: AssistantDeploymentMode.EXTERNAL,
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
    requiresKey: true,
  },
  {
    preset: AssistantProviderPreset.ANTHROPIC,
    label: "Anthropic Claude",
    protocol: AssistantProviderProtocol.ANTHROPIC,
    deploymentMode: AssistantDeploymentMode.EXTERNAL,
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-3-7-sonnet-latest",
    requiresKey: true,
  },
  {
    preset: AssistantProviderPreset.CUSTOM,
    label: "Custom Endpoint",
    protocol: AssistantProviderProtocol.OPENAI_COMPATIBLE,
    deploymentMode: AssistantDeploymentMode.EXTERNAL,
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "",
    requiresKey: true,
  },
];

interface ProviderFormState {
  name: string;
  preset: AssistantProviderPreset;
  protocol: AssistantProviderProtocol;
  deploymentMode: AssistantDeploymentMode;
  baseUrl: string;
  model: string;
  apiKey: string;
  clearApiKey: boolean;
  isEnabled: boolean;
  isDefault: boolean;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  allowMetadataContext: boolean;
  allowOcrContext: boolean;
  allowVisionImages: boolean;
  maxVisionImageSize: AssistantVisionImageSize;
}

function createInitialFormState(
  editing?: AssistantProviderConfig | null
): ProviderFormState {
  if (editing) {
    return {
      name: editing.name,
      preset: editing.preset,
      protocol: editing.protocol,
      deploymentMode: editing.deploymentMode,
      baseUrl: editing.baseUrl,
      model: editing.model,
      apiKey: "",
      clearApiKey: false,
      isEnabled: editing.isEnabled,
      isDefault: editing.isDefault,
      supportsStreaming: editing.capabilities.supportsStreaming,
      supportsTools: editing.capabilities.supportsTools,
      supportsVision: editing.capabilities.supportsVision,
      allowMetadataContext: editing.privacy.allowMetadataContext,
      allowOcrContext: editing.privacy.allowOcrContext,
      allowVisionImages: editing.privacy.allowVisionImages,
      maxVisionImageSize: editing.privacy.maxVisionImageSize,
    };
  }

  const first = PRESET_TEMPLATES[0];
  return {
    name: first.label,
    preset: first.preset,
    protocol: first.protocol,
    deploymentMode: first.deploymentMode,
    baseUrl: first.baseUrl,
    model: first.defaultModel,
    apiKey: "",
    clearApiKey: false,
    isEnabled: true,
    isDefault: false,
    supportsStreaming: true,
    supportsTools: true,
    supportsVision: false,
    allowMetadataContext: true,
    allowOcrContext: true,
    allowVisionImages: false,
    maxVisionImageSize: AssistantVisionImageSize.SMALL,
  };
}

export const AssistantProvidersPanel: React.FC = () => {
  const { success: toastSuccess, warning: toastWarning, error: toastError } =
    useToast();
  const [providers, setProviders] = useState<AssistantProviderConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AssistantProviderConfig | null>(null);
  const [form, setForm] = useState<ProviderFormState>(() =>
    createInitialFormState()
  );
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [modalTestResult, setModalTestResult] =
    useState<TestAssistantProviderResult | null>(null);
  const [modalTesting, setModalTesting] = useState(false);
  const [modelFilter, setModelFilter] = useState("");
  const [deleteTarget, setDeleteTarget] =
    useState<AssistantProviderConfig | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.assistant.listProviders();
      setProviders(list);
    } catch (err) {
      toastError(
        "Failed to load assistant providers",
        err instanceof Error ? err.message : "Unknown error"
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

  const openEditModal = (provider: AssistantProviderConfig) => {
    setEditing(provider);
    setForm(createInitialFormState(provider));
    setModalTestResult(null);
    setModelFilter("");
    setModalOpen(true);
  };

  const applyPreset = (presetId: AssistantProviderPreset) => {
    const tpl = PRESET_TEMPLATES.find((p) => p.preset === presetId);
    if (!tpl) return;
    setForm((prev) => ({
      ...prev,
      preset: tpl.preset,
      name: editing ? prev.name : tpl.label,
      protocol: tpl.protocol,
      deploymentMode: tpl.deploymentMode,
      baseUrl: tpl.baseUrl,
      model:
        tpl.preset === AssistantProviderPreset.CUSTOM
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
      const res = await api.assistant.testProvider({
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

  const handleTestExisting = async (provider: AssistantProviderConfig) => {
    setTestingId(provider.id);
    try {
      const res = await api.assistant.testProvider({ providerId: provider.id });
      if (res.reachable && res.modelValid === false) {
        toastWarning(`${provider.name}: model not found`, res.message);
      } else if (res.reachable) {
        toastSuccess(
          res.modelValid === true
            ? `${provider.name} is ready`
            : `${provider.name} is reachable`,
          res.latencyMs !== null
            ? `${res.message || "Connected"} (${res.latencyMs}ms)`
            : res.message
        );
      } else {
        toastError(`${provider.name} unreachable`, res.message);
      }
    } catch (err) {
      toastError(
        `Failed to test ${provider.name}`,
        err instanceof Error ? err.message : "Unknown error"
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
      const commonCapabilities = {
        supportsStreaming: form.supportsStreaming,
        supportsTools: form.supportsTools,
        supportsVision: form.supportsVision,
      };
      const commonPrivacy = {
        allowMetadataContext: form.allowMetadataContext,
        allowOcrContext: form.allowOcrContext,
        allowVisionImages: form.allowVisionImages,
        maxVisionImageSize: form.maxVisionImageSize,
      };

      if (editing) {
        await api.assistant.updateProvider(editing.id, {
          name: form.name.trim(),
          preset: form.preset,
          protocol: form.protocol,
          deploymentMode: form.deploymentMode,
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          ...(form.clearApiKey
            ? { clearApiKey: true }
            : form.apiKey.trim().length > 0
              ? { apiKey: form.apiKey.trim() }
              : {}),
          isEnabled: form.isEnabled,
          isDefault: form.isDefault,
          capabilities: commonCapabilities,
          privacy: commonPrivacy,
        });
        toastSuccess("Provider updated");
      } else {
        const payload: CreateAssistantProviderInput = {
          name: form.name.trim(),
          preset: form.preset,
          protocol: form.protocol,
          deploymentMode: form.deploymentMode,
          baseUrl: form.baseUrl.trim(),
          model: form.model.trim(),
          ...(form.apiKey.trim().length > 0
            ? { apiKey: form.apiKey.trim() }
            : {}),
          isEnabled: form.isEnabled,
          isDefault: form.isDefault,
          capabilities: commonCapabilities,
          privacy: commonPrivacy,
        };
        await api.assistant.createProvider(payload);
        toastSuccess("Provider added");
      }
      setModalOpen(false);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to save provider",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.assistant.deleteProvider(deleteTarget.id);
      toastSuccess("Provider deleted");
      setDeleteTarget(null);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to delete provider",
        err instanceof Error ? err.message : "Unknown error"
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleSetDefault = async (provider: AssistantProviderConfig) => {
    try {
      await api.assistant.updateProvider(provider.id, { isDefault: true });
      toastSuccess(`"${provider.name}" set as default provider`);
      await loadProviders();
    } catch (err) {
      toastError(
        "Failed to set default provider",
        err instanceof Error ? err.message : "Unknown error"
      );
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-content-primary flex items-center gap-2">
            <Bot className="h-5 w-5 text-accent" />
            AI Assistant Providers
          </h2>
          <p className="text-xs text-content-muted max-w-2xl">
            Configure local inference servers (Ollama, LM Studio, vLLM, llama.cpp) or external APIs (OpenAI, OpenRouter, Gemini, Anthropic). Space owners control per-Space privacy and vision access independently.
          </p>
        </div>
        <Button type="button" onClick={openCreateModal}>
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
        <EmptyState
          icon={<Sparkles className="h-6 w-6" />}
          title="No AI Assistant providers configured"
          description="Add a local OpenAI-compatible server like Ollama or connect an external API key to enable natural-language gallery search and Q&A."
          actionLabel="Configure Provider"
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providers.map((provider) => {
            const isLocal =
              provider.deploymentMode === AssistantDeploymentMode.LOCAL;
            return (
              <Card
                key={provider.id}
                className="p-5 flex flex-col justify-between gap-4 border border-border-default bg-surface"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-content-primary truncate">
                          {provider.name}
                        </h3>
                        {provider.isDefault && (
                          <Badge variant="info">Default</Badge>
                        )}
                        <Badge
                          variant={provider.isEnabled ? "success" : "outline"}
                        >
                          {provider.isEnabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-content-muted flex-wrap">
                        <span className="inline-flex items-center gap-1 font-medium text-content-secondary">
                          {isLocal ? (
                            <Cpu className="h-3 w-3 text-success" />
                          ) : (
                            <Cloud className="h-3 w-3 text-info" />
                          )}
                          {isLocal ? "Local" : "External"}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{provider.protocol}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {!provider.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(provider)}
                          className="p-1.5 rounded-lg text-content-muted hover:text-warning hover:bg-surface-hover transition-colors cursor-pointer"
                          title="Set as default provider"
                        >
                          <Star className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(provider)}
                        className="p-1.5 rounded-lg text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                        title="Edit provider"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(provider)}
                        className="p-1.5 rounded-lg text-content-muted hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                        title="Delete provider"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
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
                    {provider.capabilities.supportsTools && (
                      <Badge variant="default">
                        <Wrench className="h-3 w-3" />
                        Tools
                      </Badge>
                    )}
                    {provider.capabilities.supportsVision &&
                      provider.privacy.allowVisionImages && (
                        <Badge variant="default">
                          <Eye className="h-3 w-3" />
                          Vision
                        </Badge>
                      )}
                    {provider.hasApiKey && (
                      <Badge variant="outline">
                        <KeyRound className="h-3 w-3" />
                        API Key Saved
                      </Badge>
                    )}
                    <Badge variant="outline">
                      <Shield className="h-3 w-3" />
                      {provider.privacy.allowOcrContext
                        ? "Metadata + OCR"
                        : provider.privacy.allowMetadataContext
                          ? "Metadata Only"
                          : "Minimal Context"}
                    </Badge>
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
            );
          })}
        </div>
      )}

      {/* Create / Edit Provider Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit AI Provider" : "Add AI Provider"}
        description="Supports both local OpenAI-compatible engines and external API providers."
        maxWidth="2xl"
      >
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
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
              placeholder="e.g. Ollama Local"
              required
            />
            <Input
              label="Model Name"
              value={form.model}
              onChange={(e) => setForm((p) => ({ ...p, model: e.target.value }))}
              placeholder="e.g. qwen2.5:7b or gpt-4o-mini"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-content-secondary">
                Protocol
              </label>
              <select
                value={form.protocol}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    protocol: e.target.value as AssistantProviderProtocol,
                  }))
                }
                className="w-full bg-muted/70 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-content-primary focus:outline-none focus:bg-canvas focus:border-accent"
              >
                <option value={AssistantProviderProtocol.OPENAI_COMPATIBLE}>
                  OpenAI-Compatible (Ollama / vLLM / OpenAI / OpenRouter)
                </option>
                <option value={AssistantProviderProtocol.GEMINI}>
                  Google Gemini Native
                </option>
                <option value={AssistantProviderProtocol.ANTHROPIC}>
                  Anthropic Native
                </option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-content-secondary">
                Deployment Mode
              </label>
              <select
                value={form.deploymentMode}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    deploymentMode: e.target.value as AssistantDeploymentMode,
                  }))
                }
                className="w-full bg-muted/70 border border-border-subtle rounded-xl px-3.5 py-2.5 text-sm text-content-primary focus:outline-none focus:bg-canvas focus:border-accent"
              >
                <option value={AssistantDeploymentMode.LOCAL}>
                  Local / Self-Hosted
                </option>
                <option value={AssistantDeploymentMode.EXTERNAL}>
                  External Cloud API
                </option>
              </select>
            </div>
          </div>

          <Input
            label="Base URL"
            value={form.baseUrl}
            onChange={(e) => setForm((p) => ({ ...p, baseUrl: e.target.value }))}
            placeholder="http://127.0.0.1:11434/v1"
            required
          />

          <div className="space-y-2">
            <Input
              label={
                editing?.hasApiKey
                  ? "API Key (leave blank to keep saved key)"
                  : "API Key (optional for local servers)"
              }
              type="password"
              value={form.apiKey}
              disabled={form.clearApiKey}
              onChange={(e) =>
                setForm((p) => ({ ...p, apiKey: e.target.value }))
              }
              placeholder="sk-... or AIza..."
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

          {/* Connection Test */}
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
                              : true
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
                                      : prev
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

          {/* Capabilities & Privacy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-border-subtle bg-surface p-3.5 space-y-2">
              <span className="block text-xs font-semibold text-content-primary">
                Model Capabilities
              </span>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.supportsStreaming}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      supportsStreaming: e.target.checked,
                    }))
                  }
                  className="accent-accent"
                />
                Streaming responses (SSE)
              </label>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.supportsTools}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, supportsTools: e.target.checked }))
                  }
                  className="accent-accent"
                />
                Tool / function calling (gallery search)
              </label>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.supportsVision}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, supportsVision: e.target.checked }))
                  }
                  className="accent-accent"
                />
                Vision (multimodal image input)
              </label>
            </div>

            <div className="rounded-2xl border border-border-subtle bg-surface p-3.5 space-y-2">
              <span className="block text-xs font-semibold text-content-primary">
                Privacy Policy
              </span>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowMetadataContext}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      allowMetadataContext: e.target.checked,
                    }))
                  }
                  className="accent-accent"
                />
                Share EXIF, tags, people & places
              </label>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowOcrContext}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      allowOcrContext: e.target.checked,
                    }))
                  }
                  className="accent-accent"
                />
                Share extracted OCR text
              </label>
              <label className="flex items-center gap-2 text-xs text-content-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.allowVisionImages}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      allowVisionImages: e.target.checked,
                    }))
                  }
                  className="accent-accent"
                />
                Allow sending thumbnail images
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-content-primary cursor-pointer">
              <input
                type="checkbox"
                checked={form.isEnabled}
                onChange={(e) =>
                  setForm((p) => ({ ...p, isEnabled: e.target.checked }))
                }
                className="accent-accent"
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
                className="accent-accent"
              />
              Default provider
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={saving}>
              {editing ? "Save Changes" : "Add Provider"}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
        title="Delete AI Provider?"
        description={`Remove "${deleteTarget?.name}" from PrivateGL? Existing chat transcripts remain intact.`}
        confirmLabel="Delete Provider"
        isDestructive
        isLoading={deleting}
      />
    </div>
  );
};
