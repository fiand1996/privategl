import { MediaLocationFilterOptionsResponse } from "@repo/contracts";
import { MapPin } from "lucide-react";
import React from "react";
import { SearchFilterState } from "../types";
import type { ApplySearchFilterUpdate } from "./SearchCorePanels";

interface SearchPlacePanelProps {
  currentFilters: SearchFilterState;
  placeActive: boolean;
  locationOptions: MediaLocationFilterOptionsResponse;
  cascadingStates: string[];
  cascadingCities: string[];
  applyFilterUpdate: ApplySearchFilterUpdate;
}

export const SearchPlacePanel: React.FC<SearchPlacePanelProps> = ({
  currentFilters,
  placeActive,
  locationOptions,
  cascadingStates,
  cascadingCities,
  applyFilterUpdate,
}) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
        <MapPin className="h-3.5 w-3.5 text-accent" />
        Filter by Place
      </span>
      {placeActive && (
        <button
          type="button"
          onClick={() =>
            applyFilterUpdate((prev) => ({
              ...prev,
              locationCountry: "",
              locationState: "",
              locationCity: "",
            }))
          }
          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
        >
          Clear Place
        </button>
      )}
    </div>

    {locationOptions.combinations.length === 0 ? (
      <div className="rounded-2xl border border-dashed border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
        No reverse-geocoded places indexed in this view yet.
      </div>
    ) : (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            Country
          </label>
          <select
            value={currentFilters.locationCountry}
            onChange={(e) => {
              const nextCountry = e.target.value;
              applyFilterUpdate(
                (prev) => {
                  let nextState = prev.locationState;
                  let nextCity = prev.locationCity;
                  if (nextCountry) {
                    const validStates = new Set(
                      locationOptions.combinations
                        .filter((c) => c.country === nextCountry && c.state)
                        .map((c) => c.state as string),
                    );
                    if (nextState && !validStates.has(nextState)) {
                      nextState = "";
                    }
                    const validCities = new Set(
                      locationOptions.combinations
                        .filter(
                          (c) =>
                            c.country === nextCountry &&
                            (!nextState || c.state === nextState) &&
                            c.city,
                        )
                        .map((c) => c.city as string),
                    );
                    if (nextCity && !validCities.has(nextCity)) {
                      nextCity = "";
                    }
                  }
                  return {
                    ...prev,
                    locationCountry: nextCountry,
                    locationState: nextState,
                    locationCity: nextCity,
                  };
                },
                { navigateImmediatelyInApp: Boolean(nextCountry) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any Country</option>
            {locationOptions.countries.map((country) => (
              <option key={country} value={country}>
                {country}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            State
          </label>
          <select
            value={currentFilters.locationState}
            onChange={(e) => {
              const nextState = e.target.value;
              applyFilterUpdate(
                (prev) => {
                  let nextCity = prev.locationCity;
                  if (nextState) {
                    const validCities = new Set(
                      locationOptions.combinations
                        .filter(
                          (c) =>
                            (!prev.locationCountry ||
                              c.country === prev.locationCountry) &&
                            c.state === nextState &&
                            c.city,
                        )
                        .map((c) => c.city as string),
                    );
                    if (nextCity && !validCities.has(nextCity)) {
                      nextCity = "";
                    }
                  }
                  return {
                    ...prev,
                    locationState: nextState,
                    locationCity: nextCity,
                  };
                },
                { navigateImmediatelyInApp: Boolean(nextState) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any State</option>
            {cascadingStates.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-medium text-content-muted mb-1 px-0.5">
            City
          </label>
          <select
            value={currentFilters.locationCity}
            onChange={(e) => {
              const nextCity = e.target.value;
              applyFilterUpdate(
                (prev) => ({
                  ...prev,
                  locationCity: nextCity,
                }),
                { navigateImmediatelyInApp: Boolean(nextCity) },
              );
            }}
            className="w-full rounded-xl border border-border-default bg-surface px-2.5 py-2 text-xs text-content-primary focus:border-accent focus:outline-none cursor-pointer"
          >
            <option value="">Any City</option>
            {cascadingCities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
        </div>
      </div>
    )}
  </div>
);
