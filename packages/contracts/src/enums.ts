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

export enum MediaUpdatedReason {
  METADATA = "metadata",
  TAKEN_AT = "taken_at",
  FAVORITE = "favorite",
  ARCHIVE = "archive",
  TRASH = "trash",
  RATING = "rating",
  EDIT = "edit",
  TAGS = "tags",
  PEOPLE = "people",
}

export const MEDIA_UPDATED_REASONS = [
  MediaUpdatedReason.METADATA,
  MediaUpdatedReason.TAKEN_AT,
  MediaUpdatedReason.FAVORITE,
  MediaUpdatedReason.ARCHIVE,
  MediaUpdatedReason.TRASH,
  MediaUpdatedReason.RATING,
  MediaUpdatedReason.EDIT,
  MediaUpdatedReason.TAGS,
  MediaUpdatedReason.PEOPLE,
] as const;

export enum AlbumUpdatedAction {
  CREATED = "created",
  UPDATED = "updated",
  DELETED = "deleted",
}

export const ALBUM_UPDATED_ACTIONS = [
  AlbumUpdatedAction.CREATED,
  AlbumUpdatedAction.UPDATED,
  AlbumUpdatedAction.DELETED,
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

export enum MediaTagSource {
  MANUAL = "manual",
  AUTO = "auto",
  ILLUSTRATION = "illustration",
}

export const MEDIA_TAG_SOURCES = [
  MediaTagSource.MANUAL,
  MediaTagSource.AUTO,
  MediaTagSource.ILLUSTRATION,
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

export enum ThemeMode {
  DARK = "dark",
  LIGHT = "light",
  SYSTEM = "system",
}

export const THEME_MODES = [
  ThemeMode.DARK,
  ThemeMode.LIGHT,
  ThemeMode.SYSTEM,
] as const;

export enum AccentPreset {
  BLUE = "blue",
  CYAN = "cyan",
  EMERALD = "emerald",
  INDIGO = "indigo",
  VIOLET = "violet",
  AMBER = "amber",
  ROSE = "rose",
  SAGE = "sage",
  MONOCHROME = "monochrome",
  CUSTOM = "custom",
}

export const ACCENT_PRESETS = [
  AccentPreset.BLUE,
  AccentPreset.CYAN,
  AccentPreset.EMERALD,
  AccentPreset.INDIGO,
  AccentPreset.VIOLET,
  AccentPreset.AMBER,
  AccentPreset.ROSE,
  AccentPreset.SAGE,
  AccentPreset.MONOCHROME,
  AccentPreset.CUSTOM,
] as const;

export enum UiDensity {
  COMFORTABLE = "comfortable",
  COMPACT = "compact",
}

export const UI_DENSITIES = [
  UiDensity.COMFORTABLE,
  UiDensity.COMPACT,
] as const;

export interface AppearanceSettings {
  theme: ThemeMode;
  accent: AccentPreset;
  customAccent: string;
  density: UiDensity;
}

export enum MediaTopic {
  PANORAMAS = "panoramas",
  SPHERE_360 = "sphere-360",
  VERTICAL = "vertical",
  PORTRAITS = "portraits",
  RAW = "raw",
  GEOTAGGED = "geotagged",
  LONG_EXPOSURE = "long-exposure",
  NIGHT = "night",
  VIDEOS = "videos",
}

export const MEDIA_TOPICS = [
  MediaTopic.PANORAMAS,
  MediaTopic.SPHERE_360,
  MediaTopic.VERTICAL,
  MediaTopic.PORTRAITS,
  MediaTopic.RAW,
  MediaTopic.GEOTAGGED,
  MediaTopic.LONG_EXPOSURE,
  MediaTopic.NIGHT,
  MediaTopic.VIDEOS,
] as const;

export enum MediaSearchType {
  CONTEXT = "context",
  FILENAME = "filename",
  DESCRIPTION = "description",
  PATH = "path",
  SEMANTIC = "semantic",
}

export const MEDIA_SEARCH_TYPES = [
  MediaSearchType.CONTEXT,
  MediaSearchType.FILENAME,
  MediaSearchType.DESCRIPTION,
  MediaSearchType.PATH,
  MediaSearchType.SEMANTIC,
] as const;

export enum DateGrouping {
  DAY = "day",
  MONTH = "month",
  YEAR = "year",
}

export const DATE_GROUPINGS = [
  DateGrouping.DAY,
  DateGrouping.MONTH,
  DateGrouping.YEAR,
] as const;

export enum SortOrder {
  ASC = "asc",
  DESC = "desc",
}

export const SORT_ORDERS = [SortOrder.ASC, SortOrder.DESC] as const;

export enum MediaSortBy {
  TAKEN_AT = "takenAt",
  CREATED_AT = "createdAt",
  RATING = "rating",
  SIZE_BYTES = "sizeBytes",
  FILENAME = "filename",
}

export const MEDIA_SORT_FIELDS = [
  MediaSortBy.TAKEN_AT,
  MediaSortBy.CREATED_AT,
  MediaSortBy.RATING,
  MediaSortBy.SIZE_BYTES,
  MediaSortBy.FILENAME,
] as const;

export enum AlbumSortBy {
  CREATED_AT = "createdAt",
  NAME = "name",
  UPDATED_AT = "updatedAt",
}

export const ALBUM_SORT_FIELDS = [
  AlbumSortBy.CREATED_AT,
  AlbumSortBy.NAME,
  AlbumSortBy.UPDATED_AT,
] as const;

export enum UserSortBy {
  CREATED_AT = "createdAt",
  USERNAME = "username",
  ROLE = "role",
  STATUS = "status",
  LAST_LOGIN_AT = "lastLoginAt",
}

export const USER_SORT_FIELDS = [
  UserSortBy.CREATED_AT,
  UserSortBy.USERNAME,
  UserSortBy.ROLE,
  UserSortBy.STATUS,
  UserSortBy.LAST_LOGIN_AT,
] as const;

export enum MlReindexModule {
  SEMANTIC = "semantic",
  FACES = "faces",
  OCR = "ocr",
  ILLUSTRATION_TAGGER = "illustrationTagger",
  AUTO_TAGS = "autoTags",
}

export const ML_REINDEX_MODULES = [
  MlReindexModule.SEMANTIC,
  MlReindexModule.FACES,
  MlReindexModule.OCR,
  MlReindexModule.ILLUSTRATION_TAGGER,
  MlReindexModule.AUTO_TAGS,
] as const;

export enum MoveConflictStrategy {
  RENAME = "rename",
  SKIP = "skip",
}

export const MOVE_CONFLICT_STRATEGIES = [
  MoveConflictStrategy.RENAME,
  MoveConflictStrategy.SKIP,
] as const;

export enum NearDuplicateKind {
  VISUAL = "visual",
  BURST = "burst",
}

export const NEAR_DUPLICATE_KINDS = [
  NearDuplicateKind.VISUAL,
  NearDuplicateKind.BURST,
] as const;

export enum DuplicateCheckMode {
  EXACT = "exact",
  NEAR = "near",
  BOTH = "both",
}

export const DUPLICATE_CHECK_MODES = [
  DuplicateCheckMode.EXACT,
  DuplicateCheckMode.NEAR,
  DuplicateCheckMode.BOTH,
] as const;

export enum SystemQueueId {
  THUMBNAIL = "thumbnail",
  ML = "ml",
}

export const SYSTEM_QUEUE_IDS = [
  SystemQueueId.THUMBNAIL,
  SystemQueueId.ML,
] as const;

export enum SystemQueueAction {
  PAUSE = "pause",
  RESUME = "resume",
  RETRY_FAILED = "retry-failed",
  CLEAN_FAILED = "clean-failed",
}

export const SYSTEM_QUEUE_ACTIONS = [
  SystemQueueAction.PAUSE,
  SystemQueueAction.RESUME,
  SystemQueueAction.RETRY_FAILED,
  SystemQueueAction.CLEAN_FAILED,
] as const;
