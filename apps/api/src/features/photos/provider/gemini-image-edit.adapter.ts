import {
  ImageEditProviderProtocol,
  type TestImageEditProviderResult,
} from "@repo/contracts";
import {
  BadRequestError,
  ServiceUnavailableError,
} from "../../../common/errors/index.js";
import {
  isTimeoutError,
  normalizeBaseUrl,
  testModelsCatalog,
} from "./image-edit-http.helper.js";
import type {
  ImageEditProtocolAdapter,
  ImageEditRuntimeConfig,
  PromptEditImageOutput,
  PromptEditImageParams,
} from "./image-edit-provider.types.js";

interface GeminiInlineDataPart {
  inlineData?: { mimeType?: string; data?: string };
  text?: string;
}

interface GeminiGenerateContentResponse {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: GeminiInlineDataPart[] };
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

export class GeminiImageEditAdapter implements ImageEditProtocolAdapter {
  public readonly protocol = ImageEditProviderProtocol.GEMINI;

  public async editImage(
    config: ImageEditRuntimeConfig,
    { imageBuffer, mimeType, prompt }: PromptEditImageParams,
  ): Promise<PromptEditImageOutput> {
    if (!config.apiKey) {
      throw new ServiceUnavailableError("Gemini API key is required");
    }

    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    const model = config.model.trim();
    const endpoint = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: imageBuffer.toString("base64"),
                  },
                },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
          },
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new ServiceUnavailableError("Gemini image edit request timed out");
      }
      throw new ServiceUnavailableError("Failed to reach Gemini API");
    }

    const payload = (await res
      .json()
      .catch(() => null)) as GeminiGenerateContentResponse | null;

    if (!res.ok) {
      const apiMsg = payload?.error?.message?.trim();
      throw new BadRequestError(
        apiMsg
          ? `Gemini API error (${res.status}): ${apiMsg}`
          : `Gemini API failed with status ${res.status}`,
      );
    }

    const blockReason = payload?.promptFeedback?.blockReason;
    if (blockReason) {
      throw new BadRequestError(`Gemini blocked this prompt (${blockReason})`);
    }

    const parts = payload?.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const inline = part.inlineData;
      if (inline?.data && inline.mimeType?.startsWith("image/")) {
        const buffer = Buffer.from(inline.data, "base64");
        if (buffer.byteLength > 0) {
          return { buffer, model };
        }
      }
    }

    const textMessage = parts
      .map((p) => p.text?.trim())
      .filter(Boolean)
      .join(" ");
    const finishReason = payload?.candidates?.[0]?.finishReason;
    throw new BadRequestError(
      textMessage ||
        (finishReason
          ? `Gemini did not return an edited image (${finishReason})`
          : "Gemini did not return an edited image"),
    );
  }

  public async testConnection(
    config: ImageEditRuntimeConfig,
  ): Promise<TestImageEditProviderResult> {
    if (!config.apiKey) {
      return {
        reachable: false,
        latencyMs: 0,
        message: "Gemini API key is required",
      };
    }

    const baseUrl = normalizeBaseUrl(config.baseUrl, this.protocol);
    return testModelsCatalog({
      url: `${baseUrl}/models`,
      headers: { "x-goog-api-key": config.apiKey },
      configuredModel: config.model,
      label: "Gemini API",
      extractIds: (json) => {
        const data = json as { models?: Array<{ name?: string }> };
        return (data.models ?? [])
          .map((m) => m.name?.replace(/^models\//, ""))
          .filter((name): name is string => Boolean(name));
      },
    });
  }
}
