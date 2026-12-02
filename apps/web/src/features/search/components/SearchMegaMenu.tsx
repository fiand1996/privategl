import {
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MlEngineStatusResponse,
  PersonRecord,
} from "@repo/contracts";
import React from "react";
import { FilterPopoverKey, SearchFilterState } from "../types";
import { SearchAdvancedPanel } from "./SearchAdvancedPanel";
import {
  ApplySearchFilterUpdate,
  SearchDatePanel,
  SearchMediaPanel,
  SearchTypePanel,
} from "./SearchCorePanels";
import { SearchFilterPills } from "./SearchFilterPills";
import { SearchPeoplePanel } from "./SearchPeoplePanel";
import { SearchPlacePanel } from "./SearchPlacePanel";

interface SearchMegaMenuProps {
  dropdownAlign: "center" | "left";
  activeTab: FilterPopoverKey;
  onSelectTab: (tab: FilterPopoverKey) => void;
  currentFilters: SearchFilterState;
  mlStatus: MlEngineStatusResponse | null;
  placeActive: boolean;
  advancedActiveCount: number;
  hasAnyCriteria: boolean;
  locationOptions: MediaLocationFilterOptionsResponse;
  cascadingStates: string[];
  cascadingCities: string[];
  gearOptions: MediaGearFilterOptionsResponse;
  cascadingModels: string[];
  cascadingLenses: string[];
  peopleList: PersonRecord[];
  filteredPeopleOptions: PersonRecord[];
  peopleFilter: string;
  debouncedPeopleFilter: string;
  effectivePeopleHasMore: boolean;
  loadingMorePeople: boolean;
  onPeopleFilterChange: (value: string) => void;
  onLoadMorePeople: () => void;
  applyFilterUpdate: ApplySearchFilterUpdate;
  onFocusInput: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

export const SearchMegaMenu: React.FC<SearchMegaMenuProps> = ({
  dropdownAlign,
  activeTab,
  onSelectTab,
  currentFilters,
  mlStatus,
  placeActive,
  advancedActiveCount,
  hasAnyCriteria,
  locationOptions,
  cascadingStates,
  cascadingCities,
  gearOptions,
  cascadingModels,
  cascadingLenses,
  peopleList,
  filteredPeopleOptions,
  peopleFilter,
  debouncedPeopleFilter,
  effectivePeopleHasMore,
  loadingMorePeople,
  onPeopleFilterChange,
  onLoadMorePeople,
  applyFilterUpdate,
  onFocusInput,
  onResetAll,
  onClose,
}) => (
  <div
    className={`fixed inset-x-3 top-18 sm:absolute sm:inset-x-auto sm:top-full sm:mt-2.5 z-50 w-auto rounded-3xl border border-border-default bg-elevated/98 backdrop-blur-xl shadow-2xl p-4 sm:p-5 animate-in fade-in slide-in-from-top-1 duration-150 ${
      dropdownAlign === "left"
        ? "sm:left-0 sm:translate-x-0 sm:w-[min(calc(100vw-2rem),56rem)] md:w-[min(calc(100vw-17.5rem),56rem)]"
        : "sm:left-1/2 sm:-translate-x-1/2 sm:w-[min(94vw,56rem)]"
    }`}
  >
    {/* Row 1: Single-line Filter Pills + Reset + Close */}
    <SearchFilterPills
      activeTab={activeTab}
      onSelectTab={onSelectTab}
      currentFilters={currentFilters}
      peopleList={peopleList}
      placeActive={placeActive}
      advancedActiveCount={advancedActiveCount}
      hasAnyCriteria={hasAnyCriteria}
      onResetAll={onResetAll}
      onClose={onClose}
    />

    {/* Row 2: Active Sub-Panel */}
    <div className="pt-4">
      {activeTab === "type" && (
        <SearchTypePanel
          currentFilters={currentFilters}
          mlStatus={mlStatus}
          applyFilterUpdate={applyFilterUpdate}
          onFocusInput={onFocusInput}
        />
      )}

      {activeTab === "place" && (
        <SearchPlacePanel
          currentFilters={currentFilters}
          placeActive={placeActive}
          locationOptions={locationOptions}
          cascadingStates={cascadingStates}
          cascadingCities={cascadingCities}
          applyFilterUpdate={applyFilterUpdate}
        />
      )}

      {activeTab === "people" && (
        <SearchPeoplePanel
          currentFilters={currentFilters}
          peopleFilter={peopleFilter}
          debouncedPeopleFilter={debouncedPeopleFilter}
          peopleList={peopleList}
          filteredPeopleOptions={filteredPeopleOptions}
          effectivePeopleHasMore={effectivePeopleHasMore}
          loadingMorePeople={loadingMorePeople}
          onPeopleFilterChange={onPeopleFilterChange}
          onLoadMorePeople={() => void onLoadMorePeople()}
          applyFilterUpdate={applyFilterUpdate}
        />
      )}

      {activeTab === "date" && (
        <SearchDatePanel
          currentFilters={currentFilters}
          applyFilterUpdate={applyFilterUpdate}
        />
      )}

      {activeTab === "media" && (
        <SearchMediaPanel
          currentFilters={currentFilters}
          applyFilterUpdate={applyFilterUpdate}
        />
      )}

      {activeTab === "advanced" && (
        <SearchAdvancedPanel
          currentFilters={currentFilters}
          advancedActiveCount={advancedActiveCount}
          gearOptions={gearOptions}
          cascadingModels={cascadingModels}
          cascadingLenses={cascadingLenses}
          applyFilterUpdate={applyFilterUpdate}
        />
      )}
    </div>
  </div>
);
