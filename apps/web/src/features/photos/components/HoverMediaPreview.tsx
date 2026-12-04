import React, { useCallback, useEffect, useRef, useState } from "react";
import { Compass, Play } from "lucide-react";
import { MediaItemRecord, MediaType } from "@repo/contracts";
import { api } from "../../../common/lib/api-client";

const RAW_MIME_TYPES = new Set([
  "image/x-adobe-dng",
  "image/x-canon-cr2",
  "image/x-canon-cr3",
  "image/x-nikon-nef",
  "image/x-sony-arw",
  "image/x-panasonic-rw2",
  "image/x-olympus-orf",
  "image/x-pentax-pef",
  "image/x-fuji-raf",
]);

const RAW_FILE_EXTENSIONS = [
  ".cr2",
  ".cr3",
  ".nef",
  ".arw",
  ".dng",
  ".rw2",
  ".orf",
  ".pef",
  ".raf",
];

export function isAnimatedImage(
  item: Pick<MediaItemRecord, "mimeType" | "filename"> & { isAnimated?: boolean }
): boolean {
  return (
    Boolean(item.isAnimated) ||
    item.mimeType.toLowerCase() === "image/gif" ||
    item.filename.toLowerCase().endsWith(".gif")
  );
}

export function isRawImage(
  item: Pick<MediaItemRecord, "mimeType" | "filename">
): boolean {
  const mime = item.mimeType.toLowerCase();
  if (RAW_MIME_TYPES.has(mime)) return true;
  const lowerName = item.filename.toLowerCase();
  return RAW_FILE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
}

export function formatMediaDuration(seconds: number | null): string | null {
  if (!seconds || seconds <= 0) return null;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function useHoverPlay(canPlay: boolean, delayMs = 180) {
  const [shouldPlay, setShouldPlay] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!canPlay) {
      clearTimer();
      setShouldPlay(false);
    }
    return clearTimer;
  }, [canPlay, clearTimer]);

  const onMouseEnter = useCallback(() => {
    if (!canPlay) return;
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setShouldPlay(true);
    }, delayMs);
  }, [canPlay, delayMs, clearTimer]);

  const onMouseLeave = useCallback(() => {
    clearTimer();
    setShouldPlay(false);
  }, [clearTimer]);

  return { shouldPlay, onMouseEnter, onMouseLeave };
}

interface HoverMediaPreviewProps {
  item: MediaItemRecord;
  thumbnailSize?: "small" | "medium" | "large";
  shouldPlay: boolean;
  className?: string;
}

export const HoverMediaPreview: React.FC<HoverMediaPreviewProps> = ({
  item,
  thumbnailSize = "medium",
  shouldPlay,
  className = "w-full h-full object-cover",
}) => {
  const [previewReady, setPreviewReady] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);

  const isVideo = item.mediaType === MediaType.VIDEO;
  const isAnimated = !isVideo && isAnimatedImage(item);
  const isPlayable = isVideo || isAnimated;

  useEffect(() => {
    if (!shouldPlay) {
      setPreviewReady(false);
    }
  }, [shouldPlay]);

  useEffect(() => {
    setPreviewReady(false);
    setPreviewFailed(false);
  }, [item.id]);

  const fileUrl = shouldPlay && isPlayable && !previewFailed
    ? api.photos.getFileUrl(item.id, item.updatedAt)
    : null;

  return (
    <>
      <img
        src={api.photos.getThumbnailUrl(item.id, thumbnailSize, item.updatedAt)}
        alt={item.title || item.filename}
        loading="lazy"
        decoding="async"
        className={className}
      />

      {fileUrl && isVideo && (
        <video
          src={fileUrl}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          onCanPlay={() => setPreviewReady(true)}
          onError={() => setPreviewFailed(true)}
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            previewReady ? "opacity-100" : "opacity-0"
          } ${className}`}
        />
      )}

      {fileUrl && isAnimated && (
        <img
          src={fileUrl}
          alt={item.title || item.filename}
          onLoad={() => setPreviewReady(true)}
          onError={() => setPreviewFailed(true)}
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
            previewReady ? "opacity-100" : "opacity-0"
          } ${className}`}
        />
      )}
    </>
  );
};

interface MediaTypeBadgeProps {
  item: MediaItemRecord;
  variant?: "grid" | "folder";
}

export const MediaTypeBadge: React.FC<MediaTypeBadgeProps> = ({
  item,
  variant = "grid",
}) => {
  const isVideo = item.mediaType === MediaType.VIDEO;
  const isAnimated = !isVideo && isAnimatedImage(item);
  const isSphere360 = !isVideo && !isAnimated && Boolean(item.isSphere360);
  const isRaw = !isVideo && !isAnimated && !isSphere360 && isRawImage(item);

  if (!isVideo && !isAnimated && !isSphere360 && !isRaw) return null;

  const duration = isVideo ? formatMediaDuration(item.durationSeconds) : null;
  const isGif =
    item.mimeType.toLowerCase() === "image/gif" ||
    item.filename.toLowerCase().endsWith(".gif");
  const label = isVideo
    ? duration ?? "Video"
    : isGif
      ? "GIF"
      : isAnimated
        ? "ANIM"
        : isSphere360
          ? "360°"
          : "RAW";
  const showPlayIcon = isVideo || isAnimated;

  const containerClass =
    variant === "folder"
      ? "pointer-events-none absolute bottom-2 right-2 z-10 flex items-center gap-1 rounded-full bg-media-badge px-2 py-0.5 text-[10px] font-semibold text-media-badge-foreground backdrop-blur-xs"
      : "pointer-events-none absolute bottom-1.5 right-1.5 z-10 flex items-center gap-1 rounded bg-media-badge px-1.5 py-0.5 text-[10px] font-medium text-media-badge-foreground backdrop-blur-xs";

  return (
    <div className={containerClass}>
      {showPlayIcon && <Play className="h-2.5 w-2.5 fill-current" />}
      {isSphere360 && <Compass className="h-2.5 w-2.5" />}
      <span>{label}</span>
    </div>
  );
};
