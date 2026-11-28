import React from "react";
import { cn } from "../../lib/utils";

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "interactive" | "elevated" | "glass";
}

export const Card: React.FC<CardProps> = ({
  children,
  className,
  variant = "default",
  ...props
}) => {
  const styles = {
    default:
      "bg-surface border border-border-subtle rounded-2xl p-5 transition-colors duration-150",
    interactive:
      "bg-surface hover:bg-surface-hover border border-border-subtle hover:border-border-hover rounded-2xl p-5 transition-colors duration-150 cursor-pointer",
    elevated:
      "bg-elevated border border-border-default rounded-3xl p-6 shadow-xl",
    glass:
      "bg-surface/75 backdrop-blur-md border border-border-subtle rounded-2xl p-5",
  }[variant];

  return (
    <div className={cn(styles, className)} {...props}>
      {children}
    </div>
  );
};
