import React from "react";
import { cn } from "../../lib/utils";

interface TextProps extends React.HTMLAttributes<HTMLParagraphElement> {
  variant?: "primary" | "secondary" | "muted" | "accent" | "danger" | "success" | "warning";
  size?: "xs" | "sm" | "base" | "lg";
  weight?: "normal" | "medium" | "semibold" | "bold";
  mono?: boolean;
}

export const Text: React.FC<TextProps> = ({
  children,
  className,
  variant = "primary",
  size = "sm",
  weight = "normal",
  mono = false,
  ...props
}) => {
  const variantStyles = {
    primary: "text-content-primary",
    secondary: "text-content-secondary",
    muted: "text-content-muted",
    accent: "text-accent",
    danger: "text-danger",
    success: "text-success",
    warning: "text-warning",
  }[variant];

  const sizeStyles = {
    xs: "text-xs",
    sm: "text-sm",
    base: "text-base",
    lg: "text-lg",
  }[size];

  const weightStyles = {
    normal: "font-normal",
    medium: "font-medium",
    semibold: "font-semibold",
    bold: "font-bold",
  }[weight];

  return (
    <p
      className={cn(variantStyles, sizeStyles, weightStyles, mono && "font-mono", className)}
      {...props}
    >
      {children}
    </p>
  );
};
