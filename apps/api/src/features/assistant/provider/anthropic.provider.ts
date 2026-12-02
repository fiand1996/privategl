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

const ANTHROPIC_VERSION = "2023-06-01";

function safeParseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function buildAnthropicMessages(
  messages: LlmChatMessage[],
  supportsVision: boolean
): {
  system?: string;
  messages: Array<{ role: "user" | "assistant"; content: unknown }>;
} {
  const systemParts: string[] = [];
  const out: Array<{ role: "user" | "assistant"; content: unknown }> = [];

  for (const msg of messages) {
    if (msg.role === "system") {
      if (msg.content) systemParts.push(msg.content);
      continue;
    }

    if (msg.role === "tool") {
      out.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: msg.toolCallId ?? "",
            content: msg.content,
          },
        ],
      });
      continue;
    }

    if (msg.role === "assistant") {
      const blocks: Record<string, unknown>[] = [];
      if (msg.content) blocks.push({ type: "text", text: msg.content });
      for (const call of msg.toolCalls ?? []) {
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.name,
          input: safeParseArgs(call.argumentsJson),
        });
      }
      out.push({ role: "assistant", content: blocks });
      continue;
    }

    if (supportsVision && msg.images && msg.images.length > 0) {
      const blocks: Record<string, unknown>[] = [];
      for (const img of msg.images) {
        blocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: img.mimeType,
            data: img.base64Data,
          },
        });
      }
      if (msg.content) blocks.push({ type: "text", text: msg.content });
      out.push({ role: "user", content: blocks });
      continue;
    }

    out.push({ role: "user", content: msg.content });
  }

  return {
    ...(systemParts.length > 0 ? { system: systemParts.join("\n\n") } : {}),
    messages: out,
  };
}

export class AnthropicProvider implements LlmProviderAdapter {
  public readonly protocol = AssistantProviderProtocol.ANTHROPIC;

  public async *streamChat(
    request: LlmCompletionRequest
  ): AsyncGenerator<LlmStreamChunk> {
    const { config, messages, tools, signal } = request;
    if (!config.apiKey) {
      throw new ServiceUnavailableError("Anthropic provider requires an API key");
    }

    const baseUrl = normalizeBaseUrl(
      config.baseUrl || "https://api.anthropic.com/v1"
    );
    const endpoint = `${baseUrl}/messages`;
    const built = buildAnthropicMessages(messages, config.supportsVision);

    const body: Record<string, unknown> = {
      model: config.model,
      max_tokens: 4096,
      stream: config.supportsStreaming,
      ...built,
    };

    if (config.supportsTools && tools && tools.length > 0) {
      body.tools = tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parametersSchema,
      }));
      if (request.toolChoice === "none") {
        body.tool_choice = { type: "none" };
      }
    }

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(body),
        signal: signal ?? AbortSignal.timeout(90_000),
      });
    } catch (err) {
      throw new ServiceUnavailableError(
        `Failed to reach Anthropic API: ${
          err instanceof Error ? err.message : "network error"
        }`
      );
    }

    if (!res.ok) {
      const message = await extractProviderErrorMessage(res);
      throw new ServiceUnavailableError(`Anthropic API error: ${message}`);
    }

    if (!config.supportsStreaming) {
      const payload = (await res.json()) as {
        content?: Array<{
          type?: string;
          text?: string;
          id?: string;
          name?: string;
          input?: Record<string, unknown>;
        }>;
      };
      const calls: LlmToolCall[] = [];
      for (const block of payload.content ?? []) {
        if (block.type === "text" && block.text) {
          yield { type: "text_delta", delta: block.text };
        }
        if (block.type === "tool_use" && block.name) {
          calls.push({
            id: block.id || crypto.randomUUID(),
            name: block.name,
            argumentsJson: JSON.stringify(block.input ?? {}),
          });
        }
      }
      if (calls.length > 0) yield { type: "tool_calls", calls };
      return;
    }

    const activeToolBlocks = new Map<
      number,
      { id: string; name: string; jsonBuf: string }
    >();

    for await (const frame of readSseFrames(res.body)) {
      let parsed: {
        type?: string;
        index?: number;
        content_block?: { type?: string; id?: string; name?: string };
        delta?: { type?: string; text?: string; partial_json?: string };
      };
      try {
        parsed = JSON.parse(frame.data) as typeof parsed;
      } catch {
        continue;
      }

      if (
        parsed.type === "content_block_start" &&
        parsed.content_block?.type === "tool_use"
      ) {
        const idx = parsed.index ?? 0;
        activeToolBlocks.set(idx, {
          id: parsed.content_block.id || crypto.randomUUID(),
          name: parsed.content_block.name || "",
          jsonBuf: "",
        });
      } else if (parsed.type === "content_block_delta" && parsed.delta) {
        if (parsed.delta.type === "text_delta" && parsed.delta.text) {
          yield { type: "text_delta", delta: parsed.delta.text };
        } else if (
          parsed.delta.type === "input_json_delta" &&
          parsed.delta.partial_json
        ) {
          const entry = activeToolBlocks.get(parsed.index ?? 0);
          if (entry) entry.jsonBuf += parsed.delta.partial_json;
        }
      }
    }

    if (activeToolBlocks.size > 0) {
      const calls: LlmToolCall[] = Array.from(activeToolBlocks.entries())
        .sort(([a], [b]) => a - b)
        .map(([, block]) => ({
          id: block.id,
          name: block.name,
          argumentsJson: block.jsonBuf || "{}",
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
    const baseUrl = normalizeBaseUrl(
      config.baseUrl || "https://api.anthropic.com/v1"
    );
    const start = Date.now();
    if (!config.apiKey) {
      return {
        reachable: false,
        latencyMs: 0,
        message: "Anthropic API key is required",
      };
    }

    try {
      const res = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: {
          "x-api-key": config.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        signal: AbortSignal.timeout(12_000),
      });
      const latencyMs = Date.now() - start;

      if (!res.ok) {
        const message = await extractProviderErrorMessage(res);
        return {
          reachable: false,
          latencyMs,
          message: `Anthropic API returned error: ${message}`,
        };
      }

      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
      };
      const allModels = (json.data ?? [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id));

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
