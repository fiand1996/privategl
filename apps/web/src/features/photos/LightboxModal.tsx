import {
  EditPhotoResult,
  MediaDeletedSseData,
  MediaItemRecord,
  MediaType,
  MediaUpdatedSseData,
  MlReindexModule,
  PersonRecord,
  PhotoEditSaveMode,
  SpaceMlPreset,
  SpaceRole,
  SseEventType,
  TagRecord,
} from "@repo/contracts";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useMlStatus } from "../../common/hooks/useMlStatus";
import { api } from "../../common/lib/api-client";
import { buildOriginState } from "../../common/lib/navigation";
import { useAssistantDrawer } from "../../context/AssistantDrawerContext";
import { useSpace } from "../../context/SpaceContext";
import { LightboxDetailsDrawer } from "./components/LightboxDetailsDrawer";
import { LightboxMediaStage } from "./components/LightboxMediaStage";
import { LightboxMobileBar } from "./components/LightboxMobileBar";
import { LightboxShortcutsModal } from "./components/LightboxShortcutsModal";
import { LightboxTopBar } from "./components/LightboxTopBar";
import {
  PhotoEditCanvas,
  isEditablePhotoFormat,
} from "./components/PhotoEditCanvas";
import { RegionCropBox } from "./utils/lightboxFormatters";
import {
  executeMlReindex,
  getAvailableMlReindexOptions,
} from "./utils/ml-reindex";

interface LightboxModalProps {
  photo: MediaItemRecord | null;
  allPhotos: MediaItemRecord[];
  onClose: () => void;
  onNavigate?: (photo: MediaItemRecord) => void;
  onPhotoUpdated: (updated: MediaItemRecord) => void;
  onPhotoCreated?: (created: MediaItemRecord) => void;
  onPhotoRemoved?: (removedId: string) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  photo: photoProp,
  allPhotos,
  onClose,
  onNavigate,
  onPhotoUpdated,
  onPhotoCreated,
  onPhotoRemoved,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { openWithMedia } = useAssistantDrawer();
  const navigateWithReturn = useCallback(
    (targetUrl: string) => {
      onClose();
      navigate(targetUrl, {
        state: buildOriginState(location.pathname, location.search),
      });
    },
    [location.pathname, location.search, navigate, onClose],
  );
  const {
    error: toastError,
    success: toastSuccess,
    info: toastInfo,
  } = useToast();
  const { activeSpace } = useSpace();
  const mlStatus = useMlStatus(activeSpace?.id, Boolean(photoProp));
  const primaryMlOnline = Boolean(mlStatus?.enabled && mlStatus?.online);
  const [infoOpen, setInfoOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const prevPhotoIdRef = useRef<string | undefined>(photoProp?.id);

  // Full details state (includes faces & tags fetched cleanly by ID)
  const [detailedPhoto, setDetailedPhoto] = useState<MediaItemRecord | null>(
    photoProp,
  );
  const photo =
    detailedPhoto && photoProp && detailedPhoto.id === photoProp.id
      ? detailedPhoto
      : photoProp;

  const [addingPerson, setAddingPerson] = useState(false);
  const [peopleOptions, setPeopleOptions] = useState<PersonRecord[]>([]);
  const [personNameInput, setPersonNameInput] = useState("");
  const [personBusy, setPersonBusy] = useState(false);

  const [addingTag, setAddingTag] = useState(false);
  const [tagOptions, setTagOptions] = useState<TagRecord[]>([]);
  const [suggestedTags, setSuggestedTags] = useState<TagRecord[]>([]);
  const [tagNameInput, setTagNameInput] = useState("");
  const [tagBusy, setTagBusy] = useState(false);

  // Editable Metadata
  const [title, setTitle] = useState(photo?.title || "");
  const [description, setDescription] = useState(photo?.description || "");
  const lastSyncedMetaRef = useRef<{
    id?: string;
    title: string;
    description: string;
  }>({
    id: photo?.id,
    title: photo?.title || "",
    description: photo?.description || "",
  });
  const titleRef = useRef(title);
  titleRef.current = title;
  const descriptionRef = useRef(description);
  descriptionRef.current = description;
  const photoPropRef = useRef(photoProp);
  photoPropRef.current = photoProp;
  const onPhotoUpdatedRef = useRef(onPhotoUpdated);
  onPhotoUpdatedRef.current = onPhotoUpdated;

  const [editingDate, setEditingDate] = useState(false);
  const [dateInput, setDateInput] = useState("");
  const [savingDate, setSavingDate] = useState(false);
  const [isSavingMeta, setIsSavingMeta] = useState(false);
  const [isActionBusy, setIsActionBusy] = useState(false);
  const [confirmPermanentDelete, setConfirmPermanentDelete] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [slideshowPlaying, setSlideshowPlaying] = useState(false);
  const [slideshowIntervalSec, setSlideshowIntervalSec] = useState<number>(5);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileRateOpen, setMobileRateOpen] = useState(false);
  const [mlMenuOpen, setMlMenuOpen] = useState(false);
  const [regionMode, setRegionMode] = useState(false);
  const [regionBox, setRegionBox] = useState<RegionCropBox | null>(null);
  const [view360Override, setView360Override] = useState<boolean | null>(null);
  const [markingSphere360, setMarkingSphere360] = useState(false);
  const [videoPreparing, setVideoPreparing] = useState(
    photoProp?.mediaType === MediaType.VIDEO,
  );

