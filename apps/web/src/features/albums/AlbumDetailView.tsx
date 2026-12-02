import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import {
  ArrowLeft,
  Download,
  Library,
  FolderArchive,
  Trash2,
  Edit3,
  Image as ImageIcon,
  Search,
  Sparkles,
  Upload,
} from "lucide-react";
import { buildSmartRuleSearchUrl, formatSmartRuleChips } from "./utils/smart-rule";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { useSpace } from "../../context/SpaceContext";
import { Button } from "../../common/components/ui/Button";
import { Badge } from "../../common/components/ui/Badge";
import { Modal } from "../../common/components/ui/Modal";
import { Input } from "../../common/components/ui/Input";
import { Textarea } from "../../common/components/ui/Textarea";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { LightboxModal } from "../photos/LightboxModal";
import { TagPersonModal } from "../explore/components/TagPersonModal";
import {
  BulkMetadataMode,
  BulkTagsAndDateModal,
} from "../photos/components/BulkTagsAndDateModal";
import {
  MediaUploadOverlays,
  useMediaUpload,
} from "../photos/components/MediaUploadZone";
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
  replaceMediaItemsInGroups,
  triggerSelectedZipDownload,
} from "../photos/components/MediaSelectionBar";
import { useMediaBulkActions } from "../photos/hooks/useMediaBulkActions";
import { useMediaSseSync } from "../photos/hooks/useMediaSseSync";
import {
  AlbumRecord,
  AlbumType,
  AlbumUpdatedAction,
  MediaItemRecord,
  MediaTimelineGroup,
  SpaceRole,
} from "@repo/contracts";

interface AlbumDetailViewState {
  album: AlbumRecord | null;
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
}

