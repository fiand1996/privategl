import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import {
  ASSISTANT_DEPLOYMENT_MODES,
  ASSISTANT_MESSAGE_ROLES,
  ASSISTANT_PROVIDER_PRESETS,
  ASSISTANT_PROVIDER_PROTOCOLS,
  ASSISTANT_VISION_IMAGE_SIZES,
  AssistantVisionImageSize,
} from "@repo/contracts";
import { users } from "../../auth/schema/auth.schema.js";
import { spaces } from "../../spaces/schema/space.schema.js";

export const assistantProviders = sqliteTable("assistant_providers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  preset: text("preset", { enum: ASSISTANT_PROVIDER_PRESETS }).notNull(),
  protocol: text("protocol", { enum: ASSISTANT_PROVIDER_PROTOCOLS }).notNull(),
  deploymentMode: text("deployment_mode", {
    enum: ASSISTANT_DEPLOYMENT_MODES,
  }).notNull(),
  baseUrl: text("base_url").notNull(),
  model: text("model").notNull(),
  apiKeyEncrypted: text("api_key_encrypted"),
  isEnabled: integer("is_enabled", { mode: "boolean" }).notNull().default(true),
  isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
  supportsStreaming: integer("supports_streaming", { mode: "boolean" })
    .notNull()
    .default(true),
  supportsTools: integer("supports_tools", { mode: "boolean" })
    .notNull()
    .default(true),
  supportsVision: integer("supports_vision", { mode: "boolean" })
    .notNull()
    .default(false),
  maxContextTokens: integer("max_context_tokens"),
  allowMetadataContext: integer("allow_metadata_context", { mode: "boolean" })
    .notNull()
    .default(true),
  allowOcrContext: integer("allow_ocr_context", { mode: "boolean" })
    .notNull()
    .default(true),
  allowVisionImages: integer("allow_vision_images", { mode: "boolean" })
    .notNull()
    .default(false),
  maxVisionImageSize: text("max_vision_image_size", {
    enum: ASSISTANT_VISION_IMAGE_SIZES,
  })
    .notNull()
    .default(AssistantVisionImageSize.SMALL),
  createdBy: text("created_by").references(() => users.id, {
    onDelete: "set null",
  }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const spaceAssistantPolicies = sqliteTable("space_assistant_policies", {
  spaceId: text("space_id")
    .primaryKey()
    .references(() => spaces.id, { onDelete: "cascade" }),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  preferredProviderId: text("preferred_provider_id").references(
    () => assistantProviders.id,
    { onDelete: "set null" }
  ),
  allowExternalProviders: integer("allow_external_providers", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  allowVisionImages: integer("allow_vision_images", { mode: "boolean" })
    .notNull()
    .default(false),
  allowActionProposals: integer("allow_action_proposals", { mode: "boolean" })
    .notNull()
    .default(true),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const assistantConversations = sqliteTable(
  "assistant_conversations",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    lastMessageAt: integer("last_message_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_assistant_conversations_space_user").on(
      table.spaceId,
      table.userId,
      table.updatedAt
    ),
  ]
);

export const assistantMessages = sqliteTable(
  "assistant_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => assistantConversations.id, { onDelete: "cascade" }),
    spaceId: text("space_id")
      .notNull()
      .references(() => spaces.id, { onDelete: "cascade" }),
    role: text("role", { enum: ASSISTANT_MESSAGE_ROLES }).notNull(),
    content: text("content").notNull().default(""),
    attachedMediaIdsJson: text("attached_media_ids_json"),
    matchedMediaIdsJson: text("matched_media_ids_json"),
    matchedQueryJson: text("matched_query_json"),
    toolCallsJson: text("tool_calls_json"),
    proposedActionsJson: text("proposed_actions_json"),
    providerId: text("provider_id"),
    model: text("model"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (table) => [
    index("idx_assistant_messages_conversation").on(
      table.conversationId,
      table.createdAt
    ),
  ]
);

export type AssistantProviderDbRecord = typeof assistantProviders.$inferSelect;
export type NewAssistantProviderDbRecord =
  typeof assistantProviders.$inferInsert;
export type SpaceAssistantPolicyDbRecord =
  typeof spaceAssistantPolicies.$inferSelect;
export type AssistantConversationDbRecord =
  typeof assistantConversations.$inferSelect;
export type AssistantMessageDbRecord = typeof assistantMessages.$inferSelect;
