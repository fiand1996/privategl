import {
  AlbumRecord,
  AlbumSortBy,
  AlbumType,
  SortOrder,
} from "@repo/contracts";
import { Check, FolderPlus, Image as ImageIcon, Plus, Search } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

interface AddToVirtualAlbumModalProps {
  isOpen: boolean;
  mediaIds: string[];
  onClose: () => void;
  onAdded?: (album: AlbumRecord) => void;
}

export const AddToVirtualAlbumModal: React.FC<AddToVirtualAlbumModalProps> = ({
  isOpen,
  mediaIds,
  onClose,
  onAdded,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();
  const [albums, setAlbums] = useState<AlbumRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadAlbums = useCallback(
    async (targetPage: number, searchTerm: string, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await api.albums.list({
          type: AlbumType.VIRTUAL,
          page: targetPage,
          limit: 50,
          search: searchTerm || undefined,
          sortBy: AlbumSortBy.UPDATED_AT,
          sortOrder: SortOrder.DESC,
        });
        setAlbums((prev) => (append ? [...prev, ...res.items] : res.items));
        setPage(res.pagination.page);
        setHasMore(res.pagination.hasNext);
      } catch {
        toastError("Failed to load virtual albums");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    if (!isOpen) {
      setSearch("");
      setDebouncedSearch("");
      setPage(1);
      setHasMore(false);
      setCreating(false);
      setNewName("");
      return;
    }
    void loadAlbums(1, debouncedSearch, false);
  }, [isOpen, debouncedSearch, loadAlbums]);

  const handleSelectAlbum = async (album: AlbumRecord) => {
    if (mediaIds.length === 0 || submittingId || creatingBusy) return;
    setSubmittingId(album.id);
    try {
      const updated = await api.albums.update(album.id, {
        addMediaIds: mediaIds,
      });
      toastSuccess(`Added ${mediaIds.length} item(s) to "${album.name}"`);
      onAdded?.(updated);
      onClose();
    } catch {
      toastError(`Failed to add items to "${album.name}"`);
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || mediaIds.length === 0 || creatingBusy || submittingId) return;
    setCreatingBusy(true);
    try {
      const created = await api.albums.create({
        name: trimmed,
        mediaIds,
      });
      toastSuccess(`Created "${created.name}" with ${mediaIds.length} item(s)`);
      onAdded?.(created);
      onClose();
    } catch {
      toastError("Failed to create virtual album");
    } finally {
      setCreatingBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Add to Virtual Album"
      description={`Choose a virtual album or create a new one for ${mediaIds.length} selected item(s).`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {/* Quick Create Toggle / Form */}
        {creating ? (
          <form
            onSubmit={handleCreateAndAdd}
            className="rounded-xl border border-border-default bg-surface p-3 space-y-3"
          >
            <Input
              label="New Album Name"
              placeholder="e.g., Summer Trip, Favorites 2026"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCreating(false);
                  setNewName("");
                }}
                disabled={creatingBusy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={creatingBusy}
                disabled={!newName.trim()}
              >
                Create & Add
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="w-full flex items-center justify-between gap-3 rounded-xl border border-dashed border-border-hover bg-surface/60 hover:bg-surface-hover px-3.5 py-2.5 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-subtle text-accent">
                <Plus className="h-4 w-4" />
              </span>
              <div>
                <div className="text-xs font-semibold text-content-primary">
                  Create new virtual album
                </div>
                <div className="text-[11px] text-content-muted">
                  Group selected items without moving files on disk
                </div>
              </div>
            </div>
          </button>
        )}

        {/* Search Existing Albums */}
        {(albums.length > 5 || Boolean(search)) && (
          <Input
            placeholder="Filter virtual albums..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-3.5 w-3.5" />}
          />
        )}

        {/* Album List */}
        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          ) : albums.length === 0 ? (
            <div className="py-8 text-center">
              <FolderPlus className="h-8 w-8 text-content-subtle mx-auto mb-2" />
              <p className="text-xs text-content-muted">
                {!debouncedSearch
                  ? "No virtual albums yet. Create one above!"
                  : "No virtual albums match your filter."}
              </p>
            </div>
          ) : (
            <>
              {albums.map((album) => {
                const busy = submittingId === album.id;
                return (
                  <button
                    key={album.id}
                    type="button"
                    disabled={Boolean(submittingId) || creatingBusy}
                    onClick={() => void handleSelectAlbum(album)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface hover:bg-surface-hover hover:border-border-hover px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-muted border border-border-subtle flex items-center justify-center">
                        {album.coverMediaId ? (
                          <img
                            src={api.photos.getThumbnailUrl(album.coverMediaId, "small")}
                            alt={album.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="h-4 w-4 text-content-subtle" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-content-primary truncate">
                          {album.name}
                        </div>
                        <div className="text-[11px] text-content-muted">
                          {album.itemCount} item{album.itemCount === 1 ? "" : "s"}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent flex items-center gap-1">
                      {busy ? "Adding..." : <Check className="h-4 w-4 opacity-70" />}
                    </span>
                  </button>
                );
              })}
              {hasMore && (
                <div className="pt-1 flex justify-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    isLoading={loadingMore}
                    onClick={() => void loadAlbums(page + 1, debouncedSearch, true)}
                  >
                    Load more albums
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
