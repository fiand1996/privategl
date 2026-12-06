import {
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";

interface LightboxVideoPlayerProps {
  src: string;
  videoPreparing: boolean;
  controlsDisabled?: boolean;
  onVideoReady: () => void;
  onVideoEnded: () => void;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Custom lightbox video player with seek bar, buffered indicator, mute, and fullscreen controls.
 */
export const LightboxVideoPlayer: React.FC<LightboxVideoPlayerProps> = ({
  src,
  videoPreparing,
  controlsDisabled = false,
  onVideoReady,
  onVideoEnded,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [muted, setMuted] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 2600);
  }, [clearHideTimer]);

  useEffect(() => {
    setPlaying(false);
    setDuration(0);
    setCurrentTime(0);
    setBufferedEnd(0);
    setIsScrubbing(false);
    setScrubTime(0);
    revealControls();
  }, [src, revealControls]);

  useEffect(() => clearHideTimer, [clearHideTimer]);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealControls();
  }, [revealControls]);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
    revealControls();
  }, [revealControls]);

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
    revealControls();
  }, [revealControls]);

  useEffect(() => {
    if (controlsDisabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const tag = active?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        tag === "BUTTON" ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controlsDisabled, togglePlay, toggleMute]);

  const updateBuffered = () => {
    const video = videoRef.current;
    if (!video || video.buffered.length === 0) return;
    setBufferedEnd(video.buffered.end(video.buffered.length - 1));
  };

  const commitSeek = (nextTime: number) => {
    const video = videoRef.current;
    const clamped =
      duration > 0 ? Math.max(0, Math.min(duration, nextTime)) : 0;
    if (video) {
      video.currentTime = clamped;
    }
    setCurrentTime(clamped);
    setScrubTime(clamped);
    setIsScrubbing(false);
    revealControls();
  };

  const displayedTime = isScrubbing ? scrubTime : currentTime;
  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (displayedTime / duration) * 100)) : 0;
  const bufferedPct =
    duration > 0 ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;
  const showHud = controlsVisible || !playing || isScrubbing;

  return (
    <div
      ref={containerRef}
      onMouseMove={revealControls}
      onPointerDown={revealControls}
      onMouseLeave={() => {
        if (playing && !isScrubbing) {
          clearHideTimer();
          setControlsVisible(false);
        }
      }}
      className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl shadow-2xl"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        src={src}
        onClick={(e) => {
          e.stopPropagation();
          togglePlay();
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          toggleFullscreen();
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDuration(Number.isFinite(v.duration) ? v.duration : 0);
          setMuted(v.muted);
        }}
        onLoadedData={onVideoReady}
        onCanPlay={onVideoReady}
        onError={onVideoReady}
        onTimeUpdate={(e) => {
          if (!isScrubbing) {
            setCurrentTime(e.currentTarget.currentTime);
          }
          updateBuffered();
        }}
        onProgress={updateBuffered}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onEnded={() => {
          setPlaying(false);
          onVideoEnded();
        }}
        className="max-h-[calc(100vh-11rem)] sm:max-h-[calc(100vh-8rem)] max-w-full object-contain outline-none cursor-pointer"
      />

      {videoPreparing && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-border-default bg-elevated/92 px-3.5 py-1.5 text-[11px] font-medium text-content-primary shadow-lg backdrop-blur-md flex items-center gap-2 whitespace-nowrap">
          <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
          <span>Preparing web-compatible video stream...</span>
        </div>
      )}

      {!playing && !videoPreparing && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label="Play video"
          className="absolute inset-0 m-auto h-14 w-14 rounded-full bg-media-badge text-media-badge-foreground border border-border-default backdrop-blur-md flex items-center justify-center shadow-xl hover:scale-105 transition-transform cursor-pointer"
        >
          <Play className="h-6 w-6 fill-current ml-0.5" />
        </button>
      )}

      {/* Video Control & Seek Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`absolute bottom-2.5 left-2.5 right-2.5 z-10 rounded-xl bg-media-badge text-media-badge-foreground border border-border-default backdrop-blur-md px-2.5 py-1.5 shadow-lg transition-opacity duration-200 ${
          showHud ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playing ? "Pause video" : "Play video"}
            className="h-7 w-7 shrink-0 rounded-lg flex items-center justify-center hover:bg-surface-hover/25 transition-colors cursor-pointer"
          >
            {playing ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current ml-0.5" />
            )}
          </button>

          <span className="text-[11px] font-medium tabular-nums shrink-0 opacity-90">
            {formatDuration(displayedTime)}
          </span>

          <div className="relative flex-1 h-5 flex items-center group/seek">
            <div className="relative w-full h-1.5 group-hover/seek:h-2 transition-all rounded-full bg-content-muted/35 overflow-hidden">
              <div
                className="absolute inset-y-0 left-0 bg-content-muted/55 rounded-full"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-accent rounded-full"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-accent shadow-sm transition-transform group-hover/seek:scale-115"
              style={{ left: `${progressPct}%` }}
            />
            <input
              type="range"
              aria-label="Seek video"
              min={0}
              max={duration > 0 ? duration : 0}
              step={0.05}
              value={displayedTime}
              disabled={duration <= 0}
              onPointerDown={() => {
                setIsScrubbing(true);
                setScrubTime(currentTime);
                clearHideTimer();
              }}
              onChange={(e) => {
                const val = Number(e.target.value);
                setIsScrubbing(true);
                setScrubTime(val);
              }}
              onPointerUp={(e) => commitSeek(Number(e.currentTarget.value))}
              onPointerCancel={() => setIsScrubbing(false)}
              onBlur={() => setIsScrubbing(false)}
              onKeyUp={(e) => commitSeek(Number(e.currentTarget.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
            />
          </div>

          <span className="text-[11px] font-medium tabular-nums shrink-0 opacity-75">
            {formatDuration(duration)}
          </span>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? "Unmute video" : "Mute video"}
            className="h-7 w-7 shrink-0 rounded-lg flex items-center justify-center hover:bg-surface-hover/25 transition-colors cursor-pointer"
          >
            {muted ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen video"}
            className="h-7 w-7 shrink-0 rounded-lg flex items-center justify-center hover:bg-surface-hover/25 transition-colors cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
