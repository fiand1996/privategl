import {
  AssistantDeploymentMode,
  AssistantProviderConfig,
  AssistantStatusResponse,
} from "@repo/contracts";
import {
  Bot,
  Cloud,
  Cpu,
  Maximize2,
  PanelLeft,
  Settings,
  Shield,
  X,
} from "lucide-react";
import React from "react";
import { Badge } from "../../../common/components/ui/Badge";
import { Button } from "../../../common/components/ui/Button";

interface AssistantHeaderProps {
  isDrawer: boolean;
  spaceName?: string;
  status: AssistantStatusResponse | null;
  effectiveProvider: AssistantProviderConfig | null;
  streaming: boolean;
  isSpaceOwner: boolean;
  isAdmin: boolean;
  onOpenSidebar: () => void;
  onSelectProvider: (providerId: string) => void;
  onOpenPolicyModal: () => void;
  onNavigateAdminProviders: () => void;
  onExpand?: () => void;
  onClose?: () => void;
}

export const AssistantHeader: React.FC<AssistantHeaderProps> = ({
  isDrawer,
  spaceName,
  status,
  effectiveProvider,
  streaming,
  isSpaceOwner,
  isAdmin,
  onOpenSidebar,
  onSelectProvider,
  onOpenPolicyModal,
  onNavigateAdminProviders,
  onExpand,
  onClose,
}) => (
  <header className="shrink-0 border-b border-border-default bg-surface/60 backdrop-blur-md px-4 py-3 flex flex-wrap items-center justify-between gap-2">
    <div className="flex items-center gap-2.5 min-w-0">
      <button
        type="button"
        onClick={onOpenSidebar}
        className={`${
          isDrawer ? "" : "md:hidden"
        } p-1.5 rounded-lg text-content-secondary hover:bg-surface-hover cursor-pointer`}
        aria-label="Open conversations"
      >
        <PanelLeft className="h-4.5 w-4.5" />
      </button>
      <div className="h-8 w-8 rounded-xl bg-accent-subtle text-accent flex items-center justify-center shrink-0">
        <Bot className="h-4.5 w-4.5" />
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <h1 className="text-sm font-bold text-content-primary">
            AI Assistant
          </h1>
          {!isDrawer && spaceName && (
            <Badge variant="outline">{spaceName}</Badge>
          )}
          {effectiveProvider && (
            <Badge
              variant={
                effectiveProvider.deploymentMode ===
                AssistantDeploymentMode.LOCAL
                  ? "success"
                  : "info"
              }
              className={isDrawer ? "max-w-[180px]" : undefined}
            >
              {effectiveProvider.deploymentMode ===
              AssistantDeploymentMode.LOCAL ? (
                <Cpu className="h-3 w-3 shrink-0" />
              ) : (
                <Cloud className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate">
                {effectiveProvider.name} · {effectiveProvider.model}
              </span>
            </Badge>
          )}
        </div>
      </div>
    </div>

    <div className="flex items-center gap-1.5 flex-wrap">
      {status && status.availableProviders.length > 1 && (
        <select
          value={effectiveProvider?.id ?? ""}
          onChange={(e) => onSelectProvider(e.target.value)}
          disabled={streaming}
          className="bg-canvas border border-border-default rounded-full px-3 py-1 text-xs text-content-primary focus:outline-none focus:border-accent max-w-[160px]"
          aria-label="Select AI Provider"
        >
          {status.availableProviders.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.model})
            </option>
          ))}
        </select>
      )}

      {isSpaceOwner && (
        <Button
          type="button"
          size={isDrawer ? "icon" : "sm"}
          variant={isDrawer ? "ghost" : "outline"}
          onClick={onOpenPolicyModal}
          title="Space AI Assistant Policy"
        >
          <Shield className="h-3.5 w-3.5" />
          {!isDrawer && <span>Space Policy</span>}
        </Button>
      )}

      {isAdmin && (
        <Button
          type="button"
          size={isDrawer ? "icon" : "sm"}
          variant="ghost"
          onClick={onNavigateAdminProviders}
          title="Manage AI Providers"
        >
          <Settings className="h-3.5 w-3.5" />
          {!isDrawer && <span>Providers</span>}
        </Button>
      )}

      {isDrawer && onExpand && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onExpand}
          title="Open full page"
          aria-label="Open full page"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </Button>
      )}

      {isDrawer && onClose && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onClose}
          title="Close assistant"
          aria-label="Close assistant"
        >
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  </header>
);
