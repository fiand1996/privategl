import React, { useEffect, useState } from "react";
import {
  MediaItemRecord,
  MediaSearchType,
  MediaTimelineView,
} from "@repo/contracts";
import { Check, Search } from "lucide-react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { api } from "../../../common/lib/api-client";
import { MediaTypeBadge } from "../../photos/components/HoverMediaPreview";

interface MediaAttachmentPickerModalProps {
  isOpen: boolean;
  selectedItems: MediaItemRecord[];
  maxItems?: number;
  onClose: () => void;
  onConfirm: (items: MediaItemRecord[]) => void;
}

export const MediaAttachmentPickerModal: React.FC<
  MediaAttachmentPickerModalProps
> = ({ isOpen, selectedItems, maxItems = 6, onClose, onConfirm }) => {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<MediaItemRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [draftSelected, setDraftSelected] = useState<Map<string, MediaItemRecord>>(
    new Map()
  );

  useEffect(() => {
    if (!isOpen) return;
    const next = new Map<string, MediaItemRecord>();
    for (const item of selectedItems) {
      next.set(item.id, item);
    }
    setDraftSelected(next);
  }, [isOpen, selectedItems]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api.photos
        .getTimeline({
          view: MediaTimelineView.LIBRARY,
          limit: 36,
          ...(search.trim()
            ? { search: search.trim(), searchType: MediaSearchType.CONTEXT }
            : {}),
        })
        .then((res) => {
          if (!active) return;
          setItems(res.groups.flatMap((g) => g.items));
        })
        .catch(() => {
          if (active) setItems([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isOpen, search]);

  const toggleItem = (item: MediaItemRecord) => {
    setDraftSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else if (next.size < maxItems) {
        next.set(item.id, item);
      }
      return next;
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Attach Media Context"
      description={`Select up to ${maxItems} item(s) from the active Space to reference in your question.`}
      maxWidth="2xl"
    >
      <div className="space-y-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by filename, OCR text, location, or description..."
          leftIcon={<Search className="h-4 w-4" />}
        />

        {loading ? (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto">
            {Array.from({ length: 12 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square rounded-xl" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center text-xs text-content-muted">
            No matching media items found in this Space.
          </div>
        ) : (
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto pr-1">
            {items.map((item) => {
              const selected = draftSelected.has(item.id);
              const disabled = !selected && draftSelected.size >= maxItems;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleItem(item)}
                  className={`relative aspect-square overflow-hidden rounded-xl border bg-muted transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    selected
                      ? "border-accent ring-2 ring-accent/70"
                      : "border-border-subtle hover:border-border-hover"
                  }`}
                  title={item.filename}
                >
                  <img
                    src={api.photos.getThumbnailUrl(
                      item.id,
                      "small",
                      item.updatedAt
                    )}
                    alt={item.filename}
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <MediaTypeBadge item={item} variant="grid" />
                  {selected && (
                    <span className="absolute top-1.5 left-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-xs">
                      <Check className="h-3 w-3 stroke-[2.5]" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-border-subtle">
          <span className="text-xs text-content-muted">
            {draftSelected.size} / {maxItems} selected
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                onConfirm(Array.from(draftSelected.values()));
                onClose();
              }}
            >
              Attach Selected
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
