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
    success: "bg-success-subtle text-success border-transparent",
    warning: "bg-warning-subtle text-warning border-transparent",
    danger: "bg-danger-subtle text-danger border-transparent",
    info: "bg-info-subtle text-info border-transparent",
    outline: "bg-transparent text-content-secondary border-border-default",
  }[variant];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 px-2 py-[3px] rounded-full text-[11px] font-semibold leading-none border",
        styles,
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
