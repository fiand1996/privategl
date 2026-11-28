import React from "react";
import { CheckSquare, X } from "lucide-react";
import { Button } from "./Button";

export interface BulkActionBarProps {
  selectedCount: number;
  totalCount?: number;
  onClearSelection: () => void;
  onSelectAll?: () => void;
  allSelected?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  selectedCount,
  totalCount,
  onClearSelection,
  onSelectAll,
  allSelected = false,
  children,
  className = "",
}) => {
  if (selectedCount <= 0) return null;

  return (
    <div
      className={`sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 p-3 bg-elevated border border-accent-border/40 rounded-2xl shadow-lg backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-150 ${className}`}
    >
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 px-3 py-1 bg-accent-subtle border border-accent-border rounded-xl text-accent text-xs font-semibold">
          <CheckSquare className="w-4 h-4" />
          <span>
            {selectedCount} selected {totalCount ? `of ${totalCount}` : ""}
          </span>
        </div>

        {onSelectAll && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onSelectAll}
            className="text-xs"
          >
            {allSelected ? "Deselect page" : "Select all on page"}
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          onClick={onClearSelection}
          className="text-xs text-content-muted hover:text-content-primary"
        >
          <X className="w-3 h-3 mr-1" />
          Clear
        </Button>
      </div>

      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
};
