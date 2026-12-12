import {
  ExploreDuplicatesSummaryResponse,
  ExploreHighlightsResponse,
  ExplorePeopleSummaryResponse,
  GearStatsSummary,
  MediaTopic,
  MomentCoverSummary,
  PlaceSummary,
  SpaceRole,
  SseEventType,
  TagRecord,
  UnassignedFaceRecord,
} from "@repo/contracts";
import {
  Aperture,
  Camera,
  ChevronRight,
  Compass,
  CopyCheck,
  Heart,
  Image as ImageIcon,
  MapPin,
  Maximize2,
  Moon,
  MountainSnow,
  Play,
  SlidersHorizontal,
  Star,
  Tag as TagIcon,
  Timer,
  Trash2,
  User,
  UserPlus,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../../common/components/ui/Button";
import { Card } from "../../common/components/ui/Card";
import { Input } from "../../common/components/ui/Input";
import { Modal } from "../../common/components/ui/Modal";
import { Skeleton } from "../../common/components/ui/Skeleton";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useViewRestoration } from "../../common/hooks/useViewRestoration";
import { api } from "../../common/lib/api-client";
import { useSpace } from "../../context/SpaceContext";
import { MomentsCarouselSection } from "./components/MomentsCarouselSection";

interface ExploreViewState {
  highlights: ExploreHighlightsResponse | null;
  moments: MomentCoverSummary[];
  duplicates: ExploreDuplicatesSummaryResponse | null;
  people: ExplorePeopleSummaryResponse | null;
  places: PlaceSummary[];
  totalPlacesCount: number;
  placesLoaded: boolean;
  gear: GearStatsSummary | null;
  topTags: TagRecord[];
  totalTagsCount: number;
  tagsLoaded: boolean;
}

const INITIAL_EXPLORE_STATE: ExploreViewState = {
  highlights: null,
  moments: [],
  duplicates: null,
  people: null,
  places: [],
  totalPlacesCount: 0,
  placesLoaded: false,
  gear: null,
  topTags: [],
  totalTagsCount: 0,
  tagsLoaded: false,
};

