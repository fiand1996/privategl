import { MediaTimelineGroup } from "@repo/contracts";
import { CheckCircle2 } from "lucide-react";
import React from "react";

/**
 * Toggles selection for every media item inside a date group.
 */
export function toggleMediaGroupSelection(
  prev: Set<string>,
  group: MediaTimelineGroup,
): Set<string> {
  const allSelected =
    group.items.length > 0 && group.items.every((item) => prev.has(item.id));
  const next = new Set(prev);
  for (const item of group.items) {
    if (allSelected) {
      next.delete(item.id);
    } else {
      next.add(item.id);
    }
  }
  return next;
}

interface MediaDateGroupHeaderProps {
  group: MediaTimelineGroup;
  selectedIds: Set<string>;
  onToggleGroup: (group: MediaTimelineGroup) => void;
  labelPrefix?: string;
  className?: string;
}

export const MediaDateGroupHeader: React.FC<MediaDateGroupHeaderProps> = ({
  group,
  selectedIds,
  onToggleGroup,
  labelPrefix = "",
  className = "py-1",
}) => {
  const showSelectAll = group.items.length > 1;
  const allGroupSelected =
    showSelectAll && group.items.every((item) => selectedIds.has(item.id));
  const keepVisible = allGroupSelected || selectedIds.size > 0;

  return (
    <div className={`flex items-center gap-2.5 group/header ${className}`}>
      {showSelectAll && (
        <button
          type="button"
          onClick={() => onToggleGroup(group)}
          className={`group/selectbtn h-5 rounded-full flex items-center justify-center transition-all duration-150 cursor-pointer shrink-0 overflow-hidden ${
            keepVisible
              ? "w-5 border opacity-100 scale-100 pointer-events-auto"
              : "w-0 border-0 -mr-2.5 opacity-0 scale-75 pointer-events-none group-hover/header:w-5 group-hover/header:border group-hover/header:mr-0 group-hover/header:opacity-100 group-hover/header:scale-100 group-hover/header:pointer-events-auto focus-visible:w-5 focus-visible:border focus-visible:mr-0 focus-visible:opacity-100 focus-visible:scale-100 focus-visible:pointer-events-auto [@media(hover:none)]:w-5 [@media(hover:none)]:border [@media(hover:none)]:mr-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:scale-100 [@media(hover:none)]:pointer-events-auto"
          } ${
            allGroupSelected
              ? "bg-accent border-accent text-accent-foreground"
              : "border-border-default/80 bg-surface/80 hover:border-accent text-content-muted"
          }`}
          title={
            allGroupSelected
              ? `Deselect all ${group.items.length} items in ${group.dateLabel}`
              : `Select all ${group.items.length} items in ${group.dateLabel}`
          }
          aria-label={`Select all in ${group.dateLabel}`}
        >
          <CheckCircle2
            className={`h-3.5 w-3.5 transition-opacity ${
              allGroupSelected
                ? "opacity-100"
                : "opacity-0 group-hover/selectbtn:opacity-70"
            }`}
          />
        </button>
      )}

      <h2 className="text-xs sm:text-sm font-semibold tracking-tight text-content-primary">
        {labelPrefix}
        {group.dateLabel}
      </h2>
      {group.locationLabel && (
        <span className="text-xs font-normal text-content-muted truncate max-w-xs">
          · {group.locationLabel}
        </span>
      )}
      <span className="text-[11px] font-normal text-content-muted shrink-0">
        ({group.items.length})
      </span>
    </div>
  );
};
