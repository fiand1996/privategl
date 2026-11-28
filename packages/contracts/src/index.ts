// ==========================================
// API Response & Pagination Wrappers
// ==========================================

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  code: string;
  message: string;
  details?: ApiErrorDetail[] | unknown;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: ApiErrorResponse;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface PaginatedResponse<T> {
  success: true;
  data: T[];
  pagination: PaginationMeta;
}

export interface PaginatedItemsResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

// ==========================================
// Enums & Constants
// ==========================================

export enum UserRole {
  ADMIN = "admin",
  USER = "user",
}

export const USER_ROLES = [UserRole.ADMIN, UserRole.USER] as const;

export enum UserStatus {
  ACTIVE = "active",
  SUSPENDED = "suspended",
}

export const USER_STATUSES = [UserStatus.ACTIVE, UserStatus.SUSPENDED] as const;

export enum SpaceRole {
  OWNER = "owner",
  EDITOR = "editor",
  VIEWER = "viewer",
}

export const SPACE_ROLES = [
  SpaceRole.OWNER,
  SpaceRole.EDITOR,
  SpaceRole.VIEWER,
] as const;

export enum SseEventType {
  PING = "ping",
  SYSTEM_NOTICE = "system_notice",
  USER_UPDATED = "user_updated",
  USER_DELETED = "user_deleted",
  MEDIA_SCANNED = "media_scanned",
  SCAN_PROGRESS = "scan_progress",
  SCAN_COMPLETED = "scan_completed",
  SCAN_FAILED = "scan_failed",
  MEDIA_UPDATED = "media_updated",
  MEDIA_DELETED = "media_deleted",
  ALBUM_UPDATED = "album_updated",
  TAG_UPDATED = "tag_updated",
  PEOPLE_UPDATED = "people_updated",
  ML_UPDATED = "ml_updated",
}

export const SSE_EVENT_TYPES = [
  SseEventType.PING,
  SseEventType.SYSTEM_NOTICE,
  SseEventType.USER_UPDATED,
  SseEventType.USER_DELETED,
  SseEventType.MEDIA_SCANNED,
  SseEventType.SCAN_PROGRESS,
  SseEventType.SCAN_COMPLETED,
  SseEventType.SCAN_FAILED,
  SseEventType.MEDIA_UPDATED,
  SseEventType.MEDIA_DELETED,
  SseEventType.ALBUM_UPDATED,
  SseEventType.TAG_UPDATED,
  SseEventType.PEOPLE_UPDATED,
  SseEventType.ML_UPDATED,
] as const;

export enum MediaType {
  PHOTO = "photo",
  VIDEO = "video",
}

export const MEDIA_TYPES = [MediaType.PHOTO, MediaType.VIDEO] as const;

export enum MediaTimelineView {
  LIBRARY = "library",
  ARCHIVE = "archive",
  TRASH = "trash",
}

export const MEDIA_TIMELINE_VIEWS = [
  MediaTimelineView.LIBRARY,
  MediaTimelineView.ARCHIVE,
  MediaTimelineView.TRASH,
] as const;

export enum AlbumType {
  DIRECTORY = "directory",
  VIRTUAL = "virtual",
  SMART = "smart",
}

export const ALBUM_TYPES = [
  AlbumType.DIRECTORY,
  AlbumType.VIRTUAL,
  AlbumType.SMART,
] as const;

export enum ScanStatus {
  IDLE = "idle",
  SCANNING = "scanning",
  COMPLETED = "completed",
  FAILED = "failed",
}

export const SCAN_STATUSES = [
  ScanStatus.IDLE,
  ScanStatus.SCANNING,
  ScanStatus.COMPLETED,
  ScanStatus.FAILED,
] as const;

export enum ScanType {
  FULL = "full",
  INCREMENTAL = "incremental",
}

export const SCAN_TYPES = [ScanType.FULL, ScanType.INCREMENTAL] as const;

export enum DetectionSource {
  MANUAL = "manual",
  ML = "ml",
}

