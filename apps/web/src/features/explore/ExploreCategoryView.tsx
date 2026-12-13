import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useLocation, useSearchParams, useNavigate } from "react-router-dom";
import { MEDIA_TOPICS, MediaTopic } from "@repo/contracts";
import { resolveBackNavigation } from "../../common/lib/navigation";
import { usePageTitle } from "../../common/hooks/usePageTitle";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import {
  ArrowLeft,
  Heart,
  Star,
  Camera,
  Aperture,
  Compass,
  Tag as TagIcon,
  Image as ImageIcon,
  MapPin,
  MountainSnow,
  Timer,
  Moon,
  Maximize2,
  Sparkles,
  Video,
} from "lucide-react";
import { api } from "../../common/lib/api-client";
import { useToast } from "../../common/context/ToastContext";
import { Button } from "../../common/components/ui/Button";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { EmptyState } from "../../common/components/ui/EmptyState";
import { LightboxModal } from "../photos/LightboxModal";
import { AddToVirtualAlbumModal } from "../albums/components/AddToVirtualAlbumModal";
import { TagPersonModal } from "./components/TagPersonModal";
import { TagSuggestionsModal } from "./components/TagSuggestionsModal";
import { useSpace } from "../../context/SpaceContext";
import { SpaceRole } from "@repo/contracts";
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
  MediaItemRecord,
  MediaTimelineGroup,
} from "@repo/contracts";

