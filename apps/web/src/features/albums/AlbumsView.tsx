import {
  AlbumRecord,
  AlbumSortBy,
  AlbumType,
  AlbumUpdatedSseData,
  MediaType,
  SmartAlbumRule,
  SortOrder,
  SseEventType,
} from "@repo/contracts";
import {
  Folder,
  FolderArchive,
  Image as ImageIcon,
  Library,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "../../common/components/ui/Button";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { api } from "../../common/lib/api-client";
import { formatSmartRuleChips } from "./utils/smart-rule";

const ALBUMS_PAGE_SIZE = 48;

interface AlbumsViewState {
  items: AlbumRecord[];
  page: number;
  hasMore: boolean;
  total: number;
  counts: { directory: number; virtual: number; smart: number };
  queryKey: string;
}

const SMART_PRESETS: {
  id: string;
  label: string;
  defaultName: string;
  rule: SmartAlbumRule;
}[] = [
  {
    id: "favorites",
    label: "All Favorites",
    defaultName: "Favorite Moments",
    rule: { favoriteOnly: true },
  },
  {
    id: "ocr",
    label: "Documents & Receipts (OCR)",
    defaultName: "Documents & Text",
    rule: { hasOcr: true },
  },
  {
    id: "videos",
    label: "All Videos",
    defaultName: "Video Clips",
    rule: { mediaType: MediaType.VIDEO },
  },
  {
    id: "top-rated",
    label: "4+ Star Rated",
    defaultName: "Top Rated Picks",
    rule: { minRating: 4 },
  },
];

export const AlbumsView: React.FC = () => {
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get("tab");
  const activeTab: AlbumType =
    tabParam === "virtual"
      ? AlbumType.VIRTUAL
      : tabParam === "smart"
        ? AlbumType.SMART
        : AlbumType.DIRECTORY;
  const searchQuery = searchParams.get("search") || "";
  const sortOrder: AlbumSortBy =
    searchParams.get("sort") === AlbumSortBy.NAME
      ? AlbumSortBy.NAME
      : AlbumSortBy.CREATED_AT;
  const currentQueryKey = `${activeTab}:${searchQuery}:${sortOrder}`;

  const [searchInput, setSearchInput] = useState(searchQuery);

  const {
    state: albumState,
    setState: setAlbumState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<AlbumsViewState | null>(null);

  const albumStateRef = useRef(albumState);
  albumStateRef.current = albumState;

  const [loading, setLoading] = useState(
    !(isRestored && albumState?.queryKey === currentQueryKey),
  );
  const [loadingMore, setLoadingMore] = useState(false);

  // Create Virtual / Smart Album Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createSmartModalOpen, setCreateSmartModalOpen] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState<string>(SMART_PRESETS[0].id);
  const [albumName, setAlbumName] = useState("");
  const [albumDesc, setAlbumDesc] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);

  const loadAlbumsPage = useCallback(
    async (targetPage: number, silent = false) => {
      const isAppending = targetPage > 1;
      if (!isAppending && !silent) setLoading(true);
      if (isAppending) setLoadingMore(true);

      try {
        const res = await api.albums.list({
          type: activeTab,
          page: targetPage,
          limit: ALBUMS_PAGE_SIZE,
          search: searchQuery || undefined,
          sortBy: sortOrder,
          sortOrder:
            sortOrder === AlbumSortBy.NAME ? SortOrder.ASC : SortOrder.DESC,
        });

        setAlbumState((prev) => {
          if (isAppending && prev && prev.queryKey === currentQueryKey) {
            const seen = new Set(prev.items.map((a) => a.id));
            const merged = [...prev.items];
            for (const item of res.items) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                merged.push(item);
              }
            }
            return {
              items: merged,
              page: res.pagination.page,
              hasMore: res.pagination.hasNext,
              total: res.pagination.total,
              counts: res.counts,
              queryKey: currentQueryKey,
            };
          }

          return {
            items: res.items,
            page: res.pagination.page,
            hasMore: res.pagination.hasNext,
            total: res.pagination.total,
            counts: res.counts,
            queryKey: currentQueryKey,
          };
        });
      } catch {
        toastError("Failed to load albums");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [
      activeTab,
      searchQuery,
      sortOrder,
      currentQueryKey,
      setAlbumState,
      toastError,
    ],
  );

  useEffect(() => {
    const canRestore =
      isRestored &&
      albumStateRef.current !== null &&
      albumStateRef.current.queryKey === currentQueryKey;

    if (canRestore) {
      setLoading(false);
      return;
    }

    void loadAlbumsPage(1);
  }, [loadAlbumsPage, isRestored, currentQueryKey]);

  const sseReloadTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (sseReloadTimerRef.current !== null) {
        window.clearTimeout(sseReloadTimerRef.current);
      }
    };
  }, []);

  useSSE({
    onEvent: {
      [SseEventType.ALBUM_UPDATED]: (raw: unknown) => {
        const data = (raw ?? {}) as AlbumUpdatedSseData;
        if (data.spaceId && activeSpace?.id && data.spaceId !== activeSpace.id) {
          return;
        }
        if (sseReloadTimerRef.current !== null) {
          window.clearTimeout(sseReloadTimerRef.current);
        }
        sseReloadTimerRef.current = window.setTimeout(() => {
          sseReloadTimerRef.current = null;
          void loadAlbumsPage(1, true);
        }, 200);
      },
    },
  });

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    const state = albumStateRef.current;
    if (
      state &&
      state.hasMore &&
      !loading &&
      !loadingMore &&
      el.scrollTop + el.clientHeight >= el.scrollHeight - 500
    ) {
      void loadAlbumsPage(state.page + 1);
    }
  };

  const updateParams = (updates: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(updates)) {
      if (v === undefined || v === "") {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    }
    setSearchParams(next);
  };

  const handleTabChange = (nextTab: AlbumType) => {
    updateParams({
      tab:
        nextTab === AlbumType.VIRTUAL
          ? "virtual"
          : nextTab === AlbumType.SMART
            ? "smart"
            : "directory",
    });
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateParams({ search: searchInput.trim() || undefined });
  };

  const handleCreateVirtualAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumName.trim()) return;

    setIsSubmitting(true);
    try {
      await api.albums.create({
        name: albumName.trim(),
        description: albumDesc.trim() || undefined,
      });
      toastSuccess("Virtual album created successfully");
      setCreateModalOpen(false);
      setAlbumName("");
      setAlbumDesc("");
      void loadAlbumsPage(1);
    } catch {
      toastError("Failed to create album");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateSmartAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    const preset = SMART_PRESETS.find((p) => p.id === selectedPresetId) ?? SMART_PRESETS[0];
    const finalName = albumName.trim() || preset.defaultName;

    setIsSubmitting(true);
    try {
      await api.albums.create({
        name: finalName,
        description: albumDesc.trim() || undefined,
        smartQuery: preset.rule,
      });
      toastSuccess("Smart album created successfully");
      setCreateSmartModalOpen(false);
      setAlbumName("");
      setAlbumDesc("");
      void loadAlbumsPage(1);
    } catch {
      toastError("Failed to create smart album");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteAlbum = async (
    album: AlbumRecord,
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    try {
      await api.albums.delete(album.id);
      toastSuccess("Album deleted");
      setAlbumState((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.filter((a) => a.id !== album.id),
              total: Math.max(0, prev.total - 1),
              counts: {
                ...prev.counts,
                virtual:
                  album.albumType === AlbumType.VIRTUAL
                    ? Math.max(0, prev.counts.virtual - 1)
                    : prev.counts.virtual,
                smart:
                  album.albumType === AlbumType.SMART
                    ? Math.max(0, prev.counts.smart - 1)
                    : prev.counts.smart,
              },
            }
          : null,
      );
    } catch {
      toastError("Failed to delete album");
    }
  };

  const displayedAlbums = albumState?.items || [];
  const counts = albumState?.counts || { directory: 0, virtual: 0, smart: 0 };
  const hasMore = albumState?.hasMore ?? false;

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      className="h-full overflow-y-auto bg-canvas"
    >
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-content-primary">
              Albums
            </h1>
            <p className="text-xs sm:text-sm text-content-muted mt-1">
              Folder collections, virtual albums, and smart albums
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {/* Search Box */}
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-content-muted pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Filter albums..."
                className="h-9 w-48 sm:w-56 rounded-full bg-surface border border-border-subtle pl-8.5 pr-8 text-xs text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent transition-colors"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    updateParams({ search: undefined });
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-content-muted hover:text-content-primary cursor-pointer"
                  aria-label="Clear album filter"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>

            {/* Sort Toggle */}
            <select
              value={sortOrder}
              onChange={(e) => updateParams({ sort: e.target.value })}
              aria-label="Sort albums"
              className="h-9 rounded-full bg-surface border border-border-subtle px-3 text-xs text-content-secondary focus:outline-none focus:border-accent cursor-pointer"
            >
              <option value="createdAt">Newest First</option>
              <option value="name">Name (A-Z)</option>
            </select>

            {activeTab === AlbumType.VIRTUAL && (
              <Button
                size="sm"
                onClick={() => {
                  setAlbumName("");
                  setAlbumDesc("");
                  setCreateModalOpen(true);
                }}
                className="cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Create Album</span>
              </Button>
            )}

            {activeTab === AlbumType.SMART && (
              <Button
                size="sm"
                onClick={() => {
                  setSelectedPresetId(SMART_PRESETS[0].id);
                  setAlbumName(SMART_PRESETS[0].defaultName);
                  setAlbumDesc("");
                  setCreateSmartModalOpen(true);
                }}
                className="cursor-pointer"
              >
                <Sparkles className="h-4 w-4" />
                <span>New Smart Album</span>
              </Button>
            )}
          </div>
        </div>

        {/* Single-layer Tabs */}
        <div className="flex items-center gap-6 border-b border-border-default">
          <button
            type="button"
            onClick={() => handleTabChange(AlbumType.DIRECTORY)}
            className={`flex items-center gap-2 pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer -mb-px ${
              activeTab === AlbumType.DIRECTORY
                ? "border-accent text-accent font-semibold"
                : "border-transparent text-content-secondary hover:text-content-primary"
            }`}
          >
            <Folder className="h-4 w-4" />
            <span>Directories ({counts.directory.toLocaleString()})</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange(AlbumType.VIRTUAL)}
            className={`flex items-center gap-2 pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer -mb-px ${
              activeTab === AlbumType.VIRTUAL
                ? "border-accent text-accent font-semibold"
                : "border-transparent text-content-secondary hover:text-content-primary"
            }`}
          >
            <FolderArchive className="h-4 w-4" />
            <span>Virtual ({counts.virtual.toLocaleString()})</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange(AlbumType.SMART)}
            className={`flex items-center gap-2 pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer -mb-px ${
              activeTab === AlbumType.SMART
                ? "border-accent text-accent font-semibold"
                : "border-transparent text-content-secondary hover:text-content-primary"
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>Smart ({counts.smart.toLocaleString()})</span>
          </button>
        </div>

        {/* Albums Grid */}
        {loading && displayedAlbums.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="aspect-square rounded-xl" />
                <Skeleton className="h-4 w-2/3 rounded-md" />
                <Skeleton className="h-3 w-1/3 rounded-md" />
              </div>
            ))}
          </div>
        ) : displayedAlbums.length === 0 ? (
          <EmptyState
            icon={
              activeTab === AlbumType.SMART ? (
                <Sparkles className="h-6 w-6" />
              ) : (
                <Library className="h-6 w-6" />
              )
            }
            title={
              searchQuery
                ? `No albums matching "${searchQuery}"`
                : activeTab === AlbumType.DIRECTORY
                  ? "No directory albums found"
                  : activeTab === AlbumType.SMART
                    ? "No smart albums yet"
                    : "No virtual albums yet"
            }
            description={
              searchQuery
                ? "Try adjusting your search filter or clearing it."
                : activeTab === AlbumType.DIRECTORY
                  ? "Directory albums are generated automatically when media folders are indexed."
                  : activeTab === AlbumType.SMART
                    ? "Smart albums automatically update from saved search criteria — create one from a preset or any Search filter combination."
                    : "Create custom collections from photos across different folders without duplicating files."
            }
            actionLabel={
              searchQuery
                ? "Clear Filter"
                : activeTab === AlbumType.VIRTUAL
                  ? "Create Virtual Album"
                  : activeTab === AlbumType.SMART
                    ? "New Smart Album"
                    : undefined
            }
            onAction={
              searchQuery
                ? () => {
                    setSearchInput("");
                    updateParams({ search: undefined });
                  }
                : activeTab === AlbumType.VIRTUAL
                  ? () => {
                      setAlbumName("");
                      setAlbumDesc("");
                      setCreateModalOpen(true);
                    }
                  : activeTab === AlbumType.SMART
                    ? () => {
                        setSelectedPresetId(SMART_PRESETS[0].id);
                        setAlbumName(SMART_PRESETS[0].defaultName);
                        setAlbumDesc("");
                        setCreateSmartModalOpen(true);
                      }
                    : undefined
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-5">
              {displayedAlbums.map((album) => {
                const coverUrl = album.coverMediaId
                  ? api.photos.getThumbnailUrl(album.coverMediaId, "medium")
                  : null;
                const smartChips =
                  album.albumType === AlbumType.SMART
                    ? formatSmartRuleChips(album.smartQuery)
                    : [];

                return (
                  <div
                    key={album.id}
                    onClick={() => navigate(`/albums/${album.id}`)}
                    className="group flex flex-col cursor-pointer [content-visibility:auto] [contain-intrinsic-size:auto_260px]"
                  >
                    {/* Borderless Square Cover */}
                    <div className="aspect-square w-full rounded-xl bg-surface relative overflow-hidden shadow-xs group-hover:shadow-md transition-shadow duration-200">
                      {coverUrl ? (
                        <img
                          src={coverUrl}
                          alt={album.name}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-103"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-content-subtle">
                          {album.albumType === AlbumType.SMART ? (
                            <Sparkles className="h-9 w-9 stroke-[1.3] text-accent/70" />
                          ) : (
                            <ImageIcon className="h-10 w-10 stroke-[1.2]" />
                          )}
                          <span className="text-[11px] mt-1">
                            {album.albumType === AlbumType.SMART
                              ? "No Matches Yet"
                              : "Empty Album"}
                          </span>
                        </div>
                      )}

                      {album.albumType === AlbumType.SMART && (
                        <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-overlay/85 border border-accent-border px-2 py-0.5 text-[10px] font-semibold text-accent backdrop-blur-xs">
                          <Sparkles className="h-2.5 w-2.5" />
                          Smart
                        </span>
                      )}

                      {/* Delete button for virtual & smart albums */}
                      {(album.albumType === AlbumType.VIRTUAL ||
                        album.albumType === AlbumType.SMART) && (
                        <button
                          type="button"
                          onClick={(e) => handleDeleteAlbum(album, e)}
                          className="absolute top-2.5 right-2.5 h-8 w-8 rounded-full bg-overlay/85 text-content-primary hover:text-danger hover:bg-overlay flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                          title={
                            album.albumType === AlbumType.SMART
                              ? "Delete Smart Album"
                              : "Delete Virtual Album"
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {/* Clean Caption Outside Image */}
                    <div className="pt-2.5 px-0.5">
                      <h3 className="font-semibold text-sm text-content-primary truncate group-hover:text-accent transition-colors">
                        {album.name}
                      </h3>
                      <p className="text-xs text-content-muted mt-0.5 truncate">
                        {album.itemCount}{" "}
                        {album.itemCount === 1 ? "item" : "items"}
                        {smartChips.length > 0 && (
                          <span className="text-content-subtle">
                            {" · "}
                            {smartChips[0]}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {loadingMore && (
              <div className="flex justify-center py-6">
                <Skeleton className="h-9 w-40 rounded-full" />
              </div>
            )}

            {hasMore && !loadingMore && (
              <div className="flex justify-center pt-4">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    albumState && void loadAlbumsPage(albumState.page + 1)
                  }
                >
                  Load more albums
                </Button>
              </div>
            )}
          </>
        )}

        {/* Create Virtual Album Modal */}
        <Modal
          isOpen={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
          title="Create New Virtual Album"
        >
          <form onSubmit={handleCreateVirtualAlbum} className="space-y-4">
            <Input
              label="Album Title"
              placeholder="e.g. Best of 2026, Street Portraits, Architecture"
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              required
            />

            <div>
              <label className="block text-xs font-medium text-content-secondary mb-1">
                Description (Optional)
              </label>
              <textarea
                value={albumDesc}
                onChange={(e) => setAlbumDesc(e.target.value)}
                rows={3}
                placeholder="Notes, collection details..."
                className="w-full text-xs rounded-xl border border-border-default bg-canvas/80 px-3 py-2 text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-border-subtle">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateModalOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Creating..." : "Create Album"}
              </Button>
            </div>
          </form>
        </Modal>
        {/* Create Smart Album Modal */}
        <Modal
          isOpen={createSmartModalOpen}
          onClose={() => setCreateSmartModalOpen(false)}
          title="Create Smart Album"
        >
          <form onSubmit={handleCreateSmartAlbum} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-content-secondary mb-2">
                Choose a Rule Preset
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {SMART_PRESETS.map((preset) => {
                  const selected = preset.id === selectedPresetId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setSelectedPresetId(preset.id);
                        setAlbumName(preset.defaultName);
                      }}
                      className={`text-left rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? "border-accent bg-accent-subtle text-accent"
                          : "border-border-default bg-surface hover:bg-surface-hover text-content-primary"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-content-muted">
                Want custom camera, location, people, date, or semantic rules?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setCreateSmartModalOpen(false);
                    navigate("/search");
                  }}
                  className="text-accent hover:underline font-medium cursor-pointer"
                >
                  Open Search Builder
                </button>
              </p>
            </div>

            <Input
              label="Smart Album Name"
              placeholder="e.g. Favorite Moments, Receipts 2026"
              value={albumName}
              onChange={(e) => setAlbumName(e.target.value)}
              required
            />

            <div>
              <label className="block text-xs font-medium text-content-secondary mb-1">
                Description (Optional)
              </label>
              <textarea
                value={albumDesc}
                onChange={(e) => setAlbumDesc(e.target.value)}
                rows={2}
                placeholder="Notes about this dynamic collection..."
                className="w-full text-xs rounded-xl border border-border-default bg-canvas/80 px-3 py-2 text-content-primary placeholder:text-content-muted focus:outline-none focus:border-accent resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-4 border-t border-border-subtle">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateSmartModalOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Creating..." : "Create Smart Album"}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
};
