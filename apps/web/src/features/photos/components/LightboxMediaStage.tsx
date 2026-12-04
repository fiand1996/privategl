import { MediaItemRecord } from "@repo/contracts";
import { ChevronLeft, ChevronRight, Focus, Loader2 } from "lucide-react";
import React, { Suspense, lazy, useRef, useState } from "react";
import { RegionCropBox } from "../utils/lightboxFormatters";

const Panorama360Viewer = lazy(() =>
  import("./Panorama360Viewer").then((m) => ({ default: m.Panorama360Viewer })),
);

interface LightboxMediaStageProps {
  photo: MediaItemRecord;
  fileUrl: string;
  isVideo: boolean;
  is360Active: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  currentIndex: number;
  totalPhotos: number;
  zoomLevel: number;
  panOffset: { x: number; y: number };
  regionMode: boolean;
  regionBox: RegionCropBox | null;
  videoPreparing: boolean;
  slideshowPlaying: boolean;
  slideshowIntervalSec: number;
  onPrev: () => void;
  onNext: () => void;
  onZoomChange: (nextZoom: number) => void;
  onPanOffsetChange: React.Dispatch<
    React.SetStateAction<{ x: number; y: number }>
  >;
  onVideoReady: () => void;
  onVideoEnded: () => void;
  onRegionBoxChange: React.Dispatch<React.SetStateAction<RegionCropBox | null>>;
  onSearchRegion: () => void;
  onCancelRegionMode: () => void;
  onExit360: () => void;
  onPauseSlideshow: () => void;
}

export const LightboxMediaStage: React.FC<LightboxMediaStageProps> = ({
  photo,
  fileUrl,
  isVideo,
  is360Active,
  hasPrev,
  hasNext,
  currentIndex,
  totalPhotos,
  zoomLevel,
  panOffset,
  regionMode,
  regionBox,
  videoPreparing,
  slideshowPlaying,
  slideshowIntervalSec,
  onPrev,
  onNext,
  onZoomChange,
  onPanOffsetChange,
  onVideoReady,
  onVideoEnded,
  onRegionBoxChange,
  onSearchRegion,
  onCancelRegionMode,
  onExit360,
  onPauseSlideshow,
}) => {
  const [isPanning, setIsPanning] = useState(false);
  const mediaCanvasRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const regionDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);

  const getNormalizedImagePoint = (clientX: number, clientY: number) => {
    const imgEl = imgRef.current;
    if (!imgEl) return null;
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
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

  return (
    <div
      ref={mediaCanvasRef}
      onWheel={(e) => {
        if (isVideo || regionMode || is360Active) return;
        if (Math.abs(e.deltaY) < 2) return;
        const delta = e.deltaY < 0 ? 0.25 : -0.25;
        const nextZoom = Math.max(0.5, Math.min(4, Number((zoomLevel + delta).toFixed(2))));
        if (nextZoom === zoomLevel) return;

        if (nextZoom <= 1) {
          onPanOffsetChange({ x: 0, y: 0 });
        } else if (mediaCanvasRef.current) {
          const rect = mediaCanvasRef.current.getBoundingClientRect();
          const cursorX = e.clientX - rect.left - rect.width / 2;
          const cursorY = e.clientY - rect.top - rect.height / 2;
          const scaleRatio = nextZoom / zoomLevel;
          onPanOffsetChange((prev) => ({
            x: cursorX - (cursorX - prev.x) * scaleRatio,
            y: cursorY - (cursorY - prev.y) * scaleRatio,
          }));
        }
        onZoomChange(nextZoom);
      }}
      onPointerDown={(e) => {
        if (isVideo || regionMode || is360Active || zoomLevel <= 1) return;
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
        onPanOffsetChange({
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
        if (isVideo || regionMode || is360Active) return;
        if ((e.target as HTMLElement).closest("button")) return;
        if (zoomLevel > 1) {
          onZoomChange(1);
          onPanOffsetChange({ x: 0, y: 0 });
        } else if (mediaCanvasRef.current) {
          const rect = mediaCanvasRef.current.getBoundingClientRect();
          const cursorX = e.clientX - rect.left - rect.width / 2;
          const cursorY = e.clientY - rect.top - rect.height / 2;
          const nextZoom = 2;
          onZoomChange(nextZoom);
          onPanOffsetChange({
            x: cursorX * (1 - nextZoom),
            y: cursorY * (1 - nextZoom),
          });
        }
      }}
      className={`flex-1 min-w-0 flex items-center justify-center p-4 sm:p-6 overflow-hidden relative transition-all duration-200 touch-none ${
        !isVideo && !is360Active && zoomLevel > 1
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
          onClick={onPrev}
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
          onClick={onNext}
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
            onLoadedData={onVideoReady}
            onCanPlay={onVideoReady}
            onError={onVideoReady}
            onEnded={onVideoEnded}
            className="max-h-full max-w-full rounded-xl shadow-2xl object-contain outline-none"
          />
          {videoPreparing && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-border-default bg-elevated/92 px-3.5 py-1.5 text-[11px] font-medium text-content-primary shadow-lg backdrop-blur-md flex items-center gap-2 whitespace-nowrap">
              <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
              <span>Preparing web-compatible video stream...</span>
            </div>
          )}
        </div>
      ) : is360Active ? (
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center">
              <div className="flex items-center gap-2 rounded-full border border-border-default bg-elevated/90 px-4 py-2 text-xs font-medium text-content-primary shadow-xl">
                <Loader2 className="h-4 w-4 animate-spin text-accent" />
                <span>Initializing 360° viewer...</span>
              </div>
            </div>
          }
        >
          <Panorama360Viewer
            photoId={photo.id}
            updatedAt={photo.updatedAt}
            filename={photo.filename}
            fallbackUrl={fileUrl}
            hideHud={slideshowPlaying}
            onExit360={onExit360}
          />
        </Suspense>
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
            onRegionBoxChange({ x: pt.x, y: pt.y, width: 0, height: 0 });
          }}
          onPointerMove={(e) => {
            const drag = regionDragRef.current;
            if (!drag || drag.pointerId !== e.pointerId) return;
            const pt = getNormalizedImagePoint(e.clientX, e.clientY);
            if (!pt) return;
            onRegionBoxChange({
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
            onRegionBoxChange((prev) =>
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
          {regionBoxPixelStyle &&
            regionBoxPixelStyle.width > 0 &&
            regionBoxPixelStyle.height > 0 && (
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
                onClick={onSearchRegion}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent text-accent-foreground px-3 py-1 font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Focus className="h-3.5 w-3.5" />
                <span>Search Region</span>
              </button>
              <button
                type="button"
                onClick={() => onRegionBoxChange(null)}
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
            onClick={onCancelRegionMode}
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
            {currentIndex >= 0 ? `${currentIndex + 1} / ${totalPhotos}` : "Slideshow"}
          </span>
          <span className="text-content-muted">
            · {isVideo ? "Playing video" : `${slideshowIntervalSec}s`}
          </span>
          <button
            type="button"
            onClick={onPauseSlideshow}
            className="ml-1 rounded-full bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-content-secondary hover:text-content-primary cursor-pointer transition-colors"
            title="Pause Slideshow (Space / S)"
          >
            Pause
          </button>
        </div>
      )}
    </div>
  );
};
