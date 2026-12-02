import type { MediaItemRecord, MediaQueryInput } from "./photos.js";
import type { SmartAlbumRule } from "./albums.js";

// ==========================================
// AI Assistant Provider & Capability Enums
// ==========================================

export enum AssistantProviderProtocol {
  OPENAI_COMPATIBLE = "openai_compatible",
  GEMINI = "gemini",
  ANTHROPIC = "anthropic",
}

export const ASSISTANT_PROVIDER_PROTOCOLS = [
  AssistantProviderProtocol.OPENAI_COMPATIBLE,
  AssistantProviderProtocol.GEMINI,
  AssistantProviderProtocol.ANTHROPIC,
] as const;

export enum AssistantProviderPreset {
  OLLAMA = "ollama",
  LM_STUDIO = "lm_studio",
  VLLM = "vllm",
  LLAMA_CPP = "llama_cpp",
  OPENAI = "openai",
  OPENROUTER = "openrouter",
  GEMINI = "gemini",
  ANTHROPIC = "anthropic",
  CUSTOM = "custom",
}

export const ASSISTANT_PROVIDER_PRESETS = [
  AssistantProviderPreset.OLLAMA,
  AssistantProviderPreset.LM_STUDIO,
  AssistantProviderPreset.VLLM,
  AssistantProviderPreset.LLAMA_CPP,
  AssistantProviderPreset.OPENAI,
  AssistantProviderPreset.OPENROUTER,
  AssistantProviderPreset.GEMINI,
  AssistantProviderPreset.ANTHROPIC,
  AssistantProviderPreset.CUSTOM,
] as const;

export enum AssistantDeploymentMode {
  LOCAL = "local",
  EXTERNAL = "external",
}

export const ASSISTANT_DEPLOYMENT_MODES = [
  AssistantDeploymentMode.LOCAL,
  AssistantDeploymentMode.EXTERNAL,
] as const;

export enum AssistantVisionImageSize {
  SMALL = "small",
  MEDIUM = "medium",
}

export const ASSISTANT_VISION_IMAGE_SIZES = [
  AssistantVisionImageSize.SMALL,
  AssistantVisionImageSize.MEDIUM,
] as const;

export enum AssistantMessageRole {
  SYSTEM = "system",
  USER = "user",
  ASSISTANT = "assistant",
  TOOL = "tool",
}

export const ASSISTANT_MESSAGE_ROLES = [
  AssistantMessageRole.SYSTEM,
  AssistantMessageRole.USER,
  AssistantMessageRole.ASSISTANT,
  AssistantMessageRole.TOOL,
] as const;

export enum AssistantToolCallStatus {
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
}

export const ASSISTANT_TOOL_CALL_STATUSES = [
  AssistantToolCallStatus.RUNNING,
  AssistantToolCallStatus.COMPLETED,
  AssistantToolCallStatus.FAILED,
] as const;

export enum AssistantActionType {
  CREATE_VIRTUAL_ALBUM = "create_virtual_album",
  CREATE_SMART_ALBUM = "create_smart_album",
  UPDATE_ALBUM = "update_album",
  DELETE_ALBUM = "delete_album",
  ADD_TAGS = "add_tags",
  REMOVE_TAGS = "remove_tags",
  TAG_PEOPLE = "tag_people",
  UPDATE_MEDIA_METADATA = "update_media_metadata",
  SET_FAVORITE = "set_favorite",
  SET_RATING = "set_rating",
  ARCHIVE_MEDIA = "archive_media",
  TRASH_MEDIA = "trash_media",
}

export const ASSISTANT_ACTION_TYPES = [
  AssistantActionType.CREATE_VIRTUAL_ALBUM,
  AssistantActionType.CREATE_SMART_ALBUM,
  AssistantActionType.UPDATE_ALBUM,
  AssistantActionType.DELETE_ALBUM,
  AssistantActionType.ADD_TAGS,
  AssistantActionType.REMOVE_TAGS,
  AssistantActionType.TAG_PEOPLE,
  AssistantActionType.UPDATE_MEDIA_METADATA,
  AssistantActionType.SET_FAVORITE,
  AssistantActionType.SET_RATING,
  AssistantActionType.ARCHIVE_MEDIA,
  AssistantActionType.TRASH_MEDIA,
] as const;

export enum AssistantPageContextType {
  PHOTOS = "photos",
  ALBUM = "album",
  PERSON = "person",
  MOMENT = "moment",
  FOLDER = "folder",
  DUPLICATES = "duplicates",
  ARCHIVE = "archive",
  TRASH = "trash",
  SEARCH = "search",
  EXPLORE = "explore",
}

