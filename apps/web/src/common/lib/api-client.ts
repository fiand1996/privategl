import type {
  AdminCreateUserInput,
  AdminResetPasswordInput,
  AdminUpdateUserInput,
  AiEditPreviewInput,
  AiEditPreviewResult,
  AlbumRecord,
  AlbumsListResponse,
  AlbumType,
  ApiKeySummary,
  ApiResponse,
  MlClusterFacesResponse,
  MlEngineStatusResponse,
  MlReindexRequest,
  MlSearchByRegionRequest,
  MlTriggerIndexResponse,
  AppSettings,
  AssignExistingFaceInput,
  AssignFaceInput,
  AssistantChatInput,
  AssistantConfirmActionInput,
  AssistantConfirmActionResult,
  AssistantConversationDetailResponse,
  AssistantConversationRecord,
  AssistantProviderConfig,
  AssistantStatusResponse,
  AssistantStreamEvent,
  AuthSetupStatus,
  AuthTokenResult,
  AuthUser,
  BackfillHashesResult,
  BackfillPerceptualHashesResult,
  BackfillPlacesResult,
  BrowseFilesystemResponse,
  BulkUpdateMediaInput,
  CleanupThumbnailsResult,
  ThumbnailCacheStats,
  CopyEntriesInput,
  CopyEntriesResult,
  CreateApiKeyInput,
  CreateApiKeyResult,
  CreateAssistantProviderInput,
  CreateFolderInput,
  CreateImageEditProviderInput,
  CreateLibraryInput,
  CreatePersonInput,
  CreateSpaceInput,
  CreateTagInput,
  CreateVirtualAlbumInput,
  DatabaseBackupListResponse,
  DatabaseBackupRecord,
  DeleteEntriesInput,
  DeleteEntriesResult,
  DeleteMediaResult,
  DismissDuplicateGroupRequest,
  DismissDuplicateGroupResponse,
  DuplicatesResponse,
  EditPhotoInput,
  EditPhotoResult,
  ExploreDuplicatesSummaryResponse,
  ExploreHighlightsResponse,
  ExplorePeopleSummaryResponse,
  FolderBrowseResponse,
  FolderSortOption,
  FolderSubdirectory,
  FolderUploadResult,
  GearStatsSummary,
  HealthCheckResult,
  ImageEditProviderConfig,
  LibraryRecord,
  LibraryStorageStats,
  LinkedOidcAccount,
  LoginInput,
  LoginResult,
  MapClustersResponse,
  MediaFaceRecord,
  MediaGearFilterOptionsResponse,
  MediaLocationFilterOptionsResponse,
  MediaItemRecord,
  MomentDetailResponse,
  MomentsListResponse,
  MediaQueryInput,
  MediaTimelineResponse,
  MediaTimelineView,
  MergePeopleInput,
  MoveEntriesInput,
  MoveEntriesResult,
  NearDuplicatesResponse,
  OidcAdminConfig,
  OidcPublicConfig,
  OidcTestResult,
  PaginatedItemsResponse,
  PaginatedResponse,
  PersonRecord,
  PhotoEditCapabilities,
  PixelDuplicatesResponse,
  PlaceSummary,
  QueryAlbumsInput,
  QueryUsersInput,
  RegenerateThumbnailsResult,
  RegisterInput,
  ReleaseUpdateStatus,
  RenameFileInput,
  RenameFileResult,
  RenameFolderInput,
  RenameFolderResult,
  SingleUpdateMediaInput,
  SpaceAssistantPolicy,
  SpaceRecord,
  SseEventType,
  SystemJobsOverview,
  SystemQueueAction,
  SystemQueueActionResult,
  SystemQueueId,
  MediaTagSuggestionsResponse,
  TagRecord,
  TagSuggestionFeedbackInput,
  TagSuggestionFeedbackResult,
  TagSuggestionsResponse,
  TestAssistantProviderInput,
  TestAssistantProviderResult,
  TestImageEditProviderInput,
  TestImageEditProviderResult,
  TriggerScanInput,
  TwoFactorRecoveryCodesResponse,
  TwoFactorSetupResponse,
  TwoFactorStatusResponse,
  UnassignedFaceRecord,
  UpdateAssistantProviderInput,
  UpdateEntriesMetadataInput,
  UpdateEntriesMetadataResult,
  UpdateImageEditProviderInput,
  UpdateLibraryInput,
  UpdateOidcConfigInput,
  UpdatePersonInput,
  UpdateProfileInput,
  UpdateSettingsInput,
  UpdateSpaceInput,
  UpdateTagInput,
  UpdateVirtualAlbumInput,
  UserManagementRecord,
  UserSessionRecord,
} from "@repo/contracts";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const API_BASE = "/api/v1";
const LEGACY_TOKEN_KEY = "app_auth_token";
const USER_KEY = "app_auth_user";
const SPACE_KEY = "app_active_space_id";