export const AlbumDetailView: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const canUpload = !activeSpace || activeSpace.role !== SpaceRole.VIEWER;

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<AlbumDetailViewState, HTMLDivElement>({
    album: null,
    groups: [],
    nextCursor: null,
    hasMore: false,
  });
  const { album, groups, nextCursor, hasMore } = viewState;
  usePageTitle(album?.name || null);
  const setAlbum = useCallback(
    (updater: React.SetStateAction<AlbumRecord | null>) =>
      setViewState((prev) => ({
        ...prev,
        album: typeof updater === "function" ? updater(prev.album) : updater,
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
  const [loading, setLoading] = useState(!(isRestored && album?.id === id));
  const [loadingMore, setLoadingMore] = useState(false);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagPersonOpen, setTagPersonOpen] = useState(false);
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

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  // Edit Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Dialog
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  const loadAlbumData = useCallback(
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
            albumId: id,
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
          const [albumData, photosData] = await Promise.all([
            api.albums.getById(id),
            api.photos.getTimeline({ albumId: id, limit: 120 }),
          ]);
          setViewState({
            album: albumData,
            groups: photosData.groups,
            nextCursor: photosData.nextCursor,
            hasMore: photosData.hasMore,
          });
          setEditName(albumData.name);
          setEditDesc(albumData.description || "");
        }
      } catch {
        toastError("Failed to load album");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [id, setViewState, toastError]
  );

  const viewStateRef = useRef(viewState);
  viewStateRef.current = viewState;

  useEffect(() => {
    const cachedAlbum = viewStateRef.current.album;
    if (isRestored && cachedAlbum && cachedAlbum.id === id) {
      setEditName(cachedAlbum.name);
      setEditDesc(cachedAlbum.description || "");
      setLoading(false);
      return;
    }
    void loadAlbumData();
  }, [id, isRestored, loadAlbumData]);

  useMediaSseSync({
    activeSpaceId: activeSpace?.id,
    items: allPhotos,
    viewMode: "collection",
    onPatchItems: (updatedItems) => {
      setGroups((prev) => replaceMediaItemsInGroups(prev, updatedItems));
    },
    onRemoveIds: (ids) => {
      setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
    },
    onReload: () => {
      void loadAlbumData(undefined, true);
    },
    onAlbumUpdated: (data) => {
      if (!data.albumId || data.albumId !== id) return;
      if (data.action === AlbumUpdatedAction.DELETED) {
        navigate("/albums");
        return;
      }
      void loadAlbumData(undefined, true);
    },
  });

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    if (
      el.scrollTop + el.clientHeight >= el.scrollHeight - 400 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void loadAlbumData(nextCursor, true);
    }
  };

  const handleUpdateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !editName.trim()) return;

    setSavingEdit(true);
    try {
      const updated = await api.albums.update(id, {
        name: editName.trim(),
        description: editDesc.trim() || undefined,
      });
      setAlbum(updated);
      setEditModalOpen(false);
      toastSuccess("Album updated");
    } catch {
      toastError("Failed to update album");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteAlbum = async () => {
    if (!id) return;
    setIsDeleting(true);
    try {
      await api.albums.delete(id);
      toastSuccess("Album deleted");
      navigate("/albums");
    } catch {
      toastError("Failed to delete album");
    } finally {
      setIsDeleting(false);
      setDeleteDialogOpen(false);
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

  const resolveAlbumUploadTarget = useCallback(async () => {
    if (!album) return null;
    if (
      album.albumType === AlbumType.DIRECTORY &&
      album.libraryId &&
      album.directoryPath
    ) {
      const lib = await api.libraries.getById(album.libraryId);
      const libRoot = lib.path.replace(/\/+$/, "");
      const dirPath = album.directoryPath.replace(/\/+$/, "");
      const relPath =
        dirPath === libRoot
          ? ""
          : dirPath.startsWith(`${libRoot}/`)
            ? dirPath.slice(libRoot.length + 1)
            : "";
      return { libraryId: lib.id, path: relPath || undefined };
    }
    const libs = await api.libraries.list();
    const target = libs.find((l) => l.isEnabled) ?? libs[0];
    if (!target) return null;
    return { libraryId: target.id };
  }, [album]);

  const handleAlbumUploaded = useCallback(
    async (uploaded: MediaItemRecord[]) => {
      if (album && album.albumType === AlbumType.VIRTUAL && uploaded.length > 0) {
        try {
          await api.albums.update(album.id, {
            addMediaIds: uploaded.map((item) => item.id),
          });
        } catch {
          toastError("Uploaded files to library, but failed linking them to album");
        }
      }
      await loadAlbumData();
    },
    [album, loadAlbumData, toastError],
  );

  const {
    fileInputRef,
    isDraggingFiles,
    uploadItems,
    clearUploadItems,
    startUploadFiles,
    openFilePicker,
    dragProps,
  } = useMediaUpload({
    enabled: canUpload && Boolean(album) && album?.albumType !== AlbumType.SMART,
    resolveTarget: resolveAlbumUploadTarget,
    onUploaded: handleAlbumUploaded,
  });

  if (loading && !album) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
        <Skeleton className="h-6 w-32 rounded-md" />
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square rounded-[3px]" />
          ))}
        </div>
      </div>
    );
  }

  if (!album) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto text-center py-20">
        <EmptyState
          icon={<Library className="h-8 w-8 text-content-muted" />}
          title="Album not found"
          description="The requested album does not exist or may have been deleted."
          actionLabel="Back to Albums"
          onAction={() => navigate("/albums")}
        />
      </div>
    );
  }

  const isVirtual = album.albumType === AlbumType.VIRTUAL;
  const isSmart = album.albumType === AlbumType.SMART;
  const smartRuleChips = isSmart ? formatSmartRuleChips(album.smartQuery) : [];

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      {...dragProps}
      className="relative h-full overflow-y-auto bg-canvas"
    >
      {/* Top Banner / Breadcrumb Header */}
      <div className="border-b border-border-default/60 bg-surface/50 backdrop-blur-md px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto space-y-4">
          <button
            type="button"
            onClick={() => navigate("/albums")}
            className="flex items-center gap-2 text-xs font-semibold text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Albums</span>
          </button>

          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-content-primary truncate">
                  {album.name}
                </h1>
                {isSmart ? (
                  <Badge variant="info" className="bg-accent-subtle text-accent border-accent-border shrink-0">
                    <Sparkles className="h-3 w-3" />
                    Smart Album
                  </Badge>
                ) : (
                  <Badge variant={isVirtual ? "default" : "info"} className="shrink-0">
                    {isVirtual ? "Virtual Album" : "Directory Album"}
                  </Badge>
                )}
              </div>

              {album.description && (
                <p className="text-xs sm:text-sm text-content-secondary">
                  {album.description}
                </p>
              )}

              <p className="text-xs text-content-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="shrink-0">
                  {album.itemCount} {album.itemCount === 1 ? "item" : "items"}
                </span>
                {!isVirtual && !isSmart && album.directoryPath && (
                  <span
                    className="font-mono text-content-subtle truncate max-w-full"
                    title={album.directoryPath}
                  >
                    • {album.directoryPath}
                  </span>
                )}
              </p>

              {isSmart && smartRuleChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {smartRuleChips.map((chip) => (
                    <span
                      key={chip}
                      className="inline-flex items-center rounded-full border border-border-default bg-surface px-2.5 py-0.5 text-[11px] font-medium text-content-secondary"
                    >
                      {chip}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Actions Toolbar */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 self-start">
              {canUpload && !isSmart && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={openFilePicker}
                  className="h-8 whitespace-nowrap"
                  title="Upload files directly into this album (or drag & drop)"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload</span>
                </Button>
              )}

              {album.itemCount > 0 && (
                <a
                  href={api.albums.getDownloadZipUrl(album.id)}
                  download
                  className="inline-flex h-8 items-center justify-center gap-1.5 px-3.5 text-xs font-medium rounded-full border border-border-default bg-transparent hover:bg-surface-hover hover:border-border-hover text-content-primary transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title="Download entire album as ZIP"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>Download ZIP</span>
                </a>
              )}

              {isSmart &&
                album.smartQuery &&
                (!album.smartQuery.anyOf || album.smartQuery.anyOf.length === 0) && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      navigate(buildSmartRuleSearchUrl(album.smartQuery!))
                    }
                    className="h-8 whitespace-nowrap"
                    title="Open these smart album rules in Search"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Open in Search</span>
                  </Button>
                )}

              {!isVirtual && !isSmart && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const params = new URLSearchParams();
                    if (album.libraryId) params.set("libraryId", album.libraryId);
                    if (album.directoryPath) params.set("path", album.directoryPath);
                    navigate(`/folders?${params.toString()}`);
                  }}
                  className="h-8 whitespace-nowrap"
                  title="Open this folder in Folders Explorer"
                >
                  <FolderArchive className="h-3.5 w-3.5" />
                  <span>Open in Folders</span>
                </Button>
              )}

              {(isVirtual || isSmart) && (
                <div className="inline-flex items-center rounded-full border border-border-default bg-surface/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => setEditModalOpen(true)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer whitespace-nowrap"
                    title="Edit album title and description"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <div className="h-3.5 w-px bg-border-subtle" />
                  <button
                    type="button"
                    onClick={() => setDeleteDialogOpen(true)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-content-muted hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer"
                    title="Delete album"
                    aria-label="Delete album"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Album Photo Mosaic Grid */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {groups.length === 0 ? (
          <EmptyState
            icon={
              isSmart ? (
                <Sparkles className="h-8 w-8 text-accent" />
              ) : (
                <ImageIcon className="h-8 w-8 text-content-muted" />
              )
            }
            title={isSmart ? "No matching items yet" : "Album is empty"}
            description={
              isSmart
                ? "No media currently matches this smart album's rules. Matching photos or videos added later will appear automatically."
                : isVirtual
                  ? "This virtual album has no media items yet. Select photos in your timeline to add them here."
                  : "No media files found in this directory folder."
            }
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
                      void loadAlbumData(nextCursor, true);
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
        onTagPerson={() => setTagPersonOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onDownloadZip={() =>
          triggerSelectedZipDownload(
            selectedIds,
            toastError,
            album?.name || "album",
          )
        }
        onRate={(rating) => void handleBulkRate(rating)}
        onReindexMl={(modules) => void handleBulkReindexMl(modules)}
        onArchive={() => void handleBulkArchive()}
        onTrash={() => void handleBulkTrash()}
        onDeselect={clearSelection}
      />

      <TagPersonModal
        isOpen={tagPersonOpen}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setTagPersonOpen(false)}
        onTagged={() => setSelectedIds(new Set())}
      />

      <BulkTagsAndDateModal
        isOpen={bulkMetaModal !== null}
        mode={bulkMetaModal ?? "tags"}
        mediaIds={Array.from(selectedIds)}
        onClose={() => setBulkMetaModal(null)}
        onUpdated={({ mode }) => {
          setSelectedIds(new Set());
          if (mode === "date") {
            void loadAlbumData();
          }
        }}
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

      {/* Edit Modal */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Edit Album Details"
      >
        <form onSubmit={handleUpdateAlbum} className="space-y-4">
          <Input
            label="Album Title"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />
          <Textarea
            label="Description"
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
            rows={3}
            placeholder="Add details about this collection..."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={savingEdit}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        onConfirm={handleDeleteAlbum}
        title={isSmart ? "Delete Smart Album?" : "Delete Virtual Album?"}
        description={
          isSmart
            ? "This smart album rule will be deleted. The original photos in your library will remain completely untouched."
            : "This virtual album collection will be deleted. The original photos in your library will remain completely untouched."
        }
        confirmLabel="Delete Album"
        isDestructive={true}
        isLoading={isDeleting}
      />

      {canUpload && !isSmart && (
        <MediaUploadOverlays
          fileInputRef={fileInputRef}
          isDraggingFiles={isDraggingFiles}
          uploadItems={uploadItems}
          dropLabel={album.name}
          onFilesSelected={(files) => void startUploadFiles(files)}
          onClearUploads={clearUploadItems}
        />
      )}
    </div>
  );
};
