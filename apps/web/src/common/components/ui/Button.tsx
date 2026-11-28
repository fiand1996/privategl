import React from "react";
import { cn } from "../../lib/utils";
import { Loader2 } from "lucide-react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "subtle";
  size?: "sm" | "md" | "lg" | "icon";
  isLoading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  className,
  variant = "primary",
  size = "md",
  isLoading = false,
  disabled,
  ...props
}) => {
  const baseStyles =
    "inline-flex items-center justify-center font-medium transition-colors duration-150 cursor-pointer select-none disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-border";

  const variantStyles = {
    primary:
      "bg-accent hover:bg-accent-hover text-accent-foreground font-semibold",
    secondary:
      "bg-muted hover:bg-muted-hover text-content-primary font-medium",
    outline:
      "bg-transparent hover:bg-surface-hover text-content-primary border border-border-default hover:border-border-hover",
    ghost:
      "bg-transparent hover:bg-surface-hover text-content-secondary hover:text-content-primary",
    danger:
      "bg-danger-subtle hover:bg-danger text-danger hover:text-content-inverse border border-danger-border font-semibold",
    subtle:
      "bg-accent-subtle hover:bg-accent/25 text-accent font-medium",
  }[variant];

  const sizeStyles = {
    sm: "px-3.5 py-1.5 text-xs rounded-full gap-1.5",
    md: "px-5 py-2 text-sm rounded-full gap-2",
    lg: "px-6 py-2.5 text-base rounded-full gap-2.5",
    icon: "p-2 rounded-full text-sm",
  }[size];

  return (
    <button
      className={cn(baseStyles, variantStyles, sizeStyles, className)}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  );
};