  const photoId = photoProp?.id;
  const photoTitle = photo?.title || "";
  const photoDesc = photo?.description || "";

  const applyFetchedDetail = useCallback((full: MediaItemRecord) => {
    setDetailedPhoto(full);
    const currentProp = photoPropRef.current;
    if (
      currentProp &&
      currentProp.id === full.id &&
      (currentProp.title !== full.title ||
        currentProp.description !== full.description ||
        currentProp.rating !== full.rating ||
        currentProp.isFavorite !== full.isFavorite ||
        currentProp.isArchived !== full.isArchived ||
        currentProp.trashedAt !== full.trashedAt ||
        currentProp.isSphere360 !== full.isSphere360 ||
        currentProp.takenAt !== full.takenAt ||
        currentProp.updatedAt !== full.updatedAt)
    ) {
      onPhotoUpdatedRef.current(full);
    }
  }, []);

  useEffect(() => {
    if (prevPhotoIdRef.current !== photoId) {
      prevPhotoIdRef.current = photoId;
      setZoomLevel(1);
      setPanOffset({ x: 0, y: 0 });
      setVideoPreparing(photoProp?.mediaType === MediaType.VIDEO);
      setAddingPerson(false);
      setPersonNameInput("");
      setAddingTag(false);
      setTagNameInput("");
      setEditingDate(false);
      setIsEditing(false);
      setMobileRateOpen(false);
      setMlMenuOpen(false);
      setRegionMode(false);
      setRegionBox(null);
      setView360Override(null);
      setDetailedPhoto(photoProp);
      const nextTitle = photoProp?.title || "";
      const nextDesc = photoProp?.description || "";
      lastSyncedMetaRef.current = {
        id: photoId,
        title: nextTitle,
        description: nextDesc,
      };
      setTitle(nextTitle);
      setDescription(nextDesc);
      return;
    }

    if (!photoProp) {
      setDetailedPhoto(null);
      return;
    }

    setDetailedPhoto((prev) =>
      prev && prev.id === photoProp.id
        ? {
            ...prev,
            ...photoProp,
            faces: photoProp.faces ?? prev.faces,
            tags: photoProp.tags ?? prev.tags,
            ocrText: photoProp.ocrText ?? prev.ocrText,
          }
        : photoProp,
    );
  }, [photoId, photoProp]);

  useEffect(() => {
    if (!photoId) return;
    let cancelled = false;
    api.photos
      .getById(photoId)
      .then((full) => {
        if (!cancelled) applyFetchedDetail(full);
      })
      .catch(() => {
        // fallback cleanly to lightweight timeline item
      });

    return () => {
      cancelled = true;
    };
  }, [photoId, applyFetchedDetail]);

  useEffect(() => {
    if (!addingPerson) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api.people
        .list({
          includeHidden: false,
          limit: 30,
          search: personNameInput.trim() || undefined,
        })
        .then((res) => {
          if (!cancelled) setPeopleOptions(res.items);
        })
        .catch(() => {});
    }, personNameInput.trim() ? 180 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [addingPerson, personNameInput]);

  useEffect(() => {
    if (!addingTag || !photoId) {
      setSuggestedTags([]);
      return;
    }
    let cancelled = false;
    setSuggestedTags([]);
    api.tags
      .getSuggestionsForMedia(photoId, 12)
      .then((res) => {
        if (!cancelled) {
          setSuggestedTags(res.items.map((entry) => entry.tag));
        }
      })
      .catch(() => {
        if (!cancelled) setSuggestedTags([]);
      });
    return () => {
      cancelled = true;
    };
  }, [addingTag, photoId]);

  useEffect(() => {
    if (!addingTag) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api.tags
        .list({
          limit: 30,
          search: tagNameInput.trim() || undefined,
        })
        .then((res) => {
          if (!cancelled) setTagOptions(res.items);
        })
        .catch(() => {});
    }, tagNameInput.trim() ? 180 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [addingTag, tagNameInput]);

