import type {
  AppearanceSettings,
  UserRole,
  UserStatus,
} from "./enums.js";

// ==========================================
// Auth DTOs
// ==========================================

export interface AuthUser {
  id: string;
  username: string;
  email?: string | null;
  role: UserRole;
  status: UserStatus;
  twoFactorEnabled?: boolean;
  appearance?: AppearanceSettings | null;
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

export type LoginResult =
  | ({ requiresTwoFactor: false } & AuthTokenResult)
  | { requiresTwoFactor: true; challengeToken: string };

export interface UserSessionRecord {
  id: string;
  deviceLabel: string;
  userAgent: string | null;
  ipAddress: string | null;
  isCurrent: boolean;
  lastActiveAt: string;
  createdAt: string;
  expiresAt: string;
}

export interface TwoFactorStatusResponse {
  enabled: boolean;
  recoveryCodesRemaining: number;
  enabledAt: string | null;
}

export interface TwoFactorSetupResponse {
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}

export interface TwoFactorRecoveryCodesResponse {
  recoveryCodes: string[];
}

export interface OidcPublicConfig {
  enabled: boolean;
  displayName: string;
}

export interface OidcAdminConfig {
  enabled: boolean;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  hasClientSecret: boolean;
  scopes: string;
  autoLinkByEmail: boolean;
}

export interface UpdateOidcConfigInput {
  enabled?: boolean;
  displayName?: string;
  issuerUrl?: string;
  clientId?: string;
  clientSecret?: string | null;
  scopes?: string;
  autoLinkByEmail?: boolean;
}

export interface OidcTestResult {
  reachable: boolean;
  issuer: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  message: string;
}

export interface LinkedOidcAccount {
  id: string;
  providerName: string;
  issuer: string;
  subject: string;
  email: string | null;
  createdAt: string;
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
  appearance?: AppearanceSettings;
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
