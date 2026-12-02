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

interface OpenAiToolCallDelta {
  index?: number;
  id?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}

interface OpenAiChatChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: OpenAiToolCallDelta[];
    };
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

function buildOpenAiMessages(
  messages: LlmChatMessage[],
  supportsVision: boolean
): Record<string, unknown>[] {
  return messages.map((msg) => {
    if (msg.role === "tool") {
      return {
        role: "tool",
        tool_call_id: msg.toolCallId ?? "",
        content: msg.content,
      };
    }

    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.name,
            arguments: call.argumentsJson,
          },
        })),
      };
    }

    if (msg.role === "user" && supportsVision && msg.images && msg.images.length > 0) {
      const parts: Record<string, unknown>[] = [];
      if (msg.content) {
        parts.push({ type: "text", text: msg.content });
      }
      for (const img of msg.images) {
        parts.push({
          type: "image_url",
          image_url: {
            url: `data:${img.mimeType};base64,${img.base64Data}`,
          },
        });
      }
      return { role: "user", content: parts };
    }

    return {
      role: msg.role,
      content: msg.content,
    };
  });
}

function buildHeaders(apiKey: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

export class OpenAiCompatibleProvider implements LlmProviderAdapter {
  public readonly protocol = AssistantProviderProtocol.OPENAI_COMPATIBLE;

  public async *streamChat(
    request: LlmCompletionRequest
  ): AsyncGenerator<LlmStreamChunk> {
    const { config, messages, tools, signal } = request;
    const baseUrl = normalizeBaseUrl(config.baseUrl);
    const endpoint = `${baseUrl}/chat/completions`;

    const body: Record<string, unknown> = {
      model: config.model,
      messages: buildOpenAiMessages(messages, config.supportsVision),
      stream: config.supportsStreaming,
    };

    if (config.supportsTools && tools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parametersSchema,
        },
      }));
      body.tool_choice = request.toolChoice ?? "auto";
    }

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: buildHeaders(config.apiKey),
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(90_000),
      });
    } catch (err) {
      throw new ServiceUnavailableError(
        `Failed to reach assistant provider at ${baseUrl}: ${
          err instanceof Error ? err.message : "network error"
        }`
      );
    }

    if (!res.ok) {
      const message = await extractProviderErrorMessage(res);
      throw new ServiceUnavailableError(`Assistant provider error: ${message}`);
    }

    if (!config.supportsStreaming) {
      const payload = (await res.json()) as OpenAiChatChunk;
      const msg = payload.choices?.[0]?.message;
      if (msg?.content) {
        yield { type: "text_delta", delta: msg.content };
      }
      if (msg?.tool_calls && msg.tool_calls.length > 0) {
        yield {
          type: "tool_calls",
          calls: msg.tool_calls.map((c) => ({
            id: c.id || crypto.randomUUID(),
            name: c.function?.name || "",
            argumentsJson: c.function?.arguments || "{}",
          })),
        };
      }
      return;
    }

    const pendingCalls = new Map<
      number,
      { id: string; name: string; argumentsJson: string }
    >();

    for await (const frame of readSseFrames(res.body)) {
      if (frame.data === "[DONE]") break;

      let parsed: OpenAiChatChunk;
      try {
        parsed = JSON.parse(frame.data) as OpenAiChatChunk;
      } catch {
        continue;
      }

      const delta = parsed.choices?.[0]?.delta;
      if (!delta) continue;

      if (typeof delta.content === "string" && delta.content.length > 0) {
        yield { type: "text_delta", delta: delta.content };
      }

      if (Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0;
          const existing = pendingCalls.get(idx) ?? {
            id: tc.id || crypto.randomUUID(),
            name: "",
            argumentsJson: "",
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) {
            existing.argumentsJson += tc.function.arguments;
          }
          pendingCalls.set(idx, existing);
        }
      }
    }

    if (pendingCalls.size > 0) {
      const calls: LlmToolCall[] = Array.from(pendingCalls.entries())
        .sort(([a], [b]) => a - b)
        .map(([, call]) => ({
          id: call.id,
          name: call.name,
          argumentsJson: call.argumentsJson || "{}",
        }))
        .filter((c) => c.name.length > 0);
      if (calls.length > 0) {
        yield { type: "tool_calls", calls };
      }
    }
  }

  public async testConnection(
    config: LlmProviderRuntimeConfig
  ): Promise<TestAssistantProviderResult> {
    const baseUrl = normalizeBaseUrl(config.baseUrl);
    const start = Date.now();
    try {
      const res = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: buildHeaders(config.apiKey),
        signal: AbortSignal.timeout(12_000),
      });
      const latencyMs = Date.now() - start;

      if (!res.ok) {
        const message = await extractProviderErrorMessage(res);
        return {
          reachable: false,
          latencyMs,
          message: `Provider returned error: ${message}`,
        };
      }

      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ name?: string; id?: string }>;
      };
      const allModels = [
        ...(json.data?.map((m) => m.id).filter((id): id is string => Boolean(id)) ??
          []),
        ...(json.models
          ?.map((m) => m.id || m.name)
          .filter((id): id is string => Boolean(id)) ?? []),
      ];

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