  useEffect(() => {
    if (!photoId) return;
    if (lastSyncedMetaRef.current.id !== photoId) {
      lastSyncedMetaRef.current = {
        id: photoId,
        title: photoTitle,
        description: photoDesc,
      };
      setTitle(photoTitle);
      setDescription(photoDesc);
      return;
    }

    if (
      photoTitle === lastSyncedMetaRef.current.title &&
      photoDesc === lastSyncedMetaRef.current.description
    ) {
      return;
    }

    if (titleRef.current === lastSyncedMetaRef.current.title) {
      setTitle(photoTitle);
    }
    if (descriptionRef.current === lastSyncedMetaRef.current.description) {
      setDescription(photoDesc);
    }
    lastSyncedMetaRef.current = {
      id: photoId,
      title: photoTitle,
      description: photoDesc,
    };
  }, [photoId, photoTitle, photoDesc]);

  const currentIndex = photo
    ? allPhotos.findIndex((p) => p.id === photo.id)
    : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < allPhotos.length - 1;

  const navigateTo = useCallback(
    (index: number) => {
      if (index >= 0 && index < allPhotos.length) {
        const next = allPhotos[index];
        if (next) {
          if (onNavigate) onNavigate(next);
          else onPhotoUpdated(next);
        }
      }
    },
    [allPhotos, onNavigate, onPhotoUpdated],
  );

  const advanceAfterRemoval = useCallback(
    (removedId: string) => {
      onPhotoRemoved?.(removedId);
      const remaining = allPhotos.filter((p) => p.id !== removedId);
      if (remaining.length === 0) {
        onClose();
        return;
      }
      const nextIndex = Math.min(currentIndex, remaining.length - 1);
      const nextItem = remaining[Math.max(0, nextIndex)];
      if (nextItem && onNavigate) {
        onNavigate(nextItem);
      } else {
        onClose();
      }
    },
    [allPhotos, currentIndex, onClose, onNavigate, onPhotoRemoved],
  );

