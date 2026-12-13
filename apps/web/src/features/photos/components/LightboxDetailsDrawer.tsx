import {
  DetectionSource,
  MediaItemRecord,
  PersonRecord,
  TagRecord,
} from "@repo/contracts";
import {
  Calendar,
  Camera,
  Check,
  Compass,
  Copy,
  ExternalLink,
  FileImage,
  FileText,
  FolderOpen,
  Info,
  MapPin,
  Pencil,
  Plus,
  Sparkles,
  Tag,
  User,
  UserPlus,
  UserX,
  Video,
  X,
} from "lucide-react";
import React from "react";
import { OsmMiniMap } from "../../../common/components/map/OsmMiniMap";
import { Button } from "../../../common/components/ui/Button";
import {
  formatLightboxBytes,
  formatShutterSpeed,
  formatVideoDuration,
  toDatetimeLocalInput,
} from "../utils/lightboxFormatters";

interface LightboxDetailsDrawerProps {
  photo: MediaItemRecord;
  detailedPhoto: MediaItemRecord | null;
  isVideo: boolean;
  title: string;
  description: string;
  isSavingMeta: boolean;
  editingDate: boolean;
  dateInput: string;
  savingDate: boolean;
  addingPerson: boolean;
  peopleOptions: PersonRecord[];
  personNameInput: string;
  personBusy: boolean;
  addingTag: boolean;
  tagOptions: TagRecord[];
  suggestedTags?: TagRecord[];
  tagNameInput: string;
  tagBusy: boolean;
  onCloseInfo: () => void;
  onTitleChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onSaveMetadata: () => void;
  onStartEditDate: (initialInput: string) => void;
  onCancelEditDate: () => void;
  onDateInputChange: (value: string) => void;
  onSaveCaptureDate: () => void;
  onCopyPath: () => void;
  onOpenInFolders: () => void;
  onNavigateWithReturn: (targetUrl: string) => void;
  onToggleAddingPerson: () => void;
  onPersonNameInputChange: (value: string) => void;
  onAssignPerson: (payload: { personId?: string; newPersonName?: string }) => void;
  onUnassignFace: (faceId: string) => void;
  onRemoveFace: (faceId: string) => void;
  onToggleAddingTag: () => void;
  onTagNameInputChange: (value: string) => void;
  onAssignTag: (payload: { tagId?: string; newTagName?: string }) => void;
  onRemoveTag: (tagId: string) => void;
  onCopyOcrText: (text: string) => void;
  canMarkSphere360?: boolean;
  isMarkingSphere360?: boolean;
  onToggleSphere360Flag?: () => void;
}