export const ExploreView: React.FC = () => {
  const navigate = useNavigate();
  const { error: toastError, success: toastSuccess } = useToast();
  const { activeSpace, activeSpaceId } = useSpace();
  const canEditPeople = !activeSpace || activeSpace.role !== SpaceRole.VIEWER;

  const {
    state: viewState,
    setState: setViewState,
    isRestored,
  } = useViewRestoration<ExploreViewState>(() => INITIAL_EXPLORE_STATE, {
    restorePolicy: "always",
  });

  const {
    highlights,
    moments,
    duplicates,
    people,
    places,
    totalPlacesCount,
    gear,
    topTags,
    totalTagsCount,
    tagsLoaded,
  } = viewState;

  const [highlightsLoading, setHighlightsLoading] = useState(
    !(isRestored && viewState.highlights !== null)
  );
  const [peopleLoading, setPeopleLoading] = useState(
    !(isRestored && viewState.people !== null)
  );
  const [gearLoading, setGearLoading] = useState(false);
  const [tagsLoading, setTagsLoading] = useState(false);
  const [indexingPlaces, setIndexingPlaces] = useState(false);

  const [unassignedModalOpen, setUnassignedModalOpen] = useState(false);
  const [unassignedFaces, setUnassignedFaces] = useState<UnassignedFaceRecord[]>([]);
  const [unassignedPage, setUnassignedPage] = useState(1);
  const [unassignedHasMore, setUnassignedHasMore] = useState(false);
  const [loadingUnassigned, setLoadingUnassigned] = useState(false);
  const [loadingMoreUnassigned, setLoadingMoreUnassigned] = useState(false);
  const [selectedFace, setSelectedFace] = useState<UnassignedFaceRecord | null>(null);
  const [newPersonName, setNewPersonName] = useState("");
  const [assigningFace, setAssigningFace] = useState(false);

  const gearSentinelRef = useRef<HTMLDivElement | null>(null);
  const tagsSentinelRef = useRef<HTMLDivElement | null>(null);
  const gearRequestedRef = useRef(isRestored && viewState.gear !== null);
  const tagsRequestedRef = useRef(isRestored && viewState.tagsLoaded);

  const peopleSseTimerRef = useRef<number | null>(null);
  const tagsSseTimerRef = useRef<number | null>(null);
  const scanSseTimerRef = useRef<number | null>(null);

  const loadHighlights = useCallback(
    async (silent = false) => {
      if (!silent) setHighlightsLoading(true);
      try {
        const data = await api.explore.getHighlights();
        setViewState((prev) => ({
          ...prev,
          highlights: data,
        }));
      } catch {
        if (!silent) toastError("Failed to load explore highlights");
      } finally {
        if (!silent) setHighlightsLoading(false);
      }
    },
    [setViewState, toastError]
  );

  const loadMoments = useCallback(async () => {
    try {
      const res = await api.moments.list();
      setViewState((prev) => ({
        ...prev,
        moments: res.moments,
      }));
    } catch {
      // Moments carousel is optional; keep existing state on transient failure
    }
  }, [setViewState]);

  const loadDuplicates = useCallback(async () => {
    try {
      const data = await api.explore.getDuplicatesSummary();
      setViewState((prev) => ({
        ...prev,
        duplicates: data,
      }));
    } catch {
      // keep existing banner fallback
    }
  }, [setViewState]);

  const loadPeople = useCallback(
    async (silent = false) => {
      if (!silent) setPeopleLoading(true);
      try {
        const data = await api.explore.getPeopleSummary();
        setViewState((prev) => ({
          ...prev,
          people: data,
        }));
      } catch {
        // silent fallback
      } finally {
        if (!silent) setPeopleLoading(false);
      }
    },
    [setViewState]
  );

  const loadPlaces = useCallback(async () => {
    try {
      const res = await api.explore.listPlaces({ page: 1, limit: 12 });
      setViewState((prev) => ({
        ...prev,
        places: res.items,
        totalPlacesCount: res.pagination.total,
        placesLoaded: true,
      }));
    } catch {
      // silent fallback
    }
  }, [setViewState]);

  const loadGear = useCallback(
    async (silent = false) => {
      gearRequestedRef.current = true;
      if (!silent) setGearLoading(true);
      try {
        const data = await api.explore.getGear();
        setViewState((prev) => ({
          ...prev,
          gear: data,
        }));
      } catch {
        // silent fallback
      } finally {
        if (!silent) setGearLoading(false);
      }
    },
    [setViewState]
  );

  const loadTags = useCallback(
    async (silent = false) => {
      tagsRequestedRef.current = true;
      if (!silent) setTagsLoading(true);
      try {
        const res = await api.tags.list({ page: 1, limit: 20 });
        setViewState((prev) => ({
          ...prev,
          topTags: res.items,
          totalTagsCount: res.pagination.total,
          tagsLoaded: true,
        }));
      } catch {
        // silent fallback
      } finally {
        if (!silent) setTagsLoading(false);
      }
    },
    [setViewState]
  );

  const handleDismissMoment = useCallback(
    async (moment: MomentCoverSummary) => {
      try {
        await api.moments.dismiss(moment.id);
        setViewState((prev) => ({
          ...prev,
          moments: prev.moments.filter((m) => m.id !== moment.id),
        }));
        toastSuccess(`Dismissed "${moment.title}"`);
      } catch {
        toastError("Failed to dismiss moment");
      }
    },
    [setViewState, toastError, toastSuccess]
  );

  const loadUnassignedFacesPage = useCallback(
    async (page: number, append: boolean) => {
      if (append) {
        setLoadingMoreUnassigned(true);
      } else {
        setLoadingUnassigned(true);
      }
      try {
        const res = await api.people.listUnassigned({ page, limit: 60 });
        setUnassignedFaces((prev) => (append ? [...prev, ...res.items] : res.items));
        setUnassignedPage(res.pagination.page);
        setUnassignedHasMore(res.pagination.hasNext);
        if (!append && res.items.length > 0) {
          setSelectedFace(res.items[0]);
        }
      } catch {
        toastError("Failed to load unassigned faces");
      } finally {
        setLoadingUnassigned(false);
        setLoadingMoreUnassigned(false);
      }
    },
    [toastError]
  );

  const openUnassignedModal = useCallback(async () => {
    setUnassignedModalOpen(true);
    setSelectedFace(null);
    setNewPersonName("");
    setUnassignedPage(1);
    setUnassignedHasMore(false);
    await loadUnassignedFacesPage(1, false);
  }, [loadUnassignedFacesPage]);

  const handleAssignSelectedFace = useCallback(
    async (opts: { personId?: string; newPersonName?: string }) => {
      if (!selectedFace || assigningFace) return;
      setAssigningFace(true);
      try {
        await api.people.assignExistingFace(selectedFace.id, opts);
        const remaining = unassignedFaces.filter((f) => f.id !== selectedFace.id);
        setUnassignedFaces(remaining);
        setSelectedFace(remaining[0] ?? null);
        setNewPersonName("");
        toastSuccess("Face assigned to person");
        void loadPeople(true);
      } catch (err: unknown) {
        toastError(err instanceof Error ? err.message : "Failed to assign face");
      } finally {
        setAssigningFace(false);
      }
    },
    [assigningFace, loadPeople, selectedFace, toastError, toastSuccess, unassignedFaces]
  );

  const handleRemoveUnassignedFace = useCallback(
    async (faceId: string) => {
      if (assigningFace) return;
      setAssigningFace(true);
      try {
        await api.people.removeFace(faceId);
        const remaining = unassignedFaces.filter((f) => f.id !== faceId);
        setUnassignedFaces(remaining);
        if (selectedFace?.id === faceId) {
          setSelectedFace(remaining[0] ?? null);
        }
        toastSuccess("Face detection dismissed");
        void loadPeople(true);
      } catch {
        toastError("Failed to remove face");
      } finally {
        setAssigningFace(false);
      }
    },
    [assigningFace, loadPeople, selectedFace?.id, toastError, toastSuccess, unassignedFaces]
  );

  const initialStateSnapshotRef = useRef({
    hasHighlights: isRestored && viewState.highlights !== null,
    hasPeople: isRestored && viewState.people !== null,
    hasGear: isRestored && viewState.gear !== null,
    hasTags: isRestored && viewState.tagsLoaded,
  });

  // Fire above-the-fold sections independently on mount (always revalidate silently when restored)
  useEffect(() => {
    const restored = initialStateSnapshotRef.current;
    void loadHighlights(restored.hasHighlights);
    void loadMoments();
    void loadDuplicates();
    void loadPeople(restored.hasPeople);
    void loadPlaces();
    // If below-the-fold sections were already restored from cache, revalidate them silently
    if (restored.hasGear) {
      void loadGear(true);
    }
    if (restored.hasTags) {
      void loadTags(true);
    }
  }, [loadHighlights, loadMoments, loadDuplicates, loadPeople, loadPlaces, loadGear, loadTags]);

  // Lazy-load below-the-fold Gear & Tags sections when scrolled near the viewport
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      if (!gearRequestedRef.current) void loadGear(false);
      if (!tagsRequestedRef.current) void loadTags(false);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          if (entry.target === gearSentinelRef.current && !gearRequestedRef.current) {
            void loadGear(false);
            observer.unobserve(entry.target);
          }
          if (entry.target === tagsSentinelRef.current && !tagsRequestedRef.current) {
            void loadTags(false);
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "300px 0px" }
    );

    if (gearSentinelRef.current && !gearRequestedRef.current) {
      observer.observe(gearSentinelRef.current);
    }
    if (tagsSentinelRef.current && !tagsRequestedRef.current) {
      observer.observe(tagsSentinelRef.current);
    }

    return () => observer.disconnect();
  }, [loadGear, loadTags]);

  useEffect(() => {
    return () => {
      if (peopleSseTimerRef.current !== null) window.clearTimeout(peopleSseTimerRef.current);
      if (tagsSseTimerRef.current !== null) window.clearTimeout(tagsSseTimerRef.current);
      if (scanSseTimerRef.current !== null) window.clearTimeout(scanSseTimerRef.current);
    };
  }, []);

  const isForActiveSpace = useCallback(
    (data: unknown): boolean => {
      const evt = data as { spaceId?: string };
      return !evt?.spaceId || !activeSpaceId || evt.spaceId === activeSpaceId;
    },
    [activeSpaceId]
  );

  // Per-section SSE handlers: People updates only refresh People, Tag updates only refresh Tags
  useSSE({
    onEvent: {
      [SseEventType.PEOPLE_UPDATED]: (data: unknown) => {
        if (!isForActiveSpace(data)) return;
        const isMlBatch = (data as { source?: string })?.source === "ml";
        if (isMlBatch && peopleSseTimerRef.current !== null) return;
        if (peopleSseTimerRef.current !== null) window.clearTimeout(peopleSseTimerRef.current);
        peopleSseTimerRef.current = window.setTimeout(
          () => {
            peopleSseTimerRef.current = null;
            void loadPeople(true);
          },
          isMlBatch ? 15_000 : 1_500
        );
      },
      [SseEventType.TAG_UPDATED]: (data: unknown) => {
        if (!isForActiveSpace(data) || !tagsRequestedRef.current) return;
        const isMlBatch = (data as { source?: string })?.source === "ml";
        if (isMlBatch && tagsSseTimerRef.current !== null) return;
        if (tagsSseTimerRef.current !== null) window.clearTimeout(tagsSseTimerRef.current);
        tagsSseTimerRef.current = window.setTimeout(
          () => {
            tagsSseTimerRef.current = null;
            void loadTags(true);
          },
          isMlBatch ? 15_000 : 1_500
        );
      },
      [SseEventType.SCAN_COMPLETED]: (data: unknown) => {
        if (!isForActiveSpace(data)) return;
        if (scanSseTimerRef.current !== null) window.clearTimeout(scanSseTimerRef.current);
        scanSseTimerRef.current = window.setTimeout(() => {
          scanSseTimerRef.current = null;
          void loadHighlights(true);
          void loadMoments();
          void loadDuplicates();
          void loadPeople(true);
          void loadPlaces();
          if (gearRequestedRef.current) void loadGear(true);
          if (tagsRequestedRef.current) void loadTags(true);
        }, 1_500);
      },
    },
  });

  const visibleTopics = (highlights?.topics || []).filter(
    (t) => t.id !== MediaTopic.VIDEOS && t.count > 0
  );
  const pendingPlacesCount = highlights?.geotaggedPendingPlacesCount ?? 0;
  const topPeople = people?.topPeople ?? [];
  const unassignedFacesCount = people?.unassignedFacesCount ?? 0;

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-10 max-w-7xl mx-auto">
      {/* Explore Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-content-primary">
          Explore
        </h1>
        <p className="text-xs sm:text-sm text-content-muted mt-1">
          Discover your library by people, curated topics, camera gear, and tags
        </p>
      </div>

      <div className="space-y-10">
        {/* Zone 1: Quick Access Highlights */}
        {highlightsLoading && !highlights ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
        ) : highlights ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Favorites Card */}
            <Card
              onClick={() => navigate("/explore/curated?type=favorite")}
              className="relative overflow-hidden p-5 flex items-center justify-between cursor-pointer group hover:border-border-hover transition-all"
            >
              {highlights.favoriteCoverId && (
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-3/5 overflow-hidden"
                  style={{
                    maskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                  }}
                >
                  <img
                    src={api.photos.getThumbnailUrl(highlights.favoriteCoverId, "medium")}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover scale-105 group-hover:scale-110 transition-transform duration-500"
                  />
                </div>
              )}
              <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                <div className="h-12 w-12 shrink-0 rounded-2xl bg-danger-subtle border border-danger-border flex items-center justify-center text-danger group-hover:scale-105 transition-transform backdrop-blur-xs">
                  <Heart className="h-6 w-6 fill-current" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-content-primary text-base">
                    Favorites
                  </h3>
                  <p className="text-xs text-content-muted">
                    {highlights.totalFavorites} starred memories
                  </p>
                </div>
              </div>
              <ChevronRight className="relative z-10 h-5 w-5 shrink-0 text-content-subtle group-hover:text-content-primary transition-colors" />
            </Card>

            {/* 5-Star Photos Card */}
            <Card
              onClick={() => navigate("/explore/curated?type=rating&value=5")}
              className="relative overflow-hidden p-5 flex items-center justify-between cursor-pointer group hover:border-border-hover transition-all"
            >
              {highlights.topRatedCoverId && (
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-3/5 overflow-hidden"
                  style={{
                    maskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                  }}
                >
                  <img
                    src={api.photos.getThumbnailUrl(highlights.topRatedCoverId, "medium")}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover scale-105 group-hover:scale-110 transition-transform duration-500"
                  />
                </div>
              )}
              <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                <div className="h-12 w-12 shrink-0 rounded-2xl bg-warning-subtle border border-warning-border flex items-center justify-center text-warning group-hover:scale-105 transition-transform backdrop-blur-xs">
                  <Star className="h-6 w-6 fill-current" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-content-primary text-base">
                    Top Rated (5 Stars)
                  </h3>
                  <p className="text-xs text-content-muted">
                    {highlights.ratingDistribution.find((r) => r.rating === 5)?.count || 0}{" "}
                    master shots
                  </p>
                </div>
              </div>
              <ChevronRight className="relative z-10 h-5 w-5 shrink-0 text-content-subtle group-hover:text-content-primary transition-colors" />
            </Card>

            {/* Videos Card */}
            <Card
              onClick={() => navigate("/explore/curated?type=topic&value=videos")}
              className="relative overflow-hidden p-5 flex items-center justify-between cursor-pointer group hover:border-border-hover transition-all"
            >
              {highlights.videoCoverId && (
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-3/5 overflow-hidden"
                  style={{
                    maskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                    WebkitMaskImage:
                      "linear-gradient(to left, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.16) 55%, transparent 100%)",
                  }}
                >
                  <img
                    src={api.photos.getThumbnailUrl(highlights.videoCoverId, "medium")}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover scale-105 group-hover:scale-110 transition-transform duration-500"
                  />
                </div>
              )}
              <div className="relative z-10 flex items-center gap-3.5 min-w-0">
                <div className="h-12 w-12 shrink-0 rounded-2xl bg-accent-subtle border border-accent-border flex items-center justify-center text-accent group-hover:scale-105 transition-transform backdrop-blur-xs">
                  <Play className="h-6 w-6 fill-current" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-content-primary text-base">
                    Motion & Videos
                  </h3>
                  <p className="text-xs text-content-muted">
                    {highlights.totalVideos} video recordings
                  </p>
                </div>
              </div>
              <ChevronRight className="relative z-10 h-5 w-5 shrink-0 text-content-subtle group-hover:text-content-primary transition-colors" />
            </Card>
          </div>
        ) : null}

        {/* Zone 2: Moments Carousel (Justified Single-Row Slider) */}
        <MomentsCarouselSection
          moments={moments}
          onDismiss={handleDismissMoment}
        />

        {/* Duplicate Finder & Storage Cleanup Banner */}
        <Card
          onClick={() => navigate("/explore/duplicates")}
          className="p-4 sm:p-5 flex items-center justify-between gap-4 cursor-pointer group hover:border-accent transition-all"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-11 w-11 shrink-0 rounded-2xl bg-accent-subtle border border-accent-border flex items-center justify-center text-accent group-hover:scale-105 transition-transform">
              <CopyCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-content-primary group-hover:text-accent transition-colors">
                Duplicate Finder & Storage Cleanup
              </h3>
              <p className="text-xs text-content-muted mt-0.5">
                {duplicates && duplicates.duplicateGroupsCount > 0
                  ? `${duplicates.duplicateGroupsCount} duplicate group(s) detected — review & reclaim ${
                      duplicates.duplicateReclaimableBytes >= 1024 * 1024
                        ? `${(duplicates.duplicateReclaimableBytes / (1024 * 1024)).toFixed(1)} MB`
                        : `${Math.round(duplicates.duplicateReclaimableBytes / 1024)} KB`
                    }`
                  : "Scan and review exact SHA-256 duplicate files across your libraries"}
              </p>
            </div>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-content-subtle group-hover:text-accent transition-colors" />
        </Card>

        {/* Zone 2.5: People & Faces */}
        {peopleLoading && !people ? (
          <section className="space-y-4">
            <Skeleton className="h-5 w-40 rounded-lg" />
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-28 rounded-2xl" />
              ))}
            </div>
          </section>
        ) : topPeople.length > 0 || unassignedFacesCount > 0 ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                <User className="h-4 w-4 text-accent" />
                People & Faces ({people?.totalPeopleCount ?? topPeople.length})
              </h2>

              <div className="flex items-center gap-2">
                {unassignedFacesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void openUnassignedModal()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface hover:border-accent hover:text-accent px-3 py-1 text-xs font-medium text-content-secondary transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-accent" />
                    <span>
                      {unassignedFacesCount} single/unassigned{" "}
                      {unassignedFacesCount === 1 ? "face" : "faces"}
                    </span>
                  </button>
                )}
                {topPeople.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate("/explore/people")}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-subtle cursor-pointer transition-colors"
                  >
                    <span>View all</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {topPeople.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
                {topPeople.map((p) => {
                  const thumb = p.thumbnailMediaId
                    ? api.people.getAvatarUrl(p.id, p.representativeFaceId || p.updatedAt)
                    : null;

                  return (
                    <div
                      key={p.id}
                      onClick={() => navigate(`/explore/people/${p.id}`)}
                      className="p-3 rounded-2xl bg-surface border border-border-default hover:border-accent flex flex-col items-center text-center cursor-pointer group transition-all"
                    >
                      <div className="h-16 w-16 rounded-full bg-elevated border border-border-default overflow-hidden mb-2 relative">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={p.name || "Person"}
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
                        {p.name || "Unnamed"}
                      </span>
                      <span className="text-[10px] text-content-muted">
                        {p.mediaCount} {p.mediaCount === 1 ? "photo" : "photos"}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-content-muted">
                Only faces appearing in 2 or more photos form automatic People groups. Click the unassigned faces pill above to name single faces manually.
              </p>
            )}
          </section>
        ) : null}

        {/* Zone 3: Formats & Metadata Topics */}
        {visibleTopics.length > 0 && (() => {
          const iconMap: Record<MediaTopic, React.ReactNode> = {
            [MediaTopic.RAW]: <Camera className="h-5 w-5 text-accent" />,
            [MediaTopic.PANORAMAS]: <MountainSnow className="h-5 w-5 text-accent" />,
            [MediaTopic.SPHERE_360]: <Compass className="h-5 w-5 text-accent" />,
            [MediaTopic.VERTICAL]: <Maximize2 className="h-5 w-5 text-accent" />,
            [MediaTopic.PORTRAITS]: <Maximize2 className="h-5 w-5 text-accent" />,
            [MediaTopic.GEOTAGGED]: <MapPin className="h-5 w-5 text-accent" />,
            [MediaTopic.LONG_EXPOSURE]: <Timer className="h-5 w-5 text-accent" />,
            [MediaTopic.NIGHT]: <Moon className="h-5 w-5 text-accent" />,
            [MediaTopic.VIDEOS]: <Play className="h-5 w-5 text-accent" />,
          };

          return (
            <section className="space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-accent" />
                Formats & Metadata Topics
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {visibleTopics.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => navigate(`/explore/curated?type=topic&value=${t.id}`)}
                    className="p-4 rounded-2xl bg-surface border border-border-default hover:border-accent cursor-pointer group transition-all flex items-start gap-3.5"
                  >
                    <div className="p-2.5 rounded-xl bg-accent-subtle border border-accent-border shrink-0">
                      {iconMap[t.id] || <ImageIcon className="h-5 w-5 text-accent" />}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-content-primary group-hover:text-accent transition-colors">
                        {t.title}
                      </h4>
                      <p className="text-[11px] text-content-muted line-clamp-1 mt-0.5">
                        {t.description}
                      </p>
                      <span className="inline-block text-xs font-mono font-medium text-accent mt-2">
                        {t.count} items
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })()}

        {/* Zone 3.5: Places (Offline Reverse Geocoding) */}
        {(places.length > 0 || pendingPlacesCount > 0) && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                <MapPin className="h-4 w-4 text-accent" />
                Places ({totalPlacesCount || places.length})
              </h2>

              <div className="flex items-center gap-2">
                {pendingPlacesCount > 0 && (
                  <button
                    type="button"
                    disabled={indexingPlaces}
                    onClick={async () => {
                      setIndexingPlaces(true);
                      try {
                        const res = await api.explore.backfillPlaces();
                        toastSuccess(
                          res.updatedCount > 0
                            ? `Indexed places for ${res.updatedCount} item(s)`
                            : "No new place names resolved"
                        );
                        await Promise.all([loadHighlights(true), loadPlaces()]);
                      } catch {
                        toastError("Failed to index places");
                      } finally {
                        setIndexingPlaces(false);
                      }
                    }}
                    className="rounded-full border border-accent-border bg-accent-subtle px-3 py-1 text-xs font-medium text-accent hover:bg-accent/25 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {indexingPlaces
                      ? "Indexing places..."
                      : `Index ${pendingPlacesCount} geotagged item(s)`}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => navigate("/map")}
                  className="rounded-full border border-border-default bg-surface hover:border-accent px-3 py-1 text-xs font-medium text-content-secondary hover:text-accent transition-colors cursor-pointer"
                >
                  Open Map
                </button>

                {places.length > 0 && (
                  <button
                    type="button"
                    onClick={() => navigate("/explore/places")}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-subtle cursor-pointer transition-colors"
                  >
                    <span>View all</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {places.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {places.map((p) => {
                  const thumb = p.coverMediaId
                    ? api.photos.getThumbnailUrl(p.coverMediaId, "small")
                    : null;
                  return (
                    <div
                      key={`${p.country}-${p.state || ""}-${p.city}`}
                      onClick={() => {
                        const params = new URLSearchParams({
                          type: "place",
                          city: p.city,
                          country: p.country,
                        });
                        if (p.state) params.set("state", p.state);
                        navigate(`/explore/curated?${params.toString()}`);
                      }}
                      className="group overflow-hidden rounded-2xl border border-border-default bg-surface hover:border-accent transition-all cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-4/3 w-full overflow-hidden bg-elevated">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={p.label}
                            loading="lazy"
                            className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-content-subtle">
                            <MapPin className="h-6 w-6" />
                          </div>
                        )}
                        <span className="absolute right-2 top-2 rounded-full bg-overlay px-2 py-0.5 text-[10px] font-mono font-semibold text-content-primary backdrop-blur-xs">
                          {p.count}
                        </span>
                      </div>
                      <div className="p-2.5 min-w-0">
                        <div className="text-xs font-semibold text-content-primary truncate group-hover:text-accent transition-colors">
                          {p.city}
                        </div>
                        <div className="text-[11px] text-content-muted truncate">
                          {p.state && p.state !== p.city
                            ? `${p.state}, ${p.country}`
                            : p.country}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Zone 4: Equipment & Gear Lab (lazy-loaded near viewport) */}
        <div ref={gearSentinelRef}>
          <section className="space-y-5">
            <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
              <Camera className="h-4 w-4 text-accent" />
              Equipment & Gear Lab
            </h2>

            {!gear && gearLoading ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Skeleton className="h-24 rounded-2xl" />
                <Skeleton className="h-24 rounded-2xl" />
              </div>
            ) : gear ? (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Camera Bodies */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-content-secondary flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Camera className="h-3.5 w-3.5 text-accent" />
                        Camera Bodies (EXIF)
                      </span>
                      <span className="text-content-muted">
                        {gear.cameras.length} models
                      </span>
                    </h3>

                    {gear.cameras.length === 0 ? (
                      <div className="p-4 rounded-xl bg-surface/50 border border-border-subtle text-xs text-content-muted text-center">
                        No camera EXIF data detected in your library.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {gear.cameras.map((c) => (
                          <div
                            key={c.camera}
                            onClick={() =>
                              navigate(
                                `/explore/curated?type=camera&value=${encodeURIComponent(c.camera)}`
                              )
                            }
                            className="p-3.5 rounded-xl bg-surface border border-border-default hover:border-accent transition-all cursor-pointer group flex items-center justify-between"
                          >
                            <div className="min-w-0 pr-2">
                              <h4 className="text-xs font-semibold text-content-primary truncate group-hover:text-accent transition-colors">
                                {c.camera}
                              </h4>
                              <p className="text-[10px] text-content-muted mt-0.5">
                                {c.count} {c.count === 1 ? "photo" : "photos"}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 text-content-subtle group-hover:text-accent transition-colors shrink-0" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Lenses */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-semibold text-content-secondary flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Aperture className="h-3.5 w-3.5 text-accent" />
                        Lenses & Optics (EXIF)
                      </span>
                      <span className="text-content-muted">
                        {gear.lenses.length} lenses
                      </span>
                    </h3>

                    {gear.lenses.length === 0 ? (
                      <div className="p-4 rounded-xl bg-surface/50 border border-border-subtle text-xs text-content-muted text-center">
                        No lens EXIF data detected in your library.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {gear.lenses.map((l) => (
                          <div
                            key={l.lens}
                            onClick={() =>
                              navigate(
                                `/explore/curated?type=lens&value=${encodeURIComponent(l.lens)}`
                              )
                            }
                            className="p-3.5 rounded-xl bg-surface border border-border-default hover:border-accent transition-all cursor-pointer group flex items-center justify-between"
                          >
                            <div className="min-w-0 pr-2">
                              <h4 className="text-xs font-semibold text-content-primary truncate group-hover:text-accent transition-colors">
                                {l.lens}
                              </h4>
                              <p className="text-[10px] text-content-muted mt-0.5">
                                {l.count} {l.count === 1 ? "photo" : "photos"}
                              </p>
                            </div>
                            <ChevronRight className="h-4 w-4 text-content-subtle group-hover:text-accent transition-colors shrink-0" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Gear Insights: Focal Lengths, Apertures & ISOs */}
                {(gear.focalLengths.length > 0 ||
                  gear.apertures.length > 0 ||
                  gear.isos.length > 0) && (
                  <div className="p-4 rounded-2xl bg-surface border border-border-subtle grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
                    {gear.focalLengths.length > 0 && (
                      <div>
                        <span className="font-semibold text-content-secondary block mb-2">
                          Top Used Focal Lengths
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {gear.focalLengths.map((f) => {
                            const rawVal = f.range.replace(/mm$/i, "").trim();
                            return (
                              <button
                                key={f.range}
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/explore/curated?type=focal&value=${encodeURIComponent(rawVal)}`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-canvas border border-border-default hover:border-accent hover:bg-surface-hover font-mono text-[11px] text-content-primary transition-colors cursor-pointer"
                              >
                                {f.range}: <strong className="text-accent">{f.count}</strong>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {gear.apertures.length > 0 && (
                      <div>
                        <span className="font-semibold text-content-secondary block mb-2">
                          Top Apertures (f-stop)
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {gear.apertures.map((a) => {
                            const rawVal = a.aperture.replace(/^f\//i, "").trim();
                            return (
                              <button
                                key={a.aperture}
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/explore/curated?type=aperture&value=${encodeURIComponent(rawVal)}`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-canvas border border-border-default hover:border-accent hover:bg-surface-hover font-mono text-[11px] text-content-primary transition-colors cursor-pointer"
                              >
                                {a.aperture}: <strong className="text-accent">{a.count}</strong>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {gear.isos.length > 0 && (
                      <div>
                        <span className="font-semibold text-content-secondary block mb-2">
                          Top ISO Sensitivity Levels
                        </span>
                        <div className="flex flex-wrap gap-2">
                          {gear.isos.map((iso) => {
                            const rawVal = iso.range.replace(/^ISO\s+/i, "").trim();
                            return (
                              <button
                                key={iso.range}
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/explore/curated?type=iso&value=${encodeURIComponent(rawVal)}`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-canvas border border-border-default hover:border-accent hover:bg-surface-hover font-mono text-[11px] text-content-primary transition-colors cursor-pointer"
                              >
                                {iso.range}: <strong className="text-accent">{iso.count}</strong>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Skeleton className="h-24 rounded-2xl" />
                <Skeleton className="h-24 rounded-2xl" />
              </div>
            )}
          </section>
        </div>

        {/* Zone 5: Tags Collection (lazy-loaded near viewport) */}
        <div ref={tagsSentinelRef}>
          {!tagsLoaded && tagsLoading ? (
            <section className="space-y-4">
              <Skeleton className="h-5 w-44 rounded-lg" />
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 12 }).map((_, i) => (
                  <Skeleton key={i} className="h-8 w-24 rounded-full" />
                ))}
              </div>
            </section>
          ) : topTags.length > 0 ? (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
                  <TagIcon className="h-4 w-4 text-accent" />
                  Tags Collection ({totalTagsCount || topTags.length})
                </h2>

                <button
                  type="button"
                  onClick={() => navigate("/explore/tags")}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-accent hover:bg-accent-subtle cursor-pointer transition-colors"
                >
                  <span>View all</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {topTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      navigate(
                        `/explore/curated?type=tag&id=${t.id}&name=${encodeURIComponent(t.name)}`
                      )
                    }
                    className="px-3.5 py-1.5 rounded-full bg-surface border border-border-default hover:border-accent hover:text-accent text-xs font-medium text-content-secondary transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <span>#{t.name}</span>
                    <span className="text-[10px] text-content-subtle bg-canvas px-1.5 py-0.2 rounded-full">
                      {t.mediaCount}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : !tagsLoaded ? (
            <div className="h-12" />
          ) : null}
        </div>

        {/* Zone 6: Star Rating Explorer */}
        {highlights && (
          <section className="space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-content-subtle flex items-center gap-2">
              <Star className="h-4 w-4 text-warning" />
              Rating Explorer
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[5, 4, 3, 2, 1].map((stars) => {
                const count =
                  highlights.ratingDistribution.find((r) => r.rating === stars)?.count || 0;

                return (
                  <button
                    key={stars}
                    type="button"
                    onClick={() => navigate(`/explore/curated?type=rating&value=${stars}`)}
                    className="p-4 rounded-2xl bg-surface border border-border-default hover:border-border-hover flex flex-col items-center justify-center text-center transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-0.5 text-warning mb-1">
                      {Array.from({ length: stars }).map((_, i) => (
                        <Star key={i} className="h-3.5 w-3.5 fill-current" />
                      ))}
                    </div>
                    <span className="text-base font-bold text-content-primary group-hover:text-accent transition-colors">
                      {count}
                    </span>
                    <span className="text-[11px] text-content-muted">
                      {stars} {stars === 1 ? "Star" : "Stars"}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Unassigned Single Faces Modal */}
      <Modal
        isOpen={unassignedModalOpen}
        onClose={() => {
          if (!assigningFace) setUnassignedModalOpen(false);
        }}
        title="Unassigned Single Faces"
        description="Faces that appeared only once (or didn't match an existing cluster yet). Select a face to assign it to a Person or dismiss false detections."
        maxWidth="2xl"
      >
        {loadingUnassigned ? (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-3 py-4">
            {Array.from({ length: 12 }).map((_, idx) => (
              <Skeleton key={idx} className="aspect-square rounded-2xl" />
            ))}
          </div>
        ) : unassignedFaces.length === 0 ? (
          <div className="py-8 text-center text-xs text-content-muted">
            All detected faces in this Space are assigned.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5 max-h-64 overflow-y-auto p-0.5">
              {unassignedFaces.map((face) => {
                const isSelected = selectedFace?.id === face.id;
                return (
                  <button
                    key={face.id}
                    type="button"
                    onClick={() => setSelectedFace(face)}
                    title={face.filename}
                    className={`relative aspect-square rounded-2xl overflow-hidden border transition-all cursor-pointer bg-surface ${
                      isSelected
                        ? "border-accent ring-2 ring-accent/40"
                        : "border-border-subtle hover:border-border-hover"
                    }`}
                  >
                    <img
                      src={api.people.getFaceCropUrl(face.id)}
                      alt={face.filename}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
            {unassignedHasMore && (
              <div className="flex justify-center">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  isLoading={loadingMoreUnassigned}
                  onClick={() => void loadUnassignedFacesPage(unassignedPage + 1, true)}
                >
                  Load more faces
                </Button>
              </div>
            )}

            {selectedFace && (
              <div className="rounded-2xl border border-border-default bg-surface p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={api.people.getFaceCropUrl(selectedFace.id)}
                      alt={selectedFace.filename}
                      className="h-12 w-12 rounded-xl object-cover border border-border-subtle shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-content-primary truncate">
                        {selectedFace.filename}
                      </p>
                      <p className="text-[11px] text-content-muted">
                        {selectedFace.confidence !== null
                          ? `Confidence ${(selectedFace.confidence * 100).toFixed(0)}%`
                          : "Detected face"}
                      </p>
                    </div>
                  </div>

                  {canEditPeople && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={assigningFace}
                      onClick={() => void handleRemoveUnassignedFace(selectedFace.id)}
                      className="text-content-muted hover:text-danger shrink-0"
                      title="Dismiss / remove this face detection"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Dismiss</span>
                    </Button>
                  )}
                </div>

                {canEditPeople && (
                  <div className="space-y-2.5 pt-1 border-t border-border-subtle">
                    {topPeople.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-medium text-content-muted block">
                          Assign to existing Person:
                        </span>
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                          {topPeople.map((person) => (
                            <button
                              key={person.id}
                              type="button"
                              disabled={assigningFace}
                              onClick={() =>
                                void handleAssignSelectedFace({ personId: person.id })
                              }
                              className="inline-flex items-center gap-1.5 rounded-full border border-border-default bg-canvas hover:border-accent hover:text-accent px-2.5 py-1 text-[11px] font-medium text-content-primary transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <User className="h-3 w-3 text-accent" />
                              <span>{person.name || "Unnamed"}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = newPersonName.trim();
                        if (!trimmed) return;
                        void handleAssignSelectedFace({ newPersonName: trimmed });
                      }}
                      className="flex items-center gap-2"
                    >
                      <div className="flex-1">
                        <Input
                          placeholder="Or create new person name..."
                          value={newPersonName}
                          onChange={(e) => setNewPersonName(e.target.value)}
                          disabled={assigningFace}
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        isLoading={assigningFace}
                        disabled={!newPersonName.trim()}
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        <span>Assign</span>
                      </Button>
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
