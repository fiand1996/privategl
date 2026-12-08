import {
  PersonRecord,
  TagRecord,
  UpdateEntriesMetadataResult,
} from "@repo/contracts";
import {
  Check,
  Heart,
  HeartOff,
  Plus,
  Search,
  Star,
  Tag,
  User,
  Users,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { Button } from "../../../common/components/ui/Button";
import { Input } from "../../../common/components/ui/Input";
import { Modal } from "../../../common/components/ui/Modal";
import { Skeleton } from "../../../common/components/ui/Skeleton";
import { useToast } from "../../../common/context/ToastContext";
import { api } from "../../../common/lib/api-client";
import { getErrorMessage } from "../../../common/lib/errors";

interface FolderOrganizeModalProps {
  isOpen: boolean;
  libraryId: string;
  folderPaths: string[];
  mediaIds: string[];
  onClose: () => void;
  onUpdated: (result: UpdateEntriesMetadataResult) => void;
}

type OrganizeTab = "people" | "tags";

export const FolderOrganizeModal: React.FC<FolderOrganizeModalProps> = ({
  isOpen,
  libraryId,
  folderPaths,
  mediaIds,
  onClose,
  onUpdated,
}) => {
  const { error: toastError, success: toastSuccess } = useToast();
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<OrganizeTab>("people");

  // People state
  const [peopleList, setPeopleList] = useState<PersonRecord[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [debouncedPeopleQuery, setDebouncedPeopleQuery] = useState("");
  const [peopleMode, setPeopleMode] = useState<"add" | "remove">("add");
  const [selectedPeopleIds, setSelectedPeopleIds] = useState<Set<string>>(
    new Set(),
  );
  const [creatingPerson, setCreatingPerson] = useState(false);

  // Tags state
  const [tagsList, setTagsList] = useState<TagRecord[]>([]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [tagQuery, setTagQuery] = useState("");
  const [debouncedTagQuery, setDebouncedTagQuery] = useState("");
  const [tagsMode, setTagsMode] = useState<"add" | "remove">("add");
  const [selectedTagIds, setSelectedTagIds] = useState<Set<string>>(new Set());
  const [creatingTag, setCreatingTag] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPeopleQuery("");
    setDebouncedPeopleQuery("");
    setSelectedPeopleIds(new Set());
    setPeopleMode("add");
    setTagQuery("");
    setDebouncedTagQuery("");
    setSelectedTagIds(new Set());
    setTagsMode("add");
  }, [isOpen]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedPeopleQuery(peopleQuery.trim()),
      200,
    );
    return () => window.clearTimeout(timer);
  }, [peopleQuery]);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedTagQuery(tagQuery.trim()),
      200,
    );
    return () => window.clearTimeout(timer);
  }, [tagQuery]);

  const loadPeople = useCallback(
    async (searchTerm: string) => {
      setLoadingPeople(true);
      try {
        const res = await api.people.list({
          includeHidden: false,
          page: 1,
          limit: 80,
          search: searchTerm || undefined,
        });
        setPeopleList(res.items);
      } catch {
        toastError("Failed to load people profiles");
      } finally {
        setLoadingPeople(false);
      }
    },
    [toastError],
  );

  const loadTags = useCallback(
    async (searchTerm: string) => {
      setLoadingTags(true);
      try {
        const res = await api.tags.list({
          page: 1,
          limit: 80,
          search: searchTerm || undefined,
        });
        setTagsList(res.items);
      } catch {
        toastError("Failed to load tags");
      } finally {
        setLoadingTags(false);
      }
    },
    [toastError],
  );

  useEffect(() => {
    if (!isOpen || activeTab !== "people") return;
    void loadPeople(debouncedPeopleQuery);
  }, [activeTab, debouncedPeopleQuery, isOpen, loadPeople]);

  useEffect(() => {
    if (!isOpen || activeTab !== "tags") return;
    void loadTags(debouncedTagQuery);
  }, [activeTab, debouncedTagQuery, isOpen, loadTags]);

  const applyMetadata = async (
    payload: {
      isFavorite?: boolean;
      rating?: number;
      peopleToAdd?: string[];
      peopleToRemove?: string[];
      tagsToAdd?: string[];
      tagsToRemove?: string[];
    },
    successLabel: (count: number) => string,
  ) => {
    if (!libraryId || busy) return;
    setBusy(true);
    try {
      const res = await api.folders.updateEntriesMetadata({
        libraryId,
        folderPaths,
        mediaIds,
        ...payload,
      });
      if (res.updatedCount === 0) {
        toastError("No active media items found in selection");
      } else {
        toastSuccess(successLabel(res.updatedCount));
      }
      onUpdated(res);
      onClose();
    } catch (err) {
      toastError("Organize failed", getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePerson = async () => {
    const trimmed = peopleQuery.trim();
    if (!trimmed || creatingPerson) return;
    setCreatingPerson(true);
    try {
      const created = await api.people.create({ name: trimmed });
      setPeopleList((prev) =>
        prev.some((p) => p.id === created.id) ? prev : [created, ...prev],
      );
      setSelectedPeopleIds((prev) => new Set(prev).add(created.id));
      setPeopleQuery("");
    } catch (err) {
      toastError("Failed to create person", getErrorMessage(err));
    } finally {
      setCreatingPerson(false);
    }
  };

  const handleCreateTag = async () => {
    const trimmed = tagQuery.trim();
    if (!trimmed || creatingTag) return;
    const existing = tagsList.find(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      setSelectedTagIds((prev) => new Set(prev).add(existing.id));
      setTagQuery("");
      return;
    }
    setCreatingTag(true);
    try {
      const created = await api.tags.create({ name: trimmed });
      setTagsList((prev) =>
        prev.some((t) => t.id === created.id) ? prev : [created, ...prev],
      );
      setSelectedTagIds((prev) => new Set(prev).add(created.id));
      setTagQuery("");
    } catch (err) {
      toastError("Failed to create tag", getErrorMessage(err));
    } finally {
      setCreatingTag(false);
    }
  };

  const summaryNoun =
    folderPaths.length > 0 && mediaIds.length > 0
      ? `${folderPaths.length} folder(s) & ${mediaIds.length} file(s)`
      : folderPaths.length > 0
        ? `${folderPaths.length} folder(s)`
        : `${mediaIds.length} file(s)`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Organize Metadata"
      description={
        folderPaths.length > 0
          ? `Apply Favorite, Rating, People, or Tags recursively across ${summaryNoun}.`
          : `Apply Favorite, Rating, People, or Tags to ${summaryNoun}.`
      }
      maxWidth="lg"
    >
      <div className="space-y-4">
        {/* Quick Favorite & Star Rating */}
        <div className="rounded-2xl border border-border-subtle bg-surface p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-content-secondary">
              Favorite
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void applyMetadata(
                    { isFavorite: true },
                    (count) => `Marked ${count} item(s) as favorite`,
                  )
                }
              >
                <Heart className="h-3.5 w-3.5 text-danger fill-danger" />
                <span>Favorite</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void applyMetadata(
                    { isFavorite: false },
                    (count) => `Removed favorite from ${count} item(s)`,
                  )
                }
              >
                <HeartOff className="h-3.5 w-3.5 text-content-muted" />
                <span>Unfavorite</span>
              </Button>
            </div>
          </div>

          <div className="h-px bg-border-subtle" />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-content-secondary">
              Rating
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void applyMetadata(
                    { rating: 0 },
                    (count) => `Cleared rating on ${count} item(s)`,
                  )
                }
                className="rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer disabled:opacity-50"
              >
                Clear
              </button>
              {[1, 2, 3, 4, 5].map((stars) => (
                <button
                  key={stars}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void applyMetadata(
                      { rating: stars },
                      (count) => `Rated ${count} item(s) ${stars}★`,
                    )
                  }
                  className="inline-flex items-center gap-0.5 rounded-full border border-border-subtle bg-canvas px-2.5 py-1 text-xs font-semibold text-warning hover:bg-warning-subtle transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Star className="h-3 w-3 fill-warning" />
                  <span>{stars}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* People / Tags Switcher */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-xl border border-border-subtle bg-canvas p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab("people")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === "people"
                    ? "bg-elevated text-content-primary shadow-xs"
                    : "text-content-muted hover:text-content-primary"
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>People</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("tags")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  activeTab === "tags"
                    ? "bg-elevated text-content-primary shadow-xs"
                    : "text-content-muted hover:text-content-primary"
                }`}
              >
                <Tag className="h-3.5 w-3.5" />
                <span>Tags</span>
              </button>
            </div>

            {activeTab === "people" ? (
              <div className="inline-flex rounded-xl border border-border-subtle bg-canvas p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPeopleMode("add")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    peopleMode === "add"
                      ? "bg-accent-subtle text-accent"
                      : "text-content-muted hover:text-content-primary"
                  }`}
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setPeopleMode("remove")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    peopleMode === "remove"
                      ? "bg-danger-subtle text-danger"
                      : "text-content-muted hover:text-content-primary"
                  }`}
                >
                  Remove
                </button>
              </div>
            ) : (
              <div className="inline-flex rounded-xl border border-border-subtle bg-canvas p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTagsMode("add")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    tagsMode === "add"
                      ? "bg-accent-subtle text-accent"
                      : "text-content-muted hover:text-content-primary"
                  }`}
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setTagsMode("remove")}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    tagsMode === "remove"
                      ? "bg-danger-subtle text-danger"
                      : "text-content-muted hover:text-content-primary"
                  }`}
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          {activeTab === "people" ? (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <Input
                    placeholder="Filter or create person name..."
                    value={peopleQuery}
                    onChange={(e) => setPeopleQuery(e.target.value)}
                    leftIcon={<Search className="h-3.5 w-3.5" />}
                    className="h-9 text-xs"
                  />
                </div>
                {peopleMode === "add" && peopleQuery.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    isLoading={creatingPerson}
                    onClick={() => void handleCreatePerson()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create</span>
                  </Button>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto space-y-1.5 rounded-2xl border border-border-subtle bg-surface/60 p-2">
                {loadingPeople ? (
                  <div className="space-y-2 p-1">
                    {Array.from({ length: 4 }).map((_, i) => (
                      <Skeleton key={i} className="h-10 w-full rounded-xl" />
                    ))}
                  </div>
                ) : peopleList.length === 0 ? (
                  <div className="py-8 text-center text-xs text-content-muted">
                    No matching people profiles.
                  </div>
                ) : (
                  peopleList.map((person) => {
                    const checked = selectedPeopleIds.has(person.id);
                    return (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() =>
                          setSelectedPeopleIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(person.id)) next.delete(person.id);
                            else next.add(person.id);
                            return next;
                          })
                        }
                        className={`w-full flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                          checked
                            ? peopleMode === "remove"
                              ? "border-danger-border bg-danger-subtle"
                              : "border-accent bg-accent-subtle"
                            : "border-border-subtle bg-surface hover:bg-surface-hover"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-muted border border-border-subtle flex items-center justify-center">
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
                              <User className="h-3.5 w-3.5 text-content-subtle" />
                            )}
                          </div>
                          <span className="truncate text-xs font-medium text-content-primary">
                            {person.name || "Unnamed Person"}
                          </span>
                        </div>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            checked
                              ? peopleMode === "remove"
                                ? "border-danger bg-danger text-content-inverse"
                                : "border-accent bg-accent text-accent-foreground"
                              : "border-border-default bg-canvas text-transparent"
                          }`}
                        >
                          <Check className="h-3 w-3 stroke-[2.5]" />
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={onClose}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={peopleMode === "remove" ? "danger" : "primary"}
                  isLoading={busy}
                  disabled={selectedPeopleIds.size === 0}
                  onClick={() => {
                    const ids = Array.from(selectedPeopleIds);
                    void applyMetadata(
                      peopleMode === "remove"
                        ? { peopleToRemove: ids }
                        : { peopleToAdd: ids },
                      (count) =>
                        peopleMode === "remove"
                          ? `Removed ${ids.length} person(s) from ${count} item(s)`
                          : `Tagged ${ids.length} person(s) on ${count} item(s)`,
                    );
                  }}
                >
                  {peopleMode === "remove"
                    ? `Remove People (${selectedPeopleIds.size})`
                    : `Tag People (${selectedPeopleIds.size})`}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <Input
                    placeholder="Filter or create tag..."
                    value={tagQuery}
                    onChange={(e) => setTagQuery(e.target.value)}
                    leftIcon={<Search className="h-3.5 w-3.5" />}
                    className="h-9 text-xs"
                  />
                </div>
                {tagsMode === "add" && tagQuery.trim() && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    isLoading={creatingTag}
                    onClick={() => void handleCreateTag()}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create</span>
                  </Button>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto rounded-2xl border border-border-subtle bg-surface/60 p-2.5">
                {loadingTags ? (
                  <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <Skeleton key={i} className="h-8 w-full rounded-xl" />
                    ))}
                  </div>
                ) : tagsList.length === 0 ? (
                  <div className="py-8 text-center text-xs text-content-muted">
                    No matching tags.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {tagsList.map((tag) => {
                      const checked = selectedTagIds.has(tag.id);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() =>
                            setSelectedTagIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(tag.id)) next.delete(tag.id);
                              else next.add(tag.id);
                              return next;
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                            checked
                              ? tagsMode === "remove"
                                ? "border-danger-border bg-danger-subtle text-danger"
                                : "border-accent bg-accent-subtle text-accent"
                              : "border-border-subtle bg-surface text-content-secondary hover:bg-surface-hover hover:text-content-primary"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                          <span>{tag.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={onClose}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={tagsMode === "remove" ? "danger" : "primary"}
                  isLoading={busy}
                  disabled={selectedTagIds.size === 0}
                  onClick={() => {
                    const ids = Array.from(selectedTagIds);
                    void applyMetadata(
                      tagsMode === "remove"
                        ? { tagsToRemove: ids }
                        : { tagsToAdd: ids },
                      (count) =>
                        tagsMode === "remove"
                          ? `Removed ${ids.length} tag(s) from ${count} item(s)`
                          : `Added ${ids.length} tag(s) to ${count} item(s)`,
                    );
                  }}
                >
                  {tagsMode === "remove"
                    ? `Remove Tags (${selectedTagIds.size})`
                    : `Add Tags (${selectedTagIds.size})`}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
