import React, { useMemo } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { Button } from "./Button";

export interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  limit: number;
  onPageChange: (page: number) => void;
  onLimitChange?: (limit: number) => void;
  limitOptions?: number[];
  itemName?: string;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  totalPages,
  totalItems,
  limit,
  onPageChange,
  onLimitChange,
  limitOptions = [10, 25, 50, 100],
  itemName = "items",
  className = "",
}) => {
  const paginationRange = useMemo(() => {
    const delta = 2;
    const range: Array<number | string> = [];
    for (
      let i = Math.max(2, page - delta);
      i <= Math.min(totalPages - 1, page + delta);
      i++
    ) {
      range.push(i);
    }

    if (page - delta > 2) {
      range.unshift("...");
    }
    range.unshift(1);

    if (page + delta < totalPages - 1) {
      range.push("...");
    }
    if (totalPages > 1) {
      range.push(totalPages);
    }

    return range;
  }, [page, totalPages]);

  if (totalItems <= 0) return null;

  const startItem = (page - 1) * limit + 1;
  const endItem = Math.min(page * limit, totalItems);

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-4 py-3 px-4 bg-surface border border-border-default rounded-2xl shadow-xs text-xs text-content-secondary ${className}`}
    >
      <div className="flex items-center gap-3">
        <span>
          Showing{" "}
          <strong className="text-content-primary font-mono">{startItem}</strong>{" "}
          to{" "}
          <strong className="text-content-primary font-mono">{endItem}</strong> of{" "}
          <strong className="text-content-primary font-mono">{totalItems}</strong>{" "}
          {itemName}
        </span>

        {onLimitChange && (
          <div className="flex items-center gap-1.5 ml-2">
            <span className="text-content-muted">Per page:</span>
            <select
              value={limit}
              onChange={(e) => {
                onLimitChange(Number(e.target.value));
                onPageChange(1);
              }}
              aria-label="Items per page"
              className="bg-muted border border-border-default rounded-lg px-2 py-1 text-content-primary cursor-pointer focus:outline-none focus:border-accent-border font-mono text-xs"
            >
              {limitOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="icon"
            disabled={page <= 1}
            onClick={() => onPageChange(1)}
            title="First Page"
            className="w-7 h-7"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="secondary"
            size="icon"
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            title="Previous Page"
            className="w-7 h-7"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>

          <div className="flex items-center gap-1 px-1">
            {paginationRange.map((item, idx) => {
              if (typeof item === "string") {
                return (
                  <span
                    key={`ellipsis-${idx}`}
                    className="px-1 text-content-subtle"
                  >
                    ...
                  </span>
                );
              }
              const isCurrent = item === page;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => onPageChange(item)}
                  className={`w-7 h-7 rounded-lg font-mono text-xs font-medium cursor-pointer transition flex items-center justify-center border ${
                    isCurrent
                      ? "bg-accent text-accent-foreground border-accent font-bold"
                      : "bg-surface hover:bg-surface-hover text-content-secondary border-border-default"
                  }`}
                >
                  {item}
                </button>
              );
            })}
          </div>

          <Button
            variant="secondary"
            size="icon"
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            title="Next Page"
            className="w-7 h-7"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>

          <Button
            variant="secondary"
            size="icon"
            disabled={page >= totalPages}
            onClick={() => onPageChange(totalPages)}
            title="Last Page"
            className="w-7 h-7"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
};