  const sseRefreshTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (sseRefreshTimerRef.current !== null) {
        window.clearTimeout(sseRefreshTimerRef.current);
      }
    };
  }, []);

  useSSE({
    enabled: Boolean(photoId),
    onEvent: {
      [SseEventType.MEDIA_UPDATED]: (raw: unknown) => {
        if (!photoId) return;
        const data = (raw ?? {}) as MediaUpdatedSseData;
        if (data.spaceId && activeSpace?.id && data.spaceId !== activeSpace.id) {
          return;
        }
        const targetIds = data.mediaIds ?? (data.id ? [data.id] : []);
        if (targetIds.length > 0 && !targetIds.includes(photoId)) {
          return;
        }
        if (sseRefreshTimerRef.current !== null) {
          window.clearTimeout(sseRefreshTimerRef.current);
        }
        sseRefreshTimerRef.current = window.setTimeout(() => {
          sseRefreshTimerRef.current = null;
          api.photos
            .getById(photoId)
            .then((full) => {
              if (prevPhotoIdRef.current === full.id) {
                applyFetchedDetail(full);
              }
            })
            .catch(() => {});
        }, 150);
      },
      [SseEventType.MEDIA_DELETED]: (raw: unknown) => {
        if (!photoId) return;
        const data = (raw ?? {}) as MediaDeletedSseData;
        if (data.spaceId && activeSpace?.id && data.spaceId !== activeSpace.id) {
          return;
        }
        if (data.mediaIds && !data.mediaIds.includes(photoId)) {
          return;
        }
        advanceAfterRemoval(photoId);
      },
    },
  });

  const handleToggleFavorite = useCallback(async () => {
    if (!photo) return;
    try {
      const updated = await api.photos.update(photo.id, {
        isFavorite: !photo.isFavorite,
      });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      toastInfo(
        updated.isFavorite ? "Added to favorites" : "Removed from favorites",
      );
    } catch {
      toastError("Failed to toggle favorite");
    }
  }, [photo, onPhotoUpdated, toastError, toastInfo]);

  const handleSetRating = useCallback(
    async (stars: number) => {
      if (!photo) return;
      try {
        const newRating = photo.rating === stars ? 0 : stars;
        const updated = await api.photos.update(photo.id, {
          rating: newRating,
        });
        setDetailedPhoto(updated);
        onPhotoUpdated(updated);
        toastInfo(
          newRating > 0
            ? `Rated ${newRating} star${newRating > 1 ? "s" : ""}`
            : "Rating cleared",
        );
      } catch {
        toastError("Failed to update rating");
      }
    },
    [photo, onPhotoUpdated, toastError, toastInfo],
  );

  const handleToggleArchive = useCallback(async () => {
    if (!photo || photo.trashedAt || isActionBusy) return;
    setIsActionBusy(true);
    try {
      const nextArchived = !photo.isArchived;
      const updated = await api.photos.update(photo.id, {
        isArchived: nextArchived,
      });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      toastSuccess(nextArchived ? "Moved to Archive" : "Restored from Archive");
      if (onPhotoRemoved) {
        advanceAfterRemoval(photo.id);
      }
    } catch {
      toastError("Failed to update archive state");
    } finally {
      setIsActionBusy(false);
    }
  }, [
    photo,
    isActionBusy,
    onPhotoUpdated,
    toastSuccess,
    onPhotoRemoved,
    advanceAfterRemoval,
    toastError,
  ]);

  const handleMoveToTrash = useCallback(async () => {
    if (!photo || photo.trashedAt || isActionBusy) return;
    setIsActionBusy(true);
    try {
      const updated = await api.photos.update(photo.id, { isTrashed: true });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      toastSuccess("Moved to Trash");
      if (onPhotoRemoved) {
        advanceAfterRemoval(photo.id);
      }
    } catch {
      toastError("Failed to move item to Trash");
    } finally {
      setIsActionBusy(false);
    }
  }, [
    photo,
    isActionBusy,
    onPhotoUpdated,
    toastSuccess,
    onPhotoRemoved,
    advanceAfterRemoval,
    toastError,
  ]);

  const handleRestoreFromTrash = useCallback(async () => {
    if (!photo || !photo.trashedAt || isActionBusy) return;
    setIsActionBusy(true);
    try {
      const updated = await api.photos.update(photo.id, { isTrashed: false });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      toastSuccess(
        updated.isArchived ? "Restored to Archive" : "Restored to Photos",
      );
      if (onPhotoRemoved) {
        advanceAfterRemoval(photo.id);
      }
    } catch {
      toastError("Failed to restore item");
    } finally {
      setIsActionBusy(false);
    }
  }, [
    photo,
    isActionBusy,
    onPhotoUpdated,
    toastSuccess,
    onPhotoRemoved,
    advanceAfterRemoval,
    toastError,
  ]);

  const handlePermanentDelete = async () => {
    if (!photo || isActionBusy) return;
    setIsActionBusy(true);
    try {
      await api.photos.permanentlyDelete([photo.id]);
      setConfirmPermanentDelete(false);
      toastSuccess("File permanently deleted from disk");
      advanceAfterRemoval(photo.id);
    } catch {
      toastError("Failed to delete file permanently");
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleSaveMetadata = async () => {
    if (!photo) return;
    setIsSavingMeta(true);
    try {
      const updated = await api.photos.update(photo.id, {
        title: title.trim() || undefined,
        description: description.trim() || undefined,
      });
      setDetailedPhoto(updated);
      lastSyncedMetaRef.current = {
        id: updated.id,
        title: updated.title || "",
        description: updated.description || "",
      };
      onPhotoUpdated(updated);
      toastSuccess("Metadata saved successfully");
    } catch {
      toastError("Failed to save metadata");
    } finally {
      setIsSavingMeta(false);
    }
  };

  const refreshDetailedPhoto = async (targetId: string) => {
    const full = await api.photos.getById(targetId);
    setDetailedPhoto(full);
    onPhotoUpdated(full);
  };

  const handleAssignPerson = async (
    payload: { personId?: string; newPersonName?: string },
  ) => {
    if (!photo || personBusy) return;
    setPersonBusy(true);
    try {
      await api.people.assignFace(photo.id, payload);
      await refreshDetailedPhoto(photo.id);
      setPersonNameInput("");
      setAddingPerson(false);
      toastSuccess("Person tagged to photo");
    } catch {
      toastError("Failed to tag person");
    } finally {
      setPersonBusy(false);
    }
  };

  const handleUnassignFace = async (faceId: string) => {
    if (!photo || personBusy) return;
    setPersonBusy(true);
    try {
      await api.people.unassignFace(faceId);
      await refreshDetailedPhoto(photo.id);
      toastSuccess("Marked as not this person — clustering will remember");
    } catch {
      toastError("Failed to unassign face");
    } finally {
      setPersonBusy(false);
    }
  };

  const handleRemoveFace = async (faceId: string) => {
    if (!photo || personBusy) return;
    setPersonBusy(true);
    try {
      await api.people.removeFace(faceId);
      await refreshDetailedPhoto(photo.id);
      toastSuccess("Removed person tag from photo");
    } catch {
      toastError("Failed to remove person tag");
    } finally {
      setPersonBusy(false);
    }
  };

  const handleSaveCaptureDate = async () => {
    if (!photo || savingDate) return;
    const parsed = new Date(dateInput);
    if (!dateInput || Number.isNaN(parsed.getTime())) {
      toastError("Please enter a valid date and time");
      return;
    }
    setSavingDate(true);
    try {
      const updated = await api.photos.update(photo.id, {
        takenAt: parsed.toISOString(),
      });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      setEditingDate(false);
      toastSuccess("Capture date updated");
    } catch {
      toastError("Failed to update capture date");
    } finally {
      setSavingDate(false);
    }
  };

  const handleAssignTag = async (payload: { tagId?: string; newTagName?: string }) => {
    if (!photo || tagBusy) return;
    setTagBusy(true);
    try {
      let targetTagId = payload.tagId;
      if (!targetTagId && payload.newTagName) {
        const trimmed = payload.newTagName.trim();
        const existing = tagOptions.find(
          (t) => t.name.toLowerCase() === trimmed.toLowerCase(),
        );
        if (existing) {
          targetTagId = existing.id;
        } else {
          try {
            const created = await api.tags.create({ name: trimmed });
            setTagOptions((prev) => [created, ...prev]);
            targetTagId = created.id;
          } catch {
            const refreshed = await api.tags.list({ limit: 30, search: trimmed });
            setTagOptions(refreshed.items);
            targetTagId = refreshed.items.find(
              (t) => t.name.toLowerCase() === trimmed.toLowerCase(),
            )?.id;
          }
        }
      }

      if (!targetTagId) {
        toastError("Failed to resolve tag");
        return;
      }

      const currentIds = (detailedPhoto?.tags || []).map((t) => t.id);
      if (currentIds.includes(targetTagId)) {
        setTagNameInput("");
        setAddingTag(false);
        return;
      }

      const updated = await api.photos.update(photo.id, {
        tagIds: [...currentIds, targetTagId],
      });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      setTagNameInput("");
      setAddingTag(false);
      toastSuccess("Tag added to photo");
    } catch {
      toastError("Failed to add tag");
    } finally {
      setTagBusy(false);
    }
  };

  const handleRemoveTag = async (tagId: string) => {
    if (!photo || tagBusy) return;
    setTagBusy(true);
    try {
      const nextIds = (detailedPhoto?.tags || [])
        .map((t) => t.id)
        .filter((id) => id !== tagId);
      const updated = await api.photos.update(photo.id, { tagIds: nextIds });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      toastSuccess("Removed tag from photo");
    } catch {
      toastError("Failed to remove tag");
    } finally {
      setTagBusy(false);
    }
  };

  const advanceSlideshow = useCallback(() => {
    if (allPhotos.length <= 1) return;
    const nextIndex =
      currentIndex >= 0 && currentIndex < allPhotos.length - 1
        ? currentIndex + 1
        : 0;
    navigateTo(nextIndex);
  }, [allPhotos.length, currentIndex, navigateTo]);

  useEffect(() => {
    if (!photo || allPhotos.length <= 1 || isEditing) {
      setSlideshowPlaying(false);
    }
  }, [photo, allPhotos.length, isEditing]);

  useEffect(() => {
    if (
      !slideshowPlaying ||
      !photo ||
      isEditing ||
      confirmPermanentDelete ||
      shortcutsOpen ||
      allPhotos.length <= 1 ||
      photo.mediaType === MediaType.VIDEO
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      advanceSlideshow();
    }, slideshowIntervalSec * 1000);

    return () => window.clearTimeout(timer);
  }, [
    slideshowPlaying,
    slideshowIntervalSec,
    photo,
    isEditing,
    confirmPermanentDelete,
    shortcutsOpen,
    allPhotos.length,
    advanceSlideshow,
  ]);

  // Keyboard Navigation & Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!photo || confirmPermanentDelete || isEditing) return;

      const activeEl = document.activeElement;
      const tagName = activeEl?.tagName;
      if (
        tagName === "INPUT" ||
        tagName === "TEXTAREA" ||
        tagName === "SELECT" ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable)
      ) {
        if (e.key === "Escape" && shortcutsOpen) {
          e.preventDefault();
          setShortcutsOpen(false);
        }
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        if (shortcutsOpen) {
          setShortcutsOpen(false);
        } else {
          onClose();
        }
        return;
      }

      if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (shortcutsOpen) return;

      if (e.key === "ArrowLeft" && hasPrev) {
        navigateTo(currentIndex - 1);
      } else if (e.key === "ArrowRight" && hasNext) {
        navigateTo(currentIndex + 1);
      } else if (
        (e.key === " " || e.key.toLowerCase() === "s") &&
        !(e.key === " " && photo.mediaType === MediaType.VIDEO) &&
        allPhotos.length > 1
      ) {
        e.preventDefault();
        setSlideshowPlaying((prev) => !prev);
      } else if (e.key.toLowerCase() === "f") {
        void handleToggleFavorite();
      } else if (e.key.toLowerCase() === "a" && !photo.trashedAt) {
        void handleToggleArchive();
      } else if (e.key === "Delete" && !photo.trashedAt) {
        void handleMoveToTrash();
      } else if (e.key.toLowerCase() === "i") {
        setInfoOpen((prev) => !prev);
      } else if (
        e.key.toLowerCase() === "p" &&
        photo.mediaType !== MediaType.VIDEO &&
        (photo.isSphere360 ||
          photo.aspectRatio === null ||
          photo.aspectRatio >= 1.8)
      ) {
        e.preventDefault();
        setRegionMode(false);
        setRegionBox(null);
        setZoomLevel(1);
        setPanOffset({ x: 0, y: 0 });
        setView360Override((prev) => !(prev ?? Boolean(photo.isSphere360)));
      } else if (
        (e.key === "+" || e.key === "=") &&
        photo.mediaType !== MediaType.VIDEO
      ) {
        e.preventDefault();
        setZoomLevel((z) => Math.min(4, Number((z + 0.25).toFixed(2))));
      } else if (e.key === "-" && photo.mediaType !== MediaType.VIDEO) {
        e.preventDefault();
        setZoomLevel((z) => {
          const next = Math.max(0.5, Number((z - 0.25).toFixed(2)));
          if (next <= 1) setPanOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === "0" && photo.mediaType !== MediaType.VIDEO) {
        e.preventDefault();
        setZoomLevel(1);
        setPanOffset({ x: 0, y: 0 });
      } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
        void handleSetRating(parseInt(e.key, 10));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    photo,
    allPhotos.length,
    confirmPermanentDelete,
    isEditing,
    shortcutsOpen,
    currentIndex,
    hasPrev,
    hasNext,
    onClose,
    navigateTo,
    handleToggleFavorite,
    handleToggleArchive,
    handleMoveToTrash,
    handleSetRating,
  ]);

  if (!photo) return null;

  const isVideo = photo.mediaType === MediaType.VIDEO;
  const canEditPhoto =
    !isVideo && !photo.trashedAt && isEditablePhotoFormat(photo.filename);
  const canToggle360 =
    !isVideo &&
    (photo.isSphere360 ||
      photo.aspectRatio === null ||
      photo.aspectRatio >= 1.8);
  const is360Active =
    !isVideo &&
    !isEditing &&
    !regionMode &&
    (view360Override ?? Boolean(photo.isSphere360));
  const canMarkSphere360 =
    !isVideo && !photo.trashedAt && activeSpace?.role !== SpaceRole.VIEWER;

  const handleToggle360View = () => {
    const next = !is360Active;
    if (next) {
      setRegionMode(false);
      setRegionBox(null);
      setZoomLevel(1);
      setPanOffset({ x: 0, y: 0 });
    }
    setView360Override(next);
  };

  const handleToggleSphere360Flag = async () => {
    if (!photo || markingSphere360) return;
    setMarkingSphere360(true);
    try {
      const next = !photo.isSphere360;
      const updated = await api.photos.update(photo.id, { isSphere360: next });
      setDetailedPhoto(updated);
      onPhotoUpdated(updated);
      setView360Override(next);
      toastSuccess(
        next ? "Marked as 360° sphere panorama" : "Unmarked 360° sphere",
      );
    } catch {
      toastError("Failed to update 360° flag");
    } finally {
      setMarkingSphere360(false);
    }
  };
  const mlOptions = getAvailableMlReindexOptions(activeSpace?.mlConfig, isVideo);
  const canReindexMl =
    primaryMlOnline &&
    !photo.trashedAt &&
    activeSpace?.role !== SpaceRole.VIEWER &&
    mlOptions.length > 0;
  const canRegionSearch =
    primaryMlOnline &&
    !isVideo &&
    !photo.trashedAt &&
    Boolean(activeSpace?.mlConfig.enableSemanticSearch) &&
    activeSpace?.mlConfig.preset !== SpaceMlPreset.OFF;

  const handleSearchRegion = () => {
    if (!regionBox || regionBox.width < 0.02 || regionBox.height < 0.02) return;
    const regionParam = `${regionBox.x.toFixed(4)},${regionBox.y.toFixed(4)},${regionBox.width.toFixed(4)},${regionBox.height.toFixed(4)}`;
    navigateWithReturn(
      `/search?similarTo=${encodeURIComponent(photo.id)}&similarName=${encodeURIComponent(photo.filename)}&region=${encodeURIComponent(regionParam)}`,
    );
  };

  const handleReindexMl = async (modules?: MlReindexModule[]) => {
    if (isActionBusy) return;
    setMlMenuOpen(false);
    setIsActionBusy(true);
    try {
      await executeMlReindex([photo.id], modules, {
        success: toastSuccess,
        info: toastInfo,
        error: toastError,
      });
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(photo.absolutePath);
      toastSuccess("File path copied");
    } catch {
      toastError("Failed to copy path");
    }
  };

  const handleFindSimilar = () => {
    navigateWithReturn(
      `/search?similarTo=${encodeURIComponent(photo.id)}&similarName=${encodeURIComponent(photo.filename)}`,
    );
  };

  const handleOpenInFolders = () => {
    const params = new URLSearchParams();
    if (photo.libraryId) {
      params.set("libraryId", photo.libraryId);
    }
    const relDir = photo.relativePath
      ? photo.relativePath.split(/[\\/]/).slice(0, -1).join("/")
      : "";
    if (relDir) {
      params.set("path", relDir);
    } else if (!photo.relativePath && photo.directoryPath) {
      params.set("path", photo.directoryPath);
    }
    const qs = params.toString();
    navigateWithReturn(qs ? `/folders?${qs}` : "/folders");
  };

  const fileUrl = api.photos.getFileUrl(photo.id, photo.updatedAt);

  return createPortal(
    <div className="fixed inset-0 z-60 flex flex-col bg-canvas/98 backdrop-blur-xl text-content-primary select-none">
      <LightboxTopBar
        photo={photo}
        fileUrl={fileUrl}
        isVideo={isVideo}
        isEditing={isEditing}
        canEditPhoto={canEditPhoto}
        canToggle360={canToggle360}
        is360Active={is360Active}
        canRegionSearch={canRegionSearch}
        regionMode={regionMode}
        canReindexMl={canReindexMl}
        mlOptions={mlOptions}
        mlMenuOpen={mlMenuOpen}
        isActionBusy={isActionBusy}
        allPhotosCount={allPhotos.length}
        slideshowPlaying={slideshowPlaying}
        slideshowIntervalSec={slideshowIntervalSec}
        zoomLevel={zoomLevel}
        shortcutsOpen={shortcutsOpen}
        infoOpen={infoOpen}
        onClose={onClose}
        onToggleSlideshow={() => setSlideshowPlaying((p) => !p)}
        onCycleSlideshowInterval={setSlideshowIntervalSec}
        onToggleEditing={() => setIsEditing((editing) => !editing)}
        onToggle360={handleToggle360View}
        onZoomOut={() => {
          const next = Math.max(0.5, Number((zoomLevel - 0.25).toFixed(2)));
          setZoomLevel(next);
          if (next <= 1) setPanOffset({ x: 0, y: 0 });
        }}
        onZoomReset={() => {
          setZoomLevel(1);
          setPanOffset({ x: 0, y: 0 });
        }}
        onZoomIn={() =>
          setZoomLevel((z) => Math.min(4, Number((z + 0.25).toFixed(2))))
        }
        onSetRating={(star) => void handleSetRating(star)}
        onFindSimilar={handleFindSimilar}
        onOpenInFolders={handleOpenInFolders}
        onToggleRegionMode={() => {
          setRegionMode((prev) => {
            const next = !prev;
            if (next) {
              setIsEditing(false);
              setZoomLevel(1);
              setPanOffset({ x: 0, y: 0 });
              setRegionBox(null);
            } else {
              setRegionBox(null);
            }
            return next;
          });
        }}
        onAskAssistant={() => {
          const target = detailedPhoto ?? photo;
          onClose();
          openWithMedia([target]);
        }}
        onToggleMlMenu={() => setMlMenuOpen((open) => !open)}
        onReindexMl={(modules) => void handleReindexMl(modules)}
        onToggleFavorite={() => void handleToggleFavorite()}
        onRestoreFromTrash={() => void handleRestoreFromTrash()}
        onRequestPermanentDelete={() => setConfirmPermanentDelete(true)}
        onToggleArchive={() => void handleToggleArchive()}
        onMoveToTrash={() => void handleMoveToTrash()}
        onToggleShortcuts={() => setShortcutsOpen((open) => !open)}
        onToggleInfo={() => setInfoOpen((open) => !open)}
      />

      {/* Main Split Stage or Photo Editor */}
      {isEditing ? (
        <PhotoEditCanvas
          photo={photo}
          fileUrl={fileUrl}
          onCancel={() => setIsEditing(false)}
          onSaved={(result: EditPhotoResult) => {
            setIsEditing(false);
            setZoomLevel(1);
            setPanOffset({ x: 0, y: 0 });
            if (result.mode === PhotoEditSaveMode.OVERWRITE) {
              setDetailedPhoto(result.item);
              onPhotoUpdated(result.item);
            } else {
              onPhotoCreated?.(result.item);
              if (onNavigate) {
                onNavigate(result.item);
              }
            }
          }}
        />
      ) : (
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <LightboxMediaStage
            photo={photo}
            fileUrl={fileUrl}
            isVideo={isVideo}
            is360Active={is360Active}
            hasPrev={hasPrev}
            hasNext={hasNext}
            currentIndex={currentIndex}
            totalPhotos={allPhotos.length}
            zoomLevel={zoomLevel}
            panOffset={panOffset}
            regionMode={regionMode}
            regionBox={regionBox}
            videoPreparing={videoPreparing}
            disableVideoHotkeys={confirmPermanentDelete || shortcutsOpen}
            slideshowPlaying={slideshowPlaying}
            slideshowIntervalSec={slideshowIntervalSec}
            onPrev={() => navigateTo(currentIndex - 1)}
            onNext={() => navigateTo(currentIndex + 1)}
            onZoomChange={setZoomLevel}
            onPanOffsetChange={setPanOffset}
            onVideoReady={() => setVideoPreparing(false)}
            onVideoEnded={() => {
              if (
                slideshowPlaying &&
                !isEditing &&
                !confirmPermanentDelete &&
                !shortcutsOpen
              ) {
                advanceSlideshow();
              }
            }}
            onRegionBoxChange={setRegionBox}
            onSearchRegion={handleSearchRegion}
            onCancelRegionMode={() => {
              setRegionMode(false);
              setRegionBox(null);
            }}
            onExit360={() => setView360Override(false)}
            onPauseSlideshow={() => setSlideshowPlaying(false)}
          />

          {infoOpen && (
            <LightboxDetailsDrawer
              photo={photo}
              detailedPhoto={detailedPhoto}
              isVideo={isVideo}
              title={title}
              description={description}
              isSavingMeta={isSavingMeta}
              editingDate={editingDate}
              dateInput={dateInput}
              savingDate={savingDate}
              addingPerson={addingPerson}
              peopleOptions={peopleOptions}
              personNameInput={personNameInput}
              personBusy={personBusy}
              addingTag={addingTag}
              tagOptions={tagOptions}
              suggestedTags={suggestedTags}
              tagNameInput={tagNameInput}
              tagBusy={tagBusy}
              onCloseInfo={() => setInfoOpen(false)}
              onTitleChange={setTitle}
              onDescriptionChange={setDescription}
              onSaveMetadata={() => void handleSaveMetadata()}
              onStartEditDate={(initial) => {
                setDateInput(initial);
                setEditingDate(true);
              }}
              onCancelEditDate={() => setEditingDate(false)}
              onDateInputChange={setDateInput}
              onSaveCaptureDate={() => void handleSaveCaptureDate()}
              onCopyPath={() => void handleCopyPath()}
              onOpenInFolders={handleOpenInFolders}
              onNavigateWithReturn={navigateWithReturn}
              onToggleAddingPerson={() => setAddingPerson((o) => !o)}
              onPersonNameInputChange={setPersonNameInput}
              onAssignPerson={(payload) => void handleAssignPerson(payload)}
              onUnassignFace={(faceId) => void handleUnassignFace(faceId)}
              onRemoveFace={(faceId) => void handleRemoveFace(faceId)}
              onToggleAddingTag={() => setAddingTag((o) => !o)}
              onTagNameInputChange={setTagNameInput}
              onAssignTag={(payload) => void handleAssignTag(payload)}
              onRemoveTag={(tagId) => void handleRemoveTag(tagId)}
              onCopyOcrText={(text) => {
                void navigator.clipboard
                  ?.writeText(text)
                  .then(() => toastSuccess("Copied OCR text to clipboard"))
                  .catch(() => {});
              }}
              canMarkSphere360={canMarkSphere360}
              isMarkingSphere360={markingSphere360}
              onToggleSphere360Flag={() => void handleToggleSphere360Flag()}
            />
          )}
        </div>
      )}

      {!isEditing && !infoOpen && (
        <LightboxMobileBar
          photo={photo}
          fileUrl={fileUrl}
          canEditPhoto={canEditPhoto}
          isActionBusy={isActionBusy}
          mobileRateOpen={mobileRateOpen}
          onToggleMobileRate={() => setMobileRateOpen((open) => !open)}
          onCloseMobileRate={() => setMobileRateOpen(false)}
          onSetRating={(star) => void handleSetRating(star)}
          onRestoreFromTrash={() => void handleRestoreFromTrash()}
          onRequestPermanentDelete={() => setConfirmPermanentDelete(true)}
          onToggleFavorite={() => void handleToggleFavorite()}
          onStartEditing={() => setIsEditing(true)}
          onFindSimilar={handleFindSimilar}
          onToggleArchive={() => void handleToggleArchive()}
          onMoveToTrash={() => void handleMoveToTrash()}
        />
      )}

      {/* Confirm Permanent Delete */}
      <ConfirmDialog
        isOpen={confirmPermanentDelete}
        onClose={() => setConfirmPermanentDelete(false)}
        onConfirm={() => void handlePermanentDelete()}
        title="Permanently Delete File?"
        description={`"${photo.filename}" will be permanently deleted from disk along with its cached thumbnails. This action cannot be undone.`}
        confirmLabel="Delete Forever"
        isDestructive={true}
        isLoading={isActionBusy}
      />

      {/* Keyboard Shortcuts Reference Modal */}
      <LightboxShortcutsModal
        isOpen={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
      />
    </div>,
    document.body,
  );
};
