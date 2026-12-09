import { MediaSearchType, MediaType, MlEngineStatusResponse } from "@repo/contracts";
import {
  Calendar,
  Check,
  Film,
  Image as ImageIcon,
  Sparkles,
  Video,
} from "lucide-react";
import React from "react";
import { SEARCH_TYPE_OPTIONS, SearchFilterState } from "../types";

export type ApplySearchFilterUpdate = (
  updater: (prev: SearchFilterState) => SearchFilterState,
  options?: { navigateImmediatelyInApp?: boolean; closeMenuOnNavigate?: boolean },
) => void;

interface SearchTypePanelProps {
  currentFilters: SearchFilterState;
  mlStatus: MlEngineStatusResponse | null;
  applyFilterUpdate: ApplySearchFilterUpdate;
  onFocusInput: () => void;
}

export const SearchTypePanel: React.FC<SearchTypePanelProps> = ({
  currentFilters,
  mlStatus,
  applyFilterUpdate,
  onFocusInput,
}) => (
  <div className="space-y-2.5">
    <div className="flex items-center justify-between px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
        Search Mode
      </span>
      <span className="text-[11px] text-content-muted">
        Choose which fields keywords match
      </span>
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
      {SEARCH_TYPE_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = currentFilters.searchType === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              applyFilterUpdate((prev) => ({
                ...prev,
                searchType: opt.id,
              }));
              onFocusInput();
            }}
            className={`flex flex-col items-start gap-1.5 rounded-2xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
              active
                ? "border-accent bg-accent-subtle/80 text-content-primary ring-1 ring-accent-border"
                : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? "text-accent" : "text-content-muted"
                  }`}
                />
                <span>{opt.label}</span>
              </span>
              <span className="flex items-center gap-1 shrink-0">
                {opt.id === MediaSearchType.SEMANTIC && mlStatus && (
                  <span
                    title={
                      !mlStatus.enabled
                        ? "Machine Learning is disabled"
                        : mlStatus.online
                          ? "Semantic search ready on primary ML service"
                          : mlStatus.textFallback?.active
                            ? "Primary ML is offline; Semantic text search active via lightweight CPU fallback"
                            : mlStatus.textFallback?.online &&
                                !mlStatus.textFallback.compatibleWithSpace
                              ? "Fallback model does not match Space embeddings; semantic search unavailable while primary ML is offline"
                              : "ML service is offline"
                    }
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                      !mlStatus.enabled
                        ? "bg-muted text-content-muted"
                        : mlStatus.online
                          ? "bg-success-subtle text-success"
                          : mlStatus.textFallback?.active
                            ? "bg-info-subtle text-info"
                            : "bg-warning-subtle text-warning"
                    }`}
                  >
                    {!mlStatus.enabled
                      ? "Off"
                      : mlStatus.online
                        ? "Ready"
                        : mlStatus.textFallback?.active
                          ? "Lite"
                          : mlStatus.textFallback?.online &&
                              !mlStatus.textFallback.compatibleWithSpace
                            ? "Mismatch"
                            : "Offline"}
                  </span>
                )}
                {active && <Check className="h-3.5 w-3.5 text-accent shrink-0" />}
              </span>
            </div>
            <div className="text-[11px] leading-snug text-content-muted line-clamp-2">
              {opt.hint}
            </div>
          </button>
        );
      })}
    </div>
  </div>
);

interface SearchDatePanelProps {
  currentFilters: SearchFilterState;
  applyFilterUpdate: ApplySearchFilterUpdate;
}

export const SearchDatePanel: React.FC<SearchDatePanelProps> = ({
  currentFilters,
  applyFilterUpdate,
}) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
        <Calendar className="h-3.5 w-3.5 text-accent" />
        Date Range
      </span>
    </div>

    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
      {(
        [
          { id: "all", label: "Any Time" },
          { id: "this-year", label: "This Year" },
          { id: "last-year", label: "Last Year" },
          { id: "last-30-days", label: "Last 30 Days" },
          { id: "custom", label: "Custom" },
        ] as const
      ).map((opt) => {
        const active = currentFilters.datePreset === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              applyFilterUpdate(
                (prev) => ({ ...prev, datePreset: opt.id }),
                {
                  navigateImmediatelyInApp:
                    opt.id !== "all" && opt.id !== "custom",
                },
              )
            }
            className={`rounded-xl border px-3 py-2 text-xs font-medium text-center transition-colors cursor-pointer ${
              active
                ? "border-accent bg-accent-subtle text-accent font-semibold"
                : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>

    {currentFilters.datePreset === "custom" && (
      <div className="grid grid-cols-2 gap-2.5 pt-1">
        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1">
            From
          </label>
          <input
            type="date"
            value={currentFilters.customFrom}
            onChange={(e) => {
              const customFrom = e.target.value;
              applyFilterUpdate(
                (prev) => ({ ...prev, customFrom }),
                { navigateImmediatelyInApp: Boolean(customFrom) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1">
            To
          </label>
          <input
            type="date"
            value={currentFilters.customTo}
            onChange={(e) => {
              const customTo = e.target.value;
              applyFilterUpdate(
                (prev) => ({ ...prev, customTo }),
                { navigateImmediatelyInApp: Boolean(customTo) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
          />
        </div>
      </div>
    )}
  </div>
);

interface SearchMediaPanelProps {
  currentFilters: SearchFilterState;
  applyFilterUpdate: ApplySearchFilterUpdate;
}

export const SearchMediaPanel: React.FC<SearchMediaPanelProps> = ({
  currentFilters,
  applyFilterUpdate,
}) => (
  <div className="space-y-2.5">
    <div className="flex items-center justify-between px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
        <Film className="h-3.5 w-3.5 text-accent" />
        Media Type
      </span>
    </div>

    <div className="grid grid-cols-3 gap-2">
      {(
        [
          { id: "all", label: "All Media", icon: Sparkles },
          { id: MediaType.PHOTO, label: "Image", icon: ImageIcon },
          { id: MediaType.VIDEO, label: "Video", icon: Video },
        ] as const
      ).map((opt) => {
        const Icon = opt.icon;
        const active = currentFilters.mediaMode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() =>
              applyFilterUpdate(
                (prev) => ({ ...prev, mediaMode: opt.id }),
                { navigateImmediatelyInApp: opt.id !== "all" },
              )
            }
            className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
              active
                ? "border-accent bg-accent-subtle text-accent font-semibold"
                : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
            }`}
          >
            <span className="flex items-center gap-2">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{opt.label}</span>
            </span>
            {active && <Check className="h-4 w-4 shrink-0" />}
          </button>
        );
      })}
    </div>
  </div>
);
