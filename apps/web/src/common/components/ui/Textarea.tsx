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
        <label htmlFor={textareaId} className="block text-xs font-semibold text-content-secondary uppercase tracking-wider">
          {label}
        </label>
      )}

      <textarea
        id={textareaId}
        className={cn(
          "w-full bg-canvas border border-border-default rounded-xl p-3.5 text-sm text-content-primary placeholder:text-content-muted transition duration-150 focus:outline-none focus:border-accent disabled:opacity-50",
          error && "border-danger focus:border-danger",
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
