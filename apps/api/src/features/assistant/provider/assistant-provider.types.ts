import type {
  AssistantProviderProtocol,
  TestAssistantProviderResult,
} from "@repo/contracts";

export interface LlmImageAttachment {
  mimeType: string;
  base64Data: string;
}

export interface LlmToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface LlmChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  images?: LlmImageAttachment[];
  toolCalls?: LlmToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export interface LlmProviderRuntimeConfig {
  protocol: AssistantProviderProtocol;
  baseUrl: string;
  model: string;
  apiKey: string | null;
  supportsStreaming: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
}

export interface LlmCompletionRequest {
  config: LlmProviderRuntimeConfig;
  messages: LlmChatMessage[];
  tools?: LlmToolDefinition[];
  toolChoice?: "auto" | "none";
  signal?: AbortSignal;
}

export type LlmStreamChunk =
  | { type: "text_delta"; delta: string }
  | { type: "tool_calls"; calls: LlmToolCall[] };

export interface LlmProviderAdapter {
  readonly protocol: AssistantProviderProtocol;
  streamChat(request: LlmCompletionRequest): AsyncGenerator<LlmStreamChunk>;
  testConnection(
    config: LlmProviderRuntimeConfig
  ): Promise<TestAssistantProviderResult>;
}
