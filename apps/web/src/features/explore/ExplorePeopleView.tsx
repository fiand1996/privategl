import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  CheckSquare,
  Eye,
  EyeOff,
  GitMerge,
  User,
  X,
} from "lucide-react";
import { PersonRecord, SpaceRole, SseEventType } from "@repo/contracts";
import { api } from "../../common/lib/api-client";
import { buildOriginState } from "../../common/lib/navigation";
import { useSSE } from "../../common/hooks/useSSE";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Modal } from "../../common/components/ui/Modal";
import { ExploreCollectionShell } from "./components/ExploreCollectionShell";
import { useExploreCollection } from "./hooks/useExploreCollection";

const PAGE_SIZE = 48;

export const ExplorePeopleView: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const canEdit = !activeSpace || activeSpace.role !== SpaceRole.VIEWER;

  const [includeHidden, setIncludeHidden] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergingTargetId, setMergingTargetId] = useState<string | null>(null);
  const lastSelectedIdRef = useRef<string | null>(null);
  const sseRefreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  }, [activeSpace?.id]);

  useEffect(() => {
    return () => {
      if (sseRefreshTimerRef.current !== null) {
        window.clearTimeout(sseRefreshTimerRef.current);
      }
    };
  }, []);

  const {
    items,
    total,
    hasMore,
    loading,
    loadingMore,
    searchInput,
    setSearchInput,
    debouncedSearch,
    loadMore,
    reload,
    scrollRef,
    onScroll,
  } = useExploreCollection<PersonRecord>({
    pageSize: PAGE_SIZE,
    extraQueryKey: String(includeHidden),
    errorMessage: "Failed to load people",
    getItemKey: (p) => p.id,
    fetchPage: ({ page, limit, search }) =>
      api.people.list({ page, limit, search, includeHidden, nonEmpty: true }),
  });

  useSSE({
    onEvent: {
      [SseEventType.PEOPLE_UPDATED]: (data: unknown) => {
        const evt = data as { spaceId?: string };
        if (evt?.spaceId && activeSpace?.id && evt.spaceId !== activeSpace.id) {
          return;
        }
        if (sseRefreshTimerRef.current !== null) {
          window.clearTimeout(sseRefreshTimerRef.current);
        }
        sseRefreshTimerRef.current = window.setTimeout(() => {
          sseRefreshTimerRef.current = null;
          reload(true);
        }, 400);
      },
    },
  });

  const selectedPeople = useMemo(() => {
    const byId = new Map(items.map((p) => [p.id, p]));
    return Array.from(selectedIds)
      .map((id) => byId.get(id))
      .filter((p): p is PersonRecord => Boolean(p))
      .sort((a, b) => b.mediaCount - a.mediaCount);
  }, [items, selectedIds]);

  const toggleSelectPerson = (personId: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!canEdit) return;

    if (e?.shiftKey && lastSelectedIdRef.current) {
      const startIdx = items.findIndex((p) => p.id === lastSelectedIdRef.current);
      const endIdx = items.findIndex((p) => p.id === personId);
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (let i = from; i <= to; i++) {
            next.add(items[i].id);
          }
          return next;
        });
        lastSelectedIdRef.current = personId;
        return;
      }
    }

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(personId)) {
        next.delete(personId);
      } else {
        next.add(personId);
      }
      return next;
    });
    lastSelectedIdRef.current = personId;
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    lastSelectedIdRef.current = null;
  };

  const handleMergeIntoTarget = async (target: PersonRecord) => {
    if (mergingTargetId) return;
    const sourcePersonIds = selectedPeople
      .filter((p) => p.id !== target.id)
      .map((p) => p.id);
    if (sourcePersonIds.length === 0) return;

    setMergingTargetId(target.id);
    try {
      const merged = await api.people.merge({
        sourcePersonIds,
        targetPersonId: target.id,
      });
      toastSuccess(
        `Merged ${selectedPeople.length} profiles into "${merged.name || "Person"}"`,
      );
      setMergeModalOpen(false);
      clearSelection();
      reload();
    } catch {
      toastError("Failed to merge selected people");
    } finally {
      setMergingTargetId(null);
    }
  };

  const allLoadedSelected = items.length > 0 && selectedIds.size >= items.length;

  return (
    <>
      <ExploreCollectionShell
        title="People & Faces"
        subtitle={`${total.toLocaleString()} ${total === 1 ? "person" : "people"} in this Space`}
        icon={<User className="h-5 w-5" />}
        searchValue={searchInput}
        searchPlaceholder="Filter by name..."
        onSearchChange={setSearchInput}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={loadMore}
        scrollRef={scrollRef}
        onScroll={onScroll}
        headerActions={
          <button
            type="button"
            onClick={() => setIncludeHidden((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              includeHidden
                ? "bg-accent-subtle border-accent-border text-accent"
                : "bg-surface border-border-default text-content-secondary hover:border-border-hover hover:text-content-primary"
            }`}
          >
            {includeHidden ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            <span>{includeHidden ? "Showing hidden" : "Show hidden"}</span>
          </button>
        }
      >
        {loading && items.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {Array.from({ length: 16 }).map((_, idx) => (
              <Skeleton key={idx} className="h-32 rounded-2xl" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<User className="h-8 w-8 text-content-muted" />}
            title="No people found"
            description={
              debouncedSearch
                ? "Try another name filter."
                : "No grouped face profiles found yet."
            }
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
            {items.map((person) => {
              const thumb = person.thumbnailMediaId
                ? api.people.getAvatarUrl(
                    person.id,
                    person.representativeFaceId || person.updatedAt,
                  )
                : null;
              const isSelected = selectedIds.has(person.id);

              return (
                <div
                  key={person.id}
                  onClick={(e) => {
                    if (canEdit && (selectedIds.size > 0 || e.shiftKey)) {
                      toggleSelectPerson(person.id, e);
                      return;
                    }
                    navigate(`/explore/people/${person.id}`, {
                      state: buildOriginState(location.pathname, location.search),
                    });
                  }}
                  className={`p-3 rounded-2xl bg-surface border flex flex-col items-center text-center cursor-pointer group relative select-none transition-all [content-visibility:auto] [contain-intrinsic-size:auto_140px] ${
                    isSelected
                      ? "ring-3 ring-accent border-accent shadow-md z-10"
                      : person.isHidden
                        ? "border-border-subtle opacity-70 hover:border-accent"
                        : "border-border-default hover:border-accent"
                  }`}
                >
                  {canEdit && (
                    <div
                      onClick={(e) => toggleSelectPerson(person.id, e)}
                      className={`absolute top-2 left-2 z-10 transition-opacity duration-150 ${
                        isSelected || selectedIds.size > 0
                          ? "opacity-100"
                          : "opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <div
                        className={`h-5 w-5 rounded-full flex items-center justify-center border transition-all ${
                          isSelected
                            ? "bg-accent border-accent text-accent-foreground"
                            : "bg-overlay/80 border-border-strong hover:border-content-primary text-content-primary backdrop-blur-xs"
                        }`}
                      >
                        {isSelected && <CheckCircle2 className="h-3.5 w-3.5" />}
                      </div>
                    </div>
                  )}

                  <div className="h-16 w-16 rounded-full bg-elevated border border-border-default overflow-hidden mb-2 relative">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={person.name || "Person"}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-content-subtle">
                        <User className="h-6 w-6" />
                      </div>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-content-primary truncate w-full">
                    {person.name || "Unnamed"}
                  </span>
                  <span className="text-[10px] text-content-muted">
                    {person.mediaCount}{" "}
                    {person.mediaCount === 1 ? "photo" : "photos"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </ExploreCollectionShell>

      {/* Floating Bottom Selection Pill */}
      {canEdit && selectedIds.size > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 max-w-[calc(100vw-1.5rem)]">
          <div className="flex flex-nowrap items-center gap-1 rounded-full border border-border-default bg-elevated/95 pl-2 pr-2.5 py-1.5 shadow-2xl backdrop-blur-md max-w-full overflow-x-auto no-scrollbar animate-in fade-in slide-in-from-bottom-4 duration-150">
            <div className="flex items-center gap-1.5 border-r border-border-subtle pr-2.5 mr-0.5 shrink-0">
              <button
                type="button"
                disabled={Boolean(mergingTargetId)}
                onClick={clearSelection}
                className="h-7 w-7 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50"
                title="Clear selection"
                aria-label="Clear selection"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <span className="text-xs font-bold text-content-primary whitespace-nowrap tabular-nums">
                {allLoadedSelected ? `All ${selectedIds.size}` : selectedIds.size}
                <span className="hidden sm:inline font-semibold text-content-secondary ml-1">
                  selected
                </span>
              </span>
            </div>

            <div className="flex flex-nowrap items-center gap-0.5 shrink-0">
              {!allLoadedSelected && (
                <button
                  type="button"
                  disabled={Boolean(mergingTargetId)}
                  onClick={() => setSelectedIds(new Set(items.map((p) => p.id)))}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                  title={`Select all ${items.length} loaded people`}
                >
                  <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden lg:inline">Select All</span>
                </button>
              )}

              <button
                type="button"
                disabled={selectedPeople.length < 2 || Boolean(mergingTargetId)}
                onClick={() => setMergeModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 text-accent hover:bg-accent-subtle"
                title={
                  selectedPeople.length < 2
                    ? "Select at least 2 people to merge"
                    : "Merge selected people into one profile"
                }
              >
                <GitMerge className="h-3.5 w-3.5 shrink-0" />
                <span>Merge</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pick Target Person Modal */}
      <Modal
        isOpen={mergeModalOpen}
        onClose={() => {
          if (!mergingTargetId) setMergeModalOpen(false);
        }}
        title={`Merge ${selectedPeople.length} People`}
        description="Choose which profile to keep. All faces and photos from the other selected profiles will be combined into it."
        maxWidth="md"
      >
        <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
          {selectedPeople.map((target) => {
            const busy = mergingTargetId === target.id;
            const thumb = target.thumbnailMediaId
              ? api.people.getAvatarUrl(
                  target.id,
                  target.representativeFaceId || target.updatedAt,
                )
              : null;

            return (
              <button
                key={target.id}
                type="button"
                disabled={Boolean(mergingTargetId)}
                onClick={() => void handleMergeIntoTarget(target)}
                className="w-full flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface hover:bg-surface-hover hover:border-border-hover px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-muted border border-border-subtle flex items-center justify-center">
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={target.name || "Person"}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <User className="h-4 w-4 text-content-subtle" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-content-primary truncate">
                      {target.name || "Unnamed"}
                    </div>
                    <div className="text-[11px] text-content-muted">
                      {target.mediaCount}{" "}
                      {target.mediaCount === 1 ? "photo" : "photos"}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-medium text-accent">
                  {busy ? "Merging..." : "Keep This"}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>
    </>
  );
};