export const ASSISTANT_PAGE_CONTEXT_TYPES = [
  AssistantPageContextType.PHOTOS,
  AssistantPageContextType.ALBUM,
  AssistantPageContextType.PERSON,
  AssistantPageContextType.MOMENT,
  AssistantPageContextType.FOLDER,
  AssistantPageContextType.DUPLICATES,
  AssistantPageContextType.ARCHIVE,
  AssistantPageContextType.TRASH,
  AssistantPageContextType.SEARCH,
  AssistantPageContextType.EXPLORE,
] as const;

export enum AssistantActionStatus {
  PENDING = "pending",
  CONFIRMED = "confirmed",
  REJECTED = "rejected",
  FAILED = "failed",
}

export const ASSISTANT_ACTION_STATUSES = [
  AssistantActionStatus.PENDING,
  AssistantActionStatus.CONFIRMED,
  AssistantActionStatus.REJECTED,
  AssistantActionStatus.FAILED,
] as const;

export enum AssistantActionDecision {
  CONFIRM = "confirm",
  REJECT = "reject",
}

export const ASSISTANT_ACTION_DECISIONS = [
  AssistantActionDecision.CONFIRM,
  AssistantActionDecision.REJECT,
] as const;

export enum AssistantStreamEventType {
  CONVERSATION_CREATED = "conversation_created",
  TEXT_DELTA = "text_delta",
  TOOL_STATUS = "tool_status",
  MEDIA_RESULTS = "media_results",
  PROPOSED_ACTION = "proposed_action",
  DONE = "done",
  ERROR = "error",
}

export const ASSISTANT_STREAM_EVENT_TYPES = [
  AssistantStreamEventType.CONVERSATION_CREATED,
  AssistantStreamEventType.TEXT_DELTA,
  AssistantStreamEventType.TOOL_STATUS,
  AssistantStreamEventType.MEDIA_RESULTS,
  AssistantStreamEventType.PROPOSED_ACTION,
  AssistantStreamEventType.DONE,
  AssistantStreamEventType.ERROR,
] as const;

// ==========================================
// Provider Capabilities, Privacy & Config
// ==========================================

export interface AssistantCapabilities {
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  maxContextTokens?: number | null;
}

export interface AssistantPrivacyPolicy {
  allowMetadataContext: boolean;
  allowOcrContext: boolean;
  allowVisionImages: boolean;
  maxVisionImageSize: AssistantVisionImageSize;
}

