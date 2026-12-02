import type { UserRole, UserStatus } from "./enums.js";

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
