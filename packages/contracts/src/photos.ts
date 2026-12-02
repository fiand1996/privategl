import type { MediaTimelineView, MediaType } from "./enums.js";
import type { MediaFaceRecord } from "./people.js";
import type { TagRecord } from "./tags.js";

// ==========================================
// Media Item DTOs
// ==========================================

export interface MediaItemRecord {
  id: string;
  libraryId: string;
  directoryPath: string;
  filename: string;
  relativePath: string;
  absolutePath: string;
  mediaType: MediaType;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
  durationSeconds: number | null;
  takenAt: string | null;
  fileCreatedAt: string;
  fileModifiedAt: string;
  hash: string | null;
  isFavorite: boolean;
  rating: number; // 0 - 5
  title: string | null;
  description: string | null;
  ocrText?: string | null;
  latitude: number | null;
  longitude: number | null;
  locationCity: string | null;
  locationState: string | null;
  locationCountry: string | null;
  locationCountryCode: string | null;
  locationName: string | null;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: number | null;
  aperture: number | null;
  iso: number | null;
  shutterSpeed: string | null;
  orientation: number | null;
  hasThumbnail: boolean;
  isAnimated: boolean;
  isArchived: boolean;
  trashedAt: string | null;
  tags?: TagRecord[];
  faces?: MediaFaceRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface MediaTimelineGroup {
  dateKey: string;
  dateLabel: string;
  locationLabel?: string | null;
  items: MediaItemRecord[];
}

export interface MediaTimelineResponse {
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
  totalItems: number;
}

export interface GearFilterCombination {
  make: string | null;
  model: string | null;
  lens: string | null;
  count: number;
}

export interface LocationFilterCombination {
  country: string | null;
  state: string | null;
  city: string | null;
  count: number;
}

export interface MediaLocationFilterOptionsResponse {
  countries: string[];
  states: string[];
  cities: string[];
  combinations: LocationFilterCombination[];
}

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapClusterItem {
  clusterId: string;
  latitude: number;
  longitude: number;
  count: number;
  coverMediaId: string;
  mediaId: string | null;
  bounds: MapBounds;
}

export interface MapClustersResponse {
  clusters: MapClusterItem[];
  totalGeotagged: number;
  bounds: MapBounds | null;
}

export interface MediaGearFilterOptionsResponse {
  makes: string[];
  models: string[];
  lenses: string[];
  combinations: GearFilterCombination[];
}

export interface MediaQueryInput {
  cursor?: string;
  limit?: number;
  dateGrouping?: "day" | "month" | "year";
  view?: MediaTimelineView;
  favoriteOnly?: boolean;
  hasOcr?: boolean;
  rating?: number;
  minRating?: number;
  mediaType?: MediaType;
  search?: string;
  searchType?: "context" | "filename" | "description" | "path" | "semantic";
  similarToId?: string;
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  focalLength?: number;
  aperture?: number;
  iso?: number;
  focalLengthMin?: number;
  focalLengthMax?: number;
  isoMin?: number;
  isoMax?: number;
  tagId?: string;
  personId?: string;
  personIds?: string[];
  dateFrom?: string;
  dateTo?: string;
  north?: number;
  south?: number;
  east?: number;
  west?: number;
  locationCity?: string;
  locationState?: string;
  locationCountry?: string;
  albumId?: string;
  folderPath?: string;
  topic?:
    | "panoramas"
    | "vertical"
    | "portraits"
    | "raw"
    | "geotagged"
    | "long-exposure"
    | "night"
    | "videos";
  sortBy?: "takenAt" | "createdAt" | "rating" | "sizeBytes" | "filename";
  sortOrder?: "asc" | "desc";
}

export interface BulkUpdateMediaInput {
  ids: string[];
  isFavorite?: boolean;
  isArchived?: boolean;
  isTrashed?: boolean;
  rating?: number;
  tagsToAdd?: string[];
  tagsToRemove?: string[];
  peopleToAdd?: string[];
  peopleToRemove?: string[];
  title?: string;
  description?: string;
  takenAt?: string;
}

export interface SingleUpdateMediaInput {
  isFavorite?: boolean;
  isArchived?: boolean;
  isTrashed?: boolean;
  rating?: number;
  title?: string;
  description?: string;
  takenAt?: string;
  tagIds?: string[];
}

export interface DeleteMediaInput {
  ids: string[];
}

export interface DeleteMediaResult {
  deletedCount: number;
  freedBytes: number;
  errorsCount: number;
}

// ==========================================
// Photo Editing & AI Edit DTOs
// ==========================================

export enum PhotoEditSaveMode {
  OVERWRITE = "overwrite",
  COPY = "copy",
}

export const PHOTO_EDIT_SAVE_MODES = [
  PhotoEditSaveMode.OVERWRITE,
  PhotoEditSaveMode.COPY,
] as const;

export enum PhotoAiEditAction {
  REMOVE_BACKGROUND = "remove-background",
  UPSCALE = "upscale",
  PROMPT_EDIT = "prompt-edit",
}

export const PHOTO_AI_EDIT_ACTIONS = [
  PhotoAiEditAction.REMOVE_BACKGROUND,
  PhotoAiEditAction.UPSCALE,
  PhotoAiEditAction.PROMPT_EDIT,
] as const;

export enum ImageEditProviderProtocol {
  GEMINI = "gemini",
  FAL = "fal",
  OPENAI_IMAGES = "openai_images",
  OPENROUTER_IMAGE = "openrouter_image",
}

export const IMAGE_EDIT_PROVIDER_PROTOCOLS = [
  ImageEditProviderProtocol.GEMINI,
  ImageEditProviderProtocol.FAL,
  ImageEditProviderProtocol.OPENAI_IMAGES,
  ImageEditProviderProtocol.OPENROUTER_IMAGE,
] as const;

export enum ImageEditProviderPreset {
  GEMINI = "gemini",
  FAL = "fal",
  OPENAI = "openai",
  OPENROUTER = "openrouter",
  CUSTOM = "custom",
}

export const IMAGE_EDIT_PROVIDER_PRESETS = [
  ImageEditProviderPreset.GEMINI,
  ImageEditProviderPreset.FAL,
  ImageEditProviderPreset.OPENAI,
  ImageEditProviderPreset.OPENROUTER,
  ImageEditProviderPreset.CUSTOM,
] as const;

export interface ImageEditProviderConfig {
  id: string;
  name: string;
  preset: ImageEditProviderPreset;
  protocol: ImageEditProviderProtocol;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  isEnabled: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateImageEditProviderInput {
  name: string;
  preset: ImageEditProviderPreset;
  protocol: ImageEditProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  isEnabled?: boolean;
  isDefault?: boolean;
}

export interface UpdateImageEditProviderInput {
  name?: string;
  preset?: ImageEditProviderPreset;
  protocol?: ImageEditProviderProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  isEnabled?: boolean;
  isDefault?: boolean;
}

export interface TestImageEditProviderInput {
  providerId?: string;
  protocol?: ImageEditProviderProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string | null;
}

export interface TestImageEditProviderResult {
  reachable: boolean;
  modelValid?: boolean | null;
  checkedModel?: string;
  latencyMs: number | null;
  detectedModels?: string[];
  message?: string;
}

export interface PromptEditProviderInfo {
  id: string;
  name: string;
  label: string;
  protocol: ImageEditProviderProtocol;
  model: string;
  configured: boolean;
  isDefault: boolean;
}

export interface PhotoEditCapabilities {
  localMlOnline: boolean;
  promptProviders: PromptEditProviderInfo[];
}

export interface PhotoEditCropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AiEditPreviewInput {
  action: PhotoAiEditAction;
  rotate?: 0 | 90 | 180 | 270;
  crop?: PhotoEditCropRect;
  prompt?: string;
  providerId?: string;
}

export interface AiEditPreviewResult {
  previewToken: string;
  action: PhotoAiEditAction;
  width: number;
  height: number;
  supportsOverwrite: boolean;
  targetExtension: string;
  model: string;
}

export interface EditPhotoInput {
  mode: PhotoEditSaveMode;
  rotate?: 0 | 90 | 180 | 270;
  crop?: PhotoEditCropRect;
  aiPreviewToken?: string;
}

export interface EditPhotoResult {
  mode: PhotoEditSaveMode;
  item: MediaItemRecord;
}
