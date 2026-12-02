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
import {
  Archive,
  ArchiveRestore,
  Bot,
  Calendar,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Focus,
  Heart,
  Info,
  Keyboard,
  MapPin,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Star,
  Tag,
  Trash2,
  User,
  UserPlus,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { buildOriginState } from "../../common/lib/navigation";
import { Badge } from "../../common/components/ui/Badge";
import { Button } from "../../common/components/ui/Button";
import { ConfirmDialog } from "../../common/components/ui/ConfirmDialog";
import { OsmMiniMap } from "../../common/components/map/OsmMiniMap";
import { useToast } from "../../common/context/ToastContext";
import { useSSE } from "../../common/hooks/useSSE";
import { useAssistantDrawer } from "../../context/AssistantDrawerContext";
import { useSpace } from "../../context/SpaceContext";
import { api } from "../../common/lib/api-client";
import { MlReindexMenu } from "./components/MlReindexMenu";
import {
  executeMlReindex,
  getAvailableMlReindexOptions,
} from "./utils/ml-reindex";
import {
  PhotoEditCanvas,
  isEditablePhotoFormat,
} from "./components/PhotoEditCanvas";
import { LightboxShortcutsModal } from "./components/LightboxShortcutsModal";

const SLIDESHOW_INTERVALS = [3, 5, 10] as const;

interface LightboxModalProps {
  photo: MediaItemRecord | null;
  allPhotos: MediaItemRecord[];
  onClose: () => void;
  onNavigate?: (photo: MediaItemRecord) => void;
  onPhotoUpdated: (updated: MediaItemRecord) => void;
  onPhotoCreated?: (created: MediaItemRecord) => void;
  onPhotoRemoved?: (removedId: string) => void;
}

function formatLightboxBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

function formatShutterSpeed(raw: string | null): string {
  if (!raw) return "—";
  if (raw.includes("/")) return `${raw}s`;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return raw;
  if (num < 1) {
    const reciprocal = Math.round(1 / num);
    return reciprocal > 1 ? `1/${reciprocal}s` : `${num}s`;
  }
  return `${Number.isInteger(num) ? num : num.toFixed(1)}s`;
}

function formatVideoDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function toDatetimeLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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
  const [infoOpen, setInfoOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true,
  );
  const [zoomLevel, setZoomLevel] = useState(1);
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  const mediaCanvasRef = useRef<HTMLDivElement | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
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
  const [regionBox, setRegionBox] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const regionDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);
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
        !(e.key === " " && tagName === "VIDEO") &&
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
  const mlOptions = getAvailableMlReindexOptions(activeSpace?.mlConfig, isVideo);
  const canReindexMl =
    !photo.trashedAt &&
    activeSpace?.role !== SpaceRole.VIEWER &&
    mlOptions.length > 0;
  const canRegionSearch =
    !isVideo &&
    !photo.trashedAt &&
    Boolean(activeSpace?.mlConfig.enableSemanticSearch) &&
    activeSpace?.mlConfig.preset !== SpaceMlPreset.OFF;

  const getNormalizedImagePoint = (clientX: number, clientY: number) => {
    const imgEl = imgRef.current;
    if (!imgEl) return null;
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleSearchRegion = () => {
    if (!regionBox || regionBox.width < 0.02 || regionBox.height < 0.02) return;
    const regionParam = `${regionBox.x.toFixed(4)},${regionBox.y.toFixed(4)},${regionBox.width.toFixed(4)},${regionBox.height.toFixed(4)}`;
    navigateWithReturn(
      `/search?similarTo=${encodeURIComponent(photo.id)}&similarName=${encodeURIComponent(photo.filename)}&region=${encodeURIComponent(regionParam)}`,
    );
  };

  const regionBoxPixelStyle = (() => {
    if (!regionMode || !regionBox || !imgRef.current || !mediaCanvasRef.current) {
      return null;
    }
    const imgRect = imgRef.current.getBoundingClientRect();
    const canvasRect = mediaCanvasRef.current.getBoundingClientRect();
    if (imgRect.width <= 0 || imgRect.height <= 0) return null;
    return {
      left: imgRect.left - canvasRect.left + regionBox.x * imgRect.width,
      top: imgRect.top - canvasRect.top + regionBox.y * imgRect.height,
      width: regionBox.width * imgRect.width,
      height: regionBox.height * imgRect.height,
    };
  })();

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
  const fileUrl = api.photos.getFileUrl(photo.id, photo.updatedAt);
  const displayDate = photo.takenAt || photo.fileModifiedAt || photo.createdAt;
  const megapixels =
    photo.width && photo.height
      ? ((photo.width * photo.height) / 1_000_000).toFixed(1)
      : null;
  const durationFormatted = formatVideoDuration(photo.durationSeconds);
  const hasCameraMeta = Boolean(
    photo.cameraModel ||
    photo.lensModel ||
    photo.focalLength ||
    photo.aperture ||
    photo.shutterSpeed ||
    photo.iso,
  );
  const hasGps =
    typeof photo.latitude === "number" && typeof photo.longitude === "number";

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(photo.absolutePath);
      toastSuccess("File path copied");
    } catch {
      toastError("Failed to copy path");
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-60 flex flex-col bg-canvas/98 backdrop-blur-xl text-content-primary select-none">
      {/* Top Control Bar */}
      <div className="h-14 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 border-b border-border-subtle/50 bg-canvas/70 backdrop-blur-md z-20">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="block text-sm font-semibold truncate text-content-primary">
                {photo.title || photo.filename}
              </span>
              {photo.trashedAt ? (
                <Badge variant="danger">In Trash</Badge>
              ) : photo.isArchived ? (
                <Badge variant="warning">Archived</Badge>
              ) : null}
            </div>
            <span className="block text-[11px] text-content-muted truncate">
              {photo.takenAt
                ? new Date(photo.takenAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })
                : "No capture date"}
            </span>
          </div>
        </div>

        {/* Right Control Icons */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Slideshow Controls */}
          {!isEditing && allPhotos.length > 1 && (
            <div className="flex items-center gap-0.5 rounded-full bg-surface/80 border border-border-subtle p-0.5">
              <button
                type="button"
                onClick={() => setSlideshowPlaying((p) => !p)}
                className={`h-8 px-2.5 rounded-full flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  slideshowPlaying
                    ? "bg-accent text-accent-foreground shadow-sm"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
                title={
                  slideshowPlaying
                    ? "Pause Slideshow (Space / S)"
                    : "Start Slideshow (Space / S)"
                }
              >
                {slideshowPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span className="hidden md:inline">
                  {slideshowPlaying ? "Playing" : "Slideshow"}
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setSlideshowIntervalSec((sec) => {
                    const idx = SLIDESHOW_INTERVALS.indexOf(
                      sec as (typeof SLIDESHOW_INTERVALS)[number],
                    );
                    return SLIDESHOW_INTERVALS[
                      (idx + 1) % SLIDESHOW_INTERVALS.length
                    ];
                  })
                }
                className="h-8 px-2 rounded-full text-[11px] font-mono text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                title="Change slideshow interval"
              >
                {slideshowIntervalSec}s
              </button>
            </div>
          )}

          {/* Edit (Rotate / Crop) button for photos (desktop top bar; mobile uses bottom bar) */}
          {canEditPhoto && (
            <button
              type="button"
              onClick={() => setIsEditing((editing) => !editing)}
              className={`hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                isEditing
                  ? "bg-accent text-accent-foreground shadow-sm"
                  : "bg-surface/80 border border-border-subtle text-content-secondary hover:text-content-primary hover:bg-surface-hover"
              }`}
              title="Rotate & Crop Photo"
            >
              <Crop className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
          )}

          {/* Zoom controls (for photos) */}
          {!isVideo && !isEditing && (
            <div className="hidden sm:flex items-center gap-1 bg-surface/80 border border-border-subtle rounded-full px-2 py-0.5">
              <button
                type="button"
                onClick={() => {
                  const next = Math.max(0.5, Number((zoomLevel - 0.25).toFixed(2)));
                  setZoomLevel(next);
                  if (next <= 1) setPanOffset({ x: 0, y: 0 });
                }}
                className="p-1.5 text-content-secondary hover:text-content-primary cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoomLevel(1);
                  setPanOffset({ x: 0, y: 0 });
                }}
                className="text-[11px] font-mono text-content-muted hover:text-content-primary w-10 text-center cursor-pointer"
                title="Reset zoom to 100%"
              >
                {Math.round(zoomLevel * 100)}%
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoomLevel((z) => Math.min(4, Number((z + 0.25).toFixed(2))))
                }
                className="p-1.5 text-content-secondary hover:text-content-primary cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Star Rating Bar (desktop; mobile uses bottom bar popover) */}
          <div className="hidden md:flex items-center gap-0.5 px-2 py-1 rounded-full bg-surface/80 border border-border-subtle">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => void handleSetRating(star)}
                className={`p-1 cursor-pointer transition-colors ${
                  photo.rating >= star
                    ? "text-warning fill-warning"
                    : "text-content-subtle hover:text-warning"
                }`}
                title={`Rate ${star} star`}
              >
                <Star
                  className={`h-3.5 w-3.5 ${
                    photo.rating >= star ? "fill-warning" : ""
                  }`}
                />
              </button>
            ))}
          </div>

          {/* Find Visually Similar (ML) */}
          <button
            type="button"
            onClick={() => {
              navigateWithReturn(
                `/search?similarTo=${encodeURIComponent(photo.id)}&similarName=${encodeURIComponent(photo.filename)}`,
              );
            }}
            className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
            title="Find Visually Similar (Requires ML embedding)"
          >
            <ScanSearch className="h-4 w-4" />
          </button>

          {/* Search Similar by Region / Object (ML) */}
          {canRegionSearch && (
            <button
              type="button"
              onClick={() => {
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
              className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
                regionMode
                  ? "bg-accent text-accent-foreground shadow-sm"
                  : "text-content-secondary hover:text-accent hover:bg-accent-subtle"
              }`}
              title="Search Similar by Region / Object"
            >
              <Focus className="h-4 w-4" />
            </button>
          )}

          {/* Ask AI Assistant */}
          {!photo.trashedAt && (
            <button
              type="button"
              onClick={() => {
                const target = detailedPhoto ?? photo;
                onClose();
                openWithMedia([target]);
              }}
              className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
              title="Ask AI Assistant about this item"
            >
              <Bot className="h-4 w-4" />
            </button>
          )}

          {/* Reindex ML */}
          {canReindexMl && (
            <div className="relative hidden sm:block">
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setMlMenuOpen((open) => !open)}
                className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                  mlMenuOpen
                    ? "bg-accent-subtle text-accent"
                    : "text-content-secondary hover:text-accent hover:bg-accent-subtle"
                }`}
                title="Reindex ML for this item"
              >
                <Sparkles className="h-4 w-4" />
              </button>
              {mlMenuOpen && (
                <MlReindexMenu
                  options={mlOptions}
                  busy={isActionBusy}
                  variant="dropdown"
                  onSelect={(modules) => void handleReindexMl(modules)}
                  className="absolute top-full right-0 mt-2 z-30 slide-in-from-top-2"
                />
              )}
            </div>
          )}

          {/* Favorite Toggle */}
          <button
            type="button"
            onClick={() => void handleToggleFavorite()}
            className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
              photo.isFavorite
                ? "text-danger bg-danger-subtle hover:bg-danger-subtle/80"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title="Toggle Favorite (F)"
          >
            <Heart
              className={`h-4 w-4 ${photo.isFavorite ? "fill-danger" : ""}`}
            />
          </button>

          {/* Archive / Restore / Trash Actions */}
          {photo.trashedAt ? (
            <>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleRestoreFromTrash()}
                className="hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium text-accent bg-accent-subtle hover:bg-accent/20 transition-colors cursor-pointer disabled:opacity-50"
                title="Restore item"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Restore</span>
              </button>

              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setConfirmPermanentDelete(true)}
                className="hidden sm:flex h-9 px-3 rounded-full items-center gap-1.5 text-xs font-medium text-danger bg-danger-subtle hover:bg-danger/20 transition-colors cursor-pointer disabled:opacity-50"
                title="Delete permanently from disk"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Delete Forever</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleToggleArchive()}
                className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                  photo.isArchived
                    ? "text-accent bg-accent-subtle hover:bg-accent/20"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
                title={
                  photo.isArchived ? "Unarchive (A)" : "Move to Archive (A)"
                }
              >
                {photo.isArchived ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleMoveToTrash()}
                className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50"
                title="Move to Trash (Del)"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}

          {/* Download Original */}
          <a
            href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
            download={photo.filename}
            className="hidden sm:flex h-9 w-9 rounded-full items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
            title="Download Original File"
          >
            <Download className="h-4 w-4" />
          </a>

          {/* Keyboard Shortcuts Button (desktop only) */}
          <button
            type="button"
            onClick={() => setShortcutsOpen((open) => !open)}
            className={`hidden sm:flex h-9 w-9 rounded-full items-center justify-center transition-colors cursor-pointer ${
              shortcutsOpen
                ? "bg-accent text-accent-foreground shadow-sm"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title="Keyboard Shortcuts (?)"
          >
            <Keyboard className="h-4 w-4" />
          </button>

          {/* Details Drawer Toggle */}
          <button
            type="button"
            onClick={() => setInfoOpen((open) => !open)}
            className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              infoOpen
                ? "bg-accent text-accent-foreground shadow-sm"
                : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
            }`}
            title="Info & Details (I)"
          >
            <Info className="h-4 w-4" />
          </button>
        </div>
      </div>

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
        {/* Media Canvas (owns Prev/Next arrows so Info drawer never covers them) */}
        <div
          ref={mediaCanvasRef}
          onWheel={(e) => {
            if (isVideo || regionMode) return;
            if (Math.abs(e.deltaY) < 2) return;
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            const nextZoom = Math.max(0.5, Math.min(4, Number((zoomLevel + delta).toFixed(2))));
            if (nextZoom === zoomLevel) return;

            if (nextZoom <= 1) {
              setPanOffset({ x: 0, y: 0 });
            } else if (mediaCanvasRef.current) {
              const rect = mediaCanvasRef.current.getBoundingClientRect();
              const cursorX = e.clientX - rect.left - rect.width / 2;
              const cursorY = e.clientY - rect.top - rect.height / 2;
              const scaleRatio = nextZoom / zoomLevel;
              setPanOffset((prev) => ({
                x: cursorX - (cursorX - prev.x) * scaleRatio,
                y: cursorY - (cursorY - prev.y) * scaleRatio,
              }));
            }
            setZoomLevel(nextZoom);
          }}
          onPointerDown={(e) => {
            if (isVideo || regionMode || zoomLevel <= 1) return;
            if ((e.target as HTMLElement).closest("button")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            panDragRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: panOffset.x,
              originY: panOffset.y,
            };
            setIsPanning(true);
          }}
          onPointerMove={(e) => {
            const drag = panDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            setPanOffset({
              x: drag.originX + (e.clientX - drag.startX),
              y: drag.originY + (e.clientY - drag.startY),
            });
          }}
          onPointerUp={(e) => {
            if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
              panDragRef.current = null;
              setIsPanning(false);
            }
          }}
          onPointerCancel={(e) => {
            if (panDragRef.current && panDragRef.current.pointerId === e.pointerId) {
              panDragRef.current = null;
              setIsPanning(false);
            }
          }}
          onDoubleClick={(e) => {
            if (isVideo || regionMode) return;
            if ((e.target as HTMLElement).closest("button")) return;
            if (zoomLevel > 1) {
              setZoomLevel(1);
              setPanOffset({ x: 0, y: 0 });
            } else if (mediaCanvasRef.current) {
              const rect = mediaCanvasRef.current.getBoundingClientRect();
              const cursorX = e.clientX - rect.left - rect.width / 2;
              const cursorY = e.clientY - rect.top - rect.height / 2;
              const nextZoom = 2;
              setZoomLevel(nextZoom);
              setPanOffset({
                x: cursorX * (1 - nextZoom),
                y: cursorY * (1 - nextZoom),
              });
            }
          }}
          className={`flex-1 min-w-0 flex items-center justify-center p-4 sm:p-6 overflow-hidden relative transition-all duration-200 touch-none ${
            !isVideo && zoomLevel > 1
              ? isPanning
                ? "cursor-grabbing"
                : "cursor-grab"
              : ""
          }`}
        >
          {/* Previous Button */}
          {hasPrev && (
            <button
              type="button"
              onClick={() => navigateTo(currentIndex - 1)}
              className="absolute left-2 sm:left-5 top-1/2 -translate-y-1/2 z-20 h-9 w-9 sm:h-11 sm:w-11 rounded-full bg-elevated/85 border border-border-default text-content-primary backdrop-blur-md flex items-center justify-center hover:bg-surface-hover hover:scale-105 transition-all cursor-pointer shadow-lg"
              title="Previous (Left Arrow)"
            >
              <ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
          )}

          {/* Next Button */}
          {hasNext && (
            <button
              type="button"
              onClick={() => navigateTo(currentIndex + 1)}
              className="absolute right-2 sm:right-5 top-1/2 -translate-y-1/2 z-20 h-9 w-9 sm:h-11 sm:w-11 rounded-full bg-elevated/85 border border-border-default text-content-primary backdrop-blur-md flex items-center justify-center hover:bg-surface-hover hover:scale-105 transition-all cursor-pointer shadow-lg"
              title="Next (Right Arrow)"
            >
              <ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
          )}

          {isVideo ? (
            <div className="relative flex max-h-full max-w-full items-center justify-center">
              <video
                controls
                autoPlay
                src={fileUrl}
                onLoadedData={() => setVideoPreparing(false)}
                onCanPlay={() => setVideoPreparing(false)}
                onError={() => setVideoPreparing(false)}
                onEnded={() => {
                  if (
                    slideshowPlaying &&
                    !isEditing &&
                    !confirmPermanentDelete &&
                    !shortcutsOpen
                  ) {
                    advanceSlideshow();
                  }
                }}
                className="max-h-full max-w-full rounded-xl shadow-2xl object-contain outline-none"
              />
              {videoPreparing && (
                <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-border-default bg-elevated/92 px-3.5 py-1.5 text-[11px] font-medium text-content-primary shadow-lg backdrop-blur-md flex items-center gap-2 whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
                  <span>Preparing web-compatible video stream...</span>
                </div>
              )}
            </div>
          ) : (
            <img
              ref={imgRef}
              src={fileUrl}
              alt={photo.filename}
              draggable={false}
              style={{
                transform: `translate(${panOffset.x}px, ${panOffset.y}px) scale(${zoomLevel})`,
                transition: isPanning ? "none" : "transform 0.12s ease-out",
              }}
              className="max-h-full max-w-full rounded-xl shadow-2xl object-contain select-none"
            />
          )}

          {/* Region Crop Selection Overlay */}
          {regionMode && !isVideo && (
            <div
              onPointerDown={(e) => {
                const pt = getNormalizedImagePoint(e.clientX, e.clientY);
                if (!pt) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                regionDragRef.current = {
                  pointerId: e.pointerId,
                  startX: pt.x,
                  startY: pt.y,
                };
                setRegionBox({ x: pt.x, y: pt.y, width: 0, height: 0 });
              }}
              onPointerMove={(e) => {
                const drag = regionDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                const pt = getNormalizedImagePoint(e.clientX, e.clientY);
                if (!pt) return;
                setRegionBox({
                  x: Math.min(drag.startX, pt.x),
                  y: Math.min(drag.startY, pt.y),
                  width: Math.abs(pt.x - drag.startX),
                  height: Math.abs(pt.y - drag.startY),
                });
              }}
              onPointerUp={(e) => {
                const drag = regionDragRef.current;
                if (!drag || drag.pointerId !== e.pointerId) return;
                regionDragRef.current = null;
                setRegionBox((prev) =>
                  prev && prev.width >= 0.02 && prev.height >= 0.02 ? prev : null,
                );
              }}
              onPointerCancel={(e) => {
                if (regionDragRef.current?.pointerId === e.pointerId) {
                  regionDragRef.current = null;
                }
              }}
              className="absolute inset-0 z-20 cursor-crosshair select-none touch-none"
            >
              {regionBoxPixelStyle && regionBoxPixelStyle.width > 0 && regionBoxPixelStyle.height > 0 && (
                <div
                  style={regionBoxPixelStyle}
                  className="pointer-events-none absolute border-2 border-accent bg-accent/20 rounded-md shadow-lg"
                />
              )}
            </div>
          )}

          {/* Region Search HUD */}
          {regionMode && !isVideo && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border border-border-default bg-elevated/95 px-3.5 py-1.5 text-xs text-content-primary shadow-2xl backdrop-blur-md">
              {regionBox && regionBox.width >= 0.02 && regionBox.height >= 0.02 ? (
                <>
                  <button
                    type="button"
                    onClick={handleSearchRegion}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent text-accent-foreground px-3 py-1 font-semibold hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    <Focus className="h-3.5 w-3.5" />
                    <span>Search Region</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegionBox(null)}
                    className="rounded-full px-2.5 py-1 text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  >
                    Reset
                  </button>
                </>
              ) : (
                <span className="px-1 text-content-secondary">
                  Drag a box over any object or area
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setRegionMode(false);
                  setRegionBox(null);
                }}
                className="rounded-full px-2.5 py-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Subtle Slideshow Status HUD */}
          {slideshowPlaying && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border border-border-default bg-elevated/90 px-3.5 py-1.5 text-xs text-content-primary shadow-lg backdrop-blur-md">
              <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
              <span className="font-medium tabular-nums">
                {currentIndex >= 0 ? `${currentIndex + 1} / ${allPhotos.length}` : "Slideshow"}
              </span>
              <span className="text-content-muted">
                · {isVideo ? "Playing video" : `${slideshowIntervalSec}s`}
              </span>
              <button
                type="button"
                onClick={() => setSlideshowPlaying(false)}
                className="ml-1 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-content-secondary hover:text-content-primary cursor-pointer transition-colors"
                title="Pause Slideshow (Space / S)"
              >
                Pause
              </button>
            </div>
          )}
        </div>

        {/* Right Details Inspector Panel */}
        {infoOpen && (
          <aside className="absolute inset-0 sm:static sm:w-88 md:w-96 shrink-0 h-full bg-surface border-l border-border-subtle flex flex-col overflow-hidden z-30 select-text">
            {/* Panel Header */}
            <div className="h-14 shrink-0 px-5 flex items-center justify-between border-b border-border-subtle">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-accent" />
                <h3 className="text-sm font-semibold text-content-primary">
                  Info
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="h-8 w-8 rounded-full flex items-center justify-center text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                title="Close Info Panel (I)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Inspector Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              {/* Inline Title & Description */}
              <div className="space-y-2.5">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Add a title..."
                  className="w-full rounded-2xl border border-border-subtle bg-canvas/70 px-3.5 py-2 text-xs font-medium text-content-primary placeholder:text-content-subtle focus:border-accent focus:bg-canvas focus:outline-none transition-colors"
                />
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="Add a description..."
                  className="w-full rounded-2xl border border-border-subtle bg-canvas/70 px-3.5 py-2 text-xs text-content-secondary placeholder:text-content-subtle focus:border-accent focus:bg-canvas focus:outline-none resize-none transition-colors"
                />

                {(title !== (photo.title || "") ||
                  description !== (photo.description || "")) && (
                  <Button
                    size="sm"
                    onClick={handleSaveMetadata}
                    isLoading={isSavingMeta}
                    className="w-full rounded-full text-xs"
                  >
                    Save Changes
                  </Button>
                )}
              </div>

              {/* Structured Detail Rows */}
              <div className="space-y-4">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
                  Details
                </h4>

                {/* Date & Time Row */}
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                    <Calendar className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    {editingDate ? (
                      <div className="space-y-2">
                        <input
                          type="datetime-local"
                          value={dateInput}
                          onChange={(e) => setDateInput(e.target.value)}
                          className="w-full rounded-xl border border-border-default bg-canvas px-2.5 py-1.5 text-xs font-mono text-content-primary focus:border-accent focus:outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={savingDate}
                            onClick={() => void handleSaveCaptureDate()}
                            className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                            <span>{savingDate ? "Saving..." : "Save"}</span>
                          </button>
                          <button
                            type="button"
                            disabled={savingDate}
                            onClick={() => setEditingDate(false)}
                            className="inline-flex items-center gap-1 rounded-full bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-content-primary">
                            {new Date(displayDate).toLocaleDateString(undefined, {
                              weekday: "short",
                              year: "numeric",
                              month: "short",
                              day: "numeric",
                            })}
                          </div>
                          <div className="text-[11px] text-content-muted mt-0.5">
                            {new Date(displayDate).toLocaleTimeString(undefined, {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {" · "}
                            {photo.takenAt ? "Captured date" : "File timestamp"}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDateInput(toDatetimeLocalInput(displayDate));
                            setEditingDate(true);
                          }}
                          className="shrink-0 rounded-full p-1.5 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                          title="Edit capture date"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* File & Resolution Row */}
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                    {isVideo ? (
                      <Video className="h-4 w-4" />
                    ) : (
                      <FileImage className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <div
                      className="text-xs font-semibold text-content-primary truncate"
                      title={photo.filename}
                    >
                      {photo.filename}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-content-muted mt-0.5">
                      {megapixels && <span>{megapixels} MP</span>}
                      {photo.width && photo.height && (
                        <span>
                          · {photo.width} × {photo.height}
                        </span>
                      )}
                      {durationFormatted && <span>· {durationFormatted}</span>}
                      <span>· {formatLightboxBytes(photo.sizeBytes)}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-2 rounded-xl border border-border-subtle bg-canvas/60 px-2.5 py-1.5">
                      <span
                        className="flex-1 truncate font-mono text-[10px] text-content-muted"
                        title={photo.absolutePath}
                      >
                        {photo.absolutePath}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyPath()}
                        className="shrink-0 rounded-md p-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                        title="Copy path on disk"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Camera & Exposure Row */}
                {hasCameraMeta && (
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                      <Camera className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5 space-y-2.5">
                      <div>
                        <div className="text-xs font-semibold text-content-primary truncate">
                          {photo.cameraModel
                            ? `${photo.cameraMake ? `${photo.cameraMake} ` : ""}${photo.cameraModel}`
                            : "Camera Settings"}
                        </div>
                        {photo.lensModel && (
                          <div className="text-[11px] text-content-muted truncate mt-0.5">
                            {photo.lensModel}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-border-subtle bg-canvas/60 p-2 text-center">
                        <div>
                          <span className="block text-[10px] text-content-subtle">
                            Focal
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-content-primary">
                            {photo.focalLength ? `${photo.focalLength}mm` : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-content-subtle">
                            Aperture
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-content-primary">
                            {photo.aperture ? `f/${photo.aperture}` : "—"}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-content-subtle">
                            Shutter
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-content-primary">
                            {formatShutterSpeed(photo.shutterSpeed)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-content-subtle">
                            ISO
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-content-primary">
                            {photo.iso ?? "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* GPS Location Row + Embedded Interactive OSM Mini-Map */}
                {hasGps && (
                  <div className="space-y-2.5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                        <MapPin className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-center justify-between gap-2">
                          {photo.locationCity && photo.locationCountry ? (
                            <button
                              type="button"
                              onClick={() => {
                                const params = new URLSearchParams({
                                  type: "place",
                                  city: photo.locationCity!,
                                  country: photo.locationCountry!,
                                });
                                if (photo.locationState) {
                                  params.set("state", photo.locationState);
                                }
                                navigateWithReturn(`/explore/curated?${params.toString()}`);
                              }}
                              className="text-left text-xs font-semibold text-content-primary hover:text-accent transition-colors truncate cursor-pointer"
                              title={`Explore all photos in ${photo.locationName}`}
                            >
                              {photo.locationName || `${photo.locationCity}, ${photo.locationCountry}`}
                            </button>
                          ) : (
                            <span className="text-xs font-semibold text-content-primary truncate">
                              {photo.locationName || "Location (GPS)"}
                            </span>
                          )}
                          <a
                            href={`https://www.openstreetmap.org/?mlat=${photo.latitude}&mlon=${photo.longitude}#map=15/${photo.latitude}/${photo.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                          >
                            <span>Open in OSM</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <div className="font-mono text-[11px] text-content-muted mt-0.5">
                          {photo.latitude!.toFixed(5)},{" "}
                          {photo.longitude!.toFixed(5)}
                        </div>
                      </div>
                    </div>

                    <OsmMiniMap
                      latitude={photo.latitude!}
                      longitude={photo.longitude!}
                    />
                  </div>
                )}
              </div>

              {/* People Section (Always available for manual tagging & viewing) */}
              <div className="space-y-2.5 pt-2 border-t border-border-subtle">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-accent" />
                    People
                  </h4>
                  <button
                    type="button"
                    onClick={() => setAddingPerson((o) => !o)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-3 w-3" />
                    <span>{addingPerson ? "Close" : "Add"}</span>
                  </button>
                </div>

                {addingPerson && (
                  <div className="rounded-2xl border border-border-default bg-canvas/70 p-2.5 space-y-2">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = personNameInput.trim();
                        if (!trimmed) return;
                        const existing = peopleOptions.find(
                          (p) => p.name?.toLowerCase() === trimmed.toLowerCase(),
                        );
                        if (existing) {
                          void handleAssignPerson({ personId: existing.id });
                        } else {
                          void handleAssignPerson({ newPersonName: trimmed });
                        }
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={personNameInput}
                        onChange={(e) => setPersonNameInput(e.target.value)}
                        placeholder="Type name or pick below..."
                        autoFocus
                        className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!personNameInput.trim() || personBusy}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                        title="Add person"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </form>

                    {peopleOptions.length > 0 && (
                      <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 pt-0.5">
                        {peopleOptions
                          .filter((p) => {
                            const q = personNameInput.trim().toLowerCase();
                            const alreadyTagged = detailedPhoto?.faces?.some(
                              (f) => f.personId === p.id,
                            );
                            if (alreadyTagged) return false;
                            return !q || (p.name || "").toLowerCase().includes(q);
                          })
                          .slice(0, 12)
                          .map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              disabled={personBusy}
                              onClick={() => void handleAssignPerson({ personId: p.id })}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface hover:border-accent hover:bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
                            >
                              <span>{p.name || "Unnamed"}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {detailedPhoto?.faces && detailedPhoto.faces.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {detailedPhoto.faces.map((f) => (
                      <span
                        key={f.id}
                        className="inline-flex items-center gap-1 rounded-full bg-accent-subtle text-accent border border-accent-border pl-3 pr-1.5 py-1 text-xs font-medium"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (f.personId) {
                              navigateWithReturn(`/explore/people/${f.personId}`);
                            }
                          }}
                          className={`truncate max-w-[140px] ${
                            f.personId ? "hover:underline cursor-pointer" : "cursor-default"
                          }`}
                        >
                          {f.personName || "Unnamed Person"}
                        </button>
                        <button
                          type="button"
                          disabled={personBusy}
                          onClick={() => void handleRemoveFace(f.id)}
                          className="rounded-full p-0.5 hover:bg-accent/20 text-accent/80 hover:text-accent transition-colors cursor-pointer"
                          title="Remove tag"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : !addingPerson ? (
                  <p className="text-[11px] text-content-muted">
                    No people tagged in this media yet.
                  </p>
                ) : null}
              </div>

              {/* Tags Section (Always available for manual tagging & viewing) */}
              <div className="space-y-2.5 pt-2 border-t border-border-subtle">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-accent" />
                    Tags
                  </h4>
                  <button
                    type="button"
                    onClick={() => setAddingTag((o) => !o)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>{addingTag ? "Close" : "Add"}</span>
                  </button>
                </div>

                {addingTag && (
                  <div className="rounded-2xl border border-border-default bg-canvas/70 p-2.5 space-y-2">
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = tagNameInput.trim();
                        if (!trimmed) return;
                        void handleAssignTag({ newTagName: trimmed });
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        value={tagNameInput}
                        onChange={(e) => setTagNameInput(e.target.value)}
                        placeholder="Type tag name or pick below..."
                        autoFocus
                        className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!tagNameInput.trim() || tagBusy}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                        title="Add tag"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </form>

                    {tagOptions.length > 0 && (
                      <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 pt-0.5">
                        {tagOptions
                          .filter((t) => {
                            const q = tagNameInput.trim().toLowerCase();
                            const alreadyTagged = detailedPhoto?.tags?.some(
                              (existing) => existing.id === t.id,
                            );
                            if (alreadyTagged) return false;
                            return !q || t.name.toLowerCase().includes(q);
                          })
                          .slice(0, 14)
                          .map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              disabled={tagBusy}
                              onClick={() => void handleAssignTag({ tagId: t.id })}
                              className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface hover:border-accent hover:bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
                            >
                              <span>#{t.name}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {detailedPhoto?.tags && detailedPhoto.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {detailedPhoto.tags.map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1 rounded-full bg-muted text-content-secondary border border-border-subtle pl-3 pr-1.5 py-1 text-xs font-medium"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            navigateWithReturn(
                              `/explore/curated?type=tag&id=${t.id}&name=${encodeURIComponent(t.name)}`,
                            );
                          }}
                          className="truncate max-w-[140px] hover:text-accent hover:underline cursor-pointer"
                        >
                          #{t.name}
                        </button>
                        <button
                          type="button"
                          disabled={tagBusy}
                          onClick={() => void handleRemoveTag(t.id)}
                          className="rounded-full p-0.5 hover:bg-surface-hover text-content-muted hover:text-danger transition-colors cursor-pointer"
                          title="Remove tag"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : !addingTag ? (
                  <p className="text-[11px] text-content-muted">
                    No tags on this media yet.
                  </p>
                ) : null}
              </div>

              {/* Extracted Text (OCR) */}
              {detailedPhoto?.ocrText && (
                <div className="space-y-2 pt-2 border-t border-border-subtle">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-accent" />
                      Text in Image (OCR)
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(detailedPhoto.ocrText || "")
                          .then(() => toastSuccess("Copied OCR text to clipboard"))
                          .catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
                      title="Copy extracted text"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </button>
                  </div>
                  <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl border border-border-subtle bg-canvas/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-content-secondary">
                    {detailedPhoto.ocrText}
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
        </div>
      )}

      {/* Mobile Bottom Action Bar */}
      {!isEditing && !infoOpen && (
        <div className="sm:hidden shrink-0 border-t border-border-subtle/50 bg-canvas/85 backdrop-blur-md px-3 py-2 flex items-center justify-around gap-1 z-20 relative">
          {mobileRateOpen && (
            <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full border border-border-default bg-elevated/95 px-3 py-1.5 shadow-2xl backdrop-blur-md">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => {
                    setMobileRateOpen(false);
                    void handleSetRating(star);
                  }}
                  className={`p-1.5 cursor-pointer transition-colors ${
                    photo.rating >= star
                      ? "text-warning fill-warning"
                      : "text-content-subtle hover:text-warning"
                  }`}
                  title={`Rate ${star} star`}
                >
                  <Star
                    className={`h-4 w-4 ${
                      photo.rating >= star ? "fill-warning" : ""
                    }`}
                  />
                </button>
              ))}
            </div>
          )}

          {photo.trashedAt ? (
            <>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleRestoreFromTrash()}
                className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-accent bg-accent-subtle cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setConfirmPermanentDelete(true)}
                className="h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium text-danger bg-danger-subtle cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
              <a
                href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
                download={photo.filename}
                className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover cursor-pointer"
                title="Download Original File"
              >
                <Download className="h-4 w-4" />
              </a>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleToggleFavorite()}
                className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  photo.isFavorite
                    ? "text-danger bg-danger-subtle"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
                title="Favorite"
              >
                <Heart
                  className={`h-4 w-4 ${photo.isFavorite ? "fill-danger" : ""}`}
                />
              </button>

              <button
                type="button"
                onClick={() => setMobileRateOpen((open) => !open)}
                className={`h-9 px-2 rounded-full flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                  photo.rating > 0 || mobileRateOpen
                    ? "text-warning bg-warning-subtle"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
                title="Rate"
              >
                <Star
                  className={`h-4 w-4 ${photo.rating > 0 ? "fill-warning" : ""}`}
                />
                {photo.rating > 0 && (
                  <span className="font-mono text-[11px]">{photo.rating}</span>
                )}
              </button>

              {canEditPhoto && (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  title="Edit Photo"
                >
                  <Crop className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  navigateWithReturn(
                    `/search?similarTo=${encodeURIComponent(photo.id)}&similarName=${encodeURIComponent(photo.filename)}`,
                  );
                }}
                className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
                title="Find Visually Similar"
              >
                <ScanSearch className="h-4 w-4" />
              </button>

              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleToggleArchive()}
                className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                  photo.isArchived
                    ? "text-accent bg-accent-subtle"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
                title={photo.isArchived ? "Unarchive" : "Archive"}
              >
                {photo.isArchived ? (
                  <ArchiveRestore className="h-4 w-4" />
                ) : (
                  <Archive className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => void handleMoveToTrash()}
                className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-danger hover:bg-danger-subtle transition-colors cursor-pointer disabled:opacity-50"
                title="Move to Trash"
              >
                <Trash2 className="h-4 w-4" />
              </button>

              <a
                href={`${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1`}
                download={photo.filename}
                className="h-9 w-9 rounded-full flex items-center justify-center text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                title="Download Original File"
              >
                <Download className="h-4 w-4" />
              </a>
            </>
          )}
        </div>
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
    document.body
  );
};
