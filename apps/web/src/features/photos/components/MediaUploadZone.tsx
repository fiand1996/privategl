import React, { useCallback, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { MediaItemRecord } from "@repo/contracts";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

export interface UploadQueueItem {
  id: string;
  filename: string;
  progress: number;
  status: "uploading" | "done" | "error";
  error?: string;
}

export interface UploadTargetLocation {
  libraryId: string;
  path?: string;
}

interface UseMediaUploadOptions {
  enabled?: boolean;
  resolveTarget: () => Promise<UploadTargetLocation | null> | UploadTargetLocation | null;
  onUploaded?: (items: MediaItemRecord[], target: UploadTargetLocation) => Promise<void> | void;
}

export function useMediaUpload({
  enabled = true,
  resolveTarget,
  onUploaded,
}: UseMediaUploadOptions) {
  const { error: toastError, success: toastSuccess } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [uploadItems, setUploadItems] = useState<UploadQueueItem[]>([]);

  const startUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      if (!enabled) return;
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return;

      const target = await resolveTarget();
      if (!target) {
        toastError("Register an enabled Library path first before uploading files");
        return;
      }

      const entries = fileArray.map((file, idx) => ({
        id: `${Date.now()}-${idx}-${file.name}`,
        file,
      }));

      setUploadItems((prev) => [
        ...prev,
        ...entries.map((entry) => ({
          id: entry.id,
          filename: entry.file.name,
          progress: 0,
          status: "uploading" as const,
        })),
      ]);

      let nextCursor = 0;
      const uploadedRecords: MediaItemRecord[] = [];
      let failCount = 0;

      const worker = async () => {
        while (nextCursor < entries.length) {
          const entry = entries[nextCursor++];
          if (!entry) break;
          try {
            const res = await api.folders.uploadFile({
              libraryId: target.libraryId,
              path: target.path,
              file: entry.file,
              onProgress: (loaded, total) => {
                const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
                setUploadItems((prev) =>
                  prev.map((u) =>
                    u.id === entry.id ? { ...u, progress: pct } : u,
                  ),
                );
              },
            });
            uploadedRecords.push(res.item);
            setUploadItems((prev) =>
              prev.map((u) =>
                u.id === entry.id
                  ? { ...u, progress: 100, status: "done", filename: res.finalFilename }
                  : u,
              ),
            );
          } catch (err) {
            failCount++;
            const msg = err instanceof Error ? err.message : "Upload failed";
            setUploadItems((prev) =>
              prev.map((u) =>
                u.id === entry.id ? { ...u, status: "error", error: msg } : u,
              ),
            );
          }
        }
      };

      const concurrency = Math.min(2, entries.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (uploadedRecords.length > 0) {
        if (onUploaded) {
          await onUploaded(uploadedRecords, target);
        }
        toastSuccess(`Uploaded ${uploadedRecords.length} file(s)`);
      }
      if (failCount > 0) {
        toastError(`${failCount} file(s) failed to upload`);
      }
    },
    [enabled, resolveTarget, onUploaded, toastSuccess, toastError],
  );

  const openFilePicker = useCallback(() => {
    if (!enabled) return;
    fileInputRef.current?.click();
  }, [enabled]);

  const dragProps = enabled
    ? {
        onDragEnter: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          dragDepthRef.current++;
          setIsDraggingFiles(true);
        },
        onDragOver: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        },
        onDragLeave: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            setIsDraggingFiles(false);
          }
        },
        onDrop: (e: React.DragEvent) => {
          if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
          e.preventDefault();
          dragDepthRef.current = 0;
          setIsDraggingFiles(false);
          void startUploadFiles(e.dataTransfer.files);
        },
      }
    : {};

  return {
    fileInputRef,
    isDraggingFiles,
    uploadItems,
    clearUploadItems: () => setUploadItems([]),
    startUploadFiles,
    openFilePicker,
    dragProps,
  };
}

interface MediaUploadOverlaysProps {
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isDraggingFiles: boolean;
  uploadItems: UploadQueueItem[];
  dropLabel: string;
  onFilesSelected: (files: FileList) => void;
  onClearUploads: () => void;
}

export const MediaUploadOverlays: React.FC<MediaUploadOverlaysProps> = ({
  fileInputRef,
  isDraggingFiles,
  uploadItems,
  dropLabel,
  onFilesSelected,
  onClearUploads,
}) => {
  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*,.cr2,.cr3,.nef,.arw,.dng,.rw2,.orf,.pef,.raf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onFilesSelected(e.target.files);
          }
          e.target.value = "";
        }}
      />

      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-md">
          <div className="flex flex-col items-center gap-2 text-center px-6">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-subtle text-accent">
              <Upload className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-content-primary">
              Drop files to upload to {dropLabel}
            </p>
            <p className="text-xs text-content-muted">
              Supports Photos, Videos, and Camera RAW formats
            </p>
          </div>
        </div>
      )}

      {uploadItems.length > 0 && (
        <div className="fixed bottom-5 right-5 z-40 w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-border-default bg-elevated/95 backdrop-blur-xl shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-border-subtle px-3.5 py-2.5">
            <span className="text-xs font-semibold text-content-primary">
              Uploads ({uploadItems.filter((u) => u.status === "done").length}/
              {uploadItems.length})
            </span>
            <button
              type="button"
              onClick={onClearUploads}
              className="rounded-full p-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
              title="Clear upload list"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-border-subtle">
            {uploadItems.map((u) => (
              <div key={u.id} className="px-3.5 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className="truncate font-medium text-content-primary"
                    title={u.filename}
                  >
                    {u.filename}
                  </span>
                  <span
                    className={`shrink-0 font-mono ${
                      u.status === "done"
                        ? "text-success"
                        : u.status === "error"
                          ? "text-danger"
                          : "text-accent"
                    }`}
                  >
                    {u.status === "done"
                      ? "Done"
                      : u.status === "error"
                        ? "Error"
                        : `${u.progress}%`}
                  </span>
                </div>
                {u.status === "uploading" && (
                  <div className="h-1 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-accent transition-[width] duration-150"
                      style={{ width: `${u.progress}%` }}
                    />
                  </div>
                )}
                {u.status === "error" && u.error && (
                  <p className="text-[10px] text-danger truncate">{u.error}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
