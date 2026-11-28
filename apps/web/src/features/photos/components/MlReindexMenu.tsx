import React from "react";
import { Sparkles } from "lucide-react";
import { MlReindexModule } from "@repo/contracts";
import { MlReindexOption } from "../utils/ml-reindex";

interface MlReindexMenuProps {
  options: MlReindexOption[];
  busy?: boolean;
  variant?: "pill" | "dropdown";
  onSelect: (modules?: MlReindexModule[]) => void;
  className?: string;
}

export const MlReindexMenu: React.FC<MlReindexMenuProps> = ({
  options,
  busy = false,
  variant = "pill",
  onSelect,
  className = "",
}) => {
  if (options.length === 0) return null;

  const isDropdown = variant === "dropdown";

  return (
    <div
      className={`flex border border-border-default bg-elevated/95 shadow-2xl backdrop-blur-md animate-in fade-in duration-100 ${
        isDropdown
          ? "w-44 flex-col items-stretch gap-0.5 rounded-xl p-1.5"
          : "flex-wrap items-center gap-1 rounded-full px-2.5 py-1.5"
      } ${className}`}
    >
      <button
        type="button"
        disabled={busy}
        onClick={() => onSelect(undefined)}
        className={`inline-flex items-center gap-1.5 text-xs font-semibold text-accent bg-accent-subtle hover:bg-accent/20 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
          isDropdown
            ? "w-full rounded-lg px-2.5 py-1.5 text-left"
            : "rounded-full px-2.5 py-1"
        }`}
        title="Reindex all enabled ML modules"
      >
        <Sparkles className="h-3 w-3 shrink-0" />
        <span>All Active</span>
      </button>
      {options.map((opt) => (
        <button
          key={opt.module}
          type="button"
          disabled={busy}
          onClick={() => onSelect([opt.module])}
          className={`text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
            isDropdown
              ? "w-full rounded-lg px-2.5 py-1.5 text-left"
              : "rounded-full px-2.5 py-1"
          }`}
          title={`Reindex ${opt.label} only`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
};
