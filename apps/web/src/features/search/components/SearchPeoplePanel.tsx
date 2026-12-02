import { PersonRecord } from "@repo/contracts";
import { Check, Search, User, Users, X } from "lucide-react";
import React from "react";
import { api } from "../../../common/lib/api-client";
import { SearchFilterState } from "../types";
import type { ApplySearchFilterUpdate } from "./SearchCorePanels";

interface SearchPeoplePanelProps {
  currentFilters: SearchFilterState;
  peopleFilter: string;
  debouncedPeopleFilter: string;
  peopleList: PersonRecord[];
  filteredPeopleOptions: PersonRecord[];
  effectivePeopleHasMore: boolean;
  loadingMorePeople: boolean;
  onPeopleFilterChange: (value: string) => void;
  onLoadMorePeople: () => void;
  applyFilterUpdate: ApplySearchFilterUpdate;
}

export const SearchPeoplePanel: React.FC<SearchPeoplePanelProps> = ({
  currentFilters,
  peopleFilter,
  debouncedPeopleFilter,
  peopleList,
  filteredPeopleOptions,
  effectivePeopleHasMore,
  loadingMorePeople,
  onPeopleFilterChange,
  onLoadMorePeople,
  applyFilterUpdate,
}) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 px-1">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
        <Users className="h-3.5 w-3.5 text-accent" />
        Filter by People
      </span>
      {currentFilters.personIds.length > 0 && (
        <button
          type="button"
          onClick={() =>
            applyFilterUpdate((prev) => ({ ...prev, personIds: [] }))
          }
          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
        >
          Clear ({currentFilters.personIds.length})
        </button>
      )}
    </div>

    <div className="relative flex items-center rounded-xl border border-border-subtle bg-surface px-3 h-9">
      <Search className="h-3.5 w-3.5 text-content-muted shrink-0" />
      <input
        type="text"
        value={peopleFilter}
        onChange={(e) => onPeopleFilterChange(e.target.value)}
        placeholder="Filter people by name..."
        className="w-full bg-transparent pl-2 text-xs text-content-primary placeholder:text-content-subtle focus:outline-none"
      />
      {peopleFilter && (
        <button
          type="button"
          onClick={() => onPeopleFilterChange("")}
          className="text-content-muted hover:text-content-primary cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>

    {peopleList.length === 0 && !debouncedPeopleFilter ? (
      <div className="rounded-2xl border border-dashed border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
        No people profiles yet. Tag faces inside any photo Info panel first.
      </div>
    ) : filteredPeopleOptions.length === 0 ? (
      <div className="rounded-2xl border border-border-subtle bg-surface/50 p-5 text-center text-xs text-content-muted">
        No people matching &quot;{peopleFilter}&quot;.
      </div>
    ) : (
      <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {filteredPeopleOptions.map((person) => {
            const selected = currentFilters.personIds.includes(person.id);
            return (
              <button
                key={person.id}
                type="button"
                onClick={() =>
                  applyFilterUpdate(
                    (prev) => ({
                      ...prev,
                      personIds: prev.personIds.includes(person.id)
                        ? prev.personIds.filter((id) => id !== person.id)
                        : [...prev.personIds, person.id],
                    }),
                    { navigateImmediatelyInApp: !selected },
                  )
                }
                className={`group flex flex-col items-center gap-1.5 rounded-2xl p-2 border transition-all cursor-pointer ${
                  selected
                    ? "border-accent bg-accent-subtle text-accent"
                    : "border-transparent hover:bg-surface-hover text-content-secondary"
                }`}
                title={`${person.name || "Unnamed"} (${person.mediaCount})`}
              >
                <div className="relative h-11 w-11 rounded-full overflow-hidden border border-border-default bg-muted shrink-0">
                  {person.thumbnailMediaId ? (
                    <img
                      src={api.people.getAvatarUrl(
                        person.id,
                        person.representativeFaceId || person.updatedAt,
                      )}
                      alt={person.name || "Person"}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-content-subtle">
                      <User className="h-5 w-5" />
                    </div>
                  )}
                  {selected && (
                    <span className="absolute inset-0 bg-accent/35 flex items-center justify-center text-accent-foreground">
                      <Check className="h-4 w-4 stroke-[2.5]" />
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium truncate w-full text-center">
                  {person.name || "Unnamed"}
                </span>
              </button>
            );
          })}
        </div>
        {effectivePeopleHasMore && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={loadingMorePeople}
              onClick={onLoadMorePeople}
              className="rounded-lg border border-border-subtle bg-surface hover:bg-surface-hover px-3 py-1.5 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingMorePeople ? "Loading..." : "Load more people"}
            </button>
          </div>
        )}
      </div>
    )}
  </div>
);
