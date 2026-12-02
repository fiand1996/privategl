import crypto from "node:crypto";
import {
  AssistantProviderProtocol,
  TestAssistantProviderResult,
} from "@repo/contracts";
import { ServiceUnavailableError } from "../../../common/errors/index.js";
import type {
  LlmChatMessage,
  LlmCompletionRequest,
  LlmProviderAdapter,
  LlmProviderRuntimeConfig,
  LlmStreamChunk,
  LlmToolCall,
} from "./assistant-provider.types.js";
import {
  extractProviderErrorMessage,
  normalizeBaseUrl,
  readSseFrames,
} from "./sse-reader.helper.js";
import { buildModelCheckTestResult } from "./model-check.helper.js";

interface GeminiPart {
  text?: string;
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : { raw };
  } catch {
    return { raw };
  }
}

function buildGeminiPayload(
  messages: LlmChatMessage[],
  supportsVision: boolean
): {
  systemInstruction?: { parts: Array<{ text: string }> };
  contents: Array<{ role: "user" | "model"; parts: Record<string, unknown>[] }>;
} {
  const systemTexts: string[] = [];
  const contents: Array<{
    role: "user" | "model";
    parts: Record<string, unknown>[];
  }> = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content) systemTexts.push(msg.content);
      continue;
    }

    if (msg.role === "tool") {
      contents.push({
        role: "user",
        parts: [
          {
            functionResponse: {
              name: msg.toolName || "tool",
              response: safeJsonParse(msg.content),
            },
          },
        ],
      });
      continue;
    }

    if (msg.role === "assistant") {
      const parts: Record<string, unknown>[] = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const call of msg.toolCalls ?? []) {
        parts.push({
          functionCall: {
            name: call.name,
            args: safeJsonParse(call.argumentsJson),
          },
        });
      }
      if (parts.length > 0) {
        contents.push({ role: "model", parts });
      }
      continue;
    }

    const parts: Record<string, unknown>[] = [];
    if (supportsVision && msg.images && msg.images.length > 0) {
      for (const img of msg.images) {
        parts.push({
          inlineData: {
            mimeType: img.mimeType,
            data: img.base64Data,
          },
        });
      }
    }
    if (msg.content) parts.push({ text: msg.content });
    if (parts.length > 0) {
      contents.push({ role: "user", parts });
    }
  }

  return {
    ...(systemTexts.length > 0
      ? { systemInstruction: { parts: [{ text: systemTexts.join("\n\n") }] } }
      : {}),
    contents,
  };
}

export class GeminiProvider implements LlmProviderAdapter {
  public readonly protocol = AssistantProviderProtocol.GEMINI;

  public async *streamChat(
    request: LlmCompletionRequest
  ): AsyncGenerator<LlmStreamChunk> {
    const { config, messages, tools, signal } = request;
    if (!config.apiKey) {
      throw new ServiceUnavailableError("Gemini provider requires an API key");
    }

    const baseUrl = normalizeBaseUrl(
      config.baseUrl || "https://generativelanguage.googleapis.com/v1beta"
    );
    const modelName = encodeURIComponent(config.model);
    const action = config.supportsStreaming
      ? "streamGenerateContent?alt=sse"
      : "generateContent";
    const endpoint = `${baseUrl}/models/${modelName}:${action}`;

    const built = buildGeminiPayload(messages, config.supportsVision);
    const body: Record<string, unknown> = { ...built };

    if (config.supportsTools && tools && tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parametersSchema,
          })),
        },
      ];
      if (request.toolChoice === "none") {
        body.toolConfig = { functionCallingConfig: { mode: "NONE" } };
      }
    }

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(90_000),
      });
    } catch (err) {
      throw new ServiceUnavailableError(
        `Failed to reach Gemini API: ${
          err instanceof Error ? err.message : "network error"
        }`
      );
    }

    if (!res.ok) {
      const message = await extractProviderErrorMessage(res);
      throw new ServiceUnavailableError(`Gemini API error: ${message}`);
    }

    const collectedToolCalls: LlmToolCall[] = [];

    if (!config.supportsStreaming) {
      const payload = (await res.json()) as GeminiResponsePayload;
      for (const part of payload.candidates?.[0]?.content?.parts ?? []) {
        if (part.text) {
          yield { type: "text_delta", delta: part.text };
        }
        if (part.functionCall?.name) {
          collectedToolCalls.push({
            id: crypto.randomUUID(),
            name: part.functionCall.name,
            argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
          });
        }
      }
      if (collectedToolCalls.length > 0) {
        yield { type: "tool_calls", calls: collectedToolCalls };
      }
      return;
    }

    for await (const frame of readSseFrames(res.body)) {
      if (frame.data === "[DONE]") break;

      let parsed: GeminiResponsePayload;
      try {
        parsed = JSON.parse(frame.data) as GeminiResponsePayload;
      } catch {
        continue;
      }

      for (const part of parsed.candidates?.[0]?.content?.parts ?? []) {
        if (typeof part.text === "string" && part.text.length > 0) {
          yield { type: "text_delta", delta: part.text };
        }
        if (part.functionCall?.name) {
          collectedToolCalls.push({
            id: crypto.randomUUID(),
            name: part.functionCall.name,
            argumentsJson: JSON.stringify(part.functionCall.args ?? {}),
          });
        }
      }
    }

    if (collectedToolCalls.length > 0) {
      yield { type: "tool_calls", calls: collectedToolCalls };
    }
  }

  public async testConnection(
    config: LlmProviderRuntimeConfig
  ): Promise<TestAssistantProviderResult> {
    const baseUrl = normalizeBaseUrl(
      config.baseUrl || "https://generativelanguage.googleapis.com/v1beta"
    );
    const start = Date.now();
    if (!config.apiKey) {
      return {
        reachable: false,
        latencyMs: 0,
        message: "Gemini API key is required",
      };
    }

    try {
      const res = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: { "x-goog-api-key": config.apiKey },
        signal: AbortSignal.timeout(12_000),
      });
      const latencyMs = Date.now() - start;

      if (!res.ok) {
        const message = await extractProviderErrorMessage(res);
        return {
          reachable: false,
          latencyMs,
          message: `Gemini API returned error: ${message}`,
        };
      }

      const json = (await res.json()) as {
        models?: Array<{ name?: string }>;
      };
      const allModels = (json.models ?? [])
        .map((m) => m.name?.replace(/^models\//, ""))
        .filter((name): name is string => Boolean(name));

      return buildModelCheckTestResult(config.model, allModels, latencyMs);
    } catch (err) {
      return {
        reachable: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : "Connection failed",
      };
    }
  }
}