let accessTokenMemory: string | null = null;
let tokenChangeListener: ((token: string | null, user?: AuthUser) => void) | null = null;
let authExpiredListener: (() => void) | null = null;
let pendingRefreshPromise: Promise<AuthTokenResult | null> | null = null;

export function setAuthListeners(listeners: {
  onTokenChange?: (token: string | null, user?: AuthUser) => void;
  onAuthExpired?: () => void;
}): void {
  tokenChangeListener = listeners.onTokenChange ?? null;
  authExpiredListener = listeners.onAuthExpired ?? null;
}

export function getStoredSpaceId(): string | null {
  return localStorage.getItem(SPACE_KEY);
}

export function setStoredSpaceId(spaceId: string | null): void {
  if (spaceId) {
    localStorage.setItem(SPACE_KEY, spaceId);
  } else {
    localStorage.removeItem(SPACE_KEY);
  }
}

export function getStoredToken(): string | null {
  return accessTokenMemory;
}

export function setStoredToken(token: string | null): void {
  const prev = accessTokenMemory;
  accessTokenMemory = token;
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  if (!token) {
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(SPACE_KEY);
  } else if (prev && prev !== token) {
    window.dispatchEvent(new Event("privategl:token-refreshed"));
  }
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function buildSignedUrl(
  path: string,
  query?: Record<string, string | number | null | undefined>,
): string {
  const params = new URLSearchParams();
  if (query) {
    for (const [key, val] of Object.entries(query)) {
      if (val !== undefined && val !== null && val !== "") {
        params.set(key, String(val));
      }
    }
  }
  const token = getStoredToken();
  const spaceId = getStoredSpaceId();
  if (token) params.set("token", token);
  if (spaceId) params.set("space_id", spaceId);
  const qs = params.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
}

export function setStoredUser(user: AuthUser | null): void {
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_KEY);
  }
}

async function refreshAccessTokenInternal(): Promise<AuthTokenResult | null> {
  if (pendingRefreshPromise) {
    return pendingRefreshPromise;
  }

  pendingRefreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });

      const json = (await res.json().catch(() => ({}))) as ApiResponse<AuthTokenResult>;
      if (!res.ok || json.success === false || !json.data?.token) {
        if (res.status === 401 || res.status === 403) {
          authExpiredListener?.();
        }
        return null;
      }

      setStoredToken(json.data.token);
      setStoredUser(json.data.user);
      tokenChangeListener?.(json.data.token, json.data.user);
      return json.data;
    } catch {
      return null;
    } finally {
      pendingRefreshPromise = null;
    }
  })();

  return pendingRefreshPromise;
}

const SKIP_REFRESH_ENDPOINTS = new Set([
  "/auth/login",
  "/auth/2fa/verify",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
  "/auth/setup-status",
]);