export const ExploreCategoryView: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const backNav = resolveBackNavigation(location.state);
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace } = useSpace();
  const canEdit =
    activeSpace?.role === SpaceRole.OWNER ||
    activeSpace?.role === SpaceRole.EDITOR;
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

  const type = searchParams.get("type"); // "favorite" | "rating" | "camera" | "lens" | "tag" | "place"
  const value = searchParams.get("value") || "";
  const tagId = searchParams.get("id") || "";
  const tagName = searchParams.get("name") || "";
  const placeCity = searchParams.get("city") || "";
  const placeState = searchParams.get("state") || "";
  const placeCountry = searchParams.get("country") || "";

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
    scrollRef,
    onScroll,
  } = useViewRestoration<
    {
      groups: MediaTimelineGroup[];
      totalItems: number;
      nextCursor: string | null;
      hasMore: boolean;
    },
    HTMLDivElement
  >({
    groups: [],
    totalItems: 0,
    nextCursor: null,
    hasMore: false,
  });
  const { groups, totalItems, nextCursor, hasMore } = viewState;
  const setGroups = useCallback(
    (updater: React.SetStateAction<MediaTimelineGroup[]>) =>
      setViewState((prev) => ({
        ...prev,
        groups: typeof updater === "function" ? updater(prev.groups) : updater,
      })),
    [setViewState],
  );
  const setTotalItems = useCallback(
    (updater: React.SetStateAction<number>) =>
      setViewState((prev) => ({
        ...prev,
        totalItems: typeof updater === "function" ? updater(prev.totalItems) : updater,
      })),
    [setViewState],
  );
  const [loading, setLoading] = useState(!isRestored);
  const [loadingMore, setLoadingMore] = useState(false);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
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
      onRatingUpdated: (ids, rating) => {
        if (type === "rating" && rating !== Number(value)) {
          setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
          setTotalItems((n) => Math.max(0, n - ids.size));
        } else {
          setGroups((prev) => patchMediaInGroups(prev, ids, { rating }));
        }
      },
      onItemsRemoved: (ids, count) => {
        setGroups((prev) => removeMediaIdsFromGroups(prev, ids));
        setTotalItems((n) => Math.max(0, n - count));
      },
    });

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<MediaItemRecord | null>(null);

  const allPhotos = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Derived Title and Icon
  const categoryMeta = useMemo(() => {
    switch (type) {
      case "favorite":
        return {
          title: "Favorites",
          subtitle: "All your starred and favorited memories",
          icon: Heart,
          iconColor: "text-danger fill-danger",
          iconBg: "bg-danger-subtle text-danger",
        };
      case "rating":
        return {
          title: `${value}-Star Rated Media`,
          subtitle: `Curated photos with ${value} star rating`,
          icon: Star,
          iconColor: "text-warning fill-warning",
          iconBg: "bg-warning-subtle text-warning",
        };
      case "camera":
        return {
          title: value,
          subtitle: "Photos captured with this camera body",
          icon: Camera,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "lens":
        return {
          title: value,
          subtitle: "Photos captured with this lens model",
          icon: Aperture,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "focal":
        return {
          title: `${value}mm Focal Length`,
          subtitle: `Photos shot at ${value}mm focal length`,
          icon: Aperture,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "aperture":
        return {
          title: `f/${value} Aperture`,
          subtitle: `Photos captured at f/${value} aperture`,
          icon: Aperture,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "iso":
        return {
          title: `ISO ${value}`,
          subtitle: `Photos shot at ISO ${value} sensitivity`,
          icon: Camera,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "tag":
        return {
          title: `#${tagName || "Tag"}`,
          subtitle: "Tagged media items",
          icon: TagIcon,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      case "place": {
        const placeTitle = [placeCity, placeState, placeCountry]
          .filter((part, idx, arr) => part && arr.indexOf(part) === idx)
          .join(", ");
        return {
          title: placeTitle || "Place",
          subtitle: "Photos captured in this location",
          icon: MapPin,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      }
      case "topic":
        if (value === MediaTopic.RAW) {
          return {
            title: "Camera RAW",
            subtitle: "Uncompressed camera negatives (DNG, CR2, CR3, NEF, ARW)",
            icon: Camera,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.PANORAMAS) {
          return {
            title: "Panoramas",
            subtitle: "Ultra-wide landscape and panoramic vista photos (2:1+)",
            icon: MountainSnow,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.SPHERE_360) {
          return {
            title: "360° Spheres",
            subtitle: "Interactive 360° equirectangular spherical panoramas",
            icon: Compass,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.VERTICAL || value === MediaTopic.PORTRAITS) {
          return {
            title: "Vertical Shots",
            subtitle: "Portrait orientation photos (aspect ratio 0.85 or taller)",
            icon: Maximize2,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.GEOTAGGED) {
          return {
            title: "Geotagged",
            subtitle: "Media with embedded GPS location coordinates",
            icon: MapPin,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.LONG_EXPOSURE) {
          return {
            title: "Long Exposures",
            subtitle: "EXIF shutter speed of 1 second or longer",
            icon: Timer,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.NIGHT) {
          return {
            title: "High ISO (3200+)",
            subtitle: "Low-light / high-sensitivity captures at ISO 3200 and above",
            icon: Moon,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        if (value === MediaTopic.VIDEOS) {
          return {
            title: "Motion Videos",
            subtitle: "All video reels and recordings",
            icon: Video,
            iconColor: "text-accent",
            iconBg: "bg-accent-subtle text-accent",
          };
        }
        return {
          title: "Topic Collection",
          subtitle: "Curated metadata topic",
          icon: ImageIcon,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
      default:
        return {
          title: "Curated Collection",
          subtitle: "Filtered collection from Explore",
          icon: ImageIcon,
          iconColor: "text-accent",
          iconBg: "bg-accent-subtle text-accent",
        };
    }
  }, [type, value, tagName, placeCity, placeState, placeCountry]);

  usePageTitle(categoryMeta.title);

  const loadPhotos = useCallback(
    async (cursor?: string) => {
      if (cursor) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await api.photos.getTimeline({
          favoriteOnly: type === "favorite" ? true : undefined,
          rating: type === "rating" ? Number(value) : undefined,
          cameraModel: type === "camera" ? value : undefined,
          lensModel: type === "lens" ? value : undefined,
          focalLength:
            type === "focal" && value && Number.isFinite(Number(value))
              ? Number(value)
              : undefined,
          aperture:
            type === "aperture" && value && Number.isFinite(Number(value))
              ? Number(value)
              : undefined,
          iso:
            type === "iso" && value && Number.isFinite(Number(value))
              ? Number(value)
              : undefined,
          tagId: type === "tag" ? tagId : undefined,
          locationCity: type === "place" && placeCity ? placeCity : undefined,
          locationState: type === "place" && placeState ? placeState : undefined,
          locationCountry: type === "place" && placeCountry ? placeCountry : undefined,
          topic:
            type === "topic" &&
            (MEDIA_TOPICS as readonly string[]).includes(value)
              ? (value as MediaTopic)
              : undefined,
          cursor,
          limit: 120,
        });
        setViewState((prev) => ({
          groups: cursor ? mergeTimelineGroups(prev.groups, res.groups) : res.groups,
          totalItems:
            !cursor || res.totalItems >= 0 ? res.totalItems : prev.totalItems,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore,
        }));
      } catch {
        toastError("Failed to load photos");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [type, value, tagId, placeCity, placeState, placeCountry, setViewState, toastError],
  );

  useEffect(() => {
    if (!isRestored) {
      void loadPhotos();
    } else {
      setLoading(false);
    }
  }, [loadPhotos, isRestored]);

  const handleContainerScroll = (e: React.UIEvent<HTMLDivElement>) => {
    onScroll(e);
    const el = e.currentTarget;
    if (
      el.scrollTop + el.clientHeight >= el.scrollHeight - 400 &&
      hasMore &&
      !loadingMore &&
      nextCursor
    ) {
      void loadPhotos(nextCursor);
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

  const IconComponent = categoryMeta.icon;

  return (
    <div
      ref={scrollRef}
      onScroll={handleContainerScroll}
      className="h-full overflow-y-auto bg-canvas"
    >
      {/* Top Breadcrumb & Category Banner */}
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

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div
                className={`h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 border border-border-subtle ${categoryMeta.iconBg}`}
              >
                <IconComponent className={`h-6 w-6 ${categoryMeta.iconColor}`} />
              </div>

              <div className="space-y-0.5 min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-content-primary truncate">
                  {categoryMeta.title}
                </h1>
                <p className="text-xs text-content-muted">
                  {categoryMeta.subtitle} • {totalItems} {totalItems === 1 ? "item" : "items"}
                </p>
              </div>
            </div>

            {type === "topic" && value === "geotagged" && (
              <button
                type="button"
                onClick={() => navigate("/map")}
                className="inline-flex items-center gap-2 self-start sm:self-auto rounded-full border border-border-default bg-surface hover:border-accent hover:bg-surface-hover px-4 py-2 text-xs font-semibold text-accent transition-colors cursor-pointer shrink-0"
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>View on Map</span>
              </button>
            )}

            {type === "tag" && tagId && (
              <button
                type="button"
                onClick={() => setSuggestionsOpen(true)}
                className="inline-flex items-center gap-2 self-start sm:self-auto rounded-full border border-accent-border bg-accent-subtle hover:bg-accent/20 px-4 py-2 text-xs font-semibold text-accent transition-colors cursor-pointer shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Find More</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Photos Grid */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {loading && groups.length === 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
            {Array.from({ length: 18 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square rounded-[3px]" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<IconComponent className="h-8 w-8 text-content-muted" />}
            title="No items found"
            description="There are no photos matching this category in your library."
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
                      void loadPhotos(nextCursor);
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
        onTagPerson={() => setTagPersonOpen(true)}
        onTag={() => setBulkMetaModal("tags")}
        onEditDate={() => setBulkMetaModal("date")}
        onDownloadZip={() =>
          triggerSelectedZipDownload(
            selectedIds,
            toastError,
            tagName || value || type || "explore",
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
        onUpdated={() => setSelectedIds(new Set())}
      />

      {type === "tag" && tagId && (
        <TagSuggestionsModal
          isOpen={suggestionsOpen}
          tagId={tagId}
          tagName={tagName || value || "tag"}
          canEdit={canEdit}
          onClose={() => setSuggestionsOpen(false)}
          onAcceptedAny={() => void loadPhotos()}
          onPreviewMedia={(media) => setLightboxPhoto(media)}
        />
      )}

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
            setTotalItems((n) => Math.max(0, n - 1));
          }}
        />
      )}
    </div>
  );
};
