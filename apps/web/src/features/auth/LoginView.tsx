import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { OidcPublicConfig } from "@repo/contracts";
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../common/context/ToastContext";
import { api, ApiError } from "../../common/lib/api-client";
import { getErrorMessage } from "../../common/lib/errors";
import { AppLogo } from "../../common/components/app/Logo";
import { Badge } from "../../common/components/ui/Badge";
import { Card } from "../../common/components/ui/Card";
import { Button } from "../../common/components/ui/Button";
import { Input } from "../../common/components/ui/Input";
import { Heading } from "../../common/components/ui/Heading";
import { Skeleton } from "../../common/components/ui/Skeleton";

export const LoginView: React.FC = () => {
  const { login, verifyTwoFactor, register, refreshSession } = useAuth();
  const { success, error: toastError } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [checkingSetup, setCheckingSetup] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [oidcConfig, setOidcConfig] = useState<OidcPublicConfig>({
    enabled: false,
    displayName: "SSO",
  });

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [ssoLoading, setSsoLoading] = useState(false);

  useEffect(() => {
    const handlePageShow = () => setSsoLoading(false);
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  useEffect(() => {
    const oidcState = searchParams.get("oidc");
    const oidcErr = searchParams.get("oidc_error");

    if (oidcErr) {
      setFormError(oidcErr);
      toastError("SSO sign-in failed", oidcErr);
      setSearchParams({}, { replace: true });
    } else if (oidcState === "success") {
      setSearchParams({}, { replace: true });
      void refreshSession().then((ok) => {
        if (ok) {
          success("Signed in", "Authenticated via Single Sign-On");
        } else {
          setFormError("Could not complete SSO session. Please try again.");
        }
      });
    }
  }, [searchParams, setSearchParams, refreshSession, success, toastError]);

  useEffect(() => {
    let active = true;
    async function loadSetupStatus() {
      try {
        const [status, oidc] = await Promise.all([
          api.auth.setupStatus(),
          api.auth.getOidcPublicConfig().catch(() => ({
            enabled: false,
            displayName: "SSO",
          })),
        ]);
        if (active) {
          setNeedsSetup(Boolean(status.needsSetup && status.registrationOpen));
          setOidcConfig(oidc);
        }
      } catch {
        if (active) {
          setNeedsSetup(false);
        }
      } finally {
        if (active) {
          setCheckingSetup(false);
        }
      }
    }
    void loadSetupStatus();
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLoading(true);
    try {
      const trimmedUsername = username.trim();
      if (needsSetup) {
        await register(trimmedUsername, password);
        success(
          "Administrator created",
          `Welcome to PrivateGL, ${trimmedUsername}!`,
        );
      } else {
        const res = await login(trimmedUsername, password);
        if (res.requiresTwoFactor) {
          setChallengeToken(res.challengeToken);
          setTwoFactorCode("");
        } else {
          success("Welcome back", `Signed in as ${res.user.username}`);
        }
      }
    } catch (err: unknown) {
      if (needsSetup && err instanceof ApiError && err.status === 403) {
        setNeedsSetup(false);
      }
      const message = getErrorMessage(err) || "Invalid username or password";
      setFormError(message);
      toastError("Authentication failed", message);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeToken) return;
    setFormError(null);
    setLoading(true);
    try {
      await verifyTwoFactor(challengeToken, twoFactorCode.trim());
      success("Welcome back", "Two-factor verification successful");
    } catch (err: unknown) {
      const message = getErrorMessage(err) || "Invalid verification code";
      setFormError(message);
      toastError("Verification failed", message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-backdrop relative flex h-full w-full flex-col items-center justify-center overflow-y-auto bg-canvas p-4 sm:p-6">
      <div className="relative w-full max-w-md space-y-5">
        <Card
          variant="elevated"
          className="relative w-full overflow-hidden border-border-default p-7 shadow-2xl sm:p-8"
        >
          {/* Brand Identity */}
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-border-default bg-surface shadow-lg">
              <AppLogo size={38} showText={false} />
            </div>
            <Heading level={2} className="text-2xl tracking-tight">
              Private<span className="text-accent">GL</span>
            </Heading>
            <p className="mt-1 text-xs text-content-muted">
              {needsSetup
                ? "Initial Server Setup"
                : challengeToken
                  ? "Two-Factor Verification"
                  : "Self-hosted Photo & Video Gallery"}
            </p>
          </div>

          {checkingSetup ? (
            <div className="space-y-4 py-2">
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-11 w-full rounded-full" />
            </div>
          ) : challengeToken ? (
            <form onSubmit={handleVerifyTwoFactor} className="space-y-4">
              <div className="rounded-2xl border border-border-subtle bg-surface px-3.5 py-3 text-xs text-content-secondary">
                Enter the 6-digit code from your authenticator app, or a single-use
                recovery code.
              </div>

              <Input
                label="Verification Code"
                required
                autoFocus
                autoComplete="one-time-code"
                value={twoFactorCode}
                onChange={(e) => {
                  setTwoFactorCode(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="123456 or ABCD-EFGH"
                leftIcon={<KeyRound className="h-4 w-4" />}
              />

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-2.5 text-xs text-danger"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                isLoading={loading}
              >
                Verify & Sign In
              </Button>

              <button
                type="button"
                onClick={() => {
                  setChallengeToken(null);
                  setTwoFactorCode("");
                  setFormError(null);
                }}
                className="flex w-full items-center justify-center gap-1.5 py-1.5 text-xs text-content-muted hover:text-content-primary transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to sign in</span>
              </button>
            </form>
          ) : (
            <>
              {needsSetup && (
                <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-accent-border bg-accent-subtle px-3.5 py-3 text-xs text-content-primary">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">
                        First-time initialization
                      </span>
                      <Badge
                        variant="info"
                        className="px-1.5 py-0 text-[10px]"
                      >
                        Admin
                      </Badge>
                    </div>
                    <p className="text-[11px] leading-relaxed text-content-secondary">
                      Create the initial Administrator account. Public
                      registration closes automatically right after this step.
                    </p>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <Input
                  label={
                    needsSetup
                      ? "Administrator Username"
                      : "Username or Email"
                  }
                  required
                  autoFocus
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={
                    needsSetup
                      ? "Choose admin username (min. 3 chars)"
                      : "Enter username or email"
                  }
                  leftIcon={<UserIcon className="h-4 w-4" />}
                />

                <Input
                  label="Password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete={
                    needsSetup ? "new-password" : "current-password"
                  }
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={
                    needsSetup
                      ? "Set admin password (min. 5 chars)"
                      : "Enter your password"
                  }
                  leftIcon={<Lock className="h-4 w-4" />}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      className="cursor-pointer rounded-lg p-1 text-content-muted transition-colors hover:bg-surface-hover hover:text-content-primary"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  }
                />

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-danger-border bg-danger-subtle px-3.5 py-2.5 text-xs text-danger"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  className="mt-2 w-full"
                  disabled={ssoLoading}
                  isLoading={loading}
                >
                  {needsSetup
                    ? "Create Administrator Account"
                    : "Sign In to Gallery"}
                </Button>
              </form>

              {!needsSetup && oidcConfig.enabled && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="flex-1 border-t border-border-subtle" />
                    <span className="text-[11px] text-content-muted">or</span>
                    <div className="flex-1 border-t border-border-subtle" />
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="w-full"
                    disabled={loading}
                    isLoading={ssoLoading}
                    onClick={() => {
                      setFormError(null);
                      setSsoLoading(true);
                      window.location.assign(api.auth.getOidcLoginUrl());
                    }}
                  >
                    {!ssoLoading && (
                      <ShieldCheck className="h-4 w-4 text-accent" />
                    )}
                    <span>
                      {ssoLoading
                        ? `Redirecting to ${oidcConfig.displayName}...`
                        : `Continue with ${oidcConfig.displayName}`}
                    </span>
                  </Button>
                </div>
              )}

              <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-border-subtle pt-4 text-[11px] text-content-muted">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
                <span>
                  {needsSetup
                    ? "Additional users can be added later in Administration"
                    : "Accounts are provisioned by your PrivateGL administrator"}
                </span>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
};
