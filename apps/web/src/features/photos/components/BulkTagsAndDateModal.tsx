import React, { useCallback, useEffect, useState } from "react";
import { Calendar, Check, Plus, Tag, X } from "lucide-react";
import { TagRecord } from "@repo/contracts";
import { Button } from "../../../common/components/ui/Button";
import { Modal } from "../../../common/components/ui/Modal";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

export type BulkMetadataMode = "tags" | "date";

interface BulkTagsAndDateModalProps {
  isOpen: boolean;
  mode: BulkMetadataMode;
  mediaIds: string[];
  onClose: () => void;
  onUpdated: (info: {
    mode: BulkMetadataMode;
    takenAtIso?: string;
    tagsAdded?: string[];
    tagsRemoved?: string[];
  }) => void;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const BulkTagsAndDateModal: React.FC<BulkTagsAndDateModalProps> = ({
  isOpen,
  mode,
  mediaIds,
  onClose,
  onUpdated,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();

  // Tags state
  const [allTags, setAllTags] = useState<TagRecord[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [loadingMoreTags, setLoadingMoreTags] = useState(false);
  const [tagPage, setTagPage] = useState(1);
  const [hasMoreTags, setHasMoreTags] = useState(false);
  const [tagsToAdd, setTagsToAdd] = useState<Set<string>>(new Set());
  const [tagsToRemove, setTagsToRemove] = useState<Set<string>>(new Set());
  const [newTagName, setNewTagName] = useState("");
  const [debouncedTagSearch, setDebouncedTagSearch] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);

  // Date state
  const [dateInput, setDateInput] = useState(() => toDatetimeLocalValue(new Date()));
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedTagSearch(newTagName.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [newTagName]);

  const loadTags = useCallback(
    async (targetPage: number, searchTerm: string, append: boolean) => {
      if (append) {
        setLoadingMoreTags(true);
      } else {
        setLoadingTags(true);
      }
      try {
        const res = await api.tags.list({
          page: targetPage,
          limit: 60,
          search: searchTerm || undefined,
        });
        setAllTags((prev) => (append ? [...prev, ...res.items] : res.items));
        setTagPage(res.pagination.page);
        setHasMoreTags(res.pagination.hasNext);
      } catch {
        toastError("Failed to load tags");
      } finally {
        setLoadingTags(false);
        setLoadingMoreTags(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    if (!isOpen) return;
    setTagsToAdd(new Set());
    setTagsToRemove(new Set());
    setNewTagName("");
    setDebouncedTagSearch("");
    setTagPage(1);
    setHasMoreTags(false);
    setDateInput(toDatetimeLocalValue(new Date()));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || mode !== "tags") return;
    void loadTags(1, debouncedTagSearch, false);
  }, [debouncedTagSearch, isOpen, loadTags, mode]);

  const toggleTagSelection = (tagId: string) => {
    if (tagsToAdd.has(tagId)) {
      setTagsToAdd((prev) => {
        const next = new Set(prev);
        next.delete(tagId);
        return next;
      });
      setTagsToRemove((prev) => new Set(prev).add(tagId));
    } else if (tagsToRemove.has(tagId)) {
      setTagsToRemove((prev) => {
        const next = new Set(prev);
        next.delete(tagId);
        return next;
      });
    } else {
      setTagsToAdd((prev) => new Set(prev).add(tagId));
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTagName.trim();
    if (!trimmed || creatingTag) return;

    const existing = allTags.find(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      setTagsToRemove((prev) => {
        const next = new Set(prev);
        next.delete(existing.id);
        return next;
      });
      setTagsToAdd((prev) => new Set(prev).add(existing.id));
      setNewTagName("");
      return;
    }

    setCreatingTag(true);
    try {
      const created = await api.tags.create({ name: trimmed });
      setAllTags((prev) => [created, ...prev]);
      setTagsToAdd((prev) => new Set(prev).add(created.id));
      setNewTagName("");
    } catch (err) {
      toastError(err instanceof Error ? err.message : "Failed to create tag");
    } finally {
      setCreatingTag(false);
    }
  };

  const handleSubmit = async () => {
    if (mediaIds.length === 0 || submitting) return;

    if (mode === "tags") {
      if (tagsToAdd.size === 0 && tagsToRemove.size === 0) {
        onClose();
        return;
      }
      setSubmitting(true);
      try {
        const addIds = Array.from(tagsToAdd);
        const removeIds = Array.from(tagsToRemove);
        await api.photos.bulkUpdate({
          ids: mediaIds,
          tagsToAdd: addIds.length > 0 ? addIds : undefined,
          tagsToRemove: removeIds.length > 0 ? removeIds : undefined,
        });
        toastSuccess(`Updated tags on ${mediaIds.length} item(s)`);
        onUpdated({ mode: "tags", tagsAdded: addIds, tagsRemoved: removeIds });
        onClose();
      } catch {
        toastError("Failed to update tags");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Date mode
    const parsed = new Date(dateInput);
    if (!dateInput || Number.isNaN(parsed.getTime())) {
      toastError("Please choose a valid date and time");
      return;
    }

    setSubmitting(true);
    try {
      const takenAtIso = parsed.toISOString();
      await api.photos.bulkUpdate({
        ids: mediaIds,
        takenAt: takenAtIso,
      });
      toastSuccess(`Updated capture date on ${mediaIds.length} item(s)`);
      onUpdated({ mode: "date", takenAtIso });
      onClose();
    } catch {
      toastError("Failed to update capture date");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === "tags" ? "Manage Tags" : "Edit Capture Date"}
      description={
        mode === "tags"
          ? `Click a tag once to add it, twice to remove it, across ${mediaIds.length} selected item(s).`
          : `Set the capture date & time (takenAt) for ${mediaIds.length} selected item(s).`
      }
      maxWidth="md"
    >
      {mode === "tags" ? (
        <div className="space-y-4">
          <form onSubmit={(e) => void handleCreateTag(e)} className="flex gap-2">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="Create or find a tag..."
              className="flex-1 min-w-0 rounded-xl border border-border-default bg-canvas px-3 py-2 text-xs text-content-primary placeholder:text-content-subtle focus:border-accent focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={!newTagName.trim()}
              isLoading={creatingTag}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create</span>
            </Button>
          </form>

          <div className="max-h-56 overflow-y-auto rounded-2xl border border-border-subtle bg-canvas/60 p-3">
            {loadingTags ? (
              <div className="text-xs text-content-muted py-4 text-center">
                Loading tags...
              </div>
            ) : allTags.length === 0 ? (
              <div className="text-xs text-content-muted py-4 text-center">
                {debouncedTagSearch
                  ? `No tags matching "${debouncedTagSearch}". Click Create above to add it.`
                  : "No tags in this Space yet. Create your first tag above."}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {allTags.map((t) => {
                  const isAdding = tagsToAdd.has(t.id);
                  const isRemoving = tagsToRemove.has(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTagSelection(t.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        isAdding
                          ? "border-accent bg-accent-subtle text-accent"
                          : isRemoving
                          ? "border-danger-border bg-danger-subtle text-danger"
                          : "border-border-default bg-surface text-content-secondary hover:border-border-hover hover:text-content-primary"
                      }`}
                      title={
                        isAdding
                          ? "Will add tag (click to switch to Remove)"
                          : isRemoving
                          ? "Will remove tag (click to clear)"
                          : "Click to add tag"
                      }
                    >
                      {isAdding ? (
                        <Check className="h-3 w-3" />
                      ) : isRemoving ? (
                        <X className="h-3 w-3" />
                      ) : (
                        <Tag className="h-3 w-3" />
                      )}
                      <span>#{t.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {!loadingTags && hasMoreTags && (
              <div className="pt-3 flex justify-center">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  isLoading={loadingMoreTags}
                  onClick={() => void loadTags(tagPage + 1, debouncedTagSearch, true)}
                >
                  Load more tags
                </Button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] text-content-muted">
            <span>
              {tagsToAdd.size > 0 && `+${tagsToAdd.size} to add `}
              {tagsToRemove.size > 0 && `−${tagsToRemove.size} to remove`}
              {tagsToAdd.size === 0 && tagsToRemove.size === 0 && "No tag changes selected"}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={submitting}
                disabled={tagsToAdd.size === 0 && tagsToRemove.size === 0}
                onClick={() => void handleSubmit()}
              >
                Apply Tags
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="bulkCaptureDate"
              className="block text-xs font-semibold text-content-secondary"
            >
              Capture Date & Time
            </label>
            <div className="flex items-center gap-2">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-accent">
                <Calendar className="h-4 w-4" />
              </div>
              <input
                id="bulkCaptureDate"
                type="datetime-local"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="flex-1 rounded-xl border border-border-default bg-canvas px-3 py-2 text-xs font-mono text-content-primary focus:border-accent focus:outline-none"
              />
            </div>
            <p className="text-[11px] text-content-muted">
              Useful for scans, screenshots, or downloaded photos missing EXIF capture dates so they sort accurately in the timeline.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
            <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={submitting}
              onClick={() => void handleSubmit()}
            >
              Update Date
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
