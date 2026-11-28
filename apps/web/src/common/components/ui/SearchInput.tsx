import React from "react";
import { Search, X } from "lucide-react";
import { cn } from "../../lib/utils";

export interface SearchInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  className?: string;
  wrapperClassName?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  onClear,
  className,
  wrapperClassName,
  placeholder = "Search...",
  ...props
}) => {
  return (
    <div className={cn("relative flex items-center w-full", wrapperClassName)}>
      <Search className="absolute left-3 w-4 h-4 text-content-muted pointer-events-none" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={cn(
          "w-full bg-surface border border-border-default rounded-xl pl-9 pr-8 py-2 text-sm text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent transition-colors",
          className
        )}
        {...props}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            onClear?.();
          }}
          className="absolute right-2.5 p-0.5 rounded-md text-content-muted hover:text-content-primary hover:bg-muted transition cursor-pointer"
          title="Clear search"
          aria-label="Clear search"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};
