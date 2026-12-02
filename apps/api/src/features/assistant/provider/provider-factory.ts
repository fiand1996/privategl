import { AssistantProviderProtocol } from "@repo/contracts";
import type { LlmProviderAdapter } from "./assistant-provider.types.js";
import { AnthropicProvider } from "./anthropic.provider.js";
import { GeminiProvider } from "./gemini.provider.js";
import { OpenAiCompatibleProvider } from "./openai-compatible.provider.js";

const ADAPTERS: Record<AssistantProviderProtocol, LlmProviderAdapter> = {
  [AssistantProviderProtocol.OPENAI_COMPATIBLE]: new OpenAiCompatibleProvider(),
  [AssistantProviderProtocol.GEMINI]: new GeminiProvider(),
  [AssistantProviderProtocol.ANTHROPIC]: new AnthropicProvider(),
};

export function getAssistantProviderAdapter(
  protocol: AssistantProviderProtocol
): LlmProviderAdapter {
  return ADAPTERS[protocol];
}
