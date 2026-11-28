import React from "react";
import { cn } from "../../lib/utils";

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "success" | "warning" | "danger" | "info" | "outline";
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  className,
  variant = "default",
  ...props
}) => {
  const styles = {
    default: "bg-muted text-content-secondary border-transparent",
    success: "bg-success-subtle text-success border-success-border",
    warning: "bg-warning-subtle text-warning border-warning-border",
    danger: "bg-danger-subtle text-danger border-danger-border",
    info: "bg-info-subtle text-info border-info-border",
    outline: "bg-transparent text-content-muted border-border-default",
  }[variant];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border",
        styles,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
