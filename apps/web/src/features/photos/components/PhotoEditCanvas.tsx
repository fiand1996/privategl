import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  Copy,
  Crop,
  Eraser,
  Eye,
  Loader2,
  Maximize2,
  RotateCcw,
  RotateCw,
  Save,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import {
  AiEditPreviewResult,
  EditPhotoResult,
  MediaItemRecord,
  PhotoAiEditAction,
  PhotoEditSaveMode,
  PromptEditProviderId,
  PromptEditProviderInfo,
} from "@repo/contracts";
import { Button } from "../../../common/components/ui/Button";
import { ConfirmDialog } from "../../../common/components/ui/ConfirmDialog";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

type RotationAngle = 0 | 90 | 180 | 270;
type AspectPresetId = "free" | "1:1" | "4:3" | "3:2" | "16:9";
type DragMode =
  | "move"
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w";

interface NormRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ASPECT_PRESETS: { id: AspectPresetId; label: string; ratio: number | null }[] = [
  { id: "free", label: "Free", ratio: null },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "3:2", label: "3:2", ratio: 3 / 2 },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
];

const OVERWRITE_BLOCKED_EXTS = new Set([
  ".cr2",
  ".cr3",
  ".nef",
  ".arw",
  ".dng",
  ".rw2",
  ".orf",
  ".pef",
  ".raf",
  ".bmp",
]);

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

export function isEditablePhotoFormat(filename: string): boolean {
  const ext = getExtension(filename);
  return [
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".avif",
    ".tiff",
    ".tif",
    ".gif",
    ".bmp",
    ".cr2",
    ".cr3",
    ".nef",
    ".arw",
    ".dng",
    ".rw2",
    ".orf",
    ".pef",
    ".raf",
  ].includes(ext);
}

interface PromptPreset {
  id: string;
  label: string;
  prompt: string;
  custom?: boolean;
}

const CUSTOM_PRESETS_STORAGE_KEY = "privategl_prompt_edit_presets";

const BUILTIN_PROMPT_PRESETS: PromptPreset[] = [
  {
    id: "clean-clutter",
    label: "Clean Clutter",
    prompt:
      "Remove distracting people and clutter in the background naturally while keeping the main subject and lighting unchanged.",
  },
  {
    id: "studio-light",
    label: "Studio Light",
    prompt:
      "Enhance lighting, dynamic range, and skin/texture clarity like a balanced studio portrait while keeping faces and natural details realistic.",
  },
  {
    id: "golden-hour",
    label: "Golden Hour",
    prompt:
      "Apply warm golden hour sunlight with soft natural shadows while preserving the subject and composition.",
  },
  {
    id: "portrait-bokeh",
    label: "Portrait Bokeh",
    prompt:
      "Keep the foreground subject sharp and apply natural shallow depth-of-field bokeh blur to the background.",
  },
  {
    id: "bw-film",
    label: "35mm B&W Film",
    prompt:
      "Convert to timeless high-contrast black and white 35mm film photography with subtle natural grain.",
  },
  {
    id: "restore-photo",
    label: "Restore Photo",
    prompt:
      "Clean up scratches, compression artifacts, and noise while sharpening natural details of the original photo.",
  },
];

function loadCustomPromptPresets(): PromptPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is { id: string; label: string; prompt: string } =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as { id?: unknown }).id === "string" &&
          typeof (item as { label?: unknown }).label === "string" &&
          typeof (item as { prompt?: unknown }).prompt === "string",
      )
      .slice(0, 12)
      .map((item) => ({ ...item, custom: true }));
  } catch {
    return [];
  }
}

function persistCustomPromptPresets(presets: PromptPreset[]): void {
  try {
    const serializable = presets.map(({ id, label, prompt }) => ({
      id,
      label,
      prompt,
    }));
    localStorage.setItem(
      CUSTOM_PRESETS_STORAGE_KEY,
      JSON.stringify(serializable),
    );
  } catch {
    // ignore storage quota errors
  }
}

interface PhotoEditCanvasProps {
  photo: MediaItemRecord;
  fileUrl: string;
  onCancel: () => void;
  onSaved: (result: EditPhotoResult) => void;
}

