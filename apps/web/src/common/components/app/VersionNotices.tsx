import {
  isComparableVersion,
  normalizeSemverString,
  type ReleaseUpdateStatus,
} from "@repo/contracts";
import { ArrowUpRight, BellOff, Clock, RefreshCw, Sparkles } from "lucide-react";
import React from "react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Modal } from "../ui/Modal";

const REMIND_UNTIL_STORAGE_KEY = "privategl_update_remind_until";
const IGNORED_VERSION_STORAGE_KEY = "privategl_update_ignored_version";
export const UPDATE_REMIND_LATER_MS = 3 * 24 * 60 * 60 * 1000;

export function isUpdateDismissed(latestVersion: string): boolean {
  try {
    const ignored = localStorage.getItem(IGNORED_VERSION_STORAGE_KEY);
    if (
      ignored &&
      normalizeSemverString(ignored) === normalizeSemverString(latestVersion)
    ) {
      return true;
    }

    const remindUntilRaw = localStorage.getItem(REMIND_UNTIL_STORAGE_KEY);
    if (remindUntilRaw) {
      const remindUntil = Number(remindUntilRaw);
      if (Number.isFinite(remindUntil) && Date.now() < remindUntil) {
        return true;
      }
      localStorage.removeItem(REMIND_UNTIL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts
  }
  return false;
}

export function snoozeUpdateReminder(): void {
  try {
    localStorage.setItem(
      REMIND_UNTIL_STORAGE_KEY,
      String(Date.now() + UPDATE_REMIND_LATER_MS),
    );
  } catch {
    // Ignore storage errors
  }
}

export function ignoreUpdateVersion(latestVersion: string): void {
  try {
    localStorage.setItem(
      IGNORED_VERSION_STORAGE_KEY,
      normalizeSemverString(latestVersion),
    );
    localStorage.removeItem(REMIND_UNTIL_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface ServerMismatchBannerProps {
  frontendVersion: string;
  backendVersion: string;
  onReload: () => void;
}

export const ServerMismatchBanner: React.FC<ServerMismatchBannerProps> = ({
  frontendVersion,
  backendVersion,
  onReload,
}) => {
  const normalizedBe = normalizeSemverString(backendVersion);
  const normalizedFe = normalizeSemverString(frontendVersion);

  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-info-border bg-info-subtle px-4 py-2.5 text-xs text-content-primary sm:px-6"
    >
      <div className="flex items-center gap-2.5">
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-info/15 text-info">
          <RefreshCw className="h-3.5 w-3.5" />
        </div>
        <div className="leading-snug">
          <span className="font-semibold text-content-primary">
            App update ready (v{normalizedBe})
          </span>
          <span className="ml-1.5 text-content-secondary">
            {isComparableVersion(normalizedFe)
              ? `You are still viewing v${normalizedFe}. Reload to load the latest interface.`
              : "The backend has been updated. Reload to get the latest interface and fixes."}
          </span>
        </div>
      </div>

      <Button size="sm" variant="primary" onClick={onReload}>
        <RefreshCw className="h-3.5 w-3.5" />
        <span>Reload Page</span>
      </Button>
    </div>
  );
};

interface ReleaseUpdateModalProps {
  isOpen: boolean;
  update: ReleaseUpdateStatus | null;
  onCloseSession: () => void;
  onRemindLater: () => void;
  onIgnore: (version: string) => void;
}

export const ReleaseUpdateModal: React.FC<ReleaseUpdateModalProps> = ({
  isOpen,
  update,
  onCloseSession,
  onRemindLater,
  onIgnore,
}) => {
  if (!update || !update.latestVersion || !update.releaseUrl) {
    return null;
  }

  const currentNormalized = normalizeSemverString(update.currentVersion);
  const latestNormalized = normalizeSemverString(update.latestVersion);

  const handleOpenRelease = () => {
    window.open(update.releaseUrl as string, "_blank", "noopener,noreferrer");
    onCloseSession();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onCloseSession}
      maxWidth="md"
      title="New PrivateGL Release Available"
      description="A newer release has been published on GitHub."
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-border-default bg-canvas p-4">
          <div className="space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wide text-content-muted">
              Installed
            </div>
            <div className="font-mono text-sm font-semibold text-content-secondary">
              v{currentNormalized}
            </div>
          </div>

          <div className="flex items-center gap-2 text-accent">
            <Sparkles className="h-4 w-4" />
          </div>

          <div className="space-y-1 text-right">
            <div className="text-[11px] font-medium uppercase tracking-wide text-content-muted">
              Latest Release
            </div>
            <div className="flex items-center justify-end gap-2">
              <Badge variant="info">v{latestNormalized}</Badge>
            </div>
          </div>
        </div>

        {(update.releaseName || update.publishedAt) && (
          <div className="rounded-xl border border-border-subtle bg-surface px-3.5 py-2.5 text-xs text-content-secondary">
            {update.releaseName && (
              <div className="font-medium text-content-primary">
                {update.releaseName}
              </div>
            )}
            {update.publishedAt && (
              <div className="mt-0.5 text-[11px] text-content-muted">
                Published{" "}
                {new Date(update.publishedAt).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          <Button
            variant="primary"
            className="w-full justify-center"
            onClick={handleOpenRelease}
          >
            <span>View Release on GitHub</span>
            <ArrowUpRight className="h-4 w-4" />
          </Button>

          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="justify-center"
              onClick={onRemindLater}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>Remind Later (3d)</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              className="justify-center"
              onClick={() => onIgnore(latestNormalized)}
            >
              <BellOff className="h-3.5 w-3.5" />
              <span>Ignore Version</span>
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
