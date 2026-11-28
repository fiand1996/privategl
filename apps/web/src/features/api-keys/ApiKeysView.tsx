import React, { useState, useEffect, useCallback } from "react";
import {
  KeyRound,
  Plus,
  Copy,
  Check,
  Trash2,
  RotateCw,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type { ApiKeySummary, CreateApiKeyResult } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { getErrorMessage } from "../../common/lib/errors";

import { Card } from "../../common/components/ui/Card";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { Heading } from "../../common/components/ui/Heading";

interface ApiKeysViewProps {
  embedded?: boolean;
}

export const ApiKeysView: React.FC<ApiKeysViewProps> = ({ embedded = false }) => {
  const [keys, setKeys] = useState<ApiKeySummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Generate Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState<number | undefined>(
    undefined,
  );
  const [generating, setGenerating] = useState(false);

  // Secret display modal
  const [newKeyResult, setNewKeyResult] = useState<CreateApiKeyResult | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  // Revoke state
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);

  const { success, error: toastError } = useToast();

  const loadKeys = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.apiKeys.list();
        setKeys(data);
      } catch (err: unknown) {
        if (!silent) {
          toastError("Failed to load API keys", getErrorMessage(err));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    loadKeys(false);
  }, [loadKeys]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;

    setGenerating(true);
    try {
      const result = await api.apiKeys.create({
        name: keyName.trim(),
        expiresInDays: expiresInDays ? Number(expiresInDays) : undefined,
      });

      setNewKeyResult(result);
      setCreateModalOpen(false);
      setKeyName("");
      setExpiresInDays(undefined);
      loadKeys(true);
    } catch (err: unknown) {
      toastError("Failed to create key", getErrorMessage(err));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyRawKey = () => {
    if (!newKeyResult) return;
    navigator.clipboard.writeText(newKeyResult.rawKey);
    setCopied(true);
    success("Copied", "API key copied to clipboard.");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRevokeKey = async () => {
    if (!revokingId) return;
    setRevoking(true);
    try {
      await api.apiKeys.revoke(revokingId);
      success(
        "API Key Revoked",
        "The key can no longer be used for authentication.",
      );
      setRevokingId(null);
      loadKeys(true);
    } catch (err: unknown) {
      toastError("Failed to revoke", getErrorMessage(err));
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div
      className={
        embedded
          ? "space-y-6"
          : "p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto"
      }
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <Heading
            level={embedded ? 3 : 2}
            className={
              embedded
                ? "text-lg font-semibold tracking-tight"
                : "text-2xl font-bold tracking-tight"
            }
          >
            API Keys
          </Heading>
          <p className="text-xs text-content-secondary mt-1">
            Manage scoped API tokens for external integrations, CLI utilities,
            and bots.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadKeys(false)}
            isLoading={loading && keys.length > 0}
          >
            <RotateCw className="h-3.5 w-3.5 mr-1.5" />
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setCreateModalOpen(true)}
          >
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            Generate Key
          </Button>
        </div>
      </div>

      {/* Integration Info Callout */}
      <Card
        variant="default"
        className="p-4 border-accent-border bg-accent-subtle/30"
      >
        <div className="flex items-start gap-3">
          <Terminal className="h-5 w-5 text-accent shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-semibold text-content-primary">
              Using API Keys in External Requests
            </p>
            <p className="text-content-secondary">
              Authenticate HTTP requests by sending your key in the header:
            </p>
            <code className="inline-block px-2.5 py-1 rounded-md bg-canvas border border-border-default font-mono text-[11px] text-accent select-all">
              curl -H &quot;X-API-Key: app_live_...&quot;
              http://localhost:3312/api/v1/health
            </code>
          </div>
        </div>
      </Card>

      {/* Table of Keys */}
      <Card variant="elevated" className="overflow-hidden">
        {loading && keys.length === 0 ? (
          <div className="p-6 space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : keys.length === 0 ? (
          <EmptyState
            title="No API keys generated"
            description="Generate an API key to allow scripts or services to interact with this application."
            actionLabel="Generate Key"
            onAction={() => setCreateModalOpen(true)}
            icon={<KeyRound className="h-10 w-10 text-content-muted" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-default bg-surface-hover/50 text-content-secondary uppercase text-[10px] tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4">Key Name</th>
                  <th className="py-3 px-4">Key Prefix</th>
                  <th className="py-3 px-4">Last Used</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {keys.map((k) => (
                  <tr
                    key={k.id}
                    className="hover:bg-surface-hover/40 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-medium text-content-primary">
                      {k.name}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-content-secondary">
                      <span className="px-2 py-0.5 rounded bg-muted border border-border-subtle text-[11px]">
                        {k.keyPrefix}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-content-muted font-mono text-[11px]">
                      {k.lastUsedAt
                        ? new Date(k.lastUsedAt).toLocaleString()
                        : "Never"}
                    </td>
                    <td className="py-3.5 px-4">
                      {k.expiresAt ? (
                        <span className="text-content-muted font-mono text-[11px]">
                          {new Date(k.expiresAt).toLocaleDateString()}
                        </span>
                      ) : (
                        <Badge variant="default">Never</Badge>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-content-muted font-mono text-[11px]">
                      {new Date(k.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setRevokingId(k.id)}
                        title="Revoke Key"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create Key Modal */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Generate New API Key"
      >
        <form onSubmit={handleCreateKey} className="space-y-4">
          <Input
            label="Key Name / Identifier"
            required
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="e.g. CI/CD Bot, Extension, Local Script"
            autoFocus
          />

          <Input
            label="Expiration (Days, optional)"
            type="number"
            min={1}
            max={365}
            value={expiresInDays ?? ""}
            onChange={(e) =>
              setExpiresInDays(
                e.target.value ? Number(e.target.value) : undefined,
              )
            }
            placeholder="Leave empty for no expiration"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={generating}>
              <KeyRound className="h-4 w-4 mr-1.5" />
              Generate
            </Button>
          </div>
        </form>
      </Modal>

      {/* Secret One-Time Display Modal */}
      <Modal
        isOpen={Boolean(newKeyResult)}
        onClose={() => setNewKeyResult(null)}
        title="API Key Generated"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl border border-warning-border bg-warning-subtle text-xs flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 text-warning shrink-0 mt-0.5" />
            <p className="text-warning-foreground">
              Please copy your API key now. For your security, this key will{" "}
              <strong>never be shown again</strong>.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-content-secondary mb-1.5">
              Secret API Key
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={newKeyResult?.rawKey ?? ""}
                className="w-full h-10 rounded-xl border border-border-default bg-canvas px-3 font-mono text-xs text-content-primary select-all"
              />
              <Button
                type="button"
                variant={copied ? "primary" : "outline"}
                onClick={handleCopyRawKey}
              >
                {copied ? (
                  <Check className="h-4 w-4 mr-1.5" />
                ) : (
                  <Copy className="h-4 w-4 mr-1.5" />
                )}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={() => setNewKeyResult(null)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* Revoke Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(revokingId)}
        onClose={() => setRevokingId(null)}
        onConfirm={handleRevokeKey}
        title="Revoke API Key"
        description="Are you sure you want to revoke this API key? Any applications or integrations using this key will immediately lose access."
        isDestructive
        confirmLabel="Revoke Key"
        isLoading={revoking}
      />
    </div>
  );
};
