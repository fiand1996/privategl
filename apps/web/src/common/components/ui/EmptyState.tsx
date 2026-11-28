import React from "react";
import { cn } from "../../lib/utils";
import { Heading } from "./Heading";
import { Button } from "./Button";

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}) => {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-3xl border border-border-subtle bg-surface/40 px-6 py-16 text-center flex flex-col items-center justify-center gap-4",
        className
      )}
    >
      {/* Subtle circular icon medallion with soft ambient halo */}
      <div className="relative flex items-center justify-center">
        <div className="absolute -inset-2 rounded-full bg-accent-subtle/60 blur-md pointer-events-none" />
        <div className="relative flex h-14 w-14 items-center justify-center rounded-full border border-border-subtle bg-elevated text-accent shadow-sm">
          {icon}
        </div>
      </div>

      <div className="max-w-md space-y-1.5">
        <Heading level={3} className="text-base font-semibold tracking-tight text-content-primary">
          {title}
        </Heading>
        <p className="text-xs sm:text-sm text-content-muted leading-relaxed">
          {description}
        </p>
      </div>

      {actionLabel && onAction && (
        <Button
          variant="primary"
          size="sm"
          onClick={onAction}
          className="mt-1 rounded-full px-5"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
};
