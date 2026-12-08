import React from "react";
import { cn } from "../../lib/utils";

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  helperText?: string;
}

export const Textarea: React.FC<TextareaProps> = ({
  label,
  error,
  helperText,
  className,
  id,
  ...props
}) => {
  const textareaId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={textareaId} className="block text-xs font-medium text-content-secondary">
          {label}
        </label>
      )}

      <textarea
        id={textareaId}
        className={cn(
          "w-full bg-surface border border-border-default rounded-[14px] p-3.5 text-sm text-content-primary placeholder:text-content-muted transition-colors duration-150 focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/50 disabled:opacity-50",
          error && "border-danger focus:border-danger focus:ring-danger/40",
          className
        )}
        {...props}
      />

      {error ? (
        <p className="text-xs text-danger font-medium">{error}</p>
      ) : helperText ? (
        <p className="text-[11px] text-content-muted">{helperText}</p>
      ) : null}
    </div>
  );
};
