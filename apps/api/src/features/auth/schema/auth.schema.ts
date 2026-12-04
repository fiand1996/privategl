import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { UserRole, USER_ROLES, UserStatus, USER_STATUSES } from "@repo/contracts";

export { UserRole, USER_ROLES, UserStatus, USER_STATUSES };

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  username: text("username").notNull().unique(),
  email: text("email"),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: USER_ROLES }).notNull().default(UserRole.USER),
  status: text("status", { enum: USER_STATUSES }).notNull().default(UserStatus.ACTIVE),
  appearanceJson: text("appearance_json"),
  lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export type UserRecord = typeof users.$inferSelect;
export type NewUserRecord = typeof users.$inferInsert;

export const userSessions = sqliteTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    prevRefreshTokenHash: text("prev_refresh_token_hash"),
    prevRefreshValidUntil: integer("prev_refresh_valid_until", { mode: "timestamp_ms" }),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    lastActiveAt: integer("last_active_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex("user_sessions_refresh_hash_idx").on(table.refreshTokenHash),
    index("user_sessions_user_id_idx").on(table.userId),
  ]
);

export type UserSessionDbRecord = typeof userSessions.$inferSelect;
export type NewUserSessionDbRecord = typeof userSessions.$inferInsert;

export const userTwoFactor = sqliteTable("user_two_factor", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  secretEncrypted: text("secret_encrypted").notNull(),
  recoveryCodesHashJson: text("recovery_codes_hash_json").notNull().default("[]"),
  enabledAt: integer("enabled_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export type UserTwoFactorDbRecord = typeof userTwoFactor.$inferSelect;

export const userOidcAccounts = sqliteTable(
  "user_oidc_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerName: text("provider_name").notNull(),
    issuer: text("issuer").notNull(),
    subject: text("subject").notNull(),
    email: text("email"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    uniqueIndex("user_oidc_issuer_subject_idx").on(table.issuer, table.subject),
    index("user_oidc_user_id_idx").on(table.userId),
  ]
);

export type UserOidcAccountDbRecord = typeof userOidcAccounts.$inferSelect;

export const oidcPendingStates = sqliteTable("oidc_pending_states", {
  state: text("state").primaryKey(),
  codeVerifier: text("code_verifier").notNull(),
  nonce: text("nonce").notNull(),
  mode: text("mode").notNull().default("login"),
  userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
  redirectOrigin: text("redirect_origin"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export type OidcPendingStateDbRecord = typeof oidcPendingStates.$inferSelect;