export const LightboxDetailsDrawer: React.FC<LightboxDetailsDrawerProps> = ({
  photo,
  detailedPhoto,
  isVideo,
  title,
  description,
  isSavingMeta,
  editingDate,
  dateInput,
  savingDate,
  addingPerson,
  peopleOptions,
  personNameInput,
  personBusy,
  addingTag,
  tagOptions,
  suggestedTags = [],
  tagNameInput,
  tagBusy,
  onCloseInfo,
  onTitleChange,
  onDescriptionChange,
  onSaveMetadata,
  onStartEditDate,
  onCancelEditDate,
  onDateInputChange,
  onSaveCaptureDate,
  onCopyPath,
  onOpenInFolders,
  onNavigateWithReturn,
  onToggleAddingPerson,
  onPersonNameInputChange,
  onAssignPerson,
  onUnassignFace,
  onRemoveFace,
  onToggleAddingTag,
  onTagNameInputChange,
  onAssignTag,
  onRemoveTag,
  onCopyOcrText,
  canMarkSphere360 = false,
  isMarkingSphere360 = false,
  onToggleSphere360Flag,
}) => {
  const displayDate = photo.takenAt || photo.fileModifiedAt || photo.createdAt;
  const megapixels =
    photo.width && photo.height
      ? ((photo.width * photo.height) / 1_000_000).toFixed(1)
      : null;
  const durationFormatted = formatVideoDuration(photo.durationSeconds);
  const hasCameraMeta = Boolean(
    photo.cameraModel ||
      photo.lensModel ||
      photo.focalLength ||
      photo.aperture ||
      photo.shutterSpeed ||
      photo.iso,
  );
  const hasGps =
    typeof photo.latitude === "number" && typeof photo.longitude === "number";

  return (
    <aside className="absolute inset-0 sm:static sm:w-88 md:w-96 shrink-0 h-full bg-surface border-l border-border-subtle flex flex-col overflow-hidden z-30 select-text">
      {/* Panel Header */}
      <div className="h-14 shrink-0 px-5 flex items-center justify-between border-b border-border-subtle">
        <div className="flex items-center gap-2">
          <Info className="h-4 w-4 text-accent" />
          <h3 className="text-sm font-semibold text-content-primary">Info</h3>
        </div>
        <button
          type="button"
          onClick={onCloseInfo}
          className="h-8 w-8 rounded-full flex items-center justify-center text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
          title="Close Info Panel (I)"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {/* Inline Title & Description */}
        <div className="space-y-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="Add a title..."
            className="w-full rounded-2xl border border-border-subtle bg-canvas/70 px-3.5 py-2 text-xs font-medium text-content-primary placeholder:text-content-subtle focus:border-accent focus:bg-canvas focus:outline-none transition-colors"
          />
          <textarea
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value)}
            rows={2}
            placeholder="Add a description..."
            className="w-full rounded-2xl border border-border-subtle bg-canvas/70 px-3.5 py-2 text-xs text-content-secondary placeholder:text-content-subtle focus:border-accent focus:bg-canvas focus:outline-none resize-none transition-colors"
          />

          {(title !== (photo.title || "") ||
            description !== (photo.description || "")) && (
            <Button
              size="sm"
              onClick={onSaveMetadata}
              isLoading={isSavingMeta}
              className="w-full rounded-full text-xs"
            >
              Save Changes
            </Button>
          )}
        </div>

        {/* Structured Detail Rows */}
        <div className="space-y-4">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
            Details
          </h4>

          {/* Date & Time Row */}
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
              <Calendar className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              {editingDate ? (
                <div className="space-y-2">
                  <input
                    type="datetime-local"
                    value={dateInput}
                    onChange={(e) => onDateInputChange(e.target.value)}
                    className="w-full rounded-xl border border-border-default bg-canvas px-2.5 py-1.5 text-xs font-mono text-content-primary focus:border-accent focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={savingDate}
                      onClick={onSaveCaptureDate}
                      className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="h-3 w-3" />
                      <span>{savingDate ? "Saving..." : "Save"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingDate}
                      onClick={onCancelEditDate}
                      className="inline-flex items-center gap-1 rounded-full bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-content-primary">
                      {new Date(displayDate).toLocaleDateString(undefined, {
                        weekday: "short",
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      })}
                    </div>
                    <div className="text-[11px] text-content-muted mt-0.5">
                      {new Date(displayDate).toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {" · "}
                      {photo.takenAt ? "Captured date" : "File timestamp"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartEditDate(toDatetimeLocalInput(displayDate))}
                    className="shrink-0 rounded-full p-1.5 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                    title="Edit capture date"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* File & Resolution Row */}
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
              {isVideo ? (
                <Video className="h-4 w-4" />
              ) : (
                <FileImage className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <div
                className="text-xs font-semibold text-content-primary truncate"
                title={photo.filename}
              >
                {photo.filename}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-content-muted mt-0.5">
                {megapixels && <span>{megapixels} MP</span>}
                {photo.width && photo.height && (
                  <span>
                    · {photo.width} × {photo.height}
                  </span>
                )}
                {durationFormatted && <span>· {durationFormatted}</span>}
                <span>· {formatLightboxBytes(photo.sizeBytes)}</span>
              </div>
              {!isVideo &&
                (photo.isSphere360 ||
                  (canMarkSphere360 &&
                    (photo.aspectRatio === null || photo.aspectRatio >= 1.8))) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {photo.isSphere360 && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-accent-border bg-accent-subtle px-2 py-0.5 text-[11px] font-medium text-accent">
                        <Compass className="h-3 w-3" />
                        <span>360° Sphere Panorama</span>
                      </span>
                    )}
                    {canMarkSphere360 && onToggleSphere360Flag && (
                      <button
                        type="button"
                        disabled={isMarkingSphere360}
                        onClick={onToggleSphere360Flag}
                        className="inline-flex items-center gap-1 rounded-full border border-border-default bg-surface hover:bg-surface-hover px-2.5 py-0.5 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Compass className="h-3 w-3" />
                        <span>
                          {photo.isSphere360 ? "Unmark 360°" : "Mark as 360°"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-border-subtle bg-canvas/60 px-2.5 py-1.5">
                <span
                  className="flex-1 truncate font-mono text-[10px] text-content-muted"
                  title={photo.absolutePath}
                >
                  {photo.absolutePath}
                </span>
                <button
                  type="button"
                  onClick={onCopyPath}
                  className="shrink-0 rounded-md p-1 text-content-muted hover:text-content-primary hover:bg-surface-hover transition-colors cursor-pointer"
                  title="Copy path on disk"
                >
                  <Copy className="h-3 w-3" />
                </button>
                {photo.libraryId && (
                  <button
                    type="button"
                    onClick={onOpenInFolders}
                    className="shrink-0 rounded-md p-1 text-content-muted hover:text-accent hover:bg-accent-subtle transition-colors cursor-pointer"
                    title="Open in Folders"
                    aria-label="Open in Folders"
                  >
                    <FolderOpen className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Camera & Exposure Row */}
          {hasCameraMeta && (
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                <Camera className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1 pt-0.5 space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-content-primary truncate">
                    {photo.cameraModel
                      ? `${photo.cameraMake ? `${photo.cameraMake} ` : ""}${photo.cameraModel}`
                      : "Camera Settings"}
                  </div>
                  {photo.lensModel && (
                    <div className="text-[11px] text-content-muted truncate mt-0.5">
                      {photo.lensModel}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-border-subtle bg-canvas/60 p-2 text-center">
                  <div>
                    <span className="block text-[10px] text-content-subtle">
                      Focal
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-content-primary">
                      {photo.focalLength ? `${photo.focalLength}mm` : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-content-subtle">
                      Aperture
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-content-primary">
                      {photo.aperture ? `f/${photo.aperture}` : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-content-subtle">
                      Shutter
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-content-primary">
                      {formatShutterSpeed(photo.shutterSpeed)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-content-subtle">
                      ISO
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-content-primary">
                      {photo.iso ?? "—"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* GPS Location Row + Embedded Interactive OSM Mini-Map */}
          {hasGps && (
            <div className="space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-content-secondary">
                  <MapPin className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-center justify-between gap-2">
                    {photo.locationCity && photo.locationCountry ? (
                      <button
                        type="button"
                        onClick={() => {
                          const params = new URLSearchParams({
                            type: "place",
                            city: photo.locationCity!,
                            country: photo.locationCountry!,
                          });
                          if (photo.locationState) {
                            params.set("state", photo.locationState);
                          }
                          onNavigateWithReturn(`/explore/curated?${params.toString()}`);
                        }}
                        className="text-left text-xs font-semibold text-content-primary hover:text-accent transition-colors truncate cursor-pointer"
                        title={`Explore all photos in ${photo.locationName}`}
                      >
                        {photo.locationName ||
                          `${photo.locationCity}, ${photo.locationCountry}`}
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-content-primary truncate">
                        {photo.locationName || "Location (GPS)"}
                      </span>
                    )}
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${photo.latitude}&mlon=${photo.longitude}#map=15/${photo.latitude}/${photo.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                    >
                      <span>Open in OSM</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="font-mono text-[11px] text-content-muted mt-0.5">
                    {photo.latitude!.toFixed(5)}, {photo.longitude!.toFixed(5)}
                  </div>
                </div>
              </div>

              <OsmMiniMap
                latitude={photo.latitude!}
                longitude={photo.longitude!}
              />
            </div>
          )}
        </div>

        {/* People Section */}
        <div className="space-y-2.5 pt-2 border-t border-border-subtle">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-accent" />
              People
            </h4>
            <button
              type="button"
              onClick={onToggleAddingPerson}
              className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
            >
              <UserPlus className="h-3 w-3" />
              <span>{addingPerson ? "Close" : "Add"}</span>
            </button>
          </div>

          {addingPerson && (
            <div className="rounded-2xl border border-border-default bg-canvas/70 p-2.5 space-y-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = personNameInput.trim();
                  if (!trimmed) return;
                  const existing = peopleOptions.find(
                    (p) => p.name?.toLowerCase() === trimmed.toLowerCase(),
                  );
                  if (existing) {
                    onAssignPerson({ personId: existing.id });
                  } else {
                    onAssignPerson({ newPersonName: trimmed });
                  }
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={personNameInput}
                  onChange={(e) => onPersonNameInputChange(e.target.value)}
                  placeholder="Type name or pick below..."
                  autoFocus
                  className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!personNameInput.trim() || personBusy}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  title="Add person"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>

              {peopleOptions.length > 0 && (
                <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 pt-0.5">
                  {peopleOptions
                    .filter((p) => {
                      const q = personNameInput.trim().toLowerCase();
                      const alreadyTagged = detailedPhoto?.faces?.some(
                        (f) => f.personId === p.id,
                      );
                      if (alreadyTagged) return false;
                      return !q || (p.name || "").toLowerCase().includes(q);
                    })
                    .slice(0, 12)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={personBusy}
                        onClick={() => onAssignPerson({ personId: p.id })}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface hover:border-accent hover:bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
                      >
                        <span>{p.name || "Unnamed"}</span>
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {detailedPhoto?.faces && detailedPhoto.faces.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {detailedPhoto.faces.map((f) => (
                <span
                  key={f.id}
                  className="inline-flex items-center gap-1 rounded-full bg-accent-subtle text-accent border border-accent-border pl-3 pr-1.5 py-1 text-xs font-medium"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (f.personId) {
                        onNavigateWithReturn(`/explore/people/${f.personId}`);
                      }
                    }}
                    className={`truncate max-w-[140px] ${
                      f.personId ? "hover:underline cursor-pointer" : "cursor-default"
                    }`}
                  >
                    {f.personName || "Unnamed Person"}
                  </button>
                  {f.personId && f.detectionSource === DetectionSource.ML && (
                    <button
                      type="button"
                      disabled={personBusy}
                      onClick={() => onUnassignFace(f.id)}
                      className="rounded-full p-0.5 hover:bg-warning-subtle text-accent/80 hover:text-warning transition-colors cursor-pointer"
                      title="Not this person (unassign & remember)"
                    >
                      <UserX className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={personBusy}
                    onClick={() => onRemoveFace(f.id)}
                    className="rounded-full p-0.5 hover:bg-danger-subtle text-accent/80 hover:text-danger transition-colors cursor-pointer"
                    title={
                      f.detectionSource === DetectionSource.ML
                        ? "Delete face detection"
                        : "Remove tag"
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : !addingPerson ? (
            <p className="text-[11px] text-content-muted">
              No people tagged in this media yet.
            </p>
          ) : null}
        </div>

        {/* Tags Section */}
        <div className="space-y-2.5 pt-2 border-t border-border-subtle">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
              <Tag className="h-3.5 w-3.5 text-accent" />
              Tags
            </h4>
            <button
              type="button"
              onClick={onToggleAddingTag}
              className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>{addingTag ? "Close" : "Add"}</span>
            </button>
          </div>

          {addingTag && (
            <div className="rounded-2xl border border-border-default bg-canvas/70 p-2.5 space-y-2">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = tagNameInput.trim();
                  if (!trimmed) return;
                  onAssignTag({ newTagName: trimmed });
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={tagNameInput}
                  onChange={(e) => onTagNameInputChange(e.target.value)}
                  placeholder="Type tag name or pick below..."
                  autoFocus
                  className="min-w-0 flex-1 rounded-xl border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-content-primary focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!tagNameInput.trim() || tagBusy}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground hover:opacity-90 disabled:opacity-40 cursor-pointer"
                  title="Add tag"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>

              {(() => {
                const q = tagNameInput.trim().toLowerCase();
                const existingIds = new Set(
                  (detailedPhoto?.tags ?? []).map((existing) => existing.id),
                );
                const existingNames = new Set(
                  (detailedPhoto?.tags ?? []).map((existing) =>
                    existing.name.trim().toLowerCase(),
                  ),
                );

                const visibleSuggested = suggestedTags
                  .filter((t) => {
                    if (existingIds.has(t.id)) return false;
                    if (existingNames.has(t.name.trim().toLowerCase())) return false;
                    return !q || t.name.toLowerCase().includes(q);
                  })
                  .slice(0, 10);

                const suggestedIds = new Set(visibleSuggested.map((t) => t.id));
                const visiblePopular = tagOptions
                  .filter((t) => {
                    if (existingIds.has(t.id) || suggestedIds.has(t.id)) return false;
                    return !q || t.name.toLowerCase().includes(q);
                  })
                  .slice(0, visibleSuggested.length > 0 ? 8 : 14);

                if (visibleSuggested.length === 0 && visiblePopular.length === 0) {
                  return null;
                }

                return (
                  <div className="space-y-2 pt-0.5">
                    {visibleSuggested.length > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-accent">
                          <Sparkles className="h-3 w-3" />
                          <span>Suggested for this photo</span>
                        </div>
                        <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1">
                          {visibleSuggested.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              disabled={tagBusy}
                              onClick={() => onAssignTag({ tagId: t.id })}
                              className="inline-flex items-center gap-1 rounded-full border border-accent-border bg-accent-subtle hover:bg-accent/20 px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
                            >
                              <span>#{t.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {visiblePopular.length > 0 && (
                      <div className="space-y-1">
                        {visibleSuggested.length > 0 && (
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-content-subtle">
                            {q ? "Matching in Space" : "Popular in Space"}
                          </div>
                        )}
                        <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1">
                          {visiblePopular.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              disabled={tagBusy}
                              onClick={() => onAssignTag({ tagId: t.id })}
                              className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface hover:border-accent hover:bg-surface-hover px-2.5 py-1 text-[11px] font-medium text-content-secondary hover:text-content-primary transition-colors cursor-pointer"
                            >
                              <span>#{t.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {detailedPhoto?.tags && detailedPhoto.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {detailedPhoto.tags.map((t) => (
                <span
                  key={t.id}
                  className="inline-flex items-center gap-1 rounded-full bg-muted text-content-secondary border border-border-subtle pl-3 pr-1.5 py-1 text-xs font-medium"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateWithReturn(
                        `/explore/curated?type=tag&id=${t.id}&name=${encodeURIComponent(t.name)}`,
                      );
                    }}
                    className="truncate max-w-[140px] hover:text-accent hover:underline cursor-pointer"
                  >
                    #{t.name}
                  </button>
                  <button
                    type="button"
                    disabled={tagBusy}
                    onClick={() => onRemoveTag(t.id)}
                    className="rounded-full p-0.5 hover:bg-surface-hover text-content-muted hover:text-danger transition-colors cursor-pointer"
                    title="Remove tag"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          ) : !addingTag ? (
            <p className="text-[11px] text-content-muted">
              No tags on this media yet.
            </p>
          ) : null}
        </div>

        {/* Extracted Text (OCR) */}
        {detailedPhoto?.ocrText && (
          <div className="space-y-2 pt-2 border-t border-border-subtle">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-accent" />
                Text in Image (OCR)
              </h4>
              <button
                type="button"
                onClick={() => onCopyOcrText(detailedPhoto.ocrText || "")}
                className="inline-flex items-center gap-1 rounded-full bg-surface-hover hover:bg-muted px-2.5 py-1 text-[11px] font-medium text-accent transition-colors cursor-pointer"
                title="Copy extracted text"
              >
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl border border-border-subtle bg-canvas/70 px-3 py-2 font-mono text-[11px] leading-relaxed text-content-secondary">
              {detailedPhoto.ocrText}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