export const PhotoEditCanvas: React.FC<PhotoEditCanvasProps> = ({
  photo,
  fileUrl,
  onCancel,
  onSaved,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();
  const stageRef = useRef<HTMLDivElement>(null);

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 800,
    height: 600,
  });
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>({
    width: photo.width || 1,
    height: photo.height || 1,
  });
  const [imageLoaded, setImageLoaded] = useState(false);

  const [rotation, setRotation] = useState<RotationAngle>(0);
  const [aspectPreset, setAspectPreset] = useState<AspectPresetId>("free");
  const [crop, setCrop] = useState<NormRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [mlOnline, setMlOnline] = useState<boolean | null>(null);
  const [promptProviders, setPromptProviders] = useState<PromptEditProviderInfo[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<PromptEditProviderId | "">("");
  const [promptBarOpen, setPromptBarOpen] = useState(false);
  const [promptInput, setPromptInput] = useState("");
  const [customPresets, setCustomPresets] = useState<PromptPreset[]>(
    loadCustomPromptPresets,
  );
  const [savingPresetOpen, setSavingPresetOpen] = useState(false);
  const [presetLabelInput, setPresetLabelInput] = useState("");
  const [aiBusyAction, setAiBusyAction] = useState<PhotoAiEditAction | null>(null);
  const [aiPreview, setAiPreview] = useState<AiEditPreviewResult | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const [savingMode, setSavingMode] = useState<PhotoEditSaveMode | null>(null);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    api.photos
      .getEditCapabilities()
      .then((caps) => {
        if (!mounted) return;
        setMlOnline(caps.localMlOnline);
        setPromptProviders(caps.promptProviders);
        const firstConfigured = caps.promptProviders.find((p) => p.configured);
        if (firstConfigured) {
          setSelectedProvider(firstConfigured.id);
        }
      })
      .catch(() => {
        if (mounted) {
          setMlOnline(false);
          setPromptProviders([]);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const configuredProviders = useMemo(
    () => promptProviders.filter((p) => p.configured),
    [promptProviders],
  );
  const hasPromptProvider = configuredProviders.length > 0;

  const ext = getExtension(photo.filename);
  const baseCanOverwrite = !OVERWRITE_BLOCKED_EXTS.has(ext);
  const canOverwrite = aiPreview ? aiPreview.supportsOverwrite : baseCanOverwrite;
  const isRaw = OVERWRITE_BLOCKED_EXTS.has(ext) && ext !== ".bmp";
  const originalPreviewSrc = isRaw
    ? api.photos.getThumbnailUrl(photo.id, "large", photo.updatedAt)
    : fileUrl;
  const aiPreviewSrc = aiPreview
    ? api.photos.getAiEditPreviewUrl(photo.id, aiPreview.previewToken)
    : null;
  const previewSrc = aiPreviewSrc || originalPreviewSrc;

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rotatedNatural = useMemo(() => {
    const swapped = rotation === 90 || rotation === 270;
    return {
      width: swapped ? naturalSize.height : naturalSize.width,
      height: swapped ? naturalSize.width : naturalSize.height,
    };
  }, [naturalSize, rotation]);

  const displayBox = useMemo(() => {
    const maxW = Math.max(120, stageSize.width - 48);
    const maxH = Math.max(120, stageSize.height - 48);
    const scale = Math.min(
      maxW / Math.max(1, rotatedNatural.width),
      maxH / Math.max(1, rotatedNatural.height)
    );
    return {
      width: Math.max(1, Math.round(rotatedNatural.width * scale)),
      height: Math.max(1, Math.round(rotatedNatural.height * scale)),
    };
  }, [stageSize, rotatedNatural]);

  const isCropped =
    crop.x > 0.002 || crop.y > 0.002 || crop.w < 0.998 || crop.h < 0.998;
  const hasChanges = Boolean(aiPreview) || rotation !== 0 || isCropped;

  const outputPixels = useMemo(() => {
    return {
      width: Math.max(1, Math.round(crop.w * rotatedNatural.width)),
      height: Math.max(1, Math.round(crop.h * rotatedNatural.height)),
    };
  }, [crop, rotatedNatural]);

  const rotateBy = useCallback((delta: 90 | -90) => {
    setRotation((prev) => (((prev + delta + 360) % 360) as RotationAngle));
    setCrop((prev) => {
      // Transform normalized crop box alongside 90deg clockwise / counter-clockwise rotation
      if (delta === 90) {
        return {
          x: Math.max(0, 1 - prev.y - prev.h),
          y: prev.x,
          w: prev.h,
          h: prev.w,
        };
      }
      return {
        x: prev.y,
        y: Math.max(0, 1 - prev.x - prev.w),
        w: prev.h,
        h: prev.w,
      };
    });
  }, []);

  const applyAspectPreset = useCallback(
    (presetId: AspectPresetId) => {
      setAspectPreset(presetId);
      const preset = ASPECT_PRESETS.find((p) => p.id === presetId);
      if (!preset || !preset.ratio) return;

      const targetRatio = preset.ratio;
      const boxW = displayBox.width;
      const boxH = displayBox.height;

      let pxW = crop.w * boxW;
      let pxH = pxW / targetRatio;
      if (pxH > boxH) {
        pxH = boxH;
        pxW = pxH * targetRatio;
      }
      if (pxW > boxW) {
        pxW = boxW;
        pxH = pxW / targetRatio;
      }

      const cx = (crop.x + crop.w / 2) * boxW;
      const cy = (crop.y + crop.h / 2) * boxH;
      const pxX = Math.max(0, Math.min(boxW - pxW, cx - pxW / 2));
      const pxY = Math.max(0, Math.min(boxH - pxH, cy - pxH / 2));

      setCrop({
        x: pxX / boxW,
        y: pxY / boxH,
        w: pxW / boxW,
        h: pxH / boxH,
      });
    },
    [crop, displayBox]
  );

  const handleReset = useCallback(() => {
    setRotation(0);
    setAspectPreset("free");
    setCrop({ x: 0, y: 0, w: 1, h: 1 });
    setAiPreview(null);
    setShowBefore(false);
    setNaturalSize({
      width: photo.width || 1,
      height: photo.height || 1,
    });
  }, [photo.height, photo.width]);

  const allPromptPresets = useMemo(
    () => [...BUILTIN_PROMPT_PRESETS, ...customPresets],
    [customPresets],
  );

  const handleSaveCustomPreset = useCallback(() => {
    const trimmedPrompt = promptInput.trim();
    const trimmedLabel = presetLabelInput.trim();
    if (!trimmedPrompt || !trimmedLabel) return;

    const next: PromptPreset[] = [
      ...customPresets.filter(
        (p) => p.label.toLowerCase() !== trimmedLabel.toLowerCase(),
      ),
      {
        id: `custom-${Date.now()}`,
        label: trimmedLabel.slice(0, 28),
        prompt: trimmedPrompt,
        custom: true,
      },
    ].slice(-12);

    setCustomPresets(next);
    persistCustomPromptPresets(next);
    setPresetLabelInput("");
    setSavingPresetOpen(false);
    toastSuccess(`Saved preset "${trimmedLabel}"`);
  }, [customPresets, presetLabelInput, promptInput, toastSuccess]);

  const handleDeleteCustomPreset = useCallback(
    (presetId: string) => {
      const next = customPresets.filter((p) => p.id !== presetId);
      setCustomPresets(next);
      persistCustomPromptPresets(next);
    },
    [customPresets],
  );

  const handleRunAiEdit = useCallback(
    async (action: PhotoAiEditAction) => {
      if (aiBusyAction || savingMode) return;
      const trimmedPrompt = promptInput.trim();
      if (action === PhotoAiEditAction.PROMPT_EDIT && !trimmedPrompt) {
        toastError("Please enter an edit prompt first");
        return;
      }

      setAiBusyAction(action);
      try {
        const result = await api.photos.aiEditPreview(photo.id, {
          action,
          prompt:
            action === PhotoAiEditAction.PROMPT_EDIT ? trimmedPrompt : undefined,
          provider:
            action === PhotoAiEditAction.PROMPT_EDIT && selectedProvider
              ? selectedProvider
              : undefined,
          rotate: !aiPreview && rotation !== 0 ? rotation : undefined,
          crop:
            !aiPreview && isCropped
              ? {
                  left: Math.max(0, Math.round(crop.x * rotatedNatural.width)),
                  top: Math.max(0, Math.round(crop.y * rotatedNatural.height)),
                  width: Math.max(1, Math.round(crop.w * rotatedNatural.width)),
                  height: Math.max(1, Math.round(crop.h * rotatedNatural.height)),
                }
              : undefined,
        });
        setImageLoaded(false);
        setAiPreview(result);
        setShowBefore(false);
        setRotation(0);
        setAspectPreset("free");
        setCrop({ x: 0, y: 0, w: 1, h: 1 });
        setNaturalSize({ width: result.width, height: result.height });
        if (action !== PhotoAiEditAction.PROMPT_EDIT) {
          setMlOnline(true);
        }
        toastSuccess(
          action === PhotoAiEditAction.REMOVE_BACKGROUND
            ? "Background removed (preview ready)"
            : action === PhotoAiEditAction.PROMPT_EDIT
              ? `Edited with ${result.model} (preview ready)`
              : `Upscaled to ${result.width} × ${result.height} (preview ready)`,
        );
      } catch (err) {
        toastError(
          err instanceof Error ? err.message : "AI photo edit failed",
        );
      } finally {
        setAiBusyAction(null);
      }
    },
    [
      aiBusyAction,
      aiPreview,
      crop,
      isCropped,
      photo.id,
      promptInput,
      rotatedNatural.height,
      rotatedNatural.width,
      rotation,
      savingMode,
      selectedProvider,
      toastError,
      toastSuccess,
    ],
  );

  // Interactive crop drag & 8-handle resize in display pixel space
  const dragStateRef = useRef<{
    pointerId: number;
    mode: DragMode;
    startX: number;
    startY: number;
    startPx: { x: number; y: number; w: number; h: number };
  } | null>(null);

  const startDrag = (
    e: React.PointerEvent,
    mode: DragMode
  ) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startPx: {
        x: crop.x * displayBox.width,
        y: crop.y * displayBox.height,
        w: crop.w * displayBox.width,
        h: crop.h * displayBox.height,
      },
    };
  };

  const handleDragMove = (e: React.PointerEvent) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const maxW = displayBox.width;
    const maxH = displayBox.height;
    const minSize = Math.min(24, maxW, maxH);
    const ratio =
      ASPECT_PRESETS.find((p) => p.id === aspectPreset)?.ratio ?? null;

    const { x: sx, y: sy, w: sw, h: sh } = drag.startPx;

    if (drag.mode === "move") {
      const nextX = Math.max(0, Math.min(maxW - sw, sx + dx));
      const nextY = Math.max(0, Math.min(maxH - sh, sy + dy));
      setCrop({
        x: nextX / maxW,
        y: nextY / maxH,
        w: sw / maxW,
        h: sh / maxH,
      });
      return;
    }

    let left = sx;
    let top = sy;
    let right = sx + sw;
    let bottom = sy + sh;

    if (drag.mode.includes("w")) {
      left = Math.max(0, Math.min(right - minSize, sx + dx));
    }
    if (drag.mode.includes("e")) {
      right = Math.min(maxW, Math.max(left + minSize, sx + sw + dx));
    }
    if (drag.mode.includes("n")) {
      top = Math.max(0, Math.min(bottom - minSize, sy + dy));
    }
    if (drag.mode.includes("s")) {
      bottom = Math.min(maxH, Math.max(top + minSize, sy + sh + dy));
    }

    let nextW = right - left;
    let nextH = bottom - top;

    if (ratio) {
      const isVerticalEdgeOnly = drag.mode === "n" || drag.mode === "s";
      if (isVerticalEdgeOnly) {
        nextW = nextH * ratio;
        if (left + nextW > maxW) {
          nextW = maxW - left;
          nextH = nextW / ratio;
        }
      } else {
        nextH = nextW / ratio;
        if (drag.mode.includes("n")) {
          top = bottom - nextH;
          if (top < 0) {
            top = 0;
            nextH = bottom;
            nextW = nextH * ratio;
            if (drag.mode.includes("w")) left = right - nextW;
          }
        } else if (top + nextH > maxH) {
          nextH = maxH - top;
          nextW = nextH * ratio;
          if (drag.mode.includes("w")) left = right - nextW;
        }
      }
      if (left < 0) {
        left = 0;
        nextW = Math.min(nextW, right);
        nextH = nextW / ratio;
      }
    }

    setCrop({
      x: left / maxW,
      y: top / maxH,
      w: Math.max(minSize, nextW) / maxW,
      h: Math.max(minSize, nextH) / maxH,
    });
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      }
      dragStateRef.current = null;
    }
  };

  const executeSave = async (mode: PhotoEditSaveMode) => {
    if (!hasChanges || savingMode || aiBusyAction) return;
    setSavingMode(mode);
    try {
      const result = await api.photos.edit(photo.id, {
        mode,
        aiPreviewToken: aiPreview?.previewToken,
        rotate: rotation !== 0 ? rotation : undefined,
        crop: isCropped
          ? {
              left: Math.max(0, Math.round(crop.x * rotatedNatural.width)),
              top: Math.max(0, Math.round(crop.y * rotatedNatural.height)),
              width: Math.max(1, Math.round(crop.w * rotatedNatural.width)),
              height: Math.max(1, Math.round(crop.h * rotatedNatural.height)),
            }
          : undefined,
      });

      setConfirmOverwriteOpen(false);
      toastSuccess(
        mode === PhotoEditSaveMode.COPY
          ? `Saved edited copy: ${result.item.filename}`
          : "Photo updated on disk"
      );
      onSaved(result);
    } catch (err) {
      toastError(
        err instanceof Error ? err.message : "Failed to save edited photo"
      );
    } finally {
      setSavingMode(null);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmOverwriteOpen) return;
      const activeTag = document.activeElement?.tagName;
      const isTyping =
        activeTag === "INPUT" ||
        activeTag === "TEXTAREA" ||
        activeTag === "SELECT";

      if (e.key === "Escape") {
        e.stopPropagation();
        if (isTyping && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
          return;
        }
        onCancel();
      } else if (!isTyping && e.key.toLowerCase() === "r") {
        e.stopPropagation();
        rotateBy(90);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [confirmOverwriteOpen, onCancel, rotateBy]);

  const cropPx = {
    x: crop.x * displayBox.width,
    y: crop.y * displayBox.height,
    w: crop.w * displayBox.width,
    h: crop.h * displayBox.height,
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Editor Sub-Toolbar */}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 px-3 sm:px-4 py-2 border-b border-border-subtle bg-surface/90 backdrop-blur-md z-20">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-content-primary shrink-0">
              <Crop className="h-4 w-4 text-accent" />
              <span className="hidden sm:inline">Edit Photo</span>
            </div>
            <span className="text-[11px] font-mono text-content-muted px-2 py-0.5 rounded-full bg-muted border border-border-subtle whitespace-nowrap shrink-0">
              {outputPixels.width} × {outputPixels.height}
            </span>
            {rotation !== 0 && (
              <span className="text-[11px] font-mono text-accent px-2 py-0.5 rounded-full bg-accent-subtle whitespace-nowrap shrink-0">
                {rotation}°
              </span>
            )}
          </div>

          {/* Mobile Save Actions (single-line, right-aligned) */}
          <div className="flex lg:hidden items-center gap-1.5 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              disabled={Boolean(savingMode) || Boolean(aiBusyAction)}
              onClick={onCancel}
              className="whitespace-nowrap px-2"
              title="Cancel"
            >
              <X className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cancel</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={
                !hasChanges ||
                !imageLoaded ||
                Boolean(savingMode) ||
                Boolean(aiBusyAction)
              }
              isLoading={savingMode === PhotoEditSaveMode.COPY}
              onClick={() => void executeSave(PhotoEditSaveMode.COPY)}
              className="whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span className="sm:hidden">Copy</span>
              <span className="hidden sm:inline">Save as Copy</span>
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={
                !hasChanges ||
                !imageLoaded ||
                !canOverwrite ||
                Boolean(savingMode) ||
                Boolean(aiBusyAction)
              }
              isLoading={savingMode === PhotoEditSaveMode.OVERWRITE}
              onClick={() => setConfirmOverwriteOpen(true)}
              className="whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Overwrite</span>
            </Button>
          </div>
        </div>

        {/* Transform Controls (single-line horizontal scroll on mobile/tablet) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 lg:pb-0">
          <div className="flex shrink-0 items-center gap-1 bg-canvas/80 border border-border-subtle rounded-full p-0.5">
            <button
              type="button"
              onClick={() => rotateBy(-90)}
              className="h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium whitespace-nowrap text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
              title="Rotate Left 90°"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">-90°</span>
            </button>
            <button
              type="button"
              onClick={() => rotateBy(90)}
              className="h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium whitespace-nowrap text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
              title="Rotate Right 90° (R)"
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">+90°</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-0.5 bg-canvas/80 border border-border-subtle rounded-full p-0.5">
            {ASPECT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyAspectPreset(preset.id)}
                className={`h-7 px-2.5 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  aspectPreset === preset.id
                    ? "bg-accent text-accent-foreground"
                    : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1 bg-canvas/80 border border-border-subtle rounded-full p-0.5">
            <button
              type="button"
              disabled={
                mlOnline === false || Boolean(aiBusyAction) || Boolean(savingMode)
              }
              onClick={() =>
                void handleRunAiEdit(PhotoAiEditAction.REMOVE_BACKGROUND)
              }
              className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                aiPreview?.action === PhotoAiEditAction.REMOVE_BACKGROUND
                  ? "bg-accent-subtle text-accent"
                  : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
              }`}
              title={
                mlOnline === false
                  ? "ML service is offline"
                  : "Remove Background using local ML"
              }
            >
              {aiBusyAction === PhotoAiEditAction.REMOVE_BACKGROUND ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Eraser className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Remove BG</span>
            </button>
            <button
              type="button"
              disabled={
                mlOnline === false || Boolean(aiBusyAction) || Boolean(savingMode)
              }
              onClick={() => void handleRunAiEdit(PhotoAiEditAction.UPSCALE)}
              className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                aiPreview?.action === PhotoAiEditAction.UPSCALE
                  ? "bg-accent-subtle text-accent"
                  : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
              }`}
              title={
                mlOnline === false
                  ? "ML service is offline"
                  : "Upscale 2x using local ML"
              }
            >
              {aiBusyAction === PhotoAiEditAction.UPSCALE ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Upscale</span>
            </button>
            <button
              type="button"
              disabled={Boolean(aiBusyAction) || Boolean(savingMode)}
              onClick={() => setPromptBarOpen((open) => !open)}
              className={`h-7 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                promptBarOpen ||
                aiPreview?.action === PhotoAiEditAction.PROMPT_EDIT
                  ? "bg-accent-subtle text-accent"
                  : "text-content-secondary hover:text-content-primary hover:bg-surface-hover"
              }`}
              title="Prompt-based AI edit via external API"
            >
              {aiBusyAction === PhotoAiEditAction.PROMPT_EDIT ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">Prompt</span>
            </button>
          </div>

          {aiPreview && (
            <button
              type="button"
              onClick={() => setShowBefore((prev) => !prev)}
              className={`h-8 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium border transition-colors cursor-pointer ${
                showBefore
                  ? "bg-accent text-accent-foreground border-accent"
                  : "bg-canvas/80 border-border-subtle text-content-secondary hover:text-content-primary hover:bg-surface-hover"
              }`}
              title="Toggle Before / After AI comparison"
            >
              <Eye className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                {showBefore ? "Original" : "Compare"}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!hasChanges || Boolean(savingMode) || Boolean(aiBusyAction)}
            onClick={handleReset}
            className="h-8 px-2.5 rounded-full flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap text-content-secondary hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-40"
            title="Reset all edits"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Reset</span>
          </button>
        </div>

        {/* Desktop Save Actions */}
        <div className="hidden lg:flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            disabled={Boolean(savingMode) || Boolean(aiBusyAction)}
            onClick={onCancel}
          >
            <X className="h-3.5 w-3.5" />
            <span>Cancel</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={
              !hasChanges ||
              !imageLoaded ||
              Boolean(savingMode) ||
              Boolean(aiBusyAction)
            }
            isLoading={savingMode === PhotoEditSaveMode.COPY}
            onClick={() => void executeSave(PhotoEditSaveMode.COPY)}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>Save as Copy</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={
              !hasChanges ||
              !imageLoaded ||
              !canOverwrite ||
              Boolean(savingMode) ||
              Boolean(aiBusyAction)
            }
            isLoading={savingMode === PhotoEditSaveMode.OVERWRITE}
            onClick={() => setConfirmOverwriteOpen(true)}
            title={
              canOverwrite
                ? "Replace original file on disk"
                : aiPreview?.action === PhotoAiEditAction.REMOVE_BACKGROUND
                  ? "Transparent background outputs as PNG; use Save as Copy"
                  : aiPreview?.action === PhotoAiEditAction.PROMPT_EDIT
                    ? "Prompt-edited photos must be saved as a copy"
                    : "Camera RAW / BMP files cannot be overwritten directly"
            }
          >
            <Save className="h-3.5 w-3.5" />
            <span>Overwrite</span>
          </Button>
        </div>
      </div>

      {/* Collapsible External Prompt Edit Bar */}
      {promptBarOpen && (
        <div className="shrink-0 flex flex-col gap-2 px-4 py-2.5 border-b border-border-subtle bg-elevated/95 backdrop-blur-md z-10">
          {hasPromptProvider ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {configuredProviders.length > 1 ? (
                  <select
                    value={selectedProvider}
                    onChange={(e) =>
                      setSelectedProvider(e.target.value as PromptEditProviderId)
                    }
                    disabled={Boolean(aiBusyAction) || Boolean(savingMode)}
                    aria-label="Prompt Edit Provider"
                    className="h-8 rounded-full border border-border-subtle bg-canvas px-3 text-xs font-medium text-content-primary focus:border-accent focus:outline-none cursor-pointer"
                  >
                    {configuredProviders.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent-subtle text-accent border border-accent-border px-2.5 py-1 text-[11px] font-medium shrink-0">
                    <Sparkles className="h-3 w-3" />
                    <span>{configuredProviders[0]?.label}</span>
                  </span>
                )}
                <input
                  type="text"
                  value={promptInput}
                  onChange={(e) => setPromptInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleRunAiEdit(PhotoAiEditAction.PROMPT_EDIT);
                    }
                  }}
                  disabled={Boolean(aiBusyAction) || Boolean(savingMode)}
                  placeholder="Describe how to edit this photo (or pick a preset below)..."
                  className="min-w-0 flex-1 h-8 rounded-full border border-border-subtle bg-canvas px-3.5 text-xs text-content-primary placeholder:text-content-subtle focus:border-accent focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!promptInput.trim() || Boolean(aiBusyAction)}
                  onClick={() => setSavingPresetOpen((prev) => !prev)}
                  className="h-8 px-2.5 rounded-full inline-flex items-center gap-1 border border-border-subtle bg-surface hover:bg-surface-hover text-xs font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title="Save current prompt as custom preset"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Save Preset</span>
                </button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={
                    !promptInput.trim() ||
                    Boolean(aiBusyAction) ||
                    Boolean(savingMode)
                  }
                  isLoading={aiBusyAction === PhotoAiEditAction.PROMPT_EDIT}
                  onClick={() =>
                    void handleRunAiEdit(PhotoAiEditAction.PROMPT_EDIT)
                  }
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Apply Prompt</span>
                </Button>
              </div>

              {savingPresetOpen && (
                <div className="flex flex-wrap items-center gap-2 pl-1">
                  <span className="text-[11px] text-content-muted">
                    Preset name:
                  </span>
                  <input
                    type="text"
                    value={presetLabelInput}
                    maxLength={28}
                    onChange={(e) => setPresetLabelInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveCustomPreset();
                      }
                    }}
                    placeholder="e.g. Warm Portrait"
                    className="h-7 w-44 rounded-full border border-border-subtle bg-canvas px-3 text-xs text-content-primary placeholder:text-content-subtle focus:border-accent focus:outline-none"
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!presetLabelInput.trim() || !promptInput.trim()}
                    onClick={handleSaveCustomPreset}
                  >
                    <span>Save</span>
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavingPresetOpen(false);
                      setPresetLabelInput("");
                    }}
                    className="text-xs text-content-muted hover:text-content-primary px-1.5 py-1 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Quick Prompt Presets */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {allPromptPresets.map((preset) => {
                  const isActive = promptInput.trim() === preset.prompt;
                  return (
                    <span
                      key={preset.id}
                      className={`inline-flex items-center rounded-full border text-[11px] font-medium shrink-0 transition-colors ${
                        isActive
                          ? "bg-accent-subtle border-accent-border text-accent"
                          : "bg-surface border-border-subtle text-content-secondary hover:bg-surface-hover hover:text-content-primary"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={Boolean(aiBusyAction) || Boolean(savingMode)}
                        onClick={() => setPromptInput(preset.prompt)}
                        className="px-2.5 py-1 cursor-pointer disabled:opacity-40"
                        title={preset.prompt}
                      >
                        {preset.label}
                      </button>
                      {preset.custom && (
                        <button
                          type="button"
                          onClick={() => handleDeleteCustomPreset(preset.id)}
                          className="pr-2 pl-0.5 py-1 text-content-muted hover:text-danger cursor-pointer"
                          title={`Delete preset "${preset.label}"`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="text-xs text-content-muted">
              Prompt-based editing is disabled. Set{" "}
              <code className="font-mono text-content-secondary">
                GEMINI_API_KEY
              </code>{" "}
              or{" "}
              <code className="font-mono text-content-secondary">FAL_KEY</code>{" "}
              in{" "}
              <code className="font-mono text-content-secondary">
                apps/api/.env
              </code>{" "}
              and restart the API server to enable it.
            </p>
          )}
        </div>
      )}

      {/* Interactive Crop & Rotate Stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 flex items-center justify-center p-6 overflow-hidden bg-canvas/95 relative"
      >
        <div
          style={{ width: displayBox.width, height: displayBox.height }}
          className={`relative overflow-hidden shadow-2xl rounded-sm select-none touch-none ${
            aiPreview?.action === PhotoAiEditAction.REMOVE_BACKGROUND && !showBefore
              ? "bg-checkerboard"
              : "bg-surface"
          }`}
        >
          <img
            src={previewSrc}
            alt={photo.filename}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalSize({
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                });
                setImageLoaded(true);
              }
            }}
            style={
              rotation === 90 || rotation === 270
                ? {
                    position: "absolute",
                    left: "50%",
                    top: "50%",
                    width: displayBox.height,
                    height: displayBox.width,
                    maxWidth: "none",
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                  }
                : {
                    width: displayBox.width,
                    height: displayBox.height,
                    transform: rotation === 180 ? "rotate(180deg)" : undefined,
                  }
            }
            className="pointer-events-none select-none object-fill"
          />

          {showBefore && aiPreviewSrc && (
            <img
              src={originalPreviewSrc}
              alt={`${photo.filename} original`}
              draggable={false}
              className="pointer-events-none select-none object-contain absolute inset-0 w-full h-full bg-surface"
            />
          )}

          {/* Outer Dimmed Scrims (4 rects using semantic overlay token) */}
          <div
            className="pointer-events-none absolute left-0 right-0 top-0 bg-overlay/75"
            style={{ height: cropPx.y }}
          />
          <div
            className="pointer-events-none absolute left-0 right-0 bottom-0 bg-overlay/75"
            style={{ height: Math.max(0, displayBox.height - (cropPx.y + cropPx.h)) }}
          />
          <div
            className="pointer-events-none absolute left-0 bg-overlay/75"
            style={{ top: cropPx.y, height: cropPx.h, width: cropPx.x }}
          />
          <div
            className="pointer-events-none absolute right-0 bg-overlay/75"
            style={{
              top: cropPx.y,
              height: cropPx.h,
              width: Math.max(0, displayBox.width - (cropPx.x + cropPx.w)),
            }}
          />

          {/* Draggable Crop Box */}
          <div
            onPointerDown={(e) => startDrag(e, "move")}
            onPointerMove={handleDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            style={{
              left: cropPx.x,
              top: cropPx.y,
              width: cropPx.w,
              height: cropPx.h,
            }}
            className="absolute border-2 border-content-primary cursor-move"
          >
            {/* Rule of thirds grid */}
            <div className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-content-primary/35" />
            <div className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-content-primary/35" />
            <div className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-content-primary/35" />
            <div className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-content-primary/35" />

            {/* Corner & Edge Resize Handles */}
            {(
              [
                { mode: "nw", cls: "-top-1.5 -left-1.5 cursor-nwse-resize" },
                { mode: "ne", cls: "-top-1.5 -right-1.5 cursor-nesw-resize" },
                { mode: "sw", cls: "-bottom-1.5 -left-1.5 cursor-nesw-resize" },
                { mode: "se", cls: "-bottom-1.5 -right-1.5 cursor-nwse-resize" },
                { mode: "n", cls: "-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize" },
                { mode: "s", cls: "-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize" },
                { mode: "w", cls: "top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize" },
                { mode: "e", cls: "top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize" },
              ] as const
            ).map((handle) => (
              <div
                key={handle.mode}
                onPointerDown={(e) => startDrag(e, handle.mode)}
                onPointerMove={handleDragMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                className={`absolute h-3 w-3 rounded-full bg-accent border border-content-primary shadow-sm ${handle.cls}`}
              />
            ))}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmOverwriteOpen}
        onClose={() => setConfirmOverwriteOpen(false)}
        onConfirm={() => void executeSave(PhotoEditSaveMode.OVERWRITE)}
        title="Overwrite Original File?"
        description={`"${photo.filename}" on disk will be replaced with your edited version (${outputPixels.width} × ${outputPixels.height}). If you want to keep the original, choose "Save as Copy" instead.`}
        confirmLabel="Overwrite File"
        isDestructive={true}
        isLoading={savingMode === PhotoEditSaveMode.OVERWRITE}
      />
    </div>
  );
};
