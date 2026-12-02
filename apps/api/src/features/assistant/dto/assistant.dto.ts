import { z } from "zod";
import {
  ASSISTANT_ACTION_DECISIONS,
  ASSISTANT_DEPLOYMENT_MODES,
  ASSISTANT_PAGE_CONTEXT_TYPES,
  ASSISTANT_PROVIDER_PRESETS,
  ASSISTANT_PROVIDER_PROTOCOLS,
  ASSISTANT_VISION_IMAGE_SIZES,
  AssistantActionDecision,
  AssistantDeploymentMode,
  AssistantPageContextType,
  AssistantProviderPreset,
  AssistantProviderProtocol,
  AssistantVisionImageSize,
} from "@repo/contracts";

const CapabilitiesPatchSchema = z.object({
  supportsStreaming: z.boolean().optional(),
  supportsTools: z.boolean().optional(),
  supportsVision: z.boolean().optional(),
  maxContextTokens: z.number().int().positive().max(2_000_000).nullable().optional(),
});

const PrivacyPatchSchema = z.object({
  allowMetadataContext: z.boolean().optional(),
  allowOcrContext: z.boolean().optional(),
  allowVisionImages: z.boolean().optional(),
  maxVisionImageSize: z.nativeEnum(AssistantVisionImageSize).optional(),
});

export const CreateAssistantProviderSchema = z.object({
  name: z.string().trim().min(1).max(80),
  preset: z.nativeEnum(AssistantProviderPreset),
  protocol: z.nativeEnum(AssistantProviderProtocol),
  deploymentMode: z.nativeEnum(AssistantDeploymentMode),
  baseUrl: z.string().trim().url().max(500),
  model: z.string().trim().min(1).max(160),
  apiKey: z.string().trim().max(500).nullable().optional(),
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  capabilities: CapabilitiesPatchSchema.optional(),
  privacy: PrivacyPatchSchema.optional(),
});

export const UpdateAssistantProviderSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  preset: z.nativeEnum(AssistantProviderPreset).optional(),
  protocol: z.nativeEnum(AssistantProviderProtocol).optional(),
  deploymentMode: z.nativeEnum(AssistantDeploymentMode).optional(),
  baseUrl: z.string().trim().url().max(500).optional(),
  model: z.string().trim().min(1).max(160).optional(),
  apiKey: z.string().trim().max(500).nullable().optional(),
  clearApiKey: z.boolean().optional(),
  isEnabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  capabilities: CapabilitiesPatchSchema.optional(),
  privacy: PrivacyPatchSchema.optional(),
});

export const TestAssistantProviderSchema = z.object({
  providerId: z.string().trim().min(1).optional(),
  protocol: z.nativeEnum(AssistantProviderProtocol).optional(),
  baseUrl: z.string().trim().url().max(500).optional(),
  model: z.string().trim().min(1).max(160).optional(),
  apiKey: z.string().trim().max(500).nullable().optional(),
});

export const UpdateSpaceAssistantPolicySchema = z.object({
  enabled: z.boolean().optional(),
  preferredProviderId: z.string().trim().min(1).nullable().optional(),
  allowExternalProviders: z.boolean().optional(),
  allowVisionImages: z.boolean().optional(),
  allowActionProposals: z.boolean().optional(),
});

export const AssistantPageContextSchema = z.object({
  type: z.nativeEnum(AssistantPageContextType),
  path: z.string().trim().min(1).max(500),
  albumId: z.string().trim().min(1).max(120).optional(),
  albumName: z.string().trim().max(200).optional(),
  personId: z.string().trim().min(1).max(120).optional(),
  personName: z.string().trim().max(200).optional(),
  momentKey: z.string().trim().min(1).max(160).optional(),
  folderPath: z.string().trim().max(500).optional(),
  searchQuery: z.string().trim().max(500).optional(),
});

export const AssistantChatSchema = z.object({
  conversationId: z.string().trim().min(1).optional(),
  message: z.string().trim().min(1).max(8000),
  providerId: z.string().trim().min(1).optional(),
  attachedMediaIds: z.array(z.string().trim().min(1)).max(6).optional(),
  includeVision: z.boolean().optional(),
  enableTools: z.boolean().optional(),
  pageContext: AssistantPageContextSchema.optional(),
});

export const AssistantConfirmActionSchema = z.object({
  conversationId: z.string().trim().min(1),
  messageId: z.string().trim().min(1),
  actionId: z.string().trim().min(1),
  decision: z.nativeEnum(AssistantActionDecision),
});

export {
  ASSISTANT_ACTION_DECISIONS,
  ASSISTANT_DEPLOYMENT_MODES,
  ASSISTANT_PAGE_CONTEXT_TYPES,
  ASSISTANT_PROVIDER_PRESETS,
  ASSISTANT_PROVIDER_PROTOCOLS,
  ASSISTANT_VISION_IMAGE_SIZES,
};
