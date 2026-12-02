import {
  MediaGearFilterOptionsResponse,
  MediaTimelineView,
} from "@repo/contracts";
import {
  Archive,
  Camera,
  Heart,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import React from "react";
import { SearchFilterState } from "../types";
import type { ApplySearchFilterUpdate } from "./SearchCorePanels";

interface SearchAdvancedPanelProps {
  currentFilters: SearchFilterState;
  advancedActiveCount: number;
  gearOptions: MediaGearFilterOptionsResponse;
  cascadingModels: string[];
  cascadingLenses: string[];
  applyFilterUpdate: ApplySearchFilterUpdate;
}

export const SearchAdvancedPanel: React.FC<SearchAdvancedPanelProps> = ({
  currentFilters,
  advancedActiveCount,
  gearOptions,
  cascadingModels,
  cascadingLenses,
  applyFilterUpdate,
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
        <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
        Advanced Filters
      </span>
      {advancedActiveCount > 0 && (
        <button
          type="button"
          onClick={() =>
            applyFilterUpdate((prev) => ({
              ...prev,
              cameraMake: "",
              cameraModel: "",
              lensModel: "",
              favoriteOnly: false,
              libraryScope: MediaTimelineView.LIBRARY,
            }))
          }
          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
        >
          Clear ({advancedActiveCount})
        </button>
      )}
    </div>

    {/* Camera Section: 3 Cascading Selects */}
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 px-1 text-xs font-semibold text-content-secondary">
        <Camera className="h-3.5 w-3.5 text-accent" />
        <span>Camera</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            Make
          </label>
          <select
            value={currentFilters.cameraMake}
            onChange={(e) => {
              const nextMake = e.target.value;
              applyFilterUpdate(
                (prev) => {
                  let nextModel = prev.cameraModel;
                  let nextLens = prev.lensModel;
                  if (nextMake) {
                    const validModels = new Set(
                      gearOptions.combinations
                        .filter((c) => c.make === nextMake && c.model)
                        .map((c) => c.model as string),
                    );
                    if (nextModel && !validModels.has(nextModel)) {
                      nextModel = "";
                    }
                    const validLenses = new Set(
                      gearOptions.combinations
                        .filter(
                          (c) =>
                            c.make === nextMake &&
                            (!nextModel || c.model === nextModel) &&
                            c.lens,
                        )
                        .map((c) => c.lens as string),
                    );
                    if (nextLens && !validLenses.has(nextLens)) {
                      nextLens = "";
                    }
                  }
                  return {
                    ...prev,
                    cameraMake: nextMake,
                    cameraModel: nextModel,
                    lensModel: nextLens,
                  };
                },
                { navigateImmediatelyInApp: Boolean(nextMake) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any Make</option>
            {gearOptions.makes.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            Model
          </label>
          <select
            value={currentFilters.cameraModel}
            onChange={(e) => {
              const nextModel = e.target.value;
              applyFilterUpdate(
                (prev) => {
                  let nextLens = prev.lensModel;
                  if (nextModel) {
                    const validLenses = new Set(
                      gearOptions.combinations
                        .filter(
                          (c) =>
                            (!prev.cameraMake ||
                              c.make === prev.cameraMake) &&
                            c.model === nextModel &&
                            c.lens,
                        )
                        .map((c) => c.lens as string),
                    );
                    if (nextLens && !validLenses.has(nextLens)) {
                      nextLens = "";
                    }
                  }
                  return {
                    ...prev,
                    cameraModel: nextModel,
                    lensModel: nextLens,
                  };
                },
                { navigateImmediatelyInApp: Boolean(nextModel) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any Model</option>
            {cascadingModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            Lens Model
          </label>
          <select
            value={currentFilters.lensModel}
            onChange={(e) => {
              const nextLens = e.target.value;
              applyFilterUpdate(
                (prev) => ({ ...prev, lensModel: nextLens }),
                { navigateImmediatelyInApp: Boolean(nextLens) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any Lens</option>
            {cascadingLenses.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>

    {/* Library Section */}
    <div className="space-y-2 pt-1 border-t border-border-subtle">
      <span className="block px-1 text-xs font-semibold text-content-secondary">
        Library
      </span>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() =>
            applyFilterUpdate(
              (prev) => ({
                ...prev,
                favoriteOnly: !prev.favoriteOnly,
              }),
              { navigateImmediatelyInApp: !currentFilters.favoriteOnly },
            )
          }
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            currentFilters.favoriteOnly
              ? "border-accent bg-accent-subtle text-accent font-semibold"
              : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
          }`}
        >
          <Heart
            className={`h-3.5 w-3.5 ${
              currentFilters.favoriteOnly ? "fill-current" : ""
            }`}
          />
          <span>Favorites</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const nextScope =
              currentFilters.libraryScope === MediaTimelineView.ARCHIVE
                ? MediaTimelineView.LIBRARY
                : MediaTimelineView.ARCHIVE;
            applyFilterUpdate(
              (prev) => ({ ...prev, libraryScope: nextScope }),
              {
                navigateImmediatelyInApp:
                  nextScope !== MediaTimelineView.LIBRARY,
              },
            );
          }}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            currentFilters.libraryScope === MediaTimelineView.ARCHIVE
              ? "border-accent bg-accent-subtle text-accent font-semibold"
              : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          <span>Archive</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const nextScope =
              currentFilters.libraryScope === MediaTimelineView.TRASH
                ? MediaTimelineView.LIBRARY
                : MediaTimelineView.TRASH;
            applyFilterUpdate(
              (prev) => ({ ...prev, libraryScope: nextScope }),
              {
                navigateImmediatelyInApp:
                  nextScope !== MediaTimelineView.LIBRARY,
              },
            );
          }}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            currentFilters.libraryScope === MediaTimelineView.TRASH
              ? "border-accent bg-accent-subtle text-accent font-semibold"
              : "border-border-subtle bg-surface/60 text-content-secondary hover:bg-surface-hover hover:border-border-hover"
          }`}
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Trash</span>
        </button>
      </div>
    </div>
  </div>
);