async function fetchWithAuth(
  endpoint: string,
  options: RequestInit = {},
  allowRetry = true,
): Promise<Response> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const spaceId = getStoredSpaceId();
  if (spaceId && !headers.has("X-Space-Id")) {
    headers.set("X-Space-Id", spaceId);
  }

  const url = `${API_BASE}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  const res = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  });

  if (
    res.status === 401 &&
    allowRetry &&
    !SKIP_REFRESH_ENDPOINTS.has(endpoint.split("?")[0] || "")
  ) {
    const refreshed = await refreshAccessTokenInternal();
    if (refreshed?.token) {
      const retryHeaders = new Headers(options.headers || {});
      if (!retryHeaders.has("Content-Type") && !(options.body instanceof FormData)) {
        retryHeaders.set("Content-Type", "application/json");
      }
      retryHeaders.set("Authorization", `Bearer ${refreshed.token}`);
      if (spaceId && !retryHeaders.has("X-Space-Id")) {
        retryHeaders.set("X-Space-Id", spaceId);
      }
      return fetchWithAuth(endpoint, { ...options, headers: retryHeaders }, false);
    }
  }

  return res;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  allowRetry = true,
): Promise<T> {
  const res = await fetchWithAuth(endpoint, options, allowRetry);
  const json = (await res.json().catch(() => ({}))) as ApiResponse<T>;

  if (!res.ok || json.success === false) {
    const error = json.error || {
      code: "REQUEST_FAILED",
      message: res.statusText || "Request failed",
    };
    throw new ApiError(error.code, error.message, res.status, error.details);
  }

  return json.data as T;
}

async function requestPaginated<T>(
  endpoint: string,
): Promise<PaginatedResponse<T>> {
  const res = await fetchWithAuth(endpoint, { method: "GET" });
  const json = (await res.json().catch(() => ({}))) as Partial<
    Omit<PaginatedResponse<T>, "success">
  > & {
    success?: boolean;
    error?: ApiResponse<unknown>["error"];
  };

  if (!res.ok || json.success === false) {
    const error = json.error || {
      code: "REQUEST_FAILED",
      message: res.statusText || "Request failed",
    };
    throw new ApiError(error.code, error.message, res.status, error.details);
  }

  return json as PaginatedResponse<T>;
}

export const api = {
  get: <T>(endpoint: string, query?: Record<string, unknown>) => {
    let url = endpoint;
    if (query) {
      const params = new URLSearchParams();
      for (const [key, val] of Object.entries(query)) {
        if (Array.isArray(val)) {
          if (val.length > 0) params.append(key, val.map(String).join(","));
        } else if (val !== undefined && val !== null && val !== "") {
          params.append(key, String(val));
        }
      }
      const qs = params.toString();
      if (qs) url += (url.includes("?") ? "&" : "?") + qs;
    }
    return request<T>(url, { method: "GET" });
  },

  post: <T>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  patch: <T>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, {
      method: "PATCH",
      body: body ? JSON.stringify(body) : undefined,
    }),

  delete: <T>(endpoint: string) => request<T>(endpoint, { method: "DELETE" }),

  // Typed Feature Endpoints
  auth: {
    setupStatus: () => api.get<AuthSetupStatus>("/auth/setup-status"),
    login: (input: LoginInput) =>
      api.post<LoginResult>("/auth/login", input),
    verifyTwoFactor: (challengeToken: string, code: string) =>
      api.post<AuthTokenResult>("/auth/2fa/verify", { challengeToken, code }),
    register: (input: RegisterInput) =>
      api.post<AuthTokenResult>("/auth/register", input),
    refresh: () => api.post<AuthTokenResult>("/auth/refresh"),
    logout: () => api.post<{ loggedOut: boolean }>("/auth/logout"),
    me: () => api.get<AuthUser>("/auth/me"),
    updateProfile: (input: UpdateProfileInput) =>
      api.patch<AuthUser>("/auth/profile", input),
    listSessions: () => api.get<UserSessionRecord[]>("/auth/sessions"),
    revokeSession: (id: string) =>
      api.delete<{ revoked: boolean }>(`/auth/sessions/${encodeURIComponent(id)}`),
    revokeOtherSessions: () =>
      api.delete<{ revokedCount: number }>("/auth/sessions"),
    getTwoFactorStatus: () =>
      api.get<TwoFactorStatusResponse>("/auth/2fa/status"),
    startTwoFactorSetup: (password: string) =>
      api.post<TwoFactorSetupResponse>("/auth/2fa/setup", { password }),
    enableTwoFactor: (code: string) =>
      api.post<TwoFactorRecoveryCodesResponse>("/auth/2fa/enable", { code }),
    disableTwoFactor: (password: string, code: string) =>
      api.post<{ enabled: boolean }>("/auth/2fa/disable", { password, code }),
    regenerateRecoveryCodes: (password: string, code: string) =>
      api.post<TwoFactorRecoveryCodesResponse>("/auth/2fa/recovery-codes", {
        password,
        code,
      }),
    getOidcPublicConfig: () => api.get<OidcPublicConfig>("/auth/oidc/config"),
    getOidcLoginUrl: () => `${API_BASE}/auth/oidc/login`,
    getOidcLinkUrl: () => api.get<{ url: string }>("/auth/oidc/link"),
    listLinkedOidcAccounts: () =>
      api.get<LinkedOidcAccount[]>("/auth/oidc/accounts"),
    unlinkOidcAccount: (id: string) =>
      api.delete<{ unlinked: boolean }>(`/auth/oidc/accounts/${encodeURIComponent(id)}`),
    getOidcAdminConfig: () =>
      api.get<OidcAdminConfig>("/auth/oidc/admin-config"),
    updateOidcAdminConfig: (input: UpdateOidcConfigInput) =>
      api.patch<OidcAdminConfig>("/auth/oidc/admin-config", input),
    testOidcConfig: (input?: UpdateOidcConfigInput) =>
      api.post<OidcTestResult>("/auth/oidc/test", input ?? {}),
  },

  apiKeys: {
    list: () => api.get<ApiKeySummary[]>("/api-keys"),
    create: (input: CreateApiKeyInput) =>
      api.post<CreateApiKeyResult>("/api-keys", input),
    revoke: (id: string) => api.delete<{ revoked: boolean }>(`/api-keys/${id}`),
  },

  health: {
    check: () => api.get<HealthCheckResult>("/health"),
    checkUpdate: (refresh = false) =>
      api.get<ReleaseUpdateStatus>(
        refresh ? "/health/update?refresh=true" : "/health/update",
      ),
    getJobs: () => api.get<SystemJobsOverview>("/health/jobs"),
    runQueueAction: (queueId: SystemQueueId, action: SystemQueueAction) =>
      api.post<SystemQueueActionResult>(`/health/jobs/${queueId}/${action}`),
  },

  settings: {
    get: () => api.get<AppSettings>("/settings"),
    update: (input: UpdateSettingsInput) =>
      api.patch<AppSettings>("/settings", input),
  },

  backups: {
    list: () => api.get<DatabaseBackupListResponse>("/backups"),
    create: (label?: string) =>
      api.post<DatabaseBackupRecord>(
        "/backups",
        label?.trim() ? { label: label.trim() } : {},
      ),
    getDownloadUrl: (filename: string) =>
      buildSignedUrl(`/backups/${encodeURIComponent(filename)}/download`),
    delete: (filename: string) =>
      api.delete<{ deleted: boolean; filename: string }>(
        `/backups/${encodeURIComponent(filename)}`,
      ),
  },

  users: {
    list: async (
      query?: QueryUsersInput,
    ): Promise<{
      users: UserManagementRecord[];
      pagination: PaginatedResponse<UserManagementRecord>["pagination"];
    }> => {
      let url = "/users";
      if (query) {
        const params = new URLSearchParams();
        for (const [key, val] of Object.entries(query)) {
          if (val !== undefined && val !== null && val !== "") {
            params.append(key, String(val));
          }
        }
        const qs = params.toString();
        if (qs) url += `?${qs}`;
      }

      const json = await requestPaginated<UserManagementRecord>(url);
      return { users: json.data, pagination: json.pagination };
    },
    get: (id: string) => api.get<UserManagementRecord>(`/users/${id}`),
    create: (input: AdminCreateUserInput) =>
      api.post<UserManagementRecord>("/users", input),
    update: (id: string, input: AdminUpdateUserInput) =>
      api.patch<UserManagementRecord>(`/users/${id}`, input),
    resetPassword: (id: string, input: AdminResetPasswordInput) =>
      api.patch<{ reset: boolean }>(`/users/${id}/password`, input),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/users/${id}`),
  },

  events: {
    broadcast: (input: {
      event?: SseEventType;
      message: string;
      data?: Record<string, unknown>;
    }) =>
      api.post<{ broadcasted: boolean; activeSubscribers: number }>(
        "/events/broadcast",
        input,
      ),
  },

  spaces: {
    list: () => api.get<SpaceRecord[]>("/spaces"),
    create: (input: CreateSpaceInput) => api.post<SpaceRecord>("/spaces", input),
    update: (id: string, input: UpdateSpaceInput) =>
      api.patch<SpaceRecord>(`/spaces/${id}`, input),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/spaces/${id}`),
  },

  // Media & Directory Platform Endpoints
  photos: {
    getMapClusters: (query?: {
      zoom?: number;
      north?: number;
      south?: number;
      east?: number;
      west?: number;
    }) =>
      api.get<MapClustersResponse>(
        "/photos/map-clusters",
        query as Record<string, unknown>,
      ),
    getGearFilterOptions: (query?: { view?: MediaTimelineView; favoriteOnly?: boolean }) =>
      api.get<MediaGearFilterOptionsResponse>(
        "/photos/filter-options",
        query as Record<string, unknown>,
      ),
    getLocationFilterOptions: (query?: { view?: MediaTimelineView; favoriteOnly?: boolean }) =>
      api.get<MediaLocationFilterOptionsResponse>(
        "/photos/location-options",
        query as Record<string, unknown>,
      ),
    getTimeline: (query?: MediaQueryInput) =>
      api.get<MediaTimelineResponse>(
        "/photos/timeline",
        query as Record<string, unknown>,
      ),
    getById: (id: string) => api.get<MediaItemRecord>(`/photos/${id}`),
    update: (id: string, input: SingleUpdateMediaInput) =>
      api.patch<MediaItemRecord>(`/photos/${id}`, input),
    edit: (id: string, input: EditPhotoInput) =>
      api.post<EditPhotoResult>(`/photos/${id}/edit`, input),
    getEditCapabilities: () =>
      api.get<PhotoEditCapabilities>("/photos/edit/capabilities"),
    listEditProviders: () =>
      api.get<ImageEditProviderConfig[]>("/photos/edit-providers"),
    createEditProvider: (input: CreateImageEditProviderInput) =>
      api.post<ImageEditProviderConfig>("/photos/edit-providers", input),
    updateEditProvider: (id: string, input: UpdateImageEditProviderInput) =>
      api.patch<ImageEditProviderConfig>(`/photos/edit-providers/${id}`, input),
    deleteEditProvider: (id: string) =>
      api.delete<{ deleted: boolean }>(`/photos/edit-providers/${id}`),
    testEditProvider: (input: TestImageEditProviderInput) =>
      api.post<TestImageEditProviderResult>("/photos/edit-providers/test", input),
    aiEditPreview: (id: string, input: AiEditPreviewInput) =>
      api.post<AiEditPreviewResult>(`/photos/${id}/edit/ai-preview`, input),
    getAiEditPreviewUrl: (id: string, token: string) =>
      buildSignedUrl(`/photos/${id}/edit/ai-preview/${encodeURIComponent(token)}`),
    bulkUpdate: (input: BulkUpdateMediaInput) =>
      api.post<{ updatedCount: number }>("/photos/bulk", input),
    permanentlyDelete: async (ids: string[]) => {
      const res = await api.post<DeleteMediaResult>("/photos/delete", { ids });
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    emptyTrash: async () => {
      const res = await api.delete<DeleteMediaResult>("/photos/trash");
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    getFileUrl: (
      id: string,
      cacheKey?: string | number,
      options?: { maxWidth?: number },
    ) =>
      buildSignedUrl(`/photos/${id}/file`, {
        v: cacheKey,
        maxWidth: options?.maxWidth,
      }),
    getThumbnailUrl: (
      id: string,
      size: "small" | "medium" | "large" = "medium",
      cacheKey?: string | number,
    ) => buildSignedUrl(`/photos/${id}/thumbnail`, { size, v: cacheKey }),
    downloadZip: (ids: string[], filename?: string) => {
      if (ids.length === 0) {
        throw new Error("No items selected for ZIP download");
      }
      if (ids.length > 1000) {
        throw new Error("Maximum 1000 items allowed per ZIP download");
      }

      const form = document.createElement("form");
      form.method = "POST";
      form.action = buildSignedUrl("/photos/download-zip");
      form.style.display = "none";

      const idsInput = document.createElement("input");
      idsInput.type = "hidden";
      idsInput.name = "ids";
      idsInput.value = JSON.stringify(ids);
      form.appendChild(idsInput);

      if (filename) {
        const nameInput = document.createElement("input");
        nameInput.type = "hidden";
        nameInput.name = "filename";
        nameInput.value = filename;
        form.appendChild(nameInput);
      }

      document.body.appendChild(form);
      form.submit();
      window.setTimeout(() => {
        form.remove();
      }, 5000);
    },
  },

  libraries: {
    list: () => api.get<LibraryRecord[]>("/libraries"),
    getStats: () => api.get<LibraryStorageStats>("/libraries/stats"),
    getById: (id: string) => api.get<LibraryRecord>(`/libraries/${id}`),
    create: (input: CreateLibraryInput) =>
      api.post<LibraryRecord>("/libraries", input),
    browseFilesystem: (path?: string) =>
      api.get<BrowseFilesystemResponse>(
        "/libraries/browse-fs",
        path !== undefined && path !== "" ? { path } : undefined,
      ),
    update: (id: string, input: UpdateLibraryInput) =>
      api.patch<LibraryRecord>(`/libraries/${id}`, input),
    delete: (id: string) =>
      api.delete<{ deleted: boolean }>(`/libraries/${id}`),
    triggerScan: (id: string, input?: TriggerScanInput) =>
      api.post<{ message: string }>(`/libraries/${id}/scan`, input),
    regenerateThumbnails: (id: string) =>
      api.post<RegenerateThumbnailsResult>(`/libraries/${id}/thumbnails/regenerate`),
    getThumbnailStats: (refresh = false) =>
      api.get<ThumbnailCacheStats>(
        "/libraries/thumbnails/stats",
        refresh ? { refresh: "true" } : undefined,
      ),
    cleanupOrphanThumbnails: () =>
      api.post<CleanupThumbnailsResult>("/libraries/thumbnails/cleanup"),
  },

  albums: {
    list: (query?: QueryAlbumsInput | AlbumType) =>
      api.get<AlbumsListResponse>(
        "/albums",
        typeof query === "string"
          ? { type: query }
          : (query as Record<string, unknown> | undefined)
      ),
    getById: (id: string) => api.get<AlbumRecord>(`/albums/${id}`),
    create: (input: CreateVirtualAlbumInput) =>
      api.post<AlbumRecord>("/albums", input),
    update: (id: string, input: UpdateVirtualAlbumInput) =>
      api.patch<AlbumRecord>(`/albums/${id}`, input),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/albums/${id}`),
    getDownloadZipUrl: (id: string) =>
      buildSignedUrl(`/albums/${id}/download-zip`),
  },

  folders: {
    browse: (
      libraryId: string,
      path?: string,
      options?: {
        cursor?: string;
        limit?: number;
        sort?: FolderSortOption;
        q?: string;
      },
    ) =>
      api.get<FolderBrowseResponse>("/folders/browse", {
        libraryId,
        path,
        ...(options?.cursor ? { cursor: options.cursor } : {}),
        ...(options?.limit ? { limit: options.limit } : {}),
        ...(options?.sort ? { sort: options.sort } : {}),
        ...(options?.q ? { q: options.q } : {}),
      }),
    getDownloadZipUrl: (libraryId: string, path?: string) =>
      buildSignedUrl("/folders/download-zip", { libraryId, path }),
    createFolder: (input: CreateFolderInput) =>
      api.post<FolderSubdirectory>("/folders/mkdir", input),
    renameFile: (input: RenameFileInput) =>
      api.patch<RenameFileResult>("/folders/file/rename", input),
    renameFolder: (input: RenameFolderInput) =>
      api.patch<RenameFolderResult>("/folders/rename", input),
    moveEntries: async (input: MoveEntriesInput): Promise<MoveEntriesResult> => {
      const res = await api.post<MoveEntriesResult>("/folders/entries/move", input);
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    copyEntries: async (input: CopyEntriesInput): Promise<CopyEntriesResult> => {
      const res = await api.post<CopyEntriesResult>("/folders/entries/copy", input);
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    deleteEntries: async (input: DeleteEntriesInput): Promise<DeleteEntriesResult> => {
      const res = await api.post<DeleteEntriesResult>("/folders/entries/delete", input);
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    updateEntriesMetadata: async (
      input: UpdateEntriesMetadataInput,
    ): Promise<UpdateEntriesMetadataResult> => {
      const res = await api.post<UpdateEntriesMetadataResult>(
        "/folders/entries/metadata",
        input,
      );
      window.dispatchEvent(new Event("privategl:stats-dirty"));
      return res;
    },
    downloadEntriesZip: (input: {
      libraryId: string;
      folderPaths?: string[];
      mediaIds?: string[];
      archiveName?: string;
    }) => {
      const folderPaths = input.folderPaths ?? [];
      const mediaIds = input.mediaIds ?? [];
      if (folderPaths.length === 0 && mediaIds.length === 0) {
        throw new Error("Select at least one folder or file to download");
      }

      const form = document.createElement("form");
      form.method = "POST";
      form.action = buildSignedUrl("/folders/entries/download-zip");
      form.style.display = "none";

      const fields: Record<string, string> = {
        libraryId: input.libraryId,
        folderPaths: JSON.stringify(folderPaths),
        mediaIds: JSON.stringify(mediaIds),
      };
      if (input.archiveName) {
        fields.archiveName = input.archiveName;
      }

      for (const [name, value] of Object.entries(fields)) {
        const el = document.createElement("input");
        el.type = "hidden";
        el.name = name;
        el.value = value;
        form.appendChild(el);
      }

      document.body.appendChild(form);
      form.submit();
      window.setTimeout(() => {
        form.remove();
      }, 5000);
    },
    uploadFile: ({
      libraryId,
      path,
      file,
      onProgress,
    }: {
      libraryId: string;
      path?: string;
      file: File;
      onProgress?: (loaded: number, total: number) => void;
    }): Promise<FolderUploadResult> => {
      return new Promise((resolvePromise, rejectPromise) => {
        const params = new URLSearchParams({ libraryId });
        if (path) params.set("path", path);

        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API_BASE}/folders/upload?${params.toString()}`);

        const token = getStoredToken();
        if (token) {
          xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        }
        const spaceId = getStoredSpaceId();
        if (spaceId) {
          xhr.setRequestHeader("X-Space-Id", spaceId);
        }
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && onProgress) {
            onProgress(evt.loaded, evt.total);
          }
        };

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText) as ApiResponse<FolderUploadResult>;
            if (
              xhr.status >= 200 &&
              xhr.status < 300 &&
              json.success &&
              json.data !== undefined
            ) {
              window.dispatchEvent(new Event("privategl:stats-dirty"));
              resolvePromise(json.data);
              return;
            }
            const errMsg = !json.success
              ? json.error?.message || "Upload failed"
              : "Upload failed";
            const errCode = !json.success
              ? json.error?.code || "UPLOAD_FAILED"
              : "UPLOAD_FAILED";
            rejectPromise(new ApiError(errCode, errMsg, xhr.status));
          } catch {
            rejectPromise(
              new ApiError("UPLOAD_FAILED", `Upload failed (HTTP ${xhr.status})`, xhr.status),
            );
          }
        };

        xhr.onerror = () => {
          rejectPromise(new ApiError("NETWORK_ERROR", "Network error while uploading", 0));
        };

        xhr.send(file);
      });
    },
  },

  explore: {
    getHighlights: () => api.get<ExploreHighlightsResponse>("/explore/highlights"),
    getDuplicatesSummary: () =>
      api.get<ExploreDuplicatesSummaryResponse>("/explore/duplicates/summary"),
    getPeopleSummary: () =>
      api.get<ExplorePeopleSummaryResponse>("/explore/people-summary"),
    getGear: () => api.get<GearStatsSummary>("/explore/gear"),
    listPlaces: (query?: { page?: number; limit?: number; search?: string }) =>
      api.get<PaginatedItemsResponse<PlaceSummary>>(
        "/explore/places",
        query as Record<string, unknown>,
      ),
    getDuplicates: () => api.get<DuplicatesResponse>("/explore/duplicates"),
    getPixelDuplicates: () =>
      api.get<PixelDuplicatesResponse>("/explore/pixel-duplicates"),
    getNearDuplicates: () =>
      api.get<NearDuplicatesResponse>("/explore/near-duplicates"),
    backfillHashes: () =>
      api.post<BackfillHashesResult>("/explore/duplicates/backfill-hashes"),
    backfillPerceptualHashes: () =>
      api.post<BackfillPerceptualHashesResult>(
        "/explore/duplicates/backfill-perceptual-hashes",
      ),
    dismissDuplicateGroup: (input: DismissDuplicateGroupRequest) =>
      api.post<DismissDuplicateGroupResponse>(
        "/explore/duplicates/dismiss",
        input,
      ),
    backfillPlaces: () =>
      api.post<BackfillPlacesResult>("/explore/places/backfill"),
  },

  moments: {
    list: (params?: { includeDismissed?: boolean }) => {
      const now = new Date();
      const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      return api.get<MomentsListResponse>("/moments", {
        localDate,
        tzOffsetMinutes: now.getTimezoneOffset(),
        ...(params?.includeDismissed ? { includeDismissed: true } : {}),
      });
    },
    getDetail: (key: string, params?: { cursor?: string; limit?: number }) =>
      api.get<MomentDetailResponse>(`/moments/${encodeURIComponent(key)}`, {
        tzOffsetMinutes: new Date().getTimezoneOffset(),
        ...(params?.cursor ? { cursor: params.cursor } : {}),
        ...(params?.limit ? { limit: params.limit } : {}),
      }),
    dismiss: (key: string) =>
      api.post<{ dismissed: boolean }>(`/moments/${encodeURIComponent(key)}/dismiss`),
    restoreDismissed: (key: string) =>
      api.delete<{ dismissed: boolean }>(`/moments/${encodeURIComponent(key)}/dismiss`),
  },

  people: {
    list: (query?: {
      page?: number;
      limit?: number;
      search?: string;
      includeHidden?: boolean;
      nonEmpty?: boolean;
    }) =>
      api.get<PaginatedItemsResponse<PersonRecord>>(
        "/people",
        query as Record<string, unknown>,
      ),
    listUnassigned: (query?: { page?: number; limit?: number }) =>
      api.get<PaginatedItemsResponse<UnassignedFaceRecord>>(
        "/people/unassigned",
        query as Record<string, unknown>,
      ),
    getById: (id: string) => api.get<PersonRecord>(`/people/${id}`),
    create: (input: CreatePersonInput) =>
      api.post<PersonRecord>("/people", input),
    update: (id: string, input: UpdatePersonInput) =>
      api.patch<PersonRecord>(`/people/${id}`, input),
    merge: (input: MergePeopleInput) =>
      api.post<PersonRecord>("/people/merge", input),
    assignFace: (mediaId: string, input: AssignFaceInput) =>
      api.post<MediaFaceRecord>(`/people/media/${mediaId}/faces`, input),
    assignExistingFace: (faceId: string, input: AssignExistingFaceInput) =>
      api.post<MediaFaceRecord>(`/people/faces/${faceId}/assign`, input),
    unassignFace: (faceId: string) =>
      api.post<{ unassigned: boolean; deleted: boolean; previousPersonId: string | null }>(
        `/people/faces/${faceId}/unassign`,
      ),
    removeFace: (faceId: string) =>
      api.delete<{ deleted: boolean }>(`/people/faces/${faceId}`),
    getFaceCropUrl: (faceId: string, cacheKey?: string | number | null) =>
      buildSignedUrl(`/people/faces/${faceId}/crop`, { v: cacheKey }),
    getAvatarUrl: (id: string, cacheKey?: string | number | null) =>
      buildSignedUrl(`/people/${id}/avatar`, { v: cacheKey }),
  },

  tags: {
    list: (query?: { page?: number; limit?: number; search?: string }) =>
      api.get<PaginatedItemsResponse<TagRecord>>(
        "/tags",
        query as Record<string, unknown>,
      ),
    create: (input: CreateTagInput) => api.post<TagRecord>("/tags", input),
    update: (id: string, input: UpdateTagInput) =>
      api.patch<TagRecord>(`/tags/${id}`, input),
    delete: (id: string) => api.delete<{ deleted: boolean }>(`/tags/${id}`),
    getSuggestionsForMedia: (mediaId: string, limit = 12) =>
      api.get<MediaTagSuggestionsResponse>(
        `/tags/media/${mediaId}/suggestions`,
        { limit },
      ),
    getSuggestions: (
      id: string,
      query?: { limit?: number; minScore?: number },
    ) =>
      api.get<TagSuggestionsResponse>(
        `/tags/${id}/suggestions`,
        query as Record<string, unknown>,
      ),
    acceptSuggestions: (id: string, input: TagSuggestionFeedbackInput) =>
      api.post<TagSuggestionFeedbackResult>(
        `/tags/${id}/suggestions/accept`,
        input,
      ),
    rejectSuggestions: (id: string, input: TagSuggestionFeedbackInput) =>
      api.post<TagSuggestionFeedbackResult>(
        `/tags/${id}/suggestions/reject`,
        input,
      ),
  },

  ml: {
    getStatus: (forceRefresh = false) =>
      api.get<MlEngineStatusResponse>(
        "/ml/status",
        forceRefresh ? { refresh: 1 } : undefined,
      ),
    triggerIndex: () => api.post<MlTriggerIndexResponse>("/ml/index"),
    reindex: (data?: MlReindexRequest) =>
      api.post<MlTriggerIndexResponse>("/ml/reindex", data ?? {}),
    clusterFaces: () => api.post<MlClusterFacesResponse>("/ml/cluster-faces"),
    pauseQueue: () => api.post<{ paused: boolean }>("/ml/pause"),
    resumeQueue: () => api.post<{ paused: boolean }>("/ml/resume"),
    unloadVram: () => api.post<{ unloaded: boolean }>("/ml/unload"),
    searchByRegion: (input: MlSearchByRegionRequest) =>
      api.post<MediaTimelineResponse>("/ml/search-region", input),
  },

  assistant: {
    getStatus: () => api.get<AssistantStatusResponse>("/assistant/status"),
    getSpacePolicy: (spaceId?: string) =>
      request<SpaceAssistantPolicy>("/assistant/policy", {
        method: "GET",
        ...(spaceId ? { headers: { "X-Space-Id": spaceId } } : {}),
      }),
    updateSpacePolicy: (
      input: Partial<SpaceAssistantPolicy>,
      spaceId?: string,
    ) =>
      request<SpaceAssistantPolicy>("/assistant/policy", {
        method: "PATCH",
        body: JSON.stringify(input),
        ...(spaceId ? { headers: { "X-Space-Id": spaceId } } : {}),
      }),
    listProviders: () =>
      api.get<AssistantProviderConfig[]>("/assistant/providers"),
    createProvider: (input: CreateAssistantProviderInput) =>
      api.post<AssistantProviderConfig>("/assistant/providers", input),
    updateProvider: (id: string, input: UpdateAssistantProviderInput) =>
      api.patch<AssistantProviderConfig>(`/assistant/providers/${id}`, input),
    deleteProvider: (id: string) =>
      api.delete<{ deleted: boolean }>(`/assistant/providers/${id}`),
    testProvider: (input: TestAssistantProviderInput) =>
      api.post<TestAssistantProviderResult>("/assistant/providers/test", input),
    listConversations: () =>
      api.get<AssistantConversationRecord[]>("/assistant/conversations"),
    getConversation: (id: string) =>
      api.get<AssistantConversationDetailResponse>(
        `/assistant/conversations/${id}`,
      ),
    deleteConversation: (id: string) =>
      api.delete<{ deleted: boolean }>(`/assistant/conversations/${id}`),
    confirmAction: (input: AssistantConfirmActionInput) =>
      api.post<AssistantConfirmActionResult>(
        "/assistant/actions/confirm",
        input,
      ),
    streamChat: async (
      input: AssistantChatInput,
      options: {
        onEvent: (event: AssistantStreamEvent) => void;
        signal?: AbortSignal;
      },
    ): Promise<void> => {
      const res = await fetchWithAuth("/assistant/chat", {
        method: "POST",
        body: JSON.stringify(input),
        signal: options.signal,
      });

      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as ApiResponse<unknown>;
        const err = json.error || {
          code: "REQUEST_FAILED",
          message: res.statusText || "Assistant request failed",
        };
        throw new ApiError(err.code, err.message, res.status, err.details);
      }

      if (!res.body) {
        throw new ApiError("EMPTY_STREAM", "Assistant stream returned empty body", 500);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const emitFrame = (frame: string) => {
        const dataLines = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trimStart());
        if (dataLines.length === 0) return;
        const rawJson = dataLines.join("\n");
        try {
          const parsed = JSON.parse(rawJson) as AssistantStreamEvent;
          options.onEvent(parsed);
        } catch {
          // Ignore malformed SSE chunk
        }
      };

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() ?? "";

          for (const frame of frames) {
            emitFrame(frame);
          }
        }
        buffer += decoder.decode();
        if (buffer.trim()) {
          emitFrame(buffer);
        }
      } finally {
        reader.releaseLock();
      }
    },
  },
};
