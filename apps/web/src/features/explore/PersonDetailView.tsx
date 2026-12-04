import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useLocation, useParams, useNavigate } from "react-router-dom";
import { resolveBackNavigation } from "../../common/lib/navigation";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import {
  ArrowLeft,
  User,
  Check,
  Edit2,
  Eye,
  EyeOff,
  GitMerge,
  Image as ImageIcon,
  Search,
  X,
} from "lucide-react";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { LightboxModal } from "../photos/LightboxModal";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import { JustifiedMediaGrid } from "../photos/components/JustifiedMediaGrid";
import {
  MediaDateGroupHeader,
  toggleMediaGroupSelection,
} from "../photos/components/MediaDateGroupHeader";
import {
  MediaSelectionBar,
  mergeTimelineGroups,
  patchMediaInGroups,
  removeMediaIdsFromGroups,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { useMediaBulkActions } from "../photos/hooks/useMediaBulkActions";
import {
  PersonRecord,
  MediaItemRecord,
  MediaTimelineGroup,
} from "@repo/contracts";

interface PersonDetailViewState {
  person: PersonRecord | null;
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
}

export const PersonDetailView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const backNav = resolveBackNavigation(location.state);
  const { error: toastError, success: toastSuccess } = useToast();

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<PersonDetailViewState, HTMLDivElement>({
    person: null,
    groups: [],
    nextCursor: null,
    hasMore: false,
  });
  const { person, groups, nextCursor, hasMore } = viewState;
  usePageTitle(person?.name || null);
  const setPerson = useCallback(
    (updater: React.SetStateAction<PersonRecord | null>) =>
      setViewState((prev) => ({
        ...prev,
        person: typeof updater === "function" ? updater(prev.person) : updater,
      })),
    [setViewState],
  );
  const setGroups = useCallback(
    (updater: React.SetStateAction<MediaTimelineGroup[]>) =>
      setViewState((prev) => ({
        ...prev,
        groups: typeof updater === "function" ? updater(prev.groups) : updater,
      })),
    [setViewState],
  );
  const [loading, setLoading] = useState(!(isRestored && person?.id === id));
  const [loadingMore, setLoadingMore] = useState(false);

  // Name editing
  const [name, setName] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [bulkMetaModal, setBulkMetaModal] = useState<BulkMetadataMode | null>(null);
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const {
    bulkBusy,
    handleBulkRate,
    handleBulkArchive,
    handleBulkTrash,
    handleBulkReindexMl,
  } = useMediaBulkActions({
      selectedIds,
      onClearSelection: clearSelection,
      onRatingUpdated: (ids, rating) =>
        setGroups((prev) => patchMediaInGroups(prev, ids, { rating })),
      onItemsRemoved: (ids) =>
        setGroups((prev) => removeMediaIdsFromGroups(prev, ids)),
    });

  // Merge & Visibility
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeTargets, setMergeTargets] = useState<PersonRecord[]>([]);
  const [mergeSearch, setMergeSearch] = useState("");
  const [debouncedMergeSearch, setDebouncedMergeSearch] = useState("");
  const [mergePage, setMergePage] = useState(1);
  const [mergeHasMore, setMergeHasMore] = useState(false);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [loadingMoreTargets, setLoadingMoreTargets] = useState(false);
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [togglingHide, setTogglingHide] = useState(false);

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const loadPersonData = useCallback(
    async (cursor?: string, silent = false) => {
      if (!id) return;
      if (cursor) {
        setLoadingMore(true);
      } else if (!silent) {
        setLoading(true);
      }

      try {
        if (cursor) {
          const photosData = await api.photos.getTimeline({
            personId: id,
            cursor,
            limit: 120,
          });
          setViewState((prev) => ({
            ...prev,
            groups: mergeTimelineGroups(prev.groups, photosData.groups),
            nextCursor: photosData.nextCursor,
            hasMore: photosData.hasMore,
          }));
        } else {
          const [personData, photosData] = await Promise.all([
            api.people.getById(id),
            api.photos.getTimeline({ personId: id, limit: 120 }),
          ]);
          setViewState({
            person: personData,
            groups: photosData.groups,
            nextCursor: photosData.nextCursor,
            hasMore: photosData.hasMore,
          });
          setName(personData.name || "");
        }
      } catch {
        toastError("Failed to load person data");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [id, setViewState, toastError],
  );

  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;

  useEffect(() => {
    const cachedPerson = viewStateRef.current.person;
    if (isRestored && cachedPerson && cachedPerson.id === id) {
      setName(cachedPerson.name || "");
      setLoading(false);
      return;
    }
    void loadPersonData();
  }, [id, isRestored, loadPersonData]);

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    if (
      el.scrollTop + el.clientHeight >= el.scrollHeight - 400 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void loadPersonData(nextCursor, true);
    }
  };

  const handleSaveName = async () => {
    if (!id || !name.trim()) {
      setIsEditingName(false);
      return;
    }

    setSavingName(true);
    try {
      const updated = await api.people.update(id, { name: name.trim() });
      setPerson(updated);
      setIsEditingName(false);
      toastSuccess(`Name updated to "${updated.name}"`);
    } catch {
      toastError("Failed to update name");
    } finally {
      setSavingName(false);
    }
  };

  const handleToggleHide = async () => {
    if (!id || !person || togglingHide) return;
    setTogglingHide(true);
    try {
      const updated = await api.people.update(id, { isHidden: !person.isHidden });
      setPerson(updated);
      toastSuccess(
        updated.isHidden
          ? `"${updated.name || "Person"}" hidden from Explore`
          : `"${updated.name || "Person"}" restored to Explore`,
      );
    } catch {
      toastError("Failed to update visibility");
    } finally {
      setTogglingHide(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedMergeSearch(mergeSearch.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [mergeSearch]);

  const loadMergeTargets = useCallback(
    async (page: number, searchTerm: string, append: boolean) => {
      if (append) {
        setLoadingMoreTargets(true);
      } else {
        setLoadingTargets(true);
      }
      try {
        const res = await api.people.list({
          includeHidden: true,
          page,
          limit: 50,
          search: searchTerm || undefined,
        });
        const filtered = res.items.filter((p) => p.id !== id);
        setMergeTargets((prev) => (append ? [...prev, ...filtered] : filtered));
        setMergePage(res.pagination.page);
        setMergeHasMore(res.pagination.hasNext);
      } catch {
        toastError("Failed to load people profiles");
      } finally {
        setLoadingTargets(false);
        setLoadingMoreTargets(false);
      }
    },
    [id, toastError],
  );

  useEffect(() => {
    if (!mergeModalOpen) {
      setMergeSearch("");
      setDebouncedMergeSearch("");
      setMergePage(1);
      setMergeHasMore(false);
      return;
    }
    void loadMergeTargets(1, debouncedMergeSearch, false);
  }, [mergeModalOpen, debouncedMergeSearch, loadMergeTargets]);

  const openMergeModal = () => {
    setMergeModalOpen(true);
  };

  const handleMergeInto = async (targetPerson: PersonRecord) => {
    if (!id || mergingId) return;
    setMergingId(targetPerson.id);
    try {
      const merged = await api.people.merge({
        sourcePersonId: id,
        targetPersonId: targetPerson.id,
      });
      setMergeModalOpen(false);
      toastSuccess(`Merged into "${merged.name || "Person"}"`);
      navigate(`/explore/people/${merged.id}`, { replace: true });
    } catch {
      toastError("Failed to merge people");
    } finally {
      setMergingId(null);
    }
  };

  const toggleSelectPhoto = (photoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
  };

  const toggleFavorite = async (photo: MediaItemRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const nextFav = !photo.isFavorite;
      await api.photos.update(photo.id, { isFavorite: nextFav });
      setGroups((prev) =>
        prev.map((g) => ({
          ...g,
          items: g.items.map((i) =>
            i.id === photo.id ? { ...i, isFavorite: nextFav } : i
          ),
        }))
      );
      toastSuccess(nextFav ? "Added to favorites" : "Removed from favorites");
    } catch {
      toastError("Failed to update favorite");
    }
  };

  if (loading && !person) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
        <Skeleton className="h-6 w-32 rounded-md" />
        <div className="flex items-center gap-4">
          <Skeleton className="h-20 w-20 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-48 rounded-lg" />
            <Skeleton className="h-4 w-28 rounded-md" />
          </div>
        </div>
      </div>
    );
  }

  if (!person) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto text-center py-20">
        <EmptyState
          icon={<User className="h-8 w-8 text-content-muted" />}
          title="Person not found"
          description="The requested person or face profile does not exist."
          actionLabel="Back to Explore"
          onAction={() => navigate("/explore")}
        />
      </div>
    );
  }

  const thumbUrl = person.thumbnailMediaId
    ? api.people.getAvatarUrl(
        person.id,
        person.representativeFaceId || person.updatedAt,
      )
    : null;

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      className="h-full overflow-y-auto bg-canvas"
    >
      {/* Top Breadcrumb & Person Banner */}
      <div className="border-b border-border-default/60 bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto space-y-4">
          <button
            type="button"
            onClick={() => backNav.goBack(navigate)}
            className="flex items-center gap-2 text-xs font-semibold text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{backNav.label}</span>
          </button>

          <div className="flex items-center gap-4 sm:gap-6">
            {/* Face Avatar */}
            <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full bg-elevated border-2 border-border-default overflow-hidden shrink-0 shadow-md">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={person.name || "Person"}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-content-subtle">
                  <User className="h-10 w-10" />
                </div>
              )}
            </div>

            {/* Person Name & Info */}
            <div className="space-y-1.5 flex-1 min-w-0">
              {isEditingName ? (
                <div className="flex items-center gap-2 max-w-xs">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleSaveName();
                      if (e.key === "Escape") setIsEditingName(false);
                    }}
                    autoFocus
                    placeholder="Enter person name..."
                    className="w-full text-lg sm:text-xl font-bold bg-surface border border-accent rounded-lg px-2.5 py-1 text-content-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveName}
                    disabled={savingName}
                    className="p-1.5 rounded-lg bg-accent text-accent-foreground hover:bg-accent-hover transition-colors cursor-pointer shrink-0"
                    title="Save name"
                  >
                    <Check className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingName(false)}
                    className="p-1.5 rounded-lg text-content-muted hover:text-content-primary transition-colors cursor-pointer shrink-0"
                    title="Cancel"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-content-primary truncate">
                      {person.name || "Add a name"}
                    </h1>
                    {person.isHidden && <Badge variant="warning">Hidden</Badge>}
                    <button
                      type="button"
                      onClick={() => setIsEditingName(true)}
                      className="p-1 rounded-md text-content-muted hover:text-accent hover:bg-surface-hover transition-colors cursor-pointer"
                      title="Rename Person"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openMergeModal()}
                      className="cursor-pointer"
                    >
                      <GitMerge className="h-3.5 w-3.5" />
                      <span>Merge</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={togglingHide}
                      onClick={() => void handleToggleHide()}
                      className="cursor-pointer"
                    >
                      {person.isHidden ? (
                        <Eye className="h-3.5 w-3.5" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" />
                      )}
                      <span>{person.isHidden ? "Unhide" : "Hide"}</span>
                    </Button>
                  </div>
                </div>
              )}

              <p className="text-xs text-content-muted">
                {person.mediaCount} {person.mediaCount === 1 ? "photo" : "photos"} with this person
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Photos Grid */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {groups.length === 0 ? (
          <EmptyState
            icon={<ImageIcon className="h-8 w-8 text-content-muted" />}
            title="No photos found"
            description="No media items detected with this person."
          />
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <div key={group.dateKey} className="space-y-2">
                <MediaDateGroupHeader
                  group={group}
                  selectedIds={selectedIds}
                  onToggleGroup={(grp) =>
                    setSelectedIds((prev) => toggleMediaGroupSelection(prev, grp))
                  }
                />

                <JustifiedMediaGrid
                  items={group.items}
                  selectedIds={selectedIds}
                  onClickItem={setLightboxPhoto}
                  onSelectItem={toggleSelectPhoto}
                  onToggleFavorite={toggleFavorite}
                />
              </div>
            ))}

            {hasMore && (
              <div className="flex justify-center pt-2 pb-4">
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={loadingMore}
                  onClick={() => {
                    if (nextCursor && !loadingMore) {
                      void loadPersonData(nextCursor, true);
                    }
                  }}
                >
                  {loadingMore ? "Loading more..." : "Load More"}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Selection Bar */}
      <MediaSelectionBar
        selectedCount={selectedIds.size}
        selectedItems={allPhotos.filter((p) => selectedIds.has(p.id))}
        totalLoadedCount={allPhotos.length}
        mode="library"
        busy={bulkBusy}
        onSelectAll={() => setSelectedIds(new Set(allPhotos.map((p) => p.id)))}
        onAddToAlbum={() => setAddToAlbumOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onDownloadZip={() =>
          triggerSelectedZipDownload(
            selectedIds,
            toastError,
            person?.name || "person",
          )
        }
        onRate={(rating) => void handleBulkRate(rating)}
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onArchive={() => void handleBulkArchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={clearSelection}
      />

      <AddToVirtualAlbumModal
        isOpen={addToAlbumOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setAddToAlbumOpen(false)}
        onAdded={() => setSelectedIds(new Set())}
      />

      <BulkTagsAndDateModal
        isOpen={bulkMetaModal !== null}
        mode={bulkMetaModal ?? "tags"}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setBulkMetaModal(null)}
        onUpdated={() => setSelectedIds(new Set())}
      />

      {/* Lightbox Modal */}
      {lightboxPhoto && (
        <LightboxModal
          photo={lightboxPhoto}
          allPhotos={allPhotos}
          onClose={() => setLightboxPhoto(null)}
          onNavigate={(photo) => setLightboxPhoto(photo)}
          onPhotoUpdated={(updated) => {
            setGroups((prev) =>
              prev.map((g) => ({
                ...g,
                items: g.items.map((i) => (i.id === updated.id ? updated : i)),
              }))
            );
            setLightboxPhoto(updated);
          }}
          onPhotoRemoved={(removedId) => {
            setGroups((prev) => removeMediaIdsFromGroups(prev, new Set([removedId])));
          }}
        />
      )}

      {/* Merge Person Modal */}
      <Modal
        isOpen={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        title={`Merge "${person.name || "Unnamed Person"}"`}
        description="Move all tagged photos into another person profile and remove this duplicate profile."
        maxWidth="md"
      >
        <div className="space-y-3">
          <Input
            placeholder="Search people to merge into..."
            value={mergeSearch}
            onChange={(e) => setMergeSearch(e.target.value)}
            leftIcon={<Search className="h-3.5 w-3.5" />}
          />

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {loadingTargets ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full rounded-xl" />
                ))}
              </div>
            ) : mergeTargets.length === 0 ? (
              <div className="py-8 text-center text-xs text-content-muted">
                {debouncedMergeSearch
                  ? "No people profiles match your search."
                  : "No other people profiles available to merge with."}
              </div>
            ) : (
              <>
                {mergeTargets.map((target) => {
                  const busy = mergingId === target.id;
                  return (
                    <button
                      key={target.id}
                      type="button"
                      disabled={Boolean(mergingId)}
                      onClick={() => void handleMergeInto(target)}
                      className="w-full flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface hover:bg-surface-hover hover:border-border-hover px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-muted border border-border-subtle flex items-center justify-center">
                          {target.thumbnailMediaId ? (
                            <img
                              src={api.photos.getThumbnailUrl(
                                target.thumbnailMediaId,
                                "small",
                              )}
                              alt={target.name || "Person"}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <User className="h-4 w-4 text-content-subtle" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-content-primary truncate">
                            {target.name || "Unnamed Person"}
                          </div>
                          <div className="text-[11px] text-content-muted">
                            {target.mediaCount} item{target.mediaCount === 1 ? "" : "s"}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs font-medium text-accent">
                        {busy ? "Merging..." : "Merge Here"}
                      </span>
                    </button>
                  );
                })}
                {mergeHasMore && (
                  <div className="pt-1 flex justify-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      isLoading={loadingMoreTargets}
                      onClick={() =>
                        void loadMergeTargets(mergePage + 1, debouncedMergeSearch, true)
                      }
                    >
                      Load more people
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
