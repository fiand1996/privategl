import { Upload, X } from "lucide-react";
import React from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { FolderUploadQueueItem } from "../utils/folderFormatters";

interface FolderDropOverlayProps {
  visible: boolean;
  folderName: string;
}

export const FolderDropOverlay: React.FC<FolderDropOverlayProps> = ({
  visible,
  folderName,
}) => {
  if (!visible) return null;
  return (
    <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-accent bg-canvas/85 backdrop-blur-md">
      <div className="flex flex-col items-center gap-2 text-center px-6">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-subtle text-accent">
          <Upload className="h-6 w-6" />
        </div>
        <p className="text-sm font-semibold text-content-primary">
          Drop files to upload to {folderName}
        </p>
        <p className="text-xs text-content-muted">
          Supports Photos, Videos, and Camera RAW formats
        </p>
      </div>
    </div>
  );
};

interface FolderUploadQueuePanelProps {
  items: FolderUploadQueueItem[];
  onClear: () => void;
}

export const FolderUploadQueuePanel: React.FC<FolderUploadQueuePanelProps> = ({
  items,
  onClear,
}) => {
  if (items.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-40 w-80 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-border-default bg-elevated/95 backdrop-blur-xl shadow-2xl overflow-hidden">
      <div className="flex items-center justify-between border-b border-border-subtle px-3.5 py-2.5">
        <span className="text-xs font-semibold text-content-primary">
          Uploads ({items.filter((u) => u.status === "done").length}/
          {items.length})
        </span>
        <button
          type="button"
          onClick={onClear}
          className="rounded-full p-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          title="Clear upload list"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="max-h-48 overflow-y-auto divide-y divide-border-subtle">
        {items.map((u) => (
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
  );
};

interface FolderNameModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  label: string;
  placeholder: string;
  submitLabel: string;
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const FolderNameModal: React.FC<FolderNameModalProps> = ({
  isOpen,
  title,
  description,
  label,
  placeholder,
  submitLabel,
  value,
  busy,
  onChange,
  onClose,
  onSubmit,
}) => (
  <Modal
    isOpen={isOpen}
    onClose={onClose}
    title={title}
    description={description}
    maxWidth="sm"
  >
    <form onSubmit={onSubmit} className="space-y-4">
      <Input
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoFocus
      />
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          disabled={busy}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          isLoading={busy}
          disabled={!value.trim()}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  </Modal>
);

interface CreateFolderModalProps {
  isOpen: boolean;
  parentFolderName: string;
  folderName: string;
  busy: boolean;
  onFolderNameChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const CreateFolderModal: React.FC<CreateFolderModalProps> = ({
  isOpen,
  parentFolderName,
  folderName,
  busy,
  onFolderNameChange,
  onClose,
  onSubmit,
}) => (
  <FolderNameModal
    isOpen={isOpen}
    title="New Folder"
    description={`Create a subfolder inside ${parentFolderName}.`}
    label="Folder Name"
    placeholder="e.g., Vacation 2026"
    submitLabel="Create Folder"
    value={folderName}
    busy={busy}
    onChange={onFolderNameChange}
    onClose={onClose}
    onSubmit={onSubmit}
  />
);
