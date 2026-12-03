import React, { useEffect, useState } from "react";
import type { OidcTestResult } from "@repo/contracts";
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Save,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { Input } from "../../common/components/ui/Input";
import { useToast } from "../../common/context/ToastContext";
import { api } from "../../common/lib/api-client";
import { getErrorMessage } from "../../common/lib/errors";
import { AdminTabHeader } from "./AdminTabHeader";

export const OidcSettingsPanel: React.FC = () => {
  const { success, error: toastError } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);

  const [enabled, setEnabled] = useState(false);
  const [displayName, setDisplayName] = useState("SSO");
  const [issuerUrl, setIssuerUrl] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [hasClientSecret, setHasClientSecret] = useState(false);
  const [clearSecret, setClearSecret] = useState(false);
  const [scopes, setScopes] = useState("openid profile email");
  const [autoLinkByEmail, setAutoLinkByEmail] = useState(true);
  const [testResult, setTestResult] = useState<OidcTestResult | null>(null);

  const callbackUrl = `${window.location.origin}/api/v1/auth/oidc/callback`;

  useEffect(() => {
    let active = true;
    api.auth
      .getOidcAdminConfig()
      .then((cfg) => {
        if (!active) return;
        setEnabled(cfg.enabled);
        setDisplayName(cfg.displayName || "SSO");
        setIssuerUrl(cfg.issuerUrl || "");
        setClientId(cfg.clientId || "");
        setHasClientSecret(cfg.hasClientSecret);
        setScopes(cfg.scopes || "openid profile email");
        setAutoLinkByEmail(cfg.autoLinkByEmail);
      })
      .catch((err) => {
        if (active) toastError("Failed to load OIDC settings", getErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [toastError]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.auth.updateOidcAdminConfig({
        enabled,
        displayName,
        issuerUrl,
        clientId,
        clientSecret: clearSecret
          ? null
          : clientSecret.trim()
            ? clientSecret.trim()
            : undefined,
        scopes,
        autoLinkByEmail,
      });
      setEnabled(updated.enabled);
      setDisplayName(updated.displayName);
      setIssuerUrl(updated.issuerUrl);
      setClientId(updated.clientId);
      setHasClientSecret(updated.hasClientSecret);
      setClientSecret("");
      setClearSecret(false);
      setScopes(updated.scopes);
      setAutoLinkByEmail(updated.autoLinkByEmail);
      success("OIDC configuration saved", "Single Sign-On settings have been updated.");
    } catch (err) {
      toastError("Failed to save OIDC settings", getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.auth.testOidcConfig({
        issuerUrl,
        clientId,
        clientSecret: clearSecret
          ? null
          : clientSecret.trim()
            ? clientSecret.trim()
            : undefined,
      });
      setTestResult(res);
      if (res.reachable) {
        success("OIDC reachable", res.message);
      } else {
        toastError("Discovery failed", res.message);
      }
    } catch (err) {
      toastError("Test failed", getErrorMessage(err));
    } finally {
      setTesting(false);
    }
  };

  const handleCopyCallback = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      toastError("Copy failed", "Could not copy callback URI");
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 pb-6 sm:pb-8 space-y-6 max-w-6xl mx-auto">
      <AdminTabHeader
        title={
          <>
            <KeyRound className="h-5 w-5 text-accent" />
            <span>Single Sign-On (OIDC)</span>
          </>
        }
        description="Connect Authentik, Keycloak, Authelia, Pocket ID, or any OpenID Connect provider"
      />

      {/* Redirect / Callback URL Info */}
      <Card variant="default" className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-content-primary">
            <Globe className="h-4 w-4 text-accent" />
            <span>Redirect / Callback URI</span>
          </div>
          <Badge variant={enabled ? "success" : "outline"}>
            {enabled ? "SSO Active" : "Disabled"}
          </Badge>
        </div>

        <p className="text-xs text-content-muted">
          Register this exact Redirect URI in your OpenID Connect identity provider:
        </p>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-border-default bg-canvas px-3.5 py-2.5 text-xs">
          <code className="font-mono text-content-primary break-all">
            {callbackUrl}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void handleCopyCallback()}
          >
            {copiedCallback ? (
              <Check className="h-3.5 w-3.5 text-success" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedCallback ? "Copied" : "Copy"}</span>
          </Button>
        </div>
      </Card>

      {/* Configuration Form */}
      <form onSubmit={handleSave}>
        <Card variant="default" className="p-6 space-y-5">
          {loading ? (
            <p className="text-xs text-content-muted">Loading OIDC configuration...</p>
          ) : (
            <>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas px-4 py-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-content-primary">
                    Enable OIDC Single Sign-On
                  </div>
                  <div className="text-[11px] text-content-muted">
                    Shows the SSO sign-in button on the login screen and enables account linking
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="rounded border-border-default bg-canvas text-accent focus:ring-accent"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Display Name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Authentik, Keycloak, SSO"
                />
                <Input
                  label="Scopes"
                  value={scopes}
                  onChange={(e) => setScopes(e.target.value)}
                  placeholder="openid profile email"
                />
              </div>

              <Input
                label="Issuer URL"
                value={issuerUrl}
                onChange={(e) => setIssuerUrl(e.target.value)}
                placeholder="https://auth.example.com/application/o/privategl/"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Client ID"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="Enter OIDC client ID"
                />

                <div className="space-y-1.5">
                  <Input
                    label="Client Secret (optional for public PKCE)"
                    type="password"
                    value={clientSecret}
                    onChange={(e) => {
                      setClientSecret(e.target.value);
                      if (e.target.value) setClearSecret(false);
                    }}
                    placeholder={
                      hasClientSecret && !clearSecret
                        ? "Stored (leave blank to keep)"
                        : "Enter client secret"
                    }
                    leftIcon={<KeyRound className="h-4 w-4" />}
                  />
                  {hasClientSecret && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-content-muted cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearSecret}
                        onChange={(e) => {
                          setClearSecret(e.target.checked);
                          if (e.target.checked) setClientSecret("");
                        }}
                        className="rounded border-border-default bg-canvas text-accent focus:ring-accent"
                      />
                      <span>Clear saved client secret</span>
                    </label>
                  )}
                </div>
              </div>

              <label className="flex items-start justify-between gap-3 rounded-xl border border-border-subtle bg-canvas px-4 py-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-content-primary flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                    <span>Auto-link existing users by verified email</span>
                  </div>
                  <div className="text-[11px] text-content-muted mt-0.5">
                    Unknown users are never auto-registered; only accounts created by Admin with a matching email (or explicitly linked) can sign in. Local 2FA is skipped on OIDC sign-in.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoLinkByEmail}
                  onChange={(e) => setAutoLinkByEmail(e.target.checked)}
                  className="mt-1 rounded border-border-default bg-canvas text-accent focus:ring-accent"
                />
              </label>

              {testResult && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs space-y-1 ${
                    testResult.reachable
                      ? "border-success-border bg-success-subtle text-content-primary"
                      : "border-danger-border bg-danger-subtle text-danger"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {testResult.reachable ? (
                      <CheckCircle2 className="h-4 w-4 text-success" />
                    ) : (
                      <XCircle className="h-4 w-4 text-danger" />
                    )}
                    <span>{testResult.message}</span>
                  </div>
                  {testResult.authorizationEndpoint && (
                    <div className="text-[11px] text-content-secondary font-mono break-all">
                      Auth Endpoint: {testResult.authorizationEndpoint}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  isLoading={testing}
                  onClick={() => void handleTest()}
                >
                  <span>Test Discovery</span>
                </Button>

                <Button type="submit" variant="primary" isLoading={saving}>
                  <Save className="h-3.5 w-3.5" />
                  <span>Save Configuration</span>
                </Button>
              </div>
            </>
          )}
        </Card>
      </form>
    </div>
  );
};
