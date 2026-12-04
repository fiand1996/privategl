import { MediaSearchType, MediaType } from "@repo/contracts";
import {
  Calendar,
  Film,
  Image as ImageIcon,
  MapPin,
  RotateCcw,
  SlidersHorizontal,
  Users,
  Video,
  X,
} from "lucide-react";
import React from "react";
import type { PersonRecord } from "@repo/contracts";
import {
  DatePreset,
  FilterPopoverKey,
  SEARCH_TYPE_OPTIONS,
  SearchFilterState,
} from "../types";

export interface SearchFilterPillsProps {
  activeTab: FilterPopoverKey;
  onSelectTab: (tab: FilterPopoverKey) => void;
  currentFilters: SearchFilterState;
  peopleList: PersonRecord[];
  placeActive: boolean;
  advancedActiveCount: number;
  hasAnyCriteria: boolean;
  onResetAll: () => void;
  onClose: () => void;
}

function pillClass(isSelectedTab: boolean, isModified: boolean): string {
  if (isSelectedTab) {
    return "bg-accent text-accent-foreground font-semibold shadow-xs";
  }
  if (isModified) {
    return "bg-accent-subtle text-accent font-semibold ring-1 ring-accent-border";
  }
  return "bg-surface text-content-secondary hover:text-content-primary hover:bg-surface-hover";
}

export const SearchFilterPills: React.FC<SearchFilterPillsProps> = ({
  activeTab,
  onSelectTab,
  currentFilters,
  peopleList,
  placeActive,
  advancedActiveCount,
  hasAnyCriteria,
  onResetAll,
  onClose,
}) => {
  const activeTypeOption =
    SEARCH_TYPE_OPTIONS.find((o) => o.id === currentFilters.searchType) ||
    SEARCH_TYPE_OPTIONS[0];
  const ActiveTypeIcon = activeTypeOption.icon;
  const isTypeModified = currentFilters.searchType !== MediaSearchType.CONTEXT;

  const placeSummary =
    currentFilters.locationCity ||
    currentFilters.locationState ||
    currentFilters.locationCountry ||
    "Place";

  const isPeopleModified = currentFilters.personIds.length > 0;
  const singlePerson =
    currentFilters.personIds.length === 1
      ? peopleList.find((p) => p.id === currentFilters.personIds[0])
      : null;

  const isDateModified = currentFilters.datePreset !== "all";
  const dateLabelMap: Record<DatePreset, string> = {
    all: "Date",
    "this-year": "This Year",
    "last-year": "Last Year",
    "last-30-days": "Last 30 Days",
    custom:
      currentFilters.customFrom || currentFilters.customTo
        ? `${currentFilters.customFrom || "..."} – ${currentFilters.customTo || "..."}`
        : "Custom Date",
  };

  const isMediaModified = currentFilters.mediaMode !== "all";
  const MediaIcon =
    currentFilters.mediaMode === MediaType.PHOTO
      ? ImageIcon
      : currentFilters.mediaMode === MediaType.VIDEO
        ? Video
        : Film;
  const mediaLabel =
    currentFilters.mediaMode === MediaType.PHOTO
      ? "Image"
      : currentFilters.mediaMode === MediaType.VIDEO
        ? "Video"
        : "Media";

  return (
    <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-border-subtle">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar">
        {/* 1. Search Type Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("type")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "type",
            isTypeModified,
          )}`}
        >
          <ActiveTypeIcon className="h-3.5 w-3.5" />
          <span>
            {isTypeModified ? `Type: ${activeTypeOption.label}` : "Search Type"}
          </span>
        </button>

        {/* 2. Place Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("place")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "place",
            placeActive,
          )}`}
        >
          <MapPin className="h-3.5 w-3.5" />
          <span className="max-w-32 truncate">
            {placeActive ? `Place: ${placeSummary}` : "Place"}
          </span>
        </button>

        {/* 3. People Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("people")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "people",
            isPeopleModified,
          )}`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>
            {currentFilters.personIds.length === 0
              ? "People"
              : singlePerson?.name
                ? `People: ${singlePerson.name}`
                : `People (${currentFilters.personIds.length})`}
          </span>
        </button>

        {/* 4. Date Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("date")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "date",
            isDateModified,
          )}`}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>{dateLabelMap[currentFilters.datePreset]}</span>
        </button>

        {/* 5. Media Type Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("media")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "media",
            isMediaModified,
          )}`}
        >
          <MediaIcon className="h-3.5 w-3.5" />
          <span>{mediaLabel}</span>
        </button>

        {/* 6. Advanced Filters Pill */}
        <button
          type="button"
          onClick={() => onSelectTab("advanced")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${pillClass(
            activeTab === "advanced",
            advancedActiveCount > 0,
          )}`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>
            {advancedActiveCount > 0
              ? `Advanced (${advancedActiveCount})`
              : "Advanced"}
          </span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
        {hasAnyCriteria && (
          <button
            type="button"
            onClick={onResetAll}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Reset all filters"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-full text-content-muted hover:text-content-primary hover:bg-surface-hover cursor-pointer"
          title="Close filter menu"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
