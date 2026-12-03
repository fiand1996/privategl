import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type {
  LinkedOidcAccount,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
  UserSessionRecord,
} from "@repo/contracts";
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge } from "../../../common/components/ui/Badge";
import { Button } from "../../../common/components/ui/Button";
import { Card } from "../../../common/components/ui/Card";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";
import { getErrorMessage } from "../../../common/lib/errors";
import { useAuth } from "../../../context/AuthContext";

export const SecuritySessionsSection: React.FC = () => {
  const { user, refreshSession, logout } = useAuth();
  const { success, error: toastError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [twoFactorStatus, setTwoFactorStatus] =
    useState<TwoFactorStatusResponse | null>(null);
  const [sessions, setSessions] = useState<UserSessionRecord[]>([]);
  const [oidcEnabled, setOidcEnabled] = useState(false);
  const [oidcDisplayName, setOidcDisplayName] = useState("SSO");
  const [linkedOidc, setLinkedOidc] = useState<LinkedOidcAccount[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  // 2FA Setup Modal State
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupPassword, setSetupPassword] = useState("");
  const [setupData, setSetupData] = useState<TwoFactorSetupResponse | null>(
    null
  );
  const [verifyCode, setVerifyCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [setupBusy, setSetupBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // 2FA Disable / Regenerate Modal State
  const [confirmMode, setConfirmMode] = useState<
    "disable" | "regenerate" | null
  >(null);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [linkingOidc, setLinkingOidc] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [tf, sess, oidcPub, accounts] = await Promise.all([
        api.auth.getTwoFactorStatus(),
        api.auth.listSessions(),
        api.auth.getOidcPublicConfig(),
        api.auth.listLinkedOidcAccounts(),
      ]);
      setTwoFactorStatus(tf);
      setSessions(sess);
      setOidcEnabled(oidcPub.enabled);
      setOidcDisplayName(oidcPub.displayName);
      setLinkedOidc(accounts);
    } catch {
      // ignore initial error
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (searchParams.get("oidc") === "linked") {
      success("SSO Linked", "Your OIDC identity has been linked to your account.");
      const next = new URLSearchParams(searchParams);
      next.delete("oidc");
      setSearchParams(next, { replace: true });
      void loadAll();
    }
  }, [searchParams, setSearchParams, success, loadAll]);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toastError("Copy failed", "Could not copy to clipboard");
    }
  };

  const handleStartSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupBusy(true);
    try {
      const res = await api.auth.startTwoFactorSetup(setupPassword);
      setSetupData(res);
      setVerifyCode("");
    } catch (err) {
      toastError("2FA setup failed", getErrorMessage(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const handleEnableTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupBusy(true);
    try {
      const res = await api.auth.enableTwoFactor(verifyCode.trim());
      setRecoveryCodes(res.recoveryCodes);
      setSetupData(null);
      setSetupPassword("");
      setVerifyCode("");
      await loadAll();
      await refreshSession();
      success(
        "Two-factor enabled",
        "Save your recovery codes in a safe place."
      );
    } catch (err) {
      toastError("Verification failed", getErrorMessage(err));
    } finally {
      setSetupBusy(false);
    }
  };

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmMode) return;
    setConfirmBusy(true);
    try {
      if (confirmMode === "disable") {
        await api.auth.disableTwoFactor(confirmPassword, confirmCode.trim());
        setConfirmMode(null);
        await loadAll();
        await refreshSession();
        success("2FA disabled", "Two-factor authentication has been turned off.");
      } else {
        const res = await api.auth.regenerateRecoveryCodes(
          confirmPassword,
          confirmCode.trim()
        );
        setConfirmMode(null);
        setRecoveryCodes(res.recoveryCodes);
        setSetupModalOpen(true);
        await loadAll();
        success("Recovery codes regenerated", "Previous codes are no longer valid.");
      }
      setConfirmPassword("");
      setConfirmCode("");
    } catch (err) {
      toastError("Action failed", getErrorMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRevokeSession = async (session: UserSessionRecord) => {
    setRevokingId(session.id);
    try {
      await api.auth.revokeSession(session.id);
      if (session.isCurrent) {
        logout();
        return;
      }
      setSessions((prev) => prev.filter((s) => s.id !== session.id));
      success("Session revoked", `Signed out ${session.deviceLabel}.`);
    } catch (err) {
      toastError("Failed to revoke session", getErrorMessage(err));
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOthers = async () => {
    setRevokingOthers(true);
    try {
      const res = await api.auth.revokeOtherSessions();
      await loadAll();
      success(
        "Other sessions signed out",
        `Revoked ${res.revokedCount} other active session(s).`
      );
    } catch (err) {
      toastError("Failed to revoke sessions", getErrorMessage(err));
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleLinkOidc = async () => {
    setLinkingOidc(true);
    try {
      const { url } = await api.auth.getOidcLinkUrl();
      window.location.assign(url);
    } catch (err) {
      toastError("Failed to start SSO link", getErrorMessage(err));
      setLinkingOidc(false);
    }
  };

  const handleUnlinkOidc = async (acc: LinkedOidcAccount) => {
    try {
      await api.auth.unlinkOidcAccount(acc.id);
      setLinkedOidc((prev) => prev.filter((item) => item.id !== acc.id));
      success("SSO unlinked", `Removed ${acc.providerName} connection.`);
    } catch (err) {
      toastError("Failed to unlink account", getErrorMessage(err));
    }
  };

  const closeSetupModal = () => {
    setSetupModalOpen(false);
    setSetupPassword("");
    setSetupData(null);
    setVerifyCode("");
    setRecoveryCodes(null);
  };

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="space-y-6">
      {/* Two-Factor Authentication */}
      <Card variant="default" className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-4 w-4 text-accent" />
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Two-Factor Authentication (2FA)
              </h3>
              <p className="text-[11px] text-content-muted">
                Require a 6-digit authenticator code when signing in with username/password (skipped on OIDC SSO)
              </p>
            </div>
          </div>

          <Badge variant={twoFactorStatus?.enabled ? "success" : "outline"}>
            {twoFactorStatus?.enabled ? "Enabled" : "Disabled"}
          </Badge>
        </div>

        {twoFactorStatus?.enabled ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-border-subtle bg-canvas px-4 py-3 text-xs text-content-secondary flex flex-wrap items-center justify-between gap-2">
              <span>
                Recovery codes remaining:{" "}
                <strong className="font-mono text-content-primary">
                  {twoFactorStatus.recoveryCodesRemaining}
                </strong>
              </span>
              {twoFactorStatus.enabledAt && (
                <span className="text-[11px] text-content-muted">
                  Enabled {new Date(twoFactorStatus.enabledAt).toLocaleDateString()}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setConfirmPassword("");
                  setConfirmCode("");
                  setConfirmMode("regenerate");
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Regenerate Recovery Codes</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirmPassword("");
                  setConfirmCode("");
                  setConfirmMode("disable");
                }}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                <span>Disable 2FA</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-content-muted">
              Protect your password sign-in using any TOTP app (Google Authenticator, 1Password, Bitwarden, Ente Auth).
            </p>
            <Button
              type="button"
              size="sm"
              variant="primary"
              onClick={() => setSetupModalOpen(true)}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Enable 2FA</span>
            </Button>
          </div>
        )}
      </Card>

      {/* Connected OIDC Accounts */}
      {(oidcEnabled || linkedOidc.length > 0) && (
        <Card variant="default" className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
            <div className="flex items-center gap-2.5">
              <Link2 className="h-4 w-4 text-accent" />
              <div>
                <h3 className="text-sm font-semibold text-content-primary">
                  Single Sign-On ({oidcDisplayName})
                </h3>
                <p className="text-[11px] text-content-muted">
                  Link your external OIDC identity to sign in directly without a password
                </p>
              </div>
            </div>

            {oidcEnabled && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                isLoading={linkingOidc}
                onClick={() => void handleLinkOidc()}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Link {oidcDisplayName}</span>
              </Button>
            )}
          </div>

          {linkedOidc.length === 0 ? (
            <p className="text-xs text-content-muted">
              No external SSO identity linked yet.
              {user?.email
                ? ` Matching email (${user.email}) will also auto-link on first SSO login.`
                : ""}
            </p>
          ) : (
            <div className="space-y-2">
              {linkedOidc.map((acc) => (
                <div
                  key={acc.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-content-primary flex items-center gap-2">
                      <span>{acc.providerName}</span>
                      <Badge variant="success">Linked</Badge>
                    </div>
                    <div className="text-[11px] text-content-muted truncate mt-0.5">
                      {acc.email || acc.subject}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-danger hover:bg-danger-subtle shrink-0"
                    onClick={() => void handleUnlinkOidc(acc)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Unlink</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Active Sessions */}
      <Card variant="default" className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="flex items-center gap-2.5">
            <Monitor className="h-4 w-4 text-accent" />
            <div>
              <h3 className="text-sm font-semibold text-content-primary">
                Active Sessions
              </h3>
              <p className="text-[11px] text-content-muted">
                Devices signed in with an active refresh session
              </p>
            </div>
          </div>

          {otherSessionsCount > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              isLoading={revokingOthers}
              onClick={() => void handleRevokeOthers()}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out All Other ({otherSessionsCount})</span>
            </Button>
          )}
        </div>

        {loadingData ? (
          <p className="text-xs text-content-muted">Loading active sessions...</p>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-content-muted">No active sessions found.</p>
        ) : (
          <div className="space-y-2">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas px-4 py-3 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 font-semibold text-content-primary">
                    <span>{session.deviceLabel}</span>
                    {session.isCurrent && (
                      <Badge variant="info">Current Device</Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-content-muted">
                    {session.ipAddress ? `${session.ipAddress} · ` : ""}
                    Last active {new Date(session.lastActiveAt).toLocaleString()}
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={revokingId === session.id}
                  onClick={() => void handleRevokeSession(session)}
                  className="text-danger hover:bg-danger-subtle"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{session.isCurrent ? "Sign Out" : "Revoke"}</span>
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Setup 2FA / Recovery Codes Modal */}
      <Modal
        isOpen={setupModalOpen}
        onClose={closeSetupModal}
        maxWidth="md"
        title={
          recoveryCodes
            ? "Save Your Recovery Codes"
            : setupData
              ? "Scan Authenticator QR Code"
              : "Enable Two-Factor Authentication"
        }
        description={
          recoveryCodes
            ? "Each recovery code can only be used once if you lose access to your authenticator app."
            : setupData
              ? "Scan this QR code in your authenticator app, then enter the 6-digit verification code."
              : "Confirm your current password to generate a new 2FA secret."
        }
      >
        {recoveryCodes ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-border-default bg-canvas p-4 font-mono text-xs text-content-primary">
              {recoveryCodes.map((code) => (
                <div key={code} className="rounded-lg bg-surface px-2.5 py-1.5 text-center">
                  {code}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void copyText(recoveryCodes.join("\n"), "recovery")}
              >
                {copiedKey === "recovery" ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedKey === "recovery" ? "Copied" : "Copy All"}</span>
              </Button>

              <Button type="button" variant="primary" size="sm" onClick={closeSetupModal}>
                Done
              </Button>
            </div>
          </div>
        ) : setupData ? (
          <form onSubmit={handleEnableTwoFactor} className="space-y-4">
            <div className="flex justify-center rounded-2xl border border-border-subtle bg-canvas p-4">
              <img
                src={setupData.qrDataUrl}
                alt="2FA TOTP QR Code"
                className="h-44 w-44 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-border-subtle bg-canvas px-3 py-2 text-xs">
              <span className="font-mono text-content-secondary truncate">
                {setupData.secret}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void copyText(setupData.secret, "secret")}
              >
                {copiedKey === "secret" ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </Button>
            </div>

            <Input
              label="6-Digit Verification Code"
              required
              autoFocus
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
              placeholder="123456"
              leftIcon={<KeyRound className="h-4 w-4" />}
            />

            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={closeSetupModal}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={setupBusy}>
                Verify & Enable
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleStartSetup} className="space-y-4">
            <Input
              label="Current Password"
              type="password"
              required
              autoFocus
              value={setupPassword}
              onChange={(e) => setSetupPassword(e.target.value)}
              placeholder="Enter your password"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={closeSetupModal}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={setupBusy}>
                Continue
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Disable / Regenerate Recovery Codes Confirmation Modal */}
      <Modal
        isOpen={Boolean(confirmMode)}
        onClose={() => setConfirmMode(null)}
        maxWidth="md"
        title={
          confirmMode === "disable"
            ? "Disable Two-Factor Authentication"
            : "Regenerate Recovery Codes"
        }
        description="Confirm your password and a valid authenticator code."
      >
        <form onSubmit={handleConfirmAction} className="space-y-4">
          <Input
            label="Current Password"
            type="password"
            required
            autoFocus
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Enter your password"
          />

          <Input
            label="Authenticator or Recovery Code"
            required
            value={confirmCode}
            onChange={(e) => setConfirmCode(e.target.value)}
            placeholder="123456"
          />

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmMode(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={confirmMode === "disable" ? "danger" : "primary"}
              isLoading={confirmBusy}
            >
              {confirmMode === "disable" ? "Disable 2FA" : "Regenerate Codes"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