export const DETECTION_SOURCES = [
  DetectionSource.MANUAL,
  DetectionSource.ML,
] as const;

export enum MomentKind {
  ON_THIS_DAY = "on_this_day",
  TRIP = "trip",
  MONTHLY_HIGHLIGHT = "monthly_highlight",
  RECENT_HIGHLIGHT = "recent_highlight",
}

export const MOMENT_KINDS = [
  MomentKind.ON_THIS_DAY,
  MomentKind.TRIP,
  MomentKind.MONTHLY_HIGHLIGHT,
  MomentKind.RECENT_HIGHLIGHT,
] as const;

export enum SpaceMlPreset {
  OFF = "off",
  PHOTOGRAPHY = "photography",
  DOCUMENTS = "documents",
  ILLUSTRATION = "illustration",
  CUSTOM = "custom",
}

export const SPACE_ML_PRESETS = [
  SpaceMlPreset.OFF,
  SpaceMlPreset.PHOTOGRAPHY,
  SpaceMlPreset.DOCUMENTS,
  SpaceMlPreset.ILLUSTRATION,
  SpaceMlPreset.CUSTOM,
] as const;

export interface SpaceMlConfig {
  preset: SpaceMlPreset;
  enableSemanticSearch: boolean;
  enableOcr: boolean;
  enableFaceDetection: boolean;
  enableIllustrationTagger: boolean;
  enableAutoTags: boolean;
}

// ==========================================
// Auth DTOs
// ==========================================