export interface AssistantProviderConfig {
  id: string;
  name: string;
  preset: AssistantProviderPreset;
  protocol: AssistantProviderProtocol;
  deploymentMode: AssistantDeploymentMode;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  isEnabled: boolean;
  isDefault: boolean;
  capabilities: AssistantCapabilities;
  privacy: AssistantPrivacyPolicy;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAssistantProviderInput {
  name: string;
  preset: AssistantProviderPreset;
  protocol: AssistantProviderProtocol;
  deploymentMode: AssistantDeploymentMode;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  isEnabled?: boolean;
  isDefault?: boolean;
  capabilities?: Partial<AssistantCapabilities>;
  privacy?: Partial<AssistantPrivacyPolicy>;
}

export interface UpdateAssistantProviderInput {
  name?: string;
  preset?: AssistantProviderPreset;
  protocol?: AssistantProviderProtocol;
  deploymentMode?: AssistantDeploymentMode;
  baseUrl?: string;
  model?: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  isEnabled?: boolean;
  isDefault?: boolean;
  capabilities?: Partial<AssistantCapabilities>;
  privacy?: Partial<AssistantPrivacyPolicy>;
}

export interface TestAssistantProviderInput {
  providerId?: string;
  protocol?: AssistantProviderProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string | null;
}

export interface TestAssistantProviderResult {
  reachable: boolean;
  modelValid?: boolean | null;
  checkedModel?: string;
  latencyMs: number | null;
  detectedModels?: string[];
  message?: string;
}

export interface SpaceAssistantPolicy {
  enabled: boolean;
  preferredProviderId: string | null;
  allowExternalProviders: boolean;
  allowVisionImages: boolean;
  allowActionProposals: boolean;
}

export interface AssistantStatusResponse {
  configured: boolean;
  enabledInSpace: boolean;
  activeProvider: AssistantProviderConfig | null;
  availableProviders: AssistantProviderConfig[];
  spacePolicy: SpaceAssistantPolicy;
}

// ==========================================
// Tool Calls & Confirmed Gallery Actions
// ==========================================

export interface AssistantToolInvocation {
  id: string;
  toolName: string;
  status: AssistantToolCallStatus;
  summary?: string | null;
  resultCount?: number | null;
}

export type AssistantActionPayload =
  | {
      type: AssistantActionType.CREATE_VIRTUAL_ALBUM;
      name: string;
      description?: string;
      mediaIds: string[];
    }
  | {
      type: AssistantActionType.CREATE_SMART_ALBUM;
      name: string;
      description?: string;
      smartQuery: SmartAlbumRule;
    }
  | {
      type: AssistantActionType.UPDATE_ALBUM;
      albumId: string;
      name?: string;
      description?: string | null;
      coverMediaId?: string | null;
      addMediaIds?: string[];
      removeMediaIds?: string[];
      smartQuery?: SmartAlbumRule;
    }
  | {
      type: AssistantActionType.DELETE_ALBUM;
      albumId: string;
    }
  | {
      type: AssistantActionType.ADD_TAGS;
      mediaIds: string[];
      tagNames: string[];
    }
  | {
      type: AssistantActionType.REMOVE_TAGS;
      mediaIds: string[];
      tagIds: string[];
    }
  | {
      type: AssistantActionType.TAG_PEOPLE;
      mediaIds: string[];
      addPersonNames?: string[];
      removePersonIds?: string[];
    }
  | {
      type: AssistantActionType.UPDATE_MEDIA_METADATA;
      mediaIds: string[];
      title?: string;
      description?: string;
      takenAt?: string;
    }
  | {
      type: AssistantActionType.SET_FAVORITE;
      mediaIds: string[];
      isFavorite: boolean;
    }
  | {
      type: AssistantActionType.SET_RATING;
      mediaIds: string[];
      rating: number;
    }
  | {
      type: AssistantActionType.ARCHIVE_MEDIA;
      mediaIds: string[];
      isArchived: boolean;
    }
  | {
      type: AssistantActionType.TRASH_MEDIA;
      mediaIds: string[];
      isTrashed: boolean;
    };

export interface AssistantProposedAction {
  id: string;
  type: AssistantActionType;
  summary: string;
  status: AssistantActionStatus;
  payload: AssistantActionPayload;
  executedAt?: string | null;
  errorMessage?: string | null;
}

export interface AssistantConfirmActionInput {
  conversationId: string;
  messageId: string;
  actionId: string;
  decision: AssistantActionDecision;
}

export interface AssistantConfirmActionResult {
  action: AssistantProposedAction;
  createdAlbumId?: string | null;
  affectedCount?: number;
}

// ==========================================
// Conversations, Messages & Streaming Events
// ==========================================

export interface AssistantMessageRecord {
  id: string;
  conversationId: string;
  role: AssistantMessageRole;
  content: string;
  attachedMediaIds?: string[];
  attachedMedia?: MediaItemRecord[];
  matchedMedia?: MediaItemRecord[];
  matchedQuery?: MediaQueryInput | null;
  toolCalls?: AssistantToolInvocation[];
  proposedActions?: AssistantProposedAction[];
  providerId?: string | null;
  model?: string | null;
  createdAt: string;
}

export interface AssistantConversationRecord {
  id: string;
  spaceId: string;
  title: string;
  lastMessageAt: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantConversationDetailResponse {
  conversation: AssistantConversationRecord;
  messages: AssistantMessageRecord[];
}

export interface AssistantPageContext {
  type: AssistantPageContextType;
  path: string;
  albumId?: string;
  albumName?: string;
  personId?: string;
  personName?: string;
  momentKey?: string;
  folderPath?: string;
  searchQuery?: string;
}

export interface AssistantChatInput {
  conversationId?: string;
  message: string;
  providerId?: string;
  attachedMediaIds?: string[];
  includeVision?: boolean;
  enableTools?: boolean;
  pageContext?: AssistantPageContext;
}

export type AssistantStreamEvent =
  | {
      event: AssistantStreamEventType.CONVERSATION_CREATED;
      conversation: AssistantConversationRecord;
    }
  | {
      event: AssistantStreamEventType.TEXT_DELTA;
      conversationId: string;
      messageId: string;
      delta: string;
    }
  | {
      event: AssistantStreamEventType.TOOL_STATUS;
      conversationId: string;
      messageId: string;
      tool: AssistantToolInvocation;
    }
  | {
      event: AssistantStreamEventType.MEDIA_RESULTS;
      conversationId: string;
      messageId: string;
      items: MediaItemRecord[];
      query?: MediaQueryInput | null;
      totalMatched?: number;
    }
  | {
      event: AssistantStreamEventType.PROPOSED_ACTION;
      conversationId: string;
      messageId: string;
      action: AssistantProposedAction;
    }
  | {
      event: AssistantStreamEventType.DONE;
      conversationId: string;
      message: AssistantMessageRecord;
    }
  | {
      event: AssistantStreamEventType.ERROR;
      conversationId?: string;
      code: string;
      message: string;
    };
