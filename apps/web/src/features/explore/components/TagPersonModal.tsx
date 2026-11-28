import { PersonRecord } from "@repo/contracts";
import { Check, Plus, Search, User, UserPlus } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";

interface TagPersonModalProps {
  isOpen: boolean;
  mediaIds: string[];
  onClose: () => void;
  onTagged?: (person: PersonRecord) => void;
}

export const TagPersonModal: React.FC<TagPersonModalProps> = ({
  isOpen,
  mediaIds,
  onClose,
  onTagged,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();
  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPeople = useCallback(
    async (targetPage: number, searchTerm: string, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await api.people.list({
          includeHidden: false,
          page: targetPage,
          limit: 50,
          search: searchTerm || undefined,
        });
        setPeopleList((prev) => (append ? [...prev, ...res.items] : res.items));
        setPage(res.pagination.page);
        setHasMore(res.pagination.hasNext);
      } catch {
        toastError("Failed to load people profiles");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    if (!isOpen) {
      setSearch("");
      setDebouncedSearch("");
      setPage(1);
      setHasMore(false);
      setCreating(false);
      setNewName("");
      return;
    }
    void loadPeople(1, debouncedSearch, false);
  }, [debouncedSearch, isOpen, loadPeople]);

  const handleSelectPerson = async (person: PersonRecord) => {
    if (mediaIds.length === 0 || submittingId || creatingBusy) return;
    setSubmittingId(person.id);
    try {
      await api.photos.bulkUpdate({
        ids: mediaIds,
        peopleToAdd: [person.id],
      });
      toastSuccess(
        `Tagged ${mediaIds.length} item(s) with "${person.name || "Person"}"`,
      );
      onTagged?.(person);
      onClose();
    } catch {
      toastError("Failed to tag selected items");
    } finally {
      setSubmittingId(null);
    }
  };

  const handleCreateAndTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || mediaIds.length === 0 || creatingBusy || submittingId) return;
    setCreatingBusy(true);
    try {
      const created = await api.people.create({
        name: trimmed,
        thumbnailMediaId: mediaIds[0],
      });
      await api.photos.bulkUpdate({
        ids: mediaIds,
        peopleToAdd: [created.id],
      });
      toastSuccess(
        `Created "${created.name || trimmed}" and tagged ${mediaIds.length} item(s)`,
      );
      onTagged?.(created);
      onClose();
    } catch {
      toastError("Failed to create person profile");
    } finally {
      setCreatingBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Tag People"
      description={`Assign ${mediaIds.length} selected item(s) to a person profile.`}
      maxWidth="md"
    >
      <div className="space-y-4">
        {creating ? (
          <form
            onSubmit={handleCreateAndTag}
            className="rounded-xl border border-border-default bg-surface p-3 space-y-3"
          >
            <Input
              label="Person Name"
              placeholder="e.g., Budi, Andi, Ibu"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              autoFocus
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setCreating(false);
                  setNewName("");
                }}
                disabled={creatingBusy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                isLoading={creatingBusy}
                disabled={!newName.trim()}
              >
                Create & Tag
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="w-full flex items-center gap-3 rounded-xl border border-dashed border-border-hover bg-surface/60 hover:bg-surface-hover px-3.5 py-2.5 text-left transition-colors cursor-pointer"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-subtle text-accent">
              <Plus className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xs font-semibold text-content-primary">
                Create new person profile
              </div>
              <div className="text-[11px] text-content-muted">
                Group selected photos under a new name
              </div>
            </div>
          </button>
        )}

        {(peopleList.length > 5 || Boolean(search)) && (
          <Input
            placeholder="Filter people..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="h-3.5 w-3.5" />}
          />
        )}

        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {loading ? (
            <div className="space-y-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          ) : peopleList.length === 0 ? (
            <div className="py-8 text-center">
              <UserPlus className="h-8 w-8 text-content-subtle mx-auto mb-2" />
              <p className="text-xs text-content-muted">
                {!debouncedSearch
                  ? "No people profiles yet. Create one above!"
                  : "No people match your filter."}
              </p>
            </div>
          ) : (
            <>
              {peopleList.map((person) => {
                const busy = submittingId === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    disabled={Boolean(submittingId) || creatingBusy}
                    onClick={() => void handleSelectPerson(person)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface hover:bg-surface-hover hover:border-border-hover px-3 py-2 text-left transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-muted border border-border-subtle flex items-center justify-center">
                        {person.thumbnailMediaId ? (
                          <img
                            src={api.photos.getThumbnailUrl(
                              person.thumbnailMediaId,
                              "small",
                            )}
                            alt={person.name || "Person"}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <User className="h-4 w-4 text-content-subtle" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-content-primary truncate">
                          {person.name || "Unnamed Person"}
                        </div>
                        <div className="text-[11px] text-content-muted">
                          {person.mediaCount} item{person.mediaCount === 1 ? "" : "s"}
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-accent flex items-center gap-1">
                      {busy ? "Tagging..." : <Check className="h-4 w-4 opacity-70" />}
                    </span>
                  </button>
                );
              })}
              {hasMore && (
                <div className="pt-1 flex justify-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    isLoading={loadingMore}
                    onClick={() => void loadPeople(page + 1, debouncedSearch, true)}
                  >
                    Load more people
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