export interface AuthUser {
  id: string;
  username: string;
  email?: string | null;
  role: UserRole;
  status: UserStatus;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface RegisterInput {
  username: string;
  password: string;
  email?: string;
}

export interface AuthTokenResult {
  token: string;
  user: AuthUser;
}

export interface AuthSetupStatus {
  needsSetup: boolean;
  registrationOpen: boolean;
}

export interface UpdateProfileInput {
  username?: string;
  email?: string;
  currentPassword?: string;
  newPassword?: string;
}

// ==========================================
// User Management (RBAC) DTOs
// ==========================================

export interface UserManagementStats {
  apiKeysCount: number;
}

export interface UserManagementRecord extends AuthUser {
  stats?: UserManagementStats;
}

export interface AdminCreateUserInput {
  username: string;
  password: string;
  email?: string;
  role?: UserRole;
}

export interface AdminUpdateUserInput {
  username?: string;
  email?: string;
  role?: UserRole;
  status?: UserStatus;
}

export interface AdminResetPasswordInput {
  newPassword: string;
}

export interface QueryUsersInput {
  page?: number;
  limit?: number;
  search?: string;
  role?: UserRole;
  status?: UserStatus;
  sortBy?: "createdAt" | "username" | "role" | "status" | "lastLoginAt";
  sortOrder?: "asc" | "desc";
}

// ==========================================
// API Key DTOs
// ==========================================

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreateApiKeyInput {
  name: string;
  expiresInDays?: number;
}

export interface CreateApiKeyResult {
  apiKey: ApiKeySummary;
  rawKey: string; // Only displayed once upon creation
}

// ==========================================
// Health & System DTOs
// ==========================================

export interface ServiceHealthStatus {
  status: "up" | "down" | "degraded";
  message?: string;
  responseTimeMs?: number;
}

export interface HealthCheckResult {
  status: "ok" | "degraded" | "error";
  version: string;
  uptime: {
    seconds: number;
    formatted: string;
  };
  timestamp: string;
  memory: {
    rss: string;
    heapTotal: string;
    heapUsed: string;
  };
  services: {
    database: ServiceHealthStatus;
    redis: ServiceHealthStatus;
  };
}

// ==========================================
// Settings DTOs
// ==========================================

export interface AppSettings {
  appName: string;
  allowRegistration: boolean;
  themePreference: "dark" | "light" | "system";
  accentColor: string;
  trashRetentionDays: number; // 0 = never auto-purge, >0 = auto-delete after N days
  autoScanIntervalMinutes: number; // 0 = disabled, >0 = periodic incremental scan interval
  enableFileWatcher: boolean; // live fs.watch debounce trigger for autoScan libraries
  scanConcurrency: number; // parallel file inspection count per directory batch
  scanYieldMs: number; // cooperative event-loop pause (ms) between scanner batches
  thumbnailConcurrency: number; // BullMQ thumbnail worker concurrency
  resumeInterruptedScansOnBoot: boolean; // auto-resume scanning libraries after restart
  mlEnabled: boolean; // Master opt-in switch for optional Machine Learning engine
  mlAutoProcess: boolean; // Auto-queue newly scanned/uploaded media for enabled ML pipelines
}

export interface UpdateSettingsInput {
  appName?: string;
  allowRegistration?: boolean;
  themePreference?: "dark" | "light" | "system";
  accentColor?: string;
  trashRetentionDays?: number;
  autoScanIntervalMinutes?: number;
  enableFileWatcher?: boolean;
  scanConcurrency?: number;
  scanYieldMs?: number;
  thumbnailConcurrency?: number;
  resumeInterruptedScansOnBoot?: boolean;
  mlEnabled?: boolean;
  mlAutoProcess?: boolean;
}

// ==========================================
// Server-Sent Events (SSE) Contracts
// ==========================================

export interface SseMessage<T = unknown> {
  id?: string;
  event: SseEventType;
  data: T;
  timestamp: string;
}

// ==========================================
// Spaces & Multi-Tenancy DTOs
// ==========================================

export interface SpaceRecord {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  role: SpaceRole;
  libraryCount: number;
  memberCount: number;
  mlConfig: SpaceMlConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSpaceInput {
  name: string;
  description?: string | null;
  mlPreset?: SpaceMlPreset;
  mlConfig?: Partial<SpaceMlConfig>;
}

export interface UpdateSpaceInput {
  name?: string;
  description?: string | null;
  isDefault?: boolean;
  mlPreset?: SpaceMlPreset;
  mlConfig?: Partial<SpaceMlConfig>;
}

export interface CleanupThumbnailsResult {
  scannedFiles: number;
  deletedFiles: number;
  reclaimedBytes: number;
}

export interface RegenerateThumbnailsResult {
  queuedCount: number;
  deletedCount: number;
}

// ==========================================
// Media Library & Storage DTOs
// ==========================================

export interface LibraryRecord {
  id: string;
  spaceId: string;
  name: string;
  path: string;
  isEnabled: boolean;
  autoScan: boolean;
  lastScannedAt: string | null;
  scanStatus: ScanStatus;
  itemCount: number;
  thumbnailCount?: number;
  coverMediaId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLibraryInput {
  name: string;
  path: string;
  autoScan?: boolean;
}

export interface UpdateLibraryInput {
  name?: string;
  isEnabled?: boolean;
  autoScan?: boolean;
}

export interface TriggerScanInput {
  scanType?: ScanType;
}

export interface LibraryStorageStats {
  totalLibraries: number;
  totalMedia: number;
  activeMedia: number;
  activePhotos: number;
  activeVideos: number;
  archivedMedia: number;
  trashedMedia: number;
  totalSizeBytes: number;
  activeSizeBytes: number;
}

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

export enum PromptEditProviderId {
  GEMINI = "gemini",
  FAL = "fal",
}

export const PROMPT_EDIT_PROVIDER_IDS = [
  PromptEditProviderId.GEMINI,
  PromptEditProviderId.FAL,
] as const;

export interface PromptEditProviderInfo {
  id: PromptEditProviderId;
  label: string;
  model: string;
  configured: boolean;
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
  provider?: PromptEditProviderId;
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

// ==========================================
// Album DTOs (Directory & Virtual)
// ==========================================

export interface SmartAlbumRule {
  search?: string;
  searchType?: "context" | "filename" | "description" | "path" | "semantic";
  favoriteOnly?: boolean;
  hasOcr?: boolean;
  minRating?: number;
  mediaType?: MediaType;
  personIds?: string[];
  tagIds?: string[];
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  locationCountry?: string;
  locationState?: string;
  locationCity?: string;
  dateFrom?: string;
  dateTo?: string;
  includeArchived?: boolean;
}

export interface AlbumRecord {
  id: string;
  name: string;
  description: string | null;
  albumType: AlbumType;
  directoryPath: string | null;
  libraryId: string | null;
  coverMediaId: string | null;
  smartQuery: SmartAlbumRule | null;
  coverItem?: MediaItemRecord | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVirtualAlbumInput {
  name: string;
  description?: string;
  coverMediaId?: string;
  mediaIds?: string[];
  smartQuery?: SmartAlbumRule;
}

export interface UpdateVirtualAlbumInput {
  name?: string;
  description?: string | null;
  coverMediaId?: string | null;
  addMediaIds?: string[];
  removeMediaIds?: string[];
  smartQuery?: SmartAlbumRule;
}

export interface QueryAlbumsInput {
  type?: AlbumType;
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: "createdAt" | "name" | "updatedAt";
  sortOrder?: "asc" | "desc";
}

export interface AlbumsListResponse {
  items: AlbumRecord[];
  pagination: PaginationMeta;
  counts: {
    directory: number;
    virtual: number;
    smart: number;
  };
}

// ==========================================
// Tag DTOs
// ==========================================

export interface TagRecord {
  id: string;
  name: string;
  color: string | null;
  mediaCount: number;
  createdAt: string;
}

export interface CreateTagInput {
  name: string;
  color?: string;
}

export interface UpdateTagInput {
  name?: string;
  color?: string | null;
}

// ==========================================
// People & Face DTOs (AI-Ready)
// ==========================================

export interface BoundingBox {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  width: number; // 0..1 normalized
  height: number; // 0..1 normalized
}

export interface PersonRecord {
  id: string;
  name: string | null;
  thumbnailMediaId: string | null;
  representativeFaceId: string | null;
  isHidden: boolean;
  mediaCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UnassignedFaceRecord {
  id: string;
  mediaId: string;
  filename: string;
  boundingBox: BoundingBox | null;
  confidence: number | null;
  createdAt: string;
}

export interface AssignExistingFaceInput {
  personId?: string;
  newPersonName?: string;
}

export interface CreatePersonInput {
  name: string;
  thumbnailMediaId?: string;
}

export interface UpdatePersonInput {
  name?: string;
  thumbnailMediaId?: string | null;
  isHidden?: boolean;
}

export interface MergePeopleInput {
  sourcePersonId?: string;
  sourcePersonIds?: string[];
  targetPersonId: string;
}

export interface MediaFaceRecord {
  id: string;
  mediaId: string;
  personId: string | null;
  personName?: string | null;
  boundingBox: BoundingBox | null;
  confidence: number | null;
  detectionSource: DetectionSource;
  modelName: string | null;
  createdAt: string;
}

export interface AssignFaceToPersonInput {
  personId?: string;
  newPersonName?: string;
  boundingBox?: BoundingBox;
}

export type AssignFaceInput = AssignFaceToPersonInput;

// ==========================================
// Folder Explorer DTOs
// ==========================================

export interface FolderBreadcrumb {
  name: string;
  path: string;
}

export enum FolderSortOption {
  NAME_ASC = "name-asc",
  NAME_DESC = "name-desc",
  NEWEST = "newest",
  LARGEST = "largest",
}

export const FOLDER_SORT_OPTIONS = [
  FolderSortOption.NAME_ASC,
  FolderSortOption.NAME_DESC,
  FolderSortOption.NEWEST,
  FolderSortOption.LARGEST,
] as const;

export interface FolderSubdirectory {
  name: string;
  path: string;
  itemCount: number;
  coverMediaId: string | null;
}

export interface FolderBrowseResponse {
  libraryId: string;
  libraryName: string;
  currentPath: string;
  breadcrumbs: FolderBreadcrumb[];
  folders: FolderSubdirectory[];
  media: MediaItemRecord[];
  totalFolders: number;
  totalMedia: number;
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CreateFolderInput {
  libraryId: string;
  parentPath?: string;
  name: string;
}

export interface MoveMediaInput {
  mediaIds: string[];
  targetLibraryId: string;
  targetPath?: string;
  conflictStrategy?: "rename" | "skip";
}

export interface MoveMediaResult {
  movedCount: number;
  skippedCount: number;
  failedCount: number;
  movedIds: string[];
  errors: string[];
}

export interface FolderUploadResult {
  item: MediaItemRecord;
  finalFilename: string;
  renamed: boolean;
}

// ==========================================
// Explore Discovery DTOs
// ==========================================

export interface GearStatsSummary {
  cameras: { camera: string; count: number }[];
  lenses: { lens: string; count: number }[];
  focalLengths: { range: string; count: number }[];
  apertures: { aperture: string; count: number }[];
  isos: { range: string; count: number }[];
}

export interface SmartTopicSummary {
  id: string;
  title: string;
  description: string;
  count: number;
}

export interface PlaceSummary {
  city: string;
  state: string | null;
  country: string;
  countryCode: string | null;
  label: string;
  count: number;
  coverMediaId: string | null;
}

export interface ExploreSummaryResponse {
  totalPhotos: number;
  totalVideos: number;
  totalFavorites: number;
  totalWithOcr: number;
  favoriteCoverId: string | null;
  topRatedCoverId: string | null;
  videoCoverId: string | null;
  totalAlbums: number;
  duplicateGroupsCount: number;
  duplicateReclaimableBytes: number;
  ratingDistribution: { rating: number; count: number }[];
  topics: SmartTopicSummary[];
  places: PlaceSummary[];
  geotaggedPendingPlacesCount: number;
  gear: GearStatsSummary;
  topTags: TagRecord[];
  topPeople: PersonRecord[];
  totalTagsCount?: number;
  totalPeopleCount?: number;
  totalPlacesCount?: number;
  unassignedFacesCount: number;
}

export interface BackfillPlacesResult {
  scannedCount: number;
  updatedCount: number;
  skippedCount: number;
}

export interface DuplicateGroupRecord {
  hash: string;
  sizeBytes: number;
  reclaimableBytes: number;
  count: number;
  items: MediaItemRecord[];
}

export interface DuplicatesResponse {
  groups: DuplicateGroupRecord[];
  totalGroups: number;
  totalDuplicateFiles: number;
  totalReclaimableBytes: number;
  unhashedCount: number;
}

export type NearDuplicateKind = "visual" | "burst";

export interface NearDuplicateGroupRecord {
  id: string;
  kind: NearDuplicateKind;
  similarity: number | null;
  reclaimableBytes: number;
  count: number;
  items: MediaItemRecord[];
}

export interface NearDuplicatesResponse {
  groups: NearDuplicateGroupRecord[];
  totalGroups: number;
  totalExtraItems: number;
  totalReclaimableBytes: number;
  hasEmbeddings: boolean;
}

export interface BackfillHashesResult {
  scannedCount: number;
  updatedCount: number;
  errorsCount: number;
}

// ==========================================
// Moments Discovery DTOs
// ==========================================

export interface MomentCoverSummary {
  id: string;
  kind: MomentKind;
  title: string;
  subtitle: string;
  coverMediaId: string;
  coverAspectRatio: number | null;
  coverMediaType: MediaType;
  itemCount: number;
  dateFrom: string;
  dateTo: string;
  yearsAgo?: number | null;
  locationLabel?: string | null;
  isDismissed?: boolean;
}

export interface MomentsListResponse {
  moments: MomentCoverSummary[];
  dismissedCount: number;
}

export interface MomentDetailResponse {
  moment: MomentCoverSummary;
  groups: MediaTimelineGroup[];
  nextCursor: string | null;
  hasMore: boolean;
  totalItems: number;
}

// ==========================================
// Machine Learning Engine & Semantic Search DTOs
// ==========================================

export interface MlModelInfo {
  name: string | null;
  loaded: boolean;
  provider?: string | null;
}

export interface MlModelsSummary {
  embedding: MlModelInfo;
  faces: MlModelInfo;
  ocr: MlModelInfo;
  illustrationTagger: MlModelInfo;
  removeBackground: MlModelInfo;
  upscale: MlModelInfo;
}

export interface MlEngineStatusResponse {
  enabled: boolean;
  autoProcess: boolean;
  serviceUrl: string;
  online: boolean;
  device: string | null;
  gpuName: string | null;
  vramAllocatedMb: number | null;
  vramTotalMb: number | null;
  model: string | null;
  modelLoaded: boolean;
  models: MlModelsSummary | null;
  queuePaused: boolean;
  queueCounts: {
    waiting: number;
    active: number;
    failed: number;
  };
  spaceStats: {
    semanticEnabledInSpace: boolean;
    totalActiveMedia: number;
    embeddedCount: number;
    pendingCount: number;
    facesEnabledInSpace: boolean;
    totalPhotosInSpace: number;
    facesScannedCount: number;
    facesPendingCount: number;
    facesDetectedCount: number;
    unassignedFacesCount: number;
    peopleClustersCount: number;
    ocrEnabledInSpace: boolean;
    ocrScannedCount: number;
    ocrPendingCount: number;
    illustrationTaggerEnabledInSpace: boolean;
    illustrationTaggedCount: number;
    illustrationPendingCount: number;
    autoTagsEnabledInSpace: boolean;
    autoTaggedCount: number;
    autoTagsPendingCount: number;
    tagsCountInSpace: number;
  };
}

export type MlReindexModule =
  | "semantic"
  | "faces"
  | "ocr"
  | "illustrationTagger"
  | "autoTags";

export interface MlReindexRequest {
  modules?: MlReindexModule[];
  mediaIds?: string[];
}

export interface MlSearchByRegionRequest {
  mediaId: string;
  crop: BoundingBox;
  view?: MediaTimelineView;
  limit?: number;
}

export interface MlTriggerIndexResponse {
  queuedCount: number;
  facesQueuedCount: number;
  ocrQueuedCount: number;
  illustrationTaggedQueuedCount: number;
  autoTagsQueuedCount: number;
  alreadyIndexedCount: number;
  skippedDisabled: boolean;
}

export interface MlClusterFacesResponse {
  assignedCount: number;
  newClustersCount: number;
  totalUnassignedEvaluated: number;
}

// ==========================================
// Settings & Scanner DTOs
// ==========================================

export interface MediaProcessingSettings {
  thumbnailDirectory: string;
  thumbnailQuality: number;
  smallSize: number;
  mediumSize: number;
  largeSize: number;
  extractVideoThumbnails: boolean;
  autoScanIntervalMinutes: number;
  enableFileWatcher: boolean;
}

export interface UpdateMediaProcessingSettingsInput {
  thumbnailDirectory?: string;
  thumbnailQuality?: number;
  smallSize?: number;
  mediumSize?: number;
  largeSize?: number;
  extractVideoThumbnails?: boolean;
  autoScanIntervalMinutes?: number;
  enableFileWatcher?: boolean;
}

export interface ScanProgressEventData {
  spaceId?: string;
  libraryId: string;
  libraryName: string;
  status: ScanStatus;
  scanType: ScanType;
  filesScanned: number;
  newItemsIndexed: number;
  updatedItems: number;
  thumbnailsGenerated: number;
  errorsCount: number;
  currentFile?: string;
  elapsedSeconds: number;
  isFinished: boolean;
}

// ==========================================
// Database Backup DTOs
// ==========================================

export interface DatabaseBackupRecord {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface DatabaseBackupListResponse {
  directory: string;
  databasePath: string;
  databaseSizeBytes: number;
  backups: DatabaseBackupRecord[];
}
